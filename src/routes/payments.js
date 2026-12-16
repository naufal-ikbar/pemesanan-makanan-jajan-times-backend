import { createHash, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import pool from "../config/database.js";

const router = Router();

function isValidSignature(payload, serverKey) {
  const { order_id: orderId, status_code: statusCode, gross_amount: grossAmount, signature_key: signature } =
    payload || {};
  if (
    typeof orderId !== "string"
    || typeof statusCode !== "string"
    || typeof grossAmount !== "string"
    || typeof signature !== "string"
    || !/^[a-fA-F0-9]{128}$/.test(signature)
  ) {
    return false;
  }

  const expected = createHash("sha512")
    .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
    .digest();
  let provided;
  try {
    provided = Buffer.from(signature, "hex");
  } catch {
    return false;
  }
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function getPaymentStatus(notification) {
  if (
    notification.transaction_status === "settlement"
    && notification.status_code === "200"
    && (!notification.fraud_status || notification.fraud_status === "accept")
  ) {
    return "paid";
  }
  if (
    notification.transaction_status === "capture"
    && notification.status_code === "200"
    && notification.fraud_status === "accept"
  ) {
    return "paid";
  }
  if (notification.transaction_status === "pending") {
    return "pending";
  }
  if (["deny", "cancel", "expire"].includes(notification.transaction_status)) {
    return "failed";
  }
  return null;
}

router.post("/midtrans/notification", async (req, res) => {
  const signatureSecretKey = process.env.MIDTRANS_SIGNATURE_KEY;
  if (!signatureSecretKey) {
    return res.status(503).json({
      success: false,
      message: "Konfigurasi MIDTRANS_SIGNATURE_KEY belum tersedia",
    });
  }
  if (!isValidSignature(req.body, signatureSecretKey)) {
    return res.status(401).json({ success: false, message: "Signature notifikasi Midtrans tidak valid" });
  }

  const notification = req.body;
  const nextStatus = getPaymentStatus(notification);
  if (!nextStatus) {
    return res.status(200).json({ success: true, message: "Status transaksi tidak memerlukan perubahan" });
  }

  const amount = Number(notification.gross_amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ success: false, message: "Nominal notifikasi Midtrans tidak valid" });
  }

  let client;
  try {
    client = await pool.connect();
  } catch (databaseError) {
    console.error("Connect Midtrans notification database error:", databaseError);
    return res.status(500).json({ success: false, message: "Gagal menghubungkan database pembayaran" });
  }
  try {
    await client.query("BEGIN");
    const paymentResult = await client.query(
      `SELECT payments.id, payments.order_id, payments.amount, payments.status
       FROM payments
       WHERE payments.provider = 'midtrans' AND payments.provider_order_id = $1
       FOR UPDATE`,
      [notification.order_id],
    );
    
    if (paymentResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Transaksi Midtrans tidak ditemukan" });
    }

    const payment = paymentResult.rows[0];
    if (Number(payment.amount) !== amount) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: "Nominal notifikasi tidak sesuai pesanan" });
    }

    if (["pending", "unpaid"].includes(payment.status)) {
      await client.query(
        `UPDATE payments
         SET status = $1, provider_transaction_id = $2, payment_type = $3,
           updated_at = CURRENT_TIMESTAMP
         WHERE id = $4`,
        [
          nextStatus,
          notification.transaction_id || null,
          notification.payment_type || null,
          payment.id,
        ],
      );
      await client.query(
        `UPDATE orders
         SET payment_status = $1::varchar(20),
           status = CASE WHEN $1::text = 'paid' THEN 'confirmed'
             WHEN $1::text = 'failed' THEN 'cancelled' ELSE status END,
           updated_at = CURRENT_TIMESTAMP
         WHERE id = $2 AND payment_status IN ('pending', 'unpaid')`,
        [nextStatus, payment.order_id],
      );
    }

    await client.query("COMMIT");
    return res.status(200).json({ success: true });
  } catch (databaseError) {
    await client.query("ROLLBACK").catch((rollbackError) => {
      console.error("Rollback Midtrans notification error:", rollbackError);
    });
    console.error("Process Midtrans notification error:", databaseError);
    return res.status(500).json({ success: false, message: "Gagal memproses notifikasi Midtrans" });
  } finally {
    client.release();
  }
});

export default router;
