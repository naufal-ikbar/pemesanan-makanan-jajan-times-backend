import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pool from "../config/database.js";

const router = Router();

function getJwtSecret() {
  return process.env.JWT_SECRET || "jajan-times-development-secret";
}

router.post("/login", async (req, res) => {
  const { username, password, role } = req.body;

  if (!username || !password || !role) {
    return res.status(400).json({
      success: false,
      message: "Username, password, dan peran wajib diisi",
    });
  }

  if (!["admin", "kasir"].includes(role)) {
    return res.status(400).json({
      success: false,
      message: "Peran tidak valid",
    });
  }

  try {
    const result = await pool.query(
      "SELECT id, name, username, password, role FROM users WHERE username = $1",
      [username.trim()],
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Username atau password salah",
      });
    }

    const user = result.rows[0];

    if (user.role !== role) {
      return res.status(403).json({
        success: false,
        message: `Akun ini bukan akun ${role}`,
      });
    }

    const isBcryptHash = user.password.startsWith("$2");
    const passwordMatches = isBcryptHash
      ? await bcrypt.compare(password, user.password)
      : password === user.password;

    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: "Username atau password salah",
      });
    }

    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      getJwtSecret(),
      { expiresIn: "8h" },
    );

    return res.json({
      success: true,
      message: "Login berhasil",
      token,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({
      success: false,
      message: "Terjadi kesalahan pada server",
    });
  }
});

router.get("/me", async (req, res) => {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Token tidak ditemukan" });
  }

  try {
    const payload = jwt.verify(authorization.slice(7), getJwtSecret());
    const result = await pool.query(
      "SELECT id, name, username, role FROM users WHERE id = $1",
      [payload.id],
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, message: "Pengguna tidak ditemukan" });
    }

    return res.json({ success: true, user: result.rows[0] });
  } catch {
    return res.status(401).json({ success: false, message: "Token tidak valid atau kedaluwarsa" });
  }
});

export default router;
