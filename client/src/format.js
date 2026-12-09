// Prices arrive from the API in dollars; show cents only when needed.
export function formatPrice(value) {
  const amount = Number(value) || 0;
  return `$${amount.toFixed(amount % 1 === 0 ? 0 : 2)}`;
}

export function discountPercent(product) {
  if (!product.compareAtPrice || product.compareAtPrice <= product.price) {
    return 0;
  }
  return Math.round(
    ((product.compareAtPrice - product.price) / product.compareAtPrice) * 100
  );
}
