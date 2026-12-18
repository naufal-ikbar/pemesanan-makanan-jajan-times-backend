import { randomUUID } from "node:crypto";
import { Router } from "express";
import pool from "../config/database.js";
import { requireStaff } from "../middleware/authorization.js";

const router = Router();
const MAX_ORDER_ITEMS = 50;
const ORDER_STATUS_TRANSITIONS = {
  confirmed: "processing",
  processing: "ready",
  ready: "completed",
};

function validateOrder(body, { allowOptionalPhone = false, defaultCustomerName = "" } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Data pesanan tidak valid" };
  }

  const customerName = typeof body.customerName === "string"
    ? body.customerName.trim() || defaultCustomerName
    : defaultCustomerName;
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";
  const paymentMethod = body.paymentMethod;
  const items = body.items;

  if (!customerName || customerName.length > 150) {
    return { error: "Nama pelanggan wajib diisi dan maksimal 150 karakter" };
  }
  if ((!allowOptionalPhone || phone) && !/^[0-9+() -]{8,20}$/.test(phone)) {
    return { error: "Nomor WhatsApp tidak valid" };
  }
  if (notes.length > 500) {
    return { error: "Catatan pesanan maksimal 500 karakter" };
  }
  if (paymentMethod !== "cash" && paymentMethod !== "midtrans") {
    return { error: "Metode pembayaran tidak valid" };
  }
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_ORDER_ITEMS) {
    return { error: `Pesanan harus berisi 1 sampai ${MAX_ORDER_ITEMS} produk` };
  }

  const normalizedItems = [];
  const seenProductIds = new Set();
  for (const item of items) {
    const productId = Number(item?.productId);
    const quantity = Number(item?.quantity);
    if (!Number.isInteger(productId) || productId < 1) {
      return { error: "Produk dalam pesanan tidak valid" };
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      return { error: "Jumlah setiap produk harus antara 1 dan 99" };
    }
    if (seenProductIds.has(productId)) {
      return { error: "Produk yang sama tidak boleh dicantumkan lebih dari sekali" };
    }
    seenProductIds.add(productId);
    normalizedItems.push({ productId, quantity });
  }

  return {
    value: {
      customerName,
      phone,
      notes: notes || null,
      paymentMethod,
      items: normalizedItems,
    },
  };
}

async function prepareOrderItems(items) {
  const productIds = items.map((item) => item.productId);
  const result = await pool.query(
    `SELECT id, name, price
     FROM products
     WHERE id = ANY($1::integer[]) AND is_available = true`,
    [productIds],
  );
  if (result.rows.length !== productIds.length) {
    return { error: "Satu atau lebih produk tidak tersedia. Perbarui keranjang dan coba lagi." };
  }

  const productById = new Map(result.rows.map((product) => [product.id, product]));
  const orderItems = items.map(({ productId, quantity }) => {
    const product = productById.get(productId);
    const unitPriceCents = Math.round(Number(product.price) * 100);
    return {
      id: product.id,
      name: product.name,
      quantity,
      unitPriceCents,
      unitPrice: unitPriceCents / 100,
      subtotal: (unitPriceCents * quantity) / 100,
    };
  });
  const totalCents = orderItems.reduce(
    (sum, item) => sum + item.unitPriceCents * item.quantity,
    0,
  );
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
    return { error: "Total pesanan tidak valid" };
  }

  return { orderItems, totalCents };
}

function makeOrderNumber() {
  return `JT-${randomUUID().replaceAll("-", "").slice(0, 24)}`;
}

function getMidtransConfig() {
  const serverKey = process.env.MIDTRANS_SERVER_KEY;
  const mode = process.env.MIDTRANS_MODE || "sandbox";
  if (!serverKey || !["sandbox", "production"].includes(mode)) {
    return null;
  }

  return {
    serverKey,
    apiUrl:
      mode === "production"
        ? "https://app.midtrans.com"
        : "https://app.sandbox.midtrans.com",
    customerFrontendUrl:
      process.env.CUSTOMER_FRONTEND_URL
      || process.env.FRONTEND_URL
      || "http://localhost:5174",
  };
}

function getMidtransPaymentStatus(transaction) {
  const transactionStatus = transaction.transaction_status?.toLowerCase();
  if (
    transactionStatus === "settlement"
    && transaction.status_code === "200"
    && (!transaction.fraud_status || transaction.fraud_status === "accept")
  ) {
    return "paid";
  }
  if (
    transactionStatus === "capture"
    && transaction.status_code === "200"
    && transaction.fraud_status === "accept"
  ) {
    return "paid";
  }
  if (transactionStatus === "pending") {
    return "pending";
  }
  if (["deny", "cancel", "expire"].includes(transactionStatus)) {
    return "failed";
  }
  return null;
}

