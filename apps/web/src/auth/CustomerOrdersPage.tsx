import { AdminDialog } from "../AdminDialog";
import { useEffect, useState } from "react";
import { getCustomerOrder, getCustomerOrders, updateCustomerOrderStatus, type CustomerOrder, type CustomerOrderDetail, type CustomerOrderStatus } from "../services/productService";

const statuses: CustomerOrderStatus[] = ["PENDING_PAYMENT", "PROCESSING", "SHIPPED", "COMPLETED", "CANCELLED"];
const currency = (value: string) => new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" }).format(Number(value));
const label = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());

export function CustomerOrdersPage() {
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [selected, setSelected] = useState<CustomerOrderDetail | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function refresh() {
    try { setError(""); setOrders(await getCustomerOrders()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load customer orders"); }
  }
  useEffect(() => {
    let active = true;
    getCustomerOrders().then((rows) => { if (active) setOrders(rows); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Could not load customer orders"); });
    return () => { active = false; };
  }, []);
  async function open(order: CustomerOrder) {
    setBusy(true); setError("");
    try { setSelected(await getCustomerOrder(order.id)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load order details"); }
    finally { setBusy(false); }
  }
  async function cancel() {
    if (!selected || !window.confirm(`Cancel ${selected.orderNumber}? Its stock reservation will be released.`)) return;
    setBusy(true);
    try { await updateCustomerOrderStatus(selected.id, "CANCELLED"); setSelected(await getCustomerOrder(selected.id)); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not cancel order"); }
    finally { setBusy(false); }
  }
  const visible = orders.filter((order) => (!filter || order.status === filter) && `${order.orderNumber} ${order.customerName} ${order.customerEmail}`.toLowerCase().includes(query.toLowerCase()));
  return <section className="panel products-panel">
    <div className="panel-header"><div><h2>Customer Orders</h2><p>Review storefront orders and their recorded payment status.</p></div><button className="text-button" onClick={() => void refresh()}>Refresh</button></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="table-controls"><input aria-label="Search customer orders" placeholder="Search order or customer" value={query} onChange={(event) => setQuery(event.target.value)} /><select aria-label="Filter order status" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="">All statuses</option>{statuses.map((status) => <option key={status} value={status}>{label(status)}</option>)}</select></div>
    <div className="table-wrapper"><table><thead><tr><th>ORDER</th><th>CUSTOMER</th><th>PAYMENT METHOD</th><th>DEMO PAYMENT</th><th>STATUS</th><th>TOTAL</th><th>DATE</th><th>Actions</th></tr></thead><tbody>
      {visible.length === 0 ? <tr><td colSpan={8}>No customer orders match this view.</td></tr> : visible.map((order) => <tr key={order.id}><td data-label="Order"><strong>{order.orderNumber}</strong></td><td data-label="Customer"><div>{order.customerName}<small>{order.customerEmail}</small></div></td><td data-label="Payment method">{order.paymentMethod ? label(order.paymentMethod) : "Not selected"}</td><td data-label="Demo payment">{label(order.paymentStatus)}</td><td data-label="Status">{label(order.status)}</td><td data-label="Total">{currency(order.total)}</td><td data-label="Date">{new Date(order.createdAt).toLocaleDateString()}</td><td data-label="Actions"><button className="row-button" onClick={() => void open(order)}>Details</button></td></tr>)}
    </tbody></table></div>
    {selected && <AdminDialog titleId="customer-order-title" onDismiss={() => setSelected(null)}><div className="modal-header"><div><h2 id="customer-order-title">{selected.orderNumber}</h2><p>{label(selected.status)} · {label(selected.paymentStatus)}</p></div><button className="modal-close" onClick={() => setSelected(null)} aria-label="Close">×</button></div>
      <h3>Customer</h3><p>{selected.customerName} · {selected.customerEmail}{selected.customerPhone ? ` · ${selected.customerPhone}` : ""}</p><p>{selected.shippingAddress}</p>
      <h3>Purchased items</h3><div className="table-wrapper"><table><thead><tr><th>PRODUCT</th><th>QTY</th><th>UNIT PRICE</th><th>LINE TOTAL</th></tr></thead><tbody>{selected.items.map((item) => <tr key={item.id}><td data-label="Product"><div>{item.productName}<small>{item.productSku}</small></div></td><td data-label="Qty">{item.quantity}</td><td data-label="Unit price">{currency(item.unitPrice)}</td><td data-label="Line total">{currency(item.lineTotal)}</td></tr>)}</tbody></table></div>
      <p>Subtotal {currency(selected.subtotal)} · Shipping {currency(selected.shippingFee)} · <strong>Total {currency(selected.total)}</strong></p>
      <p><strong>DEMO PAYMENT</strong>: {selected.paymentMethod ? label(selected.paymentMethod) : "No method selected"} · {label(selected.paymentStatus)}</p>{selected.demoPaymentReference && <p>Demo reference: {selected.demoPaymentReference}</p>}
      {selected.status === "PENDING_PAYMENT" && <p>Demo results do not mark the order as genuinely paid and do not enable fulfillment.</p>}
      <div className="modal-actions"><button className="secondary-button" onClick={() => setSelected(null)}>Close</button>{selected.status === "PENDING_PAYMENT" && <button className="danger-button" disabled={busy} onClick={() => void cancel()}>Cancel order</button>}</div>
    </AdminDialog>}
  </section>;
}
