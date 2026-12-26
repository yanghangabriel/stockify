import { createHash, randomBytes } from "node:crypto";
import { Router, type Response } from "express";
import { and, or } from "@prisma/orm-postgres/orm-client";
import { db } from "../prisma/db.js";
import { requireWorkspaceRole } from "../middleware/auth.js";

const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const statuses = ["PENDING_PAYMENT", "PROCESSING", "SHIPPED", "COMPLETED", "CANCELLED"] as const;
type Status = typeof statuses[number];
const demoMethods = ["FPX_ONLINE_BANKING", "CARD", "EWALLET", "CASH_ON_DELIVERY"] as const;
type DemoMethod = typeof demoMethods[number];
const demoScenarios = ["success", "failure", "cancelled"] as const;
type DemoScenario = typeof demoScenarios[number];
type CheckoutLine = { productId: string; quantity: number };
type Customer = { name: string; email: string; phone: string | null; shippingAddress: string };
type DbClient = typeof db;
type Options = { dbClient?: DbClient; now?: () => Date; random?: (size: number) => Buffer };

class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }
const replyError = (res: Response, error: unknown) => {
  if (error instanceof HttpError) { res.status(error.status).json({ success: false, message: error.message }); return; }
  res.status(500).json({ success: false, message: "The order request failed" });
};
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function cents(raw: unknown): number {
  const value = String(raw);
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) throw new HttpError(500, "A product has an invalid price configuration");
  const amount = (match[1] ? -1 : 1) * (Number(match[2]) * 100 + Number((match[3] ?? "").padEnd(2, "0")));
  if (!Number.isSafeInteger(amount)) throw new HttpError(500, "A product price exceeds supported checkout limits");
  return amount;
}
function money(value: number) { return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`; }
function cleanCustomer(input: unknown): Customer {
  const body = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const shippingAddress = typeof body.shippingAddress === "string" ? body.shippingAddress.trim() : "";
  if (name.length < 1 || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || phone.length > 40 || shippingAddress.length < 5 || shippingAddress.length > 1000) {
    throw new HttpError(400, "Enter a valid name, email, phone and shipping address");
  }
  return { name, email, phone: phone || null, shippingAddress };
}
function cleanLines(value: unknown): CheckoutLine[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 50) throw new HttpError(400, "Add between 1 and 50 products to the order");
  const seen = new Set<string>();
  return value.map((raw) => {
    const line = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    if (typeof line.productId !== "string" || !UUID.test(line.productId) || seen.has(line.productId) || typeof line.quantity !== "number" || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 99) throw new HttpError(400, "Each product must have a valid ID and quantity from 1 to 99");
    seen.add(line.productId);
    return { productId: line.productId, quantity: line.quantity };
  });
}

export function createOrdersRouter(options: Options = {}) {
  const routes = Router();
  const client = options.dbClient ?? db;
  const now = options.now ?? (() => new Date());
  const random = options.random ?? randomBytes;

  // Public checkout is mounted before authentication. Inventory table lock serializes
  // checkouts with inventory movement writes; the transaction holds it through reservation.
  routes.post("/:workspaceSlug/orders", async (req, res) => {
    try {
      const slug = typeof req.params.workspaceSlug === "string" ? req.params.workspaceSlug : "";
      if (!SLUG.test(slug)) throw new HttpError(404, "Storefront not found");
      const workspace = await client.orm.public.Workspace.first({ storefrontSlug: slug, storefrontEnabled: true });
      if (!workspace) throw new HttpError(404, "Storefront not found");
      const customer = cleanCustomer((req.body as Record<string, unknown> | undefined)?.customer);
      const lines = cleanLines((req.body as Record<string, unknown> | undefined)?.items);
      const token = (req.body as Record<string, unknown> | undefined)?.trackingToken;
      if (typeof token !== "string" || !/^[A-Za-z0-9_-]{32,128}$/.test(token)) throw new HttpError(400, "A valid checkout token is required");
      const tokenHash = hash(token);
      const payloadHash = hash(JSON.stringify({ customer, lines }));

      const created = await client.transaction(async (tx) => {
        await tx.execute(tx.raw.sql`LOCK TABLE "public"."Inventory" IN SHARE ROW EXCLUSIVE MODE`.affectedCount().build());
        const existing = await tx.orm.public.Order.first({ workspaceId: workspace.id, trackingTokenHash: tokenHash });
        if (existing) {
          if (existing.checkoutPayloadHash !== payloadHash) throw new HttpError(409, "This checkout token was already used for a different order");
          return { order: existing, replay: true };
        }
        const products = await tx.orm.public.Product.where((product) => and(product.workspaceId.eq(workspace.id), product.id.in(lines.map((line) => line.productId)), product.isPublished.eq(true))).all();
        if (products.length !== lines.length) throw new HttpError(400, "One or more products are unavailable");
        const warehouses = await tx.orm.public.Warehouse.where({ workspaceId: workspace.id }).all();
        const inventory = await tx.orm.public.Inventory.where((row) => and(
          row.productId.in(lines.map((line) => line.productId)),
          or(row.workspaceId.eq(workspace.id), row.workspaceId.isNull()),
        )).all();
        const existingReservations = await tx.orm.public.OrderReservation.where({ workspaceId: workspace.id }).all();
        const expiry = new Date(now().getTime() + 30 * 60 * 1000);
        const calculated = lines.map((line) => {
          const product = products.find((candidate) => candidate.id === line.productId)!;
          const stock = inventory.reduce((total, row) => total + (row.productId === product.id && warehouses.some((warehouse) => warehouse.id === row.warehouseId) ? row.quantity : 0), 0);
          const reserved = existingReservations.reduce((total, row) => total + (row.productId === product.id && !row.releasedAt && row.expiresAt > now() ? row.quantity : 0), 0);
          if (stock - reserved < line.quantity) throw new HttpError(409, `${product.name} does not have enough available stock`);
          const unit = cents(product.price);
          if (unit < 0) throw new HttpError(500, "A product has an invalid price configuration");
          const total = unit * line.quantity;
          if (!Number.isSafeInteger(total)) throw new HttpError(500, "An order line exceeds supported checkout limits");
          return { product, quantity: line.quantity, unit, total };
        });
        const subtotal = calculated.reduce((sum, line) => sum + line.total, 0);
        if (!Number.isSafeInteger(subtotal)) throw new HttpError(500, "The order total exceeds supported checkout limits");
        const order = await tx.orm.public.Order.create({
          workspaceId: workspace.id, orderNumber: `STK-${random(12).toString("hex").toUpperCase()}`,
          trackingTokenHash: tokenHash, checkoutPayloadHash: payloadHash,
          customerName: customer.name, customerEmail: customer.email, customerPhone: customer.phone,
          shippingAddress: customer.shippingAddress, subtotal: money(subtotal), shippingFee: "0.00", total: money(subtotal),
          status: "PENDING_PAYMENT", paymentStatus: "UNPAID", reservationExpiresAt: expiry,
        });
        await tx.orm.public.OrderStatusHistory.create({ orderId: order.id, fromStatus: null, toStatus: "PENDING_PAYMENT", note: "Order submitted; payment has not been collected", actorUserId: null });
        for (const line of calculated) {
          await tx.orm.public.OrderItem.create({ orderId: order.id, productId: line.product.id, productName: line.product.name, productSku: line.product.sku, productSlug: line.product.slug ?? "", quantity: line.quantity, unitPrice: money(line.unit), lineTotal: money(line.total) });
          await tx.orm.public.OrderReservation.create({ workspaceId: workspace.id, orderId: order.id, productId: line.product.id, quantity: line.quantity, expiresAt: expiry, releasedAt: null });
        }
        return { order, replay: false };
      });
      const items = await client.orm.public.OrderItem.where({ orderId: created.order.id }).all();
      res.status(created.replay ? 200 : 201).json({ success: true, data: { orderNumber: created.order.orderNumber, status: created.order.status, paymentStatus: created.order.paymentStatus, total: String(created.order.total), createdAt: created.order.createdAt, items: items.map(({ productName, productSku, quantity, unitPrice, lineTotal }) => ({ productName, productSku, quantity, unitPrice: String(unitPrice), lineTotal: String(lineTotal) })) } });
    } catch (error) { replyError(res, error); }
  });

  routes.post("/:workspaceSlug/orders/demo-payment", async (req, res) => {
    try {
      const slug = typeof req.params.workspaceSlug === "string" ? req.params.workspaceSlug : "";
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!SLUG.test(slug)) throw new HttpError(404, "Storefront not found");
      const workspace = await client.orm.public.Workspace.first({ storefrontSlug: slug, storefrontEnabled: true });
      if (!workspace) throw new HttpError(404, "Storefront not found");
      if (typeof body.orderNumber !== "string" || body.orderNumber.length > 64 || typeof body.trackingToken !== "string" || !/^[A-Za-z0-9_-]{32,128}$/.test(body.trackingToken)) throw new HttpError(404, "Order not found");
      if (typeof body.idempotencyKey !== "string" || !/^[A-Za-z0-9_-]{32,128}$/.test(body.idempotencyKey)) throw new HttpError(400, "A valid demo attempt key is required");
      if (typeof body.paymentMethod !== "string" || !demoMethods.includes(body.paymentMethod as DemoMethod)) throw new HttpError(400, "Choose one of the listed demo payment methods");
      if (typeof body.scenario !== "string" || !demoScenarios.includes(body.scenario as DemoScenario)) throw new HttpError(400, "Choose a supported demo scenario");
      const tokenHash = hash(body.trackingToken);
      const keyHash = hash(body.idempotencyKey);
      const payloadHash = hash(JSON.stringify({ orderNumber: body.orderNumber, paymentMethod: body.paymentMethod, scenario: body.scenario }));
      const attempted = await client.transaction(async (tx) => {
        await tx.execute(tx.raw.sql`LOCK TABLE "public"."Order" IN SHARE ROW EXCLUSIVE MODE`.affectedCount().build());
        const order = await tx.orm.public.Order.first({ workspaceId: workspace.id, orderNumber: body.orderNumber as string, trackingTokenHash: tokenHash });
        if (!order) throw new HttpError(404, "Order not found");
        const previous = await tx.orm.public.DemoPaymentAttempt.first({ workspaceId: workspace.id, idempotencyKeyHash: keyHash });
        if (previous) {
          if (previous.orderId !== order.id || previous.payloadHash !== payloadHash) throw new HttpError(409, "This demo attempt key was already used");
          return { order, attempt: previous, replay: true };
        }
        if (order.status !== "PENDING_PAYMENT") throw new HttpError(409, "This order is no longer available for a demo payment");
        if (order.paymentStatus === "DEMO_SUCCESS") throw new HttpError(409, "A successful demo attempt is already recorded; no further attempt is available");
        if (order.paymentStatus !== "UNPAID" && order.paymentStatus !== "DEMO_FAILED" && order.paymentStatus !== "DEMO_CANCELLED") throw new HttpError(409, "This order is not eligible for demo payment");
        const demoStatus = body.scenario === "success" ? "DEMO_SUCCESS" : body.scenario === "failure" ? "DEMO_FAILED" : "DEMO_CANCELLED";
        const transactionReference = `DEMO-${random(8).toString("hex").toUpperCase()}`;
        const attempt = await tx.orm.public.DemoPaymentAttempt.create({ workspaceId: workspace.id, orderId: order.id, idempotencyKeyHash: keyHash, payloadHash, paymentMethod: body.paymentMethod as string, demoStatus, transactionReference });
        await tx.orm.public.Order.where({ id: order.id, workspaceId: workspace.id }).update({ paymentStatus: demoStatus, paymentMethod: body.paymentMethod as string, demoPaymentReference: transactionReference });
        return { order: { ...order, paymentStatus: demoStatus, paymentMethod: body.paymentMethod, demoPaymentReference: transactionReference }, attempt, replay: false };
      });
      const items = await client.orm.public.OrderItem.where({ orderId: attempted.order.id }).all();
      res.status(attempted.replay ? 200 : 201).json({ success: true, data: {
        isDemo: true, orderNumber: attempted.order.orderNumber, orderStatus: attempted.order.status,
        paymentMethod: attempted.attempt.paymentMethod, paymentStatus: attempted.attempt.demoStatus,
        transactionReference: attempted.attempt.transactionReference, total: String(attempted.order.total),
        createdAt: attempted.order.createdAt,
        reason: attempted.attempt.demoStatus === "DEMO_FAILED" ? "The selected demo scenario returned a simulated decline." : attempted.attempt.demoStatus === "DEMO_CANCELLED" ? "The selected demo scenario cancelled before simulated completion." : null,
        items: items.map(({ productName, productSku, quantity, unitPrice, lineTotal }) => ({ productName, productSku, quantity, unitPrice: String(unitPrice), lineTotal: String(lineTotal) })),
      } });
    } catch (error) { replyError(res, error); }
  });

  routes.post("/:workspaceSlug/orders/track", async (req, res) => {
    try {
      const slug = typeof req.params.workspaceSlug === "string" ? req.params.workspaceSlug : "";
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!SLUG.test(slug) || typeof body.orderNumber !== "string" || typeof body.trackingToken !== "string" || !/^[A-Za-z0-9_-]{32,128}$/.test(body.trackingToken)) throw new HttpError(404, "Order not found");
      const workspace = await client.orm.public.Workspace.first({ storefrontSlug: slug, storefrontEnabled: true });
      const order = workspace ? await client.orm.public.Order.first({ workspaceId: workspace.id, orderNumber: body.orderNumber, trackingTokenHash: hash(body.trackingToken) }) : null;
      if (!order) throw new HttpError(404, "Order not found");
      const items = await client.orm.public.OrderItem.where({ orderId: order.id }).all();
      res.json({ success: true, data: { orderNumber: order.orderNumber, status: order.status, paymentStatus: order.paymentStatus, paymentMethod: order.paymentMethod, demoPaymentReference: order.demoPaymentReference, isDemo: String(order.paymentStatus).startsWith("DEMO_"), subtotal: String(order.subtotal), shippingFee: String(order.shippingFee), total: String(order.total), createdAt: order.createdAt, items: items.map(({ productName, productSku, productSlug, quantity, unitPrice, lineTotal }) => ({ productName, productSku, productSlug, quantity, unitPrice: String(unitPrice), lineTotal: String(lineTotal) })) } });
    } catch (error) { replyError(res, error); }
  });

  routes.get("/orders", async (req, res) => {
    try {
      const status = req.query.status;
      const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100).toLowerCase() : "";
      if (status !== undefined && (typeof status !== "string" || !statuses.includes(status as Status))) throw new HttpError(400, "Invalid order status filter");
      let orders = await client.orm.public.Order.where({ workspaceId: req.workspaceId! }).all();
      if (typeof status === "string") orders = orders.filter((order) => order.status === status);
      if (search) orders = orders.filter((order) => order.orderNumber.toLowerCase().includes(search) || order.customerEmail.toLowerCase().includes(search));
      orders.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      res.json({ success: true, data: orders.map(({ trackingTokenHash: _token, checkoutPayloadHash: _payload, ...order }) => order) });
    } catch (error) { replyError(res, error); }
  });

  routes.get("/orders/:id", async (req, res) => {
    try {
      if (!UUID.test(req.params.id ?? "")) throw new HttpError(400, "Invalid order ID");
      const order = await client.orm.public.Order.first({ id: req.params.id!, workspaceId: req.workspaceId! });
      if (!order) throw new HttpError(404, "Order not found");
      const [items, history] = await Promise.all([client.orm.public.OrderItem.where({ orderId: order.id }).all(), client.orm.public.OrderStatusHistory.where({ orderId: order.id }).all()]);
      const { trackingTokenHash: _token, checkoutPayloadHash: _payload, ...safe } = order;
      res.json({ success: true, data: { ...safe, items, history } });
    } catch (error) { replyError(res, error); }
  });

  routes.patch("/orders/:id/status", requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
    try {
      if (!UUID.test(req.params.id ?? "")) throw new HttpError(400, "Invalid order ID");
      const next = (req.body as { status?: unknown } | undefined)?.status;
      if (typeof next !== "string" || !statuses.includes(next as Status)) throw new HttpError(400, "Invalid order status");
      const result = await client.transaction(async (tx) => {
        const order = await tx.orm.public.Order.first({ id: req.params.id!, workspaceId: req.workspaceId! });
        if (!order) throw new HttpError(404, "Order not found");
        const transitions: Record<Status, Status[]> = { PENDING_PAYMENT: ["CANCELLED"], PROCESSING: ["SHIPPED", "CANCELLED"], SHIPPED: ["COMPLETED"], COMPLETED: [], CANCELLED: [] };
        if (!transitions[order.status as Status]?.includes(next as Status)) throw new HttpError(409, `Cannot change an order from ${order.status} to ${next}`);
        if (next !== "CANCELLED" && order.paymentStatus !== "PAID") throw new HttpError(409, "The order cannot advance until payment is recorded");
        const updated = await tx.orm.public.Order.where({ id: order.id, workspaceId: req.workspaceId! }).update({ status: next as string });
        if (next === "CANCELLED") await tx.orm.public.OrderReservation.where({ orderId: order.id, workspaceId: req.workspaceId! }).update({ releasedAt: now() });
        await tx.orm.public.OrderStatusHistory.create({ orderId: order.id, fromStatus: order.status, toStatus: next as string, note: null, actorUserId: req.authUser?.id ?? null });
        return updated;
      });
      res.json({ success: true, data: result });
    } catch (error) { replyError(res, error); }
  });
  return routes;
}

export default createOrdersRouter();