async function syncMidtransPayment(orderNumber, amount, currentStatus) {
  const config = getMidtransConfig();
  if (!config) {
    throw new Error("Konfigurasi Midtrans belum lengkap atau MIDTRANS_MODE tidak valid");
  }

  const statusApiUrl =
    process.env.MIDTRANS_MODE === "production"
      ? "https://api.midtrans.com"
      : "https://api.sandbox.midtrans.com";
  const response = await fetch(
    `${statusApiUrl}/v2/${encodeURIComponent(orderNumber)}/status`,
    {
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.serverKey}:`).toString("base64")}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10000),
    },
  );
  const transaction = await response.json().catch(() => null);
  if (response.status === 401 || response.status === 403) {
    const error = new Error(
      "Midtrans menolak permintaan pemeriksaan status. Sesi pembayaran sudah dibuat, tetapi statusnya belum dapat dipastikan. Periksa akses API status dan konfigurasi akun Midtrans.",
    );
    error.midtransStatusCode = response.status;
    throw error;
  }
  if (!response.ok || transaction?.order_id !== orderNumber) {
    throw new Error(
      transaction?.status_message
      || transaction?.error
      || "Status transaksi tidak dapat diverifikasi ke Midtrans",
    );
  }

  const transactionAmount = Number(transaction.gross_amount);
  if (!Number.isFinite(transactionAmount) || transactionAmount !== amount) {
    throw new Error("Nominal transaksi Midtrans tidak sesuai dengan pesanan");
  }

  const paymentStatus = getMidtransPaymentStatus(transaction);
  if (!paymentStatus || !["pending", "unpaid"].includes(currentStatus)) {
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `UPDATE payments
       SET status = $1, provider_transaction_id = $2, payment_type = $3,
         updated_at = CURRENT_TIMESTAMP
       WHERE provider = 'midtrans' AND provider_order_id = $4
         AND status IN ('pending', 'unpaid')
       RETURNING order_id`,
      [
        paymentStatus,
        transaction.transaction_id || null,
        transaction.payment_type || null,
        orderNumber,
      ],
    );

    if (result.rows.length > 0) {
      await client.query(
        `UPDATE orders
         SET payment_status = $1::varchar(20),
           status = CASE WHEN $1::text = 'paid' THEN 'confirmed'
             WHEN $1::text = 'failed' THEN 'cancelled' ELSE status END,
           updated_at = CURRENT_TIMESTAMP
         WHERE id = $2 AND payment_status IN ('pending', 'unpaid')`,
        [paymentStatus, result.rows[0].order_id],
      );
    }

    await client.query("COMMIT");
  } catch (databaseError) {
    await client.query("ROLLBACK").catch((rollbackError) => {
      console.error("Rollback Midtrans status sync error:", rollbackError);
    });
    throw databaseError;
  } finally {
    client.release();
  }
}

async function createSnapTransaction(config, order, customer, items) {
  const finishUrl = new URL("/checkout", config.customerFrontendUrl);
  finishUrl.searchParams.set("order", order.order_number);
  const response = await fetch(`${config.apiUrl}/snap/v1/transactions`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.serverKey}:`).toString("base64")}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      transaction_details: {
        order_id: order.order_number,
        gross_amount: order.grossAmount,
      },
      item_details: items.map((item) => ({
        id: String(item.id),
        price: item.unitPrice,
        quantity: item.quantity,
        name: item.name.slice(0, 50),
      })),
      customer_details: {
        first_name: customer.customerName,
        phone: customer.phone,
      },
      callbacks: { finish: finishUrl.toString() },
    }),
    signal: AbortSignal.timeout(15000),
  });

  const result = await response.json().catch(() => null);
  if (!response.ok || typeof result?.token !== "string" || typeof result?.redirect_url !== "string") {
    const detail = Array.isArray(result)
      ? result.map((entry) => entry?.error_messages?.join(", ")).filter(Boolean).join("; ")
      : "";
    throw new Error(detail || "Midtrans gagal membuat sesi pembayaran");
  }

  return result;
}

