import dotenv from "dotenv";
import mongoose from "mongoose";
import { Product } from "./models/Product.js";
import { User } from "./models/User.js";
import { starterCatalog } from "./data/catalog.js";
import { hashPassword } from "./services/auth.js";
import { createMongooseProductStore } from "./store/products.js";
import { createMongooseStore } from "./store/users.js";

dotenv.config();

// Creates the demo admin and customer accounts from environment
// variables. Nothing is hardcoded, and existing accounts are left
// untouched so re-running the seed is safe.
async function seedUser(store, { name, email, password, role }) {
  if (!email || !password) {
    console.log(`Skipping ${role}: email/password not set in environment`);
    return;
  }
  const cleanEmail = email.trim().toLowerCase();
  const existing = await store.findByEmail(cleanEmail);
  if (existing) {
    console.log(`${role} account already exists: ${cleanEmail}`);
    return;
  }
  await store.create({
    name,
    email: cleanEmail,
    passwordHash: await hashPassword(password),
    role,
  });
  console.log(`Created ${role} account: ${cleanEmail}`);
}

// Inserts any starter products that are missing, by slug. Existing
// products are left alone so admin edits survive a re-seed.
async function seedCatalog(productStore) {
  let created = 0;
  for (const item of starterCatalog) {
    if (await productStore.findBySlug(item.slug)) continue;
    await productStore.create(item);
    created += 1;
  }
  console.log(
    created
      ? `Seeded ${created} starter products`
      : "Starter catalog already present"
  );
}

async function main() {
  if (!process.env.MONGODB_URI) {
    console.error("MONGODB_URI is not set, cannot seed");
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);
  const store = createMongooseStore(User);
  await seedUser(store, {
    name: "Store Admin",
    email: process.env.DEMO_ADMIN_EMAIL,
    password: process.env.DEMO_ADMIN_PASSWORD,
    role: "admin",
  });
  await seedUser(store, {
    name: "Demo Customer",
    email: process.env.DEMO_CUSTOMER_EMAIL,
    password: process.env.DEMO_CUSTOMER_PASSWORD,
    role: "customer",
  });
  await seedCatalog(createMongooseProductStore(Product));
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
