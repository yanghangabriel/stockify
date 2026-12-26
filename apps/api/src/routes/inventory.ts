import { Router } from "express";
import { and, or } from "@prisma/orm-postgres/orm-client";
import { requireWorkspaceRole } from "../middleware/auth.js";
import { db } from "../prisma/db.js";
import { auditActivity, notifyWorkspace } from "../services/activity.js";
import { logFailure } from "../services/logger.js";

const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class RequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function hasSqlState(error: unknown, code: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    const value = current as { sqlState?: string; code?: string; cause?: unknown };
    if (value.sqlState === code || value.code === code) return true;
    current = value.cause;
  }
  return false;
}

interface InventorySnapshot {
  id: string; productId: string; productName: string; sku: string; categoryId: string | null;
  categoryName: string; warehouseId: string | null; warehouseName: string; quantity: number;
  minStock: number; updatedAt: Date | null;
}

router.get("/", async (req, res) => {
  try {
    const [products, categories, warehouses, inventory] = await Promise.all([
      db.orm.public.Product.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.Category.where({ workspaceId: req.workspaceId! }).all(),
      db.orm.public.Warehouse.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.Inventory.where({ workspaceId: req.workspaceId! }).all(),
    ]);
    const rows = products.flatMap<InventorySnapshot>((product) => {
      const productStocks = inventory.filter((row) => row.productId === product.id);
      if (warehouses.length === 0) return [{
        id: `empty-${product.id}`, productId: product.id, productName: product.name, sku: product.sku,
        categoryId: product.categoryId, categoryName: categories.find((category) => category.id === product.categoryId)?.name ?? "Unassigned",
        warehouseId: null, warehouseName: "No warehouse", quantity: 0, minStock: product.minStock, updatedAt: null,
      }];
      return warehouses.map((warehouse) => {
        const stock = productStocks.find((row) => row.warehouseId === warehouse.id);
        return {
          id: stock?.id ?? `${product.id}-${warehouse.id}`, productId: product.id, productName: product.name,
          sku: product.sku, categoryId: product.categoryId, categoryName: categories.find((category) => category.id === product.categoryId)?.name ?? "Unassigned",
          warehouseId: warehouse.id, warehouseName: warehouse.name, quantity: stock?.quantity ?? 0,
          minStock: product.minStock, updatedAt: stock?.updatedAt ?? null,
        };
      });
    });
    rows.sort((a, b) => a.productName.localeCompare(b.productName) || a.warehouseName.localeCompare(b.warehouseName));
    res.json({ success: true, data: rows });
  } catch (error) {
    logFailure("Failed to fetch inventory", error);
    res.status(500).json({ success: false, message: "Failed to retrieve inventory" });
  }
});

router.get("/movements", async (req, res) => {
  try {
    const [movements, products] = await Promise.all([
      db.orm.public.StockMovement.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.Product.where({ workspaceId: req.workspaceId! }).all(),
    ]);
    movements.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    res.json({ success: true, data: movements.map((movement) => {
      const product = products.find((item) => item.id === movement.productId);
      return { ...movement, productName: product?.name ?? "Deleted product", sku: product?.sku ?? "—" };
    }) });
  } catch (error) {
    logFailure("Failed to fetch stock movements", error);
    res.status(500).json({ success: false, message: "Failed to retrieve stock movements" });
  }
});

router.get("/low-stock", async (req, res) => {
  try {
    const [products, categories, warehouses, inventory] = await Promise.all([
      db.orm.public.Product.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.Category.where({ workspaceId: req.workspaceId! }).all(),
      db.orm.public.Warehouse.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.Inventory.where({ workspaceId: req.workspaceId! }).all(),
    ]);
    const rows = inventory.flatMap((stock) => {
      const product = products.find((item) => item.id === stock.productId);
      const warehouse = warehouses.find((item) => item.id === stock.warehouseId);
      if (!product || !warehouse || stock.quantity > product.minStock) return [];
      return [{
        id: stock.id, productId: product.id, productName: product.name, sku: product.sku,
        categoryName: categories.find((item) => item.id === product.categoryId)?.name ?? "Unassigned",
        warehouseName: warehouse.name, quantity: stock.quantity, minStock: product.minStock, updatedAt: stock.updatedAt,
      }];
    });
    res.json({ success: true, data: rows });
  } catch (error) {
    logFailure("Failed to fetch low stock", error);
    res.status(500).json({ success: false, message: "Failed to retrieve low-stock alerts" });
  }
});

