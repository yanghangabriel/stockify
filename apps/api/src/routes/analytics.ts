import { Router } from "express";
import { db } from "../prisma/db.js";
import { logFailure } from "../services/logger.js";

const router = Router();
const RANGES = ["7d", "30d", "3m", "12m"] as const;
type Range = typeof RANGES[number];

interface PairRow {
  productId: string; productName: string; sku: string; categoryId: string | null; categoryName: string;
  warehouseId: string | null; warehouseName: string; quantity: number; minStock: number;
}
interface MovementRecord { type: string; quantity: number; createdAt: Date }
interface TrendPoint { key: string; label: string; stockIn: number; stockOut: number; adjustment: number; netChange: number }

function parseRange(rawRange: unknown): Range | null {
  const value = rawRange ?? "30d";
  return typeof value === "string" && RANGES.includes(value as Range) ? value as Range : null;
}

function rangeStart(range: Range, now: Date): Date {
  const start = new Date(now);
  if (range === "7d") start.setDate(start.getDate() - 6);
  else if (range === "30d") start.setDate(start.getDate() - 29);
  else if (range === "3m") start.setMonth(start.getMonth() - 3);
  else { start.setMonth(start.getMonth() - 11); start.setDate(1); }
  start.setHours(0, 0, 0, 0);
  return start;
}

function bucketKey(date: Date, range: Range): string {
  if (range === "12m") return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  if (range === "3m") {
    const start = new Date(date);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    start.setHours(0, 0, 0, 0);
    return start.toISOString().slice(0, 10);
  }
  return date.toISOString().slice(0, 10);
}

function bucketLabel(key: string, range: Range): string {
  if (range === "12m") {
    const [year, month] = key.split("-").map(Number);
    return new Date(year, month - 1, 1).toLocaleDateString("en-MY", { month: "short" });
  }
  const date = new Date(`${key}T00:00:00`);
  return date.toLocaleDateString("en-MY", range === "3m" ? { day: "numeric", month: "short" } : { day: "numeric", month: "short" });
}

function movementKind(type: string): "in" | "out" | "adjustment" {
  const normalized = type.toLowerCase().replace(/[\s-]+/g, "_");
  if (normalized === "in" || normalized.includes("stock_in") || normalized.includes("receive") || normalized.includes("receipt")) return "in";
  if (normalized === "out" || normalized.includes("stock_out") || normalized.includes("remove") || normalized.includes("issue")) return "out";
  return "adjustment";
}

