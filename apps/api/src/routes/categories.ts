import { Router } from "express";
import { requireWorkspaceRole } from "../middleware/auth.js";
import { db } from "../prisma/db.js";
import { auditActivity } from "../services/activity.js";
import { logFailure } from "../services/logger.js";

const router = Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function hasSqlState(error: unknown, code: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    const value = current as { sqlState?: string; code?: string; cause?: unknown };
    if (value.sqlState === code || value.code === code) return true;
    current = value.cause;
  }
  return false;
}

function parseCategoryBody(body: unknown): { name: string; description: string | null } | null {
  const { name, description } = (body ?? {}) as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 100) return null;
  if (description !== undefined && description !== null && typeof description !== "string") return null;
  return {
    name: name.trim(),
    description: typeof description === "string" && description.trim() ? description.trim() : null,
  };
}

// GET: return categories with product counts for the management page.
router.get("/", async (req, res) => {
  try {
    const categories = await db.orm.public.Category.where({ workspaceId: req.workspaceId! }).all();
    const data = await Promise.all(categories.map(async (category) => {
      const products = await db.orm.public.Product
        .where({ categoryId: category.id, workspaceId: req.workspaceId! })
        .aggregate((aggregate) => ({ total: aggregate.count() }));
      return { ...category, productCount: products.total };
    }));
    data.sort((a, b) => a.name.localeCompare(b.name));
    res.status(200).json({ success: true, data });
  } catch (error) {
    logFailure("Failed to fetch categories", error);
    res.status(500).json({ success: false, message: "Failed to retrieve categories" });
  }
});

router.post("/", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const values = parseCategoryBody(req.body);
  if (!values) {
    res.status(400).json({ success: false, message: "A category name of 1 to 100 characters is required" });
    return;
  }
  try {
    const category = await db.orm.public.Category.create({ ...values, workspaceId: req.workspaceId! });
    await auditActivity(req, { action: "Created", module: "Categories", recordId: category.id, description: `Created category ${category.name}` });
    res.status(201).json({ success: true, message: "Category created successfully", data: { ...category, productCount: 0 } });
  } catch (error) {
    logFailure("Failed to create category", error);
    if (hasSqlState(error, "23505")) {
      res.status(409).json({ success: false, message: "A category with this name already exists" });
      return;
    }
    res.status(500).json({ success: false, message: "Failed to create category" });
  }
});

router.put("/:id", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const { id } = req.params;
  if (!UUID_PATTERN.test(id)) {
    res.status(400).json({ success: false, message: "Invalid category ID" });
    return;
  }
  const values = parseCategoryBody(req.body);
  if (!values) {
    res.status(400).json({ success: false, message: "A category name of 1 to 100 characters is required" });
    return;
  }
  try {
    const updated = await db.orm.public.Category.where({ id, workspaceId: req.workspaceId! }).update(values);
    if (!updated) {
      res.status(404).json({ success: false, message: "Category not found" });
      return;
    }
    await auditActivity(req, { action: "Updated", module: "Categories", recordId: id, description: `Updated category ${updated.name}` });
    const products = await db.orm.public.Product.where({ categoryId: id, workspaceId: req.workspaceId! }).aggregate((aggregate) => ({ total: aggregate.count() }));
    res.status(200).json({ success: true, message: "Category updated successfully", data: { ...updated, productCount: products.total } });
  } catch (error) {
    logFailure("Failed to update category", error);
    if (hasSqlState(error, "23505")) {
      res.status(409).json({ success: false, message: "A category with this name already exists" });
      return;
    }
    res.status(500).json({ success: false, message: "Failed to update category" });
  }
});

router.delete("/:id", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const { id } = req.params;
  if (!UUID_PATTERN.test(id)) {
    res.status(400).json({ success: false, message: "Invalid category ID" });
    return;
  }
  try {
    const category = await db.orm.public.Category.first({ id, workspaceId: req.workspaceId! });
    if (!category) {
      res.status(404).json({ success: false, message: "Category not found" });
      return;
    }
    const products = await db.orm.public.Product.where({ categoryId: id, workspaceId: req.workspaceId! }).aggregate((aggregate) => ({ total: aggregate.count() }));
    if (products.total > 0) {
      res.status(409).json({
        success: false,
        message: `“${category.name}” has ${products.total} assigned ${products.total === 1 ? "product" : "products"}. Reassign those products to another category or Unassigned before deleting it.`,
      });
      return;
    }
    await db.orm.public.Category.where({ id, workspaceId: req.workspaceId! }).delete();
    await auditActivity(req, { action: "Deleted", module: "Categories", recordId: id, description: `Deleted category ${category.name}` });
    res.status(200).json({ success: true, message: "Category deleted successfully", data: { id } });
  } catch (error) {
    logFailure("Failed to delete category", error);
    if (hasSqlState(error, "23503")) {
      res.status(409).json({ success: false, message: "This category still has assigned products. Reassign them before deleting it." });
      return;
    }
    res.status(500).json({ success: false, message: "Failed to delete category" });
  }
});

export default router;
