import { useState } from "react";
import { api, setToken } from "../api.js";

export default function Account({ user, checking, onSignedIn, onSignOut }) {
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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
      onSignedIn(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="section account-page">
      <div className="card account-card" aria-label="Account">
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
            <div className="account-actions">
              <a className="btn btn-primary btn-inline" href="#/orders">
                My orders
              </a>
              {user.role === "admin" && (
                <a className="btn btn-ghost btn-inline" href="#/admin">
                  Admin dashboard
                </a>
              )}
              <a className="btn btn-ghost btn-inline" href="#/">
                Continue shopping
              </a>
              <button className="btn btn-ghost" onClick={onSignOut}>
                Sign out
              </button>
            </div>
          </>
        ) : (
          <>
            <h2>{mode === "register" ? "Create your account" : "Welcome back"}</h2>
            <p className="muted">
              Sign in to check out faster and track your orders.
            </p>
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
      </div>
    </section>
  );
}
