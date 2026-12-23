import { randomUUID } from "node:crypto";
import { Router } from "express";
import { requireWorkspaceRole } from "../middleware/auth.js";
import { db } from "../prisma/db.js";
import { auditActivity, notifyWorkspace } from "../services/activity.js";
import { logFailure } from "../services/logger.js";

const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = ["Draft", "Pending", "Approved", "Partially Received", "Received", "Cancelled"] as const;
type Status = typeof STATUSES[number];

class RequestError extends Error { constructor(public status: number, message: string) { super(message); } }
function hasSqlState(error: unknown, code: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    const value = current as { sqlState?: string; code?: string; cause?: unknown };
    if (value.sqlState === code || value.code === code) return true;
    current = value.cause;
  }
  return false;
}
function errorResponse(res: Parameters<Parameters<typeof router.post>[1]>[1], error: unknown, context: string) {
  if (error instanceof RequestError) { res.status(error.status).json({ success: false, message: error.message }); return; }
  logFailure(context, error);
  if (hasSqlState(error, "23503")) { res.status(400).json({ success: false, message: "A selected supplier, product or warehouse no longer exists" }); return; }
  if (hasSqlState(error, "23505")) { res.status(409).json({ success: false, message: "A conflicting order or inventory update was detected. Refresh and try again." }); return; }
  res.status(500).json({ success: false, message: "The purchase order request failed" });
}

