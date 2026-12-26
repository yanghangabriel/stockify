import "dotenv/config";
import { randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import productsRouter from "./routes/products.js";
import productImagesRouter from "./routes/productImages.js";
import categoriesRouter from "./routes/categories.js";
import inventoryRouter from "./routes/inventory.js";
import warehousesRouter from "./routes/warehouses.js";
import analyticsRouter from "./routes/analytics.js";
import suppliersRouter from "./routes/suppliers.js";
import purchaseOrdersRouter from "./routes/purchaseOrders.js";
import workspacesRouter from "./routes/workspaces.js";
import { requireAuth, requireWorkspace } from "./middleware/auth.js";
import notificationsRouter from "./routes/notifications.js";
import auditLogsRouter from "./routes/auditLogs.js";
import storefrontRouter from "./routes/storefront.js";
import ordersRouter from "./routes/orders.js";
import { db } from "./prisma/db.js";

const allowedOrigins = new Set(
  (process.env.CORS_ORIGINS ?? "http://localhost:5173")
    .split(",").map((origin) => origin.trim()).filter(Boolean),
);

const securityHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (process.env.NODE_ENV === "production") res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  next();
};

const cors: RequestHandler = (req, res, next) => {
  const origin = req.get("origin");
  if (origin && !allowedOrigins.has(origin)) {
    res.status(403).json({ success: false, message: "Origin is not allowed" });
    return;
  }
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Workspace-Id");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  }
  if (req.method === "OPTIONS") { res.sendStatus(204); return; }
  next();
};

// A bounded, per-process fallback limiter. For multi-instance deployments,
// replace the store with a shared Redis-backed limiter before scaling out.
const rateBuckets = new Map<string, { start: number; count: number }>();
const rateLimit: RequestHandler = (req, res, next) => {
  if (req.path === "/health") { next(); return; }
  const now = Date.now();
  const key = req.ip || "unknown";
  let bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.start >= 60_000) bucket = { start: now, count: 0 };
  bucket.count += 1;
  rateBuckets.set(key, bucket);
  if (rateBuckets.size > 10_000) {
    for (const [ip, value] of rateBuckets) if (now - value.start >= 60_000) rateBuckets.delete(ip);
  }
  res.setHeader("RateLimit-Limit", "240");
  res.setHeader("RateLimit-Remaining", String(Math.max(0, 240 - bucket.count)));
  if (bucket.count > 240) {
    res.setHeader("Retry-After", "60");
    res.status(429).json({ success: false, message: "Too many requests. Please try again shortly." });
    return;
  }
  next();
};

const requestLog: RequestHandler = (req, res, next) => {
  const requestId = randomUUID();
  const started = Date.now();
  res.setHeader("X-Request-Id", requestId);
  res.on("finish", () => {
    // Do not log query strings, headers, bodies, tokens, or user supplied data.
    console.info(JSON.stringify({ requestId, method: req.method, path: req.path, status: res.statusCode, durationMs: Date.now() - started }));
  });
  next();
};

const errors: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  const err = error as { status?: number; type?: string };
  const status = err.status === 413 || err.type === "entity.too.large" ? 413
    : err.status === 400 || err.type === "entity.parse.failed" ? 400 : 500;
  if (status === 500) console.error("Unhandled API error");
  res.status(status).json({ success: false, message: status === 413 ? "Request body is too large" : status === 400 ? "Request body is invalid JSON" : "An unexpected server error occurred" });
};

export const app = express();
app.disable("x-powered-by");
if (process.env.TRUST_PROXY === "true") app.set("trust proxy", 1);
app.use(securityHeaders);
app.use(cors);
app.use(requestLog);
app.use(rateLimit);
app.use(express.json({ limit: "1mb", strict: true }));

app.get("/api/health", (_req, res) => {
  res.status(200).json({ status: "ok", message: "Stockify API is running", timestamp: new Date().toISOString() });
});

app.get("/api/health/ready", async (_req, res) => {
  try {
    // Read-only query: distinguishes a running process from an API that can reach PostgreSQL.
    await db.orm.public.Workspace.first({ id: "00000000-0000-0000-0000-000000000000" });
    res.status(200).json({ status: "ok", database: "ok", timestamp: new Date().toISOString() });
  } catch {
    res.status(503).json({ status: "unavailable", database: "unavailable" });
  }
});

// Public storefront routes are deliberately mounted before authenticated admin APIs.
app.use("/api/storefront", storefrontRouter);
app.use("/api/storefront", ordersRouter);
app.use("/api/workspaces", requireAuth, workspacesRouter);
app.use("/api", requireAuth, requireWorkspace);
app.use("/api", ordersRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/audit-logs", auditLogsRouter);
app.use("/api/products/:productId/images", productImagesRouter);
app.use("/api/products", productsRouter);
app.use("/api/categories", categoriesRouter);
app.use("/api/inventory", inventoryRouter);
app.use("/api/warehouses", warehousesRouter);
app.use("/api/analytics", analyticsRouter);
app.use("/api/suppliers", suppliersRouter);
app.use("/api/purchase-orders", purchaseOrdersRouter);

app.use((_req, res) => res.status(404).json({ success: false, message: "API route not found" }));
app.use(errors);

const port = Number(process.env.PORT ?? 3000);
if (process.env.NODE_ENV !== "test") {
  const server = app.listen(port, "0.0.0.0", () => console.info(`Stockify API listening on port ${port}`));
  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`Stockify API shutting down (${signal})`);
    server.close((error) => {
      if (error) console.error("HTTP server shutdown failed");
      void db.close().finally(() => { process.exitCode = error ? 1 : 0; });
    });
  };
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
}
