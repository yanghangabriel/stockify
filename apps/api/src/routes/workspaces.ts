import { createHash, randomBytes } from "node:crypto";
import { Router } from "express";
import { db } from "../prisma/db.js";
import { requireWorkspace, requireWorkspaceRole, type WorkspaceRole } from "../middleware/auth.js";
import { auditActivity, auditUserActivity } from "../services/activity.js";
import { logFailure } from "../services/logger.js";
import { isConfiguredInitialOwner, selectBootstrapWorkspace } from "../services/ownerBootstrap.js";
import { lookupSupabaseAuthUser } from "../services/supabaseAuthUser.js";

const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLES: WorkspaceRole[] = ["Owner", "Admin", "Staff", "Viewer"];
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const fail = (res: Parameters<Parameters<typeof router.get>[1]>[1], status: number, message: string) => res.status(status).json({ success: false, message });
function hasContractSignatureMismatch(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth++) {
    const item = current as { code?: string; cause?: unknown };
    if (item.code === "CONTRACT.SIGNATURE_MISMATCH") return true;
    current = item.cause;
  }
  return false;
}

router.post("/bootstrap-owner", async (req, res) => {
  if (Object.keys((req.body ?? {}) as Record<string, unknown>).length > 0) {
    fail(res, 400, "This bootstrap endpoint does not accept workspace or role claims"); return;
  }
  const configuredEmail = process.env.STOCKIFY_INITIAL_OWNER_EMAIL;
  if (!configuredEmail) { fail(res, 503, "Initial Owner bootstrap is not configured on the server"); return; }
  const accessToken = req.header("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken || !req.authUser) { fail(res, 401, "Sign in to continue"); return; }
  const authUser = await lookupSupabaseAuthUser(accessToken, req.authUser.id);
  if (authUser.kind === "unavailable") {
    fail(res, 503, "Could not verify your Supabase Auth user. Check the API's Supabase URL and publishable key, then try again."); return;
  }
  if (authUser.kind === "identity-mismatch") {
    fail(res, 401, "The signed-in identity could not be confirmed by Supabase Auth. Sign in again and retry."); return;
  }
  if (authUser.kind === "unconfirmed") {
    fail(res, 403, "Confirm the email address on your Supabase Auth account, then sign in again before Owner setup"); return;
  }
  if (authUser.email !== req.authUser.email) {
    fail(res, 401, "The signed-in identity could not be confirmed by Supabase Auth. Sign in again and retry."); return;
  }
  const ownerCandidate = { ...req.authUser, email: authUser.email, fullName: authUser.fullName, emailVerified: true };
  if (!isConfiguredInitialOwner(ownerCandidate, configuredEmail)) {
    fail(res, 403, "The signed-in email does not match the server-authorized initial Owner. Sign out and use the configured Supabase account."); return;
  }

  const configuredWorkspaceId = process.env.STOCKIFY_INITIAL_WORKSPACE_ID;
  if (configuredWorkspaceId && !UUID.test(configuredWorkspaceId.trim())) {
    fail(res, 503, "The server's initial workspace configuration is invalid"); return;
  }
  const configuredWorkspaceName = process.env.STOCKIFY_INITIAL_WORKSPACE_NAME?.trim() || "Stockify Workspace";
  if (configuredWorkspaceName.length > 100) { fail(res, 503, "The server's initial workspace name is too long"); return; }

  try {
    const workspace = await db.transaction(async (tx) => {
      // Serialize bootstrap attempts across API instances without adding a table
      // or schema field. This short table lock also closes the empty-workspace race.
      await tx.execute(tx.raw.sql`LOCK TABLE "public"."Workspace" IN EXCLUSIVE MODE`.affectedCount().build());

      const existingOwner = await tx.orm.public.WorkspaceMembership.first({ role: "Owner" });
      if (existingOwner) throw Object.assign(new Error("BOOTSTRAP_ALREADY_USED"), { status: 409 });

      const workspaces = await tx.orm.public.Workspace.all();
      const target = selectBootstrapWorkspace(workspaces.map((item) => item.id), configuredWorkspaceId);
      if (target.kind === "error") throw Object.assign(new Error(target.message), { status: 409 });

      const selected = target.kind === "create"
        ? await tx.orm.public.Workspace.create({ name: configuredWorkspaceName, description: null })
        : workspaces.find((item) => item.id === target.id)!;
      const existingMembership = await tx.orm.public.WorkspaceMembership.first({ workspaceId: selected.id, userId: req.authUser!.id });
      if (existingMembership) {
        await tx.orm.public.WorkspaceMembership.where({ id: existingMembership.id }).update({ role: "Owner" });
      } else {
        await tx.orm.public.WorkspaceMembership.create({
          workspaceId: selected.id, userId: req.authUser!.id,
          email: ownerCandidate.email, fullName: ownerCandidate.fullName, role: "Owner",
        });
      }
      return selected;
    });

    await auditUserActivity(workspace.id, ownerCandidate, {
      action: "Initial Owner Activated", module: "Workspace", recordId: workspace.id,
      description: `Activated the initial Owner account for ${workspace.name}`,
    });
    res.status(201).json({ success: true, message: "Initial Owner activated", data: { ...workspace, role: "Owner" } });
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error && typeof error.status === "number" ? error.status : 500;
    if (status === 409) {
      const message = error instanceof Error ? error.message : "Initial Owner bootstrap has already been used";
      fail(res, status, message === "BOOTSTRAP_ALREADY_USED" ? "Initial Owner bootstrap has already been used" : message);
      return;
    }
    logFailure("Failed to activate initial Owner", error);
    fail(res, 500, "Could not activate the initial Owner account");
  }
});

router.get("/", async (req, res) => {
  try {
    const [memberships, workspaces] = await Promise.all([
      db.orm.public.WorkspaceMembership.where({ userId: req.authUser!.id }).all(),
      db.orm.public.Workspace.all(),
    ]);
    const data = memberships.flatMap((membership) => {
      const workspace = workspaces.find((item) => item.id === membership.workspaceId);
      return workspace ? [{ ...workspace, role: membership.role }] : [];
    });
    res.json({ success: true, data });
  } catch (error) {
    logFailure("Failed to list workspaces", error);
    if (hasContractSignatureMismatch(error)) {
      fail(res, 503, "The Stockify database schema is behind this API. Apply the pending migrations before loading workspaces.");
      return;
    }
    fail(res, 500, "Could not load your workspaces");
  }
});

router.post("/", requireWorkspace, requireWorkspaceRole("Owner"), async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description = typeof body.description === "string" && body.description.trim() ? body.description.trim() : null;
  if (!name || name.length > 100 || (description && description.length > 500)) { fail(res, 400, "Workspace name is required (100 characters maximum); description must be 500 characters or less"); return; }
  if (!req.authUser?.emailVerified) { fail(res, 403, "Verify your email before creating a workspace"); return; }
  try {
    const result = await db.transaction(async (tx) => {
      const workspace = await tx.orm.public.Workspace.create({ name, description });
      await tx.orm.public.WorkspaceMembership.create({ workspaceId: workspace.id, userId: req.authUser!.id, email: req.authUser!.email || null, fullName: req.authUser!.fullName, role: "Owner" });
      return workspace;
    });
    await auditUserActivity(result.id, req.authUser!, { action: "Created", module: "Workspace", recordId: result.id, description: `Created workspace ${result.name}` });
    res.status(201).json({ success: true, data: { ...result, role: "Owner" } });
  } catch (error) { logFailure("Failed to create workspace", error); fail(res, 500, "Could not create the workspace"); }
});

