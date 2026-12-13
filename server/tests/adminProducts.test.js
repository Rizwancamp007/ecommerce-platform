import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createApp } from "../src/app.js";
import { starterCatalog } from "../src/data/catalog.js";
import { hashPassword } from "../src/services/auth.js";
import { parsePriceCents, validateProduct } from "../src/services/products.js";
import { createMemoryProductStore } from "../src/store/products.js";
import { createMemoryStore } from "../src/store/users.js";

process.env.JWT_SECRET = "test-secret-for-admin-products";

let base;
let server;
let adminToken;
let customerToken;
const store = createMemoryStore();
const productStore = createMemoryProductStore(starterCatalog);

before(async () => {
  await store.create({
    name: "Store Admin",
    email: "admin@shopora.test",
    passwordHash: await hashPassword("admin-pass-123"),
    role: "admin",
  });
  await new Promise((resolve) => {
    server = createApp({ store, productStore }).listen(0, () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
  const login = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "admin@shopora.test",
      password: "admin-pass-123",
    }),
  });
  adminToken = (await login.json()).token;
  const register = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Ayesha Khan",
      email: "ayesha@example.com",
      password: "customer-pass-123",
    }),
  });
  customerToken = (await register.json()).token;
});

after(() => new Promise((resolve) => server.close(resolve)));

async function call(method, path, { body, token, headers } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: res.status,
    headers: res.headers,
    body: await res.json().catch(() => ({})),
  };
}

