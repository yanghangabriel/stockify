import type { Request } from "express";
import { db } from "../prisma/db.js";
import { logFailure } from "./logger.js";

export type NotificationKind = "LOW_STOCK" | "OUT_OF_STOCK" | "INVENTORY_MOVEMENT" | "PURCHASE_ORDER";
type PreferenceKey = "lowStockAlerts" | "outOfStockAlerts" | "purchaseOrderUpdates" | "inventoryMovements";
const preferenceFor: Record<NotificationKind, PreferenceKey> = {
  LOW_STOCK: "lowStockAlerts", OUT_OF_STOCK: "outOfStockAlerts",
  PURCHASE_ORDER: "purchaseOrderUpdates", INVENTORY_MOVEMENT: "inventoryMovements",
};

export async function notifyWorkspace(input: {
  workspaceId: string; kind: NotificationKind; title: string; message: string; link?: string | null;
}) {
  try { await db.transaction(async (tx) => {
    const [members, preferences] = await Promise.all([
      tx.orm.public.WorkspaceMembership.where({ workspaceId: input.workspaceId }).all(),
      tx.orm.public.NotificationPreference.where({ workspaceId: input.workspaceId }).all(),
    ]);
    const preferenceKey = preferenceFor[input.kind];
    for (const member of members) {
      const preferencesForMember = preferences.find((item) => item.userId === member.userId);
      if (preferencesForMember && !preferencesForMember[preferenceKey]) continue;
      await tx.orm.public.Notification.create({
        workspaceId: input.workspaceId, userId: member.userId, kind: input.kind,
        title: input.title.slice(0, 120), message: input.message.slice(0, 500), link: input.link ?? null,
      });
    }
  }); } catch (error) { logFailure("Failed to generate workspace notifications", error); }
}

export async function auditUserActivity(workspaceId: string, actor: NonNullable<Request["authUser"]>, input: {
  action: string; module: string; recordId: string; description: string;
}) {
  try {
    await db.orm.public.AuditLog.create({
      workspaceId, userId: actor.id,
      userEmail: actor.email || null, userName: actor.fullName,
      action: input.action.slice(0, 80), module: input.module.slice(0, 80),
      recordId: input.recordId.slice(0, 120), description: input.description.slice(0, 1000),
    });
  } catch (error) { logFailure("Failed to write audit log", error); }
}

export async function auditActivity(req: Request, input: {
  action: string; module: string; recordId: string; description: string;
}) {
  if (!req.workspaceId || !req.authUser) { logFailure("Skipped audit log without workspace context"); return; }
  await auditUserActivity(req.workspaceId, req.authUser, input);
}
