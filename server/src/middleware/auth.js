import { verifyToken } from "../services/auth.js";

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ message: "Please sign in to continue" });
  }
  try {
    const payload = verifyToken(token);
    req.user = { id: payload.sub, role: payload.role };
    return next();
  } catch {
    return res
      .status(401)
      .json({ message: "Your session has expired, please sign in again" });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: "Please sign in to continue" });
    }
    if (!roles.includes(req.user.role)) {
      return res
        .status(403)
        .json({ message: "You do not have access to this area" });
    }
    return next();
  };
}
