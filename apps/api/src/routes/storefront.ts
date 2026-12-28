import { Router, type RequestHandler } from "express";
import { and, or } from "@prisma/orm-postgres/orm-client";
import { db } from "../prisma/db.js";
import { createProductImageStorage, type ProductImageStorage } from "../services/productImageStorage.js";

type StorefrontDb = typeof db;
type RouterOptions = {
  dbClient?: StorefrontDb;
  getStorage?: () => ProductImageStorage | null;
  now?: () => number;
};

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SORTS = ["name", "price_asc", "price_desc", "newest"] as const;
type Sort = typeof SORTS[number];
type Availability = "OUT_OF_STOCK" | "LOW_STOCK" | "IN_STOCK";

function fail(res: Parameters<RequestHandler>[1], status: number, message: string) {
  res.status(status).json({ success: false, message });
}

function param(req: Parameters<RequestHandler>[0], key: string): string {
  const value = req.params[key];
  return typeof value === "string" ? value : "";
}

function publicCategory(category: { id: string; name: string; description: string | null }) {
  return { id: category.id, name: category.name, description: category.description };
}

function publicProduct(product: {
  id: string; name: string; slug: string | null; sku: string; description: string | null;
  price: unknown; categoryId: string | null;
}, category: ReturnType<typeof publicCategory> | null, availability: Availability) {
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    sku: product.sku,
    description: product.description,
    price: String(product.price),
    category,
    availability,
  };
}

function availabilityFor(productId: string, minStock: number, inventory: Array<{ productId: string; warehouseId: string; quantity: number }>, warehouseIds: Set<string>): Availability {
  const totalStock = inventory.reduce((total, row) =>
    row.productId === productId && warehouseIds.has(row.warehouseId) ? total + row.quantity : total, 0);
  if (totalStock <= 0) return "OUT_OF_STOCK";
  return totalStock <= minStock ? "LOW_STOCK" : "IN_STOCK";
}

async function loadPublicAvailability(
  dbClient: StorefrontDb,
  workspaceId: string,
  productIds: string[],
) {
  if (productIds.length === 0) return { inventory: [], warehouseIds: new Set<string>() };
  const [warehouses, inventory] = await Promise.all([
    dbClient.orm.public.Warehouse.where({ workspaceId }).all(),
    dbClient.orm.public.Inventory.where((row) => and(
      row.productId.in(productIds),
      or(row.workspaceId.eq(workspaceId), row.workspaceId.isNull()),
    )).all(),
  ]);
  return { inventory, warehouseIds: new Set(warehouses.map((warehouse) => warehouse.id)) };
}

function publicRateLimit(now: () => number): RequestHandler {
  const buckets = new Map<string, { start: number; count: number }>();
  return (req, res, next) => {
    const current = now();
    const key = req.ip || "unknown";
    let bucket = buckets.get(key);
    if (!bucket || current - bucket.start >= 60_000) bucket = { start: current, count: 0 };
    bucket.count += 1;
    buckets.set(key, bucket);
    if (buckets.size > 10_000) {
      for (const [ip, value] of buckets) if (current - value.start >= 60_000) buckets.delete(ip);
    }
    res.setHeader("RateLimit-Limit", "120");
    res.setHeader("RateLimit-Remaining", String(Math.max(0, 120 - bucket.count)));
    if (bucket.count > 120) {
      res.setHeader("Retry-After", "60");
      fail(res, 429, "Too many storefront requests. Please try again shortly.");
      return;
    }
    next();
  };
}

