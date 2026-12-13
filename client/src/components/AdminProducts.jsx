import { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";
import { formatPrice } from "../format.js";

const FILTERS = [
  ["all", "All products"],
  ["active", "Visible in store"],
  ["inactive", "Hidden"],
];

const EMPTY_FORM = {
  name: "",
  slug: "",
  category: "",
  price: "",
  compareAtPrice: "",
  stock: "0",
  imageUrl: "",
  description: "",
  tags: "",
  featured: false,
  isActive: true,
};

// Prices are typed in dollars and stored in cents on the server. Only
// accept an exact amount here too, so 19.99 can never drift to 19.98.
function validPrice(value) {
  return /^\d+(\.\d{1,2})?$/.test(String(value).trim());
}

function formFromProduct(product) {
  return {
    name: product.name,
    slug: "",
    category: product.category,
    price: (product.priceCents / 100).toFixed(2),
    compareAtPrice:
      product.compareAtPrice == null
        ? ""
        : Number(product.compareAtPrice).toFixed(2),
    stock: String(product.stock),
    imageUrl: product.imageUrl || "",
    description: product.description || "",
    tags: (product.tags || []).join(", "),
    featured: Boolean(product.featured),
    isActive: product.isActive !== false,
  };
}

export default function AdminProducts({ onChanged }) {
  const [products, setProducts] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState("");
  const [editing, setEditing] = useState(null); // product, "new", or null
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(page),
      limit: "10",
      status,
    });
    if (search.trim()) params.set("search", search.trim());
    const data = await api(`/api/admin/products?${params}`);
    setProducts(data.products);
    setPagination(data.pagination);
  }, [page, status, search]);

  useEffect(() => {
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
  }, [load, search]);

  function openForm(product) {
    setError("");
    setNotice("");
    setEditing(product || "new");
    setForm(product ? formFromProduct(product) : EMPTY_FORM);
  }

  async function refresh(message) {
    setNotice(message);
    await load();
    if (onChanged) onChanged().catch(() => {});
  }

  async function save(event) {
    event.preventDefault();
    setError("");
    if (!validPrice(form.price) || Number(form.price) <= 0) {
      setError("Enter a price above 0, like 19.99 (at most two decimal places).");
      return;
    }
    if (form.compareAtPrice && !validPrice(form.compareAtPrice)) {
      setError("Compare-at price must be an amount like 29.99, or left blank.");
      return;
    }
    const stock = Number(form.stock);
    if (!Number.isInteger(stock) || stock < 0) {
      setError("Stock must be a whole number, 0 or more.");
      return;
    }
    const body = {
      name: form.name.trim(),
      category: form.category.trim(),
      price: form.price.trim(),
      compareAtPrice: form.compareAtPrice.trim() || null,
      stock,
      imageUrl: form.imageUrl.trim(),
      description: form.description.trim(),
      tags: form.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      featured: form.featured,
      isActive: form.isActive,
    };
    // Blank slug: a new product gets one from its name, and an edited
    // product keeps its current slug so shared links keep working.
    if (form.slug.trim()) body.slug = form.slug.trim();

    setSaving(true);
    try {
      const data =
        editing === "new"
          ? await api("/api/products", { method: "POST", body })
          : await api(`/api/products/${editing.id}`, {
              method: "PUT",
              body,
            });
      setEditing(null);
      await refresh(
        editing === "new"
          ? `${data.product.name} added to the catalog.`
          : `${data.product.name} saved.`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(product) {
    setError("");
    setNotice("");
    setBusyId(product.id);
    try {
      await api(`/api/products/${product.id}`, {
        method: "PATCH",
        body: { isActive: !product.isActive },
      });
      await refresh(
        product.isActive
          ? `${product.name} is hidden from the store. You can bring it back any time.`
          : `${product.name} is visible in the store again.`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  }

  async function remove(product) {
    const warning = `Delete ${product.name} for good? Past orders keep their own copy, but the product page link will stop working. Hiding it instead keeps everything intact.`;
    if (!window.confirm(warning)) return;
    setError("");
    setNotice("");
    setBusyId(product.id);
    try {
      await api(`/api/products/${product.id}`, { method: "DELETE" });
      if (editing && editing !== "new" && editing.id === product.id) {
        setEditing(null);
      }
      await refresh(`${product.name} deleted.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  }

  const set = (key) => (event) =>
    setForm((current) => ({
      ...current,
      [key]:
        event.target.type === "checkbox"
          ? event.target.checked
          : event.target.value,
    }));

  return (
    <div>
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

      <div className="toolbar admin-toolbar">
        <div className="search-box">
          <label className="visually-hidden" htmlFor="admin-product-search">
            Search products
          </label>
          <input
            id="admin-product-search"
            type="search"
            placeholder="Search name, slug, category, tag…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <label className="visually-hidden" htmlFor="admin-product-status">
          Filter by visibility
        </label>
        <select
          id="admin-product-status"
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
        <button
          type="button"
          className="btn btn-primary btn-inline"
          onClick={() => openForm(null)}
        >
          Add product
        </button>
      </div>

      {editing && (
        <form className="card product-form" onSubmit={save}>
          <h3>{editing === "new" ? "Add product" : `Edit ${editing.name}`}</h3>
          <div className="form-grid">
            <label>
              Name
              <input
                required
                maxLength={120}
                value={form.name}
                onChange={set("name")}
                placeholder="Noir Oud Eau de Parfum 100ml"
              />
            </label>
            <label>
              Category
              <input
                required
                maxLength={40}
                value={form.category}
                onChange={set("category")}
                placeholder="Fragrance"
              />
            </label>
            <label>
              Price ($)
              <input
                required
                inputMode="decimal"
                value={form.price}
                onChange={set("price")}
                placeholder="19.99"
              />
            </label>
            <label>
              Compare-at price ($, optional)
              <input
                inputMode="decimal"
                value={form.compareAtPrice}
                onChange={set("compareAtPrice")}
                placeholder="29.99"
              />
            </label>
            <label>
              Stock
              <input
                required
                type="number"
                min="0"
                step="1"
                value={form.stock}
                onChange={set("stock")}
              />
            </label>
            <label>
              Slug (optional)
              <input
                value={form.slug}
                onChange={set("slug")}
                placeholder={
                  editing === "new"
                    ? "Made from the name if left blank"
                    : `Keep ${editing.slug}`
                }
              />
            </label>
          </div>
          <label>
            Photo URL
            <input
              type="url"
              value={form.imageUrl}
              onChange={set("imageUrl")}
              placeholder="https://…"
            />
          </label>
          <label>
            Description
            <textarea
              rows={3}
              maxLength={2000}
              value={form.description}
              onChange={set("description")}
            />
          </label>
          <label>
            Tags (comma separated)
            <input
              value={form.tags}
              onChange={set("tags")}
              placeholder="gift, oud, unisex"
            />
          </label>
          <div className="check-row">
            <label className="check-label">
              <input
                type="checkbox"
                checked={form.featured}
                onChange={set("featured")}
              />
              Featured pick
            </label>
            <label className="check-label">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={set("isActive")}
              />
              Visible in store
            </label>
          </div>
          <div className="admin-actions">
            <button
              type="submit"
              className="btn btn-primary btn-inline"
              disabled={saving}
            >
              {saving
                ? "Saving…"
                : editing === "new"
                  ? "Add product"
                  : "Save changes"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-inline"
              onClick={() => setEditing(null)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {!products ? (
        <p className="muted">Loading products…</p>
      ) : products.length === 0 ? (
        <div className="state-box">
          <h3>No products match</h3>
          <p className="muted">
            {search || status !== "all"
              ? "Try a different search or filter."
              : "Add your first product to start selling."}
          </p>
          {(search || status !== "all") && (
            <button
              type="button"
              className="btn btn-ghost btn-inline"
              onClick={() => {
                setSearch("");
                setStatus("all");
                setPage(1);
              }}
            >
              Clear search and filter
            </button>
          )}
        </div>
      ) : (
        <ul className="order-list">
          {products.map((product) => (
            <li key={product.id} className="card order-row">
              <div className="order-row-main">
                <div className="order-row-head">
                  <strong>{product.name}</strong>
                  {!product.isActive && (
                    <span className="status-badge status-cancelled">
                      Hidden
                    </span>
                  )}
                  {product.featured && (
                    <span className="status-badge">Featured</span>
                  )}
                  <span className="muted">
                    {product.category} · /{product.slug}
                  </span>
                </div>
                <p className="muted">
                  {product.stock === 0
                    ? "Out of stock"
                    : product.stock <= 5
                      ? `Only ${product.stock} left`
                      : `${product.stock} in stock`}
                  {product.compareAtPrice
                    ? ` · was ${formatPrice(product.compareAtPrice)}`
                    : ""}
                </p>
                <div className="admin-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-inline"
                    onClick={() => openForm(product)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-inline"
                    disabled={busyId === product.id}
                    onClick={() => toggleActive(product)}
                  >
                    {busyId === product.id
                      ? "Saving…"
                      : product.isActive
                        ? "Hide from store"
                        : "Show in store"}
                  </button>
                  {product.isActive && (
                    <a
                      className="btn btn-ghost btn-inline"
                      href={`#/product/${product.slug}`}
                    >
                      View
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-inline btn-danger"
                    disabled={busyId === product.id}
                    onClick={() => remove(product)}
                  >
                    Delete
                  </button>
                </div>
              </div>
              <div className="order-row-side">
                <strong>{formatPrice(product.price)}</strong>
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
            {pagination.total} products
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
    </div>
  );
}
