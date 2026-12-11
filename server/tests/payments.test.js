import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import Stripe from "stripe";
import { createApp } from "../src/app.js";
import { starterCatalog } from "../src/data/catalog.js";
import { createMemoryOrderStore } from "../src/store/orders.js";
import { createMemoryProductStore } from "../src/store/products.js";
import { createMemoryStore } from "../src/store/users.js";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-for-payments";

const WEBHOOK_SECRET = "test-signing-secret";
// Signature checks run through the real SDK, offline. Only the
// Checkout API calls are faked, so no test touches Stripe's servers.
const realStripe = new Stripe("not-a-real-key");

const SHIPPING = {
  fullName: "Ayesha Khan",
  email: "ayesha@example.com",
  phone: "+92 300 1234567",
  address: "12 Main Boulevard, Gulberg",
  city: "Lahore",
  postalCode: "54000",
  country: "Pakistan",
};

function fakeStripe() {
  const sessions = new Map();
  const created = [];
  let counter = 0;
  return {
    created,
    sessions,
    checkout: {
      sessions: {
        async create(params, options) {
          counter += 1;
          const session = {
            id: `cs_test_${counter}`,
            url: `https://checkout.stripe.com/c/pay/cs_test_${counter}`,
            status: "open",
            params,
            options,
          };
          sessions.set(session.id, session);
          created.push(session);
          return session;
        },
        async retrieve(id) {
          const session = sessions.get(id);
          if (!session) throw new Error("No such checkout session");
          return session;
        },
      },
    },
    webhooks: realStripe.webhooks,
  };
}

