import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createApp } from "../src/app.js";
import { starterCatalog } from "../src/data/catalog.js";
import { hashPassword } from "../src/services/auth.js";
import { slugify, validateProduct } from "../src/services/products.js";
import { seedCatalog } from "../src/services/seedCatalog.js";
import { createMemoryProductStore } from "../src/store/products.js";
import { createMemoryStore } from "../src/store/users.js";

process.env.JWT_SECRET = "test-secret-for-products";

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
  const login = async (email, password) => {
    const res = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    return (await res.json()).token;
  };
  adminToken = await login("admin@shopora.test", "admin-pass-123");
  const register = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Ayesha Khan",
      email: "ayesha@example.com",
      password: "password-123",
    }),
  });
  customerToken = (await register.json()).token;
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

describe("product catalog", () => {
  test("starter catalog has 12 products across 4 categories", () => {
    assert.equal(starterCatalog.length, 12);
    assert.equal(new Set(starterCatalog.map((p) => p.category)).size, 4);
    assert.equal(new Set(starterCatalog.map((p) => p.slug)).size, 12);
    assert.equal(starterCatalog.filter((p) => p.featured).length, 4);
    assert.equal(starterCatalog.filter((p) => p.stock === 0).length, 1);
  });

  test("list returns products with pagination", async () => {
    const { status, body } = await call("GET", "/api/products?limit=5&page=2");
    assert.equal(status, 200);
    assert.equal(body.products.length, 5);
    assert.equal(body.pagination.total, 12);
    assert.equal(body.pagination.totalPages, 3);
    assert.equal(body.pagination.hasNext, true);
    assert.equal(body.pagination.hasPrev, true);
    assert.equal(body.products[0].price, body.products[0].priceCents / 100);
  });

  test("search matches name, tags, and category", async () => {
    const oud = await call("GET", "/api/products?q=oud");
    assert.equal(oud.body.pagination.total, 1);
    assert.match(oud.body.products[0].name, /Oud/);
    const gift = await call("GET", "/api/products?q=gift");
    assert.ok(gift.body.pagination.total >= 4);
    const none = await call("GET", "/api/products?q=zzzz");
    assert.equal(none.body.pagination.total, 0);
    assert.deepEqual(none.body.products, []);
  });

  test("category, featured, stock, and price filters combine", async () => {
    const watches = await call("GET", "/api/products?category=watches");
    assert.equal(watches.body.pagination.total, 3);
    const featured = await call("GET", "/api/products?featured=true");
    assert.equal(featured.body.pagination.total, 4);
    const inStock = await call("GET", "/api/products?inStock=true");
    assert.equal(inStock.body.pagination.total, 11);
    const range = await call(
      "GET",
      "/api/products?minPrice=50&maxPrice=90&sort=price-asc"
    );
    assert.ok(range.body.products.every((p) => p.price >= 50 && p.price <= 90));
    const prices = range.body.products.map((p) => p.price);
    assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  });

  test("sort by price and name", async () => {
    const desc = await call("GET", "/api/products?sort=price-desc&limit=1");
    assert.equal(desc.body.products[0].price, 149);
    const byName = await call("GET", "/api/products?sort=name&limit=1");
    assert.equal(byName.body.products[0].name, "Amber Musk Attar 12ml");
  });

  test("invalid query values are rejected", async () => {
    for (const path of [
      "/api/products?sort=random",
      "/api/products?page=0",
      "/api/products?limit=100",
      "/api/products?minPrice=90&maxPrice=50",
      "/api/products?featured=maybe",
    ]) {
      assert.equal((await call("GET", path)).status, 400, path);
    }
  });

  test("categories endpoint counts active products", async () => {
    const { status, body } = await call("GET", "/api/products/categories");
    assert.equal(status, 200);
    assert.deepEqual(
      body.categories.map((c) => c.name),
      ["Apparel", "Bags", "Fragrance", "Watches"]
    );
    assert.ok(body.categories.every((c) => c.count === 3));
  });

  test("product detail works by slug and id, 404 otherwise", async () => {
    const bySlug = await call("GET", "/api/products/minimal-chronograph-watch");
    assert.equal(bySlug.status, 200);
    assert.equal(bySlug.body.product.price, 149);
    assert.equal(bySlug.body.product.compareAtPrice, 189);
    const byId = await call(
      "GET",
      `/api/products/${bySlug.body.product.id}`
    );
    assert.equal(byId.status, 200);
    assert.equal((await call("GET", "/api/products/nope")).status, 404);
  });

  test("only admins can create products", async () => {
    const payload = { name: "Test Mug", category: "Bags", price: 19.99, stock: 5 };
    assert.equal((await call("POST", "/api/products", { body: payload })).status, 401);
    assert.equal(
      (await call("POST", "/api/products", { body: payload, token: customerToken }))
        .status,
      403
    );
    const created = await call("POST", "/api/products", {
      body: payload,
      token: adminToken,
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.product.slug, "test-mug");
    assert.equal(created.body.product.priceCents, 1999);
    assert.equal(created.body.product.inStock, true);
  });

  test("duplicate slug is a conflict", async () => {
    const { status } = await call("POST", "/api/products", {
      body: { name: "Test Mug", category: "Bags", price: 10 },
      token: adminToken,
    });
    assert.equal(status, 409);
  });

  test("create validation catches bad price, stock, and image URL", async () => {
    for (const body of [
      { name: "X", category: "Bags", price: 10 },
      { name: "Good Name", category: "Bags", price: 0 },
      { name: "Good Name", category: "Bags", price: 10, stock: -1 },
      { name: "Good Name", category: "Bags", price: 10, stock: 1.5 },
      { name: "Good Name", category: "Bags", price: 10, compareAtPrice: 5 },
      { name: "Good Name", category: "Bags", price: 10, imageUrl: "notaurl" },
      { name: "Good Name", price: 10 },
    ]) {
      const { status } = await call("POST", "/api/products", {
        body,
        token: adminToken,
      });
      assert.equal(status, 400, JSON.stringify(body));
    }
  });

  test("admin can patch, replace, deactivate, and delete", async () => {
    const list = await call("GET", "/api/products?q=test%20mug");
    const id = list.body.products[0].id;

    const patched = await call("PATCH", `/api/products/${id}`, {
      body: { stock: 0 },
      token: adminToken,
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.product.inStock, false);
    assert.equal(patched.body.product.name, "Test Mug");

    const replaced = await call("PUT", `/api/products/${id}`, {
      body: {
        name: "Test Mug Large",
        slug: "test-mug",
        category: "Bags",
        price: 24,
        stock: 3,
      },
      token: adminToken,
    });
    assert.equal(replaced.status, 200);
    assert.equal(replaced.body.product.price, 24);

    const hidden = await call("PATCH", `/api/products/${id}`, {
      body: { isActive: false },
      token: adminToken,
    });
    assert.equal(hidden.status, 200);
    assert.equal((await call("GET", "/api/products/test-mug")).status, 404);
    const search = await call("GET", "/api/products?q=test%20mug");
    assert.equal(search.body.pagination.total, 0);

    assert.equal(
      (await call("DELETE", `/api/products/${id}`, { token: customerToken }))
        .status,
      403
    );
    assert.equal(
      (await call("DELETE", `/api/products/${id}`, { token: adminToken })).status,
      200
    );
    assert.equal(
      (await call("DELETE", `/api/products/${id}`, { token: adminToken })).status,
      404
    );
  });

  test("patch cannot push price past the compare-at price", async () => {
    const list = await call("GET", "/api/products/noir-oud-eau-de-parfum-100ml");
    const id = list.body.product.id;
    const { status } = await call("PATCH", `/api/products/${id}`, {
      body: { price: 90 },
      token: adminToken,
    });
    assert.equal(status, 400);
  });

  test("slugify and validation helpers behave", () => {
    assert.equal(slugify("  Noir Oud! 100ml "), "noir-oud-100ml");
    assert.ok(validateProduct({ name: "Ok Name", category: "Bags", price: "12.50" }).data);
    assert.ok(validateProduct({}, { partial: true }).error);
  });

  test("every starter product has a photo for the storefront", () => {
    for (const product of starterCatalog) {
      assert.match(product.imageUrl, /^https:\/\//, product.slug);
    }
    assert.equal(
      new Set(starterCatalog.map((p) => p.imageUrl)).size,
      starterCatalog.length
    );
  });

  test("seed fills missing photos but never overwrites admin edits", async () => {
    const older = starterCatalog.map((p) => ({ ...p, imageUrl: "" }));
    older[0] = { ...older[0], imageUrl: "https://example.com/custom.jpg" };
    const store = createMemoryProductStore(older.slice(0, 11));

    const first = await seedCatalog(store);
    assert.equal(first.created, 1);
    assert.equal(first.photosFilled, 10);
    assert.equal(
      (await store.findBySlug(older[0].slug)).imageUrl,
      "https://example.com/custom.jpg"
    );
    assert.match(
      (await store.findBySlug(older[1].slug)).imageUrl,
      /^https:\/\//
    );

    const second = await seedCatalog(store);
    assert.deepEqual(second, { created: 0, photosFilled: 0 });
  });
});
