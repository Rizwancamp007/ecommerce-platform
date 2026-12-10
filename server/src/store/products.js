import { randomUUID } from "node:crypto";

// Prices go out in dollars for display; cents stay the stored truth.
export function publicProduct(product) {
  if (!product) return null;
  return {
    id: String(product.id ?? product._id),
    name: product.name,
    slug: product.slug,
    description: product.description || "",
    category: product.category,
    price: product.priceCents / 100,
    priceCents: product.priceCents,
    compareAtPrice:
      product.compareAtPriceCents == null
        ? null
        : product.compareAtPriceCents / 100,
    stock: product.stock,
    inStock: product.stock > 0,
    featured: Boolean(product.featured),
    tags: product.tags || [],
    imageUrl: product.imageUrl || "",
    isActive: product.isActive !== false,
    createdAt: product.createdAt || null,
    updatedAt: product.updatedAt || null,
  };
}

// Local runs without a database keep products in memory (resets on restart).
export function createMemoryProductStore(initial = []) {
  const byId = new Map();
  const now = new Date().toISOString();
  for (const item of initial) {
    const product = {
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
      ...item,
    };
    byId.set(product.id, product);
  }
  return {
    async create(data) {
      const stamp = new Date().toISOString();
      const product = { id: randomUUID(), createdAt: stamp, updatedAt: stamp, ...data };
      byId.set(product.id, product);
      return product;
    },
    async findById(id) {
      return byId.get(String(id)) || null;
    },
    async findBySlug(slug) {
      for (const product of byId.values()) {
        if (product.slug === slug) return product;
      }
      return null;
    },
    async listAll() {
      return [...byId.values()];
    },
    async update(id, patch) {
      const product = byId.get(String(id));
      if (!product) return null;
      Object.assign(product, patch, { updatedAt: new Date().toISOString() });
      return product;
    },
    async remove(id) {
      return byId.delete(String(id));
    },
    // Takes stock only when enough is left, so two checkouts racing
    // for the last item cannot both succeed.
    async decrementStock(id, quantity) {
      const product = byId.get(String(id));
      if (!product || product.stock < quantity) return false;
      product.stock -= quantity;
      product.updatedAt = new Date().toISOString();
      return true;
    },
    async restoreStock(id, quantity) {
      const product = byId.get(String(id));
      if (!product) return false;
      product.stock += quantity;
      product.updatedAt = new Date().toISOString();
      return true;
    },
  };
}

export function createMongooseProductStore(Product) {
  const validId = (id) => /^[a-f\d]{24}$/i.test(String(id));
  return {
    async create(data) {
      const product = await Product.create(data);
      return product.toObject();
    },
    async findById(id) {
      if (!validId(id)) return null;
      return (await Product.findById(id).lean()) || null;
    },
    async findBySlug(slug) {
      return (await Product.findOne({ slug }).lean()) || null;
    },
    async listAll() {
      return Product.find().lean();
    },
    async update(id, patch) {
      if (!validId(id)) return null;
      return (
        (await Product.findByIdAndUpdate(id, patch, {
          new: true,
          runValidators: true,
        }).lean()) || null
      );
    },
    async remove(id) {
      if (!validId(id)) return false;
      const deleted = await Product.findByIdAndDelete(id).lean();
      return Boolean(deleted);
    },
    async decrementStock(id, quantity) {
      if (!validId(id)) return false;
      const updated = await Product.findOneAndUpdate(
        { _id: id, stock: { $gte: quantity } },
        { $inc: { stock: -quantity } },
        { new: true }
      ).lean();
      return Boolean(updated);
    },
    async restoreStock(id, quantity) {
      if (!validId(id)) return false;
      const updated = await Product.findByIdAndUpdate(
        id,
        { $inc: { stock: quantity } },
        { new: true }
      ).lean();
      return Boolean(updated);
    },
  };
}
