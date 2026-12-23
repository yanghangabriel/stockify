export type AuthUserLookup =
  | { kind: "confirmed"; id: string; email: string; fullName: string | null }
  | { kind: "unconfirmed" }
  | { kind: "identity-mismatch" }
  | { kind: "unavailable" };

type AuthUserResponse = {
  id?: unknown;
  email?: unknown;
  email_confirmed_at?: unknown;
  user_metadata?: unknown;
};

/**
 * Reads the authoritative Supabase Auth user record using the already-verified
 * user's access token. The project publishable/anon key only identifies the
 * project; it cannot grant admin privileges or bypass RLS.
 */
export async function lookupSupabaseAuthUser(
  accessToken: string,
  expectedUserId: string,
  options: {
    supabaseUrl?: string;
    publishableKey?: string;
    fetcher?: typeof fetch;
  } = {},
): Promise<AuthUserLookup> {
  const supabaseUrl = (options.supabaseUrl ?? process.env.SUPABASE_URL)?.replace(/\/$/, "");
  const publishableKey = options.publishableKey
    ?? process.env.SUPABASE_PUBLISHABLE_KEY
    ?? process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !publishableKey) return { kind: "unavailable" };

  try {
    const response = await (options.fetcher ?? fetch)(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: publishableKey, Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return { kind: "unavailable" };

    const user = await response.json() as AuthUserResponse;
    if (typeof user.id !== "string" || user.id !== expectedUserId || typeof user.email !== "string") {
      return { kind: "identity-mismatch" };
    }
    if (typeof user.email_confirmed_at !== "string" || !Number.isFinite(Date.parse(user.email_confirmed_at))) {
      return { kind: "unconfirmed" };
    }
    const metadata = user.user_metadata && typeof user.user_metadata === "object"
      ? user.user_metadata as Record<string, unknown>
      : {};
    const name = typeof metadata.full_name === "string" ? metadata.full_name
      : typeof metadata.name === "string" ? metadata.name
      : null;

    return {
      kind: "confirmed",
      id: user.id,
      email: user.email.trim().toLowerCase(),
      fullName: name?.slice(0, 120) ?? null,
    };
  } catch {
    return { kind: "unavailable" };
  }
}
