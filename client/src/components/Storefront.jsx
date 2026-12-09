import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import ProductCard, { ProductImage } from "./ProductCard.jsx";

const PAGE_SIZE = 8;
const PRICE_RANGES = [
  { value: "", label: "Any price" },
  { value: "under-50", label: "Under $50", maxPrice: 50 },
  { value: "50-100", label: "$50 to $100", minPrice: 50, maxPrice: 100 },
  { value: "over-100", label: "Over $100", minPrice: 100 },
];
const SORTS = [
  { value: "newest", label: "Newest" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "name", label: "Name A–Z" },
];

function buildQuery({ search, category, sort, priceRange, inStockOnly, page }) {
  const params = new URLSearchParams({
    sort,
    page: String(page),
    limit: String(PAGE_SIZE),
  });
  if (search.trim()) params.set("q", search.trim());
  if (category) params.set("category", category);
  if (inStockOnly) params.set("inStock", "true");
  const range = PRICE_RANGES.find((item) => item.value === priceRange);
  if (range?.minPrice) params.set("minPrice", String(range.minPrice));
  if (range?.maxPrice) params.set("maxPrice", String(range.maxPrice));
  return params.toString();
}

export default function Storefront() {
  const [categories, setCategories] = useState([]);
  const [featured, setFeatured] = useState([]);
  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("newest");
  const [priceRange, setPriceRange] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const shopRef = useRef(null);

  // Wait for a pause in typing before hitting the API.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    api("/api/products/categories")
      .then((data) => setCategories(data.categories))
      .catch(() => setCategories([]));
    api("/api/products?featured=true&limit=4")
      .then((data) => setFeatured(data.products))
      .catch(() => setFeatured([]));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    const query = buildQuery({
      search: debouncedSearch,
      category,
      sort,
      priceRange,
      inStockOnly,
      page,
    });
    api(`/api/products?${query}`)
      .then((data) => {
        if (cancelled) return;
        setProducts(data.products);
        setPagination(data.pagination);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, category, sort, priceRange, inStockOnly, page, reloadKey]);

  // Any filter change starts again from the first page.
  function applyFilter(setter) {
    return (value) => {
      setter(value);
      setPage(1);
    };
  }

  function clearFilters() {
    setSearch("");
    setCategory("");
    setSort("newest");
    setPriceRange("");
    setInStockOnly(false);
    setPage(1);
  }

  function shopCategory(name) {
    applyFilter(setCategory)(name);
    shopRef.current?.scrollIntoView({ behavior: "smooth" });
  }

  const filtersActive =
    search || category || priceRange || inStockOnly || sort !== "newest";
  const heroProduct = featured[0];

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">Fragrance · Watches · Bags · Apparel</span>
          <h1>Everything you need, one cart away.</h1>
          <p>
            Browse the catalog, check out securely with Stripe, and track
            your order from payment to delivery.
          </p>
          <div className="hero-actions">
            <button
              className="btn btn-primary btn-inline"
              onClick={() =>
                shopRef.current?.scrollIntoView({ behavior: "smooth" })
              }
            >
              Shop the catalog
            </button>
            {categories.length > 0 && (
              <span className="muted">
                {categories.reduce((sum, item) => sum + item.count, 0)}{" "}
                products in {categories.length} categories
              </span>
            )}
          </div>
          <ul className="perks">
            <li>Secure card payments</li>
            <li>Live stock and honest prices</li>
            <li>Order tracking on every purchase</li>
          </ul>
        </div>
        {heroProduct && (
          <a className="hero-media" href={`#/product/${heroProduct.slug}`}>
            <ProductImage product={heroProduct} />
            <span className="hero-media-caption">
              Featured: {heroProduct.name}
            </span>
          </a>
        )}
      </section>

      {categories.length > 0 && (
        <section className="section" aria-label="Categories">
          <div className="category-row">
            <button
              className={category === "" ? "chip active" : "chip"}
              onClick={() => shopCategory("")}
            >
              All products
            </button>
            {categories.map((item) => (
              <button
                key={item.name}
                className={category === item.name ? "chip active" : "chip"}
                onClick={() => shopCategory(item.name)}
              >
                {item.name} <span className="chip-count">{item.count}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {featured.length > 0 && !filtersActive && (
        <section className="section" aria-label="Featured products">
          <div className="section-head">
            <h2>Featured picks</h2>
            <p className="muted">Hand-picked from the catalog.</p>
          </div>
          <div className="product-grid">
            {featured.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </section>
      )}

      <section className="section" ref={shopRef} aria-label="All products">
        <div className="section-head">
          <h2>{category || "Shop all products"}</h2>
          {pagination && !loading && (
            <p className="muted">
              {pagination.total}{" "}
              {pagination.total === 1 ? "product" : "products"}
              {debouncedSearch && <> matching “{debouncedSearch}”</>}
            </p>
          )}
        </div>

        <div className="toolbar">
          <label className="search-box">
            <span className="visually-hidden">Search products</span>
            <input
              type="search"
              placeholder="Search perfume, watches, bags…"
              value={search}
              onChange={(e) => applyFilter(setSearch)(e.target.value)}
            />
          </label>
          <label>
            <span className="visually-hidden">Sort products</span>
            <select
              value={sort}
              onChange={(e) => applyFilter(setSort)(e.target.value)}
            >
              {SORTS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="visually-hidden">Price range</span>
            <select
              value={priceRange}
              onChange={(e) => applyFilter(setPriceRange)(e.target.value)}
            >
              {PRICE_RANGES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={(e) => applyFilter(setInStockOnly)(e.target.checked)}
            />
            In stock only
          </label>
        </div>

        {error ? (
          <div className="state-box" role="alert">
            <h3>We could not load the catalog</h3>
            <p className="muted">{error}</p>
            <button
              className="btn btn-ghost"
              onClick={() => setReloadKey((key) => key + 1)}
            >
              Try again
            </button>
          </div>
        ) : loading ? (
          <div className="product-grid" aria-label="Loading products">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="product-card skeleton" aria-hidden="true">
                <div className="product-media skeleton-block" />
                <div className="product-body">
                  <div className="skeleton-line short" />
                  <div className="skeleton-line" />
                  <div className="skeleton-line short" />
                </div>
              </div>
            ))}
          </div>
        ) : products.length === 0 ? (
          <div className="state-box">
            <h3>No products match those filters</h3>
            <p className="muted">
              Try a different search, or clear the filters to see the whole
              catalog.
            </p>
            <button className="btn btn-ghost" onClick={clearFilters}>
              Clear filters
            </button>
          </div>
        ) : (
          <>
            <div className="product-grid">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
            {pagination && pagination.totalPages > 1 && (
              <nav className="pagination" aria-label="Product pages">
                <button
                  className="btn btn-ghost"
                  disabled={!pagination.hasPrev}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous
                </button>
                <span className="muted">
                  Page {pagination.page} of {pagination.totalPages}
                </span>
                <button
                  className="btn btn-ghost"
                  disabled={!pagination.hasNext}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </button>
              </nav>
            )}
          </>
        )}
      </section>
    </>
  );
}
