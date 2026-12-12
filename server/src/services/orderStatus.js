// Order fulfilment rules. An order only moves forward through these
// steps; delivered and cancelled are final. An unpaid order can never
// be shipped, and a cancelled order can never come back (its stock
// was already returned).
export const ORDER_STATUSES = [
  "pending_payment",
  "confirmed",
  "shipped",
  "delivered",
  "cancelled",
];

export const STATUS_LABELS = {
  pending_payment: "awaiting payment",
  confirmed: "confirmed",
  shipped: "shipped",
  delivered: "delivered",
  cancelled: "cancelled",
};

const TRANSITIONS = {
  pending_payment: ["cancelled"],
  confirmed: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
};

export function allowedTransitions(status) {
  return TRANSITIONS[status] || [];
}

export function canTransition(from, to) {
  return allowedTransitions(from).includes(to);
}

// Plain message for a move the rules do not allow.
export function transitionError(from, to) {
  if (!ORDER_STATUSES.includes(to)) return "Please choose a valid order status";
  if (from === to) return `This order is already ${STATUS_LABELS[from]}`;
  if (from === "pending_payment") {
    return "An order awaiting payment can only be cancelled, not shipped or delivered";
  }
  if (from === "delivered" || from === "cancelled") {
    return `A ${STATUS_LABELS[from]} order cannot change status`;
  }
  if (from === "shipped") {
    return "A shipped order can only be marked delivered";
  }
  return `A ${STATUS_LABELS[from] || from} order cannot be marked ${STATUS_LABELS[to] || to}`;
}

// The patch that records a status change, with the date it happened
// so the customer timeline shows real dates.
export function statusPatch(to, now = new Date().toISOString()) {
  const patch = { status: to };
  if (to === "shipped") patch.shippedAt = now;
  if (to === "delivered") patch.deliveredAt = now;
  if (to === "cancelled") patch.cancelledAt = now;
  return patch;
}

// Store numbers for the admin dashboard. Revenue only counts orders
// that were actually paid and not cancelled afterwards, so unpaid or
// cancelled orders never inflate it.
export function summarizeOrders(orders) {
  const byStatus = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0]));
  let revenueCents = 0;
  let paidOrders = 0;
  let unitsSold = 0;
  for (const order of orders) {
    if (byStatus[order.status] !== undefined) byStatus[order.status] += 1;
    if (order.paymentStatus === "paid" && order.status !== "cancelled") {
      revenueCents += order.totalCents || 0;
      paidOrders += 1;
      unitsSold += (order.items || []).reduce(
        (sum, item) => sum + (item.quantity || 0),
        0
      );
    }
  }
  return {
    totalOrders: orders.length,
    byStatus,
    paidOrders,
    revenueCents,
    revenue: revenueCents / 100,
    averageOrderCents: paidOrders ? Math.round(revenueCents / paidOrders) : 0,
    unitsSold,
  };
}
