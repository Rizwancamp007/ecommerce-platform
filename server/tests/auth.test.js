import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import express from "express";
import { createApp } from "../src/app.js";
import { requireAuth, requireRole } from "../src/middleware/auth.js";
import { hashPassword } from "../src/services/auth.js";
import { createMemoryStore } from "../src/store/users.js";

process.env.JWT_SECRET = "test-secret-for-local-tests-only";

let base;
let server;
let guardBase;
let guardServer;
let limitedBase;
let limitedServer;
const store = createMemoryStore();

async function listen(app) {
  return new Promise((resolve) => {
    const srv = app.listen(0, () => {
      resolve({ srv, url: `http://127.0.0.1:${srv.address().port}` });
    });
  });
}

before(async () => {
  ({ srv: server, url: base } = await listen(createApp({ store })));

  // A stand-in admin route, so the role guard itself gets exercised.
  const guardApp = express();
  guardApp.use(express.json());
  guardApp.get("/admin-only", requireAuth, requireRole("admin"), (req, res) =>
    res.json({ ok: true })
  );
  ({ srv: guardServer, url: guardBase } = await listen(guardApp));

  ({ srv: limitedServer, url: limitedBase } = await listen(
    createApp({
      store: createMemoryStore(),
      authRateLimit: { windowMs: 60_000, max: 3 },
    })
  ));

  // Seed an admin directly in the store, the way the seed script does.
  await store.create({
    name: "Store Admin",
    email: "admin@shopora.test",
    passwordHash: await hashPassword("admin-pass-123"),
    role: "admin",
  });
});

after(async () => {
  await Promise.all(
    [server, guardServer, limitedServer].map(
      (srv) => new Promise((resolve) => srv.close(resolve))
    )
  );
});

async function post(url, body, token) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function get(url, token) {
  const res = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

describe("auth", () => {
  test("health returns ok", async () => {
    const { status, body } = await get(`${base}/health`);
    assert.equal(status, 200);
    assert.equal(body.status, "ok");
  });

  test("register creates a customer and returns a token", async () => {
    const { status, body } = await post(`${base}/api/auth/register`, {
      name: "Ayesha Khan",
      email: "ayesha@example.com",
      password: "password-123",
    });
    assert.equal(status, 201);
    assert.ok(body.token);
    assert.equal(body.user.role, "customer");
    assert.equal(body.user.email, "ayesha@example.com");
    assert.equal(body.user.passwordHash, undefined);
  });

  test("register ignores a role sent in the body", async () => {
    const { status, body } = await post(`${base}/api/auth/register`, {
      name: "Sneaky User",
      email: "sneaky@example.com",
      password: "password-123",
      role: "admin",
    });
    assert.equal(status, 201);
    assert.equal(body.user.role, "customer");
  });

  test("register rejects a duplicate email", async () => {
    const { status } = await post(`${base}/api/auth/register`, {
      name: "Ayesha Again",
      email: "AYESHA@example.com",
      password: "password-123",
    });
    assert.equal(status, 409);
  });

  test("register validates name, email, and password", async () => {
    for (const body of [
      { name: "", email: "a@b.com", password: "password-123" },
      { name: "Ayesha", email: "not-an-email", password: "password-123" },
      { name: "Ayesha", email: "a@b.com", password: "short" },
    ]) {
      const { status } = await post(`${base}/api/auth/register`, body);
      assert.equal(status, 400);
    }
  });

  test("login works with the right password", async () => {
    const { status, body } = await post(`${base}/api/auth/login`, {
      email: "ayesha@example.com",
      password: "password-123",
    });
    assert.equal(status, 200);
    assert.ok(body.token);
    assert.equal(body.user.name, "Ayesha Khan");
  });

  test("login rejects a wrong password and an unknown email the same way", async () => {
    const wrong = await post(`${base}/api/auth/login`, {
      email: "ayesha@example.com",
      password: "wrong-password",
    });
    const unknown = await post(`${base}/api/auth/login`, {
      email: "nobody@example.com",
      password: "password-123",
    });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.message, unknown.body.message);
  });

  test("me returns the signed-in user", async () => {
    const login = await post(`${base}/api/auth/login`, {
      email: "ayesha@example.com",
      password: "password-123",
    });
    const { status, body } = await get(`${base}/api/auth/me`, login.body.token);
    assert.equal(status, 200);
    assert.equal(body.user.email, "ayesha@example.com");
  });

  test("me rejects missing and invalid tokens", async () => {
    assert.equal((await get(`${base}/api/auth/me`)).status, 401);
    assert.equal((await get(`${base}/api/auth/me`, "not-a-token")).status, 401);
  });

  test("admin role passes the guard, customer does not", async () => {
    const admin = await post(`${base}/api/auth/login`, {
      email: "admin@shopora.test",
      password: "admin-pass-123",
    });
    assert.equal(admin.body.user.role, "admin");
    assert.equal((await get(`${guardBase}/admin-only`, admin.body.token)).status, 200);

    const customer = await post(`${base}/api/auth/login`, {
      email: "ayesha@example.com",
      password: "password-123",
    });
    assert.equal(
      (await get(`${guardBase}/admin-only`, customer.body.token)).status,
      403
    );
    assert.equal((await get(`${guardBase}/admin-only`)).status, 401);
  });

  test("auth routes are rate limited", async () => {
    const attempt = () =>
      post(`${limitedBase}/api/auth/login`, {
        email: "a@b.com",
        password: "password-123",
      });
    assert.notEqual((await attempt()).status, 429);
    assert.notEqual((await attempt()).status, 429);
    assert.notEqual((await attempt()).status, 429);
    assert.equal((await attempt()).status, 429);
  });

  test("unknown paths answer JSON 404", async () => {
    const { status, body } = await get(`${base}/api/nope`);
    assert.equal(status, 404);
    assert.equal(body.message, "Not found");
  });
});
