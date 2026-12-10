import { useEffect, useState } from "react";
import { api } from "../api.js";
import { addToCart } from "../cart.js";
import { discountPercent, formatPrice } from "../format.js";
import ProductCard, { ProductImage, StockNote } from "./ProductCard.jsx";

export default function ProductDetail({ slug }) {
  const [product, setProduct] = useState(null);
  const [related, setRelated] = useState([]);
  const [quantity, setQuantity] = useState(1);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setProduct(null);
    setRelated([]);
    setQuantity(1);
    setNotice("");
    api(`/api/products/${encodeURIComponent(slug)}`)
      .then(async (data) => {
        if (cancelled) return;
        setProduct(data.product);
        const sameCategory = await api(
          `/api/products?category=${encodeURIComponent(
            data.product.category
          )}&limit=5`
        ).catch(() => ({ products: [] }));
        if (!cancelled) {
          setRelated(
            sameCategory.products
              .filter((item) => item.id !== data.product.id)
              .slice(0, 4)
          );
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    window.scrollTo({ top: 0 });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (loading) {
    return (
      <section className="section">
        <p className="muted">Loading product…</p>
      </section>
    );
  }

  if (error || !product) {
    return (
      <section className="section">
        <div className="state-box" role="alert">
          <h2>Product not found</h2>
          <p className="muted">
            {error || "This product may have been removed from the catalog."}
          </p>
          <a className="btn btn-ghost" href="#/">
            Back to the shop
          </a>
        </div>
      </section>
    );
  }

  const off = discountPercent(product);
  const maxQuantity = Math.min(product.stock, 10);

  return (
    <section className="section">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <a href="#/">Shop</a>
        <span aria-hidden="true">/</span>
        <span>{product.category}</span>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{product.name}</span>
      </nav>

      <div className="detail">
        <div className="detail-media">
          <ProductImage product={product} />
          <div className="product-badges">
            {product.featured && (
              <span className="pill pill-featured">Featured</span>
            )}
            {off > 0 && <span className="pill pill-sale">Save {off}%</span>}
          </div>
        </div>

        <div className="detail-copy">
          <span className="product-category">{product.category}</span>
          <h1>{product.name}</h1>
          <div className="price-row detail-price">
            <span className="price">{formatPrice(product.price)}</span>
            {product.compareAtPrice && (
              <span className="compare-price">
                {formatPrice(product.compareAtPrice)}
              </span>
            )}
            <StockNote product={product} />
          </div>
          <p className="detail-description">
            {product.description || "No description yet for this product."}
          </p>

          {product.tags.length > 0 && (
            <div className="tag-row">
              {product.tags.map((tag) => (
                <span key={tag} className="tag">
                  {tag}
                </span>
              ))}
            </div>
          )}

          <div className="buy-row">
            <label className="quantity">
              Quantity
              <span className="quantity-controls">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  disabled={quantity <= 1}
                  onClick={() => setQuantity((value) => value - 1)}
                >
                  −
                </button>
                <input
                  type="number"
                  min="1"
                  max={maxQuantity || 1}
                  value={quantity}
                  disabled={!product.inStock}
                  onChange={(e) => {
                    const value = Number(e.target.value);
                    if (Number.isInteger(value)) {
                      setQuantity(
                        Math.min(Math.max(value, 1), maxQuantity || 1)
                      );
                    }
                  }}
                />
                <button
                  type="button"
                  aria-label="Increase quantity"
                  disabled={!product.inStock || quantity >= maxQuantity}
                  onClick={() => setQuantity((value) => value + 1)}
                >
                  +
                </button>
              </span>
            </label>
            <button
              className="btn btn-primary btn-inline"
              disabled={!product.inStock}
              onClick={() => {
                addToCart(product, quantity);
                setNotice(
                  `Added ${quantity} to your cart.`
                );
              }}
            >
              {product.inStock ? "Add to cart" : "Out of stock"}
            </button>
          </div>
          {notice && (
            <p className="notice" role="status">
              {notice}{" "}
              <a href="#/cart">View cart</a> or{" "}
              <a href="#/checkout">go to checkout</a>.
            </p>
          )}
          <ul className="perks detail-perks">
            <li>Price checked on the server at checkout</li>
            <li>Secure payment through Stripe</li>
            <li>Track your order after checkout</li>
          </ul>
        </div>
      </div>

      {related.length > 0 && (
        <div className="related">
          <div className="section-head">
            <h2>More in {product.category}</h2>
          </div>
          <div className="product-grid">
            {related.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
