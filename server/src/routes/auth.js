import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import {
  checkPassword,
  hashPassword,
  signToken,
  validateLogin,
  validateRegister,
} from "../services/auth.js";
import { publicUser } from "../store/users.js";

export function authRoutes(store, { authRateLimit } = {}) {
  const router = Router();
  const limiter = rateLimit(authRateLimit);

  router.post(
    "/register",
    limiter,
    asyncHandler(async (req, res) => {
      const error = validateRegister(req.body);
      if (error) return res.status(400).json({ message: error });

      const name = String(req.body.name).trim();
      const email = String(req.body.email).trim().toLowerCase();

      const existing = await store.findByEmail(email);
      if (existing) {
        return res
          .status(409)
          .json({ message: "An account with this email already exists" });
      }

      // Role always starts as customer. Admin accounts come from the
      // seed script, never from a public request body.
      const user = await store.create({
        name,
        email,
        passwordHash: await hashPassword(req.body.password),
        role: "customer",
      });
      return res
        .status(201)
        .json({ token: signToken(user), user: publicUser(user) });
    })
  );

  router.post(
    "/login",
    limiter,
    asyncHandler(async (req, res) => {
      const error = validateLogin(req.body);
      if (error) return res.status(400).json({ message: error });

      const email = String(req.body.email).trim().toLowerCase();
      const user = await store.findByEmail(email);
      // Same message either way, so the form does not reveal which
      // emails have accounts.
      if (!user || !(await checkPassword(req.body.password, user.passwordHash))) {
        return res
          .status(401)
          .json({ message: "Invalid email or password" });
      }
      return res.json({ token: signToken(user), user: publicUser(user) });
    })
  );

  router.get(
    "/me",
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = await store.findById(req.user.id);
      if (!user) {
        return res.status(401).json({ message: "Please sign in to continue" });
      }
      return res.json({ user: publicUser(user) });
    })
  );

  return router;
}
