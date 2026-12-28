import type {
  Availability,
  CheckoutInput,
  CheckoutResult,
  DemoPaymentMethod,
  DemoPaymentResult,
  DemoPaymentScenario,
  ProductPage,
  PublicCategory,
  PublicProduct,
  PublicProductDetail,
  PublicStore,
  TrackedOrder,
} from "./api";

const DEMO_STORE_SLUG = "novatech-demo";
const DEMO_ORDERS_KEY = "stockify:static-demo-orders:v1";

const assetUrl = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, "")}`;

const DEMO_STORE: PublicStore = {
  storeName: "NovaStore",
  storefrontSlug: DEMO_STORE_SLUG,
  description: "Thoughtful tools for modern workspaces. Static portfolio demo running on GitHub Pages.",
};

const DEMO_CATEGORIES: PublicCategory[] = [
  { id: "00000000-0000-4000-8000-000000000001", name: "Computer Accessories", description: "Mice, keyboards, hubs, and everyday computer peripherals." },
  { id: "00000000-0000-4000-8000-000000000002", name: "Workspace", description: "Stands, monitors, lighting, and desk essentials." },
  { id: "00000000-0000-4000-8000-000000000003", name: "Audio & Video", description: "Headphones, webcams, and collaboration gear." },
];

type StaticProductRecord = PublicProductDetail;

const DEMO_PRODUCTS: StaticProductRecord[] = [
  {
    id: "10000000-0000-4000-8000-000000000001",
    name: "Wireless Mouse",
    slug: "wireless-mouse",
    sku: "NOV-MOU-001",
    description: "Quiet wireless mouse with adjustable sensitivity and a compact receiver.",
    price: "24.90",
    category: DEMO_CATEGORIES[0],
    availability: "IN_STOCK",
    primaryImage: { altText: "Wireless Mouse", sortOrder: 0, isPrimary: true, url: assetUrl("demo-products/wireless-mouse.jpg") },
    images: [{ altText: "Wireless Mouse", sortOrder: 0, isPrimary: true, url: assetUrl("demo-products/wireless-mouse.jpg") }],
  },
  {
    id: "10000000-0000-4000-8000-000000000002",
    name: "Mechanical Keyboard",
    slug: "mechanical-keyboard",
    sku: "NOV-KEY-001",
    description: "Compact mechanical keyboard with tactile switches and a detachable cable.",
    price: "79.00",
    category: DEMO_CATEGORIES[0],
    availability: "LOW_STOCK",
    primaryImage: { altText: "Mechanical Keyboard", sortOrder: 0, isPrimary: true, url: assetUrl("demo-products/mechanical-keyboard.png") },
    images: [{ altText: "Mechanical Keyboard", sortOrder: 0, isPrimary: true, url: assetUrl("demo-products/mechanical-keyboard.png") }],
  },
  {
    id: "10000000-0000-4000-8000-000000000003",
    name: "USB-C Hub",
    slug: "usb-c-hub",
    sku: "NOV-HUB-001",
    description: "Multi-port USB-C hub for monitors, accessories, and everyday desk setups.",
    price: "49.50",
    category: DEMO_CATEGORIES[0],
    availability: "OUT_OF_STOCK",
    primaryImage: { altText: "USB-C Hub", sortOrder: 0, isPrimary: true, url: assetUrl("demo-products/usb-c-hub.jpg") },
    images: [{ altText: "USB-C Hub", sortOrder: 0, isPrimary: true, url: assetUrl("demo-products/usb-c-hub.jpg") }],
  },
  {
    id: "10000000-0000-4000-8000-000000000004",
    name: "Laptop Stand",
    slug: "laptop-stand",
    sku: "NOV-STN-001",
    description: "Adjustable aluminium stand that raises a laptop for a more comfortable desk.",
    price: "34.00",
    category: DEMO_CATEGORIES[1],
    availability: "IN_STOCK",
    primaryImage: { altText: "Laptop Stand", sortOrder: 0, isPrimary: true, url: assetUrl("demo-products/adjustable-laptop-stand.png") },
    images: [{ altText: "Laptop Stand", sortOrder: 0, isPrimary: true, url: assetUrl("demo-products/adjustable-laptop-stand.png") }],
  },
  {
    id: "10000000-0000-4000-8000-000000000005",
    name: "Wireless Headphones",
    slug: "wireless-headphones",
    sku: "NOV-AUD-001",
    description: "Over-ear wireless headphones for focused work and calls.",
    price: "129.00",
    category: DEMO_CATEGORIES[2],
    availability: "IN_STOCK",
    primaryImage: { altText: "Wireless Headphones", sortOrder: 0, isPrimary: true, url: assetUrl("demo-products/wireless-headphones.jpg") },
    images: [{ altText: "Wireless Headphones", sortOrder: 0, isPrimary: true, url: assetUrl("demo-products/wireless-headphones.jpg") }],
  },
  {
    id: "10000000-0000-4000-8000-000000000006",
    name: "Monitor",
    slug: "monitor",
    sku: "NOV-MON-001",
    description: "27-inch productivity monitor with an adjustable tilt stand.",
    price: "249.00",
    category: DEMO_CATEGORIES[1],
    availability: "LOW_STOCK",
    primaryImage: { altText: "Monitor", sortOrder: 0, isPrimary: true, url: assetUrl("demo-products/monitor.jpg") },
    images: [{ altText: "Monitor", sortOrder: 0, isPrimary: true, url: assetUrl("demo-products/monitor.jpg") }],
  },
];

type StoredDemoOrder = TrackedOrder & { trackingToken: string };

function readDemoOrders(): StoredDemoOrder[] {
  try {
    const raw = window.localStorage.getItem(DEMO_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed as StoredDemoOrder[] : [];
  } catch {
    return [];
  }
}

function writeDemoOrders(orders: StoredDemoOrder[]) {
  try {
    window.localStorage.setItem(DEMO_ORDERS_KEY, JSON.stringify(orders.slice(0, 25)));
  } catch {
    // Ignore storage quota issues in static preview mode.
  }
}

function assertDemoSlug(slug: string, onNotFound: () => never) {
  if (slug !== DEMO_STORE_SLUG && slug !== "novastore") onNotFound();
}

export function staticGetStore(slug: string, fail: (msg: string, status: number) => never): PublicStore {
  assertDemoSlug(slug, () => fail("Storefront not found", 404));
  return { ...DEMO_STORE, storefrontSlug: slug };
}

export function staticGetCategories(slug: string, fail: (msg: string, status: number) => never): PublicCategory[] {
  assertDemoSlug(slug, () => fail("Storefront not found", 404));
  return DEMO_CATEGORIES;
}

export function staticGetProducts(
  slug: string,
  params: URLSearchParams,
  fail: (msg: string, status: number) => never,
): ProductPage {
  assertDemoSlug(slug, () => fail("Storefront not found", 404));
  const search = (params.get("search") ?? "").trim().toLowerCase();
  const categoryId = params.get("categoryId") ?? "";
  const sort = params.get("sort") ?? "newest";
  const page = Math.max(1, Number(params.get("page") || 1));
  const limit = Math.max(1, Math.min(100, Number(params.get("limit") || 12)));

  let list = DEMO_PRODUCTS.filter((product) => {
    if (params.has("minPrice") && Number(product.price) < Number(params.get("minPrice"))) return false;
    if (params.has("maxPrice") && Number(product.price) > Number(params.get("maxPrice"))) return false;
    if (categoryId && product.category?.id !== categoryId) return false;
    if (search && !product.name.toLowerCase().includes(search) && !product.sku.toLowerCase().includes(search)) return false;
    return true;
  });

  list = [...list].sort((a, b) => {
    if (sort === "name") return a.name.localeCompare(b.name);
    if (sort === "price_asc") return Number(a.price) - Number(b.price) || a.name.localeCompare(b.name);
    if (sort === "price_desc") return Number(b.price) - Number(a.price) || a.name.localeCompare(b.name);
    return b.id.localeCompare(a.id);
  });

  const total = list.length;
  const start = (page - 1) * limit;
  const data: PublicProduct[] = list.slice(start, start + limit).map(({ images: _images, ...product }) => product);
  return {
    data,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export function staticGetProduct(
  slug: string,
  productSlug: string,
  fail: (msg: string, status: number) => never,
): PublicProductDetail {
  assertDemoSlug(slug, () => fail("Product not found", 404));
  const product = DEMO_PRODUCTS.find((entry) => entry.slug === productSlug);
  if (!product) fail("Product not found", 404);
  return product;
}

export function staticCreateOrder(
  slug: string,
  input: CheckoutInput,
  fail: (msg: string, status: number) => never,
): CheckoutResult {
  assertDemoSlug(slug, () => fail("Storefront not found", 404));
  const orders = readDemoOrders();
  const existing = orders.find((entry) => entry.trackingToken === input.trackingToken);
  if (existing) return existing;

  const items = input.items.map((line) => {
    const product = DEMO_PRODUCTS.find((entry) => entry.id === line.productId);
    if (!product || (product.availability as Availability) === "OUT_OF_STOCK") {
      fail("One or more items in your bag are unavailable.", 409);
    }
    const lineTotal = (Number(product.price) * line.quantity).toFixed(2);
    return {
      productName: product.name,
      productSku: product.sku,
      productSlug: product.slug,
      quantity: line.quantity,
      unitPrice: product.price,
      lineTotal,
    };
  });

  const subtotal = items.reduce((sum, item) => sum + Number(item.lineTotal), 0).toFixed(2);
  const orderNumber = `DEMO-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const created: StoredDemoOrder = {
    orderNumber,
    status: "PENDING_PAYMENT",
    paymentStatus: "UNPAID",
    subtotal,
    shippingFee: "0.00",
    total: subtotal,
    createdAt: new Date().toISOString(),
    paymentMethod: null,
    demoPaymentReference: null,
    isDemo: true,
    items,
    trackingToken: input.trackingToken,
  };
  writeDemoOrders([created, ...orders]);
  return created;
}

