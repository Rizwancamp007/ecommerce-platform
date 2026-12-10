import dotenv from "dotenv";
import mongoose from "mongoose";
import { createApp } from "./app.js";
import { Order } from "./models/Order.js";
import { Product } from "./models/Product.js";
import { User } from "./models/User.js";
import { starterCatalog } from "./data/catalog.js";
import {
  createMemoryProductStore,
  createMongooseProductStore,
} from "./store/products.js";
import { createMemoryOrderStore, createMongooseOrderStore } from "./store/orders.js";
import { createMemoryStore, createMongooseStore } from "./store/users.js";

dotenv.config();

const PORT = process.env.PORT || 5000;

async function main() {
  if (!process.env.JWT_SECRET) {
    console.error("JWT_SECRET is not set, refusing to start");
    process.exit(1);
  }

  let store = createMemoryStore();
  // Without a database the starter catalog loads in memory so the
  // storefront has products to show. With MongoDB, run the seed script.
  let productStore = createMemoryProductStore(starterCatalog);
  let orderStore = createMemoryOrderStore();
  if (process.env.MONGODB_URI) {
    await mongoose.connect(process.env.MONGODB_URI);
    store = createMongooseStore(User);
    productStore = createMongooseProductStore(Product);
    orderStore = createMongooseOrderStore(Order);
    console.log("Connected to MongoDB");
  } else {
    console.log("No MONGODB_URI set, using in-memory data (resets on restart)");
  }

  const app = createApp({ store, productStore, orderStore });
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
