import "dotenv/config";
import bcrypt from "bcryptjs";
import pool from "../src/config/database.js";

const [, , username, password, role = "kasir", name = username] = process.argv;

if (!username || !password) {
  console.error("Penggunaan: node scripts/create-user.js <username> <password> [admin|kasir] [nama]");
  process.exit(1);
}

if (!["admin", "kasir"].includes(role)) {
  console.error("Peran harus admin atau kasir");
  process.exit(1);
}

try {
  const hash = await bcrypt.hash(password, 12);
  const result = await pool.query(
    `INSERT INTO users (name, username, password, role)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (username)
     DO UPDATE SET name = EXCLUDED.name, password = EXCLUDED.password, role = EXCLUDED.role
     RETURNING id, name, username, role`,
    [name, username, hash, role],
  );

  console.log("Pengguna berhasil dibuat/diperbarui:");
  console.log(result.rows[0]);
} catch (error) {
  console.error("Gagal membuat pengguna:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
