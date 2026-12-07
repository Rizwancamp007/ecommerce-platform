// Small in-memory rate limiter for the auth and checkout routes.
// Good enough for a single server instance; a shared store would be
// needed behind multiple instances.
export function rateLimit({ windowMs = 15 * 60 * 1000, max = 30 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || req.socket?.remoteAddress || "unknown";
    const entry = hits.get(key);
    if (!entry || now - entry.start > windowMs) {
      hits.set(key, { start: now, count: 1 });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      return res.status(429).json({
        message: "Too many attempts, please wait a few minutes and try again",
      });
    }
    return next();
  };
}