router.post("/movements", requireWorkspaceRole("Owner", "Admin", "Staff"), async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const { type, productId, warehouseId, quantity, newQuantity, reference, notes, reason, unitCost } = body;
  if (!(["IN", "OUT", "ADJUSTMENT"] as unknown[]).includes(type)) {
    res.status(400).json({ success: false, message: "Choose stock in, stock out or adjustment" }); return;
  }
  if (typeof productId !== "string" || !UUID.test(productId) || typeof warehouseId !== "string" || !UUID.test(warehouseId)) {
    res.status(400).json({ success: false, message: "A valid product and warehouse are required" }); return;
  }
  if (type === "ADJUSTMENT") {
    if (typeof newQuantity !== "number" || !Number.isInteger(newQuantity) || newQuantity < 0 || typeof reason !== "string" || !reason.trim()) {
      res.status(400).json({ success: false, message: "A non-negative new quantity and adjustment reason are required" }); return;
    }
  } else if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity <= 0) {
    res.status(400).json({ success: false, message: "Quantity must be a whole number greater than zero" }); return;
  }
  if (reference !== undefined && typeof reference !== "string" || notes !== undefined && typeof notes !== "string") {
    res.status(400).json({ success: false, message: "Reference and notes must be text" }); return;
  }
  if (unitCost !== undefined && (type !== "IN" || typeof unitCost !== "number" || !Number.isFinite(unitCost) || unitCost < 0)) {
    res.status(400).json({ success: false, message: "Unit cost must be a non-negative number and can only be supplied for stock in" }); return;
  }

  try {
    const movementResult = await db.transaction(async (tx) => {
      // Match checkout's lock so stock reductions cannot race a new reservation.
      await tx.execute(tx.raw.sql`LOCK TABLE "public"."Inventory" IN SHARE ROW EXCLUSIVE MODE`.affectedCount().build());
      const [product, warehouse] = await Promise.all([
        tx.orm.public.Product.first({ id: productId, workspaceId: req.workspaceId! }), tx.orm.public.Warehouse.first({ id: warehouseId, workspaceId: req.workspaceId! }),
      ]);
      if (!product) throw new RequestError(404, "Product not found");
      if (!warehouse) throw new RequestError(404, "Warehouse not found");
      if (type === "IN" && typeof unitCost === "number") {
        await tx.orm.public.Product.where({ id: productId, workspaceId: req.workspaceId! }).update({ costPrice: String(unitCost) });
      }
      const stock = await tx.orm.public.Inventory.first({ productId, warehouseId, workspaceId: req.workspaceId! });
      const previous = stock?.quantity ?? 0;
      const next = type === "IN" ? previous + (quantity as number)
        : type === "OUT" ? previous - (quantity as number) : newQuantity as number;
      if (type === "ADJUSTMENT" && next === previous) throw new RequestError(400, "The new quantity matches the current quantity; no adjustment is needed");
      if (next < 0) throw new RequestError(409, `Only ${previous} units are available in ${warehouse.name}`);
      if (next < previous) {
        const [warehouses, stocks, reservations] = await Promise.all([
          tx.orm.public.Warehouse.where({ workspaceId: req.workspaceId! }).all(),
          tx.orm.public.Inventory.where((row) => and(row.productId.eq(productId), or(row.workspaceId.eq(req.workspaceId!), row.workspaceId.isNull()))).all(),
          tx.orm.public.OrderReservation.where({ workspaceId: req.workspaceId! }).all(),
        ]);
        const warehouseIds = new Set(warehouses.map((entry) => entry.id));
        const currentTotal = stocks.reduce((sum, row) => sum + (row.productId === productId && warehouseIds.has(row.warehouseId) ? row.quantity : 0), 0);
        const activeReserved = reservations.reduce((sum, row) => sum + (row.productId === productId && row.releasedAt === null && row.expiresAt > new Date() ? row.quantity : 0), 0);
        if (currentTotal - previous + next < activeReserved) throw new RequestError(409, `This change would put ${product.name} below the quantity reserved for pending customer orders`);
      }

      if (stock) {
        // Optimistic compare-and-set prevents concurrent requests from silently overwriting stock.
        const updated = await tx.orm.public.Inventory.where({ id: stock.id, workspaceId: req.workspaceId!, quantity: previous }).update({ quantity: next });
        if (!updated) throw new RequestError(409, "Stock changed while this request was being saved. Refresh and try again.");
      } else {
        if (type === "OUT" && next < 0) throw new RequestError(409, "There is no stock available at this warehouse");
        await tx.orm.public.Inventory.create({ productId, warehouseId, workspaceId: req.workspaceId!, quantity: next });
      }

      const delta = next - previous;
      const details = [
        `Warehouse: ${warehouse.name} (${warehouse.id})`,
        typeof reference === "string" && reference.trim() ? `Reference: ${reference.trim()}` : "",
        type === "IN" && typeof unitCost === "number" ? `Unit cost: ${unitCost}` : "",
        type === "ADJUSTMENT" ? `Previous quantity: ${previous}; New quantity: ${next}; Reason: ${(reason as string).trim()}` : "",
        typeof notes === "string" && notes.trim() ? `Notes: ${notes.trim()}` : "",
      ].filter(Boolean).join(" | ");
      const movement = await tx.orm.public.StockMovement.create({ productId, workspaceId: req.workspaceId!, type: type as string, quantity: delta, note: details || null });
      return { movement, previous, next, product, warehouse };
    });
    const { movement, previous, next, product, warehouse } = movementResult;
    const movementAction = type === "IN" ? "Received" : type === "OUT" ? "Issued" : "Adjusted";
    await auditActivity(req, { action: movementAction, module: "Inventory", recordId: movement.id, description: `${movementAction} ${Math.abs(movement.quantity)} units of ${product.name} at ${warehouse.name}${type === "ADJUSTMENT" ? `; ${String(reason).trim()}` : ""}` });
    await notifyWorkspace({ workspaceId: req.workspaceId!, kind: "INVENTORY_MOVEMENT", title: type === "IN" ? "Stock-in completed" : type === "OUT" ? "Stock-out completed" : "Inventory adjusted", message: `${product.name}: ${movement.quantity > 0 ? "+" : ""}${movement.quantity} units at ${warehouse.name}.`, link: "Inventory" });
    if (previous > 0 && next === 0) {
      await notifyWorkspace({ workspaceId: req.workspaceId!, kind: "OUT_OF_STOCK", title: "Product is out of stock", message: `${product.name} (${product.sku}) has no stock at ${warehouse.name}.`, link: "Inventory" });
    } else if ((previous > product.minStock || previous === 0) && next <= product.minStock && next > 0) {
      await notifyWorkspace({ workspaceId: req.workspaceId!, kind: "LOW_STOCK", title: "Product reached its minimum stock level", message: `${product.name} (${product.sku}) is at ${next} units at ${warehouse.name}; minimum is ${product.minStock}.`, link: "Low Stock Alerts" });
    }
    res.status(201).json({ success: true, message: "Stock movement recorded", data: movement });
  } catch (error) {
    if (error instanceof RequestError) {
      res.status(error.status).json({ success: false, message: error.message }); return;
    }
    logFailure("Failed to record stock movement", error);
    if (hasSqlState(error, "23505")) {
      res.status(409).json({ success: false, message: "Inventory changed concurrently. Refresh and try again." }); return;
    }
    if (hasSqlState(error, "23503")) {
      res.status(400).json({ success: false, message: "The selected product or warehouse no longer exists" }); return;
    }
    res.status(500).json({ success: false, message: "Failed to record stock movement" });
  }
});

export default router;
