import { Router } from "express";
import jwt from "jsonwebtoken";
import pool from "../config/database.js";

const router = Router();
const MAX_IMAGE_SIZE_BYTES = 2 * 1024 * 1024;
const productFields = `
  products.id, products.category_id, products.name, products.description,
  products.price, products.image, products.production_type,
  products.is_customizable, products.is_available,
  categories.name AS category_name
`;

function requireAdmin(req, res, next) {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Token admin tidak ditemukan" });
  }

  try {
    const payload = jwt.verify(
      authorization.slice(7),
      process.env.JWT_SECRET || "jajan-times-development-secret",
    );

    if (payload.role !== "admin") {
      return res.status(403).json({ success: false, message: "Hanya admin yang dapat mengubah produk" });
    }

    return next();
  } catch {
    return res.status(401).json({ success: false, message: "Token tidak valid atau kedaluwarsa" });
  }
}

function validateProduct(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Data produk tidak valid" };
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const categoryId = Number(body.category_id);
  const price = Number(body.price);

  if (!name || name.length > 150) {
    return { error: "Nama produk wajib diisi dan maksimal 150 karakter" };
  }
  if (!Number.isInteger(categoryId) || categoryId < 1) {
    return { error: "Kategori produk wajib dipilih" };
  }
  if (!Number.isFinite(price) || price < 0 || !/^\d{1,10}(\.\d{1,2})?$/.test(String(body.price))) {
    return { error: "Harga harus berupa angka positif dengan maksimal 2 angka desimal" };
  }
  if (body.production_type !== "ready" && body.production_type !== "by_order") {
    return { error: "Tipe produksi tidak valid" };
  }
  if (typeof body.is_customizable !== "boolean" || typeof body.is_available !== "boolean") {
    return { error: "Status kustomisasi dan ketersediaan harus dipilih" };
  }

  const description = body.description == null ? null : String(body.description).trim();
  const image = body.image == null ? null : String(body.image).trim();
  if (image?.startsWith("data:")) {
    const match = image.match(/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match) {
      return { error: "Data gambar harus berupa JPG, PNG, atau WebP yang valid" };
    }
    const imageBuffer = Buffer.from(match[1], "base64");
    if (
      imageBuffer.length > MAX_IMAGE_SIZE_BYTES
      || imageBuffer.toString("base64") !== match[1]
    ) {
      return { error: "Ukuran gambar maksimal 2 MB atau data gambar tidak valid" };
    }
  } else if (image && image.length > 255) {
    return { error: "URL gambar maksimal 255 karakter" };
  }

  return {
    value: {
      categoryId,
      name,
      description: description || null,
      price,
      image: image || null,
      productionType: body.production_type,
      isCustomizable: body.is_customizable,
      isAvailable: body.is_available,
    },
  };
}

router.get("/categories", async (_req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, name, description FROM categories ORDER BY name",
    );
    return res.json({ success: true, categories: result.rows });
  } catch (error) {
    console.error("Fetch product categories error:", error);
    return res.status(500).json({
      success: false,
      message: "Gagal mengambil daftar kategori",
    });
  }
});

router.post("/categories", requireAdmin, async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const description = req.body?.description == null ? null : String(req.body.description).trim();
  if (!name || name.length > 100) {
    return res.status(400).json({ success: false, message: "Nama kategori wajib diisi dan maksimal 100 karakter" });
  }

  try {
    const result = await pool.query(
      `INSERT INTO categories (name, description)
       VALUES ($1, $2)
       RETURNING id, name, description`,
      [name, description || null],
    );
    return res.status(201).json({ success: true, category: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ success: false, message: "Nama kategori sudah digunakan" });
    }
    console.error("Create category error:", error);
    return res.status(500).json({ success: false, message: "Gagal menambahkan kategori" });
  }
});

router.put("/categories/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const description = req.body?.description == null ? null : String(req.body.description).trim();
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ success: false, message: "ID kategori tidak valid" });
  }
  if (!name || name.length > 100) {
    return res.status(400).json({ success: false, message: "Nama kategori wajib diisi dan maksimal 100 karakter" });
  }

  try {
    const result = await pool.query(
      `UPDATE categories
       SET name = $1, description = $2, updated_at = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING id, name, description`,
      [name, description || null, id],
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Kategori tidak ditemukan" });
    }
    return res.json({ success: true, category: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ success: false, message: "Nama kategori sudah digunakan" });
    }
    console.error("Update category error:", error);
    return res.status(500).json({ success: false, message: "Gagal memperbarui kategori" });
  }
});

router.delete("/categories/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ success: false, message: "ID kategori tidak valid" });
  }

  try {
    const result = await pool.query("DELETE FROM categories WHERE id = $1 RETURNING id", [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Kategori tidak ditemukan" });
    }
    return res.json({ success: true, message: "Kategori berhasil dihapus" });
  } catch (error) {
    if (error.code === "23503") {
      return res.status(409).json({
        success: false,
        message: "Kategori tidak dapat dihapus karena masih digunakan oleh produk",
      });
    }
    console.error("Delete category error:", error);
    return res.status(500).json({ success: false, message: "Gagal menghapus kategori" });
  }
});

