import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { isStaticAdminDemo, supabase, supabaseConfigured } from "./supabase";

type AuthContextValue = { session: Session | null; user: User | null; loading: boolean; recovery: boolean; signOut: () => Promise<void> };
const AuthContext = createContext<AuthContextValue | null>(null);

const DEMO_USER = {
  id: "demo-user",
  email: "demo.admin@stockify.test",
  user_metadata: { full_name: "NovaStore Demo Admin" },
} as unknown as User;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => (
    isStaticAdminDemo ? ({ user: DEMO_USER } as Session) : null
  ));
  const [loading, setLoading] = useState(supabaseConfigured && !isStaticAdminDemo);
  const [recovery, setRecovery] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    let mounted = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) console.error("Unable to restore the Supabase session:", error.message);
      setSession(data.session);
      setLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      if (event === "SIGNED_OUT") { setRecovery(false); }
      setLoading(false);
    });
    return () => { mounted = false; subscription.unsubscribe(); };
  }, []);
  const value = useMemo<AuthContextValue>(() => ({
    session, user: session?.user ?? null, loading, recovery,
    signOut: async () => {
      if (isStaticAdminDemo) return;
      if (supabase) { const { error } = await supabase.auth.signOut(); if (error) throw error; }
    },
  }), [session, loading, recovery]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
