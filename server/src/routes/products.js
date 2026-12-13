import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import {
  categorySummary,
  queryProducts,
  validateProduct,
} from "../services/products.js";
import { publicProduct } from "../store/products.js";

const adminOnly = [requireAuth, requireRole("admin")];

export function productRoutes(productStore) {
  const router = Router();

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const result = queryProducts(await productStore.listAll(), req.query);
      if (result.error) return res.status(400).json({ message: result.error });
      return res.json({
        products: result.items.map(publicProduct),
        pagination: result.pagination,
      });
    })
  );

  router.get(
    "/categories",
    asyncHandler(async (req, res) => {
      const categories = categorySummary(await productStore.listAll());
      return res.json({ categories });
    })
  );

  router.get(
    "/:idOrSlug",
    asyncHandler(async (req, res) => {
      const product =
        (await productStore.findById(req.params.idOrSlug)) ||
        (await productStore.findBySlug(req.params.idOrSlug.toLowerCase()));
      if (!product || product.isActive === false) {
        return res.status(404).json({ message: "Product not found" });
      }
      return res.json({ product: publicProduct(product) });
    })
  );

  router.post(
    "/",
    ...adminOnly,
    asyncHandler(async (req, res) => {
      const { data, error } = validateProduct(req.body);
      if (error) return res.status(400).json({ message: error });
      if (await productStore.findBySlug(data.slug)) {
        return res
          .status(409)
          .json({ message: "A product with this slug already exists" });
      }
      const product = await productStore.create(data);
      return res.status(201).json({ product: publicProduct(product) });
    })
  );

  // PUT replaces the editable fields; PATCH changes only what was sent.
  const update = (partial) =>
    asyncHandler(async (req, res) => {
      const existing = await productStore.findById(req.params.id);
      if (!existing) {
        return res.status(404).json({ message: "Product not found" });
      }
      const { data, error } = validateProduct(req.body, {
        partial,
        existingSlug: existing.slug,
      });
      if (error) return res.status(400).json({ message: error });
      if (data.slug && data.slug !== existing.slug) {
        const clash = await productStore.findBySlug(data.slug);
        if (clash) {
          return res
            .status(409)
            .json({ message: "A product with this slug already exists" });
        }
      }
      // A patch can raise the price past an existing compare-at price
      // (or the other way round), so check the merged result too.
      const merged = { ...existing, ...data };
      if (
        merged.compareAtPriceCents != null &&
        merged.compareAtPriceCents <= merged.priceCents
      ) {
        return res.status(400).json({
          message: "Compare-at price should be higher than the price",
        });
      }
      const product = await productStore.update(req.params.id, data);
      return res.json({ product: publicProduct(product) });
    });

  router.put("/:id", ...adminOnly, update(false));
  router.patch("/:id", ...adminOnly, update(true));

  router.delete(
    "/:id",
    ...adminOnly,
    asyncHandler(async (req, res) => {
      const removed = await productStore.remove(req.params.id);
      if (!removed) {
        return res.status(404).json({ message: "Product not found" });
      }
      return res.json({ message: "Product deleted" });
    })
  );

  return router;
}