router.patch("/current", requireWorkspace, requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const current = await db.orm.public.Workspace.first({ id: req.workspaceId! });
  if (!current) { fail(res, 404, "Workspace not found"); return; }
  const name = body.name === undefined ? current.name : (typeof body.name === "string" ? body.name.trim() : "");
  const description = body.description === undefined ? current.description : (typeof body.description === "string" && body.description.trim() ? body.description.trim() : null);
  const storefrontSlug = body.storefrontSlug === undefined ? current.storefrontSlug : (typeof body.storefrontSlug === "string" && body.storefrontSlug.trim() ? body.storefrontSlug.trim().toLowerCase() : null);
  const storefrontEnabled = body.storefrontEnabled === undefined ? current.storefrontEnabled : body.storefrontEnabled;
  if (req.workspaceRole !== "Owner" && body.name !== undefined) { fail(res, 403, "Only a workspace owner can change the workspace name"); return; }
  if (!name || name.length > 100 || (description && description.length > 500)) { fail(res, 400, "Workspace name is required (100 characters maximum); description must be 500 characters or less"); return; }
  if (storefrontSlug !== null && (typeof storefrontSlug !== "string" || storefrontSlug.length > 63 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(storefrontSlug))) { fail(res, 400, "Storefront slug must use lowercase letters, numbers, and single hyphens (63 characters maximum)"); return; }
  if (typeof storefrontEnabled !== "boolean") { fail(res, 400, "Storefront enabled must be true or false"); return; }
  if (storefrontEnabled && !storefrontSlug) { fail(res, 400, "Set a storefront slug before enabling the storefront"); return; }
  try {
    const workspace = await db.orm.public.Workspace.where({ id: req.workspaceId! }).update({ name, description, storefrontSlug, storefrontEnabled });
    if (!workspace) { fail(res, 404, "Workspace not found"); return; }
    await auditActivity(req, { action: "Updated", module: "Workspace", recordId: workspace.id, description: `Updated workspace settings for ${workspace.name}` });
    res.json({ success: true, data: workspace });
  } catch (error) {
    logFailure("Failed to update workspace", error);
    if (error && typeof error === "object" && "code" in error && error.code === "23505") { fail(res, 409, "That storefront URL is already in use"); return; }
    fail(res, 500, "Could not update the workspace");
  }
});

