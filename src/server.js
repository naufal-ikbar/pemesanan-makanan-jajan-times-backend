import express from "express";
import dotenv from "dotenv";

import pool from "./config/database.js";
import authRoutes from "./routes/auth.js";
import orderRoutes from "./routes/orders.js";
import paymentRoutes from "./routes/payments.js";
import productRoutes from "./routes/products.js";
import recommendationRoutes from "./routes/recommendations.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;
const allowedOrigins = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5174",
  "https://dashboard-makanan-jajan-times-backe.vercel.app/"
]);
const customerFrontendUrl =
  process.env.CUSTOMER_FRONTEND_URL || process.env.ADMIN_FRONTEND_URL;
if (customerFrontendUrl) {
  allowedOrigins.add(new URL(customerFrontendUrl).origin);
}

app.use((req, res, next) => {
  if (allowedOrigins.has(req.headers.origin)) {
    res.header("Access-Control-Allow-Origin", req.headers.origin);
  }
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.use(express.json({ limit: "3mb" }));

app.get("/", (req, res) => {
  res.json({ message: "API Express berhasil dijalankan!" });
});

app.get("/db-test", async (req, res) => {
  try {
    const result = await pool.query("SELECT NOW()");
    res.json({
      success: true,
      message: "Berhasil terhubung ke PostgreSQL!",
      time: result.rows[0].now,
    });
  } catch (error) {
    console.error(error.message);
    res.status(500).json({ success: false, message: "Gagal terhubung ke database" });
  }
});

app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/recommendations", recommendationRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/payments", paymentRoutes);

app.listen(PORT, () => {
  console.log(`Server berjalan di http://localhost:${PORT}`);
});
