import type {
  AnalyticsRange,
  AuditLogPage,
  Category,
  CustomerOrder,
  CustomerOrderDetail,
  DashboardAnalytics,
  InventoryRow,
  NotificationPreferences,
  Product,
  ProductImage,
  ProductInput,
  PurchaseOrderDetail,
  PurchaseOrderSummary,
  StockifyNotification,
  StockMovement,
  StockMovementInput,
  Supplier,
  Warehouse,
  Workspace,
  WorkspaceInvitation,
  WorkspaceMember,
} from "./productService";

const base = import.meta.env.BASE_URL || "/";
const storefrontImgBase = (import.meta.env.VITE_STOREFRONT_BASE_URL as string | undefined)?.trim().replace(/\/$/, "")
  || `${base.replace(/\/admin\/?$/, "")}`;

const nowIso = () => new Date().toISOString();

const DEMO_WORKSPACE: Workspace = {
  id: "demo-ws-novatech",
  name: "NovaStore (Demo)",
  description: "Thoughtful tools for modern workspaces.",
  storefrontSlug: "novatech-demo",
  storefrontEnabled: true,
  role: "Owner",
  createdAt: "2026-12-01T08:00:00.000Z",
};

const demoCategories: Category[] = [
  { id: "cat-1", name: "Computer Accessories", description: "Mice, keyboards, hubs, and everyday computer peripherals.", productCount: 3, createdAt: "2026-12-01T08:00:00.000Z" },
  { id: "cat-2", name: "Workspace", description: "Stands, monitors, lighting, and desk essentials.", productCount: 3, createdAt: "2026-12-01T08:00:00.000Z" },
  { id: "cat-3", name: "Audio & Video", description: "Headphones, webcams, and collaboration gear.", productCount: 2, createdAt: "2026-12-01T08:00:00.000Z" },
];

const demoWarehouses: Warehouse[] = [
  { id: "wh-1", name: "Central Demo Warehouse", location: "Nova City", productCount: 7, stockHeld: 41, inventoryRecordCount: 7, createdAt: "2026-12-01T08:00:00.000Z" },
  { id: "wh-2", name: "North Demo Warehouse", location: "North District", productCount: 3, stockHeld: 18, inventoryRecordCount: 3, createdAt: "2026-12-01T08:00:00.000Z" },
];

