import { getActiveWorkspaceId, isStaticAdminDemo, supabase } from "../auth/supabase";
import { handleStaticAdminRequest } from "./staticAdminDemo";

export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  price: string;
  costPrice: string | null;
  minStock: number;
  categoryId: string | null;
  slug: string | null;
  isPublished: boolean;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function getProducts(): Promise<Product[]> {
  return request<Product[]>("/api/products");
}

// ---------------------------------------------------------------------------
// Categories (used by the category dropdown)
// ---------------------------------------------------------------------------
export interface Category {
  id: string;
  name: string;
  description: string | null;
  productCount: number;
  createdAt: string;
}

export interface CategoryInput {
  name: string;
  description: string | null;
}

export interface InventoryRow {
  id: string; productId: string; productName: string; sku: string; categoryId: string | null; categoryName: string;
  warehouseId: string | null; warehouseName: string; quantity: number; minStock: number; updatedAt: string | null;
}

export interface Warehouse {
  id: string; name: string; location: string | null; createdAt: string;
  productCount: number; stockHeld: number; inventoryRecordCount: number;
}

export interface WarehouseInput { name: string; location: string | null }

export interface StockMovement {
  id: string; productId: string; productName: string; sku: string; type: string;
  quantity: number; note: string | null; createdAt: string;
}

export interface StockMovementInput {
  type: "IN" | "OUT" | "ADJUSTMENT"; productId: string; warehouseId: string; quantity?: number;
  newQuantity?: number; reference?: string; notes?: string; reason?: string; unitCost?: number;
}

export type AnalyticsRange = "7d" | "30d" | "3m" | "12m";
export interface DashboardAnalytics {
  range: AnalyticsRange;
  generatedAt: string;
  kpis: {
    totalProducts: number; totalStockQuantity: number; totalInventoryValue: number;
    unvaluedStockQuantity: number; lowStockItems: number; outOfStockItems: number;
    totalWarehouses: number; itemBasis: string;
  };
  trends: Array<{ key: string; label: string; stockIn: number; stockOut: number; adjustment: number; netChange: number }>;
  distributions: {
    byCategory: Array<{ label: string; quantity: number }>;
    byWarehouse: Array<{ label: string; quantity: number }>;
    stockHealth: { lowStock: number; healthy: number; outOfStock: number };
  };
  lowStockAlerts: Array<{
    productId: string; productName: string; sku: string; categoryId: string | null; categoryName: string;
    warehouseId: string | null; warehouseName: string; quantity: number; minStock: number; status: string;
  }>;
  recentMovements: Array<StockMovement & { warehouseName: string }>;
  recentProducts: Array<Product & { categoryName: string; stockQuantity: number }>;
}

export interface Supplier {
  id: string; companyName: string; contactPerson: string | null; email: string | null; phone: string | null;
  address: string | null; notes: string | null; createdAt: string; updatedAt: string;
  purchaseOrderCount: number; purchasingValue: number;
}
export interface SupplierInput {
  companyName: string; contactPerson: string | null; email: string | null; phone: string | null;
  address: string | null; notes: string | null;
}
export interface PurchaseOrderSummary {
  id: string; orderNumber: string; supplierId: string; supplierName: string; status: string;
  expectedDeliveryAt: string | null; notes: string | null; createdAt: string; updatedAt: string;
  itemCount: number; totalValue: number; products: Array<{ productId: string; name: string; sku: string }>;
}
export interface PurchaseOrderLine {
  id: string; purchaseOrderId: string; productId: string; productName: string; sku: string;
  quantity: number; receivedQuantity: number; unitCost: string; lineTotal: number;
}
export interface SupplierPurchaseOrder extends PurchaseOrderSummary {
  items: PurchaseOrderLine[];
}
export interface PurchaseOrderReceipt {
  id: string; purchaseOrderId: string; warehouseId: string; warehouseName: string;
  reference: string | null; notes: string | null; createdAt: string;
  items: Array<{ id: string; receiptId: string; purchaseOrderItemId: string; quantity: number; productName: string }>;
}
export interface PurchaseOrderDetail extends PurchaseOrderSummary {
  supplier: Supplier | null; items: PurchaseOrderLine[]; receipts: PurchaseOrderReceipt[];
}

