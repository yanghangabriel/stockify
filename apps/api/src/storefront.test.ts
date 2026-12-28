import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import express from "express";
import type { ProductImageStorage } from "./services/productImageStorage.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://stockify_test:unused@127.0.0.1:5432/stockify_test";

const { createStorefrontRouter } = await import("./routes/storefront.js");
const W1 = "00000000-0000-4000-8000-000000000001";
const W2 = "00000000-0000-4000-8000-000000000002";
const C1 = "10000000-0000-4000-8000-000000000001";
const C2 = "10000000-0000-4000-8000-000000000002";
const C3 = "10000000-0000-4000-8000-000000000003";
const P1 = "20000000-0000-4000-8000-000000000001";
const P2 = "20000000-0000-4000-8000-000000000002";
const P3 = "20000000-0000-4000-8000-000000000003";
const P4 = "20000000-0000-4000-8000-000000000004";
const P5 = "20000000-0000-4000-8000-000000000005";
const H1 = "30000000-0000-4000-8000-000000000001";
const H2 = "30000000-0000-4000-8000-000000000002";
const H3 = "30000000-0000-4000-8000-000000000003";

function harness() {
  const workspaces = [
    { id: W1, name: "Store One", description: "A public shop", storefrontSlug: "store-one", storefrontEnabled: true },
    { id: W2, name: "Hidden Store", description: null, storefrontSlug: "hidden-store", storefrontEnabled: false },
  ];
  const products = [
    { id: P1, workspaceId: W1, name: "Red Shirt", slug: "red-shirt", sku: "RS-1", description: "Cotton", price: "15.00", costPrice: "4.00", minStock: 5, categoryId: C1, isPublished: true, createdAt: new Date("2026-01-04") },
    { id: P2, workspaceId: W1, name: "Draft Hat", slug: "draft-hat", sku: "DH-1", description: null, price: "10.00", costPrice: "2.00", minStock: 2, categoryId: C3, isPublished: false, createdAt: new Date("2026-01-05") },
    { id: P3, workspaceId: W2, name: "Other Store Item", slug: "other-item", sku: "OI-1", description: null, price: "20.00", costPrice: "9.00", minStock: 1, categoryId: C2, isPublished: true, createdAt: new Date("2026-01-03") },
    { id: P4, workspaceId: W1, name: "Blue Mug", slug: "blue-mug", sku: "BM-1", description: null, price: "30.00", costPrice: "8.00", minStock: 5, categoryId: null, isPublished: true, createdAt: new Date("2026-01-02") },
    { id: P5, workspaceId: W1, name: "Green Bag", slug: "green-bag", sku: "GB-1", description: null, price: "25.00", costPrice: "6.00", minStock: 3, categoryId: C1, isPublished: true, createdAt: new Date("2026-01-01") },
  ];
  const categories = [
    { id: C1, workspaceId: W1, name: "Clothing", description: "Wearables" },
    { id: C2, workspaceId: W2, name: "Other category", description: null },
    { id: C3, workspaceId: W1, name: "Draft category", description: null },
  ];
  const warehouses = [
    { id: H1, workspaceId: W1, name: "Main", location: "Private address" },
    { id: H2, workspaceId: W1, name: "Back room", location: "Private address 2" },
    { id: H3, workspaceId: W2, name: "Other", location: "Private address 3" },
  ];
  const inventory = [
    { productId: P1, warehouseId: H1, workspaceId: W1, quantity: 3 },
    { productId: P1, warehouseId: H2, workspaceId: W1, quantity: 4 },
    { productId: P1, warehouseId: H3, workspaceId: W1, quantity: 50 },
    { productId: P4, warehouseId: H1, workspaceId: W1, quantity: 2 },
    { productId: P4, warehouseId: H2, workspaceId: null, quantity: 1 },
    { productId: P5, warehouseId: H3, workspaceId: W1, quantity: 50 },
  ];
  const images = [
    { id: "image-b", productId: P1, storagePath: "b.png", altText: "Back", sortOrder: 2, isPrimary: false, createdAt: new Date("2026-01-02") },
    { id: "image-a", productId: P1, storagePath: "a.png", altText: "Front", sortOrder: 1, isPrimary: true, createdAt: new Date("2026-01-01") },
  ];
  const matches = (row: Record<string, unknown>, filter: Record<string, unknown>) => Object.entries(filter).every(([key, value]) => row[key] === value);
  const fieldProxy = () => new Proxy({}, { get: (_target, key) => ({
    eq: (value: unknown) => ({ op: "eq", key: String(key), value }),
    in: (value: unknown[]) => ({ op: "in", key: String(key), value }),
    gte: (value: string) => ({ op: "gte", key: String(key), value }),
    lte: (value: string) => ({ op: "lte", key: String(key), value }),
    ilike: (value: string) => ({ op: "ilike", key: String(key), value }),
    isNull: () => ({ op: "isNull", key: String(key) }),
    asc: () => ({ key: String(key), direction: "asc" }),
    desc: () => ({ key: String(key), direction: "desc" }),
  }) });
  const expressionMatches = (row: Record<string, unknown>, expression: any): boolean => {
    if (expression?.kind === "and") return expression.exprs.every((item: any) => expressionMatches(row, item));
    if (expression?.kind === "or") return expression.exprs.some((item: any) => expressionMatches(row, item));
    if (expression?.op === "gte") return Number(row[expression.key]) >= Number(expression.value);
    if (expression?.op === "lte") return Number(row[expression.key]) <= Number(expression.value);
    if (expression?.op === "eq") return row[expression.key] === expression.value;
    if (expression?.op === "in") return expression.value.includes(row[expression.key]);
    if (expression?.op === "isNull") return row[expression.key] === null || row[expression.key] === undefined;
    if (expression?.op === "ilike") {
      const pattern = String(expression.value).slice(1, -1).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*");
      return new RegExp(pattern, "i").test(String(row[expression.key] ?? ""));
    }
    return false;
  };
  const productCollection = {
    where: (predicate: ((proxy: any) => unknown) | Record<string, unknown>) => {
      const expression = typeof predicate === "function" ? predicate(fieldProxy()) : null;
      const objectFilter = typeof predicate === "function" ? null : predicate;
      let order: Array<{ key: string; direction: string }> = [];
      let take = products.length;
      let skip = 0;
      const filtered = () => products.filter((product) => objectFilter ? matches(product, objectFilter) : expressionMatches(product, expression));
      const query: any = {
        where: (next: (proxy: any) => unknown) => {
          const nextExpression = next(fieldProxy());
          const previous = expression;
          return productCollection.where((proxy: any) => {
            const base = previous ? previous : null;
            void proxy;
            return base && nextExpression ? { kind: "and", exprs: [base, nextExpression] } : nextExpression;
          });
        },
        aggregate: async () => ({ total: filtered().length }),
        orderBy: (callback: ((proxy: any) => unknown) | Array<(proxy: any) => unknown>) => {
          const callbacks = Array.isArray(callback) ? callback : [callback];
          order = callbacks.map((item) => item(fieldProxy()) as { key: string; direction: string });
          return query;
        },
        limit: (value: number) => { take = value; return query; },
        offset: (value: number) => { skip = value; return query; },
        all: async () => {
          const rows = [...filtered()];
          rows.sort((a, b) => {
            for (const item of order) {
              const x = (a as any)[item.key]; const y = (b as any)[item.key];
              const compared = x < y ? -1 : x > y ? 1 : 0;
              if (compared) return item.direction === "desc" ? -compared : compared;
            }
            return 0;
          });
          return rows.slice(skip, skip + take);
        },
      };
      return query;
    },
    first: async (filter: Record<string, unknown>) => products.find((product) => matches(product, filter)) ?? null,
  };
  const filteredCollection = (rows: any[]) => ({ where: (filter: Record<string, unknown> | ((proxy: any) => unknown)) => {
    const expression = typeof filter === "function" ? filter(fieldProxy()) : null;
    const objectFilter = typeof filter === "function" ? null : filter;
    const resultRows = () => rows.filter((row) => objectFilter ? matches(row, objectFilter) : expressionMatches(row, expression));
    return {
    all: async () => resultRows(),
    orderBy: (callback: ((proxy: any) => any) | Array<(proxy: any) => any>) => {
      const callbacks = Array.isArray(callback) ? callback : [callback];
      const orders = callbacks.map((item) => item(fieldProxy()));
      return { all: async () => [...resultRows()].sort((a, b) => {
        for (const order of orders) {
          const compared = a[order.key] < b[order.key] ? -1 : a[order.key] > b[order.key] ? 1 : 0;
          if (compared) return order.direction === "desc" ? -compared : compared;
        }
        return 0;
      }) };
    },
  }; }, first: async (filter: Record<string, unknown>) => rows.find((row) => matches(row, filter)) ?? null });
  const fakeDb: any = {
    orm: { public: {
      Workspace: { first: async (filter: Record<string, unknown>) => workspaces.find((workspace) => matches(workspace, filter)) ?? null },
      Product: productCollection,
      Category: filteredCollection(categories),
      Warehouse: filteredCollection(warehouses),
      Inventory: filteredCollection(inventory),
      ProductImage: filteredCollection(images),
    } },
  };
  const storage: ProductImageStorage = {
    upload: async () => undefined,
    remove: async () => undefined,
    createSignedUrl: async (path) => `https://signed.example/${path}`,
  };
  const app = express();
  app.use("/api/storefront", createStorefrontRouter({ dbClient: fakeDb, getStorage: () => storage }));
  const server = app.listen(0, "127.0.0.1");
  return { server, products, inventory, images, workspaces };
}