function buildTrend(range: Range, start: Date, now: Date, movements: MovementRecord[]): TrendPoint[] {
  const bucketStarts: Date[] = [];
  if (range === "12m") {
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    while (cursor <= now) { bucketStarts.push(new Date(cursor)); cursor.setMonth(cursor.getMonth() + 1); }
  } else {
    const cursor = new Date(start);
    if (range === "3m") cursor.setDate(cursor.getDate() - ((cursor.getDay() + 6) % 7));
    while (cursor <= now) { bucketStarts.push(new Date(cursor)); cursor.setDate(cursor.getDate() + (range === "3m" ? 7 : 1)); }
  }
  const trendMap = new Map<string, TrendPoint>(bucketStarts.map((date) => {
    const key = range === "12m" ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}` : date.toISOString().slice(0, 10);
    return [key, { key, label: bucketLabel(key, range), stockIn: 0, stockOut: 0, adjustment: 0, netChange: 0 }];
  }));
  for (const movement of movements) {
    const date = new Date(movement.createdAt);
    if (date > now) continue;
    const key = range === "12m" ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}` : bucketKey(date, range);
    const bucket = trendMap.get(key);
    if (!bucket) continue;
    const kind = movementKind(movement.type);
    let delta = movement.quantity;
    if (kind === "in") { bucket.stockIn += Math.abs(movement.quantity); delta = Math.abs(movement.quantity); }
    else if (kind === "out") { bucket.stockOut += Math.abs(movement.quantity); delta = -Math.abs(movement.quantity); }
    else bucket.adjustment += movement.quantity;
    bucket.netChange += delta;
  }
  return [...trendMap.values()];
}

router.get("/trends", async (req, res) => {
  const range = parseRange(req.query.range);
  if (!range) { res.status(400).json({ success: false, message: "Range must be one of 7d, 30d, 3m or 12m" }); return; }
  const now = new Date();
  const start = rangeStart(range, now);
  try {
    const movements = await db.orm.public.StockMovement.where({ workspaceId: req.workspaceId! }).all();
    res.json({ success: true, data: { range, trends: buildTrend(range, start, now, movements.filter((movement) => new Date(movement.createdAt) >= start)) } });
  } catch (error) {
    logFailure("Failed to load movement trends", error);
    res.status(500).json({ success: false, message: "Failed to load movement trends" });
  }
});

router.get("/", async (req, res) => {
  const range = parseRange(req.query.range);
  if (!range) {
    res.status(400).json({ success: false, message: "Range must be one of 7d, 30d, 3m or 12m" });
    return;
  }
  const now = new Date();
  const start = rangeStart(range, now);

  try {
    // One read per model, then build all dashboard views from these snapshots.
    const [products, categories, warehouses, inventory, periodMovements, latestMovements] = await Promise.all([
      db.orm.public.Product.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.Category.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.Warehouse.where({ workspaceId: req.workspaceId! }).all(),
      db.orm.public.Inventory.where({ workspaceId: req.workspaceId! }).all(),
      db.orm.public.StockMovement.where({ workspaceId: req.workspaceId! }).all(),
      db.orm.public.StockMovement.where({ workspaceId: req.workspaceId! }).orderBy((movement) => movement.createdAt.desc()).limit(8).all(),
    ]);

    const stockByProduct = new Map<string, number>();
    const stockByProductWarehouse = new Map<string, number>();
    const productById = new Map(products.map((product) => [product.id, product]));
    const categoryById = new Map(categories.map((category) => [category.id, category]));
    const warehouseById = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse]));
    for (const row of inventory) {
      stockByProduct.set(row.productId, (stockByProduct.get(row.productId) ?? 0) + row.quantity);
      stockByProductWarehouse.set(`${row.productId}:${row.warehouseId}`, row.quantity);
    }

    const pairRows = products.flatMap<PairRow>((product) => {
      const locationRows = warehouses.length
        ? warehouses.map((warehouse) => ({
            productId: product.id, productName: product.name, sku: product.sku,
            categoryId: product.categoryId, categoryName: categoryById.get(product.categoryId ?? "")?.name ?? "Unassigned",
            warehouseId: warehouse.id, warehouseName: warehouse.name,
            quantity: stockByProductWarehouse.get(`${product.id}:${warehouse.id}`) ?? 0,
            minStock: product.minStock,
          }))
        : [{
            productId: product.id, productName: product.name, sku: product.sku,
            categoryId: product.categoryId, categoryName: categoryById.get(product.categoryId ?? "")?.name ?? "Unassigned",
            warehouseId: null, warehouseName: "No warehouse", quantity: 0, minStock: product.minStock,
          }];
      return locationRows;
    });

    const totalStockQuantity = inventory.reduce((sum, row) => sum + row.quantity, 0);
    let totalInventoryValue = 0;
    let unvaluedStockQuantity = 0;
    for (const row of inventory) {
      const product = productById.get(row.productId);
      if (!product || product.costPrice === null) unvaluedStockQuantity += row.quantity;
      else totalInventoryValue += row.quantity * Number(product.costPrice);
    }

    const lowStockRows = pairRows.filter((row) => row.quantity <= row.minStock);
    const outOfStockRows = pairRows.filter((row) => row.quantity === 0);
    const stockHealth = {
      lowStock: pairRows.filter((row) => row.quantity > 0 && row.quantity <= row.minStock).length,
      healthy: pairRows.filter((row) => row.quantity > row.minStock).length,
      outOfStock: outOfStockRows.length,
    };

    const byCategory = new Map<string, number>(categories.map((category) => [category.name, 0]));
    const byWarehouse = new Map<string, number>(warehouses.map((warehouse) => [warehouse.name, 0]));
    for (const row of inventory) {
      const product = productById.get(row.productId);
      const category = categoryById.get(product?.categoryId ?? "")?.name ?? "Unassigned";
      const warehouse = warehouseById.get(row.warehouseId)?.name ?? "Unknown warehouse";
      byCategory.set(category, (byCategory.get(category) ?? 0) + row.quantity);
      byWarehouse.set(warehouse, (byWarehouse.get(warehouse) ?? 0) + row.quantity);
    }

    const trends = buildTrend(range, start, now, periodMovements.filter((movement) => new Date(movement.createdAt) >= start));

    const recentProducts = [...products].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 6).map((product) => ({
      ...product, categoryName: categoryById.get(product.categoryId ?? "")?.name ?? "Unassigned",
      stockQuantity: stockByProduct.get(product.id) ?? 0,
    }));
    const recentMovements = latestMovements.map((movement) => {
      const product = productById.get(movement.productId);
      const warehouseName = movement.note?.match(/Warehouse:\s*(.*?)\s+\([0-9a-f-]{36}\)/i)?.[1] ?? "—";
      return { ...movement, productName: product?.name ?? "Deleted product", sku: product?.sku ?? "—", warehouseName };
    });
    const lowStockAlerts = lowStockRows.map((row) => ({
      ...row,
      status: row.quantity === 0 ? "Out of stock" : "Low stock",
    }));

    res.json({
      success: true,
      data: {
        range, generatedAt: now.toISOString(),
        kpis: {
          totalProducts: products.length, totalStockQuantity, totalInventoryValue,
          unvaluedStockQuantity, lowStockItems: stockHealth.lowStock,
          outOfStockItems: outOfStockRows.length, totalWarehouses: warehouses.length,
          itemBasis: "product-warehouse",
        },
        trends,
        distributions: {
          byCategory: [...byCategory].map(([label, quantity]) => ({ label, quantity })).sort((a, b) => b.quantity - a.quantity),
          byWarehouse: [...byWarehouse].map(([label, quantity]) => ({ label, quantity })).sort((a, b) => b.quantity - a.quantity),
          stockHealth,
        },
        lowStockAlerts, recentMovements, recentProducts,
      },
    });
  } catch (error) {
    logFailure("Failed to build dashboard analytics", error);
    res.status(500).json({ success: false, message: "Failed to load dashboard analytics" });
  }
});

export default router;
