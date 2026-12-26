import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://stockify_test:unused@127.0.0.1:5432/stockify_test";
const { createOrdersRouter } = await import("./routes/orders.js");

const W = "00000000-0000-4000-8000-000000000001";
const P = "20000000-0000-4000-8000-000000000001";
function harness({ enabled = true, published = true, stock = 5 }: { enabled?: boolean; published?: boolean; stock?: number } = {}) {
  const workspaces: any[] = [{ id: W, storefrontSlug: "alpha", storefrontEnabled: enabled }];
  const products: any[] = [
    { id: P, workspaceId: W, name: "Mug", sku: "MUG-1", slug: "mug", price: "12.35", isPublished: published },
    { id: "20000000-0000-4000-8000-000000000099", workspaceId: "00000000-0000-4000-8000-000000000002", name: "Other workspace mug", sku: "OTHER-1", slug: "other-mug", price: "1.00", isPublished: true },
  ];
  const inventory: any[] = [{ productId: P, warehouseId: "warehouse-1", workspaceId: W, quantity: stock }];
  const warehouses: any[] = [{ id: "warehouse-1", workspaceId: W }];
  const orders: any[] = []; const items: any[] = []; const reservations: any[] = []; const history: any[] = []; const attempts: any[] = [];
  const match = (row: any, filter: any) => Object.entries(filter ?? {}).every(([key, value]) => row[key] === value);
  const expressionMatches = (row: any, expression: any): boolean => {
    if (expression?.kind === "and") return expression.exprs.every((entry: any) => expressionMatches(row, entry));
    if (expression?.kind === "or") return expression.exprs.some((entry: any) => expressionMatches(row, entry));
    if (expression?.kind === "expr" && expression.expr) return expressionMatches(row, expression.expr);
    if (expression?.op === "eq") return row[expression.key] === expression.value;
    if (expression?.op === "in") return expression.value.includes(row[expression.key]);
    return false;
  };
  const fields = () => new Proxy({}, { get: (_target, key) => ({ eq: (value: any) => ({ op: "eq", key: String(key), value }), in: (value: any[]) => ({ op: "in", key: String(key), value }) }) });
  const tables: any = {
    Workspace: { first: async (filter: any) => workspaces.find((row) => match(row, filter)) ?? null },
    Product: { where: (filter: any) => { const expression = filter(fields()); return { all: async () => products.filter((row) => expressionMatches(row, expression)) }; } },
    Warehouse: { where: (filter: any) => ({ all: async () => warehouses.filter((row) => match(row, filter)) }) },
    Inventory: { where: (filter: any) => ({ all: async () => inventory.filter((row) => match(row, filter)) }) },
    OrderReservation: { where: (filter: any) => ({ all: async () => reservations.filter((row) => match(row, filter)), update: async (values: any) => { for (const row of reservations.filter((entry) => match(entry, filter))) Object.assign(row, values); } }), create: async (value: any) => { const row = { id: `r-${reservations.length + 1}`, ...value }; reservations.push(row); return row; } },
    Order: { first: async (filter: any) => orders.find((row) => match(row, filter)) ?? null, where: (filter: any) => ({ all: async () => orders.filter((row) => match(row, filter)), update: async (values: any) => { const row = orders.find((entry) => match(entry, filter)); if (!row) return null; Object.assign(row, values); return row; } }), create: async (value: any) => { const row = { id: `o-${orders.length + 1}`, createdAt: new Date(), updatedAt: new Date(), ...value }; orders.push(row); return row; } },
    OrderItem: { where: (filter: any) => ({ all: async () => items.filter((row) => match(row, filter)) }), create: async (value: any) => { const row = { id: `i-${items.length + 1}`, ...value }; items.push(row); return row; } },
    OrderStatusHistory: { where: (filter: any) => ({ all: async () => history.filter((row) => match(row, filter)) }), create: async (value: any) => { const row = { id: `h-${history.length + 1}`, createdAt: new Date(), ...value }; history.push(row); return row; } },
    DemoPaymentAttempt: { first: async (filter: any) => attempts.find((row) => match(row, filter)) ?? null, create: async (value: any) => { const row = { id: `d-${attempts.length + 1}`, createdAt: new Date(), ...value }; attempts.push(row); return row; } },
  };
  let lockCount = 0;
  const tx: any = { orm: { public: tables }, raw: { sql: () => ({ affectedCount: () => ({ build: () => ({}) }) }) }, execute: async () => { lockCount += 1; } };
  const client: any = { orm: { public: tables }, transaction: async (callback: any) => callback(tx) };
  return { client, orders, items, reservations, attempts, get lockCount() { return lockCount; } };
}

