import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { activateInitialOwner, getWorkspaces, type Workspace } from "../services/productService";
import { setActiveWorkspaceId } from "./supabase";
import { useAuth } from "./AuthContext";

type WorkspaceContextValue = {
  workspaces: Workspace[]; current: Workspace | null; loading: boolean; error: string;
  selectWorkspace: (id: string) => void; refresh: () => Promise<void>;
};
const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [current, setCurrent] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const list = await getWorkspaces();
      const storedId = localStorage.getItem(`stockify.workspace.${user?.id ?? ""}`);
      const selected = list.find((workspace) => workspace.id === storedId) ?? list[0] ?? null;
      setActiveWorkspaceId(selected?.id ?? null);
      setWorkspaces(list); setCurrent(selected);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load workspaces"); }
    finally { setLoading(false); }
  }, [user?.id]);
  useEffect(() => { void refresh(); }, [refresh]);
  const selectWorkspace = useCallback((id: string) => {
    const selected = workspaces.find((workspace) => workspace.id === id) ?? null;
    setActiveWorkspaceId(selected?.id ?? null); setCurrent(selected);
    if (selected && user) localStorage.setItem(`stockify.workspace.${user.id}`, selected.id);
  }, [workspaces, user]);
  const value = useMemo(() => ({ workspaces, current, loading, error, selectWorkspace, refresh }), [workspaces, current, loading, error, selectWorkspace, refresh]);
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return context;
}

export function WorkspaceSetup() {
  const { refresh, error: loadError } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError("");
    try { await activateInitialOwner(); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not activate the initial Owner account"); }
    finally { setBusy(false); }
  };
  return <main className="auth-screen"><section className="auth-card"><div className="auth-brand"><span className="brand-icon">S</span><span>STOCKIFY</span></div><p className="eyebrow">WORKSPACE SETUP</p><h1>Activate the first Owner</h1><p className="auth-subtitle">This one-time setup is available only to the verified Supabase account configured as the initial Owner by the server administrator. The server selects or creates the workspace; this page cannot choose a role or claim workspace ownership.</p>
    {(error || loadError) && <p className="auth-error" role="alert">{error || loadError}</p>}
    <form className="auth-form" onSubmit={submit}><button className="primary-button auth-submit" disabled={busy}>{busy ? "Activating…" : "Activate Owner account"}</button></form></section></main>;
}
