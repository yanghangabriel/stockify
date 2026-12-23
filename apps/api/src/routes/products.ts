
import { Router } from "express";
import { requireWorkspaceRole } from "../middleware/auth.js";
import { db } from "../prisma/db.js";
import { auditActivity } from "../services/activity.js";
import { logFailure } from "../services/logger.js";

const router = Router();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Product and category IDs are UUIDs. Checking the shape first means a bad ID
// returns a clear 400 instead of a confusing database error.
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

// Look for a Postgres error code (like 23505) on the error or on the errors
// wrapped inside it.
function hasSqlState(error: unknown, code: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    const e = current as { sqlState?: string; code?: string; cause?: unknown };
    if (e.sqlState === code || e.code === code) return true;
    current = e.cause;
  }
  return false;
}

// 23505 = unique violation (the SKU already exists)
const isUniqueViolation = (error: unknown) => hasSqlState(error, "23505");
// 23503 = foreign key violation (another table still points at this row)
const isForeignKeyViolation = (error: unknown) => hasSqlState(error, "23503");

interface ProductValues {
  sku: string;
  name: string;
  description: string | null;
  price: string; // Decimal columns are handled by the ORM as strings
  costPrice: string | null;
  minStock: number;
  categoryId: string | null;
}

type ParsedProduct =
  | { ok: true; value: ProductValues }
  | { ok: false; message: string };

// Validates the request body for BOTH create (POST) and update (PUT).
// For updates, minStock must be sent so it is never silently reset.
function parseProductBody(
  body: unknown,
  options: { requireMinStock: boolean }
): ParsedProduct {
  const { sku, name, description, price, costPrice, minStock, categoryId } =
    (body ?? {}) as Record<string, unknown>;

  if (
    typeof sku !== "string" || !sku.trim() ||
    typeof name !== "string" || !name.trim() ||
    typeof price !== "number" ||
    !Number.isFinite(price) ||
    price < 0
  ) {
    return {
      ok: false,
      message: "SKU, name and a valid non-negative price are required",
    };
  }

  // costPrice is optional, but if it is given it must be a valid number
  if (
    costPrice !== undefined && costPrice !== null &&
    (typeof costPrice !== "number" || !Number.isFinite(costPrice) || costPrice < 0)
  ) {
    return { ok: false, message: "Cost price must be a non-negative number" };
  }

  if (minStock === undefined || minStock === null) {
    if (options.requireMinStock) {
      return { ok: false, message: "Minimum stock is required" };
    }
  } else if (typeof minStock !== "number" || !Number.isInteger(minStock) || minStock < 0) {
    return { ok: false, message: "Minimum stock must be a whole number of 0 or more" };
  }

  // categoryId is optional. null / empty means "no category".
  let parsedCategoryId: string | null = null;
  if (categoryId !== undefined && categoryId !== null && categoryId !== "") {
    if (!isUuid(categoryId)) {
      return { ok: false, message: "Category ID is not valid" };
    }
    parsedCategoryId = categoryId;
  }

  return {
    ok: true,
    value: {
      sku: sku.trim(),
      name: name.trim(),
      // Store a blank description as NULL instead of an empty string
      description:
        typeof description === "string" && description.trim() ? description.trim() : null,
      price: String(price),
      costPrice: costPrice === undefined || costPrice === null ? null : String(costPrice),
      minStock: typeof minStock === "number" ? minStock : 10,
      categoryId: parsedCategoryId,
    },
  };
}

// ---------------------------------------------------------------------------
// GET: Retrieve all products (newest first, so the order is stable)
// ---------------------------------------------------------------------------
router.get("/", async (req, res) => {
  try {
    const products = await db.orm.public.Product.where({ workspaceId: req.workspaceId! }).all();

    products.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    res.status(200).json({
      success: true,
      data: products,
    });
  } catch (error) {
    logFailure("Failed to fetch products", error);

    res.status(500).json({
      success: false,
      message: "Failed to retrieve products",
    });
  }
});

// ---------------------------------------------------------------------------
// POST: Create a new product
// ---------------------------------------------------------------------------
router.post("/", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  try {
    const parsed = parseProductBody(req.body, { requireMinStock: false });
    if (!parsed.ok) {
      res.status(400).json({ success: false, message: parsed.message });
      return;
    }

    if (parsed.value.categoryId) {
      const category = await db.orm.public.Category.first({ id: parsed.value.categoryId, workspaceId: req.workspaceId! });
      if (!category) {
        res.status(400).json({ success: false, message: "The selected category does not exist" });
        return;
      }
    }

    const product = await db.orm.public.Product.create({ ...parsed.value, workspaceId: req.workspaceId! });
    await auditActivity(req, { action: "Created", module: "Products", recordId: product.id, description: `Created product ${product.name} (${product.sku})` });

    res.status(201).json({
      success: true,
      message: "Product created successfully",
      data: product,
    });
  } catch (error) {
    logFailure("Failed to create product", error);

    if (isUniqueViolation(error)) {
      res.status(409).json({
        success: false,
        message: "A product with this SKU already exists. Please use a different SKU.",
      });
      return;
    }

    res.status(500).json({
      success: false,
      message: "Failed to create product. Please check the values and try again.",
    });
  }
});

