import jwt from "jsonwebtoken";

const getJwtSecret = () => process.env.JWT_SECRET || "jajan-times-development-secret";

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    const authorization = req.headers.authorization;
    if (!authorization?.startsWith("Bearer ")) {
      return res.status(401).json({ success: false, message: "Token tidak ditemukan" });
    }

    let user;
    try {
      user = jwt.verify(authorization.slice(7), getJwtSecret());
    } catch {
      return res.status(401).json({ success: false, message: "Token tidak valid atau kedaluwarsa" });
    }

    if (
      !user
      || typeof user !== "object"
      || !Number.isInteger(user.id)
      || typeof user.role !== "string"
    ) {
      return res.status(401).json({ success: false, message: "Token tidak valid atau kedaluwarsa" });
    }
    if (!allowedRoles.includes(user.role)) {
      return res.status(403).json({ success: false, message: "Anda tidak memiliki izin untuk mengakses fitur ini" });
    }

    req.staff = user;
    return next();
  };
}

export const requireAdmin = requireRole("admin");
export const requireStaff = requireRole("admin", "kasir");