router.patch("/profile", requireWorkspace, async (req, res) => {
  const fullName = (req.body as { fullName?: unknown } | undefined)?.fullName;
  if (typeof fullName !== "string" || fullName.trim().length < 2 || fullName.trim().length > 120) { fail(res, 400, "Full name must be between 2 and 120 characters"); return; }
  try {
    const current = await db.transaction(async (tx) => {
      const memberships = await tx.orm.public.WorkspaceMembership.where({ userId: req.authUser!.id }).all();
      const updated = await Promise.all(memberships.map((member) => tx.orm.public.WorkspaceMembership.where({ id: member.id }).update({ fullName: fullName.trim() })));
      return updated.find((member) => member?.workspaceId === req.workspaceId);
    });
    if (!current) { fail(res, 404, "Workspace membership not found"); return; }
    await auditActivity(req, { action: "Profile Updated", module: "Team", recordId: current.id, description: "Updated account full name" });
    res.json({ success: true, data: current });
  } catch (error) { logFailure("Failed to update member profile", error); fail(res, 500, "Could not save your workspace profile"); }
});

router.get("/members", requireWorkspace, async (req, res) => {
  try {
    const members = await db.orm.public.WorkspaceMembership.where({ workspaceId: req.workspaceId! }).all();
    const invitations = await db.orm.public.WorkspaceInvitation.where({ workspaceId: req.workspaceId! }).all();
    res.json({ success: true, data: { members, invitations: invitations.filter((invite) => !invite.acceptedAt && invite.expiresAt > new Date()) } });
  } catch (error) { logFailure("Failed to list workspace members", error); fail(res, 500, "Could not load workspace members"); }
});

router.post("/invitations", requireWorkspace, requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const role = body.role;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof role !== "string" || !ROLES.includes(role as WorkspaceRole) || role === "Owner" || (req.workspaceRole === "Admin" && role !== "Staff" && role !== "Viewer")) {
    fail(res, 400, "Enter a valid email and a role you are allowed to invite"); return;
  }
  try {
    const [members, invites] = await Promise.all([
      db.orm.public.WorkspaceMembership.where({ workspaceId: req.workspaceId! }).all(),
      db.orm.public.WorkspaceInvitation.where({ workspaceId: req.workspaceId! }).all(),
    ]);
    if (members.some((member) => member.email?.toLowerCase() === email) || invites.some((invite) => invite.email.toLowerCase() === email && !invite.acceptedAt && invite.expiresAt > new Date())) {
      fail(res, 409, "This person is already a member or has a pending invitation"); return;
    }
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const invitation = await db.orm.public.WorkspaceInvitation.create({
      workspaceId: req.workspaceId!, email, role, tokenHash: hashToken(token),
      invitedByUserId: req.authUser!.id, expiresAt,
    });
    await auditActivity(req, { action: "Invited", module: "Team", recordId: invitation.id, description: `Invited ${email} as ${role}` });
    const baseUrl = (process.env.STOCKIFY_WEB_URL || "http://localhost:5173").replace(/\/$/, "");
    res.status(201).json({ success: true, data: { invitation: { id: invitation.id, email: invitation.email, role: invitation.role, expiresAt: invitation.expiresAt }, inviteUrl: `${baseUrl}/?invite=${encodeURIComponent(token)}` } });
  } catch (error) { logFailure("Failed to create invitation", error); fail(res, 500, "Could not create the invitation"); }
});