let local: ReturnType<typeof harness>;
let baseUrl = "";
before(async () => {
  local = harness();
  await new Promise<void>((resolve) => local.server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(local.server.address() as AddressInfo).port}/api/storefront`;
});
after(async () => {
  await new Promise<void>((resolve, reject) => local.server.close((error) => error ? reject(error) : resolve()));
});

describe("public storefront API", () => {
  it("serves enabled workspace details without authentication and hides disabled or unknown stores", async () => {
    const good = await fetch(`${baseUrl}/store-one`);
    assert.equal(good.status, 200);
    assert.equal(good.headers.get("cache-control"), "no-store, max-age=0");
    assert.deepEqual((await good.json() as any).data, { storeName: "Store One", storefrontSlug: "store-one", description: "A public shop" });
    assert.equal((await fetch(`${baseUrl}/hidden-store`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/unknown-store`)).status, 404);
  });

  it("lists only published products and validates, searches, paginates, sorts, and filters safely", async () => {
    const response = await fetch(`${baseUrl}/store-one/products?limit=1&page=1&sort=price_desc&search=shirt`);
    const result = await response.json() as any;
    assert.equal(response.status, 200);
    assert.equal(result.pagination.total, 1);
    assert.equal(result.data[0].slug, "red-shirt");
    assert.equal(result.data[0].primaryImage.altText, "Front");
    const byCategory = await (await fetch(`${baseUrl}/store-one/products?categoryId=${C1}&sort=name`)).json() as any;
    assert.deepEqual(byCategory.data.map((item: any) => item.slug), ["green-bag", "red-shirt"]);
    const range = await (await fetch(`${baseUrl}/store-one/products?minPrice=25&maxPrice=30&limit=1&sort=price_asc`)).json() as any;
    assert.equal(range.pagination.total, 2);
    assert.equal(range.data[0].slug, "green-bag");
    for (const query of ["minPrice=-1", "maxPrice=abc", "minPrice=20&maxPrice=15"]) {
      assert.equal((await fetch(`${baseUrl}/store-one/products?${query}`)).status, 400);
    }
    const byPrice = await (await fetch(`${baseUrl}/store-one/products?sort=price_asc`)).json() as any;
    assert.equal(byPrice.data[0].slug, "red-shirt");
    const pageTwo = await (await fetch(`${baseUrl}/store-one/products?limit=1&page=2&sort=name`)).json() as any;
    assert.equal(pageTwo.data[0].slug, "green-bag");
    assert.equal(Object.hasOwn(result.data[0], "costPrice"), false);
    assert.equal((await fetch(`${baseUrl}/store-one/products?limit=101`)).status, 400);
    assert.equal((await fetch(`${baseUrl}/store-one/products?categoryId=bad`)).status, 400);
    assert.equal((await fetch(`${baseUrl}/store-one/products?sort=costPrice`)).status, 400);
  });

  it("blocks unpublished and cross-workspace product details", async () => {
    assert.equal((await fetch(`${baseUrl}/store-one/products/draft-hat`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/store-one/products/other-item`)).status, 404);
  });

  it("removes a product from public reads as soon as publication is disabled", async () => {
    const product = local.products.find((item) => item.id === P1)!;
    product.isPublished = false;
    try {
      const listing = await (await fetch(`${baseUrl}/store-one/products`)).json() as any;
      assert.equal(listing.data.some((item: any) => item.slug === "red-shirt"), false);
      assert.equal((await fetch(`${baseUrl}/store-one/products/red-shirt`)).status, 404);
    } finally {
      product.isPublished = true;
    }
  });

  it("serves saved product edits on the next uncached listing request", async () => {
    const product = local.products.find((item) => item.id === P1)!;
    const before = { name: product.name, price: product.price };
    try {
      product.name = "Updated Shirt";
      product.price = "18.50";
      const response = await fetch(`${baseUrl}/store-one/products?search=Updated%20Shirt`);
      const result = await response.json() as any;
      assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
      assert.equal(result.data[0].name, "Updated Shirt");
      assert.equal(result.data[0].price, "18.50");
    } finally {
      product.name = before.name;
      product.price = before.price;
    }
  });

  it("recalculates public availability from all workspace warehouses while excluding foreign warehouses", async () => {
    const rows = local.inventory.filter((item) => item.productId === P1);
    const saved = rows.map((item) => item.quantity);
    try {
      rows.find((item) => item.warehouseId === H1)!.quantity = 2;
      rows.find((item) => item.warehouseId === H2)!.quantity = 3;
      rows.find((item) => item.warehouseId === H3)!.quantity = 50;
      const low = await (await fetch(`${baseUrl}/store-one/products/red-shirt`)).json() as any;
      assert.equal(low.data.availability, "LOW_STOCK");
      rows.find((item) => item.warehouseId === H1)!.quantity = 0;
      rows.find((item) => item.warehouseId === H2)!.quantity = 0;
      const empty = await (await fetch(`${baseUrl}/store-one/products/red-shirt`)).json() as any;
      assert.equal(empty.data.availability, "OUT_OF_STOCK");
      assert.equal(Object.hasOwn(empty.data, "quantity"), false);
      assert.equal(Object.hasOwn(empty.data, "warehouseName"), false);
    } finally {
      rows.forEach((item, index) => { item.quantity = saved[index]!; });
    }
  });

  it("refreshes replacement, deletion, order, primary image and alt text from current image metadata", async () => {
    const images = local.images.filter((image) => image.productId === P1);
    const saved = images.map((image) => ({ ...image }));
    try {
      images[0]!.storagePath = "replacement.webp";
      images[0]!.sortOrder = 0;
      images[0]!.isPrimary = false;
      images[0]!.altText = "Updated back view";
      images[1]!.isPrimary = true;
      const updated = await (await fetch(`${baseUrl}/store-one/products/red-shirt`)).json() as any;
      assert.equal(updated.data.images[0].url, "https://signed.example/replacement.webp");
      assert.equal(updated.data.images[0].altText, "Updated back view");
      assert.equal(updated.data.primaryImage.url, "https://signed.example/a.png");
      local.images.splice(local.images.indexOf(images[1]!), 1);
      const deleted = await (await fetch(`${baseUrl}/store-one/products/red-shirt`)).json() as any;
      assert.deepEqual(deleted.data.images.map((image: any) => image.url), ["https://signed.example/replacement.webp"]);
    } finally {
      const remaining = local.images.filter((image) => image.productId !== P1);
      local.images.splice(0, local.images.length, ...remaining, ...saved);
    }
  });

  it("stops serving a storefront when it is disabled", async () => {
    const workspace = local.workspaces.find((item) => item.id === W1)!;
    try {
      workspace.storefrontEnabled = false;
      assert.equal((await fetch(`${baseUrl}/store-one`)).status, 404);
      assert.equal((await fetch(`${baseUrl}/store-one/products`)).status, 404);
    } finally { workspace.storefrontEnabled = true; }
  });

  it("returns ordered signed images, primary image, and no-image products without exposing private fields", async () => {
    const detail = await (await fetch(`${baseUrl}/store-one/products/red-shirt`)).json() as any;
    assert.deepEqual(detail.data.images.map((image: any) => image.altText), ["Front", "Back"]);
    assert.equal(detail.data.primaryImage.altText, "Front");
    assert.match(detail.data.primaryImage.url, /^https:\/\/signed\.example\//);
    assert.equal(detail.data.availability, "IN_STOCK");
    assert.equal(Object.hasOwn(detail.data, "costPrice"), false);
    assert.equal(Object.hasOwn(detail.data, "minStock"), false);
    assert.equal(Object.hasOwn(detail.data, "workspaceId"), false);
    assert.equal(Object.hasOwn(detail.data.images[0], "storagePath"), false);
    assert.equal(JSON.stringify(detail).includes("Private address"), false);
    assert.equal(/"(?:quantity|warehouseName|warehouseLocation|costPrice|purchaseOrders|movements|memberships|auditLogs)"/.test(JSON.stringify(detail)), false);
    const noImages = await (await fetch(`${baseUrl}/store-one/products/blue-mug`)).json() as any;
    assert.deepEqual(noImages.data.images, []);
    assert.equal(noImages.data.availability, "LOW_STOCK");
  });

  it("reports stock statuses and includes only categories referenced by published products", async () => {
    const categories = await (await fetch(`${baseUrl}/store-one/categories`)).json() as any;
    assert.deepEqual(categories.data.map((category: any) => category.name), ["Clothing"]);
    const listed = await (await fetch(`${baseUrl}/store-one/products`)).json() as any;
    assert.equal(listed.data.find((item: any) => item.slug === "blue-mug").availability, "LOW_STOCK");
    assert.equal(listed.data.find((item: any) => item.slug === "green-bag").availability, "OUT_OF_STOCK");
    assert.equal(listed.data.some((item: any) => item.slug === "draft-hat"), false);
    assert.equal(listed.data.some((item: any) => item.slug === "other-item"), false);
  });
});
