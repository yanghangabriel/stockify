import {
  createCategory,
  createProduct,
  createWarehouse,
  getCategories,
  getProductImages,
  getProducts,
  getWarehouses,
  recordStockMovement,
  updateProduct,
  updateProductImage,
  updateWorkspace,
  uploadProductImage,
  type Product,
  type Workspace,
} from "./productService";

interface DemoProductTemplate {
  sku: string;
  name: string;
  slug: string;
  category: string;
  price: number;
  costPrice: number;
  minStock: number;
  centralQty: number;
  northQty: number;
  isPublished: boolean;
  description: string;
  imagePath?: string;
}

const DEMO_CATEGORIES = [
  { name: "Computer Accessories", description: "Mice, keyboards, hubs, and everyday computer peripherals." },
  { name: "Workspace", description: "Stands, monitors, lighting, and desk essentials." },
  { name: "Audio & Video", description: "Headphones, webcams, and collaboration gear." },
] as const;

const DEMO_WAREHOUSES = [
  { name: "Central Demo Warehouse", location: "Nova City" },
  { name: "North Demo Warehouse", location: "North District" },
] as const;

// Mirrors DEMO_DATA.md (NovaTech Supplies fictional demo catalog).
export const DEMO_PRODUCTS: readonly DemoProductTemplate[] = [
  {
    sku: "NOV-MOU-001",
    name: "Wireless Mouse",
    slug: "wireless-mouse",
    category: "Computer Accessories",
    price: 24.9,
    costPrice: 12.0,
    minStock: 8,
    centralQty: 14,
    northQty: 10,
    isPublished: true,
    description: "Quiet wireless mouse with adjustable sensitivity and a compact receiver.",
    imagePath: "/demo-products/wireless-mouse.jpg",
  },
  {
    sku: "NOV-KEY-001",
    name: "Mechanical Keyboard",
    slug: "mechanical-keyboard",
    category: "Computer Accessories",
    price: 79.0,
    costPrice: 43.0,
    minStock: 5,
    centralQty: 4,
    northQty: 0,
    isPublished: true,
    description: "Compact mechanical keyboard with tactile switches and a detachable cable.",
    imagePath: "/demo-products/mechanical-keyboard.jpg",
  },
  {
    sku: "NOV-HUB-001",
    name: "USB-C Hub",
    slug: "usb-c-hub",
    category: "Computer Accessories",
    price: 49.5,
    costPrice: 27.0,
    minStock: 6,
    centralQty: 0,
    northQty: 0,
    isPublished: true,
    description: "Multi-port USB-C hub for monitors, accessories, and everyday desk setups.",
    imagePath: "/demo-products/usb-c-hub.jpg",
  },
  {
    sku: "NOV-STN-001",
    name: "Laptop Stand",
    slug: "laptop-stand",
    category: "Workspace",
    price: 34.0,
    costPrice: 17.0,
    minStock: 4,
    centralQty: 7,
    northQty: 4,
    isPublished: true,
    description: "Adjustable aluminium stand that raises a laptop for a more comfortable desk.",
    imagePath: "/demo-products/adjustable-laptop-stand.jpg",
  },
  {
    sku: "NOV-AUD-001",
    name: "Wireless Headphones",
    slug: "wireless-headphones",
    category: "Audio & Video",
    price: 129.0,
    costPrice: 76.0,
    minStock: 5,
    centralQty: 3,
    northQty: 4,
    isPublished: true,
    description: "Over-ear wireless headphones for focused work and calls.",
    imagePath: "/demo-products/wireless-headphones.jpg",
  },
  {
    sku: "NOV-MON-001",
    name: "Monitor",
    slug: "monitor",
    category: "Workspace",
    price: 249.0,
    costPrice: 181.0,
    minStock: 3,
    centralQty: 2,
    northQty: 0,
    isPublished: true,
    description: "27-inch productivity monitor with an adjustable tilt stand.",
    imagePath: "/demo-products/monitor.jpg",
  },
  {
    sku: "NOV-CAM-001",
    name: "Webcam",
    slug: "webcam",
    category: "Audio & Video",
    price: 59.0,
    costPrice: 31.0,
    minStock: 4,
    centralQty: 6,
    northQty: 0,
    isPublished: false,
    description: "Full HD webcam with an integrated privacy shutter.",
    imagePath: "/demo-products/webcam.jpg",
  },
  {
    sku: "NOV-LMP-001",
    name: "Desk Lamp",
    slug: "desk-lamp",
    category: "Workspace",
    price: 39.0,
    costPrice: 18.0,
    minStock: 3,
    centralQty: 5,
    northQty: 0,
    isPublished: false,
    description: "Dimmable task lamp with a flexible neck and warm or cool light.",
  },
];

