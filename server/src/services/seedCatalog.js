import { starterCatalog } from "../data/catalog.js";

// Inserts any starter products that are missing, by slug. Existing
// products are left alone so admin edits survive a re-seed, with one
// exception: a product that has no photo yet gets the starter photo
// filled in, so older databases pick up images added to the catalog.
export async function seedCatalog(productStore, catalog = starterCatalog) {
  let created = 0;
  let photosFilled = 0;
  for (const item of catalog) {
    const existing = await productStore.findBySlug(item.slug);
    if (!existing) {
      await productStore.create(item);
      created += 1;
    } else if (!existing.imageUrl && item.imageUrl) {
      await productStore.update(existing.id ?? existing._id, {
        imageUrl: item.imageUrl,
      });
      photosFilled += 1;
    }
  }
  return { created, photosFilled };
}