function orderNumber() {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `PO-${day}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

router.get("/", async (req, res) => {
  try {
    const [orders, suppliers, products, items] = await Promise.all([
      db.orm.public.PurchaseOrder.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.Supplier.where({ workspaceId: req.workspaceId! }).all(),
      db.orm.public.Product.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.PurchaseOrderItem.where({ workspaceId: req.workspaceId! }).all(),
    ]);
    const data = orders.map((order) => {
      const lines = items.filter((item) => item.purchaseOrderId === order.id);
      return {
        ...order, supplierName: suppliers.find((supplier) => supplier.id === order.supplierId)?.companyName ?? "Deleted supplier",
        itemCount: lines.length,
        totalValue: lines.reduce((sum, item) => sum + item.quantity * Number(item.unitCost), 0),
        products: lines.map((item) => ({ productId: item.productId, name: products.find((product) => product.id === item.productId)?.name ?? "Deleted product", sku: products.find((product) => product.id === item.productId)?.sku ?? "—" })),
      };
    }).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    res.json({ success: true, data });
  } catch (error) { errorResponse(res, error, "Failed to fetch purchase orders:"); }
});

router.get("/:id", async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) { res.status(400).json({ success: false, message: "Invalid purchase order ID" }); return; }
  try {
    const [order, suppliers, products, items, receipts, receiptItems, warehouses] = await Promise.all([
      db.orm.public.PurchaseOrder.first({ id, workspaceId: req.workspaceId! }), db.orm.public.Supplier.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.Product.where({ workspaceId: req.workspaceId! }).all(),
      db.orm.public.PurchaseOrderItem.where({ purchaseOrderId: id, workspaceId: req.workspaceId! }).all(),
      db.orm.public.PurchaseOrderReceipt.where({ purchaseOrderId: id, workspaceId: req.workspaceId! }).all(),
      db.orm.public.PurchaseOrderReceiptItem.where({ workspaceId: req.workspaceId! }).all(), db.orm.public.Warehouse.where({ workspaceId: req.workspaceId! }).all(),
    ]);
    if (!order) { res.status(404).json({ success: false, message: "Purchase order not found" }); return; }
    const detailedItems = items.map((item) => {
      const product = products.find((entry) => entry.id === item.productId);
      return { ...item, productName: product?.name ?? "Deleted product", sku: product?.sku ?? "—", lineTotal: item.quantity * Number(item.unitCost) };
    });
    const detailedReceipts = receipts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).map((receipt) => ({
      ...receipt, warehouseName: warehouses.find((warehouse) => warehouse.id === receipt.warehouseId)?.name ?? "Deleted warehouse",
      items: receiptItems.filter((item) => item.receiptId === receipt.id).map((item) => ({
        ...item, productName: detailedItems.find((line) => line.id === item.purchaseOrderItemId)?.productName ?? "Deleted product",
      })),
    }));
    res.json({ success: true, data: {
      ...order, supplier: suppliers.find((supplier) => supplier.id === order.supplierId) ?? null,
      items: detailedItems, receipts: detailedReceipts,
      totalValue: detailedItems.reduce((sum, item) => sum + item.lineTotal, 0),
    } });
  } catch (error) { errorResponse(res, error, "Failed to fetch purchase order details:"); }
});

router.post("/", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const { supplierId, items, expectedDeliveryAt, notes } = body;
  if (typeof supplierId !== "string" || !UUID.test(supplierId) || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ success: false, message: "Choose a supplier and add at least one product" }); return;
  }
  if (expectedDeliveryAt !== undefined && expectedDeliveryAt !== null && (typeof expectedDeliveryAt !== "string" || !Number.isFinite(Date.parse(expectedDeliveryAt)))) {
    res.status(400).json({ success: false, message: "Expected delivery date is invalid" }); return;
  }
  if (notes !== undefined && notes !== null && typeof notes !== "string") { res.status(400).json({ success: false, message: "Notes must be text" }); return; }
  const lines: Array<{ productId: string; quantity: number; unitCost: number }> = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const line = (raw ?? {}) as Record<string, unknown>;
    if (typeof line.productId !== "string" || !UUID.test(line.productId) || seen.has(line.productId) || typeof line.quantity !== "number" || !Number.isInteger(line.quantity) || line.quantity <= 0 || typeof line.unitCost !== "number" || !Number.isFinite(line.unitCost) || line.unitCost < 0) {
      res.status(400).json({ success: false, message: "Each product must be unique with a positive whole quantity and non-negative unit cost" }); return;
    }
    seen.add(line.productId); lines.push({ productId: line.productId, quantity: line.quantity, unitCost: line.unitCost });
  }
  try {
    const order = await db.transaction(async (tx) => {
      if (!await tx.orm.public.Supplier.first({ id: supplierId, workspaceId: req.workspaceId! })) throw new RequestError(404, "Supplier not found");
      for (const line of lines) if (!await tx.orm.public.Product.first({ id: line.productId, workspaceId: req.workspaceId! })) throw new RequestError(404, "A selected product was not found");
      const created = await tx.orm.public.PurchaseOrder.create({
        orderNumber: orderNumber(), supplierId, workspaceId: req.workspaceId!, status: "Draft",
        expectedDeliveryAt: typeof expectedDeliveryAt === "string" ? new Date(expectedDeliveryAt) : null,
        notes: typeof notes === "string" && notes.trim() ? notes.trim() : null,
      });
      for (const line of lines) await tx.orm.public.PurchaseOrderItem.create({ ...line, unitCost: String(line.unitCost), purchaseOrderId: created.id, workspaceId: req.workspaceId!, receivedQuantity: 0 });
      return created;
    });
    const supplier = await db.orm.public.Supplier.first({ id: supplierId, workspaceId: req.workspaceId! });
    await auditActivity(req, { action: "Created", module: "Purchase Orders", recordId: order.id, description: `Created ${order.orderNumber}${supplier ? ` for ${supplier.companyName}` : ""}` });
    await notifyWorkspace({ workspaceId: req.workspaceId!, kind: "PURCHASE_ORDER", title: "Purchase order created", message: `${order.orderNumber} was created and is in Draft.`, link: "Orders" });
    res.status(201).json({ success: true, data: order });
  } catch (error) { errorResponse(res, error, "Failed to create purchase order:"); }
});

router.patch("/:id/status", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const { id } = req.params;
  const status = (req.body as { status?: unknown } | undefined)?.status;
  if (!UUID.test(id)) { res.status(400).json({ success: false, message: "Invalid purchase order ID" }); return; }
  if (typeof status !== "string" || !STATUSES.includes(status as Status)) { res.status(400).json({ success: false, message: "Invalid purchase order status" }); return; }
  try {
    const updated = await db.transaction(async (tx) => {
      const order = await tx.orm.public.PurchaseOrder.first({ id, workspaceId: req.workspaceId! });
      if (!order) throw new RequestError(404, "Purchase order not found");
      const allowed: Record<string, string[]> = {
        Draft: ["Pending", "Cancelled"], Pending: ["Draft", "Approved", "Cancelled"],
        Approved: ["Cancelled"], "Partially Received": [], Received: [], Cancelled: [],
      };
      if (!allowed[order.status]?.includes(status)) throw new RequestError(409, `Cannot change an order from ${order.status} to ${status}`);
      if (status === "Cancelled") {
        const lines = await tx.orm.public.PurchaseOrderItem.where({ purchaseOrderId: id, workspaceId: req.workspaceId! }).all();
        if (lines.some((line) => line.receivedQuantity > 0)) throw new RequestError(409, "An order with received stock cannot be cancelled");
      }
      const result = await tx.orm.public.PurchaseOrder.where({ id, workspaceId: req.workspaceId!, status: order.status }).update({ status });
      if (!result) throw new RequestError(409, "Order status changed. Refresh and try again.");
      return result;
    });
    await auditActivity(req, { action: status, module: "Purchase Orders", recordId: id, description: `${updated.orderNumber} moved to ${status}` });
    if (status === "Approved" || status === "Cancelled") {
      await notifyWorkspace({ workspaceId: req.workspaceId!, kind: "PURCHASE_ORDER", title: status === "Approved" ? "Purchase order approved" : "Purchase order cancelled", message: `${updated.orderNumber} was ${status.toLowerCase()}.`, link: "Orders" });
    }
    res.json({ success: true, data: updated });
  } catch (error) { errorResponse(res, error, "Failed to update order status:"); }
});

router.post("/:id/receive", requireWorkspaceRole("Owner", "Admin", "Staff"), async (req, res) => {
  const { id } = req.params;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const { warehouseId, items, reference, notes } = body;
  if (!UUID.test(id) || typeof warehouseId !== "string" || !UUID.test(warehouseId) || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ success: false, message: "Choose a valid warehouse and at least one order line to receive" }); return;
  }
  if (reference !== undefined && reference !== null && typeof reference !== "string" || notes !== undefined && notes !== null && typeof notes !== "string") {
    res.status(400).json({ success: false, message: "Reference and notes must be text" }); return;
  }
  const lines: Array<{ itemId: string; quantity: number }> = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const line = (raw ?? {}) as Record<string, unknown>;
    if (typeof line.itemId !== "string" || !UUID.test(line.itemId) || seen.has(line.itemId) || typeof line.quantity !== "number" || !Number.isInteger(line.quantity) || line.quantity <= 0) {
      res.status(400).json({ success: false, message: "Receipt lines need a unique order item and positive whole quantity" }); return;
    }
    seen.add(line.itemId); lines.push({ itemId: line.itemId, quantity: line.quantity });
  }
  try {
    const receipt = await db.transaction(async (tx) => {
      const order = await tx.orm.public.PurchaseOrder.first({ id, workspaceId: req.workspaceId! });
      if (!order) throw new RequestError(404, "Purchase order not found");
      if (!["Approved", "Partially Received"].includes(order.status)) throw new RequestError(409, order.status === "Cancelled" ? "Cancelled orders cannot be received" : "Only approved orders can be received");
      const warehouse = await tx.orm.public.Warehouse.first({ id: warehouseId, workspaceId: req.workspaceId! });
      if (!warehouse) throw new RequestError(404, "Warehouse not found");
      const orderItems = await tx.orm.public.PurchaseOrderItem.where({ purchaseOrderId: id, workspaceId: req.workspaceId! }).all();
      const receiptHeader = await tx.orm.public.PurchaseOrderReceipt.create({
        purchaseOrderId: id, warehouseId, workspaceId: req.workspaceId!,
        reference: typeof reference === "string" && reference.trim() ? reference.trim() : null,
        notes: typeof notes === "string" && notes.trim() ? notes.trim() : null,
      });
      const nextQuantities = new Map<string, number>();
      for (const requested of lines) {
        const orderItem = orderItems.find((item) => item.id === requested.itemId);
        if (!orderItem) throw new RequestError(400, "An order line does not belong to this purchase order");
        const outstanding = orderItem.quantity - orderItem.receivedQuantity;
        if (requested.quantity > outstanding) throw new RequestError(409, `Cannot receive ${requested.quantity}; only ${outstanding} remain for this product`);
        const product = await tx.orm.public.Product.first({ id: orderItem.productId, workspaceId: req.workspaceId! });
        if (!product) throw new RequestError(404, "An ordered product no longer exists");
        const stock = await tx.orm.public.Inventory.first({ productId: product.id, warehouseId, workspaceId: req.workspaceId! });
        const previous = stock?.quantity ?? 0;
        if (stock) {
          const updated = await tx.orm.public.Inventory.where({ id: stock.id, workspaceId: req.workspaceId!, quantity: previous }).update({ quantity: previous + requested.quantity });
          if (!updated) throw new RequestError(409, "Inventory changed during receipt. Refresh and retry.");
        } else await tx.orm.public.Inventory.create({ productId: product.id, warehouseId, workspaceId: req.workspaceId!, quantity: requested.quantity });
        const newReceived = orderItem.receivedQuantity + requested.quantity;
        const updatedItem = await tx.orm.public.PurchaseOrderItem.where({ id: orderItem.id, workspaceId: req.workspaceId!, receivedQuantity: orderItem.receivedQuantity }).update({ receivedQuantity: newReceived });
        if (!updatedItem) throw new RequestError(409, "This order line changed during receipt. Refresh and retry.");
        orderItem.receivedQuantity = newReceived;
        nextQuantities.set(orderItem.id, newReceived);
        await tx.orm.public.PurchaseOrderReceiptItem.create({ receiptId: receiptHeader.id, purchaseOrderItemId: orderItem.id, workspaceId: req.workspaceId!, quantity: requested.quantity });
        await tx.orm.public.StockMovement.create({
          productId: product.id, workspaceId: req.workspaceId!, type: "IN", quantity: requested.quantity,
          note: [`Purchase order ${order.orderNumber}`, `Receipt ${receiptHeader.id}`, `Warehouse: ${warehouse.name} (${warehouse.id})`, typeof reference === "string" && reference.trim() ? `Reference: ${reference.trim()}` : "", typeof notes === "string" && notes.trim() ? `Notes: ${notes.trim()}` : ""].filter(Boolean).join(" | "),
        });
      }
      const complete = orderItems.every((item) => (nextQuantities.get(item.id) ?? item.receivedQuantity) >= item.quantity);
      const nextStatus = complete ? "Received" : "Partially Received";
      const updatedOrder = await tx.orm.public.PurchaseOrder.where({ id, workspaceId: req.workspaceId!, status: order.status }).update({ status: nextStatus });
      if (!updatedOrder) throw new RequestError(409, "Order status changed during receipt. Refresh and retry.");
      return { receipt: receiptHeader, status: nextStatus, orderNumber: order.orderNumber };
    });
    const description = `${receipt.orderNumber} received at ${receipt.receipt.warehouseId}; status is ${receipt.status}`;
    await auditActivity(req, { action: receipt.status === "Received" ? "Received" : "Partially Received", module: "Purchase Orders", recordId: id, description });
    await notifyWorkspace({ workspaceId: req.workspaceId!, kind: "PURCHASE_ORDER", title: receipt.status === "Received" ? "Purchase order fully received" : "Purchase order partially received", message: `${receipt.orderNumber} is ${receipt.status.toLowerCase().replace(" ", "-")}.`, link: "Orders" });
    await auditActivity(req, { action: "Stock Received", module: "Inventory", recordId: receipt.receipt.id, description: `Stock received for ${receipt.orderNumber} at warehouse ${receipt.receipt.warehouseId}` });
    await notifyWorkspace({ workspaceId: req.workspaceId!, kind: "INVENTORY_MOVEMENT", title: "Stock-in completed", message: `Stock from ${receipt.orderNumber} was received into warehouse ${receipt.receipt.warehouseId}.`, link: "Inventory" });
    res.status(201).json({ success: true, data: receipt.receipt });
  } catch (error) { errorResponse(res, error, "Failed to receive purchase order:"); }
});

export default router;
