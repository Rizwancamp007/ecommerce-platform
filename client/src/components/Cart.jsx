import { useEffect, useState } from "react";
import {
  cartSubtotal,
  clearCart,
  onCartChange,
  readCart,
  removeFromCart,
  setCartQuantity,
  shippingEstimate,
} from "../cart.js";
import { formatPrice } from "../format.js";
import { ProductImage } from "./ProductCard.jsx";

export function OrderSummary({ items, subtotal }) {
  const shipping = shippingEstimate(subtotal);
  return (
    <aside className="card summary-card" aria-label="Order summary">
      <h2>Order summary</h2>
      <dl className="summary-rows">
        <div>
          <dt>Subtotal</dt>
          <dd>{formatPrice(subtotal)}</dd>
        </div>
        <div>
          <dt>Shipping</dt>
          <dd>{shipping === 0 ? "Free" : formatPrice(shipping)}</dd>
        </div>
        <div className="summary-total">
          <dt>Total</dt>
          <dd>{formatPrice(subtotal + shipping)}</dd>
        </div>
      </dl>
      {shipping > 0 ? (
        <p className="muted">
          Free shipping on orders of $75 or more.
        </p>
      ) : (
        <p className="muted">Your order ships free.</p>
      )}
      <p className="muted">
        Prices and stock are checked again on the server when you place
        the order, so the total you pay is always the current one.
      </p>
      {items.length > 0 && (
        <p className="muted">
          {items.reduce((sum, item) => sum + item.quantity, 0)} item(s) in
          this order.
        </p>
      )}
    </aside>
  );
}

export default function Cart() {
  const [items, setItems] = useState(readCart);

  useEffect(() => onCartChange(() => setItems(readCart())), []);

  if (items.length === 0) {
    return (
      <section className="section">
        <div className="state-box">
          <h2>Your cart is empty</h2>
          <p className="muted">
            Add something from the shop and it will show up here.
          </p>
          <a className="btn btn-primary btn-inline" href="#/">
            Continue shopping
          </a>
        </div>
      </section>
    );
  }

  const subtotal = cartSubtotal(items);

  return (
    <section className="section">
      <div className="section-head">
        <h2>Your cart</h2>
        <button
          type="button"
          className="btn btn-ghost btn-inline"
          onClick={() => clearCart()}
        >
          Clear cart
        </button>
      </div>
      <div className="checkout-layout">
        <ul className="cart-lines">
          {items.map((item) => (
            <li key={item.productId} className="cart-line card">
              <a href={`#/product/${item.slug}`} className="cart-thumb">
                <ProductImage product={item} />
              </a>
              <div className="cart-line-copy">
                <span className="product-category">{item.category}</span>
                <a href={`#/product/${item.slug}`}>
                  <strong>{item.name}</strong>
                </a>
                <span className="muted">{formatPrice(item.price)} each</span>
                {item.stock <= 10 && (
                  <span className="stock low">Only {item.stock} left</span>
                )}
              </div>
              <div className="cart-line-actions">
                <span className="quantity-controls">
                  <button
                    type="button"
                    aria-label={`Decrease quantity of ${item.name}`}
                    onClick={() =>
                      setCartQuantity(item.productId, item.quantity - 1)
                    }
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min="0"
                    max={Math.min(item.stock || 10, 10)}
                    value={item.quantity}
                    aria-label={`Quantity of ${item.name}`}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      if (Number.isInteger(value) && value >= 0) {
                        setCartQuantity(item.productId, value);
                      }
                    }}
                  />
                  <button
                    type="button"
                    aria-label={`Increase quantity of ${item.name}`}
                    disabled={item.quantity >= Math.min(item.stock || 10, 10)}
                    onClick={() =>
                      setCartQuantity(item.productId, item.quantity + 1)
                    }
                  >
                    +
                  </button>
                </span>
                <strong>{formatPrice(item.price * item.quantity)}</strong>
                <button
                  type="button"
                  className="btn btn-ghost btn-inline"
                  onClick={() => removeFromCart(item.productId)}
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
        <div>
          <OrderSummary items={items} subtotal={subtotal} />
          <a className="btn btn-primary checkout-cta" href="#/checkout">
            Go to checkout
          </a>
          <a className="btn btn-ghost checkout-cta" href="#/">
            Continue shopping
          </a>
        </div>
      </div>
    </section>
  );
}