router.post("/invitations/accept", async (req, res) => {
  const token = (req.body as { token?: unknown } | undefined)?.token;
  if (typeof token !== "string" || token.length < 32 || !req.authUser?.emailVerified || !req.authUser.email) { fail(res, 400, "A valid invite and verified email are required"); return; }
  try {
    const invite = await db.orm.public.WorkspaceInvitation.first({ tokenHash: hashToken(token) });
    if (!invite || invite.acceptedAt || invite.expiresAt <= new Date() || invite.email.toLowerCase() !== req.authUser.email) { fail(res, 400, "This invitation is invalid, expired, or addressed to another email"); return; }
    if (await db.orm.public.WorkspaceMembership.first({ workspaceId: invite.workspaceId, userId: req.authUser.id })) { fail(res, 409, "You already belong to this workspace"); return; }
    const membership = await db.transaction(async (tx) => {
      const current = await tx.orm.public.WorkspaceInvitation.first({ id: invite.id });
      if (!current || current.acceptedAt || current.expiresAt <= new Date() || current.email.toLowerCase() !== req.authUser!.email) throw new Error("INVITATION_ALREADY_USED");
      await tx.orm.public.WorkspaceInvitation.where({ id: current.id, acceptedAt: null }).update({ acceptedAt: new Date() });
      return tx.orm.public.WorkspaceMembership.create({
        workspaceId: current.workspaceId, userId: req.authUser!.id, email: req.authUser!.email, fullName: req.authUser!.fullName,
        role: current.role,
      });
    });
    await auditUserActivity(membership.workspaceId, req.authUser, { action: "Accepted Invitation", module: "Team", recordId: membership.id, description: `Joined workspace ${membership.workspaceId} as ${membership.role}` });
    res.status(201).json({ success: true, data: membership });
  } catch (error) {
    if (error instanceof Error && error.message === "INVITATION_ALREADY_USED") { fail(res, 409, "This invitation has already been used"); return; }
    logFailure("Failed to accept invitation", error); fail(res, 500, "Could not accept the invitation");
  }
});

router.patch("/members/:userId/role", requireWorkspace, requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const { userId } = req.params;
  const role = (req.body as { role?: unknown } | undefined)?.role;
  if (!UUID.test(userId) || typeof role !== "string" || !ROLES.includes(role as WorkspaceRole) || (req.workspaceRole === "Admin" && role !== "Staff" && role !== "Viewer")) { fail(res, 400, "Invalid member or role"); return; }
  if (userId === req.authUser!.id && (role !== "Owner" || req.workspaceRole !== "Owner")) { fail(res, 409, "You cannot remove your own owner access"); return; }
  try {
    const member = await db.orm.public.WorkspaceMembership.first({ workspaceId: req.workspaceId!, userId });
    if (!member) { fail(res, 404, "Workspace member not found"); return; }
    if (member.role === "Owner" && role !== "Owner") {
      const owners = (await db.orm.public.WorkspaceMembership.where({ workspaceId: req.workspaceId!, role: "Owner" }).all());
      if (owners.length <= 1) { fail(res, 409, "A workspace must keep at least one owner"); return; }
    }
    if (req.workspaceRole === "Admin" && member.role === "Owner") { fail(res, 403, "Admins cannot change an owner role"); return; }
    const updated = await db.orm.public.WorkspaceMembership.where({ id: member.id }).update({ role });
    await auditActivity(req, { action: "Role Changed", module: "Team", recordId: member.id, description: `Changed ${member.email ?? member.userId} from ${member.role} to ${role}` });
    res.json({ success: true, data: updated });
  } catch (error) { logFailure("Failed to update member role", error); fail(res, 500, "Could not update the member role"); }
});

router.delete("/members/:userId", requireWorkspace, requireWorkspaceRole("Owner", "Admin"), async (req, res) => {
  const { userId } = req.params;
  if (!UUID.test(userId)) { fail(res, 400, "Invalid member ID"); return; }
  if (userId === req.authUser!.id) { fail(res, 409, "You cannot remove yourself from your active workspace"); return; }
  try {
    const member = await db.orm.public.WorkspaceMembership.first({ workspaceId: req.workspaceId!, userId });
    if (!member) { fail(res, 404, "Workspace member not found"); return; }
    if (req.workspaceRole === "Admin" && (member.role === "Owner" || member.role === "Admin")) { fail(res, 403, "Admins can remove Staff and Viewer members only"); return; }
    if (member.role === "Owner") {
      const owners = await db.orm.public.WorkspaceMembership.where({ workspaceId: req.workspaceId!, role: "Owner" }).all();
      if (owners.length <= 1) { fail(res, 409, "A workspace must keep at least one owner"); return; }
    }
    await db.orm.public.WorkspaceMembership.where({ id: member.id }).delete();
    await auditActivity(req, { action: "Member Removed", module: "Team", recordId: member.id, description: `Removed ${member.email ?? member.userId} from the workspace` });
    res.json({ success: true, data: { removed: true } });
  } catch (error) { logFailure("Failed to remove workspace member", error); fail(res, 500, "Could not remove the workspace member"); }
});

export default router;