let demoProducts: Product[] = [
  { id: "prod-1", sku: "NOV-MOU-001", name: "Wireless Mouse", description: "Quiet wireless mouse with adjustable sensitivity and a compact receiver.", price: "24.90", costPrice: "12.00", minStock: 8, categoryId: "cat-1", slug: "wireless-mouse", isPublished: true, publishedAt: "2026-12-10T09:00:00.000Z", createdAt: "2026-12-02T08:00:00.000Z", updatedAt: "2026-12-10T09:00:00.000Z" },
  { id: "prod-2", sku: "NOV-KEY-001", name: "Mechanical Keyboard", description: "Compact mechanical keyboard with tactile switches and a detachable cable.", price: "79.00", costPrice: "43.00", minStock: 5, categoryId: "cat-1", slug: "mechanical-keyboard", isPublished: true, publishedAt: "2026-12-10T09:00:00.000Z", createdAt: "2026-12-02T08:05:00.000Z", updatedAt: "2026-12-10T09:00:00.000Z" },
  { id: "prod-3", sku: "NOV-HUB-001", name: "USB-C Hub", description: "Multi-port USB-C hub for monitors, accessories, and everyday desk setups.", price: "49.50", costPrice: "27.00", minStock: 6, categoryId: "cat-1", slug: "usb-c-hub", isPublished: true, publishedAt: "2026-12-10T09:00:00.000Z", createdAt: "2026-12-02T08:10:00.000Z", updatedAt: "2026-12-10T09:00:00.000Z" },
  { id: "prod-4", sku: "NOV-STN-001", name: "Laptop Stand", description: "Adjustable aluminium stand that raises a laptop for a more comfortable desk.", price: "34.00", costPrice: "17.00", minStock: 4, categoryId: "cat-2", slug: "laptop-stand", isPublished: true, publishedAt: "2026-12-10T09:00:00.000Z", createdAt: "2026-12-02T08:15:00.000Z", updatedAt: "2026-12-10T09:00:00.000Z" },
  { id: "prod-5", sku: "NOV-AUD-001", name: "Wireless Headphones", description: "Over-ear wireless headphones for focused work and calls.", price: "129.00", costPrice: "76.00", minStock: 5, categoryId: "cat-3", slug: "wireless-headphones", isPublished: true, publishedAt: "2026-12-10T09:00:00.000Z", createdAt: "2026-12-02T08:20:00.000Z", updatedAt: "2026-12-10T09:00:00.000Z" },
  { id: "prod-6", sku: "NOV-MON-001", name: "Monitor", description: "27-inch productivity monitor with an adjustable tilt stand.", price: "249.00", costPrice: "181.00", minStock: 3, categoryId: "cat-2", slug: "monitor", isPublished: true, publishedAt: "2026-12-10T09:00:00.000Z", createdAt: "2026-12-02T08:25:00.000Z", updatedAt: "2026-12-10T09:00:00.000Z" },
  { id: "prod-7", sku: "NOV-CAM-001", name: "Webcam", description: "Full HD webcam with an integrated privacy shutter.", price: "59.00", costPrice: "31.00", minStock: 4, categoryId: "cat-3", slug: "webcam", isPublished: false, publishedAt: null, createdAt: "2026-12-02T08:30:00.000Z", updatedAt: "2026-12-10T09:00:00.000Z" },
  { id: "prod-8", sku: "NOV-LMP-001", name: "Desk Lamp", description: "Dimmable task lamp with a flexible neck and warm or cool light.", price: "39.00", costPrice: "18.00", minStock: 3, categoryId: "cat-2", slug: "desk-lamp", isPublished: false, publishedAt: null, createdAt: "2026-12-02T08:35:00.000Z", updatedAt: "2026-12-10T09:00:00.000Z" },
];

const demoImages: Record<string, ProductImage[]> = {
  "prod-1": [{ id: "img-1", productId: "prod-1", altText: "Wireless Mouse", sortOrder: 0, isPrimary: true, createdAt: "2026-12-10T09:00:00.000Z", url: `${storefrontImgBase}/demo-products/wireless-mouse.jpg` }],
  "prod-2": [{ id: "img-2", productId: "prod-2", altText: "Mechanical Keyboard", sortOrder: 0, isPrimary: true, createdAt: "2026-12-10T09:00:00.000Z", url: `${storefrontImgBase}/demo-products/mechanical-keyboard.png` }],
  "prod-3": [{ id: "img-3", productId: "prod-3", altText: "USB-C Hub", sortOrder: 0, isPrimary: true, createdAt: "2026-12-10T09:00:00.000Z", url: `${storefrontImgBase}/demo-products/usb-c-hub.jpg` }],
  "prod-4": [{ id: "img-4", productId: "prod-4", altText: "Laptop Stand", sortOrder: 0, isPrimary: true, createdAt: "2026-12-10T09:00:00.000Z", url: `${storefrontImgBase}/demo-products/adjustable-laptop-stand.png` }],
  "prod-5": [{ id: "img-5", productId: "prod-5", altText: "Wireless Headphones", sortOrder: 0, isPrimary: true, createdAt: "2026-12-10T09:00:00.000Z", url: `${storefrontImgBase}/demo-products/wireless-headphones.jpg` }],
  "prod-6": [{ id: "img-6", productId: "prod-6", altText: "Monitor", sortOrder: 0, isPrimary: true, createdAt: "2026-12-10T09:00:00.000Z", url: `${storefrontImgBase}/demo-products/monitor.jpg` }],
  "prod-7": [{ id: "img-7", productId: "prod-7", altText: "Webcam", sortOrder: 0, isPrimary: true, createdAt: "2026-12-10T09:00:00.000Z", url: `${storefrontImgBase}/demo-products/webcam.jpg` }],
};

