import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getAuditLogs, type AuditLogPage } from "../services/productService";
import { useWorkspace } from "./WorkspaceContext";

const PAGE_SIZE = 25;
const emptyPage: AuditLogPage = { entries: [], page: 1, pageSize: PAGE_SIZE, total: 0, pageCount: 1, filters: { users: [], modules: [], actions: [] } };
type FilterValues = { search: string; from: string; to: string; userId: string; module: string; action: string };
const emptyFilters: FilterValues = { search: "", from: "", to: "", userId: "", module: "", action: "" };

export function AuditLogsPage() {
  const { current } = useWorkspace();
  const [data, setData] = useState(emptyPage);
  const [filters, setFilters] = useState(emptyFilters);
  const [applied, setApplied] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setData(await getAuditLogs({ ...applied, page, pageSize: PAGE_SIZE })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load audit logs"); }
    finally { setLoading(false); }
  }, [applied, page, current?.id]);
  useEffect(() => { void load(); }, [load]);
  const submit = (event: FormEvent) => { event.preventDefault(); setPage(1); setApplied({ ...filters }); };
  const clear = () => { setFilters(emptyFilters); setApplied(emptyFilters); setPage(1); };
  return <section className="panel phase8-panel audit-panel"><div className="panel-header"><div><h2>Audit Logs</h2><p>Read-only history of activity in {current?.name}</p></div><button className="secondary-button" disabled={loading} onClick={() => void load()}>Refresh</button></div>
    <form className="audit-filters" onSubmit={submit}><label>Search<input value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} placeholder="User, action, record or description" /></label><label>From<input type="date" value={filters.from} onChange={(event) => setFilters({ ...filters, from: event.target.value })} /></label><label>To<input type="date" value={filters.to} onChange={(event) => setFilters({ ...filters, to: event.target.value })} /></label><label>User<select value={filters.userId} onChange={(event) => setFilters({ ...filters, userId: event.target.value })}><option value="">All users</option>{data.filters.users.map((user) => <option key={user.id} value={user.id}>{user.name || user.email || user.id}</option>)}</select></label><label>Module<select value={filters.module} onChange={(event) => setFilters({ ...filters, module: event.target.value })}><option value="">All modules</option>{data.filters.modules.map((module) => <option key={module}>{module}</option>)}</select></label><label>Action<select value={filters.action} onChange={(event) => setFilters({ ...filters, action: event.target.value })}><option value="">All actions</option>{data.filters.actions.map((action) => <option key={action}>{action}</option>)}</select></label><div className="audit-filter-actions"><button className="primary-button" type="submit">Apply filters</button><button className="secondary-button" type="button" onClick={clear}>Clear</button></div></form>
    {error && <div className="analytics-error" role="alert">{error} <button className="text-button" onClick={() => void load()}>Try again</button></div>}
    <div className="table-wrapper"><table><thead><tr><th>USER</th><th>ACTION</th><th>MODULE</th><th>DESCRIPTION</th><th>DATE &amp; TIME</th></tr></thead><tbody>{loading ? <tr><td colSpan={5}>Loading activity…</td></tr> : data.entries.length === 0 ? <tr><td colSpan={5}>No audit events match these filters.</td></tr> : data.entries.map((entry) => <tr key={entry.id}><td data-label="User"><div><strong>{entry.userName || entry.userEmail || entry.userId}</strong>{entry.userName && entry.userEmail && <small className="audit-user-email">{entry.userEmail}</small>}</div></td><td data-label="Action"><span className="audit-action">{entry.action}</span></td><td data-label="Module">{entry.module}</td><td data-label="Description" title={`Record ${entry.recordId}`}>{entry.description}</td><td data-label="Date &amp; time">{new Date(entry.createdAt).toLocaleString()}</td></tr>)}</tbody></table></div>
    <div className="pagination"><span>{data.total} events · Page {Math.min(page, data.pageCount)} of {data.pageCount}</span><div className="row-actions"><button className="secondary-button" disabled={loading || page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</button><button className="secondary-button" disabled={loading || page >= data.pageCount} onClick={() => setPage((value) => Math.min(data.pageCount, value + 1))}>Next</button></div></div>
  </section>;
}
