import { Router } from "express";
import { requireWorkspaceRole } from "../middleware/auth.js";
import { db } from "../prisma/db.js";
import { auditActivity } from "../services/activity.js";
import { logFailure } from "../services/logger.js";

const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELDS = ["companyName", "contactPerson", "email", "phone", "address", "notes"] as const;
type SupplierValues = { companyName: string; contactPerson: string | null; email: string | null; phone: string | null; address: string | null; notes: string | null };

function parseSupplier(body: unknown): SupplierValues | null {
  const values = (body ?? {}) as Record<string, unknown>;
  if (typeof values.companyName !== "string" || !values.companyName.trim() || values.companyName.trim().length > 200) return null;
  for (const field of FIELDS.slice(1)) if (values[field] !== undefined && values[field] !== null && typeof values[field] !== "string") return null;
  if (typeof values.email === "string" && values.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) return null;
  const optional = (field: typeof FIELDS[number]) => typeof values[field] === "string" && values[field].trim() ? (values[field] as string).trim() : null;
  return { companyName: values.companyName.trim(), contactPerson: optional("contactPerson"), email: optional("email"), phone: optional("phone"), address: optional("address"), notes: optional("notes") };
}

router.get("/", async (req, res) => {
  try {
    const [suppliers, orders, items] = await Promise.all([
      db.orm.public.Supplier.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.PurchaseOrder.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.PurchaseOrderItem.where({ workspaceId: req.workspaceId! }).all(),
    ]);
    const data = suppliers.map((supplier) => {
      const supplierOrders = orders.filter((order) => order.supplierId === supplier.id);
      const totalValue = supplierOrders.filter((order) => order.status !== "Cancelled").reduce((sum, order) =>
        sum + items.filter((item) => item.purchaseOrderId === order.id).reduce((orderSum, item) => orderSum + item.quantity * Number(item.unitCost), 0), 0);
      return { ...supplier, purchaseOrderCount: supplierOrders.length, purchasingValue: totalValue };
    }).sort((a, b) => a.companyName.localeCompare(b.companyName));
    res.json({ success: true, data });
  } catch (error) {
    logFailure("Failed to fetch suppliers", error);
    res.status(500).json({ success: false, message: "Failed to retrieve suppliers" });
  }
});

router.get("/:id", async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) { res.status(400).json({ success: false, message: "Invalid supplier ID" }); return; }
  try {
    const [supplier, allOrders, allItems, products] = await Promise.all([
      db.orm.public.Supplier.first({ id, workspaceId: req.workspaceId! }), db.orm.public.PurchaseOrder.where({ workspaceId: req.workspaceId! }).all(),
      db.orm.public.PurchaseOrderItem.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.Product.where({ workspaceId: req.workspaceId! }).all(),
    ]);
    if (!supplier) { res.status(404).json({ success: false, message: "Supplier not found" }); return; }
    const orders = allOrders.filter((order) => order.supplierId === id).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const orderHistory = orders.map((order) => {
      const lines = allItems.filter((item) => item.purchaseOrderId === order.id).map((item) => ({
        ...item, productName: products.find((product) => product.id === item.productId)?.name ?? "Deleted product",
        sku: products.find((product) => product.id === item.productId)?.sku ?? "—",
        lineTotal: item.quantity * Number(item.unitCost),
      }));
      return { ...order, items: lines, totalValue: lines.reduce((sum, item) => sum + item.lineTotal, 0) };
    });
    const associatedProducts: Array<never> = [];
    res.json({ success: true, data: {
      supplier, associatedProducts, purchaseOrderCount: orders.length,
      purchasingValue: orderHistory.filter((order) => order.status !== "Cancelled").reduce((sum, order) => sum + order.totalValue, 0),
      purchaseOrders: orderHistory,
    } });
  } catch (error) {
    logFailure("Failed to fetch supplier details", error);
    res.status(500).json({ success: false, message: "Failed to retrieve supplier details" });
  }
});

router.post("/", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const values = parseSupplier(req.body);
  if (!values) { res.status(400).json({ success: false, message: "Company name is required; check the optional contact fields and email format" }); return; }
  try {
    const supplier = await db.orm.public.Supplier.create({ ...values, workspaceId: req.workspaceId! });
    await auditActivity(req, { action: "Created", module: "Suppliers", recordId: supplier.id, description: `Created supplier ${supplier.companyName}` });
    res.status(201).json({ success: true, data: { ...supplier, purchaseOrderCount: 0, purchasingValue: 0 } });
  } catch (error) {
    logFailure("Failed to create supplier", error);
    res.status(500).json({ success: false, message: "Failed to create supplier" });
  }
});

router.put("/:id", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) { res.status(400).json({ success: false, message: "Invalid supplier ID" }); return; }
  const values = parseSupplier(req.body);
  if (!values) { res.status(400).json({ success: false, message: "Company name is required; check the optional contact fields and email format" }); return; }
  try {
    const updated = await db.orm.public.Supplier.where({ id, workspaceId: req.workspaceId! }).update(values);
    if (!updated) { res.status(404).json({ success: false, message: "Supplier not found" }); return; }
    await auditActivity(req, { action: "Updated", module: "Suppliers", recordId: id, description: `Updated supplier ${updated.companyName}` });
    const [orders, items] = await Promise.all([db.orm.public.PurchaseOrder.where({ supplierId: id, workspaceId: req.workspaceId! }).all(), db.orm.public.PurchaseOrderItem.where({ workspaceId: req.workspaceId! }).all()]);
    const purchasingValue = orders.filter((order) => order.status !== "Cancelled").reduce((sum, order) => sum + items.filter((item) => item.purchaseOrderId === order.id).reduce((subtotal, item) => subtotal + item.quantity * Number(item.unitCost), 0), 0);
    res.json({ success: true, data: { ...updated, purchaseOrderCount: orders.length, purchasingValue } });
  } catch (error) {
    logFailure("Failed to update supplier", error);
    res.status(500).json({ success: false, message: "Failed to update supplier" });
  }
});

router.delete("/:id", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) { res.status(400).json({ success: false, message: "Invalid supplier ID" }); return; }
  try {
    const supplier = await db.orm.public.Supplier.first({ id, workspaceId: req.workspaceId! });
    if (!supplier) { res.status(404).json({ success: false, message: "Supplier not found" }); return; }
    const orders = await db.orm.public.PurchaseOrder.where({ supplierId: id, workspaceId: req.workspaceId! }).all();
    if (orders.length) { res.status(409).json({ success: false, message: `This supplier has ${orders.length} purchase ${orders.length === 1 ? "order" : "orders"}. Keep the supplier to preserve order history.` }); return; }
    await db.orm.public.Supplier.where({ id, workspaceId: req.workspaceId! }).delete();
    await auditActivity(req, { action: "Deleted", module: "Suppliers", recordId: id, description: `Deleted supplier ${supplier.companyName}` });
    res.json({ success: true, data: { id } });
  } catch (error) {
    logFailure("Failed to delete supplier", error);
    res.status(500).json({ success: false, message: "Failed to delete supplier" });
  }
});

export default router;
