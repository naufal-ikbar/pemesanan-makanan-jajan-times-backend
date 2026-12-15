import { randomUUID } from "node:crypto";
import { Router } from "express";
import pool from "../config/database.js";

const router = Router();
const MAX_ORDER_ITEMS = 50;

function validateOrder(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Data pesanan tidak valid" };
  }

  const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";
  const paymentMethod = body.paymentMethod;
  const items = body.items;

  if (!customerName || customerName.length > 150) {
    return { error: "Nama pelanggan wajib diisi dan maksimal 150 karakter" };
  }
  if (!/^[0-9+() -]{8,20}$/.test(phone)) {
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
    frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
  };
}

async function createSnapTransaction(config, order, customer, items) {
  const finishUrl = new URL("/checkout", config.frontendUrl);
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

  const productIds = value.items.map((item) => item.productId);
  let products;
  try {
    const result = await pool.query(
      `SELECT id, name, price
       FROM products
       WHERE id = ANY($1::integer[]) AND is_available = true`,
      [productIds],
    );
    products = result.rows;
  } catch (databaseError) {
    console.error("Fetch order products error:", databaseError);
    return res.status(500).json({ success: false, message: "Gagal memeriksa produk pesanan" });
  }

  if (products.length !== productIds.length) {
    return res.status(409).json({
      success: false,
      message: "Satu atau lebih produk tidak tersedia. Perbarui keranjang dan coba lagi.",
    });
  }

  const productById = new Map(products.map((product) => [product.id, product]));
  const orderItems = value.items.map(({ productId, quantity }) => {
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
  const total = totalCents / 100;

  if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
    return res.status(400).json({ success: false, message: "Total pesanan tidak valid" });
  }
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

router.get("/:orderNumber", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT orders.order_number, orders.total_amount, orders.status,
         orders.payment_status, payments.provider
       FROM orders
       JOIN payments ON payments.order_id = orders.id
       WHERE orders.order_number = $1`,
      [req.params.orderNumber],
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Pesanan tidak ditemukan" });
    }
    const order = result.rows[0];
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
    console.error("Fetch order status error:", databaseError);
    return res.status(500).json({ success: false, message: "Gagal mengambil status pesanan" });
  }
});

export default router;
