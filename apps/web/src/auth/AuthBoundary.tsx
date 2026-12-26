import { useEffect, useState, type ReactNode } from "react";
import { acceptWorkspaceInvitation } from "../services/productService";
import { AuthProvider, useAuth } from "./AuthContext";
import { AuthenticationPage, type AuthMode } from "./AuthScreens";
import { WorkspaceProvider, WorkspaceSetup, useWorkspace } from "./WorkspaceContext";
import { isStaticAdminDemo, supabaseConfigured } from "./supabase";

const basePath = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");

function relativePath(): string {
  const path = window.location.pathname;
  return basePath && path.startsWith(basePath) ? (path.slice(basePath.length) || "/") : path;
}

function modeFromPath(): AuthMode {
  const p = relativePath();
  if (p === "/register") return "register";
  if (p === "/forgot-password") return "forgot";
  if (p === "/reset-password") return "reset";
  return "login";
}
function authPath(mode: AuthMode) {
  const sub = mode === "login" ? "/login" : mode === "register" ? "/register" : mode === "forgot" ? "/forgot-password" : "/reset-password";
  return `${basePath}${sub}`;
}

function WorkspaceReady({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const workspace = useWorkspace();
  const [inviteResult, setInviteResult] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const token = new URLSearchParams(window.location.search).get("invite");
  useEffect(() => {
    if (!session || !token || inviteBusy || inviteResult) return;
    setInviteBusy(true);
    acceptWorkspaceInvitation(token).then(async () => {
      window.history.replaceState({}, "", window.location.pathname);
      setInviteResult("Invitation accepted"); await workspace.refresh();
    }).catch((cause) => setInviteResult(cause instanceof Error ? cause.message : "Could not accept this invitation"))
      .finally(() => setInviteBusy(false));
  }, [session, token, inviteBusy, inviteResult, workspace]);
  if (inviteBusy) return <main className="auth-screen"><section className="auth-card">Joining the workspace…</section></main>;
  if (token && inviteResult && inviteResult !== "Invitation accepted") return <main className="auth-screen"><section className="auth-card"><h1>Could not join workspace</h1><p className="auth-error" role="alert">{inviteResult}</p><button className="secondary-button" onClick={() => { window.history.replaceState({}, "", window.location.pathname); void workspace.refresh(); }}>Continue to my workspace</button></section></main>;
  if (workspace.loading) return <main className="auth-screen"><section className="auth-card">Loading your workspace…</section></main>;
  if (workspace.error) return <main className="auth-screen"><section className="auth-card"><h1>Workspace unavailable</h1><p className="auth-error" role="alert">{workspace.error}</p><button className="primary-button" onClick={() => void workspace.refresh()}>Try again</button></section></main>;
  if (!workspace.current) return <WorkspaceSetup />;
  return <>{children}</>;
}

function AuthContent({ children }: { children: ReactNode }) {
  const { session, loading, recovery } = useAuth();
  const [mode, setMode] = useState<AuthMode>(modeFromPath);
  const changeMode = (next: AuthMode) => { window.history.pushState({}, "", authPath(next)); setMode(next); };
  useEffect(() => {
    const onPopState = () => setMode(modeFromPath());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  if (loading) return <main className="auth-screen"><section className="auth-card">Restoring your session…</section></main>;
  if (!isStaticAdminDemo && (!supabaseConfigured || !session)) return <AuthenticationPage initialMode={mode} onModeChange={changeMode} />;
  if (recovery || mode === "reset") return <AuthenticationPage initialMode="reset" onModeChange={changeMode} />;
  return <WorkspaceProvider><WorkspaceReady>{children}</WorkspaceReady></WorkspaceProvider>;
}

export function AuthBoundary({ children }: { children: ReactNode }) {
  return <AuthProvider><AuthContent>{children}</AuthContent></AuthProvider>;
}
