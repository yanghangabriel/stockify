import { Router } from "express";
import { db } from "../prisma/db.js";
import { logFailure } from "../services/logger.js";

const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PAGE_SIZE = 100;

router.get("/", async (req, res) => {
  const page = Number(req.query.page ?? 1);
  const pageSize = Number(req.query.pageSize ?? 25);
  const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
  const userId = typeof req.query.userId === "string" && req.query.userId ? req.query.userId : "";
  const module = typeof req.query.module === "string" ? req.query.module.trim() : "";
  const action = typeof req.query.action === "string" ? req.query.action.trim() : "";
  const fromRaw = typeof req.query.from === "string" ? req.query.from : "";
  const toRaw = typeof req.query.to === "string" ? req.query.to : "";
  const from = fromRaw ? new Date(fromRaw) : null;
  const to = toRaw ? new Date(toRaw) : null;
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(toRaw)) to.setUTCHours(23, 59, 59, 999);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    res.status(400).json({ success: false, message: "Page must be positive and page size must be between 1 and 100" }); return;
  }
  if (search.length > 200 || module.length > 80 || action.length > 80) { res.status(400).json({ success: false, message: "Search and filter values are too long" }); return; }
  if (userId && !UUID.test(userId)) { res.status(400).json({ success: false, message: "Invalid user filter" }); return; }
  if (from && !Number.isFinite(from.getTime()) || to && !Number.isFinite(to.getTime()) || from && to && from > to) {
    res.status(400).json({ success: false, message: "Date range is invalid" }); return;
  }
  try {
    const all = await db.orm.public.AuditLog.where({ workspaceId: req.workspaceId! }).all();
    const filtered = all.filter((entry) => {
      if (userId && entry.userId !== userId) return false;
      if (module && entry.module !== module) return false;
      if (action && entry.action !== action) return false;
      const date = new Date(entry.createdAt);
      if (from && date < from) return false;
      if (to && date > to) return false;
      if (search && !`${entry.userEmail ?? ""} ${entry.userName ?? ""} ${entry.action} ${entry.module} ${entry.recordId} ${entry.description}`.toLowerCase().includes(search)) return false;
      return true;
    }).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const offset = (page - 1) * pageSize;
    res.json({ success: true, data: {
      entries: filtered.slice(offset, offset + pageSize), page, pageSize, total: filtered.length,
      pageCount: Math.max(1, Math.ceil(filtered.length / pageSize)),
      filters: {
        users: [...new Map(all.map((entry) => [entry.userId, { id: entry.userId, name: entry.userName, email: entry.userEmail }])).values()],
        modules: [...new Set(all.map((entry) => entry.module))].sort(),
        actions: [...new Set(all.map((entry) => entry.action))].sort(),
      },
    } });
  } catch (error) { logFailure("Failed to retrieve audit logs", error); res.status(500).json({ success: false, message: "Could not load audit logs" }); }
});

export default router;
