import Stripe from "stripe";

// Stripe Checkout, wrapped so the routes never touch the SDK directly
// and tests can hand in a fake client. Without a secret key there is
// no client and checkout answers honestly instead of faking success.
export function createPaymentService({
  stripeClient,
  secretKey = process.env.STRIPE_SECRET_KEY || "",
  webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || "",
  clientUrl = process.env.CLIENT_URL || "http://localhost:5173",
} = {}) {
  const client =
    stripeClient !== undefined
      ? stripeClient
      : secretKey
        ? new Stripe(secretKey)
        : null;
  const baseUrl = String(clientUrl).replace(/\/+$/, "");

  return {
    // Card payment can only start when a key is configured.
    get checkoutConfigured() {
      return Boolean(client);
    },
    // Webhooks need the signing secret as well as the client, which
    // verifies the signature.
    get webhookConfigured() {
      return Boolean(client && webhookSecret);
    },

    // Line items come from the saved order, whose prices were already
    // taken from the catalog on the server. The browser never sends
    // amounts to Stripe.
    async createCheckoutSession(order) {
      const orderId = String(order.id ?? order._id);
      const lineItems = order.items.map((item) => ({
        quantity: item.quantity,
        price_data: {
          currency: order.currency || "usd",
          unit_amount: item.priceCents,
          product_data: {
            name: item.name,
            ...(item.imageUrl?.startsWith("https://")
              ? { images: [item.imageUrl] }
              : {}),
          },
        },
      }));
      if (order.shippingCents > 0) {
        lineItems.push({
          quantity: 1,
          price_data: {
            currency: order.currency || "usd",
            unit_amount: order.shippingCents,
            product_data: { name: "Shipping" },
          },
        });
      }
      return client.checkout.sessions.create(
        {
          mode: "payment",
          line_items: lineItems,
          customer_email: order.shipping?.email || undefined,
          client_reference_id: orderId,
          metadata: {
            orderId,
            orderNumber: order.orderNumber,
            userId: String(order.userId),
          },
          payment_intent_data: {
            metadata: { orderId, orderNumber: order.orderNumber },
          },
          // The query string sits before the hash route so the client
          // can tell a payment return from a normal visit.
          success_url: `${baseUrl}/?payment=success#/order/${orderId}`,
          cancel_url: `${baseUrl}/?payment=cancelled#/order/${orderId}`,
        },
        // A retry of the same request returns the same session
        // instead of opening a second one for the same order state.
        { idempotencyKey: `checkout-${orderId}-${order.updatedAt || ""}` }
      );
    },

    async retrieveCheckoutSession(sessionId) {
      return client.checkout.sessions.retrieve(sessionId);
    },

    // Throws when the signature does not match the raw body.
    constructWebhookEvent(rawBody, signature) {
      return client.webhooks.constructEvent(rawBody, signature, webhookSecret);
    },
  };
}