router.post("/pos", requireStaff, async (req, res) => {
  const { value, error } = validateOrder(req.body, {
    allowOptionalPhone: true,
    defaultCustomerName: "Pelanggan di Tempat",
  });
  if (error) {
    return res.status(400).json({ success: false, message: error });
  }

  const paymentStatus = req.body.paymentStatus;
  if (!["paid", "unpaid"].includes(paymentStatus)) {
    return res.status(400).json({ success: false, message: "Status pembayaran tidak valid" });
  }

  let preparedItems;
  try {
    preparedItems = await prepareOrderItems(value.items);
  } catch (databaseError) {
    console.error("Fetch POS order products error:", databaseError);
    return res.status(500).json({ success: false, message: "Gagal memeriksa produk pesanan" });
  }
  if (preparedItems.error) {
    return res.status(409).json({ success: false, message: preparedItems.error });
  }

  const { orderItems, totalCents } = preparedItems;
  const total = totalCents / 100;
  const orderNumber = makeOrderNumber();
  const status = paymentStatus === "paid" ? "confirmed" : "pending";
  let client;

  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const orderResult = await client.query(
      `INSERT INTO orders (
         order_number, handled_by, customer_name, customer_phone, customer_note,
         total_amount, status, payment_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        orderNumber,
        req.staff.id,
        value.customerName,
        value.phone,
        value.notes,
        total,
        status,
        paymentStatus,
      ],
    );

    for (const item of orderItems) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, subtotal)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [orderResult.rows[0].id, item.id, item.name, item.quantity, item.unitPrice, item.subtotal],
      );
    }

    await client.query(
      `INSERT INTO payments (order_id, provider, status, amount)
       VALUES ($1, 'manual', $2, $3)`,
      [orderResult.rows[0].id, paymentStatus, total],
    );
    await client.query("COMMIT");

    return res.status(201).json({
      success: true,
      order: { orderNumber, totalAmount: total, paymentStatus, status },
    });
  } catch (databaseError) {
    if (client) {
      await client.query("ROLLBACK").catch((rollbackError) => {
        console.error("Rollback POS order transaction error:", rollbackError);
      });
    }
    console.error("Create POS order error:", databaseError);
    return res.status(500).json({ success: false, message: "Gagal membuat pesanan di tempat" });
  } finally {
    client?.release();
  }
});

router.post("/", async (req, res) => {
  const { value, error } = validateOrder(req.body);
  if (error) {
    return res.status(400).json({ success: false, message: error });
  }

  const midtransConfig = value.paymentMethod === "midtrans" ? getMidtransConfig() : null;
  if (value.paymentMethod === "midtrans" && !midtransConfig) {
    return res.status(503).json({
      success: false,
      message: "Konfigurasi Midtrans belum lengkap atau MIDTRANS_MODE tidak valid",
    });
  }

  let preparedItems;
  try {
    preparedItems = await prepareOrderItems(value.items);
  } catch (databaseError) {
    console.error("Fetch order products error:", databaseError);
    return res.status(500).json({ success: false, message: "Gagal memeriksa produk pesanan" });
  }
  if (preparedItems.error) {
    return res.status(409).json({
      success: false,
      message: preparedItems.error,
    });
  }

  const { orderItems, totalCents } = preparedItems;
  const total = totalCents / 100;

  if (
    value.paymentMethod === "midtrans"
    && orderItems.some((item) => item.unitPriceCents % 100 !== 0)
  ) {
    return res.status(400).json({
      success: false,
      message: "Harga produk Midtrans harus dalam Rupiah bulat. Hubungi admin untuk memperbaiki harga produk.",
    });
  }

  const orderNumber = makeOrderNumber();
  const paymentStatus = value.paymentMethod === "midtrans" ? "pending" : "unpaid";
  const provider = value.paymentMethod === "midtrans" ? "midtrans" : "manual";
  let client;
  try {
    client = await pool.connect();
  } catch (databaseError) {
    console.error("Connect order database error:", databaseError);
    return res.status(500).json({ success: false, message: "Gagal menghubungkan database pesanan" });
  }
  let order;
  let committed = false;

  try {
    await client.query("BEGIN");
    const orderResult = await client.query(
      `INSERT INTO orders (
         order_number, customer_name, customer_phone, customer_note,
         total_amount, status, payment_status
       )
       VALUES ($1, $2, $3, $4, $5, 'pending', $6)
       RETURNING id, order_number, total_amount`,
      [orderNumber, value.customerName, value.phone, value.notes, total, paymentStatus],
    );
    order = {
      ...orderResult.rows[0],
      grossAmount: totalCents / 100,
    };

    for (const item of orderItems) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, subtotal)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [orderResult.rows[0].id, item.id, item.name, item.quantity, item.unitPrice, item.subtotal],
      );
    }

    await client.query(
      `INSERT INTO payments (order_id, provider, provider_order_id, status, amount)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        orderResult.rows[0].id,
        provider,
        value.paymentMethod === "midtrans" ? orderNumber : null,
        paymentStatus,
        total,
      ],
    );
    await client.query("COMMIT");
    committed = true;
  } catch (databaseError) {
    if (!committed) {
      await client.query("ROLLBACK").catch((rollbackError) => {
        console.error("Rollback order transaction error:", rollbackError);
      });
    }
    console.error("Create order error:", databaseError);
    return res.status(500).json({ success: false, message: "Gagal membuat pesanan" });
  } finally {
    client.release();
  }

  if (value.paymentMethod === "cash") {
    return res.status(201).json({
      success: true,
      order: {
        orderNumber,
        totalAmount: Number(order.total_amount),
        paymentStatus,
        status: "pending",
      },
    });
  }

  try {
    const snap = await createSnapTransaction(midtransConfig, order, value, orderItems);
    await pool.query(
      `UPDATE payments
       SET redirect_url = $1, updated_at = CURRENT_TIMESTAMP
       WHERE provider_order_id = $2 AND provider = 'midtrans'`,
      [snap.redirect_url, orderNumber],
    );
    return res.status(201).json({
      success: true,
      order: {
        orderNumber,
        totalAmount: Number(order.total_amount),
        paymentStatus,
        status: "pending",
        redirectUrl: snap.redirect_url,
      },
    });
  } catch (gatewayError) {
    console.error("Create Midtrans transaction error:", gatewayError);
    try {
      await pool.query(
        `UPDATE payments
         SET status = 'failed', updated_at = CURRENT_TIMESTAMP
         WHERE provider_order_id = $1 AND status = 'pending'`,
        [orderNumber],
      );
      await pool.query(
        `UPDATE orders
         SET payment_status = 'failed', status = 'cancelled', updated_at = CURRENT_TIMESTAMP
         WHERE order_number = $1 AND payment_status = 'pending'`,
        [orderNumber],
      );
    } catch (updateError) {
      console.error("Update failed Midtrans order error:", updateError);
    }
    return res.status(502).json({
      success: false,
      message: "Pesanan tersimpan, tetapi sesi pembayaran gagal dibuat. Silakan coba kembali atau hubungi admin.",
      orderNumber,
    });
  }
});

