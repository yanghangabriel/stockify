import { Router } from "express";
import { db } from "../prisma/db.js";
import { logFailure } from "../services/logger.js";
import { auditActivity } from "../services/activity.js";

const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PREFERENCE_KEYS = ["lowStockAlerts", "outOfStockAlerts", "purchaseOrderUpdates", "inventoryMovements"] as const;

router.get("/", async (req, res) => {
  try {
    const rows = await db.orm.public.Notification.where({ workspaceId: req.workspaceId!, userId: req.authUser!.id }).all();
    rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    res.json({ success: true, data: { notifications: rows, unreadCount: rows.filter((row) => !row.readAt).length } });
  } catch (error) { logFailure("Failed to load notifications", error); res.status(500).json({ success: false, message: "Could not load notifications" }); }
});

router.post("/read-all", async (req, res) => {
  try {
    const unread = await db.orm.public.Notification.where({ workspaceId: req.workspaceId!, userId: req.authUser!.id, readAt: null }).all();
    await db.transaction(async (tx) => {
      for (const notification of unread) await tx.orm.public.Notification.where({ id: notification.id, workspaceId: req.workspaceId!, userId: req.authUser!.id, readAt: null }).update({ readAt: new Date() });
    });
    res.json({ success: true, data: { updated: unread.length } });
  } catch (error) { logFailure("Failed to mark notifications read", error); res.status(500).json({ success: false, message: "Could not mark notifications as read" }); }
});

router.post("/:id/read", async (req, res) => {
  if (!UUID.test(req.params.id)) { res.status(400).json({ success: false, message: "Invalid notification ID" }); return; }
  try {
    const notification = await db.orm.public.Notification.where({ id: req.params.id, workspaceId: req.workspaceId!, userId: req.authUser!.id }).update({ readAt: new Date() });
    if (!notification) { res.status(404).json({ success: false, message: "Notification not found" }); return; }
    res.json({ success: true, data: notification });
  } catch (error) { logFailure("Failed to mark notification read", error); res.status(500).json({ success: false, message: "Could not update the notification" }); }
});

router.delete("/:id", async (req, res) => {
  if (!UUID.test(req.params.id)) { res.status(400).json({ success: false, message: "Invalid notification ID" }); return; }
  try {
    const deleted = await db.orm.public.Notification.where({ id: req.params.id, workspaceId: req.workspaceId!, userId: req.authUser!.id }).delete();
    if (!deleted) { res.status(404).json({ success: false, message: "Notification not found" }); return; }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) { logFailure("Failed to dismiss notification", error); res.status(500).json({ success: false, message: "Could not dismiss the notification" }); }
});

router.get("/preferences", async (req, res) => {
  try {
    let preferences = await db.orm.public.NotificationPreference.first({ workspaceId: req.workspaceId!, userId: req.authUser!.id });
    if (!preferences) {
      try { preferences = await db.orm.public.NotificationPreference.create({ workspaceId: req.workspaceId!, userId: req.authUser!.id }); }
      catch { preferences = await db.orm.public.NotificationPreference.first({ workspaceId: req.workspaceId!, userId: req.authUser!.id }); }
    }
    if (!preferences) { res.status(500).json({ success: false, message: "Could not load notification preferences" }); return; }
    res.json({ success: true, data: preferences });
  } catch (error) { logFailure("Failed to load notification preferences", error); res.status(500).json({ success: false, message: "Could not load notification preferences" }); }
});

router.put("/preferences", async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (PREFERENCE_KEYS.some((key) => typeof body[key] !== "boolean")) {
    res.status(400).json({ success: false, message: "Choose a true or false value for each notification preference" }); return;
  }
  try {
    let preferences = await db.orm.public.NotificationPreference.first({ workspaceId: req.workspaceId!, userId: req.authUser!.id });
    if (preferences) preferences = await db.orm.public.NotificationPreference.where({ id: preferences.id }).update(Object.fromEntries(PREFERENCE_KEYS.map((key) => [key, body[key]])) as never);
    else preferences = await db.orm.public.NotificationPreference.create({
      workspaceId: req.workspaceId!, userId: req.authUser!.id,
      lowStockAlerts: body.lowStockAlerts as boolean, outOfStockAlerts: body.outOfStockAlerts as boolean,
      purchaseOrderUpdates: body.purchaseOrderUpdates as boolean, inventoryMovements: body.inventoryMovements as boolean,
    });
    if (!preferences) { res.status(404).json({ success: false, message: "Notification preferences were not found" }); return; }
    await auditActivity(req, { action: "Updated", module: "Notification Preferences", recordId: preferences.id, description: "Updated notification delivery preferences" });
    res.json({ success: true, data: preferences });
  } catch (error) { logFailure("Failed to save notification preferences", error); res.status(500).json({ success: false, message: "Could not save notification preferences" }); }
});

export default router;
