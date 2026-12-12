import { statusPatch } from "./orderStatus.js";

// Checkout rules. The client only sends product ids and quantities;
// names, prices, and totals always come from the catalog on the server.
export const MAX_LINE_QUANTITY = 10;
export const MAX_ORDER_LINES = 20;
export const FREE_SHIPPING_CENTS = 7500;
export const SHIPPING_CENTS = 695;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanText(value, max) {
  return String(value || "").trim().slice(0, max + 1);
}

// Merges duplicate lines for the same product and checks quantities.
export function validateOrderItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return { error: "Your cart is empty" };
  }
  if (items.length > MAX_ORDER_LINES) {
    return { error: "Too many different items in one order" };
  }
  const merged = new Map();
  for (const item of items) {
    const productId = String(item?.productId || "").trim();
    const quantity = Number(item?.quantity);
    if (!productId) return { error: "One cart item is missing its product" };
    if (!Number.isInteger(quantity) || quantity < 1) {
      return { error: "Quantities must be whole numbers, 1 or more" };
    }
    merged.set(productId, (merged.get(productId) || 0) + quantity);
  }
  const lines = [...merged.entries()].map(([productId, quantity]) => ({
    productId,
    quantity,
  }));
  if (lines.some((line) => line.quantity > MAX_LINE_QUANTITY)) {
    return {
      error: `You can order up to ${MAX_LINE_QUANTITY} of one item at a time`,
    };
  }
  return { lines };
}

export function validateShipping(input = {}) {
  const shipping = {
    fullName: cleanText(input.fullName, 80),
    email: cleanText(input.email, 120).toLowerCase(),
    phone: cleanText(input.phone, 30),
    address: cleanText(input.address, 200),
    city: cleanText(input.city, 80),
    postalCode: cleanText(input.postalCode, 20),
    country: cleanText(input.country, 80),
  };
  if (shipping.fullName.length < 2 || shipping.fullName.length > 80) {
    return { error: "Please enter the full name for delivery" };
  }
  if (!EMAIL_RE.test(shipping.email)) {
    return { error: "Please enter a valid email for order updates" };
  }
  if (shipping.phone.replace(/[^\d]/g, "").length < 7) {
    return { error: "Please enter a phone number for delivery" };
  }
  if (shipping.address.length < 5 || shipping.address.length > 200) {
    return { error: "Please enter the delivery address" };
  }
  if (shipping.city.length < 2 || shipping.city.length > 80) {
    return { error: "Please enter the city" };
  }
  if (shipping.postalCode.length < 3 || shipping.postalCode.length > 20) {
    return { error: "Please enter the postal code" };
  }
  if (shipping.country.length < 2 || shipping.country.length > 80) {
    return { error: "Please enter the country" };
  }
  return { shipping };
}

// Builds priced order lines from catalog products. Returns an error
// naming the product when it is missing, inactive, or short on stock.
export function priceOrder(lines, productsById) {
  const items = [];
  for (const line of lines) {
    const product = productsById.get(line.productId);
    if (!product || product.isActive === false) {
      return { error: "One item in your cart is no longer available" };
    }
    if (product.stock < line.quantity) {
      return {
        error:
          product.stock === 0
            ? `${product.name} is out of stock`
            : `Only ${product.stock} left of ${product.name}`,
      };
    }
    items.push({
      productId: String(product.id ?? product._id),
      name: product.name,
      slug: product.slug,
      imageUrl: product.imageUrl || "",
      priceCents: product.priceCents,
      quantity: line.quantity,
      lineTotalCents: product.priceCents * line.quantity,
    });
  }
  const subtotalCents = items.reduce((sum, item) => sum + item.lineTotalCents, 0);
  const shippingCents = subtotalCents >= FREE_SHIPPING_CENTS ? 0 : SHIPPING_CENTS;
  return {
    items,
    subtotalCents,
    shippingCents,
    totalCents: subtotalCents + shippingCents,
  };
}

// Cancels an order that has not shipped and gives its reserved stock
// back exactly once. The status change is claimed first, so a repeat
// cancel or a late payment expiry finds the order already cancelled
// and returns nothing. Returns the cancelled order, or null when the
// order could not be cancelled from its current state.
export async function cancelOrder(orderStore, productStore, order, extra = {}) {
  const id = String(order.id ?? order._id);
  // Read before claiming: the memory store hands back the same object,
  // so after the claim this flag already reads as restored.
  const alreadyRestored = Boolean(order.stockRestored);
  const claimed = await orderStore.updateIfStatus(
    id,
    ["pending_payment", "confirmed"],
    { ...statusPatch("cancelled"), stockRestored: true, ...extra }
  );
  if (!claimed) return null;
  if (!alreadyRestored) {
    for (const item of order.items) {
      await productStore.restoreStock(item.productId, item.quantity);
    }
  }
  return claimed;
}