describe("storefront checkout", () => {
  let server: ReturnType<ReturnType<typeof express>['listen']>;
  let base = "";
  before(async () => { const app = express(); app.use(express.json()); server = app.use(createOrdersRouter({ dbClient: harness().client, random: () => Buffer.alloc(12, 1) })).listen(0); await new Promise<void>((resolve) => server.once("listening", resolve)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
  after(async () => { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });

  it("creates a server-priced order with snapshots and a stock reservation", async () => {
    const state = harness();
    const app = express(); app.use(express.json()); app.use(createOrdersRouter({ dbClient: state.client, random: () => Buffer.alloc(12, 2), now: () => new Date("2026-12-26T12:00:00Z") }));
    const local = app.listen(0); await new Promise<void>((resolve) => local.once("listening", resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${(local.address() as AddressInfo).port}/alpha/orders`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ trackingToken: "a".repeat(64), customer: { name: "A Customer", email: "customer@example.com", shippingAddress: "One Example Street" }, items: [{ productId: P, quantity: 2, unitPrice: "0.01", total: "0.02" }] }) });
      const body = await response.json() as any;
      assert.equal(response.status, 201); assert.equal(body.data.total, "24.70"); assert.equal(body.data.paymentStatus, "UNPAID");
      assert.equal(state.items[0].unitPrice, "12.35"); assert.equal(state.reservations[0].quantity, 2); assert.equal(state.orders[0].status, "PENDING_PAYMENT");
      assert.equal(state.lockCount, 1, "checkout acquires its inventory serialization lock inside the transaction");
    } finally { await new Promise<void>((resolve) => local.close(() => resolve())); }
  });

  it("rejects invalid customer data, empty orders and malformed quantities", async () => {
    const run = async (body: any) => fetch(`${base}/alpha/orders`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await run({ trackingToken: "a".repeat(64), customer: {}, items: [{ productId: P, quantity: 1 }] })).status, 400);
    assert.equal((await run({ trackingToken: "a".repeat(64), customer: { name: "A", email: "a@b.co", shippingAddress: "Address" }, items: [] })).status, 400);
    assert.equal((await run({ trackingToken: "a".repeat(64), customer: { name: "A", email: "a@b.co", shippingAddress: "Address" }, items: [{ productId: P, quantity: 0 }] })).status, 400);
  });

  it("rejects disabled storefronts, unpublished and foreign workspace products, and insufficient stock", async () => {
    const run = async (opts: Parameters<typeof harness>[0], productId = P, quantity = 1) => {
      const app = express(); app.use(express.json()); app.use(createOrdersRouter({ dbClient: harness(opts).client })); const local = app.listen(0); await new Promise<void>((resolve) => local.once("listening", resolve));
      try { return await fetch(`http://127.0.0.1:${(local.address() as AddressInfo).port}/alpha/orders`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ trackingToken: crypto.randomUUID().replaceAll("-", ""), customer: { name: "A", email: "a@b.co", shippingAddress: "Address" }, items: [{ productId, quantity }] }) }); }
      finally { await new Promise<void>((resolve) => local.close(() => resolve())); }
    };
    assert.equal((await run({ enabled: false })).status, 404);
    assert.equal((await run({ published: false })).status, 400);
    assert.equal((await run({ stock: 1 }, P, 2)).status, 409);
    assert.equal((await run({}, "20000000-0000-4000-8000-000000000099")).status, 400);
  });

  it("returns the same order for an identical idempotent retry and rejects token reuse for different details", async () => {
    const state = harness(); const app = express(); app.use(express.json()); app.use(createOrdersRouter({ dbClient: state.client, random: () => Buffer.alloc(12, 3) }));
    const local = app.listen(0); await new Promise<void>((resolve) => local.once("listening", resolve));
    try {
      const url = `http://127.0.0.1:${(local.address() as AddressInfo).port}/alpha/orders`;
      const payload = { trackingToken: "b".repeat(64), customer: { name: "A Customer", email: "customer@example.com", shippingAddress: "One Example Street" }, items: [{ productId: P, quantity: 1 }] };
      const post = (body: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const first = await post(payload); const firstBody = await first.json() as any;
      const replay = await post(payload); const replayBody = await replay.json() as any;
      assert.equal(first.status, 201); assert.equal(replay.status, 200); assert.equal(replayBody.data.orderNumber, firstBody.data.orderNumber); assert.equal(state.orders.length, 1);
      assert.equal((await post({ ...payload, customer: { ...payload.customer, name: "Changed name" } })).status, 409);
    } finally { await new Promise<void>((resolve) => local.close(() => resolve())); }
  });

  it("requires both order number and the secret tracking token and omits customer details", async () => {
    const state = harness(); const app = express(); app.use(express.json()); app.use(createOrdersRouter({ dbClient: state.client }));
    const local = app.listen(0); await new Promise<void>((resolve) => local.once("listening", resolve));
    try {
      const baseUrl = `http://127.0.0.1:${(local.address() as AddressInfo).port}`;
      const checkout = await fetch(`${baseUrl}/alpha/orders`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ trackingToken: "c".repeat(64), customer: { name: "A Customer", email: "customer@example.com", shippingAddress: "One Example Street" }, items: [{ productId: P, quantity: 1 }] }) });
      const confirmation = await checkout.json() as any;
      const tracked = await fetch(`${baseUrl}/alpha/orders/track`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orderNumber: confirmation.data.orderNumber, trackingToken: "c".repeat(64) }) });
      const body = await tracked.json() as any;
      assert.equal(tracked.status, 200); assert.equal(body.data.items[0].productName, "Mug"); assert.equal("customerEmail" in body.data, false);
      assert.equal((await fetch(`${baseUrl}/alpha/orders/track`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orderNumber: confirmation.data.orderNumber, trackingToken: "d".repeat(64) }) })).status, 404);
    } finally { await new Promise<void>((resolve) => local.close(() => resolve())); }
  });

  it("scopes admin order reads to the selected workspace and blocks unauthorized status changes", async () => {
    const state = harness();
    state.orders.push({ id: "40000000-0000-4000-8000-000000000001", workspaceId: "00000000-0000-4000-8000-000000000002", orderNumber: "STK-OTHER", status: "PENDING_PAYMENT", paymentStatus: "UNPAID", createdAt: new Date(), updatedAt: new Date(), trackingTokenHash: "hidden", checkoutPayloadHash: "hidden", customerName: "Customer", customerEmail: "customer@example.com", customerPhone: null, shippingAddress: "Address", subtotal: "1.00", shippingFee: "0.00", total: "1.00", reservationExpiresAt: null });
    const app = express(); app.use(express.json());
    app.use((req, _res, next) => { req.workspaceId = W; req.workspaceRole = "Viewer"; next(); });
    app.use(createOrdersRouter({ dbClient: state.client }));
    const local = app.listen(0); await new Promise<void>((resolve) => local.once("listening", resolve));
    try {
      const baseUrl = `http://127.0.0.1:${(local.address() as AddressInfo).port}`;
      assert.equal((await fetch(`${baseUrl}/orders/40000000-0000-4000-8000-000000000001`)).status, 404);
      assert.equal((await fetch(`${baseUrl}/orders/40000000-0000-4000-8000-000000000001/status`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "CANCELLED" }) })).status, 403);
    } finally { await new Promise<void>((resolve) => local.close(() => resolve())); }
  });

  it("rejects invalid order state transitions, including unpaid processing", async () => {
    const state = harness();
    state.orders.push({ id: "40000000-0000-4000-8000-000000000002", workspaceId: W, orderNumber: "STK-PENDING", status: "PENDING_PAYMENT", paymentStatus: "UNPAID", createdAt: new Date(), updatedAt: new Date(), trackingTokenHash: "hidden", checkoutPayloadHash: "hidden", customerName: "Customer", customerEmail: "customer@example.com", customerPhone: null, shippingAddress: "Address", subtotal: "1.00", shippingFee: "0.00", total: "1.00", reservationExpiresAt: null });
    const app = express(); app.use(express.json());
    app.use((req, _res, next) => { req.workspaceId = W; req.workspaceRole = "Owner"; next(); }); app.use(createOrdersRouter({ dbClient: state.client }));
    const local = app.listen(0); await new Promise<void>((resolve) => local.once("listening", resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${(local.address() as AddressInfo).port}/orders/40000000-0000-4000-8000-000000000002/status`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "PROCESSING" }) });
      assert.equal(response.status, 409);
    } finally { await new Promise<void>((resolve) => local.close(() => resolve())); }
  });

  it("records only demo status, prevents duplicate submissions, and supports deterministic failure and cancellation retries", async () => {
    const state = harness(); const app = express(); app.use(express.json()); app.use(createOrdersRouter({ dbClient: state.client, random: () => Buffer.alloc(8, 4) }));
    const local = app.listen(0); await new Promise<void>((resolve) => local.once("listening", resolve));
    try {
      const baseUrl = `http://127.0.0.1:${(local.address() as AddressInfo).port}`;
      const checkout = await fetch(`${baseUrl}/alpha/orders`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ trackingToken: "e".repeat(64), customer: { name: "A Customer", email: "customer@example.com", shippingAddress: "One Example Street" }, items: [{ productId: P, quantity: 1 }] }) });
      const created = await checkout.json() as any;
      const pay = (idempotencyKey: string, scenario: string, paymentMethod = "CARD") => fetch(`${baseUrl}/alpha/orders/demo-payment`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orderNumber: created.data.orderNumber, trackingToken: "e".repeat(64), idempotencyKey, paymentMethod, scenario }) });
      const failed = await pay("f".repeat(64), "failure"); const failedBody = await failed.json() as any;
      assert.equal(failedBody.data.paymentStatus, "DEMO_FAILED"); assert.equal(failedBody.data.isDemo, true); assert.equal(state.orders[0].status, "PENDING_PAYMENT");
      assert.equal((await pay("f".repeat(64), "failure")).status, 200); assert.equal(state.attempts.length, 1);
      const cancelled = await pay("g".repeat(64), "cancelled", "EWALLET"); assert.equal((await cancelled.json() as any).data.paymentStatus, "DEMO_CANCELLED");
      const success = await pay("h".repeat(64), "success", "FPX_ONLINE_BANKING"); const successBody = await success.json() as any;
      assert.equal(successBody.data.paymentStatus, "DEMO_SUCCESS"); assert.match(successBody.data.transactionReference, /^DEMO-/);
      assert.equal(state.orders[0].paymentStatus, "DEMO_SUCCESS"); assert.notEqual(state.orders[0].paymentStatus, "PAID"); assert.equal(state.orders[0].status, "PENDING_PAYMENT");
      assert.equal(state.attempts.length, 3);
      assert.equal((await pay("i".repeat(64), "success")).status, 409);
    } finally { await new Promise<void>((resolve) => local.close(() => resolve())); }
  });

  it("blocks demo payment lookup across workspaces and rejects unlisted methods or scenarios", async () => {
    const state = harness();
    state.orders.push({ id: "40000000-0000-4000-8000-000000000003", workspaceId: "00000000-0000-4000-8000-000000000002", orderNumber: "STK-FOREIGN", trackingTokenHash: createHash("sha256").update("x".repeat(64)).digest("hex"), checkoutPayloadHash: "y", status: "PENDING_PAYMENT", paymentStatus: "UNPAID", total: "3.00", createdAt: new Date() });
    const app = express(); app.use(express.json()); app.use(createOrdersRouter({ dbClient: state.client }));
    const local = app.listen(0); await new Promise<void>((resolve) => local.once("listening", resolve));
    try {
      const url = `http://127.0.0.1:${(local.address() as AddressInfo).port}/alpha/orders/demo-payment`;
      const send = (input: Record<string, unknown>) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
      const valid = { orderNumber: "STK-FOREIGN", trackingToken: "x".repeat(64), idempotencyKey: "j".repeat(64), paymentMethod: "CARD", scenario: "success" };
      assert.equal((await send(valid)).status, 404);
      assert.equal((await send({ ...valid, paymentMethod: "REAL_BANK" })).status, 400);
      assert.equal((await send({ ...valid, scenario: "provider-callback" })).status, 400);
    } finally { await new Promise<void>((resolve) => local.close(() => resolve())); }
  });
});
