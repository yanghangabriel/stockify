import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

function isProjectUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    const localHttp = parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname);
    return (parsed.protocol === "https:" || localHttp) && parsed.pathname === "/" && !parsed.search && !parsed.hash;
  } catch {
    return false;
  }
}

function isPublicSupabaseKey(value: string | undefined): boolean {
  if (!value || value.startsWith("sb_secret_")) return false;
  if (value.startsWith("sb_publishable_")) return true;
  // Legacy Supabase anon keys are JWTs with role=anon. Reject service-role JWTs.
  const payload = value.split(".")[1];
  if (!payload) return false;
  try {
    const decoded = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as { role?: unknown };
    return decoded.role === "anon";
  } catch {
    return false;
  }
}

export const supabaseConfigError = !url || !anonKey
  ? "Authentication setup is required. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (or VITE_SUPABASE_PUBLISHABLE_KEY)."
  : !isProjectUrl(url)
    ? "VITE_SUPABASE_URL must be the project URL, without /rest/v1/ or another path."
    : !isPublicSupabaseKey(anonKey)
      ? "Use a Supabase publishable/anon key in the frontend. Secret and service-role keys are not allowed."
      : "";

export const supabaseConfigured = !supabaseConfigError;
const rawApiBase = import.meta.env.VITE_API_BASE_URL?.trim();
export const isStaticAdminDemo = import.meta.env.VITE_DEMO_STATIC === "true" && !supabaseConfigured && !rawApiBase;
export const supabase = supabaseConfigured ? createClient(url!, anonKey!, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
}) : null;

let activeWorkspaceId: string | null = null;
export function setActiveWorkspaceId(id: string | null) { activeWorkspaceId = id; }
export function getActiveWorkspaceId() { return activeWorkspaceId; }
