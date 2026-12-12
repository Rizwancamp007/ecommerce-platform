import { randomUUID } from "node:crypto";

// Dollars for display alongside the stored cents, like products.
export function publicOrder(order) {
  if (!order) return null;
  return {
    id: String(order.id ?? order._id),
    orderNumber: order.orderNumber,
    items: order.items.map((item) => ({
      productId: item.productId,
      name: item.name,
      slug: item.slug,
      imageUrl: item.imageUrl || "",
      price: item.priceCents / 100,
      priceCents: item.priceCents,
      quantity: item.quantity,
      lineTotal: item.lineTotalCents / 100,
      lineTotalCents: item.lineTotalCents,
    })),
    shipping: order.shipping,
    subtotal: order.subtotalCents / 100,
    subtotalCents: order.subtotalCents,
    shippingCost: order.shippingCents / 100,
    shippingCents: order.shippingCents,
    total: order.totalCents / 100,
    totalCents: order.totalCents,
    currency: order.currency || "usd",
    paymentMethod: order.paymentMethod || "stripe",
    paymentStatus: order.paymentStatus || "unpaid",
    status: order.status || "pending_payment",
    paidAt: order.paidAt || null,
    shippedAt: order.shippedAt || null,
    deliveredAt: order.deliveredAt || null,
    cancelledAt: order.cancelledAt || null,
    createdAt: order.createdAt || null,
    updatedAt: order.updatedAt || null,
  };
}

export function createMemoryOrderStore() {
  const byId = new Map();
  return {
    async create(data) {
      const stamp = new Date().toISOString();
      const order = { id: randomUUID(), createdAt: stamp, updatedAt: stamp, ...data };
      byId.set(order.id, order);
      return order;
    },
    async findById(id) {
      return byId.get(String(id)) || null;
    },
    async findByClientRequest(userId, clientRequestId) {
      if (!clientRequestId) return null;
      for (const order of byId.values()) {
        if (order.userId === userId && order.clientRequestId === clientRequestId) {
          return order;
        }
      }
      return null;
    },
    async findByStripeSessionId(sessionId) {
      for (const order of byId.values()) {
        if (order.stripeSessionId === sessionId) return order;
      }
      return null;
    },
    async listByUser(userId) {
      return [...byId.values()]
        .filter((order) => order.userId === userId)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    },
    async listAll() {
      return [...byId.values()].sort((a, b) =>
        String(b.createdAt).localeCompare(String(a.createdAt))
      );
    },
    async update(id, patch) {
      const order = byId.get(String(id));
      if (!order) return null;
      Object.assign(order, patch, { updatedAt: new Date().toISOString() });
      return order;
    },
    // Claims a status change only if the order is still in one of the
    // expected states, so two cancels racing each other cannot both
    // return the reserved stock.
    async updateIfStatus(id, fromStatuses, patch) {
      const order = byId.get(String(id));
      if (!order || !fromStatuses.includes(order.status)) return null;
      Object.assign(order, patch, { updatedAt: new Date().toISOString() });
      return order;
    },
  };
}

export function createMongooseOrderStore(Order) {
  const validId = (id) => /^[a-f\d]{24}$/i.test(String(id));
  return {
    async create(data) {
      const order = await Order.create(data);
      return order.toObject();
    },
    async findById(id) {
      if (!validId(id)) return null;
      return (await Order.findById(id).lean()) || null;
    },
    async findByClientRequest(userId, clientRequestId) {
      if (!clientRequestId) return null;
      return (await Order.findOne({ userId, clientRequestId }).lean()) || null;
    },
    async findByStripeSessionId(sessionId) {
      return (await Order.findOne({ stripeSessionId: sessionId }).lean()) || null;
    },
    async listByUser(userId) {
      return Order.find({ userId }).sort({ createdAt: -1 }).lean();
    },
    async listAll() {
      return Order.find().sort({ createdAt: -1 }).lean();
    },
    async update(id, patch) {
      if (!validId(id)) return null;
      return (
        (await Order.findByIdAndUpdate(id, patch, {
          new: true,
          runValidators: true,
        }).lean()) || null
      );
    },
    // Same claim as the memory store, as one conditional update so
    // concurrent cancels cannot both return the reserved stock.
    async updateIfStatus(id, fromStatuses, patch) {
      if (!validId(id)) return null;
      return (
        (await Order.findOneAndUpdate(
          { _id: id, status: { $in: fromStatuses } },
          patch,
          { new: true, runValidators: true }
        ).lean()) || null
      );
    },
  };
}
