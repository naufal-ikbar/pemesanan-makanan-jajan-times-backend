import { Router } from "express";
import pool from "../config/database.js";

const router = Router();

router.get("/", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT products.id, products.name, products.description, products.price,
        products.image, products.production_type, products.is_customizable, products.is_available,
        categories.name AS category_name
      FROM products
      JOIN categories ON categories.id = products.category_id
      ORDER BY products.created_at DESC, products.id
    `);

    return res.json({ success: true, products: result.rows });
  } catch (error) {
    console.error("Fetch products error:", error);
    return res.status(500).json({
      success: false,
      message: "Gagal mengambil daftar produk",
    });
  }
});

export default router;