router.get("/stocks", async (_req, res) => {
  try {
    const result = await pool.query(`
      SELECT products.id AS product_id, products.name AS product_name,
        products.image, COALESCE(stocks.quantity, 0) AS quantity,
        stocks.updated_at
      FROM products
      LEFT JOIN stocks ON stocks.product_id = products.id
      ORDER BY products.name
    `);
    return res.json({ success: true, stocks: result.rows });
  } catch (error) {
    console.error("Fetch product stocks error:", error);
    return res.status(500).json({ success: false, message: "Gagal mengambil daftar stok" });
  }
});

router.put("/stocks/:productId", requireAdmin, async (req, res) => {
  const productId = Number(req.params.productId);
  const quantity = Number(req.body?.quantity);
  if (!Number.isInteger(productId) || productId < 1) {
    return res.status(400).json({ success: false, message: "ID produk tidak valid" });
  }
  if (!Number.isInteger(quantity) || quantity < 0) {
    return res.status(400).json({ success: false, message: "Stok harus berupa bilangan bulat minimal 0" });
  }

  try {
    const result = await pool.query(
      `INSERT INTO stocks (product_id, quantity)
       VALUES ($1, $2)
       ON CONFLICT (product_id)
       DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = CURRENT_TIMESTAMP
       RETURNING product_id, quantity, updated_at`,
      [productId, quantity],
    );
    return res.json({ success: true, stock: result.rows[0] });
  } catch (error) {
    if (error.code === "23503") {
      return res.status(404).json({ success: false, message: "Produk tidak ditemukan" });
    }
    console.error("Update product stock error:", error);
    return res.status(500).json({ success: false, message: "Gagal memperbarui stok produk" });
  }
});

router.get("/", async (_req, res) => {
  try {
    const result = await pool.query(`
      SELECT ${productFields}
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

router.get("/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ success: false, message: "ID produk tidak valid" });
  }

  try {
    const result = await pool.query(
      `SELECT ${productFields}
       FROM products
       JOIN categories ON categories.id = products.category_id
       WHERE products.id = $1`,
      [id],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Produk tidak ditemukan" });
    }

    return res.json({ success: true, product: result.rows[0] });
  } catch (error) {
    console.error("Fetch product error:", error);
    return res.status(500).json({ success: false, message: "Gagal mengambil data produk" });
  }
});

router.post("/", requireAdmin, async (req, res) => {
  const { value, error } = validateProduct(req.body);
  if (error) {
    return res.status(400).json({ success: false, message: error });
  }

  try {
    const result = await pool.query(
      `INSERT INTO products (
         category_id, name, description, price, image, production_type,
         is_customizable, is_available
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, category_id, name, description, price, image,
         production_type, is_customizable, is_available`,
      [
        value.categoryId,
        value.name,
        value.description,
        value.price,
        value.image,
        value.productionType,
        value.isCustomizable,
        value.isAvailable,
      ],
    );

    return res.status(201).json({ success: true, product: result.rows[0] });
  } catch (error) {
    if (error.code === "23503") {
      return res.status(400).json({ success: false, message: "Kategori yang dipilih tidak ditemukan" });
    }
    console.error("Create product error:", error);
    return res.status(500).json({ success: false, message: "Gagal menambahkan produk" });
  }
});

router.put("/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ success: false, message: "ID produk tidak valid" });
  }

  const { value, error } = validateProduct(req.body);
  if (error) {
    return res.status(400).json({ success: false, message: error });
  }

  try {
    const result = await pool.query(
      `UPDATE products
       SET category_id = $1, name = $2, description = $3, price = $4,
         image = $5, production_type = $6, is_customizable = $7,
         is_available = $8, updated_at = CURRENT_TIMESTAMP
       WHERE id = $9
       RETURNING id, category_id, name, description, price, image,
         production_type, is_customizable, is_available`,
      [
        value.categoryId,
        value.name,
        value.description,
        value.price,
        value.image,
        value.productionType,
        value.isCustomizable,
        value.isAvailable,
        id,
      ],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Produk tidak ditemukan" });
    }

    return res.json({ success: true, product: result.rows[0] });
  } catch (error) {
    if (error.code === "23503") {
      return res.status(400).json({ success: false, message: "Kategori yang dipilih tidak ditemukan" });
    }
    console.error("Update product error:", error);
    return res.status(500).json({ success: false, message: "Gagal memperbarui produk" });
  }
});

router.delete("/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ success: false, message: "ID produk tidak valid" });
  }

  try {
    const result = await pool.query("DELETE FROM products WHERE id = $1 RETURNING id", [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Produk tidak ditemukan" });
    }
    return res.json({ success: true, message: "Produk berhasil dihapus" });
  } catch (error) {
    console.error("Delete product error:", error);
    return res.status(500).json({ success: false, message: "Gagal menghapus produk" });
  }
});

export default router;
