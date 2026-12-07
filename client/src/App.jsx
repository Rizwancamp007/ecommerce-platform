import { useEffect, useState } from "react";
import { api, getToken, setToken } from "./api.js";

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(Boolean(getToken()));
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Restore the session on refresh instead of asking for login again.
  useEffect(() => {
    if (!getToken()) return;
    api("/api/auth/me")
      .then((data) => setUser(data.user))
      .catch(() => setToken(null))
      .finally(() => setChecking(false));
  }, []);

  function update(field) {
    return (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }));
  }

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const path = mode === "register" ? "/api/auth/register" : "/api/auth/login";
      const body =
        mode === "register"
          ? form
          : { email: form.email, password: form.password };
      const data = await api(path, { method: "POST", body });
      setToken(data.token);
      setUser(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function signOut() {
    setToken(null);
    setUser(null);
    setForm({ name: "", email: "", password: "" });
  }

  return (
    <div className="page">
      <header className="topbar">
        <span className="logo">Shopora</span>
        {user && (
          <div className="account">
            <span className="account-name">
              {user.name}
              <span className={`badge badge-${user.role}`}>{user.role}</span>
            </span>
            <button className="btn btn-ghost" onClick={signOut}>
              Sign out
            </button>
          </div>
        )}
      </header>

      <main className="hero">
        <section className="hero-copy">
          <h1>Everything you need, one cart away.</h1>
          <p>
            Browse the catalog, check out securely with Stripe, and track
            your order from payment to delivery.
          </p>
          <ul className="perks">
            <li>Secure card payments</li>
            <li>Live stock and honest prices</li>
            <li>Order tracking on every purchase</li>
          </ul>
        </section>

        <section className="card" aria-label="Account">
          {checking ? (
            <p className="muted">Loading your account…</p>
          ) : user ? (
            <>
              <h2>Welcome back, {user.name.split(" ")[0]}</h2>
              <p className="muted">
                Signed in as {user.email} ({user.role}).
              </p>
              <p className="muted">
                {user.role === "admin"
                  ? "You have admin access to manage products and orders."
                  : "Your cart and orders will live here as you shop."}
              </p>
            </>
          ) : (
            <>
              <div className="tabs" role="tablist">
                <button
                  role="tab"
                  aria-selected={mode === "login"}
                  className={mode === "login" ? "tab active" : "tab"}
                  onClick={() => {
                    setMode("login");
                    setError("");
                  }}
                >
                  Sign in
                </button>
                <button
                  role="tab"
                  aria-selected={mode === "register"}
                  className={mode === "register" ? "tab active" : "tab"}
                  onClick={() => {
                    setMode("register");
                    setError("");
                  }}
                >
                  Create account
                </button>
              </div>

              <form onSubmit={submit} noValidate>
                {mode === "register" && (
                  <label>
                    Name
                    <input
                      value={form.name}
                      onChange={update("name")}
                      autoComplete="name"
                      required
                    />
                  </label>
                )}
                <label>
                  Email
                  <input
                    type="email"
                    value={form.email}
                    onChange={update("email")}
                    autoComplete="email"
                    required
                  />
                </label>
                <label>
                  Password
                  <input
                    type="password"
                    value={form.password}
                    onChange={update("password")}
                    autoComplete={
                      mode === "register" ? "new-password" : "current-password"
                    }
                    required
                  />
                </label>
                {mode === "register" && (
                  <p className="hint">At least 8 characters.</p>
                )}
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
                <button className="btn btn-primary" disabled={busy}>
                  {busy
                    ? "Please wait…"
                    : mode === "register"
                      ? "Create account"
                      : "Sign in"}
                </button>
              </form>
            </>
          )}
        </section>
      </main>

      <footer className="footer">
        Shopora — built with React, Node.js, Express, MongoDB, and Stripe.
      </footer>
    </div>
  );
}
