import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createApp } from "../src/app.js";
import { starterCatalog } from "../src/data/catalog.js";
import { hashPassword } from "../src/services/auth.js";
import {
  canTransition,
  summarizeOrders,
} from "../src/services/orderStatus.js";
import { createMemoryOrderStore } from "../src/store/orders.js";
import { createMemoryProductStore } from "../src/store/products.js";
import { createMemoryStore } from "../src/store/users.js";

process.env.JWT_SECRET = "test-secret-for-admin-tests";

let base;
let server;
let adminToken;
let customerToken;
let otherToken;
let products;
const productStore = createMemoryProductStore(starterCatalog);
const orderStore = createMemoryOrderStore();

const SHIPPING = {
  fullName: "Ayesha Khan",
  email: "ayesha@example.com",
  phone: "+92 300 1234567",
  address: "12 Main Boulevard, Gulberg",
  city: "Lahore",
  postalCode: "54000",
  country: "Pakistan",
};

before(async () => {
  const store = createMemoryStore();
  await store.create({
    name: "Store Admin",
    email: "admin@shopora.test",
    passwordHash: await hashPassword("admin-pass-123"),
    role: "admin",
  });
  await new Promise((resolve) => {
    server = createApp({ store, productStore, orderStore }).listen(0, () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
  const auth = async (path, body) => {
    const res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return (await res.json()).token;
  };
  adminToken = await auth("/api/auth/login", {
    email: "admin@shopora.test",
    password: "admin-pass-123",
  });
  customerToken = await auth("/api/auth/register", {
    name: "Ayesha Khan",
    email: "ayesha@example.com",
    password: "password-123",
  });
  otherToken = await auth("/api/auth/register", {
    name: "Bilal Ahmed",
    email: "bilal@example.com",
    password: "password-123",
  });
  products = (await (await fetch(`${base}/api/products?limit=50`)).json())
    .products;
});

after(() => new Promise((resolve) => server.close(resolve)));

async function call(method, path, { body, token } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const stocked = () => products.find((p) => p.stock >= 10);

async function placeOrder(token = customerToken, quantity = 1) {
  const product = stocked();
  const { status, body } = await call("POST", "/api/orders", {
    token,
    body: { items: [{ productId: product.id, quantity }], shipping: SHIPPING },
  });
  assert.equal(status, 201);
  return { order: body.order, product };
}

// Payment itself is covered by the webhook tests; here the order is
// put in the paid state the webhook would leave it in.
async function markPaid(order) {
  await orderStore.update(order.id, {
    paymentStatus: "paid",
    status: "confirmed",
    paidAt: new Date().toISOString(),
  });
}

const setStatus = (id, status, token = adminToken) =>
  call("PATCH", `/api/admin/orders/${id}/status`, { token, body: { status } });

describe("order status rules", () => {
  test("only forward moves are allowed", () => {
    assert.equal(canTransition("pending_payment", "cancelled"), true);
    assert.equal(canTransition("pending_payment", "shipped"), false);
    assert.equal(canTransition("pending_payment", "confirmed"), false);
    assert.equal(canTransition("confirmed", "shipped"), true);
    assert.equal(canTransition("confirmed", "cancelled"), true);
    assert.equal(canTransition("confirmed", "delivered"), false);
    assert.equal(canTransition("shipped", "delivered"), true);
    assert.equal(canTransition("shipped", "cancelled"), false);
    for (const next of ["pending_payment", "confirmed", "shipped", "delivered", "cancelled"]) {
      assert.equal(canTransition("delivered", next), false);
      assert.equal(canTransition("cancelled", next), false);
    }
  });

  test("revenue counts paid, uncancelled orders only", () => {
    const stats = summarizeOrders([
      { status: "confirmed", paymentStatus: "paid", totalCents: 10000, items: [{ quantity: 2 }] },
      { status: "delivered", paymentStatus: "paid", totalCents: 5000, items: [{ quantity: 1 }] },
      { status: "pending_payment", paymentStatus: "unpaid", totalCents: 99900, items: [{ quantity: 9 }] },
      { status: "cancelled", paymentStatus: "paid", totalCents: 77700, items: [{ quantity: 7 }] },
      { status: "cancelled", paymentStatus: "failed", totalCents: 55500, items: [{ quantity: 5 }] },
    ]);
    assert.equal(stats.revenueCents, 15000);
    assert.equal(stats.paidOrders, 2);
    assert.equal(stats.unitsSold, 3);
    assert.equal(stats.totalOrders, 5);
    assert.equal(stats.byStatus.cancelled, 2);
    assert.equal(stats.byStatus.pending_payment, 1);
  });
});

describe("admin dashboard", () => {
  test("guests and customers cannot reach admin routes", async () => {
    const { order } = await placeOrder();
    for (const [method, path, body] of [
      ["GET", "/api/admin/stats", undefined],
      ["GET", "/api/admin/orders", undefined],
      ["PATCH", `/api/admin/orders/${order.id}/status`, { status: "cancelled" }],
    ]) {
      assert.equal((await call(method, path, { body })).status, 401);
      assert.equal(
        (await call(method, path, { body, token: customerToken })).status,
        403
      );
    }
    assert.equal((await orderStore.findById(order.id)).status, "pending_payment");
  });

  test("an unpaid order cannot be shipped or delivered", async () => {
    const { order } = await placeOrder();
    assert.equal(order.shippedAt, null);
    assert.equal(order.deliveredAt, null);
    assert.equal(order.cancelledAt, null);
    for (const next of ["shipped", "delivered", "confirmed", "pending_payment"]) {
      const { status, body } = await setStatus(order.id, next);
      assert.equal(status, 409, next);
      assert.ok(body.message);
    }
    const bad = await setStatus(order.id, "refunded");
    assert.equal(bad.status, 400);
    const missing = await setStatus("no-such-order", "cancelled");
    assert.equal(missing.status, 404);
    assert.equal((await orderStore.findById(order.id)).status, "pending_payment");
  });

  test("paid orders move confirmed to shipped to delivered, with dates", async () => {
    const { order } = await placeOrder();
    await markPaid(order);

    const skipped = await setStatus(order.id, "delivered");
    assert.equal(skipped.status, 409);

    const shipped = await setStatus(order.id, "shipped");
    assert.equal(shipped.status, 200);
    assert.equal(shipped.body.order.status, "shipped");
    assert.ok(shipped.body.order.shippedAt);
    assert.equal(shipped.body.order.deliveredAt, null);

    // The customer tracking view carries the same dates.
    const mine = await call("GET", `/api/orders/${order.id}`, {
      token: customerToken,
    });
    assert.equal(mine.body.order.status, "shipped");
    assert.ok(mine.body.order.shippedAt);
    assert.ok(mine.body.order.paidAt);

    assert.equal((await setStatus(order.id, "cancelled")).status, 409);
    assert.equal((await setStatus(order.id, "confirmed")).status, 409);

    const delivered = await setStatus(order.id, "delivered");
    assert.equal(delivered.status, 200);
    assert.ok(delivered.body.order.deliveredAt);

    for (const next of ["shipped", "cancelled", "delivered"]) {
      assert.equal((await setStatus(order.id, next)).status, 409, next);
    }
  });

  test("cancelling returns the reserved stock exactly once", async () => {
    const product = stocked();
    const stockBefore = (await productStore.findById(product.id)).stock;
    const { order } = await placeOrder(customerToken, 2);
    assert.equal(
      (await productStore.findById(product.id)).stock,
      stockBefore - 2
    );

    const cancelled = await setStatus(order.id, "cancelled");
    assert.equal(cancelled.status, 200);
    assert.ok(cancelled.body.order.cancelledAt);
    assert.equal((await productStore.findById(product.id)).stock, stockBefore);

    // A repeat cancel is refused and returns nothing more.
    assert.equal((await setStatus(order.id, "cancelled")).status, 409);
    assert.equal((await setStatus(order.id, "confirmed")).status, 409);
    assert.equal((await productStore.findById(product.id)).stock, stockBefore);
  });

  test("two cancels at once still return stock once", async () => {
    const product = stocked();
    const stockBefore = (await productStore.findById(product.id)).stock;
    const { order } = await placeOrder(customerToken, 3);
    await markPaid(order);

    const results = await Promise.all([
      setStatus(order.id, "cancelled"),
      setStatus(order.id, "cancelled"),
    ]);
    assert.deepEqual(
      results.map((r) => r.status).sort(),
      [200, 409]
    );
    assert.equal((await productStore.findById(product.id)).stock, stockBefore);
  });

  test("stats revenue ignores unpaid and cancelled orders", async () => {
    const before = (await call("GET", "/api/admin/stats", { token: adminToken }))
      .body.stats;

    const kept = await placeOrder();
    await markPaid(kept.order);
    await placeOrder(); // stays unpaid
    const refunded = await placeOrder();
    await markPaid(refunded.order);
    assert.equal((await setStatus(refunded.order.id, "cancelled")).status, 200);

    const afterStats = (
      await call("GET", "/api/admin/stats", { token: adminToken })
    ).body.stats;
    assert.equal(
      afterStats.revenueCents - before.revenueCents,
      kept.order.totalCents
    );
    assert.equal(afterStats.paidOrders - before.paidOrders, 1);
    assert.equal(afterStats.totalOrders - before.totalOrders, 3);
    assert.equal(
      afterStats.byStatus.pending_payment - before.byStatus.pending_payment,
      1
    );
    assert.equal(afterStats.byStatus.cancelled - before.byStatus.cancelled, 1);
    assert.equal(afterStats.products.total, 12);
  });

  test("admin can filter and search orders", async () => {
    const { order } = await placeOrder(otherToken);
    const byStatus = await call(
      "GET",
      "/api/admin/orders?status=pending_payment&limit=50",
      { token: adminToken }
    );
    assert.equal(byStatus.status, 200);
    assert.ok(byStatus.body.orders.every((o) => o.status === "pending_payment"));
    assert.ok(byStatus.body.orders.some((o) => o.id === order.id));

    const bySearch = await call(
      "GET",
      `/api/admin/orders?search=${order.orderNumber.toLowerCase()}`,
      { token: adminToken }
    );
    assert.deepEqual(
      bySearch.body.orders.map((o) => o.id),
      [order.id]
    );

    const bad = await call("GET", "/api/admin/orders?status=nope", {
      token: adminToken,
    });
    assert.equal(bad.status, 400);
  });

  test("customers still only see their own orders", async () => {
    const mine = await placeOrder(customerToken);
    const theirs = await placeOrder(otherToken);
    const list = await call("GET", "/api/orders", { token: customerToken });
    assert.ok(list.body.orders.some((o) => o.id === mine.order.id));
    assert.ok(!list.body.orders.some((o) => o.id === theirs.order.id));
    const peek = await call("GET", `/api/orders/${theirs.order.id}`, {
      token: customerToken,
    });
    assert.equal(peek.status, 404);
  });
});