export function createStorefrontRouter(options: RouterOptions = {}) {
  const router = Router();
  const dbClient = options.dbClient ?? db;
  const getStorage = options.getStorage ?? createProductImageStorage;
  // Storefront inventory, publication and image URLs are live data. Avoid browser,
  // proxy and CDN caching so every read reflects the database's current state.
  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.setHeader("Pragma", "no-cache");
    next();
  });
  router.use(publicRateLimit(options.now ?? Date.now));

  async function enabledWorkspace(slug: string) {
    if (slug.length > 63 || !SLUG.test(slug)) return null;
    const workspace = await dbClient.orm.public.Workspace.first({ storefrontSlug: slug, storefrontEnabled: true });
    return workspace;
  }

  router.get("/:workspaceSlug", async (req, res) => {
    try {
      const workspace = await enabledWorkspace(param(req, "workspaceSlug"));
      if (!workspace) { fail(res, 404, "Storefront not found"); return; }
      res.json({ success: true, data: {
        storeName: workspace.name,
        storefrontSlug: workspace.storefrontSlug,
        description: workspace.description,
      } });
    } catch {
      fail(res, 500, "Could not load storefront");
    }
  });

  router.get("/:workspaceSlug/products", async (req, res) => {
    try {
      const workspace = await enabledWorkspace(param(req, "workspaceSlug"));
      if (!workspace) { fail(res, 404, "Storefront not found"); return; }

      const rawPage = req.query.page ?? "1";
      const rawLimit = req.query.limit ?? "20";
      const page = typeof rawPage === "string" && /^\d+$/.test(rawPage) ? Number(rawPage) : NaN;
      const limit = typeof rawLimit === "string" && /^\d+$/.test(rawLimit) ? Number(rawLimit) : NaN;
      if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        fail(res, 400, "Page must be a positive number and limit must be between 1 and 100"); return;
      }
      const searchValue = req.query.search;
      if (searchValue !== undefined && (typeof searchValue !== "string" || searchValue.length > 120 || /[\u0000-\u001f\u007f]/.test(searchValue))) {
        fail(res, 400, "Search must be 120 characters or fewer"); return;
      }
      const categoryValue = req.query.categoryId;
      if (categoryValue !== undefined && (typeof categoryValue !== "string" || !UUID.test(categoryValue))) {
        fail(res, 400, "Category ID is invalid"); return;
      }
      const { minPrice, maxPrice } = req.query;
      for (const price of [minPrice, maxPrice]) {
        if (price !== undefined && (typeof price !== "string" || !/^\d{1,8}(?:\.\d{1,2})?$/.test(price))) {
          fail(res, 400, "Invalid price filter"); return;
        }
      }
      if (Number(minPrice) > Number(maxPrice)) {
        fail(res, 400, "Minimum price exceeds maximum price"); return;
      }
      const sortValue = req.query.sort ?? "newest";
      if (typeof sortValue !== "string" || !SORTS.includes(sortValue as Sort)) {
        fail(res, 400, "Sort must be name, price_asc, price_desc, or newest"); return;
      }

      const search = typeof searchValue === "string" ? searchValue.trim().replace(/[\\%_]/g, "\\$&") : "";
      let filtered = dbClient.orm.public.Product.where((product) => and(
        product.workspaceId.eq(workspace.id),
        product.isPublished.eq(true),
      ));
      if (search) filtered = filtered.where((product) => or(product.name.ilike(`%${search}%`), product.sku.ilike(`%${search}%`)));
      if (typeof categoryValue === "string") filtered = filtered.where((product) => product.categoryId.eq(categoryValue));

      if (typeof minPrice === "string") filtered = filtered.where((product) => product.price.gte(minPrice));
      if (typeof maxPrice === "string") filtered = filtered.where((product) => product.price.lte(maxPrice));

      const total = await filtered.aggregate((aggregate) => ({ total: aggregate.count() }));
      let ordered = filtered;
      switch (sortValue as Sort) {
        case "name": ordered = ordered.orderBy((product) => product.name.asc()); break;
        case "price_asc": ordered = ordered.orderBy([(product) => product.price.asc(), (product) => product.name.asc()]); break;
        case "price_desc": ordered = ordered.orderBy([(product) => product.price.desc(), (product) => product.name.asc()]); break;
        default: ordered = ordered.orderBy((product) => product.createdAt.desc());
      }
      const products = await ordered.limit(limit).offset((page - 1) * limit).all();
      const categoryIds = [...new Set(products.flatMap((product) => product.categoryId ? [product.categoryId] : []))];
      const [workspaceCategories, sharedCategories, availability, images] = await Promise.all([
        dbClient.orm.public.Category.where({ workspaceId: workspace.id }).all(),
        dbClient.orm.public.Category.where({ workspaceId: null }).all(),
        loadPublicAvailability(dbClient, workspace.id, products.map((product) => product.id)),
        products.length
          ? dbClient.orm.public.ProductImage.where((image) => image.productId.in(products.map((product) => product.id)))
            .orderBy([(image) => image.sortOrder.asc(), (image) => image.createdAt.asc()]).all()
          : Promise.resolve([]),
      ]);
      const categoryMap = new Map([...workspaceCategories, ...sharedCategories].filter((category) => categoryIds.includes(category.id)).map((category) => [category.id, publicCategory(category)]));
      const primaryImages = new Map<string, (typeof images)[number]>();
      for (const image of images) {
        const current = primaryImages.get(image.productId);
        if (!current || image.isPrimary) primaryImages.set(image.productId, image);
      }
      const storage = images.length ? getStorage() : null;
      if (images.length && !storage) { fail(res, 503, "Product images are temporarily unavailable"); return; }
      const data = await Promise.all(products.map(async (product) => ({
        ...publicProduct(
        product,
        product.categoryId ? categoryMap.get(product.categoryId) ?? null : null,
        availabilityFor(product.id, product.minStock, availability.inventory, availability.warehouseIds),
        ),
        primaryImage: storage && primaryImages.has(product.id)
          ? {
            altText: primaryImages.get(product.id)!.altText,
            url: await storage.createSignedUrl(primaryImages.get(product.id)!.storagePath),
          }
          : null,
      })));
      res.json({ success: true, data, pagination: { page, limit, total: total.total, totalPages: Math.ceil(total.total / limit) } });
    } catch {
      fail(res, 500, "Could not load storefront products");
    }
  });

  router.get("/:workspaceSlug/products/:productSlug", async (req, res) => {
    try {
      const workspace = await enabledWorkspace(param(req, "workspaceSlug"));
      const productSlug = param(req, "productSlug");
      if (!workspace || productSlug.length > 100 || !SLUG.test(productSlug)) { fail(res, 404, "Product not found"); return; }
      const product = await dbClient.orm.public.Product.first({ workspaceId: workspace.id, slug: productSlug, isPublished: true });
      if (!product) { fail(res, 404, "Product not found"); return; }

      const [images, availability] = await Promise.all([
        dbClient.orm.public.ProductImage.where({ productId: product.id })
          .orderBy([(image) => image.sortOrder.asc(), (image) => image.createdAt.asc()]).all(),
        loadPublicAvailability(dbClient, workspace.id, [product.id]),
      ]);
      const storage = images.length ? getStorage() : null;
      if (images.length && !storage) { fail(res, 503, "Product images are temporarily unavailable"); return; }
      const gallery = storage ? await Promise.all(images.map(async (image) => ({
        altText: image.altText,
        sortOrder: image.sortOrder,
        isPrimary: image.isPrimary,
        url: await storage.createSignedUrl(image.storagePath),
      }))) : [];
      const category = product.categoryId
        ? await dbClient.orm.public.Category.first({ id: product.categoryId })
        : null;
      const safeCategory = category && (category.workspaceId === workspace.id || category.workspaceId === null)
        ? publicCategory(category) : null;
      res.json({ success: true, data: {
        ...publicProduct(product, safeCategory, availabilityFor(product.id, product.minStock, availability.inventory, availability.warehouseIds)),
        images: gallery,
        primaryImage: gallery.find((image) => image.isPrimary) ?? null,
      } });
    } catch {
      fail(res, 500, "Could not load storefront product");
    }
  });

  router.get("/:workspaceSlug/categories", async (req, res) => {
    try {
      const workspace = await enabledWorkspace(param(req, "workspaceSlug"));
      if (!workspace) { fail(res, 404, "Storefront not found"); return; }
      const products = await dbClient.orm.public.Product.where({ workspaceId: workspace.id, isPublished: true }).all();
      const categoryIds = new Set(products.flatMap((product) => product.categoryId ? [product.categoryId] : []));
      const [workspaceCategories, sharedCategories] = await Promise.all([
        dbClient.orm.public.Category.where({ workspaceId: workspace.id }).all(),
        dbClient.orm.public.Category.where({ workspaceId: null }).all(),
      ]);
      const data = [...workspaceCategories, ...sharedCategories]
        .filter((category) => categoryIds.has(category.id))
        .map(publicCategory)
        .sort((a, b) => a.name.localeCompare(b.name));
      res.json({ success: true, data });
    } catch {
      fail(res, 500, "Could not load storefront categories");
    }
  });

  return router;
}

export default createStorefrontRouter();
