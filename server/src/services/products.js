const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const PRODUCT_SORTS = ["newest", "price-asc", "price-desc", "name"];

export function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 140);
}

function toCents(value) {
  return Math.round(Number(value) * 100);
}

// Prices are entered in dollars and stored in cents. Parse the decimal
// text directly so 19.99 is always 1999 cents, never 1998 from float
// drift, and reject amounts with more than two decimal places.
export function parsePriceCents(value) {
  const text = String(value ?? "").trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

// Form and API booleans must be real booleans. The strings "true" and
// "false" are accepted and parsed properly; anything else is rejected
// instead of being coerced (Boolean("false") is true, which would
// silently reactivate a hidden product).
function parseBooleanField(value) {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

function cleanTags(tags) {
  if (!Array.isArray(tags)) return null;
  const cleaned = [
    ...new Set(
      tags.map((tag) => String(tag).trim().toLowerCase()).filter(Boolean)
    ),
  ];
  if (cleaned.length > 12 || cleaned.some((tag) => tag.length > 30)) return null;
  return cleaned;
}

// Validates a create/replace body, or a partial patch when partial is set.
// Returns { error } or { data } with prices converted to cents.
export function validateProduct(input = {}, { partial = false, existingSlug = "" } = {}) {
  const data = {};
  const has = (key) => Object.prototype.hasOwnProperty.call(input, key);

  if (!partial || has("name")) {
    const name = String(input.name || "").trim();
    if (name.length < 2) return { error: "Please enter a product name" };
    if (name.length > 120) return { error: "Product name is too long" };
    data.name = name;
  }

  if (has("slug") && input.slug !== "") {
    const slug = String(input.slug).trim().toLowerCase();
    if (!SLUG_RE.test(slug) || slug.length > 140) {
      return { error: "Slug can only use lowercase letters, numbers, and hyphens" };
    }
    data.slug = slug;
  } else if (!partial && existingSlug) {
    // Renaming a product must not silently change its slug and break
    // shared product links. The slug only changes when one is sent.
    data.slug = existingSlug;
  } else if (!partial) {
    data.slug = slugify(data.name);
    if (!data.slug) return { error: "Please enter a product name" };
  }

  if (!partial || has("description")) {
    const description = String(input.description || "").trim();
    if (description.length > 2000) return { error: "Description is too long" };
    data.description = description;
  }

  if (!partial || has("category")) {
    const category = String(input.category || "").trim();
    if (category.length < 2) return { error: "Please enter a category" };
    if (category.length > 40) return { error: "Category is too long" };
    data.category = category;
  }

  if (!partial || has("price")) {
    const priceCents = parsePriceCents(input.price);
    if (priceCents === null || priceCents <= 0 || priceCents > 10000000) {
      return { error: "Please enter a price above 0, with at most two decimal places" };
    }
    data.priceCents = priceCents;
  }

  if (has("compareAtPrice")) {
    if (input.compareAtPrice === null || input.compareAtPrice === "") {
      data.compareAtPriceCents = null;
    } else {
      const compareAtCents = parsePriceCents(input.compareAtPrice);
      if (compareAtCents === null || compareAtCents <= 0 || compareAtCents > 10000000) {
        return { error: "Compare-at price must be above 0, with at most two decimal places" };
      }
      data.compareAtPriceCents = compareAtCents;
    }
  } else if (!partial) {
    data.compareAtPriceCents = null;
  }
  if (
    data.compareAtPriceCents != null &&
    data.priceCents != null &&
    data.compareAtPriceCents <= data.priceCents
  ) {
    return { error: "Compare-at price should be higher than the price" };
  }

  if (!partial || has("stock")) {
    const stock = input.stock === undefined ? 0 : Number(input.stock);
    if (!Number.isInteger(stock) || stock < 0 || stock > 100000) {
      return { error: "Stock must be a whole number, 0 or more" };
    }
    data.stock = stock;
  }

  if (has("featured")) {
    const featured = parseBooleanField(input.featured);
    if (featured === null) return { error: "Featured must be true or false" };
    data.featured = featured;
  } else if (!partial) {
    data.featured = false;
  }

  if (!partial || has("tags")) {
    const tags = cleanTags(input.tags === undefined ? [] : input.tags);
    if (!tags) return { error: "Tags must be a list of up to 12 short words" };
    data.tags = tags;
  }

  if (!partial || has("imageUrl")) {
    const imageUrl = String(input.imageUrl || "").trim();
    if (imageUrl && !/^https?:\/\//i.test(imageUrl)) {
      return { error: "Image URL must start with http:// or https://" };
    }
    if (imageUrl.length > 500) return { error: "Image URL is too long" };
    data.imageUrl = imageUrl;
  }

  if (has("isActive")) {
    const isActive = parseBooleanField(input.isActive);
    if (isActive === null) return { error: "Visible in store must be true or false" };
    data.isActive = isActive;
  } else if (!partial) {
    data.isActive = true;
  }

  if (partial && Object.keys(data).length === 0) {
    return { error: "Nothing to update" };
  }
  return { data };
}

function parseBoolean(value) {
  if (value === undefined) return undefined;
  if (["true", "1", "yes"].includes(String(value).toLowerCase())) return true;
  if (["false", "0", "no"].includes(String(value).toLowerCase())) return false;
  return null;
}

// Search, filter, sort, and paginate a product list. Kept pure so the
// same rules apply whether products come from MongoDB or memory.
export function queryProducts(products, query = {}) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 12 : Number(query.limit);
  if (!Number.isInteger(page) || page < 1) {
    return { error: "Page must be 1 or more" };
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    return { error: "Limit must be between 1 and 50" };
  }

  const sort = query.sort || "newest";
  if (!PRODUCT_SORTS.includes(sort)) {
    return { error: `Sort must be one of: ${PRODUCT_SORTS.join(", ")}` };
  }

  const featured = parseBoolean(query.featured);
  const inStock = parseBoolean(query.inStock);
  if (featured === null || inStock === null) {
    return { error: "featured and inStock must be true or false" };
  }

  const minPrice = query.minPrice === undefined ? null : Number(query.minPrice);
  const maxPrice = query.maxPrice === undefined ? null : Number(query.maxPrice);
  if (
    (minPrice !== null && (!Number.isFinite(minPrice) || minPrice < 0)) ||
    (maxPrice !== null && (!Number.isFinite(maxPrice) || maxPrice < 0))
  ) {
    return { error: "Price filters must be 0 or more" };
  }
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    return { error: "Minimum price cannot be higher than maximum price" };
  }

  const search = String(query.q || query.search || "").trim().toLowerCase();
  const category = String(query.category || "").trim().toLowerCase();

  let items = products.filter((product) => product.isActive !== false);
  if (category) {
    items = items.filter(
      (product) => product.category.toLowerCase() === category
    );
  }
  if (featured !== undefined) {
    items = items.filter((product) => Boolean(product.featured) === featured);
  }
  if (inStock !== undefined) {
    items = items.filter((product) => product.stock > 0 === inStock);
  }
  if (minPrice !== null) {
    items = items.filter((product) => product.priceCents >= toCents(minPrice));
  }
  if (maxPrice !== null) {
    items = items.filter((product) => product.priceCents <= toCents(maxPrice));
  }
  if (search) {
    items = items.filter((product) =>
      [product.name, product.description, product.category, ...(product.tags || [])]
        .join(" ")
        .toLowerCase()
        .includes(search)
    );
  }

  const byNewest = (a, b) =>
    String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
  if (sort === "price-asc") items.sort((a, b) => a.priceCents - b.priceCents);
  else if (sort === "price-desc") items.sort((a, b) => b.priceCents - a.priceCents);
  else if (sort === "name") items.sort((a, b) => a.name.localeCompare(b.name));
  else items.sort(byNewest);

  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
  };
}

