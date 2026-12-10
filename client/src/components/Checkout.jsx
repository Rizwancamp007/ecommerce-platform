import { useEffect, useRef, useState } from "react";
import { api, getToken } from "../api.js";
import {
  cartSubtotal,
  clearCart,
  onCartChange,
  readCart,
} from "../cart.js";
import { formatPrice } from "../format.js";
import { OrderSummary } from "./Cart.jsx";

const FIELDS = [
  ["fullName", "Full name", "name", "text"],
  ["email", "Email for order updates", "email", "email"],
  ["phone", "Phone", "tel", "tel"],
  ["address", "Delivery address", "street-address", "text"],
  ["city", "City", "address-level2", "text"],
  ["postalCode", "Postal code", "postal-code", "text"],
  ["country", "Country", "country-name", "text"],
];

export default function Checkout({ user }) {
  const [items, setItems] = useState(readCart);
  const [form, setForm] = useState({
    fullName: user?.name || "",
    email: user?.email || "",
    phone: "",
    address: "",
    city: "",
    postalCode: "",
    country: "",
  });
  const [error, setError] = useState("");
  const [placing, setPlacing] = useState(false);
  // One id per checkout attempt, so a double click or a retry after a
  // dropped connection returns the same order instead of a second one.
  const requestId = useRef(
    globalThis.crypto?.randomUUID?.() || `req-${Date.now()}`
  );

  useEffect(() => onCartChange(() => setItems(readCart())), []);

  // The session restores after first render, so fill name and email
  // in when the signed-in user arrives, without overwriting typing.
  useEffect(() => {
    if (!user) return;
    setForm((current) => ({
      ...current,
      fullName: current.fullName || user.name || "",
      email: current.email || user.email || "",
    }));
  }, [user]);

  if (items.length === 0) {
    return (
      <section className="section">
        <div className="state-box">
          <h2>Your cart is empty</h2>
          <p className="muted">Add something from the shop before checkout.</p>
          <a className="btn btn-primary btn-inline" href="#/">
            Continue shopping
          </a>
        </div>
      </section>
    );
  }

  if (!getToken()) {
    return (
      <section className="section">
        <div className="state-box">
          <h2>Sign in to check out</h2>
          <p className="muted">
            Your cart is saved on this device. Sign in or create an account
            and it will still be here.
          </p>
          <a className="btn btn-primary btn-inline" href="#/account">
            Sign in
          </a>
        </div>
      </section>
    );
  }

  const subtotal = cartSubtotal(items);

  async function placeOrder(event) {
    event.preventDefault();
    setError("");
    setPlacing(true);
    try {
      const data = await api("/api/orders", {
        method: "POST",
        body: {
          items: items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
          })),
          shipping: form,
          paymentMethod: "stripe",
          clientRequestId: requestId.current,
        },
      });
      clearCart();
      window.location.hash = `#/order/${data.order.id}`;
    } catch (err) {
      setError(err.message);
      setPlacing(false);
    }
  }

  return (
    <section className="section">
      <div className="section-head">
        <h2>Checkout</h2>
        <a href="#/cart">Back to cart</a>
      </div>
      <div className="checkout-layout">
        <form className="card checkout-form" onSubmit={placeOrder}>
          <h3>Delivery details</h3>
          {FIELDS.map(([name, label, autoComplete, type]) => (
            <label key={name} className="field">
              {label}
              <input
                name={name}
                type={type}
                autoComplete={autoComplete}
                required
                value={form[name]}
                onChange={(e) =>
                  setForm((current) => ({ ...current, [name]: e.target.value }))
                }
              />
            </label>
          ))}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn-primary" disabled={placing}>
            {placing ? "Placing your order…" : "Place order"}
          </button>
          <p className="muted">
            Payment is taken securely through Stripe after your order is
            saved. Nothing is charged until you complete payment.
          </p>
        </form>
        <div>
          <ul className="checkout-lines card">
            {items.map((item) => (
              <li key={item.productId}>
                <span>
                  {item.name} <span className="muted">× {item.quantity}</span>
                </span>
                <strong>{formatPrice(item.price * item.quantity)}</strong>
              </li>
            ))}
          </ul>
          <OrderSummary items={items} subtotal={subtotal} />
        </div>
      </div>
    </section>
  );
}

const STATUS_LABELS = {
  pending_payment: "Awaiting payment",
  confirmed: "Confirmed",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

export function OrderConfirmation({ id }) {
  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api(`/api/orders/${encodeURIComponent(id)}`)
      .then((data) => {
        if (!cancelled) setOrder(data.order);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) {
    return (
      <section className="section">
        <div className="state-box" role="alert">
          <h2>Order not found</h2>
          <p className="muted">{error}</p>
          <a className="btn btn-ghost btn-inline" href="#/">
            Back to the shop
          </a>
        </div>
      </section>
    );
  }
  if (!order) {
    return (
      <section className="section">
        <p className="muted">Loading your order…</p>
      </section>
    );
  }

  return (
    <section className="section">
      <div className="state-box order-confirmation">
        <span className="eyebrow">Order {order.orderNumber}</span>
        <h2>Your order is saved</h2>
        <p className="muted">
          Status: {STATUS_LABELS[order.status] || order.status}. We saved
          your order and reserved your items. Complete payment to confirm
          it — nothing has been charged yet.
        </p>
        <ul className="checkout-lines">
          {order.items.map((item) => (
            <li key={item.productId}>
              <span>
                {item.name} <span className="muted">× {item.quantity}</span>
              </span>
              <strong>{formatPrice(item.lineTotal)}</strong>
            </li>
          ))}
          <li>
            <span>Shipping</span>
            <strong>
              {order.shippingCost === 0
                ? "Free"
                : formatPrice(order.shippingCost)}
            </strong>
          </li>
          <li className="summary-total">
            <span>Total</span>
            <strong>{formatPrice(order.total)}</strong>
          </li>
        </ul>
        <p className="muted">
          Deliver to {order.shipping.fullName}, {order.shipping.address},{" "}
          {order.shipping.city}, {order.shipping.postalCode},{" "}
          {order.shipping.country}.
        </p>
        <a className="btn btn-primary btn-inline" href="#/">
          Continue shopping
        </a>
      </div>
    </section>
  );
}
