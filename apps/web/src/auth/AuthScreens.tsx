import { Layers } from "lucide-react";
import { useState, type FormEvent, type ChangeEvent } from "react";
import { supabase, supabaseConfigured, supabaseConfigError } from "./supabase";
import { useAuth } from "./AuthContext";
import { updateWorkspaceProfile } from "../services/productService";
import "./auth.css";

export type AuthMode = "login" | "register" | "forgot" | "reset";

export function AuthenticationPage({ initialMode = "login", onModeChange }: { initialMode?: AuthMode; onModeChange: (mode: AuthMode) => void }) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const go = (next: AuthMode) => { setError(""); setMessage(""); setMode(next); onModeChange(next); };
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(""); setMessage("");
    if (!supabase) { setError("Supabase Auth is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY."); return; }
    if (mode === "register" && name.trim().length < 2) { setError("Enter your full name."); return; }
    if ((mode === "login" || mode === "register" || mode === "reset") && password.length < 8) { setError("Use a password with at least 8 characters."); return; }
    if (mode === "reset" && password !== confirmPassword) { setError("The passwords do not match."); return; }
    setBusy(true);
    try {
      if (mode === "register") {
        const { error: authError } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { full_name: name.trim() } } });
        if (authError) throw authError;
        setMessage("Registration started. Check your email to verify your account, then sign in.");
      } else if (mode === "login") {
        const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (authError) throw authError;
      } else if (mode === "forgot") {
        const redirectTo = `${window.location.origin}/reset-password`;
        const { error: authError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
        if (authError) throw authError;
        setMessage("If that email belongs to an account, a password reset link will arrive shortly.");
      } else {
        const { error: authError } = await supabase.auth.updateUser({ password });
        if (authError) throw authError;
        setMessage("Your password was updated. You can continue into Stockify.");
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The request could not be completed."); }
    finally { setBusy(false); }
  };

  const titles: Record<AuthMode, [string, string]> = {
    login: ["Welcome back", "Sign in to your Stockify workspace."],
    register: ["Create your account", "Use your Supabase Auth account to get started."],
    forgot: ["Reset your password", "We’ll send a secure reset link if the account exists."],
    reset: ["Choose a new password", "Set a new password for your account."],
  };
  return <main className="auth-screen"><section className="auth-card">
    <div className="auth-brand"><span className="brand-icon"><Layers size={22} /></span><span>Stockify</span></div>
    <p className="eyebrow">INVENTORY MANAGEMENT</p><h1>{titles[mode][0]}</h1><p className="auth-subtitle">{titles[mode][1]}</p>
    {!supabaseConfigured && <div className="auth-notice">{supabaseConfigError}</div>}
    <form className="auth-form" onSubmit={submit}>
      {mode === "register" && <label>Full name<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} /></label>}
      {(mode !== "reset") && <label>Email<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} /></label>}
      {(mode === "login" || mode === "register" || mode === "reset") && <label>{mode === "reset" ? "New password" : "Password"}<input type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} /></label>}
      {mode === "reset" && <label>Confirm new password<input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required minLength={8} /></label>}
      {error && <p className="auth-error" role="alert">{error}</p>}{message && <p className="auth-success" role="status">{message}</p>}
      <button className="primary-button auth-submit" disabled={busy || !supabaseConfigured}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : mode === "register" ? "Create account" : mode === "forgot" ? "Send reset link" : "Update password"}</button>
    </form>
    <div className="auth-links">
      {mode === "login" && <><button onClick={() => go("forgot")}>Forgot password?</button><span>New to Stockify? <button onClick={() => go("register")}>Create account</button></span></>}
      {mode === "register" && <span>Already registered? <button onClick={() => go("login")}>Sign in</button></span>}
      {(mode === "forgot" || mode === "reset") && <button onClick={() => go("login")}>Back to sign in</button>}
    </div>
  </section></main>;
}

export function ProfilePage() {
  const { user } = useAuth();
  const [fullName, setFullName] = useState(String(user?.user_metadata?.full_name ?? ""));
  const [email, setEmail] = useState(user?.email ?? "");
  const [password, setPassword] = useState("");
  const [avatarUrl, setAvatarUrl] = useState(String(user?.user_metadata?.avatar_url ?? ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault(); if (!supabase || !user) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: authError } = await supabase.auth.updateUser({ email: email.trim(), data: { full_name: fullName.trim() } });
      if (authError) throw authError;
      await updateWorkspaceProfile(fullName.trim());
      setNotice(email.trim() !== user.email ? "Profile saved. Confirm the email change using the message sent to your inbox." : "Profile saved.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update your profile"); }
    finally { setBusy(false); }
  };
  const changePassword = async (event: FormEvent) => {
    event.preventDefault(); if (!supabase) return;
    setBusy(true); setError(""); setNotice("");
    try { const { error: authError } = await supabase.auth.updateUser({ password }); if (authError) throw authError; setPassword(""); setNotice("Password updated."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update your password"); }
    finally { setBusy(false); }
  };
  const uploadAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file || !supabase || !user) return;
    if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) { setError("Choose an image smaller than 5 MB."); return; }
    const bucket = "avatars";
    setBusy(true); setError(""); setNotice("");
    try {
      const extension = file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "jpg";
      const path = `${user.id}/avatar.${extension}`;
      const { error: uploadError } = await supabase.storage.from(bucket).upload(path, file, { upsert: true, contentType: file.type });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from(bucket).getPublicUrl(path);
      const versionedUrl = `${data.publicUrl}?v=${Date.now()}`;
      const { error: profileError } = await supabase.auth.updateUser({ data: { avatar_url: versionedUrl } });
      if (profileError) throw profileError;
      setAvatarUrl(versionedUrl); setNotice("Profile picture updated.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not upload the profile picture"); }
    finally { setBusy(false); }
  };
  return <section className="panel phase8-panel"><div className="panel-header"><div><h2>Your profile</h2><p>Manage your Stockify account details</p></div></div>
    <div className="profile-avatar-row">{avatarUrl ? <img src={avatarUrl} alt="Profile" /> : <span>{(fullName || user?.email || "S").slice(0, 1).toUpperCase()}</span>}<label className="secondary-button upload-avatar">Upload picture<input type="file" accept="image/*" onChange={uploadAvatar} disabled={busy} /></label></div>
    <form className="phase8-form" onSubmit={saveProfile}><label>Full name<input value={fullName} onChange={(event) => setFullName(event.target.value)} required maxLength={120} /></label><label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} /></label><p className="auth-subtitle">Changing your email may require confirmation from both addresses.</p><button className="primary-button" disabled={busy}>Save profile</button></form>
    <form className="phase8-form password-change" onSubmit={changePassword}><h3>Change password</h3><label>New password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required /></label><button className="secondary-button" disabled={busy || password.length < 8}>Update password</button></form>
    {(error || notice) && <p className={error ? "auth-error" : "auth-success"} role={error ? "alert" : "status"}>{error || notice}</p>}
  </section>;
}
