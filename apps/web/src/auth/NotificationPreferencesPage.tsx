import { useEffect, useState, type FormEvent } from "react";
import { getNotificationPreferences, saveNotificationPreferences, type NotificationPreferences } from "../services/productService";
import { useWorkspace } from "./WorkspaceContext";

const labels: Array<{ key: keyof NotificationPreferences; title: string; description: string }> = [
  { key: "lowStockAlerts", title: "Low stock alerts", description: "Notify me when stock reaches a product’s minimum level." },
  { key: "outOfStockAlerts", title: "Out of stock alerts", description: "Notify me when a warehouse has no remaining units." },
  { key: "purchaseOrderUpdates", title: "Purchase order updates", description: "Notify me when orders are created, approved, received or cancelled." },
  { key: "inventoryMovements", title: "Inventory movements", description: "Notify me when stock is received, issued or adjusted." },
];
const defaults: NotificationPreferences = { lowStockAlerts: true, outOfStockAlerts: true, purchaseOrderUpdates: true, inventoryMovements: true };

export function NotificationPreferencesPage() {
  const { current } = useWorkspace();
  const [values, setValues] = useState(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(""); setLoadFailed(false);
    getNotificationPreferences().then((result) => { if (!cancelled) setValues(result); })
      .catch((cause) => { if (!cancelled) { setLoadFailed(true); setError(cause instanceof Error ? cause.message : "Could not load preferences"); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [current?.id, reloadKey]);
  const save = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    try { setValues(await saveNotificationPreferences(values)); setNotice("Notification preferences saved."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save preferences"); }
    finally { setSaving(false); }
  };
  return <section className="panel phase8-panel preference-panel"><div className="panel-header"><div><h2>Notification preferences</h2><p>Choose the alerts you receive in this workspace</p></div></div>
    {loading ? <p className="analytics-empty">Loading preferences…</p> : loadFailed ? <button className="secondary-button" onClick={() => setReloadKey((value) => value + 1)}>Try again</button> : <form className="preference-form" onSubmit={save}>{labels.map(({ key, title, description }) => <label className="preference-row" key={key}><span><strong>{title}</strong><small>{description}</small></span><input type="checkbox" checked={values[key]} onChange={(event) => setValues((currentValues) => ({ ...currentValues, [key]: event.target.checked }))} /></label>)}<button className="primary-button" disabled={saving}>{saving ? "Saving…" : "Save preferences"}</button></form>}
    {error && <p className="auth-error" role="alert">{error}</p>}{notice && <p className="auth-success" role="status">{notice}</p>}
  </section>;
}