const stockMatrix: Record<string, { central: number; north: number }> = {
  "prod-1": { central: 14, north: 10 },
  "prod-2": { central: 4, north: 0 },
  "prod-3": { central: 0, north: 0 },
  "prod-4": { central: 7, north: 4 },
  "prod-5": { central: 3, north: 4 },
  "prod-6": { central: 2, north: 0 },
  "prod-7": { central: 6, north: 0 },
  "prod-8": { central: 5, north: 0 },
};

const demoMovements: StockMovement[] = [
  { id: "mov-1", productId: "prod-1", productName: "Wireless Mouse", sku: "NOV-MOU-001", type: "IN", quantity: 14, note: "DEMO opening stock", createdAt: "2026-12-20T10:00:00.000Z" },
  { id: "mov-2", productId: "prod-2", productName: "Mechanical Keyboard", sku: "NOV-KEY-001", type: "OUT", quantity: -2, note: "DEMO sample issue", createdAt: "2026-12-21T11:30:00.000Z" },
  { id: "mov-3", productId: "prod-5", productName: "Wireless Headphones", sku: "NOV-AUD-001", type: "IN", quantity: 4, note: "DEMO opening stock", createdAt: "2026-12-22T14:15:00.000Z" },
  { id: "mov-4", productId: "prod-6", productName: "Monitor", sku: "NOV-MON-001", type: "OUT", quantity: -2, note: "DEMO sample issue", createdAt: "2026-12-23T16:00:00.000Z" },
];

const demoSuppliers: Supplier[] = [
  { id: "sup-1", companyName: "Nova Circuit Wholesale", contactPerson: "Demo Supplier Desk", email: "orders@circuit.example.test", phone: "+1 555 010 0140", address: "10 Sample Way, Nova City", notes: null, createdAt: "2026-12-01T08:00:00.000Z", updatedAt: "2026-12-01T08:00:00.000Z", purchaseOrderCount: 2, purchasingValue: 346 },
  { id: "sup-2", companyName: "Orbit Office Goods", contactPerson: "Demo Supplier Desk", email: "orders@orbit.example.test", phone: "+1 555 010 0175", address: "25 Example Road, North District", notes: null, createdAt: "2026-12-01T08:00:00.000Z", updatedAt: "2026-12-01T08:00:00.000Z", purchaseOrderCount: 1, purchasingValue: 96 },
];

const demoPurchaseOrders: PurchaseOrderSummary[] = [
  { id: "po-1", orderNumber: "PO-2026-001", supplierId: "sup-1", supplierName: "Nova Circuit Wholesale", status: "Approved", expectedDeliveryAt: "2026-12-30T00:00:00.000Z", notes: "Restock USB-C hubs", createdAt: "2026-12-20T09:00:00.000Z", updatedAt: "2026-12-20T09:00:00.000Z", itemCount: 1, totalValue: 208, products: [{ productId: "prod-3", name: "USB-C Hub", sku: "NOV-HUB-001" }] },
  { id: "po-2", orderNumber: "PO-2026-002", supplierId: "sup-2", supplierName: "Orbit Office Goods", status: "Pending", expectedDeliveryAt: "2027-01-03T00:00:00.000Z", notes: "Laptop stand batch", createdAt: "2026-12-22T09:00:00.000Z", updatedAt: "2026-12-22T09:00:00.000Z", itemCount: 1, totalValue: 96, products: [{ productId: "prod-4", name: "Laptop Stand", sku: "NOV-STN-001" }] },
];

const demoOrders: CustomerOrder[] = [
  { id: "ord-1", orderNumber: "DEMO-1001", customerName: "Portfolio Demo Customer", customerEmail: "demo.customer@example.test", customerPhone: null, shippingAddress: "100 Demo Lane, Nova City, Example District, 00000", subtotal: "103.90", shippingFee: "0.00", total: "103.90", status: "PENDING_PAYMENT", paymentStatus: "DEMO_SUCCESS", paymentMethod: "FPX_ONLINE_BANKING", demoPaymentReference: "DEMO-TX-9A4B2C", createdAt: "2026-12-25T10:00:00.000Z", updatedAt: "2026-12-25T10:02:00.000Z" },
];