router.get("/", requireStaff, async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT orders.id, orders.order_number, orders.customer_name, orders.customer_phone,
         orders.customer_note, orders.total_amount, orders.status, orders.payment_status,
         orders.created_at, orders.updated_at, orders.completed_at,
         staff.name AS handled_by_name, payments.provider AS payment_provider,
         payments.payment_type,
         COALESCE(
           json_agg(
             json_build_object(
               'id', order_items.id,
               'productName', order_items.product_name,
               'quantity', order_items.quantity,
               'unitPrice', order_items.unit_price,
               'subtotal', order_items.subtotal,
               'customNote', order_items.custom_note
             ) ORDER BY order_items.id
           ) FILTER (WHERE order_items.id IS NOT NULL),
           '[]'::json
         ) AS items
       FROM orders
       JOIN payments ON payments.order_id = orders.id
       LEFT JOIN users AS staff ON staff.id = orders.handled_by
       LEFT JOIN order_items ON order_items.order_id = orders.id
       GROUP BY orders.id, staff.name, payments.provider, payments.payment_type
       ORDER BY orders.created_at DESC, orders.id DESC`,
    );
    return res.json({ success: true, orders: result.rows });
  } catch (error) {
    console.error("Fetch staff orders error:", error);
    return res.status(500).json({ success: false, message: "Gagal mengambil daftar pesanan" });
  }
});

router.patch("/:orderNumber/payment", requireStaff, async (req, res) => {
  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const result = await client.query(
      `SELECT orders.id, orders.status, orders.payment_status, payments.provider
       FROM orders
       JOIN payments ON payments.order_id = orders.id
       WHERE orders.order_number = $1
       FOR UPDATE OF orders, payments`,
      [req.params.orderNumber],
    );
    if (result.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Pesanan tidak ditemukan" });
    }

    const order = result.rows[0];
    if (order.provider !== "manual" || !["unpaid", "pending"].includes(order.payment_status)) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "Pembayaran pesanan ini tidak dapat dikonfirmasi secara manual" });
    }
    if (order.status !== "pending") {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "Status pesanan tidak memungkinkan konfirmasi pembayaran" });
    }

    await client.query(
      `UPDATE payments SET status = 'paid', updated_at = CURRENT_TIMESTAMP
       WHERE order_id = $1`,
      [order.id],
    );
    await client.query(
      `UPDATE orders SET payment_status = 'paid', status = 'confirmed',
         handled_by = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [req.staff.id, order.id],
    );
    await client.query("COMMIT");
    return res.json({
      success: true,
      order: { orderNumber: req.params.orderNumber, status: "confirmed", paymentStatus: "paid" },
    });
  } catch (error) {
    if (client) {
      await client.query("ROLLBACK").catch((rollbackError) => {
        console.error("Rollback manual payment confirmation error:", rollbackError);
      });
    }
    console.error("Confirm manual order payment error:", error);
    return res.status(500).json({ success: false, message: "Gagal mengonfirmasi pembayaran pesanan" });
  } finally {
    client?.release();
  }
});

