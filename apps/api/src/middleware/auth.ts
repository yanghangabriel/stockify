import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from "jose";
import { db } from "../prisma/db.js";
import { logFailure } from "../services/logger.js";

export type WorkspaceRole = "Owner" | "Admin" | "Staff" | "Viewer";
export type AuthenticatedUser = { id: string; email: string; emailVerified: boolean; fullName: string | null };

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
      workspaceId?: string;
      workspaceRole?: WorkspaceRole;
    }
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, "");
const jwks = supabaseUrl ? createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`)) : null;

function sendError(res: Response, status: number, message: string) {
  res.status(status).json({ success: false, message });
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authorization = req.header("authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) { sendError(res, 401, "Sign in to continue"); return; }
  if (!supabaseUrl || !jwks) { sendError(res, 503, "Supabase Auth is not configured on the API"); return; }
  try {
    const header = decodeProtectedHeader(token);
    const issuer = `${supabaseUrl}/auth/v1`;
    const legacySecret = process.env.SUPABASE_JWT_SECRET;
    const result = header.alg === "HS256" && legacySecret
      ? await jwtVerify(token, new TextEncoder().encode(legacySecret), { issuer, audience: "authenticated", algorithms: ["HS256"] })
      : await jwtVerify(token, jwks, { issuer, audience: "authenticated", algorithms: ["ES256", "RS256"] });
    const { payload } = result;
    if (typeof payload.sub !== "string" || !UUID.test(payload.sub)) { sendError(res, 401, "Invalid authentication token"); return; }
    req.authUser = {
      id: payload.sub,
      email: typeof payload.email === "string" ? payload.email.toLowerCase() : "",
      emailVerified: payload.email_verified === true,
      fullName: payload.user_metadata && typeof payload.user_metadata === "object" && typeof (payload.user_metadata as Record<string, unknown>).full_name === "string"
        ? String((payload.user_metadata as Record<string, unknown>).full_name).slice(0, 120)
        : null,
    };
    next();
  } catch {
    sendError(res, 401, "Your session is invalid or expired. Sign in again.");
  }
}

export async function requireWorkspace(req: Request, res: Response, next: NextFunction) {
  const workspaceId = req.header("x-workspace-id");
  if (!workspaceId || !UUID.test(workspaceId)) { sendError(res, 400, "Choose a workspace to continue"); return; }
  if (!req.authUser) { sendError(res, 401, "Sign in to continue"); return; }
  try {
    const membership = await db.orm.public.WorkspaceMembership.first({ workspaceId, userId: req.authUser.id });
    if (!membership) { sendError(res, 403, "You do not belong to this workspace"); return; }
    if (!["Owner", "Admin", "Staff", "Viewer"].includes(membership.role)) { sendError(res, 403, "Your workspace role is invalid"); return; }
    req.workspaceId = workspaceId;
    req.workspaceRole = membership.role as WorkspaceRole;
    next();
  } catch (error) {
    logFailure("Workspace membership check failed", error);
    sendError(res, 500, "Could not verify workspace access");
  }
}

export function requireWorkspaceRole(...roles: WorkspaceRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.workspaceRole || !roles.includes(req.workspaceRole)) { sendError(res, 403, "Your workspace role cannot perform this action"); return; }
    next();
  };
}
