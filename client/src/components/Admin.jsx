import { useCallback, useEffect, useState } from "react";
import { api, getToken } from "../api.js";
import { formatPrice } from "../format.js";
import { STATUS_LABELS, StatusBadge, formatDate } from "./Orders.jsx";
import AdminProducts from "./AdminProducts.jsx";

const FILTERS = [
  ["", "All orders"],
  ["pending_payment", "Awaiting payment"],
  ["confirmed", "Confirmed"],
  ["shipped", "Shipped"],
  ["delivered", "Delivered"],
  ["cancelled", "Cancelled"],
];

// The same moves the server allows, so the buttons never offer a
// change that would be refused.
const ACTIONS = {
  pending_payment: [["cancelled", "Cancel order"]],
  confirmed: [
    ["shipped", "Mark shipped"],
    ["cancelled", "Cancel order"],
  ],
  shipped: [["delivered", "Mark delivered"]],
  delivered: [],
  cancelled: [],
};

export default function Admin({ user, checking }) {
  const [stats, setStats] = useState(null);
  const [orders, setOrders] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState("");
  const [tab, setTab] = useState("orders");

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), limit: "10" });
    if (status) params.set("status", status);
    if (search.trim()) params.set("search", search.trim());
    const [statsData, ordersData] = await Promise.all([
      api("/api/admin/stats"),
      api(`/api/admin/orders?${params}`),
    ]);
    setStats(statsData.stats);
    setOrders(ordersData.orders);
    setPagination(ordersData.pagination);
  }, [page, status, search]);

  useEffect(() => {
    if (user?.role !== "admin") return;
    let cancelled = false;
    const timer = setTimeout(() => {
      load().catch((err) => {
        if (!cancelled) setError(err.message);
      });
    }, search ? 300 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [user, load, search]);

  async function changeStatus(order, next) {
    if (next === "cancelled") {
      const warning =
        order.paymentStatus === "paid"
          ? `Cancel order ${order.orderNumber}? It was paid, so the customer will need a refund handled separately. Stock goes back on sale.`
          : `Cancel order ${order.orderNumber}? Its reserved stock goes back on sale.`;
      if (!window.confirm(warning)) return;
    }
    setError("");
    setNotice("");
    setBusyId(order.id);
    try {
      const data = await api(`/api/admin/orders/${order.id}/status`, {
        method: "PATCH",
        body: { status: next },
      });
      setNotice(
        `Order ${data.order.orderNumber} is now ${STATUS_LABELS[data.order.status].toLowerCase()}.`
      );
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  }

  if (checking) {
    return (
      <section className="section">
        <p className="muted">Loading…</p>
      </section>
    );
  }
  if (!getToken() || !user) {
    return (
      <section className="section">
        <div className="state-box">
          <h2>Sign in as admin</h2>
          <p className="muted">The dashboard is for the store admin account.</p>
          <a className="btn btn-primary btn-inline" href="#/account">
            Sign in
          </a>
        </div>
      </section>
    );
  }
  if (user.role !== "admin") {
    return (
      <section className="section">
        <div className="state-box">
          <h2>Admins only</h2>
          <p className="muted">
            You are signed in as a customer. Your orders are under My orders.
          </p>
          <a className="btn btn-primary btn-inline" href="#/orders">
            My orders
          </a>
        </div>
      </section>
    );
  }

  return (
    <section className="section">
      <div className="section-head">
        <h2>Admin dashboard</h2>
        <a href="#/">View store</a>
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}

      {stats && (
        <div className="stat-grid">
          <div className="card stat-card">
            <span className="muted">Revenue (paid orders)</span>
            <strong>{formatPrice(stats.revenue)}</strong>
            <span className="muted">
              {stats.paidOrders} paid · average{" "}
              {formatPrice(stats.averageOrderCents / 100)}
            </span>
          </div>
          <div className="card stat-card">
            <span className="muted">Orders</span>
            <strong>{stats.totalOrders}</strong>
            <span className="muted">
              {stats.byStatus.pending_payment} awaiting payment ·{" "}
              {stats.byStatus.confirmed} confirmed
            </span>
          </div>
          <div className="card stat-card">
            <span className="muted">To fulfil</span>
            <strong>
              {stats.byStatus.confirmed + stats.byStatus.shipped}
            </strong>
            <span className="muted">
              {stats.byStatus.shipped} shipped · {stats.byStatus.delivered}{" "}
              delivered
            </span>
          </div>
          <div className="card stat-card">
            <span className="muted">Products</span>
            <strong>{stats.products.active}</strong>
            <span className="muted">
              {stats.products.lowStock} low on stock ·{" "}
              {stats.products.outOfStock} out of stock
            </span>
          </div>
        </div>
      )}

      <div className="admin-tabs" role="tablist" aria-label="Admin sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "orders"}
          className={tab === "orders" ? "tab active" : "tab"}
          onClick={() => setTab("orders")}
        >
          Orders
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "products"}
          className={tab === "products" ? "tab active" : "tab"}
          onClick={() => setTab("products")}
        >
          Products
        </button>
      </div>

      {tab === "products" ? (
        <AdminProducts onChanged={load} />
      ) : (
        <>
      <div className="toolbar admin-toolbar">
        <div className="search-box">
          <label className="visually-hidden" htmlFor="admin-search">
            Search orders
          </label>
          <input
            id="admin-search"
            type="search"
            placeholder="Search order number, customer, email, city…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <label className="visually-hidden" htmlFor="admin-status">
          Filter by status
        </label>
        <select
          id="admin-status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          {FILTERS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {!orders ? (
        <p className="muted">Loading orders…</p>
      ) : orders.length === 0 ? (
        <div className="state-box">
          <h3>No orders match</h3>
          <p className="muted">Try a different status or search.</p>
        </div>
      ) : (
        <ul className="order-list">
          {orders.map((order) => (
            <li key={order.id} className="card order-row">
              <div className="order-row-main">
                <div className="order-row-head">
                  <strong>{order.orderNumber}</strong>
                  <StatusBadge status={order.status} />
                  <span className="muted">
                    {order.paymentStatus === "paid"
                      ? `Paid ${formatDate(order.paidAt)}`
                      : "Not paid"}
                  </span>
                </div>
                <p className="muted">
                  {order.shipping.fullName} · {order.shipping.email} ·{" "}
                  {order.shipping.city}, {order.shipping.country} · placed{" "}
                  {formatDate(order.createdAt)}
                </p>
                <p className="muted">
                  {order.items
                    .map((item) => `${item.name} × ${item.quantity}`)
                    .join(", ")}
                </p>
                <div className="admin-actions">
                  {(ACTIONS[order.status] || []).map(([next, label]) => (
                    <button
                      key={next}
                      type="button"
                      className={
                        next === "cancelled"
                          ? "btn btn-ghost btn-inline"
                          : "btn btn-primary btn-inline"
                      }
                      disabled={busyId === order.id}
                      onClick={() => changeStatus(order, next)}
                    >
                      {busyId === order.id ? "Saving…" : label}
                    </button>
                  ))}
                  <a className="btn btn-ghost btn-inline" href={`#/order/${order.id}`}>
                    View
                  </a>
                </div>
              </div>
              <div className="order-row-side">
                <strong>{formatPrice(order.total)}</strong>
              </div>
            </li>
          ))}
        </ul>
      )}

      {pagination && pagination.totalPages > 1 && (
        <div className="pagination">
          <button
            type="button"
            className="btn btn-ghost btn-inline"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous
          </button>
          <span className="muted">
            Page {pagination.page} of {pagination.totalPages} ·{" "}
            {pagination.total} orders
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-inline"
            disabled={page >= pagination.totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      )}
        </>
      )}
    </section>
  );
}
