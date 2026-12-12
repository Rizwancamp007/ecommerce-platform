import { randomBytes } from "node:crypto";
import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import {
  priceOrder,
  validateOrderItems,
  validateShipping,
} from "../services/orders.js";
import { publicOrder } from "../store/orders.js";

function newOrderNumber() {
  const stamp = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return `SH-${stamp}-${randomBytes(3).toString("hex").toUpperCase()}`;
}

export function orderRoutes(orderStore, productStore, { checkoutRateLimit, payments } = {}) {
  const router = Router();
  const checkoutLimit =
    checkoutRateLimit || rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });

  router.post(
    "/",
    requireAuth,
    checkoutLimit,
    asyncHandler(async (req, res) => {
      const paymentMethod = String(req.body?.paymentMethod || "stripe");
      if (paymentMethod !== "stripe") {
        return res
          .status(400)
          .json({ message: "That payment method is not available yet" });
      }
      const clientRequestId = String(req.body?.clientRequestId || "").slice(0, 80);
      const existing = await orderStore.findByClientRequest(
        req.user.id,
        clientRequestId
      );
      if (existing) {
        return res.json({ order: publicOrder(existing), duplicate: true });
      }

      const { lines, error: itemsError } = validateOrderItems(req.body?.items);
      if (itemsError) return res.status(400).json({ message: itemsError });
      const { shipping, error: shippingError } = validateShipping(
        req.body?.shipping
      );
      if (shippingError) return res.status(400).json({ message: shippingError });

      const productsById = new Map();
      for (const line of lines) {
        const product = await productStore.findById(line.productId);
        if (product) productsById.set(line.productId, product);
      }
      const priced = priceOrder(lines, productsById);
      if (priced.error) return res.status(409).json({ message: priced.error });

      // Reserve the stock line by line. If a later line loses a race,
      // put the earlier lines back so nothing is held for no order.
      const reserved = [];
      for (const item of priced.items) {
        const ok = await productStore.decrementStock(item.productId, item.quantity);
        if (!ok) {
          for (const held of reserved) {
            await productStore.restoreStock(held.productId, held.quantity);
          }
          return res.status(409).json({
            message: `Only a few left of ${item.name}, please review your cart`,
          });
        }
        reserved.push(item);
      }

      let order;
      try {
        order = await orderStore.create({
          orderNumber: newOrderNumber(),
          userId: req.user.id,
          items: priced.items,
          shipping,
          subtotalCents: priced.subtotalCents,
          shippingCents: priced.shippingCents,
          totalCents: priced.totalCents,
          currency: "usd",
          paymentMethod,
          paymentStatus: "unpaid",
          status: "pending_payment",
          stripeSessionId: "",
          stripePaymentIntentId: "",
          paidAt: null,
          shippedAt: null,
          deliveredAt: null,
          cancelledAt: null,
          stockRestored: false,
          clientRequestId,
        });
      } catch (err) {
        for (const held of reserved) {
          await productStore.restoreStock(held.productId, held.quantity);
        }
        throw err;
      }
      return res.status(201).json({ order: publicOrder(order) });
    })
  );

  // Opens the Stripe payment page for a saved, unpaid order. The
  // order is only marked paid later, by the signed webhook.
  router.post(
    "/:id/checkout-session",
    requireAuth,
    checkoutLimit,
    asyncHandler(async (req, res) => {
      const order = await orderStore.findById(req.params.id);
      if (!order || order.userId !== req.user.id) {
        return res.status(404).json({ message: "Order not found" });
      }
      if (order.paymentStatus === "paid") {
        return res.status(409).json({ message: "This order is already paid" });
      }
      if (order.status === "cancelled") {
        return res
          .status(409)
          .json({ message: "This order was cancelled, please place a new one" });
      }
      if (!payments?.checkoutConfigured) {
        return res.status(503).json({
          message:
            "Card payment is not set up yet, so nothing was charged. Your order is saved and awaiting payment.",
        });
      }

      // Reuse the open session from an earlier attempt instead of
      // stacking up payment pages for the same order.
      if (order.stripeSessionId) {
        try {
          const existing = await payments.retrieveCheckoutSession(
            order.stripeSessionId
          );
          if (existing.status === "open" && existing.url) {
            return res.json({ url: existing.url, sessionId: existing.id });
          }
          if (existing.status === "complete") {
            return res.status(409).json({
              message:
                "Payment for this order is already being confirmed, please check the order in a moment",
            });
          }
        } catch {
          // A stale session id should not block a fresh payment page.
        }
      }

      let session;
      try {
        session = await payments.createCheckoutSession(order);
      } catch (err) {
        console.error("Stripe checkout session failed:", err.message);
        return res.status(502).json({
          message: "Could not start payment just now, please try again",
        });
      }
      // Only an order still awaiting payment gets the new session, so
      // a cancel that landed while Stripe was answering is not undone.
      const saved = await orderStore.updateIfStatus(
        String(order.id ?? order._id),
        ["pending_payment"],
        { stripeSessionId: session.id, paymentStatus: "unpaid" }
      );
      if (!saved) {
        return res.status(409).json({
          message: "This order was cancelled, please place a new one",
        });
      }
      return res.json({ url: session.url, sessionId: session.id });
    })
  );

  router.get(
    "/",
    requireAuth,
    asyncHandler(async (req, res) => {
      const orders = await orderStore.listByUser(req.user.id);
      return res.json({ orders: orders.map(publicOrder) });
    })
  );

  router.get(
    "/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      const order = await orderStore.findById(req.params.id);
      // Someone else's order reads as not found, not as forbidden.
      if (!order || (order.userId !== req.user.id && req.user.role !== "admin")) {
        return res.status(404).json({ message: "Order not found" });
      }
      return res.json({ order: publicOrder(order) });
    })
  );

  return router;
}
