import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createApp } from "../src/app.js";
import { starterCatalog } from "../src/data/catalog.js";
import {
  priceOrder,
  validateOrderItems,
  validateShipping,
} from "../src/services/orders.js";
import { createMemoryOrderStore } from "../src/store/orders.js";
import { createMemoryProductStore } from "../src/store/products.js";
import { createMemoryStore } from "../src/store/users.js";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-for-orders";

let base;
let server;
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
  await new Promise((resolve) => {
    server = createApp({
      store: createMemoryStore(),
      productStore,
      orderStore,
    }).listen(0, () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
  const register = async (name, email) => {
    const res = await fetch(`${base}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password: "password-123" }),
    });
    return (await res.json()).token;
  };
  customerToken = await register("Ayesha Khan", "ayesha@example.com");
  otherToken = await register("Bilal Ahmed", "bilal@example.com");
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

const inStock = () => products.filter((p) => p.stock >= 5);

describe("order validation", () => {
  test("duplicate lines merge and quantities are capped", () => {
    const merged = validateOrderItems([
      { productId: "a", quantity: 2 },
      { productId: "a", quantity: 3 },
    ]);
    assert.deepEqual(merged.lines, [{ productId: "a", quantity: 5 }]);
    assert.ok(validateOrderItems([]).error);
    assert.ok(validateOrderItems([{ productId: "a", quantity: 0 }]).error);
    assert.ok(validateOrderItems([{ productId: "a", quantity: 1.5 }]).error);
    assert.ok(validateOrderItems([{ productId: "a", quantity: 11 }]).error);
    assert.ok(validateOrderItems([{ quantity: 1 }]).error);
  });

  test("shipping details are checked field by field", () => {
    assert.ok(validateShipping(SHIPPING).shipping);
    assert.ok(validateShipping({ ...SHIPPING, email: "nope" }).error);
    assert.ok(validateShipping({ ...SHIPPING, phone: "12" }).error);
    assert.ok(validateShipping({ ...SHIPPING, address: "" }).error);
    assert.ok(validateShipping({}).error);
  });

  test("free shipping starts at $75", () => {
    const byId = new Map([
      ["a", { id: "a", name: "A", slug: "a", priceCents: 7499, stock: 5 }],
      ["b", { id: "b", name: "B", slug: "b", priceCents: 7500, stock: 5 }],
    ]);
    const under = priceOrder([{ productId: "a", quantity: 1 }], byId);
    assert.equal(under.shippingCents, 695);
    assert.equal(under.totalCents, 7499 + 695);
    const at = priceOrder([{ productId: "b", quantity: 1 }], byId);
    assert.equal(at.shippingCents, 0);
    assert.equal(at.totalCents, 7500);
  });
});

describe("placing orders", () => {
  test("guests cannot place orders", async () => {
    const { status } = await call("POST", "/api/orders", {
      body: { items: [{ productId: inStock()[0].id, quantity: 1 }], shipping: SHIPPING },
    });
    assert.equal(status, 401);
  });

  test("totals come from the catalog, never from the client", async () => {
    const product = inStock().find((p) => p.price < 75);
    const before = (await productStore.findById(product.id)).stock;
    const { status, body } = await call("POST", "/api/orders", {
      token: customerToken,
      body: {
        // A tampered price and total must be ignored completely.
        items: [{ productId: product.id, quantity: 2, price: 0.01 }],
        shipping: SHIPPING,
        total: 0.02,
        clientRequestId: "req-tamper-test",
      },
    });
    assert.equal(status, 201);
    assert.equal(body.order.subtotalCents, product.priceCents * 2);
    assert.equal(
      body.order.totalCents,
      body.order.subtotalCents + body.order.shippingCents
    );
    assert.equal(body.order.items[0].priceCents, product.priceCents);
    assert.equal(body.order.status, "pending_payment");
    assert.equal(body.order.paymentStatus, "unpaid");
    assert.equal(body.order.paymentMethod, "stripe");
    assert.match(body.order.orderNumber, /^SH-\d{8}-[0-9A-F]{6}$/);
    // Stock is reserved for the order.
    assert.equal((await productStore.findById(product.id)).stock, before - 2);
  });

  test("a double submit returns the same order and reserves stock once", async () => {
    const product = inStock()[1];
    const payload = {
      items: [{ productId: product.id, quantity: 1 }],
      shipping: SHIPPING,
      clientRequestId: "req-double-submit",
    };
    const first = await call("POST", "/api/orders", {
      token: customerToken,
      body: payload,
    });
    const stockAfterFirst = (await productStore.findById(product.id)).stock;
    const second = await call("POST", "/api/orders", {
      token: customerToken,
      body: payload,
    });
    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    assert.equal(second.body.order.id, first.body.order.id);
    assert.equal((await productStore.findById(product.id)).stock, stockAfterFirst);
  });

  test("out of stock and over-stock orders are refused with no reservation", async () => {
    const soldOut = products.find((p) => p.stock === 0);
    const refused = await call("POST", "/api/orders", {
      token: customerToken,
      body: {
        items: [{ productId: soldOut.id, quantity: 1 }],
        shipping: SHIPPING,
      },
    });
    assert.equal(refused.status, 409);
    assert.match(refused.body.message, /out of stock/);

    const low = products.find((p) => p.stock > 0 && p.stock < 10);
    if (low) {
      const good = inStock()[0];
      const goodStock = (await productStore.findById(good.id)).stock;
      const over = await call("POST", "/api/orders", {
        token: customerToken,
        body: {
          items: [
            { productId: good.id, quantity: 1 },
            { productId: low.id, quantity: low.stock + 1 },
          ],
          shipping: SHIPPING,
        },
      });
      assert.equal(over.status, 409);
      // The good line was not reserved for an order that never happened.
      assert.equal((await productStore.findById(good.id)).stock, goodStock);
    }
  });

  test("unknown products and bad shipping are refused", async () => {
    const unknown = await call("POST", "/api/orders", {
      token: customerToken,
      body: { items: [{ productId: "nope", quantity: 1 }], shipping: SHIPPING },
    });
    assert.equal(unknown.status, 409);
    const badShipping = await call("POST", "/api/orders", {
      token: customerToken,
      body: {
        items: [{ productId: inStock()[0].id, quantity: 1 }],
        shipping: { ...SHIPPING, email: "not-an-email" },
      },
    });
    assert.equal(badShipping.status, 400);
    const badMethod = await call("POST", "/api/orders", {
      token: customerToken,
      body: {
        items: [{ productId: inStock()[0].id, quantity: 1 }],
        shipping: SHIPPING,
        paymentMethod: "cash",
      },
    });
    assert.equal(badMethod.status, 400);
  });

  test("customers only see their own orders", async () => {
    const mine = await call("GET", "/api/orders", { token: customerToken });
    assert.equal(mine.status, 200);
    assert.ok(mine.body.orders.length >= 2);
    const orderId = mine.body.orders[0].id;
    const own = await call("GET", `/api/orders/${orderId}`, {
      token: customerToken,
    });
    assert.equal(own.status, 200);
    const theirs = await call("GET", `/api/orders/${orderId}`, {
      token: otherToken,
    });
    assert.equal(theirs.status, 404);
    const otherList = await call("GET", "/api/orders", { token: otherToken });
    assert.deepEqual(otherList.body.orders, []);
  });
});
