import { Router, raw } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { cancelOrder } from "../services/orders.js";

// Stripe calls this endpoint directly, with no login. The signature
// check against the untouched request body is what proves the call
// really came from Stripe, so this route reads raw bytes and is
// mounted before the JSON body parser.
export function paymentRoutes(orderStore, productStore, payments) {
  const router = Router();

  router.post(
    "/webhook",
    raw({ type: "application/json", limit: "1mb" }),
    asyncHandler(async (req, res) => {
      if (!payments.webhookConfigured) {
        return res
          .status(503)
          .json({ message: "Payment webhooks are not set up yet" });
      }
      let event;
      try {
        event = payments.constructWebhookEvent(
          req.body,
          req.headers["stripe-signature"]
        );
      } catch {
        return res.status(400).json({ message: "Invalid webhook signature" });
      }

      const session = event.data?.object || {};
      if (
        event.type === "checkout.session.completed" ||
        event.type === "checkout.session.async_payment_succeeded"
      ) {
        await markPaid(orderStore, session);
      } else if (
        event.type === "checkout.session.expired" ||
        event.type === "checkout.session.async_payment_failed"
      ) {
        await releaseUnpaid(orderStore, productStore, session);
      }
      // Anything else is acknowledged so Stripe stops retrying it.
      return res.json({ received: true });
    })
  );

  return router;
}

async function findSessionOrder(orderStore, session) {
  const orderId = session.metadata?.orderId || session.client_reference_id;
  if (orderId) {
    const order = await orderStore.findById(orderId);
    if (order) return order;
  }
  if (session.id && orderStore.findByStripeSessionId) {
    return orderStore.findByStripeSessionId(session.id);
  }
  return null;
}

// The order only counts as paid when Stripe says the session was
// paid, for the exact total the server saved. A success redirect on
// its own never marks anything paid.
async function markPaid(orderStore, session) {
  if (session.payment_status !== "paid") return;
  const order = await findSessionOrder(orderStore, session);
  if (!order || order.paymentStatus === "paid") return;
  if (
    session.amount_total !== order.totalCents ||
    String(session.currency || "").toLowerCase() !==
      String(order.currency || "usd").toLowerCase()
  ) {
    console.error(
      `Stripe amount mismatch for order ${order.orderNumber}, not marking paid`
    );
    return;
  }
  // Claimed from awaiting payment only: if the order was cancelled
  // while the customer was paying, it stays cancelled and the payment
  // needs a manual refund instead of quietly reviving the order.
  const updated = await orderStore.updateIfStatus(
    String(order.id ?? order._id),
    ["pending_payment"],
    {
      paymentStatus: "paid",
      status: "confirmed",
      stripeSessionId: session.id || order.stripeSessionId || "",
      stripePaymentIntentId:
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id || order.stripePaymentIntentId || "",
      paidAt: new Date().toISOString(),
    }
  );
  if (!updated) {
    console.error(
      `Stripe payment for order ${order.orderNumber} arrived after it left awaiting payment, check for a refund`
    );
  }
}

// A session that expires unpaid gives the reserved stock back and
// closes the order, unless a newer session has replaced it since.
async function releaseUnpaid(orderStore, productStore, session) {
  const order = await findSessionOrder(orderStore, session);
  if (!order || order.paymentStatus === "paid") return;
  if (order.status !== "pending_payment") return;
  if (session.id && order.stripeSessionId && session.id !== order.stripeSessionId) {
    return;
  }
  // Shared with the admin cancel, so the stock comes back once even
  // if both happen for the same order.
  await cancelOrder(orderStore, productStore, order, {
    paymentStatus: "failed",
  });
}