function buildInventoryRows(): InventoryRow[] {
  const rows: InventoryRow[] = [];
  for (const product of demoProducts) {
    const counts = stockMatrix[product.id] ?? { central: 0, north: 0 };
    const categoryName = demoCategories.find((c) => c.id === product.categoryId)?.name ?? "Unassigned";
    for (const wh of demoWarehouses) {
      const qty = wh.id === "wh-1" ? counts.central : counts.north;
      rows.push({
        id: `${product.id}-${wh.id}`,
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        categoryId: product.categoryId,
        categoryName,
        warehouseId: wh.id,
        warehouseName: wh.name,
        quantity: qty,
        minStock: product.minStock,
        updatedAt: product.updatedAt,
      });
    }
  }
  return rows;
}

// Demo buckets only. The latest seven days sum to the last weekly bucket.
function sampleTrends(range: AnalyticsRange): DashboardAnalytics["trends"] {
  const series = {
    "7d": [[2, 0], [0, 1], [4, 0], [1, 2], [3, 1], [0, 0], [2, 0]],
    "30d": [[24, 4], [18, 6, 1], [21, 3], [12, 4]],
    "3m": [[41, 28], [55, 40, -2], [75, 17, 1]],
    "12m": [[18, 9], [32, 21], [27, 30], [16, 12], [21, 14], [38, 25], [19, 12], [23, 20], [34, 32], [41, 28], [55, 40, -2], [75, 17, 1]],
  }[range];
  return series.map(([stockIn, stockOut, adjustment = 0], index) => ({
    key: `${range}-${index}`,
    label: `${range === "7d" ? "Day" : range === "30d" ? "Wk" : "Mo"} ${index + 1}`,
    stockIn, stockOut, adjustment, netChange: stockIn - stockOut + adjustment,
  }));
}

function buildAnalytics(range: AnalyticsRange): DashboardAnalytics {
  const inventory = buildInventoryRows();
  const totalStockQuantity = inventory.reduce((sum, r) => sum + r.quantity, 0);
  const totalInventoryValue = demoProducts.reduce((sum, p) => {
    const counts = stockMatrix[p.id] ?? { central: 0, north: 0 };
    return sum + (counts.central + counts.north) * Number(p.costPrice ?? 0);
  }, 0);
  const lowStockAlerts = inventory
    .filter((r) => r.quantity <= r.minStock)
    .map((r) => ({
      productId: r.productId,
      productName: r.productName,
      sku: r.sku,
      categoryId: r.categoryId,
      categoryName: r.categoryName,
      warehouseId: r.warehouseId,
      warehouseName: r.warehouseName,
      quantity: r.quantity,
      minStock: r.minStock,
      status: r.quantity === 0 ? "Out of Stock" : "Low Stock",
    }));

  return {
    range,
    generatedAt: nowIso(),
    kpis: {
      totalProducts: demoProducts.length,
      totalStockQuantity,
      totalInventoryValue,
      unvaluedStockQuantity: 0,
      lowStockItems: lowStockAlerts.filter((a) => a.quantity > 0).length,
      outOfStockItems: lowStockAlerts.filter((a) => a.quantity === 0).length,
      totalWarehouses: demoWarehouses.length,
      itemBasis: "Per warehouse SKU",
    },
    trends: sampleTrends(range),
    distributions: {
      byCategory: demoCategories.map((c) => ({
        label: c.name,
        quantity: inventory.filter((r) => r.categoryId === c.id).reduce((s, r) => s + r.quantity, 0),
      })),
      byWarehouse: demoWarehouses.map((w) => ({
        label: w.name,
        quantity: inventory.filter((r) => r.warehouseId === w.id).reduce((s, r) => s + r.quantity, 0),
      })),
      stockHealth: {
        healthy: inventory.filter((r) => r.quantity > r.minStock).length,
        lowStock: inventory.filter((r) => r.quantity > 0 && r.quantity <= r.minStock).length,
        outOfStock: inventory.filter((r) => r.quantity === 0).length,
      },
    },
    lowStockAlerts,
    recentMovements: demoMovements.map((m) => ({ ...m, warehouseName: "Central Demo Warehouse" })),
    recentProducts: demoProducts.slice(0, 5).map((p) => {
      const counts = stockMatrix[p.id] ?? { central: 0, north: 0 };
      return {
        ...p,
        categoryName: demoCategories.find((c) => c.id === p.categoryId)?.name ?? "Unassigned",
        stockQuantity: counts.central + counts.north,
      };
    }),
  };
}

