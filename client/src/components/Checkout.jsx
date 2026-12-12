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
import { OrderTimeline, StatusBadge } from "./Orders.jsx";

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
  // Set when the order saved but payment could not start, so the
  // customer can open the order and pay from there later.
  const [savedOrderId, setSavedOrderId] = useState("");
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
      // The order is saved first; Stripe then takes the payment on
      // its own page and the webhook confirms the order.
      try {
        const payment = await api(
          `/api/orders/${data.order.id}/checkout-session`,
          { method: "POST" }
        );
        window.location.href = payment.url;
      } catch (paymentErr) {
        setSavedOrderId(data.order.id);
        setError(paymentErr.message);
        setPlacing(false);
      }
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
          {savedOrderId ? (
            <a
              className="btn btn-primary btn-inline"
              href={`#/order/${savedOrderId}`}
            >
              View your saved order
            </a>
          ) : (
            <button className="btn btn-primary" disabled={placing}>
              {placing ? "Saving your order…" : "Continue to payment"}
            </button>
          )}
          <p className="muted">
            You will pay securely on Stripe after your order is saved.
            Nothing is charged until you complete payment there.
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

const HEADINGS = {
  pending_payment: "Your order is saved",
  confirmed: "Payment received, thank you",
  shipped: "Your order is on its way",
  delivered: "Your order was delivered",
  cancelled: "This order was cancelled",
};

export function OrderConfirmation({ id }) {
  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");
  const [payError, setPayError] = useState("");
  const [paying, setPaying] = useState(false);
  // Stripe returns here with ?payment=success or ?payment=cancelled
  // before the hash route.
  const paymentReturn = new URLSearchParams(window.location.search).get(
    "payment"
  );

  useEffect(() => {
    let cancelled = false;
    let timer;
    let attempts = 0;
    const load = () => {
      api(`/api/orders/${encodeURIComponent(id)}`)
        .then((data) => {
          if (cancelled) return;
          setOrder(data.order);
          // After a successful payment the webhook can land a moment
          // after the redirect, so check again a few times.
          if (
            paymentReturn === "success" &&
            data.order.paymentStatus !== "paid" &&
            attempts < 5
          ) {
            attempts += 1;
            timer = setTimeout(load, 2000);
          }
        })
        .catch((err) => {
          if (!cancelled) setError(err.message);
        });
    };
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, paymentReturn]);

  async function payNow() {
    setPayError("");
    setPaying(true);
    try {
      const payment = await api(`/api/orders/${id}/checkout-session`, {
        method: "POST",
      });
      window.location.href = payment.url;
    } catch (err) {
      setPayError(err.message);
      setPaying(false);
    }
  }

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
        <h2>{HEADINGS[order.status] || "Your order"}</h2>
        <p>
          <StatusBadge status={order.status} />
        </p>
        {paymentReturn === "cancelled" &&
          order.paymentStatus !== "paid" && (
            <p className="notice" role="status">
              Payment was cancelled, so nothing was charged. Your order
              is still saved below whenever you are ready to pay.
            </p>
          )}
        {paymentReturn === "success" &&
          order.paymentStatus !== "paid" && (
            <p className="notice" role="status">
              Thanks, Stripe sent you back here. We are confirming your
              payment now, this page updates on its own.
            </p>
          )}
        <p className="muted">
          {order.status === "cancelled"
            ? order.paymentStatus === "paid"
              ? "This order was cancelled after payment. Please contact the store about your refund."
              : "This order was cancelled and nothing was charged. You are welcome to place a new one."
            : order.status === "delivered"
              ? "Thanks for shopping with Shopora."
              : order.status === "shipped"
                ? "Your parcel has left the store and is on its way to you."
                : order.paymentStatus === "paid"
                  ? "Your payment is confirmed and your order is being prepared."
                  : "We saved your order and reserved your items. Complete payment to confirm it, nothing has been charged yet."}
        </p>
        <OrderTimeline order={order} />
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
        {payError && (
          <p className="error" role="alert">
            {payError}
          </p>
        )}
        {order.paymentStatus !== "paid" &&
          order.status === "pending_payment" && (
            <button
              type="button"
              className="btn btn-primary btn-inline"
              onClick={payNow}
              disabled={paying}
            >
              {paying ? "Opening secure payment…" : "Pay now with Stripe"}
            </button>
          )}
        <a className="btn btn-ghost btn-inline" href="#/orders">
          My orders
        </a>
        <a className="btn btn-ghost btn-inline" href="#/">
          Continue shopping
        </a>
      </div>
    </section>
  );
}
