import mongoose from "mongoose";

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 140,
    },
    description: { type: String, default: "", trim: true, maxlength: 2000 },
    category: { type: String, required: true, trim: true, maxlength: 40 },
    // Money is stored in cents so totals never drift on floating point.
    priceCents: { type: Number, required: true, min: 1 },
    compareAtPriceCents: { type: Number, default: null, min: 1 },
    stock: { type: Number, required: true, min: 0, default: 0 },
    featured: { type: Boolean, default: false },
    tags: { type: [String], default: [] },
    imageUrl: { type: String, default: "", trim: true, maxlength: 500 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

productSchema.index({ category: 1, isActive: 1 });
productSchema.index({ name: "text", description: "text", tags: "text" });

export const Product =
  mongoose.models.Product || mongoose.model("Product", productSchema);