describe("admin product management", () => {
  test("admin list includes hidden products, public routes still hide them", async () => {
    const created = await call("POST", "/api/products", {
      token: adminToken,
      body: {
        name: "Hidden Test Candle",
        category: "Bags",
        price: "19.99",
        stock: 4,
        isActive: false,
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.product.isActive, false);
    assert.equal(created.body.product.priceCents, 1999);

    const adminList = await call(
      "GET",
      "/api/admin/products?search=hidden%20test%20candle",
      { token: adminToken }
    );
    assert.equal(adminList.status, 200);
    assert.equal(adminList.body.pagination.total, 1);
    assert.equal(adminList.body.products[0].slug, "hidden-test-candle");

    const inactive = await call("GET", "/api/admin/products?status=inactive", {
      token: adminToken,
    });
    assert.ok(
      inactive.body.products.every((p) => p.isActive === false)
    );
    assert.ok(
      inactive.body.products.some((p) => p.slug === "hidden-test-candle")
    );
    const active = await call("GET", "/api/admin/products?status=active", {
      token: adminToken,
    });
    assert.ok(active.body.products.every((p) => p.isActive === true));

    const publicList = await call(
      "GET",
      "/api/products?q=hidden%20test%20candle"
    );
    assert.equal(publicList.body.pagination.total, 0);
    assert.equal(
      (await call("GET", "/api/products/hidden-test-candle")).status,
      404
    );
  });

  test("non-admins cannot reach the admin list or change products", async () => {
    assert.equal((await call("GET", "/api/admin/products")).status, 401);
    assert.equal(
      (await call("GET", "/api/admin/products", { token: customerToken }))
        .status,
      403
    );
    const list = await call("GET", "/api/admin/products?limit=1", {
      token: adminToken,
    });
    const id = list.body.products[0].id;
    for (const [method, path, body] of [
      ["POST", "/api/products", { name: "Nope Item", category: "Bags", price: 5 }],
      ["PUT", `/api/products/${id}`, { name: "Nope Item", category: "Bags", price: 5 }],
      ["PATCH", `/api/products/${id}`, { isActive: false }],
      ["DELETE", `/api/products/${id}`, undefined],
    ]) {
      assert.equal(
        (await call(method, path, { body, token: customerToken })).status,
        403,
        `${method} ${path}`
      );
    }
  });

  test("renaming with PUT keeps the slug unless a new one is sent", async () => {
    const created = await call("POST", "/api/products", {
      token: adminToken,
      body: { name: "Leather Tote", category: "Bags", price: 49, stock: 2 },
    });
    const id = created.body.product.id;
    assert.equal(created.body.product.slug, "leather-tote");

    const renamed = await call("PUT", `/api/products/${id}`, {
      token: adminToken,
      body: {
        name: "Leather Tote Deluxe",
        category: "Bags",
        price: 54,
        stock: 2,
      },
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.product.slug, "leather-tote");
    assert.equal((await call("GET", "/api/products/leather-tote")).status, 200);

    const reslugged = await call("PUT", `/api/products/${id}`, {
      token: adminToken,
      body: {
        name: "Leather Tote Deluxe",
        slug: "leather-tote-deluxe",
        category: "Bags",
        price: 54,
        stock: 2,
      },
    });
    assert.equal(reslugged.body.product.slug, "leather-tote-deluxe");
  });

  test("boolean strings parse properly and junk is rejected", async () => {
    const list = await call(
      "GET",
      "/api/admin/products?search=hidden%20test%20candle",
      { token: adminToken }
    );
    const id = list.body.products[0].id;

    // "false" must never reactivate a hidden product.
    const stillHidden = await call("PATCH", `/api/products/${id}`, {
      token: adminToken,
      body: { isActive: "false" },
    });
    assert.equal(stillHidden.status, 200);
    assert.equal(stillHidden.body.product.isActive, false);

    const shown = await call("PATCH", `/api/products/${id}`, {
      token: adminToken,
      body: { isActive: "true", featured: "false" },
    });
    assert.equal(shown.body.product.isActive, true);
    assert.equal(shown.body.product.featured, false);

    for (const body of [
      { isActive: "yes" },
      { isActive: 1 },
      { featured: "maybe" },
      { featured: 0 },
    ]) {
      assert.equal(
        (await call("PATCH", `/api/products/${id}`, { token: adminToken, body }))
          .status,
        400,
        JSON.stringify(body)
      );
    }
  });

  test("prices round-trip dollars to cents exactly", () => {
    assert.equal(parsePriceCents("19.99"), 1999);
    assert.equal(parsePriceCents(19.99), 1999);
    assert.equal(parsePriceCents("0.01"), 1);
    assert.equal(parsePriceCents("100"), 10000);
    assert.equal(parsePriceCents("19.999"), null);
    assert.equal(parsePriceCents("-5"), null);
    assert.equal(parsePriceCents("abc"), null);
    const { data } = validateProduct({
      name: "Exact Price",
      category: "Bags",
      price: "19.99",
      compareAtPrice: "29.99",
    });
    assert.equal(data.priceCents, 1999);
    assert.equal(data.compareAtPriceCents, 2999);
    assert.equal((data.priceCents / 100).toFixed(2), "19.99");
    assert.ok(
      validateProduct({ name: "Bad Price", category: "Bags", price: "19.999" })
        .error
    );
  });

  test("admin list validates its filters and paginates", async () => {
    assert.equal(
      (await call("GET", "/api/admin/products?status=random", {
        token: adminToken,
      })).status,
      400
    );
    const page = await call("GET", "/api/admin/products?limit=5&page=2", {
      token: adminToken,
    });
    assert.equal(page.body.products.length, 5);
    assert.ok(page.body.pagination.total >= 14);
    assert.equal(page.body.pagination.page, 2);
  });
});

describe("security headers and CORS", () => {
  test("responses carry security headers and no x-powered-by", async () => {
    const res = await call("GET", "/health");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-powered-by"), null);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("x-frame-options"), "DENY");
    assert.equal(
      res.headers.get("referrer-policy"),
      "strict-origin-when-cross-origin"
    );
    assert.match(res.headers.get("permissions-policy"), /camera=\(\)/);
  });

  test("only the storefront origin gets CORS access", async () => {
    const allowed = await call("GET", "/health", {
      headers: { Origin: "http://localhost:5173" },
    });
    assert.equal(
      allowed.headers.get("access-control-allow-origin"),
      "http://localhost:5173"
    );
    const blocked = await call("GET", "/health", {
      headers: { Origin: "https://evil.example.com" },
    });
    assert.equal(blocked.headers.get("access-control-allow-origin"), null);
  });
});

describe("rate limits behind a proxy", () => {
  async function loginAttempts(appOptions, forwardedForList) {
    const app = createApp({
      store: createMemoryStore(),
      productStore: createMemoryProductStore(),
      authRateLimit: { windowMs: 15 * 60 * 1000, max: 2 },
      ...appOptions,
    });
    const srv = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const statuses = [];
    try {
      for (const forwardedFor of forwardedForList) {
        const res = await fetch(
          `http://127.0.0.1:${srv.address().port}/api/auth/login`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(forwardedFor
                ? { "X-Forwarded-For": forwardedFor }
                : {}),
            },
            body: JSON.stringify({
              email: "nobody@example.com",
              password: "wrong-password",
            }),
          }
        );
        statuses.push(res.status);
        await res.json().catch(() => ({}));
      }
    } finally {
      await new Promise((resolve) => srv.close(resolve));
    }
    return statuses;
  }

  test("with trust proxy on, each forwarded client gets its own bucket", async () => {
    const statuses = await loginAttempts({ trustProxy: 1 }, [
      "203.0.113.10",
      "203.0.113.10",
      "203.0.113.10", // third attempt from this client: limited
      "203.0.113.11", // a different visitor is not locked out
    ]);
    assert.deepEqual(statuses, [401, 401, 429, 401]);
  });

  test("with trust proxy off, spoofed forwarded headers do not help", async () => {
    const statuses = await loginAttempts({ trustProxy: 0 }, [
      "203.0.113.10",
      "203.0.113.11",
      "203.0.113.12",
    ]);
    assert.deepEqual(statuses, [401, 401, 429]);
  });
});
