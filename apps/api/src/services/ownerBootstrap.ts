import type { AuthenticatedUser } from "../middleware/auth.js";

export function isConfiguredInitialOwner(
  user: AuthenticatedUser | undefined,
  configuredEmail: string | undefined,
): boolean {
  const expected = configuredEmail?.trim().toLowerCase();
  return Boolean(
    user?.emailVerified && user.email && expected &&
    user.email.trim().toLowerCase() === expected,
  );
}

export type WorkspaceTarget =
  | { kind: "create" }
  | { kind: "existing"; id: string }
  | { kind: "error"; message: string };

export function selectBootstrapWorkspace(
  existingWorkspaceIds: string[],
  configuredWorkspaceId: string | undefined,
): WorkspaceTarget {
  const configuredId = configuredWorkspaceId?.trim();
  if (configuredId) {
    return existingWorkspaceIds.includes(configuredId)
      ? { kind: "existing", id: configuredId }
      : { kind: "error", message: "The configured initial workspace was not found; no changes were made" };
  }
  if (existingWorkspaceIds.length === 0) return { kind: "create" };
  if (existingWorkspaceIds.length === 1) return { kind: "existing", id: existingWorkspaceIds[0] };
  return { kind: "error", message: "More than one workspace exists. Configure STOCKIFY_INITIAL_WORKSPACE_ID to choose the intended workspace; no changes were made" };
}
