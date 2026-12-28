import { Bell } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  dismissNotification, getNotifications, markAllNotificationsRead, markNotificationRead,
  type StockifyNotification,
} from "../services/productService";
import { useWorkspace } from "./WorkspaceContext";

const PAGE_SIZE = 7;
export function NotificationCenter({ onNavigate, variant = "bell" }: {
  onNavigate: (destination: string) => void; variant?: "bell" | "page";
}) {
  const { current } = useWorkspace();
  const [rows, setRows] = useState<StockifyNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const center = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (event.target instanceof Node && !center.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      center.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [page, setPage] = useState(1);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { const result = await getNotifications(); setRows(result.notifications); setUnreadCount(result.unreadCount); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load notifications"); }
    finally { setLoading(false); }
  }, [current?.id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (variant !== "bell") return;
    const timer = window.setInterval(() => { void load(); }, 60_000);
    return () => window.clearInterval(timer);
  }, [variant, load]);
  const markRead = async (notification: StockifyNotification) => {
    if (notification.readAt) { if (notification.link) onNavigate(notification.link); setOpen(false); return; }
    setBusyId(notification.id);
    try {
      const updated = await markNotificationRead(notification.id);
      setRows((currentRows) => currentRows.map((row) => row.id === updated.id ? updated : row));
      setUnreadCount((count) => Math.max(0, count - 1));
      if (notification.link) onNavigate(notification.link);
      setOpen(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not mark notification as read"); }
    finally { setBusyId(""); }
  };
  const markAll = async () => {
    setBusyId("all"); setError("");
    try { await markAllNotificationsRead(); const now = new Date().toISOString(); setRows((currentRows) => currentRows.map((row) => row.readAt ? row : { ...row, readAt: now })); setUnreadCount(0); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not mark notifications as read"); }
    finally { setBusyId(""); }
  };
  const dismiss = async (id: string) => {
    setBusyId(id); setError("");
    const row = rows.find((item) => item.id === id);
    try { await dismissNotification(id); setRows((currentRows) => currentRows.filter((item) => item.id !== id)); if (row && !row.readAt) setUnreadCount((count) => Math.max(0, count - 1)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not dismiss notification"); }
    finally { setBusyId(""); }
  };
  const visibleRows = variant === "bell" ? rows.slice(0, PAGE_SIZE) : rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const list = <>
    {loading && rows.length === 0 ? <p className="notification-state">Loading notifications…</p> : error && rows.length === 0 ? <div className="notification-state"><p>{error}</p><button onClick={() => void load()}>Try again</button></div> : rows.length === 0 ? <p className="notification-state">You’re all caught up. New alerts will appear here.</p> : <div className="notification-list">{visibleRows.map((notification) => <article className={`notification-item ${notification.readAt ? "read" : "unread"}`} key={notification.id}>
      <button className="notification-open" onClick={() => void markRead(notification)} disabled={busyId === notification.id}><span className={`notification-dot ${notification.kind.toLowerCase().replaceAll("_", "-")}`} /><span className="notification-copy"><strong>{notification.title}</strong><span>{notification.message}</span><time dateTime={notification.createdAt}>{new Date(notification.createdAt).toLocaleString()}</time></span></button>
      <button className="notification-dismiss" aria-label="Dismiss notification" title="Dismiss" disabled={busyId === notification.id} onClick={() => void dismiss(notification.id)}>×</button>
    </article>)}</div>}
    {error && rows.length > 0 && <p className="notification-error" role="alert">{error}</p>}
  </>;
  if (variant === "page") return <section className="panel notification-page"><div className="panel-header"><div><h2>Notifications</h2><p>{unreadCount} unread · workspace updates and inventory alerts</p></div><div className="row-actions"><button className="secondary-button" onClick={() => void load()} disabled={loading}>Refresh</button><button className="secondary-button" onClick={() => void markAll()} disabled={loading || unreadCount === 0 || busyId === "all"}>Mark all read</button></div></div>{list}<div className="pagination"><span>{rows.length} notifications · Page {Math.min(page, pageCount)} of {pageCount}</span><div className="row-actions"><button className="secondary-button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button><button className="secondary-button" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>Next</button></div></div></section>;
  return <div ref={center} className="notification-center"><button className="icon-button notification-bell" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`} aria-expanded={open} onClick={() => { setOpen((value) => !value); if (!open) void load(); }}><Bell size={19} />{unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}</button>{open && <div className="notification-popover" role="dialog" aria-label="Notifications"><div className="notification-popover-header"><strong>Notifications</strong><button onClick={() => void markAll()} disabled={unreadCount === 0 || busyId === "all"}>Mark all read</button></div>{list}<button className="notification-view-all" onClick={() => { onNavigate("Notifications"); setOpen(false); }}>View all notifications →</button></div>}</div>;
}
