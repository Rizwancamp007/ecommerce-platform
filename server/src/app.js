import cors from "cors";
import express from "express";
import { adminRoutes } from "./routes/admin.js";
import { authRoutes } from "./routes/auth.js";
import { orderRoutes } from "./routes/orders.js";
import { paymentRoutes } from "./routes/payments.js";
import { productRoutes } from "./routes/products.js";
import { createPaymentService } from "./services/payments.js";
import { createMemoryOrderStore } from "./store/orders.js";
import { createMemoryProductStore } from "./store/products.js";

export function createApp({
  store,
  productStore,
  orderStore,
  authRateLimit,
  checkoutRateLimit,
  payments,
  stripeClient,
  stripeSecretKey,
  stripeWebhookSecret,
  clientUrl,
} = {}) {
  const app = express();

  app.use(cors({ origin: clientUrl || process.env.CLIENT_URL || "http://localhost:5173" }));

  const orders = orderStore || createMemoryOrderStore();
  const products = productStore || createMemoryProductStore();
  const paymentService =
    payments ||
    createPaymentService({
      stripeClient,
      secretKey: stripeSecretKey,
      webhookSecret: stripeWebhookSecret,
      clientUrl,
    });
  // Mounted before the JSON parser: the webhook signature is checked
  // against the raw request body Stripe sent.
  app.use("/api/payments", paymentRoutes(orders, products, paymentService));

  app.use(express.json({ limit: "1mb" }));
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    next();
  });

  app.get("/health", (req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/", (req, res) => {
    res.json({ message: "E-Commerce Platform API" });
  });

  app.use("/api/auth", authRoutes(store, { authRateLimit }));
  app.use("/api/products", productRoutes(products));
  app.use(
    "/api/orders",
    orderRoutes(orders, products, {
      checkoutRateLimit,
      payments: paymentService,
    })
  );
  app.use("/api/admin", adminRoutes(orders, products));

  // Unknown paths still answer JSON, so the client never gets an HTML
  // error page it can't show.
  app.use((req, res) => {
    res.status(404).json({ message: "Not found" });
  });

  app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") {
      return res.status(400).json({
        message: "That request wasn't valid, please try again",
      });
    }
    if (err.type === "entity.too.large") {
      return res.status(413).json({ message: "That request was too large" });
    }
    // A duplicate email can still slip past the check above if two
    // registrations land at the same moment.
    if (err.code === 11000) {
      const field = Object.keys(err.keyPattern || {})[0];
      return res.status(409).json({
        message:
          field === "slug"
            ? "A product with this slug already exists"
            : "An account with this email already exists",
      });
    }
    console.error(err);
    return res
      .status(500)
      .json({ message: "Something went wrong, please try again" });
  });

  return app;
}
