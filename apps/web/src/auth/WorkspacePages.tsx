import { useEffect, useState, type FormEvent } from "react";
import {
  getWorkspaceMembers, inviteWorkspaceMember, removeWorkspaceMember, updateWorkspace, updateWorkspaceMemberRole,
  type WorkspaceInvitation, type WorkspaceMember,
} from "../services/productService";
import { useAuth } from "./AuthContext";
import { useWorkspace } from "./WorkspaceContext";

export function WorkspaceSettingsPage() {
  const { current, refresh } = useWorkspace();
  const [name, setName] = useState(current?.name ?? "");
  const [description, setDescription] = useState(current?.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => { setName(current?.name ?? ""); setDescription(current?.description ?? ""); }, [current]);
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try { await updateWorkspace({ name: name.trim(), description: description.trim() || null }); await refresh(); setNotice("Workspace details saved."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save workspace details"); }
    finally { setBusy(false); }
  };
  const canEdit = current?.role === "Owner";
  return <section className="panel phase8-panel"><div className="panel-header"><div><h2>Workspace settings</h2><p>Manage the current Stockify business workspace</p></div><span className="role-pill">{current?.role}</span></div>
    <form className="phase8-form" onSubmit={save}><label>Workspace name<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} disabled={!canEdit || busy} /></label><label>Details<input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={500} disabled={!canEdit || busy} /></label>{canEdit ? <button className="primary-button" disabled={busy}>Save workspace</button> : <p className="auth-subtitle">Only a workspace owner can change these details.</p>}</form>
    {(error || notice) && <p className={error ? "auth-error" : "auth-success"}>{error || notice}</p>}
  </section>;
}

export function TeamManagementPage() {
  const { current } = useWorkspace();
  const { user } = useAuth();
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [invitations, setInvitations] = useState<WorkspaceInvitation[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"Admin" | "Staff" | "Viewer">("Staff");
  const [inviteUrl, setInviteUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const allowed = current?.role === "Owner" || current?.role === "Admin";
  const refresh = async () => {
    setLoading(true); setError("");
    try { const result = await getWorkspaceMembers(); setMembers(result.members); setInvitations(result.invitations); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load team members"); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, [current?.id]);
  const invite = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setNotice(""); setInviteUrl("");
    try { const result = await inviteWorkspaceMember(email.trim(), role); setInviteUrl(result.inviteUrl); setEmail(""); setNotice("Invitation link created. Share it with the invited person within 7 days."); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not invite this person"); }
    finally { setBusy(false); }
  };
  const changeRole = async (member: WorkspaceMember, next: WorkspaceMember["role"]) => {
    setBusy(true); setError("");
    try { await updateWorkspaceMemberRole(member.userId, next); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not change member role"); }
    finally { setBusy(false); }
  };
  const remove = async (member: WorkspaceMember) => {
    if (!window.confirm(`Remove ${member.email || member.userId} from this workspace?`)) return;
    setBusy(true); setError("");
    try { await removeWorkspaceMember(member.userId); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not remove member"); }
    finally { setBusy(false); }
  };
  return <section className="panel phase8-panel"><div className="panel-header"><div><h2>Team management</h2><p>Invite teammates and manage workspace roles</p></div></div>
    {allowed && <form className="team-invite-form" onSubmit={invite}><label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} placeholder="teammate@company.com" /></label><label>Role<select value={role} onChange={(event) => setRole(event.target.value as typeof role)}><option value="Admin">Admin</option><option value="Staff">Staff</option><option value="Viewer">Viewer</option></select></label><button className="primary-button" disabled={busy}>Create invite link</button></form>}
    {inviteUrl && <div className="invite-link"><span>{inviteUrl}</span><button className="secondary-button" onClick={() => void navigator.clipboard.writeText(inviteUrl)}>Copy link</button></div>}
    {(error || notice) && <p className={error ? "auth-error" : "auth-success"} role={error ? "alert" : "status"}>{error || notice}</p>}
    <div className="table-wrapper"><table><thead><tr><th>MEMBER</th><th>ROLE</th><th>JOINED</th><th>Actions</th></tr></thead><tbody>{loading ? <tr><td colSpan={4}>Loading team…</td></tr> : members.length === 0 ? <tr><td colSpan={4}>No members found.</td></tr> : members.map((member) => <tr key={member.id}><td data-label="Member"><div><strong>{member.fullName || member.email || member.userId}</strong>{member.userId === user?.id && <small className="you-label">You</small>}<small>{member.email || member.userId}</small></div></td><td data-label="Role">{allowed && member.userId !== user?.id && member.role !== "Owner" ? <select aria-label={`Role for ${member.email || member.userId}`} value={member.role} disabled={busy || (current?.role === "Admin" && member.role === "Admin")} onChange={(event) => void changeRole(member, event.target.value as WorkspaceMember["role"])}>{(current?.role === "Owner" ? ["Owner", "Admin", "Staff", "Viewer"] : ["Staff", "Viewer"]).map((value) => <option key={value}>{value}</option>)}</select> : <span className="role-pill">{member.role}</span>}</td><td data-label="Joined">{new Date(member.createdAt).toLocaleDateString()}</td><td data-label="Actions">{allowed && member.userId !== user?.id && <button className="row-button danger" disabled={busy} onClick={() => void remove(member)}>Remove</button>}</td></tr>)}</tbody></table></div>
    {allowed && invitations.length > 0 && <><h3 className="team-subheading">Pending invitations</h3><div className="table-wrapper"><table><thead><tr><th>EMAIL</th><th>ROLE</th><th>EXPIRES</th></tr></thead><tbody>{invitations.map((invite) => <tr key={invite.id}><td data-label="Email">{invite.email}</td><td data-label="Role">{invite.role}</td><td data-label="Expires">{new Date(invite.expiresAt).toLocaleDateString()}</td></tr>)}</tbody></table></div></>}
    {!allowed && <p className="auth-subtitle">Your workspace role is read-only for team management.</p>}
  </section>;
}
