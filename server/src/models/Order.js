import mongoose from "mongoose";

const orderItemSchema = new mongoose.Schema(
  {
    productId: { type: String, required: true },
    // Name, slug, photo, and price are snapshotted so an old order
    // still reads correctly after the catalog changes.
    name: { type: String, required: true, maxlength: 120 },
    slug: { type: String, required: true, maxlength: 140 },
    imageUrl: { type: String, default: "", maxlength: 500 },
    priceCents: { type: Number, required: true, min: 1 },
    quantity: { type: Number, required: true, min: 1, max: 10 },
    lineTotalCents: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    items: { type: [orderItemSchema], required: true },
    shipping: {
      fullName: { type: String, required: true, maxlength: 80 },
      email: { type: String, required: true, maxlength: 120 },
      phone: { type: String, required: true, maxlength: 30 },
      address: { type: String, required: true, maxlength: 200 },
      city: { type: String, required: true, maxlength: 80 },
      postalCode: { type: String, required: true, maxlength: 20 },
      country: { type: String, required: true, maxlength: 80 },
    },
    subtotalCents: { type: Number, required: true, min: 1 },
    shippingCents: { type: Number, required: true, min: 0 },
    totalCents: { type: Number, required: true, min: 1 },
    currency: { type: String, default: "usd" },
    // Kept generic so another payment method can be added later
    // without reshaping old orders.
    paymentMethod: { type: String, enum: ["stripe"], default: "stripe" },
    paymentStatus: {
      type: String,
      enum: ["unpaid", "paid", "failed", "refunded"],
      default: "unpaid",
    },
    status: {
      type: String,
      enum: [
        "pending_payment",
        "confirmed",
        "shipped",
        "delivered",
        "cancelled",
      ],
      default: "pending_payment",
      index: true,
    },
    stripeSessionId: { type: String, default: "", index: true },
    stripePaymentIntentId: { type: String, default: "" },
    paidAt: { type: Date, default: null },
    shippedAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    // True once the reserved stock has been given back, so a repeat
    // cancel (or a late payment expiry) never returns it twice.
    stockRestored: { type: Boolean, default: false },
    // Set by the client so a double submit returns the same order
    // instead of creating two.
    clientRequestId: { type: String, default: "", maxlength: 80 },
  },
  { timestamps: true }
);

export const Order = mongoose.models.Order || mongoose.model("Order", orderSchema);