export function staticTrackOrder(
  slug: string,
  orderNumber: string,
  trackingToken: string,
  fail: (msg: string, status: number) => never,
): TrackedOrder {
  assertDemoSlug(slug, () => fail("Order not found", 404));
  const order = readDemoOrders().find((entry) => entry.orderNumber === orderNumber && entry.trackingToken === trackingToken);
  if (!order) fail("Order not found in this browser's demo history.", 404);
  const { trackingToken: _token, ...tracked } = order;
  return tracked;
}

export function staticSimulateDemoPayment(
  slug: string,
  input: { orderNumber: string; trackingToken: string; idempotencyKey: string; paymentMethod: DemoPaymentMethod; scenario: DemoPaymentScenario },
  fail: (msg: string, status: number) => never,
): DemoPaymentResult {
  assertDemoSlug(slug, () => fail("Order not found", 404));
  const orders = readDemoOrders();
  const index = orders.findIndex((entry) => entry.orderNumber === input.orderNumber && entry.trackingToken === input.trackingToken);
  if (index < 0) fail("Order not found in this browser's demo history.", 404);

  const paymentStatus = input.scenario === "success"
    ? "DEMO_SUCCESS"
    : input.scenario === "cancelled"
      ? "DEMO_CANCELLED"
      : "DEMO_FAILED";
  const transactionReference = `DEMO-TX-${input.idempotencyKey.slice(0, 10).toUpperCase()}`;
  const updated: StoredDemoOrder = {
    ...orders[index],
    paymentStatus,
    paymentMethod: input.paymentMethod,
    demoPaymentReference: transactionReference,
    isDemo: true,
  };
  orders[index] = updated;
  writeDemoOrders(orders);

  return {
    isDemo: true,
    orderNumber: updated.orderNumber,
    orderStatus: updated.status,
    paymentMethod: input.paymentMethod,
    paymentStatus,
    transactionReference,
    total: updated.total,
    createdAt: updated.createdAt,
    reason: input.scenario === "failure"
      ? "Simulated payment decline (no real charge attempted)."
      : input.scenario === "cancelled"
        ? "Simulated cancellation by customer."
        : null,
    items: updated.items,
  };
}