export function handleStaticAdminRequest<T>(url: string, init?: RequestInit): T {
  const method = (init?.method ?? "GET").toUpperCase();
  const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
  const path = url.split("?")[0];

  if (path === "/api/workspaces") return [DEMO_WORKSPACE] as T;
  if (path === "/api/workspaces/current" && method === "PATCH") {
    Object.assign(DEMO_WORKSPACE, body);
    return { ...DEMO_WORKSPACE } as T;
  }
  if (path === "/api/workspaces/members") {
    const members: WorkspaceMember[] = [{ id: "mem-1", workspaceId: DEMO_WORKSPACE.id, userId: "demo-user", email: "demo.admin@stockify.test", fullName: "NovaStore Demo Admin", role: "Owner", createdAt: DEMO_WORKSPACE.createdAt }];
    const invitations: WorkspaceInvitation[] = [];
    return { members, invitations } as T;
  }

  if (path === "/api/products" && method === "GET") return [...demoProducts] as T;
  if (path === "/api/products" && method === "POST") {
    const input = body as unknown as ProductInput;
    const created: Product = {
      id: `prod-${Date.now()}`,
      sku: input.sku,
      name: input.name,
      description: input.description,
      price: String(input.price),
      costPrice: input.costPrice === null ? null : String(input.costPrice),
      minStock: input.minStock,
      categoryId: input.categoryId,
      slug: input.slug ?? null,
      isPublished: false,
      publishedAt: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    demoProducts = [created, ...demoProducts];
    return created as T;
  }
  if (path.startsWith("/api/products/") && path.endsWith("/images") && method === "GET") {
    const productId = decodeURIComponent(path.split("/")[3] ?? "");
    return (demoImages[productId] ?? []) as T;
  }
  if (path.startsWith("/api/products/") && method === "PUT") {
    const id = decodeURIComponent(path.split("/")[3] ?? "");
    const input = body as unknown as ProductInput;
    demoProducts = demoProducts.map((p) => p.id === id ? {
      ...p,
      sku: input.sku,
      name: input.name,
      description: input.description,
      price: String(input.price),
      costPrice: input.costPrice === null ? null : String(input.costPrice),
      minStock: input.minStock,
      categoryId: input.categoryId,
      slug: input.slug ?? p.slug,
      isPublished: input.isPublished ?? p.isPublished,
      publishedAt: input.isPublished ? (p.publishedAt ?? nowIso()) : (input.isPublished === false ? null : p.publishedAt),
      updatedAt: nowIso(),
    } : p);
    return demoProducts.find((p) => p.id === id) as T;
  }
  if (path.startsWith("/api/products/") && method === "DELETE") {
    const id = decodeURIComponent(path.split("/")[3] ?? "");
    demoProducts = demoProducts.filter((p) => p.id !== id);
    return { id } as T;
  }

  if (path === "/api/categories" && method === "GET") return [...demoCategories] as T;
  if (path === "/api/warehouses" && method === "GET") return [...demoWarehouses] as T;
  if (path === "/api/inventory" && method === "GET") return buildInventoryRows() as T;
  if (path === "/api/inventory/movements" && method === "GET") return [...demoMovements] as T;
  if (path === "/api/inventory/movements" && method === "POST") {
    const input = body as unknown as StockMovementInput;
    const product = demoProducts.find((p) => p.id === input.productId);
    const current = stockMatrix[input.productId] ?? { central: 0, north: 0 };
    const key = input.warehouseId === "wh-2" ? "north" : "central";
    const qty = input.type === "IN" ? (input.quantity ?? 0) : input.type === "OUT" ? -(input.quantity ?? 0) : ((input.newQuantity ?? current[key]) - current[key]);
    current[key] = Math.max(0, current[key] + qty);
    stockMatrix[input.productId] = current;
    const movement: StockMovement = { id: `mov-${Date.now()}`, productId: input.productId, productName: product?.name ?? "Product", sku: product?.sku ?? "—", type: input.type, quantity: qty, note: input.notes ?? input.reason ?? null, createdAt: nowIso() };
    demoMovements.unshift(movement);
    return movement as T;
  }

  if (path === "/api/analytics") {
    const range = (new URLSearchParams(url.split("?")[1] ?? "").get("range") || "30d") as AnalyticsRange;
    return buildAnalytics(range) as T;
  }
  if (path === "/api/analytics/trends") {
    const range = (new URLSearchParams(url.split("?")[1] ?? "").get("range") || "30d") as AnalyticsRange;
    return { range, trends: buildAnalytics(range).trends } as T;
  }

  if (path === "/api/suppliers") return [...demoSuppliers] as T;
  if (path.startsWith("/api/suppliers/")) {
    const id = decodeURIComponent(path.split("/")[3] ?? "");
    const supplier = demoSuppliers.find((s) => s.id === id) ?? demoSuppliers[0];
    return { supplier, associatedProducts: demoProducts.slice(0, 3), purchaseOrderCount: supplier.purchaseOrderCount, purchasingValue: supplier.purchasingValue, purchaseOrders: [] } as T;
  }
  if (path === "/api/purchase-orders") return [...demoPurchaseOrders] as T;
  if (path.startsWith("/api/purchase-orders/")) {
    const id = decodeURIComponent(path.split("/")[3] ?? "");
    const summary = demoPurchaseOrders.find((p) => p.id === id) ?? demoPurchaseOrders[0];
    const detail: PurchaseOrderDetail = { ...summary, supplier: demoSuppliers[0], items: [{ id: "poi-1", purchaseOrderId: summary.id, productId: "prod-3", productName: "USB-C Hub", sku: "NOV-HUB-001", quantity: 8, receivedQuantity: 0, unitCost: "26.00", lineTotal: 208 }], receipts: [] };
    return detail as T;
  }

  if (path === "/api/orders") return [...demoOrders] as T;
  if (path.startsWith("/api/orders/")) {
    const id = decodeURIComponent(path.split("/")[3] ?? "");
    const order = demoOrders.find((o) => o.id === id) ?? demoOrders[0];
    const detail: CustomerOrderDetail = {
      ...order,
      items: [{ id: "oi-1", productName: "Mechanical Keyboard", productSku: "NOV-KEY-001", productSlug: "mechanical-keyboard", quantity: 1, unitPrice: "79.00", lineTotal: "79.00" }, { id: "oi-2", productName: "Wireless Mouse", productSku: "NOV-MOU-001", productSlug: "wireless-mouse", quantity: 1, unitPrice: "24.90", lineTotal: "24.90" }],
      history: [{ id: "oh-1", fromStatus: null, toStatus: "PENDING_PAYMENT", note: "Demo order created", createdAt: order.createdAt }],
    };
    return detail as T;
  }

  if (path === "/api/notifications") {
    const notifications: StockifyNotification[] = [
      { id: "not-1", workspaceId: DEMO_WORKSPACE.id, userId: "demo-user", kind: "LOW_STOCK", title: "Low stock alert", message: "Mechanical Keyboard (NOV-KEY-001) is at 4 units.", link: "Low Stock Alerts", readAt: null, createdAt: nowIso() },
    ];
    return { notifications, unreadCount: 1 } as T;
  }
  if (path === "/api/notifications/preferences") {
    const prefs: NotificationPreferences = { lowStockAlerts: true, outOfStockAlerts: true, purchaseOrderUpdates: true, inventoryMovements: true };
    return prefs as T;
  }
  if (path === "/api/audit-logs") {
    const page: AuditLogPage = {
      entries: [{ id: "aud-1", workspaceId: DEMO_WORKSPACE.id, userId: "demo-user", userEmail: "demo.admin@stockify.test", userName: "NovaStore Demo Admin", action: "Published", module: "Products", recordId: "prod-1", description: "Published Wireless Mouse to NovaStore storefront", createdAt: nowIso() }],
      page: 1, pageSize: 20, total: 1, pageCount: 1, filters: { users: [], modules: ["Products"], actions: ["Published"] },
    };
    return page as T;
  }

  throw new Error(`Demo mode: ${method} ${path} is read-only without a live API.`);
}
