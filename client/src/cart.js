// Cart lives in localStorage so it survives refreshes and sign-in.
// Prices here are for display only; the server re-prices every order.
const CART_KEY = "shopora-cart";
const EVENT = "shopora-cart-change";

export function readCart() {
  try {
    const items = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
    if (!Array.isArray(items)) return [];
    return items.filter(
      (item) =>
        item &&
        item.productId &&
        Number.isInteger(item.quantity) &&
        item.quantity > 0
    );
  } catch {
    return [];
  }
}

function writeCart(items) {
  localStorage.setItem(CART_KEY, JSON.stringify(items));
  window.dispatchEvent(new CustomEvent(EVENT));
  return items;
}

export function addToCart(product, quantity = 1) {
  const items = readCart();
  const existing = items.find((item) => item.productId === product.id);
  const cap = Math.min(product.stock || 10, 10);
  if (existing) {
    existing.quantity = Math.min(existing.quantity + quantity, cap);
    existing.price = product.price;
    existing.stock = product.stock;
  } else {
    items.push({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      category: product.category,
      imageUrl: product.imageUrl || "",
      price: product.price,
      stock: product.stock,
      quantity: Math.min(quantity, cap),
    });
  }
  return writeCart(items);
}

export function setCartQuantity(productId, quantity) {
  const items = readCart()
    .map((item) =>
      item.productId === productId
        ? { ...item, quantity: Math.min(quantity, Math.min(item.stock || 10, 10)) }
        : item
    )
    .filter((item) => item.quantity > 0);
  return writeCart(items);
}

export function removeFromCart(productId) {
  return writeCart(readCart().filter((item) => item.productId !== productId));
}

export function clearCart() {
  return writeCart([]);
}

export function cartCount(items = readCart()) {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}

export function cartSubtotal(items = readCart()) {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

// Mirrors the server shipping rule for the estimate shown in the cart.
export function shippingEstimate(subtotal) {
  if (subtotal <= 0) return 0;
  return subtotal >= 75 ? 0 : 6.95;
}

export function onCartChange(handler) {
  window.addEventListener(EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}
