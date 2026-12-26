import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ProductImageStorage } from "./services/productImageStorage.js";

const { deleteProductAndQueueImages, retryProductImageCleanup } = await import("./services/productImageCleanup.js");
const { createProductImageStorage } = await import("./services/productImageStorage.js");
const WORKSPACE = "workspace-a";
const OTHER_WORKSPACE = "workspace-b";
const PRODUCT = "product-a";

function harness(failPaths: Set<string> = new Set()) {
  const products = [{ id: PRODUCT, workspaceId: WORKSPACE }];
  const images = ["a.png", "b.png"].map((storagePath, index) => ({
    id: `image-${index}`, productId: PRODUCT, storagePath, altText: null,
    sortOrder: index, isPrimary: index === 0, createdAt: new Date(),
  }));
  const jobs: Array<Record<string, any>> = [];
  const removed: string[] = [];
  const matches = (row: Record<string, unknown>, filter: Record<string, unknown>) =>
    Object.entries(filter).every(([key, value]) => row[key] === value);
  const jobQuery = (filter: Record<string, unknown>) => ({
    orderBy: () => jobQuery(filter),
    all: async () => jobs.filter((job) => matches(job, filter)),
    first: async () => jobs.find((job) => matches(job, filter)) ?? null,
    upsert: async ({ create }: { create: Record<string, unknown> }) => {
      let job = jobs.find((candidate) => matches(candidate, filter));
      if (!job) { job = { ...create }; jobs.push(job); }
      return job;
    },
    update: async (patch: Record<string, unknown>) => {
      const job = jobs.find((candidate) => matches(candidate, filter));
      if (!job) return null;
      Object.assign(job, patch);
      return job;
    },
    delete: async () => {
      const index = jobs.findIndex((job) => matches(job, filter));
      if (index < 0) return false;
      jobs.splice(index, 1);
      return true;
    },
  });
  const dbClient: any = {
    orm: { public: {
      Product: {
        first: async (filter: Record<string, unknown>) => products.find((product) => matches(product, filter)) ?? null,
        where: (filter: Record<string, unknown>) => ({ delete: async () => {
          const index = products.findIndex((product) => matches(product, filter));
          if (index < 0) return false;
          products.splice(index, 1);
          for (let i = images.length - 1; i >= 0; i--) if (images[i]?.productId === filter.id) images.splice(i, 1);
          return true;
        } }),
      },
      ProductImage: {
        where: (filter: Record<string, unknown>) => ({ all: async () => images.filter((image) => matches(image, filter)) }),
      },
      ProductImageCleanup: { where: jobQuery },
    } },
    transaction: async (callback: (tx: any) => Promise<unknown>) => callback(dbClient),
  };
  const storage: ProductImageStorage = {
    upload: async () => undefined,
    createSignedUrl: async () => "signed",
    remove: async (path) => {
      if (failPaths.has(path)) throw new Error("temporary storage failure");
      removed.push(path);
    },
  };
  return { dbClient, storage, products, images, jobs, removed, failPaths };
}

describe("durable product image cleanup", () => {
  it("deletes a product with multiple images and removes each object", async () => {
    const state = harness();
    const result = await deleteProductAndQueueImages(state.dbClient, WORKSPACE, PRODUCT, state.storage);
    assert.equal(result.kind, "deleted");
    assert.equal(state.products.length, 0);
    assert.equal(state.images.length, 0);
    assert.deepEqual(state.removed.sort(), ["a.png", "b.png"]);
    assert.equal(state.jobs.length, 0);
  });

  it("keeps partial failures queued and retries only pending objects", async () => {
    const state = harness(new Set(["b.png"]));
    const result = await deleteProductAndQueueImages(state.dbClient, WORKSPACE, PRODUCT, state.storage);
    assert.equal(result.kind, "deleted");
    assert.equal(result.cleanup.pendingCount, 1);
    assert.equal(state.jobs.length, 1);
    assert.equal(state.jobs[0]?.storagePath, "b.png");
    assert.equal(state.jobs[0]?.retryAttempts, 1);
    assert.match(state.jobs[0]?.lastError, /temporary storage failure/);
    state.failPaths.clear();
    const retry = await retryProductImageCleanup(state.dbClient, WORKSPACE, PRODUCT, state.storage);
    assert.equal(retry.pendingCount, 0);
    assert.equal(state.jobs.length, 0);
    assert.equal(state.removed.filter((path) => path === "a.png").length, 1);
    assert.equal(state.removed.filter((path) => path === "b.png").length, 1);
  });

  it("does not delete a product in another workspace", async () => {
    const state = harness();
    const result = await deleteProductAndQueueImages(state.dbClient, OTHER_WORKSPACE, PRODUCT, state.storage);
    assert.deepEqual(result, { kind: "not-found" });
    assert.equal(state.products.length, 1);
    assert.equal(state.removed.length, 0);
  });

  it("preserves product and image metadata when the service credential is unavailable", async () => {
    const state = harness();
    const absent = createProductImageStorage({});
    await assert.rejects(deleteProductAndQueueImages(state.dbClient, WORKSPACE, PRODUCT, absent));
    assert.equal(state.products.length, 1);
    assert.equal(state.images.length, 2);
    assert.equal(state.jobs.length, 0);
  });
});