export type CustomerOrderStatus = "PENDING_PAYMENT" | "PROCESSING" | "SHIPPED" | "COMPLETED" | "CANCELLED";
export interface CustomerOrder {
  id: string; orderNumber: string; customerName: string; customerEmail: string; customerPhone: string | null;
  shippingAddress: string; subtotal: string; shippingFee: string; total: string; status: CustomerOrderStatus;
  paymentStatus: string; paymentMethod: string | null; demoPaymentReference: string | null; createdAt: string; updatedAt: string;
}
export interface CustomerOrderDetail extends CustomerOrder {
  items: Array<{ id: string; productName: string; productSku: string; productSlug: string; quantity: number; unitPrice: string; lineTotal: string }>;
  history: Array<{ id: string; fromStatus: string | null; toStatus: string; note: string | null; createdAt: string }>;
}
export interface CreatedPurchaseOrder { id: string; orderNumber: string; supplierId: string; status: string; createdAt: string }
export interface PurchaseOrderInput {
  supplierId: string; expectedDeliveryAt: string | null; notes: string | null;
  items: Array<{ productId: string; quantity: number; unitCost: number }>;
}
export interface PurchaseOrderReceiptInput {
  warehouseId: string; items: Array<{ itemId: string; quantity: number }>;
  reference: string | null; notes: string | null;
}

// ---------------------------------------------------------------------------
// Create / update / delete
// ---------------------------------------------------------------------------

// The values the Add / Edit Product form sends to the API.
// Note: there is no "stock" here, because stock lives in the Inventory model.
export interface ProductInput {
  sku: string;
  name: string;
  description: string | null;
  price: number;
  costPrice: number | null;
  minStock: number;
  categoryId: string | null;
  slug?: string | null;
  isPublished?: boolean;
}

// Kept so existing imports of CreateProductInput keep working.
export type CreateProductInput = ProductInput;

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
}

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/$/, "") ?? "";

// Sends a request and returns result.data. Any failure becomes an Error whose
// message is safe to show to the user.
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  if (isStaticAdminDemo) return handleStaticAdminRequest<T>(url, init);
  let response: Response;
  const headers = new Headers(init?.headers);
  if (supabase) {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.access_token) headers.set("Authorization", `Bearer ${session.access_token}`);
  }
  const workspaceId = getActiveWorkspaceId();
  if (workspaceId) headers.set("x-workspace-id", workspaceId);
  try {
    response = await fetch(`${apiBaseUrl}${url}`, { ...init, headers });
  } catch {
    throw new Error("Could not reach the server. Is the API running?");
  }

  // The API always replies with JSON, but guard against a broken reply.
  let result: ApiResponse<T>;
  try {
    result = await response.json();
  } catch {
    throw new Error("Could not reach the server. Is the API running?");
  }

  if (!response.ok || !result.success || result.data === undefined) {
    throw new Error(result.message || "Something went wrong. Please try again.");
  }

  return result.data;
}

const jsonHeaders = { "Content-Type": "application/json" };

export function getCategories(): Promise<Category[]> {
  return request<Category[]>("/api/categories");
}

export function createCategory(input: CategoryInput): Promise<Category> {
  return request<Category>("/api/categories", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify(input),
  });
}

