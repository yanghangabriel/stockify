import { Router } from "express";
import { requireWorkspaceRole } from "../middleware/auth.js";
import { db } from "../prisma/db.js";
import { auditActivity } from "../services/activity.js";
import { logFailure } from "../services/logger.js";

const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function hasSqlState(error: unknown, code: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    const value = current as { sqlState?: string; code?: string; cause?: unknown };
    if (value.sqlState === code || value.code === code) return true;
    current = value.cause;
  }
  return false;
}

function parseBody(body: unknown): { name: string; location: string | null } | null {
  const { name, location } = (body ?? {}) as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 100) return null;
  if (location !== undefined && location !== null && typeof location !== "string") return null;
  return { name: name.trim(), location: typeof location === "string" && location.trim() ? location.trim() : null };
}

router.get("/", async (req, res) => {
  try {
    const [warehouses, inventory] = await Promise.all([db.orm.public.Warehouse.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.Inventory.where({ workspaceId: req.workspaceId! }).all()]);
    const data = warehouses.map((warehouse) => {
      const stocks = inventory.filter((item) => item.warehouseId === warehouse.id);
      return {
        ...warehouse,
        productCount: new Set(stocks.map((item) => item.productId)).size,
        stockHeld: stocks.reduce((total, item) => total + item.quantity, 0),
        inventoryRecordCount: stocks.length,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    res.json({ success: true, data });
  } catch (error) {
    logFailure("Failed to fetch warehouses", error);
    res.status(500).json({ success: false, message: "Failed to retrieve warehouses" });
  }
});

router.post("/", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const values = parseBody(req.body);
  if (!values) { res.status(400).json({ success: false, message: "A warehouse name of 1 to 100 characters is required" }); return; }
  try {
    const warehouse = await db.orm.public.Warehouse.create({ ...values, workspaceId: req.workspaceId! });
    await auditActivity(req, { action: "Created", module: "Warehouses", recordId: warehouse.id, description: `Created warehouse ${warehouse.name}` });
    res.status(201).json({ success: true, data: { ...warehouse, productCount: 0, stockHeld: 0, inventoryRecordCount: 0 } });
  } catch (error) {
    logFailure("Failed to create warehouse", error);
    res.status(500).json({ success: false, message: "Failed to create warehouse" });
  }
});

router.put("/:id", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) { res.status(400).json({ success: false, message: "Invalid warehouse ID" }); return; }
  const values = parseBody(req.body);
  if (!values) { res.status(400).json({ success: false, message: "A warehouse name of 1 to 100 characters is required" }); return; }
  try {
    const warehouse = await db.orm.public.Warehouse.where({ id, workspaceId: req.workspaceId! }).update(values);
    if (!warehouse) { res.status(404).json({ success: false, message: "Warehouse not found" }); return; }
    await auditActivity(req, { action: "Updated", module: "Warehouses", recordId: id, description: `Updated warehouse ${warehouse.name}` });
    const stocks = await db.orm.public.Inventory.where({ warehouseId: id, workspaceId: req.workspaceId! }).all();
    res.json({ success: true, data: { ...warehouse, productCount: new Set(stocks.map((item) => item.productId)).size, stockHeld: stocks.reduce((total, item) => total + item.quantity, 0), inventoryRecordCount: stocks.length } });
  } catch (error) {
    logFailure("Failed to update warehouse", error);
    res.status(500).json({ success: false, message: "Failed to update warehouse" });
  }
});

router.delete("/:id", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) { res.status(400).json({ success: false, message: "Invalid warehouse ID" }); return; }
  try {
    const warehouse = await db.orm.public.Warehouse.first({ id, workspaceId: req.workspaceId! });
    if (!warehouse) { res.status(404).json({ success: false, message: "Warehouse not found" }); return; }
    const stocks = await db.orm.public.Inventory.where({ warehouseId: id, workspaceId: req.workspaceId! }).all();
    const nonzeroStocks = stocks.filter((stock) => stock.quantity !== 0);
    if (nonzeroStocks.length > 0) {
      res.status(409).json({ success: false, message: `“${warehouse.name}” still holds stock. Transfer or remove the stock before deleting it.` }); return;
    }
    await db.transaction(async (tx) => {
      // Clear only empty inventory rows. The quantity predicate protects against
      // a stock movement that arrives after the safety check above.
      await tx.orm.public.Inventory.where({ warehouseId: id, workspaceId: req.workspaceId!, quantity: 0 }).deleteAll();
      const deleted = await tx.orm.public.Warehouse.where({ id, workspaceId: req.workspaceId! }).delete();
      if (!deleted) throw new Error("Warehouse was changed before it could be deleted");
    });
    await auditActivity(req, { action: "Deleted", module: "Warehouses", recordId: id, description: `Deleted warehouse ${warehouse.name}` });
    res.json({ success: true, data: { id } });
  } catch (error) {
    logFailure("Failed to delete warehouse", error);
    if (hasSqlState(error, "23503")) {
      res.status(409).json({ success: false, message: "This warehouse now has inventory records. Move its stock before deleting it." }); return;
    }
    res.status(500).json({ success: false, message: "Failed to delete warehouse" });
  }
});

export default router;