async function startApp(appOptions) {
  const productStore = createMemoryProductStore(starterCatalog);
  const orderStore = createMemoryOrderStore();
  const server = createApp({
    store: createMemoryStore(),
    productStore,
    orderStore,
    clientUrl: "http://localhost:5173",
    ...appOptions,
  }).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  const register = async (name, email) => {
    const res = await fetch(`${base}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password: "password-123" }),
    });
    return (await res.json()).token;
  };
  const token = await register("Ayesha Khan", "ayesha@example.com");
  const otherToken = await register("Bilal Ahmed", "bilal@example.com");
  const products = (await (await fetch(`${base}/api/products?limit=50`)).json())
    .products;

  async function placeOrder(product) {
    const res = await fetch(`${base}/api/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        items: [{ productId: product.id, quantity: 1 }],
        shipping: SHIPPING,
      }),
    });
    assert.equal(res.status, 201);
    return (await res.json()).order;
  }

  return {
    base,
    token,
    otherToken,
    products,
    productStore,
    orderStore,
    placeOrder,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function call(ctx, method, path, { token, body } = {}) {
  const res = await fetch(`${ctx.base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

function signedEvent(type, session) {
  const payload = JSON.stringify({
    id: `evt_${Math.random().toString(36).slice(2)}`,
    type,
    data: { object: session },
  });
  const header = realStripe.webhooks.generateTestHeaderString({
    payload,
    secret: WEBHOOK_SECRET,
  });
  return { payload, header };
}

async function sendWebhook(ctx, type, session, headerOverride) {
  const { payload, header } = signedEvent(type, session);
  const res = await fetch(`${ctx.base}/api/payments/webhook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "stripe-signature": headerOverride || header,
    },
    body: payload,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const cheapProduct = (ctx) =>
  ctx.products.find((p) => p.price < 75 && p.stock >= 5);

describe("stripe checkout sessions", () => {
  let ctx;
  let stripe;
  before(async () => {
    stripe = fakeStripe();
    ctx = await startApp({
      stripeClient: stripe,
      stripeWebhookSecret: WEBHOOK_SECRET,
    });
  });
  after(() => ctx.close());

  test("session is built from the saved order total, shipping included", async () => {
    const product = cheapProduct(ctx);
    const order = await ctx.placeOrder(product);
    assert.ok(order.shippingCents > 0);

    const { status, body } = await call(
      ctx,
      "POST",
      `/api/orders/${order.id}/checkout-session`,
      { token: ctx.token }
    );
    assert.equal(status, 200);
    assert.match(body.url, /^https:\/\/checkout\.stripe\.com\//);

    const params = stripe.created.at(-1).params;
    const lineTotal = params.line_items.reduce(
      (sum, line) => sum + line.price_data.unit_amount * line.quantity,
      0
    );
    assert.equal(lineTotal, order.totalCents);
    assert.equal(params.mode, "payment");
    assert.equal(params.metadata.orderId, order.id);
    assert.equal(params.customer_email, SHIPPING.email);
    assert.match(params.success_url, /\?payment=success#\/order\//);
    assert.match(params.cancel_url, /\?payment=cancelled#\/order\//);

    // The session is stored, but the order is not paid yet.
    const saved = await ctx.orderStore.findById(order.id);
    assert.equal(saved.stripeSessionId, body.sessionId);
    assert.equal(saved.paymentStatus, "unpaid");
    assert.equal(saved.status, "pending_payment");

    // Asking again reuses the open session instead of a second page.
    const again = await call(
      ctx,
      "POST",
      `/api/orders/${order.id}/checkout-session`,
      { token: ctx.token }
    );
    assert.equal(again.body.url, body.url);
    assert.equal(stripe.created.length, 1);
  });

  test("only the order owner can start payment", async () => {
    const order = await ctx.placeOrder(cheapProduct(ctx));
    const guest = await call(
      ctx,
      "POST",
      `/api/orders/${order.id}/checkout-session`
    );
    assert.equal(guest.status, 401);
    const other = await call(
      ctx,
      "POST",
      `/api/orders/${order.id}/checkout-session`,
      { token: ctx.otherToken }
    );
    assert.equal(other.status, 404);
  });

  test("signed completed webhook marks the order paid, once", async () => {
    const order = await ctx.placeOrder(cheapProduct(ctx));
    const started = await call(
      ctx,
      "POST",
      `/api/orders/${order.id}/checkout-session`,
      { token: ctx.token }
    );
    const session = {
      id: started.body.sessionId,
      payment_status: "paid",
      amount_total: order.totalCents,
      currency: "usd",
      payment_intent: "pi_test_123",
      metadata: { orderId: order.id },
    };
    const first = await sendWebhook(ctx, "checkout.session.completed", session);
    assert.equal(first.status, 200);
    let saved = await ctx.orderStore.findById(order.id);
    assert.equal(saved.paymentStatus, "paid");
    assert.equal(saved.status, "confirmed");
    assert.equal(saved.stripePaymentIntentId, "pi_test_123");
    assert.ok(saved.paidAt);

    // Stripe retries webhooks, a repeat must change nothing.
    const repeat = await sendWebhook(ctx, "checkout.session.completed", session);
    assert.equal(repeat.status, 200);
    saved = await ctx.orderStore.findById(order.id);
    assert.equal(saved.paymentStatus, "paid");

    const repay = await call(
      ctx,
      "POST",
      `/api/orders/${order.id}/checkout-session`,
      { token: ctx.token }
    );
    assert.equal(repay.status, 409);
  });

  test("bad signatures and wrong amounts never mark an order paid", async () => {
    const order = await ctx.placeOrder(cheapProduct(ctx));
    const session = {
      id: "cs_test_forged",
      payment_status: "paid",
      amount_total: order.totalCents,
      currency: "usd",
      metadata: { orderId: order.id },
    };
    const forged = await sendWebhook(
      ctx,
      "checkout.session.completed",
      session,
      "t=1,v1=deadbeef"
    );
    assert.equal(forged.status, 400);
    assert.equal(
      (await ctx.orderStore.findById(order.id)).paymentStatus,
      "unpaid"
    );

    const wrongAmount = await sendWebhook(ctx, "checkout.session.completed", {
      ...session,
      amount_total: order.totalCents - 100,
    });
    assert.equal(wrongAmount.status, 200);
    assert.equal(
      (await ctx.orderStore.findById(order.id)).paymentStatus,
      "unpaid"
    );

    const unknown = await sendWebhook(ctx, "invoice.paid", { id: "in_1" });
    assert.equal(unknown.status, 200);
    assert.equal(unknown.body.received, true);
  });

  test("an expired unpaid session cancels the order and returns stock", async () => {
    const product = cheapProduct(ctx);
    const stockBefore = (await ctx.productStore.findById(product.id)).stock;
    const order = await ctx.placeOrder(product);
    assert.equal(
      (await ctx.productStore.findById(product.id)).stock,
      stockBefore - 1
    );
    const started = await call(
      ctx,
      "POST",
      `/api/orders/${order.id}/checkout-session`,
      { token: ctx.token }
    );
    const expired = await sendWebhook(ctx, "checkout.session.expired", {
      id: started.body.sessionId,
      payment_status: "unpaid",
      metadata: { orderId: order.id },
    });
    assert.equal(expired.status, 200);
    const saved = await ctx.orderStore.findById(order.id);
    assert.equal(saved.status, "cancelled");
    assert.equal(saved.paymentStatus, "failed");
    assert.equal(
      (await ctx.productStore.findById(product.id)).stock,
      stockBefore
    );

    const repay = await call(
      ctx,
      "POST",
      `/api/orders/${order.id}/checkout-session`,
      { token: ctx.token }
    );
    assert.equal(repay.status, 409);
  });
});

describe("without stripe keys", () => {
  let ctx;
  before(async () => {
    ctx = await startApp({ stripeClient: null, stripeWebhookSecret: "" });
  });
  after(() => ctx.close());

  test("payment answers honestly and charges nothing", async () => {
    const order = await ctx.placeOrder(cheapProduct(ctx));
    const { status, body } = await call(
      ctx,
      "POST",
      `/api/orders/${order.id}/checkout-session`,
      { token: ctx.token }
    );
    assert.equal(status, 503);
    assert.match(body.message, /not set up yet/);
    assert.match(body.message, /nothing was charged/);
    const saved = await ctx.orderStore.findById(order.id);
    assert.equal(saved.paymentStatus, "unpaid");
    assert.equal(saved.status, "pending_payment");
  });

  test("webhook endpoint reports it is not set up", async () => {
    const res = await fetch(`${ctx.base}/api/payments/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(res.status, 503);
  });
});