export function updateCategory(id: string, input: CategoryInput): Promise<Category> {
  return request<Category>(`/api/categories/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: jsonHeaders,
    body: JSON.stringify(input),
  });
}

export async function deleteCategory(id: string): Promise<void> {
  await request<{ id: string }>(`/api/categories/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function getInventory(): Promise<InventoryRow[]> { return request<InventoryRow[]>("/api/inventory"); }
export function getStockMovements(): Promise<StockMovement[]> { return request<StockMovement[]>("/api/inventory/movements"); }
export function getDashboardAnalytics(range: AnalyticsRange): Promise<DashboardAnalytics> {
  return request<DashboardAnalytics>(`/api/analytics?range=${encodeURIComponent(range)}`);
}
export function getMovementTrends(range: AnalyticsRange): Promise<{ range: AnalyticsRange; trends: DashboardAnalytics["trends"] }> {
  return request<{ range: AnalyticsRange; trends: DashboardAnalytics["trends"] }>(`/api/analytics/trends?range=${encodeURIComponent(range)}`);
}
export function getSuppliers(): Promise<Supplier[]> { return request<Supplier[]>("/api/suppliers"); }
export function getSupplier(id: string): Promise<{ supplier: Supplier; associatedProducts: Product[]; purchaseOrderCount: number; purchasingValue: number; purchaseOrders: SupplierPurchaseOrder[] }> {
  return request(`/api/suppliers/${encodeURIComponent(id)}`);
}
export function createSupplier(input: SupplierInput): Promise<Supplier> {
  return request<Supplier>("/api/suppliers", { method: "POST", headers: jsonHeaders, body: JSON.stringify(input) });
}
export function updateSupplier(id: string, input: SupplierInput): Promise<Supplier> {
  return request<Supplier>(`/api/suppliers/${encodeURIComponent(id)}`, { method: "PUT", headers: jsonHeaders, body: JSON.stringify(input) });
}
export async function deleteSupplier(id: string): Promise<void> { await request(`/api/suppliers/${encodeURIComponent(id)}`, { method: "DELETE" }); }
export function getPurchaseOrders(): Promise<PurchaseOrderSummary[]> { return request<PurchaseOrderSummary[]>("/api/purchase-orders"); }
export function getCustomerOrders(): Promise<CustomerOrder[]> { return request<CustomerOrder[]>("/api/orders"); }
export function getCustomerOrder(id: string): Promise<CustomerOrderDetail> { return request<CustomerOrderDetail>(`/api/orders/${encodeURIComponent(id)}`); }
export function updateCustomerOrderStatus(id: string, status: CustomerOrderStatus): Promise<CustomerOrder> {
  return request<CustomerOrder>(`/api/orders/${encodeURIComponent(id)}/status`, { method: "PATCH", headers: jsonHeaders, body: JSON.stringify({ status }) });
}
export function getPurchaseOrder(id: string): Promise<PurchaseOrderDetail> { return request<PurchaseOrderDetail>(`/api/purchase-orders/${encodeURIComponent(id)}`); }
export function createPurchaseOrder(input: PurchaseOrderInput): Promise<CreatedPurchaseOrder> {
  return request<CreatedPurchaseOrder>("/api/purchase-orders", { method: "POST", headers: jsonHeaders, body: JSON.stringify(input) });
}
export function updatePurchaseOrderStatus(id: string, status: string): Promise<{ id: string; status: string }> {
  return request<{ id: string; status: string }>(`/api/purchase-orders/${encodeURIComponent(id)}/status`, { method: "PATCH", headers: jsonHeaders, body: JSON.stringify({ status }) });
}
export function receivePurchaseOrder(id: string, input: PurchaseOrderReceiptInput): Promise<PurchaseOrderReceipt> {
  return request<PurchaseOrderReceipt>(`/api/purchase-orders/${encodeURIComponent(id)}/receive`, { method: "POST", headers: jsonHeaders, body: JSON.stringify(input) });
}

export interface Workspace {
  id: string; name: string; description: string | null; storefrontSlug: string | null; storefrontEnabled: boolean; role: "Owner" | "Admin" | "Staff" | "Viewer";
  createdAt: string; updatedAt?: string;
}
export interface WorkspaceMember {
  id: string; workspaceId: string; userId: string; email: string | null; fullName: string | null;
  role: Workspace["role"]; createdAt: string;
}
export interface WorkspaceInvitation {
  id: string; workspaceId: string; email: string; role: Workspace["role"];
  expiresAt: string; acceptedAt: string | null;
}
export function getWorkspaces(): Promise<Workspace[]> { return request<Workspace[]>("/api/workspaces"); }
export function createWorkspace(input: { name: string; description: string | null }): Promise<Workspace> {
  return request<Workspace>("/api/workspaces", { method: "POST", headers: jsonHeaders, body: JSON.stringify(input) });
}
export function activateInitialOwner(): Promise<Workspace> {
  return request<Workspace>("/api/workspaces/bootstrap-owner", { method: "POST" });
}
export function updateWorkspace(input: { name?: string; description?: string | null; storefrontSlug?: string | null; storefrontEnabled?: boolean }): Promise<Workspace> {
  return request<Workspace>("/api/workspaces/current", { method: "PATCH", headers: jsonHeaders, body: JSON.stringify(input) });
}

export interface ProductImage {
  id: string; productId: string; altText: string | null; sortOrder: number; isPrimary: boolean; createdAt: string; url: string;
}

export function getProductImages(productId: string): Promise<ProductImage[]> {
  return request<ProductImage[]>(`/api/products/${encodeURIComponent(productId)}/images`);
}
export function updateProductImage(productId: string, imageId: string, input: Partial<Pick<ProductImage, "altText" | "sortOrder" | "isPrimary">>): Promise<ProductImage> {
  return request<ProductImage>(`/api/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}`, { method: "PATCH", headers: jsonHeaders, body: JSON.stringify(input) });
}
export async function deleteProductImage(productId: string, imageId: string): Promise<{ cleanupPending: boolean }> {
  return request<{ cleanupPending: boolean }>(`/api/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}`, { method: "DELETE" });
}
export async function uploadProductImage(productId: string, file: File, onProgress: (percent: number) => void, replaceImageId?: string): Promise<ProductImage> {
  let accessToken: string | null = null;
  if (supabase) {
    const { data: { session } } = await supabase.auth.getSession();
    accessToken = session?.access_token ?? null;
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(replaceImageId ? "PUT" : "POST", `${apiBaseUrl}/api/products/${encodeURIComponent(productId)}/images${replaceImageId ? `/${encodeURIComponent(replaceImageId)}/file` : ""}`);
    if (accessToken) xhr.setRequestHeader("Authorization", `Bearer ${accessToken}`);
    const workspaceId = getActiveWorkspaceId();
    if (workspaceId) xhr.setRequestHeader("x-workspace-id", workspaceId);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100)); };
    xhr.onerror = () => reject(new Error("Could not reach the server. Is the API running?"));
    xhr.onload = () => {
      try {
        const result = JSON.parse(xhr.responseText) as ApiResponse<ProductImage | { image: ProductImage }>;
        if (xhr.status < 200 || xhr.status >= 300 || !result.success || result.data === undefined) { reject(new Error(result.message || "Image upload failed")); return; }
        const data = result.data;
        resolve("image" in data ? data.image : data);
      } catch { reject(new Error("Could not read the image upload response")); }
    };
    xhr.send(file);
  });
}
export function getWorkspaceMembers(): Promise<{ members: WorkspaceMember[]; invitations: WorkspaceInvitation[] }> {
  return request("/api/workspaces/members");
}
export function updateWorkspaceProfile(fullName: string): Promise<WorkspaceMember> {
  return request("/api/workspaces/profile", { method: "PATCH", headers: jsonHeaders, body: JSON.stringify({ fullName }) });
}
export function inviteWorkspaceMember(email: string, role: Workspace["role"]): Promise<{ invitation: WorkspaceInvitation; inviteUrl: string }> {
  return request("/api/workspaces/invitations", { method: "POST", headers: jsonHeaders, body: JSON.stringify({ email, role }) });
}
export function acceptWorkspaceInvitation(token: string): Promise<WorkspaceMember> {
  return request("/api/workspaces/invitations/accept", { method: "POST", headers: jsonHeaders, body: JSON.stringify({ token }) });
}
export function updateWorkspaceMemberRole(userId: string, role: Workspace["role"]): Promise<WorkspaceMember> {
  return request(`/api/workspaces/members/${encodeURIComponent(userId)}/role`, { method: "PATCH", headers: jsonHeaders, body: JSON.stringify({ role }) });
}
export function removeWorkspaceMember(userId: string): Promise<void> {
  return request(`/api/workspaces/members/${encodeURIComponent(userId)}`, { method: "DELETE" });
}