export const DEFAULT_DEMO_STOREFRONT_SLUG = "novatech-demo";

export interface DemoCatalogResult {
  categoriesCreated: number;
  warehousesCreated: number;
  productsCreated: number;
  productsPublished: number;
  productsSkipped: number;
  stockMovementsRecorded: number;
  imagesAttached: number;
  imageWarning: string | null;
  storefrontSlug: string | null;
  storefrontEnabled: boolean;
  storefrontWarning: string | null;
}

export interface AttachDemoImagesResult {
  attached: number;
  skipped: number;
  warning: string | null;
}

export async function attachDemoProductImages(products: Product[]): Promise<AttachDemoImagesResult> {
  const bySku = new Map(DEMO_PRODUCTS.filter((p) => p.imagePath).map((p) => [p.sku.toUpperCase(), p]));
  const bySlug = new Map(DEMO_PRODUCTS.filter((p) => p.imagePath).map((p) => [p.slug.toLowerCase(), p]));

  let attached = 0;
  let skipped = 0;
  const failures: string[] = [];

  for (const product of products) {
    const template = bySku.get(product.sku.trim().toUpperCase())
      ?? (product.slug ? bySlug.get(product.slug.trim().toLowerCase()) : undefined);
    if (!template?.imagePath) continue;

    try {
      const existing = await getProductImages(product.id);
      const altText = `${product.name} — NovaTech Supplies demo product photo`;
      if (existing.some((image) => image.altText === altText)) {
        skipped += 1;
        continue;
      }

      const response = await fetch(template.imagePath);
      if (!response.ok) throw new Error(`Missing demo image asset (${template.imagePath})`);
      const blob = await response.blob();
      const mediaType = blob.type.toLowerCase();
      const extension = mediaType === "image/png" ? "png"
        : mediaType === "image/webp" ? "webp"
          : mediaType === "image/jpeg" ? "jpg" : null;
      if (!extension) throw new Error(`Unsupported demo image type (${mediaType || "unknown"})`);
      const file = new File([blob], `${template.slug}.${extension}`, { type: mediaType });
      const uploaded = await uploadProductImage(product.id, file, () => {});
      await updateProductImage(product.id, uploaded.id, {
        altText,
        isPrimary: existing.length === 0,
        sortOrder: existing.length > 0 ? Math.max(...existing.map((image) => image.sortOrder)) + 1 : 0,
      });
      attached += 1;
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "Unknown image attachment error";
      failures.push(`${product.name} (${reason})`);
    }
  }

  const warning = failures.length > 0 ? `Could not attach demo photos for ${failures.join(", ")}.` : null;
  return { attached, skipped, warning };
}

