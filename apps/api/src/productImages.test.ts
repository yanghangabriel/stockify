import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import express from "express";
import type { ProductImageMimeType, ProductImageStorage } from "./services/productImageStorage.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://stockify_test:unused@127.0.0.1:5432/stockify_test";

const { createProductImagesRouter } = await import("./routes/productImages.js");
const WORKSPACE_ONE = "00000000-0000-4000-8000-000000000001";
const WORKSPACE_TWO = "00000000-0000-4000-8000-000000000002";
const PRODUCT_ONE = "10000000-0000-4000-8000-000000000001";
const PRODUCT_TWO = "10000000-0000-4000-8000-000000000002";
const IMAGE_ONE = "20000000-0000-4000-8000-000000000001";
const IMAGE_TWO = "20000000-0000-4000-8000-000000000002";

type Image = {
  id: string;
  productId: string;
  storagePath: string;
  altText: string | null;
  sortOrder: number;
  isPrimary: boolean;
  createdAt: Date;
};

function createHarness(options: { seedImages?: Image[]; storageFailure?: "upload" | "remove" | "signed" } = {}) {
  const products = [
    { id: PRODUCT_ONE, workspaceId: WORKSPACE_ONE },
    { id: PRODUCT_TWO, workspaceId: WORKSPACE_TWO },
  ];
  const images = (options.seedImages ?? []).map((image) => ({ ...image }));
  const cleanupJobs: Array<Record<string, any>> = [];
  const objects = new Set(images.map((image) => image.storagePath));
  const removed: string[] = [];
  const matches = (row: Record<string, unknown>, filter: Record<string, unknown>) =>
    Object.entries(filter).every(([key, value]) => row[key] === value);

  const productImage = {
    first: async (filter: Record<string, unknown>) => images.find((image) => matches(image, filter)) ?? null,
    where: (filter: Record<string, unknown>) => {
      let ordered = false;
      const query = {
        orderBy: () => { ordered = true; return query; },
        all: async () => {
          const found = images.filter((image) => matches(image, filter));
          if (ordered) found.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime());
          return found;
        },
        update: async (patch: Record<string, unknown>) => {
          const image = images.find((candidate) => matches(candidate, filter));
          if (!image) return null;
          Object.assign(image, patch);
          return image;
        },
        delete: async () => {
          const index = images.findIndex((candidate) => matches(candidate, filter));
          if (index < 0) return false;
          images.splice(index, 1);
          return true;
        },
      };
      return query;
    },
    create: async (values: Omit<Image, "id" | "createdAt">) => {
      const image: Image = { ...values, id: crypto.randomUUID(), createdAt: new Date() };
      images.push(image);
      return image;
    },
  };
  const productImageCleanup = {
    first: async (filter: Record<string, unknown>) => cleanupJobs.find((job) => matches(job, filter)) ?? null,
    where: (filter: Record<string, unknown>) => ({
      orderBy: () => productImageCleanup.where(filter),
      all: async () => cleanupJobs.filter((job) => matches(job, filter)),
      upsert: async ({ create }: { create: Record<string, unknown> }) => {
        let job = cleanupJobs.find((candidate) => matches(candidate, filter));
        if (!job) { job = { ...create }; cleanupJobs.push(job); }
        return job;
      },
      update: async (patch: Record<string, unknown>) => {
        const job = cleanupJobs.find((candidate) => matches(candidate, filter));
        if (!job) return null;
        Object.assign(job, patch);
        return job;
      },
      delete: async () => {
        const index = cleanupJobs.findIndex((candidate) => matches(candidate, filter));
        if (index < 0) return false;
        cleanupJobs.splice(index, 1);
        return true;
      },
    }),
  };
  const fakeDb: {
    orm: {
      public: {
        Product: { first: (filter: Record<string, unknown>) => Promise<{ id: string; workspaceId: string } | null> };
        ProductImage: typeof productImage;
        ProductImageCleanup: typeof productImageCleanup;
      };
    };
    transaction: <T>(callback: (tx: typeof fakeDb) => Promise<T>) => Promise<T>;
  } = {
    orm: {
      public: {
        Product: { first: async (filter: Record<string, unknown>) => products.find((product) => matches(product, filter)) ?? null },
        ProductImage: productImage,
        ProductImageCleanup: productImageCleanup,
      },
    },
    transaction: async <T>(callback: (tx: never) => Promise<T>) => callback(fakeDb as never),
  };

  const storage: ProductImageStorage = {
    async upload(path: string, _body: Buffer, _contentType: ProductImageMimeType) {
      if (options.storageFailure === "upload") throw new Error("storage upload failed");
      objects.add(path);
    },
    async remove(path: string) {
      if (options.storageFailure === "remove") throw new Error("storage remove failed");
      objects.delete(path);
      removed.push(path);
    },
    async createSignedUrl(path: string) {
      if (options.storageFailure === "signed") throw new Error("signed URL failed");
      return `https://signed.example/${path}`;
    },
  };

  const app = express();
  app.use(express.json());
  app.use("/api/products/:productId/images", (req, res, next) => {
    if (!req.header("authorization")) { res.status(401).json({ success: false, message: "Sign in to continue" }); return; }
    if (req.header("x-workspace-id") !== WORKSPACE_ONE) { res.status(403).json({ success: false, message: "You do not belong to this workspace" }); return; }
    req.workspaceId = WORKSPACE_ONE;
    req.workspaceRole = "Staff";
    next();
  }, createProductImagesRouter({
    dbClient: fakeDb as never,
    getStorage: () => storage,
    logger: () => undefined,
  }));
  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const err = error as { status?: number; type?: string };
    res.status(err.status === 413 || err.type === "entity.too.large" ? 413 : 500).json({ success: false, message: "Request failed" });
  });
  return { app, images, objects, removed, cleanupJobs, storageFailure: options };
}