export function categorySummary(products) {
  const counts = new Map();
  for (const product of products) {
    if (product.isActive === false) continue;
    counts.set(product.category, (counts.get(product.category) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// The admin product list includes hidden products, so a deactivated
// product can be found and brought back. Public routes keep hiding them.
export function queryAdminProducts(products, query = {}) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(page) || page < 1) {
    return { error: "Page must be 1 or more" };
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    return { error: "Limit must be between 1 and 50" };
  }
  const status = String(query.status || "all").toLowerCase();
  if (!["all", "active", "inactive"].includes(status)) {
    return { error: "Status must be all, active, or inactive" };
  }
  const search = String(query.q || query.search || "").trim().toLowerCase();
  const category = String(query.category || "").trim().toLowerCase();

  let items = [...products];
  if (status === "active") items = items.filter((p) => p.isActive !== false);
  if (status === "inactive") items = items.filter((p) => p.isActive === false);
  if (category) {
    items = items.filter((p) => p.category.toLowerCase() === category);
  }
  if (search) {
    items = items.filter((p) =>
      [p.name, p.slug, p.description, p.category, ...(p.tags || [])]
        .join(" ")
        .toLowerCase()
        .includes(search)
    );
  }
  items.sort((a, b) => a.name.localeCompare(b.name));

  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    pagination: { page, limit, total, totalPages, hasNext: page < totalPages, hasPrev: page > 1 },
  };
}
