import { useState } from "react";
import { discountPercent, formatPrice } from "../format.js";

// Product photo with a graceful fallback: if the image is missing or
// fails to load, show a clean placeholder instead of a broken icon.
export function ProductImage({ product, className = "" }) {
  const [failed, setFailed] = useState(false);
  if (!product.imageUrl || failed) {
    return (
      <div className={`product-image placeholder ${className}`} aria-hidden="true">
        <span>{product.category}</span>
      </div>
    );
  }
  return (
    <img
      className={`product-image ${className}`}
      src={product.imageUrl}
      alt={product.name}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

export function StockNote({ product }) {
  if (!product.inStock) return <span className="stock out">Out of stock</span>;
  if (product.stock <= 10) {
    return <span className="stock low">Only {product.stock} left</span>;
  }
  return <span className="stock in">In stock</span>;
}

export default function ProductCard({ product }) {
  const off = discountPercent(product);
  return (
    <a className="product-card" href={`#/product/${product.slug}`}>
      <div className="product-media">
        <ProductImage product={product} />
        <div className="product-badges">
          {product.featured && <span className="pill pill-featured">Featured</span>}
          {off > 0 && <span className="pill pill-sale">Save {off}%</span>}
          {!product.inStock && <span className="pill pill-out">Sold out</span>}
        </div>
      </div>
      <div className="product-body">
        <span className="product-category">{product.category}</span>
        <h3>{product.name}</h3>
        <div className="price-row">
          <span className="price">{formatPrice(product.price)}</span>
          {product.compareAtPrice && (
            <span className="compare-price">
              {formatPrice(product.compareAtPrice)}
            </span>
          )}
          <StockNote product={product} />
        </div>
      </div>
    </a>
  );
}