function pngBytes(size = 16) {
  const bytes = Buffer.alloc(size);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
  return bytes;
}

let server: ReturnType<ReturnType<typeof createHarness>["app"]["listen"]>;
let baseUrl = "";
let harness: ReturnType<typeof createHarness>;

before(async () => {
  harness = createHarness();
  server = harness.app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/products/${PRODUCT_ONE}/images`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

const authHeaders = { Authorization: "Bearer test-token", "X-Workspace-Id": WORKSPACE_ONE };

describe("product image API", () => {
  it("uploads an image to a unique workspace and product path and records metadata", async () => {
    const response = await fetch(baseUrl, { method: "POST", headers: { ...authHeaders, "Content-Type": "image/png" }, body: pngBytes() });
    const result = await response.json() as { success: boolean; data: Image & { url: string } };
    assert.equal(response.status, 201);
    assert.equal(result.success, true);
    assert.match(result.data.url, /^https:\/\/signed\.example\//);
    assert.equal(result.data.isPrimary, false);
    assert.ok(result.data.storagePath === undefined, "private storage paths are omitted from API responses");
    assert.equal(harness.images.length, 1);
    assert.ok([...harness.objects][0]?.startsWith(`${WORKSPACE_ONE}/${PRODUCT_ONE}/`));
  });

  it("rejects unsupported MIME types and mismatched image signatures", async () => {
    const unsupported = await fetch(baseUrl, { method: "POST", headers: { ...authHeaders, "Content-Type": "image/gif" }, body: pngBytes() });
    assert.equal(unsupported.status, 415);
    const mismatch = await fetch(baseUrl, { method: "POST", headers: { ...authHeaders, "Content-Type": "image/jpeg" }, body: pngBytes() });
    assert.equal(mismatch.status, 415);
  });

  it("rejects images larger than 5 MB", async () => {
    const response = await fetch(baseUrl, { method: "POST", headers: { ...authHeaders, "Content-Type": "image/png" }, body: pngBytes(5 * 1024 * 1024 + 1) });
    assert.equal(response.status, 413);
  });

  it("rejects unauthenticated uploads", async () => {
    const response = await fetch(baseUrl, { method: "POST", headers: { "Content-Type": "image/png" }, body: pngBytes() });
    assert.equal(response.status, 401);
  });

  it("rejects unauthenticated image deletion", async () => {
    const response = await fetch(`${baseUrl}/${IMAGE_ONE}`, { method: "DELETE" });
    assert.equal(response.status, 401);
  });

  it("rejects a product that belongs to another workspace", async () => {
    const response = await fetch(baseUrl.replace(PRODUCT_ONE, PRODUCT_TWO), { method: "POST", headers: { ...authHeaders, "Content-Type": "image/png" }, body: pngBytes() });
    assert.equal(response.status, 404);
  });

  it("blocks cross-workspace image reads and deletions", async () => {
    const url = baseUrl.replace(PRODUCT_ONE, PRODUCT_TWO);
    assert.equal((await fetch(url, { headers: authHeaders })).status, 404);
    assert.equal((await fetch(`${url}/${IMAGE_ONE}`, { method: "DELETE", headers: authHeaders })).status, 404);
  });

  it("lists only the selected product's images in sort order", async () => {
    harness.images.splice(0, harness.images.length);
    harness.images.push(
      { id: IMAGE_ONE, productId: PRODUCT_ONE, storagePath: "one.png", altText: null, sortOrder: 2, isPrimary: false, createdAt: new Date("2026-01-02T00:00:00Z") },
      { id: IMAGE_TWO, productId: PRODUCT_ONE, storagePath: "two.png", altText: null, sortOrder: 1, isPrimary: false, createdAt: new Date("2026-01-01T00:00:00Z") },
    );
    const response = await fetch(baseUrl, { headers: authHeaders });
    const result = await response.json() as { data: Array<{ id: string }> };
    assert.equal(response.status, 200);
    assert.deepEqual(result.data.map((image) => image.id), [IMAGE_TWO, IMAGE_ONE]);
  });

  it("updates metadata and ensures only one primary image remains", async () => {
    harness.images.splice(0, harness.images.length,
      { id: IMAGE_ONE, productId: PRODUCT_ONE, storagePath: "one.png", altText: null, sortOrder: 2, isPrimary: true, createdAt: new Date() },
      { id: IMAGE_TWO, productId: PRODUCT_ONE, storagePath: "two.png", altText: null, sortOrder: 4, isPrimary: false, createdAt: new Date() },
    );
    const response = await fetch(`${baseUrl}/${IMAGE_TWO}`, {
      method: "PATCH", headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({ altText: "Front view", sortOrder: 0, isPrimary: true }),
    });
    const result = await response.json() as { data: { altText: string; sortOrder: number; isPrimary: boolean } };
    assert.equal(response.status, 200);
    assert.equal(result.data.altText, "Front view");
    assert.equal(result.data.sortOrder, 0);
    assert.equal(result.data.isPrimary, true);
    assert.equal(harness.images.filter((image) => image.isPrimary).length, 1);
    assert.equal(harness.images.find((image) => image.id === IMAGE_ONE)?.isPrimary, false);
  });

  it("deletes the database record and then removes its storage object", async () => {
    harness.images.splice(0, harness.images.length, { id: IMAGE_ONE, productId: PRODUCT_ONE, storagePath: "one.png", altText: null, sortOrder: 0, isPrimary: true, createdAt: new Date() });
    harness.objects.add("one.png");
    const response = await fetch(`${baseUrl}/${IMAGE_ONE}`, { method: "DELETE", headers: authHeaders });
    const result = await response.json() as { success: boolean; data: { cleanupPending: boolean } };
    assert.equal(response.status, 200);
    assert.equal(result.success, true);
    assert.equal(result.data.cleanupPending, false);
    assert.equal(harness.images.length, 0);
    assert.deepEqual(harness.removed, ["one.png"]);
  });

  it("replaces an image and removes the old object only after the record is updated", async () => {
    harness.images.splice(0, harness.images.length, { id: IMAGE_ONE, productId: PRODUCT_ONE, storagePath: "old.png", altText: "Old", sortOrder: 3, isPrimary: true, createdAt: new Date() });
    harness.objects.add("old.png");
    const response = await fetch(`${baseUrl}/${IMAGE_ONE}/file`, {
      method: "PUT", headers: { ...authHeaders, "Content-Type": "image/png" }, body: pngBytes(),
    });
    const result = await response.json() as { success: boolean; data: { image: { url: string }; storageCleanupPending: boolean } };
    assert.equal(response.status, 200);
    assert.equal(result.success, true);
    assert.equal(result.data.storageCleanupPending, false);
    assert.match(result.data.image.url, /^https:\/\/signed\.example\/.*\.png$/);
    assert.notEqual(harness.images[0]?.storagePath, "old.png");
    assert.equal(harness.removed.at(-1), "old.png");
  });

  it("reports a storage upload failure without creating a database record", async () => {
    const failing = createHarness({ storageFailure: "upload" });
    const local = failing.app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => local.once("listening", resolve));
    try {
      const url = `http://127.0.0.1:${(local.address() as AddressInfo).port}/api/products/${PRODUCT_ONE}/images`;
      const response = await fetch(url, { method: "POST", headers: { ...authHeaders, "Content-Type": "image/png" }, body: pngBytes() });
      assert.equal(response.status, 502);
      assert.equal(failing.images.length, 0);
    } finally {
      await new Promise<void>((resolve, reject) => local.close((error) => error ? reject(error) : resolve()));
    }
  });

  it("keeps deletion records consistent when Storage cleanup fails", async () => {
    const failing = createHarness({
      seedImages: [{ id: IMAGE_ONE, productId: PRODUCT_ONE, storagePath: "one.png", altText: null, sortOrder: 0, isPrimary: true, createdAt: new Date() }],
      storageFailure: "remove",
    });
    const local = failing.app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => local.once("listening", resolve));
    try {
      const url = `http://127.0.0.1:${(local.address() as AddressInfo).port}/api/products/${PRODUCT_ONE}/images/${IMAGE_ONE}`;
      const response = await fetch(url, { method: "DELETE", headers: authHeaders });
      const result = await response.json() as { success: boolean; data: { cleanupPending: boolean; pendingCount: number } };
      assert.equal(response.status, 202);
      assert.equal(result.success, true);
      assert.equal(result.data.cleanupPending, true);
      assert.equal(result.data.pendingCount, 1);
      assert.equal(failing.images.length, 0);
      assert.equal(failing.cleanupJobs.length, 1);
      assert.equal(failing.cleanupJobs[0]?.retryAttempts, 1);
      failing.storageFailure.storageFailure = undefined;
      const retry = await fetch(`http://127.0.0.1:${(local.address() as AddressInfo).port}/api/products/${PRODUCT_ONE}/images/cleanup/retry`, { method: "POST", headers: authHeaders });
      assert.equal(retry.status, 200);
      assert.equal(failing.cleanupJobs.length, 0);
      assert.ok(failing.removed.includes("one.png"));
    } finally {
      await new Promise<void>((resolve, reject) => local.close((error) => error ? reject(error) : resolve()));
    }
  });
});