export async function loadDemoCatalog(workspace: Workspace | null): Promise<DemoCatalogResult> {
  const [existingCategories, existingWarehouses, existingProducts] = await Promise.all([
    getCategories(),
    getWarehouses(),
    getProducts(),
  ]);

  const categoryIds = new Map(existingCategories.map((c) => [c.name.trim().toLowerCase(), c.id]));
  let categoriesCreated = 0;
  for (const cat of DEMO_CATEGORIES) {
    const key = cat.name.toLowerCase();
    if (!categoryIds.has(key)) {
      const created = await createCategory({ name: cat.name, description: cat.description });
      categoryIds.set(key, created.id);
      categoriesCreated += 1;
    }
  }

  const warehouseIds = new Map(existingWarehouses.map((w) => [w.name.trim().toLowerCase(), w.id]));
  let warehousesCreated = 0;
  for (const wh of DEMO_WAREHOUSES) {
    const key = wh.name.toLowerCase();
    if (!warehouseIds.has(key)) {
      const created = await createWarehouse({ name: wh.name, location: wh.location });
      warehouseIds.set(key, created.id);
      warehousesCreated += 1;
    }
  }

  const centralId = warehouseIds.get("central demo warehouse");
  const northId = warehouseIds.get("north demo warehouse");
  const existingSkus = new Set(existingProducts.map((p) => p.sku.trim().toUpperCase()));

  let productsCreated = 0;
  let productsPublished = 0;
  let productsSkipped = 0;
  let stockMovementsRecorded = 0;

  for (const template of DEMO_PRODUCTS) {
    if (existingSkus.has(template.sku.toUpperCase())) {
      productsSkipped += 1;
      continue;
    }

    const categoryId = categoryIds.get(template.category.toLowerCase()) ?? null;
    const baseInput = {
      sku: template.sku,
      name: template.name,
      description: template.description,
      price: template.price,
      costPrice: template.costPrice,
      minStock: template.minStock,
      categoryId,
    };

    const created = await createProduct(baseInput);
    productsCreated += 1;
    existingSkus.add(template.sku.toUpperCase());

    // POST /api/products always starts products as drafts; update to attach slug and publish.
    await updateProduct(created.id, {
      ...baseInput,
      slug: template.slug,
      isPublished: template.isPublished,
    });
    if (template.isPublished) productsPublished += 1;

    if (centralId && template.centralQty > 0) {
      await recordStockMovement({
        type: "IN",
        productId: created.id,
        warehouseId: centralId,
        quantity: template.centralQty,
        notes: "DEMO opening stock",
      });
      stockMovementsRecorded += 1;
    }
    if (northId && template.northQty > 0) {
      await recordStockMovement({
        type: "IN",
        productId: created.id,
        warehouseId: northId,
        quantity: template.northQty,
        notes: "DEMO opening stock",
      });
      stockMovementsRecorded += 1;
    }
  }

  const allProductsAfterLoad = await getProducts();
  const imageResult = await attachDemoProductImages(allProductsAfterLoad);

  let storefrontSlug = workspace?.storefrontSlug ?? null;
  let storefrontEnabled = workspace?.storefrontEnabled ?? false;
  let storefrontWarning: string | null = null;

  if (workspace && (!storefrontEnabled || !storefrontSlug)) {
    const targetSlug = storefrontSlug || DEFAULT_DEMO_STOREFRONT_SLUG;
    try {
      const updated = await updateWorkspace({
        storefrontSlug: targetSlug,
        storefrontEnabled: true,
        description: workspace.description?.trim() || "Thoughtful tools for modern workspaces.",
      });
      storefrontSlug = updated.storefrontSlug;
      storefrontEnabled = updated.storefrontEnabled;
    } catch (cause) {
      storefrontWarning = cause instanceof Error
        ? `Products loaded, but storefront could not be auto-enabled: ${cause.message}`
        : "Products loaded, but storefront could not be auto-enabled. Enable it in Storefront settings.";
    }
  }

  return {
    categoriesCreated,
    warehousesCreated,
    productsCreated,
    productsPublished,
    productsSkipped,
    stockMovementsRecorded,
    imagesAttached: imageResult.attached,
    imageWarning: imageResult.warning,
    storefrontSlug,
    storefrontEnabled,
    storefrontWarning,
  };
}

export function formatDemoCatalogSummary(result: DemoCatalogResult): string {
  if (result.productsCreated === 0) {
    const parts = ["All 8 demo products already exist in this workspace."];
    if (result.imagesAttached > 0) parts.push(`Attached ${result.imagesAttached} demo photo${result.imagesAttached === 1 ? "" : "s"}.`);
    if (result.storefrontEnabled && result.storefrontSlug) {
      parts.push(`Storefront: /${result.storefrontSlug}.`);
    }
    if (result.imageWarning) parts.push(result.imageWarning);
    if (result.storefrontWarning) parts.push(result.storefrontWarning);
    return parts.join(" ");
  }

  const parts = [
    `Loaded ${result.productsCreated} demo product${result.productsCreated === 1 ? "" : "s"} (${result.productsPublished} published for the storefront)`,
  ];
  if (result.categoriesCreated > 0) parts.push(`${result.categoriesCreated} categor${result.categoriesCreated === 1 ? "y" : "ies"}`);
  if (result.warehousesCreated > 0) parts.push(`${result.warehousesCreated} warehouse${result.warehousesCreated === 1 ? "" : "s"}`);
  if (result.stockMovementsRecorded > 0) parts.push(`${result.stockMovementsRecorded} opening stock movement${result.stockMovementsRecorded === 1 ? "" : "s"}`);
  if (result.imagesAttached > 0) parts.push(`${result.imagesAttached} product photo${result.imagesAttached === 1 ? "" : "s"}`);

  let message = `${parts.join(", ")}.`;
  if (result.productsSkipped > 0) message += ` Skipped ${result.productsSkipped} existing SKU${result.productsSkipped === 1 ? "" : "s"}.`;
  if (result.storefrontEnabled && result.storefrontSlug) message += ` Storefront: /${result.storefrontSlug}.`;
  if (result.imageWarning) message += ` ${result.imageWarning}`;
  if (result.storefrontWarning) message += ` ${result.storefrontWarning}`;
  return message;
}