router.patch("/:orderNumber/status", requireStaff, async (req, res) => {
  const nextStatus = req.body?.status;
  if (
    typeof nextStatus !== "string"
    || !Object.values(ORDER_STATUS_TRANSITIONS).includes(nextStatus)
  ) {
    return res.status(400).json({ success: false, message: "Perubahan status pesanan tidak valid" });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const result = await client.query(
      `SELECT orders.id, orders.status, orders.payment_status
       FROM orders
       WHERE orders.order_number = $1
       FOR UPDATE`,
      [req.params.orderNumber],
    );
    if (result.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Pesanan tidak ditemukan" });
    }

    const order = result.rows[0];
    if (
      order.payment_status !== "paid"
      || ORDER_STATUS_TRANSITIONS[order.status] !== nextStatus
    ) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "Pesanan belum dapat dipindahkan ke status tersebut" });
    }

    if (nextStatus === "completed") {
      await client.query(
        `UPDATE orders
         SET status = $1, handled_by = $2, updated_at = CURRENT_TIMESTAMP,
           completed_at = CURRENT_TIMESTAMP
         WHERE id = $3`,
        [nextStatus, req.staff.id, order.id],
      );
    } else {
      await client.query(
        `UPDATE orders
         SET status = $1, handled_by = $2, updated_at = CURRENT_TIMESTAMP
         WHERE id = $3`,
        [nextStatus, req.staff.id, order.id],
      );
    }
    await client.query("COMMIT");
    return res.json({
      success: true,
      order: { orderNumber: req.params.orderNumber, status: nextStatus, paymentStatus: order.payment_status },
    });
  } catch (error) {
    if (client) {
      await client.query("ROLLBACK").catch((rollbackError) => {
        console.error("Rollback order status update error:", rollbackError);
      });
    }
    console.error("Update order status error:", error);
    return res.status(500).json({ success: false, message: "Gagal memperbarui status pesanan" });
  } finally {
    client?.release();
  }
});

router.get("/:orderNumber", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT orders.order_number, orders.total_amount, orders.status,
         orders.payment_status, payments.provider, payments.amount
       FROM orders
       JOIN payments ON payments.order_id = orders.id
       WHERE orders.order_number = $1`,
      [req.params.orderNumber],
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Pesanan tidak ditemukan" });
    }
    let order = result.rows[0];
    if (order.provider === "midtrans" && order.payment_status === "pending") {
      await syncMidtransPayment(
        order.order_number,
        Number(order.amount),
        order.payment_status,
      );
      const refreshed = await pool.query(
        `SELECT orders.order_number, orders.total_amount, orders.status,
           orders.payment_status, payments.provider
         FROM orders
         JOIN payments ON payments.order_id = orders.id
         WHERE orders.order_number = $1`,
        [req.params.orderNumber],
      );
      order = refreshed.rows[0];
    }
    return res.json({
      success: true,
      order: {
        orderNumber: order.order_number,
        totalAmount: Number(order.total_amount),
        status: order.status,
        paymentStatus: order.payment_status,
        paymentMethod: order.provider === "midtrans" ? "midtrans" : "cash",
      },
    });
  } catch (databaseError) {
    console.error("Fetch or sync order status error:", {
      message: databaseError.message,
      midtransStatusCode: databaseError.midtransStatusCode,
    });
    return res.status(502).json({
      success: false,
      message: databaseError.midtransStatusCode
        ? databaseError.message
        : "Status pembayaran belum dapat diverifikasi ke Midtrans. Silakan coba periksa kembali.",
    });
  }
});

export default router;