// ---------------------------------------------------------------------------
// PUT: Update an existing product
// Replaces the editable fields: sku, name, description, price, costPrice,
// minStock and categoryId. Stock quantity is NOT here (it lives in Inventory).
// ---------------------------------------------------------------------------
router.put("/:id", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  try {
    const { id } = req.params;

    if (!isUuid(id)) {
      res.status(400).json({ success: false, message: "Invalid product ID" });
      return;
    }

    const parsed = parseProductBody(req.body, { requireMinStock: true });
    if (!parsed.ok) {
      res.status(400).json({ success: false, message: parsed.message });
      return;
    }

    if (parsed.value.categoryId) {
      const category = await db.orm.public.Category.first({ id: parsed.value.categoryId, workspaceId: req.workspaceId! });
      if (!category) {
        res.status(400).json({ success: false, message: "The selected category does not exist" });
        return;
      }
    }

    const updated = await db.orm.public.Product.where({ id, workspaceId: req.workspaceId! }).update(parsed.value);

    if (!updated) {
      res.status(404).json({ success: false, message: "Product not found. It may have been deleted." });
      return;
    }

    await auditActivity(req, { action: "Updated", module: "Products", recordId: id, description: `Updated product ${updated.name} (${updated.sku})` });

    res.status(200).json({
      success: true,
      message: "Product updated successfully",
      data: updated,
    });
  } catch (error) {
    logFailure("Failed to update product", error);

    if (isUniqueViolation(error)) {
      res.status(409).json({
        success: false,
        message: "Another product already uses this SKU. Please use a different SKU.",
      });
      return;
    }

    if (isForeignKeyViolation(error)) {
      res.status(400).json({ success: false, message: "The selected category does not exist" });
      return;
    }

    res.status(500).json({
      success: false,
      message: "Failed to update product. Please check the values and try again.",
    });
  }
});

// ---------------------------------------------------------------------------
// DELETE: Delete a product
// A product that still has inventory or stock-movement records is NOT deleted.
// We never cascade-delete those records: they are important history.
// ---------------------------------------------------------------------------
router.delete("/:id", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  try {
    const { id } = req.params;

    if (!isUuid(id)) {
      res.status(400).json({ success: false, message: "Invalid product ID" });
      return;
    }

    const product = await db.orm.public.Product.first({ id, workspaceId: req.workspaceId! });
    if (!product) {
      res.status(404).json({ success: false, message: "Product not found. It may have already been deleted." });
      return;
    }

    // Look for records that depend on this product
    const inventory = await db.orm.public.Inventory
      .where({ productId: id })
      .aggregate((aggregate) => ({ total: aggregate.count() }));
    const movements = await db.orm.public.StockMovement
      .where({ productId: id })
      .aggregate((aggregate) => ({ total: aggregate.count() }));

    if (inventory.total > 0 || movements.total > 0) {
      const parts: string[] = [];
      if (inventory.total > 0) {
        parts.push(`${inventory.total} inventory ${inventory.total === 1 ? "record" : "records"}`);
      }
      if (movements.total > 0) {
        parts.push(`${movements.total} stock ${movements.total === 1 ? "movement" : "movements"}`);
      }

      res.status(409).json({
        success: false,
        message: `"${product.name}" cannot be deleted because it still has ${parts.join(" and ")}. Remove or reassign those records first.`,
      });
      return;
    }

    const deleted = await db.orm.public.Product.where({ id, workspaceId: req.workspaceId! }).delete();

    if (!deleted) {
      res.status(404).json({ success: false, message: "Product not found. It may have already been deleted." });
      return;
    }

    await auditActivity(req, { action: "Deleted", module: "Products", recordId: id, description: `Deleted product ${product.name} (${product.sku})` });

    res.status(200).json({
      success: true,
      message: "Product deleted successfully",
      data: { id },
    });
  } catch (error) {
    logFailure("Failed to delete product", error);

    // Safety net: the database itself refuses if a related record appeared
    // between our check and the delete.
    if (isForeignKeyViolation(error)) {
      res.status(409).json({
        success: false,
        message: "This product cannot be deleted because other records still depend on it.",
      });
      return;
    }

    res.status(500).json({
      success: false,
      message: "Failed to delete product. Please try again.",
    });
  }
});

export default router;
