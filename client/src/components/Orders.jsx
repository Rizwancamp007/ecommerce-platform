import { useEffect, useState } from "react";
import { api, getToken } from "../api.js";
import { formatPrice } from "../format.js";

export const STATUS_LABELS = {
  pending_payment: "Awaiting payment",
  confirmed: "Confirmed",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

export function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function StatusBadge({ status }) {
  return (
    <span className={`status-badge status-${status}`}>
      {STATUS_LABELS[status] || status}
    </span>
  );
}

// Placed, paid, shipped, delivered — each step shows its real date
// once it has happened. A cancelled order shows where it stopped.
export function OrderTimeline({ order }) {
  if (order.status === "cancelled") {
    return (
      <ol className="timeline">
        <li className="done">
          <span className="timeline-dot" aria-hidden="true" />
          <div>
            <strong>Order placed</strong>
            <span className="muted">{formatDate(order.createdAt)}</span>
          </div>
        </li>
        <li className="cancelled">
          <span className="timeline-dot" aria-hidden="true" />
          <div>
            <strong>Cancelled</strong>
            <span className="muted">
              {formatDate(order.cancelledAt) || "This order was cancelled"}
            </span>
          </div>
        </li>
      </ol>
    );
  }

  const steps = [
    ["Order placed", order.createdAt, true],
    ["Payment confirmed", order.paidAt, order.paymentStatus === "paid"],
    ["Shipped", order.shippedAt, Boolean(order.shippedAt)],
    ["Delivered", order.deliveredAt, Boolean(order.deliveredAt)],
  ];
  const current = steps.findIndex(([, , done]) => !done);

  return (
    <ol className="timeline">
      {steps.map(([label, date, done], index) => (
        <li
          key={label}
          className={done ? "done" : index === current ? "current" : ""}
          aria-current={index === current ? "step" : undefined}
        >
          <span className="timeline-dot" aria-hidden="true" />
          <div>
            <strong>{label}</strong>
            <span className="muted">
              {done ? formatDate(date) : index === current ? "In progress" : "Pending"}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function MyOrders({ user }) {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!getToken()) return;
    let cancelled = false;
    api("/api/orders")
      .then((data) => {
        if (!cancelled) setOrders(data.orders);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (!getToken()) {
    return (
      <section className="section">
        <div className="state-box">
          <h2>Sign in to see your orders</h2>
          <p className="muted">
            Your order history and tracking live with your account.
          </p>
          <a className="btn btn-primary btn-inline" href="#/account">
            Sign in
          </a>
        </div>
      </section>
    );
  }

  return (
    <section className="section">
      <div className="section-head">
        <h2>My orders</h2>
        <a href="#/">Continue shopping</a>
      </div>
      {error ? (
        <div className="state-box" role="alert">
          <h3>Could not load your orders</h3>
          <p className="muted">{error}</p>
        </div>
      ) : !orders ? (
        <p className="muted">Loading your orders…</p>
      ) : orders.length === 0 ? (
        <div className="state-box">
          <h3>No orders yet</h3>
          <p className="muted">
            When you place an order it will show up here with tracking.
          </p>
          <a className="btn btn-primary btn-inline" href="#/">
            Browse the shop
          </a>
        </div>
      ) : (
        <ul className="order-list">
          {orders.map((order) => (
            <li key={order.id} className="card order-row">
              <div className="order-row-main">
                <div className="order-row-head">
                  <strong>{order.orderNumber}</strong>
                  <StatusBadge status={order.status} />
                </div>
                <p className="muted">
                  Placed {formatDate(order.createdAt)} ·{" "}
                  {order.items.reduce((sum, item) => sum + item.quantity, 0)}{" "}
                  item
                  {order.items.reduce((sum, item) => sum + item.quantity, 0) ===
                  1
                    ? ""
                    : "s"}{" "}
                  · {order.items.map((item) => item.name).join(", ")}
                </p>
                {order.status === "pending_payment" && (
                  <p className="notice">
                    Payment is still due — your items are reserved until you
                    complete it.
                  </p>
                )}
              </div>
              <div className="order-row-side">
                <strong>{formatPrice(order.total)}</strong>
                <span className="muted">
                  {order.paymentStatus === "paid" ? "Paid" : "Not paid yet"}
                </span>
                <a
                  className="btn btn-ghost btn-inline"
                  href={`#/order/${order.id}`}
                >
                  Track order
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
