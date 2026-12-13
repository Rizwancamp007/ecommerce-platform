import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { cancelOrder } from "../services/orders.js";
import {
  ORDER_STATUSES,
  canTransition,
  statusPatch,
  summarizeOrders,
  transitionError,
} from "../services/orderStatus.js";
import { queryAdminProducts } from "../services/products.js";
import { publicOrder } from "../store/orders.js";
import { publicProduct } from "../store/products.js";

const adminOnly = [requireAuth, requireRole("admin")];

// The admin view adds who placed the order; customers only ever see
// their own orders through the order routes.
function adminOrder(order) {
  return { ...publicOrder(order), userId: String(order.userId) };
}

export function adminRoutes(orderStore, productStore) {
  const router = Router();

  router.get(
    "/stats",
    ...adminOnly,
    asyncHandler(async (req, res) => {
      const [orders, products] = await Promise.all([
        orderStore.listAll(),
        productStore.listAll(),
      ]);
      const active = products.filter((p) => p.isActive !== false);
      return res.json({
        stats: {
          ...summarizeOrders(orders),
          products: {
            total: products.length,
            active: active.length,
            outOfStock: active.filter((p) => p.stock === 0).length,
            lowStock: active.filter((p) => p.stock > 0 && p.stock <= 5).length,
          },
        },
      });
    })
  );

  router.get(
    "/orders",
    ...adminOnly,
    asyncHandler(async (req, res) => {
      const status = String(req.query.status || "");
      if (status && !ORDER_STATUSES.includes(status)) {
        return res.status(400).json({ message: "Please choose a valid status" });
      }
      const search = String(req.query.search || "").trim().toLowerCase();
      const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
      const limit = Math.min(
        50,
        Math.max(1, Number.parseInt(req.query.limit, 10) || 20)
      );

      let orders = await orderStore.listAll();
      if (status) orders = orders.filter((order) => order.status === status);
      if (search) {
        orders = orders.filter((order) =>
          [
            order.orderNumber,
            order.shipping?.fullName,
            order.shipping?.email,
            order.shipping?.city,
          ]
            .join(" ")
            .toLowerCase()
            .includes(search)
        );
      }
      const total = orders.length;
      const start = (page - 1) * limit;
      return res.json({
        orders: orders.slice(start, start + limit).map(adminOrder),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      });
    })
  );

  // Moves an order along: confirmed to shipped to delivered, or a
  // cancel before it ships (which returns the reserved stock once).
  router.patch(
    "/orders/:id/status",
    ...adminOnly,
    asyncHandler(async (req, res) => {
      const next = String(req.body?.status || "");
      if (!ORDER_STATUSES.includes(next)) {
        return res
          .status(400)
          .json({ message: "Please choose a valid order status" });
      }
      const order = await orderStore.findById(req.params.id);
      if (!order) {
        return res.status(404).json({ message: "Order not found" });
      }
      if (!canTransition(order.status, next)) {
        return res
          .status(409)
          .json({ message: transitionError(order.status, next) });
      }

      let updated;
      if (next === "cancelled") {
        updated = await cancelOrder(orderStore, productStore, order);
      } else {
        // Claim the move from the state we just checked, so a second
        // admin acting at the same moment cannot skip a step.
        updated = await orderStore.updateIfStatus(
          String(order.id ?? order._id),
          [order.status],
          statusPatch(next)
        );
      }
      if (!updated) {
        return res.status(409).json({
          message: "This order just changed, please refresh and try again",
        });
      }
      return res.json({ order: adminOrder(updated) });
    })
  );

  // Every product, including hidden ones, so the dashboard can edit,
  // deactivate, and reactivate them. The public catalog hides inactive
  // products; this list is admin-only.
  router.get(
    "/products",
    ...adminOnly,
    asyncHandler(async (req, res) => {
      const result = queryAdminProducts(await productStore.listAll(), req.query);
      if (result.error) return res.status(400).json({ message: result.error });
      return res.json({
        products: result.items.map(publicProduct),
        pagination: result.pagination,
      });
    })
  );

  return router;
}