export interface StockifyNotification {
  id: string; workspaceId: string; userId: string; kind: string; title: string; message: string;
  link: string | null; readAt: string | null; createdAt: string;
}
export interface NotificationPreferences {
  lowStockAlerts: boolean; outOfStockAlerts: boolean; purchaseOrderUpdates: boolean; inventoryMovements: boolean;
}
export interface AuditEntry {
  id: string; workspaceId: string; userId: string; userEmail: string | null; userName: string | null;
  action: string; module: string; recordId: string; description: string; createdAt: string;
}
export interface AuditLogPage {
  entries: AuditEntry[]; page: number; pageSize: number; total: number; pageCount: number;
  filters: { users: Array<{ id: string; name: string | null; email: string | null }>; modules: string[]; actions: string[] };
}
export function getNotifications(): Promise<{ notifications: StockifyNotification[]; unreadCount: number }> {
  return request("/api/notifications");
}
export function markNotificationRead(id: string): Promise<StockifyNotification> {
  return request(`/api/notifications/${encodeURIComponent(id)}/read`, { method: "POST" });
}
export function markAllNotificationsRead(): Promise<{ updated: number }> {
  return request("/api/notifications/read-all", { method: "POST" });
}
export function dismissNotification(id: string): Promise<void> {
  return request(`/api/notifications/${encodeURIComponent(id)}`, { method: "DELETE" });
}
export function getNotificationPreferences(): Promise<NotificationPreferences> {
  return request("/api/notifications/preferences");
}
export function saveNotificationPreferences(input: NotificationPreferences): Promise<NotificationPreferences> {
  return request("/api/notifications/preferences", { method: "PUT", headers: jsonHeaders, body: JSON.stringify(input) });
}
export function getAuditLogs(filters: Record<string, string | number | undefined>): Promise<AuditLogPage> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== "") params.set(key, String(value));
  return request(`/api/audit-logs?${params.toString()}`);
}
export function recordStockMovement(input: StockMovementInput): Promise<StockMovement> {
  return request<StockMovement>("/api/inventory/movements", { method: "POST", headers: jsonHeaders, body: JSON.stringify(input) });
}
export function getWarehouses(): Promise<Warehouse[]> { return request<Warehouse[]>("/api/warehouses"); }
export function createWarehouse(input: WarehouseInput): Promise<Warehouse> {
  return request<Warehouse>("/api/warehouses", { method: "POST", headers: jsonHeaders, body: JSON.stringify(input) });
}
export function updateWarehouse(id: string, input: WarehouseInput): Promise<Warehouse> {
  return request<Warehouse>(`/api/warehouses/${encodeURIComponent(id)}`, { method: "PUT", headers: jsonHeaders, body: JSON.stringify(input) });
}
export async function deleteWarehouse(id: string): Promise<void> {
  await request<{ id: string }>(`/api/warehouses/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function createProduct(input: ProductInput): Promise<Product> {
  return request<Product>("/api/products", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify(input),
  });
}

export function updateProduct(id: string, input: ProductInput): Promise<Product> {
  return request<Product>(`/api/products/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: jsonHeaders,
    body: JSON.stringify(input),
  });
}

export async function deleteProduct(id: string): Promise<void> {
  await request<{ id: string }>(`/api/products/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
