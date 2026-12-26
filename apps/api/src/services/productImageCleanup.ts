import { randomUUID } from "node:crypto";
import { db } from "../prisma/db.js";
import type { ProductImageStorage } from "./productImageStorage.js";

type CleanupDb = typeof db;
type CleanupJob = NonNullable<Awaited<ReturnType<typeof db.orm.public.ProductImageCleanup.first>>>;

export class ProductImageCleanupUnavailableError extends Error {
  constructor() {
    super("Retryable product image cleanup is not configured");
    this.name = "ProductImageCleanupUnavailableError";
  }
}

export type CleanupResult = {
  pendingCount: number;
  attemptedCount: number;
};

function safeErrorDescription(error: unknown): string {
  const value = error && typeof error === "object"
    ? error as { name?: unknown; message?: unknown; code?: unknown; statusCode?: unknown }
    : {};
  const parts = [value.name, value.code, value.statusCode, value.message]
    .filter((part): part is string | number => typeof part === "string" || typeof part === "number")
    .map(String);
  const description = parts.join(": ").replace(/https?:\/\/\S+/gi, "[url]").replace(/(?:bearer|service.role|secret|token)\s+\S+/gi, "[redacted]");
  return (description || "Storage deletion failed").slice(0, 500);
}

async function enqueueCleanup(
  tx: Parameters<Parameters<CleanupDb["transaction"]>[0]>[0],
  values: { workspaceId: string; productId: string; productImageId: string; storagePath: string },
) {
  const job = await tx.orm.public.ProductImageCleanup.where({ storagePath: values.storagePath }).upsert({
    create: {
      id: randomUUID(),
      ...values,
      retryAttempts: 0,
      lastError: null,
      lastAttemptAt: null,
      lockedUntil: null,
      storageDeleted: false,
    },
    update: {},
    conflictOn: { storagePath: values.storagePath },
  });
  if (job.workspaceId !== values.workspaceId || job.productId !== values.productId || job.productImageId !== values.productImageId) {
    throw new Error("Product image cleanup path ownership conflict");
  }
  return job;
}

export async function deleteProductAndQueueImages(
  dbClient: CleanupDb,
  workspaceId: string,
  productId: string,
  storage: ProductImageStorage | null,
) {
  const result = await dbClient.transaction(async (tx) => {
    const product = await tx.orm.public.Product.first({ id: productId, workspaceId });
    if (!product) return { kind: "not-found" as const };

    const images = await tx.orm.public.ProductImage.where({ productId }).all();
    if (images.length > 0 && !storage) throw new ProductImageCleanupUnavailableError();

    const jobs: CleanupJob[] = [];
    for (const image of images) {
      jobs.push(await enqueueCleanup(tx, {
        workspaceId,
        productId,
        productImageId: image.id,
        storagePath: image.storagePath,
      }));
    }

    const deleted = await tx.orm.public.Product.where({ id: productId, workspaceId }).delete();
    if (!deleted) throw new Error("Product deletion lost its workspace-scoped row");
    return { kind: "deleted" as const, product, jobs };
  });

  if (result.kind === "not-found") {
    const jobs = await dbClient.orm.public.ProductImageCleanup
      .where({ workspaceId, productId })
      .orderBy((job) => job.createdAt.asc())
      .all();
    if (jobs.length === 0) return { kind: "not-found" as const };
    const cleanup = await processSafely(dbClient, storage, jobs);
    return { kind: "already-deleted" as const, cleanup };
  }

  const cleanup = await processSafely(dbClient, storage, result.jobs);
  return { kind: "deleted" as const, product: result.product, cleanup };
}

export async function deleteImageAndQueueCleanup(
  dbClient: CleanupDb,
  workspaceId: string,
  productId: string,
  productImageId: string,
  storage: ProductImageStorage | null,
) {
  const result = await dbClient.transaction(async (tx) => {
    const product = await tx.orm.public.Product.first({ id: productId, workspaceId });
    if (!product) return { kind: "not-found" as const };

    const image = await tx.orm.public.ProductImage.first({ id: productImageId, productId });
    if (!image) {
      const job = await tx.orm.public.ProductImageCleanup.first({ workspaceId, productId, productImageId });
      return job ? { kind: "retry" as const, job } : { kind: "not-found" as const };
    }
    if (!storage) throw new ProductImageCleanupUnavailableError();

    const job = await enqueueCleanup(tx, {
      workspaceId,
      productId,
      productImageId: image.id,
      storagePath: image.storagePath,
    });
    const deleted = await tx.orm.public.ProductImage.where({ id: productImageId, productId }).delete();
    if (!deleted) throw new Error("Product image deletion lost its scoped row");
    return { kind: "queued" as const, job };
  });

  if (result.kind === "not-found") return { kind: "not-found" as const };
  const cleanup = await processSafely(dbClient, storage, [result.job]);
  return { kind: result.kind, cleanup };
}

/** Atomically switches the metadata to a replacement object and retains the old path for cleanup. */
export async function replaceImagePathAndQueueCleanup(
  dbClient: CleanupDb,
  workspaceId: string,
  productId: string,
  productImageId: string,
  nextStoragePath: string,
) {
  return dbClient.transaction(async (tx) => {
    const product = await tx.orm.public.Product.first({ id: productId, workspaceId });
    if (!product) return null;
    const image = await tx.orm.public.ProductImage.first({ id: productImageId, productId });
    if (!image) return null;
    const job = await enqueueCleanup(tx, {
      workspaceId,
      productId,
      productImageId,
      storagePath: image.storagePath,
    });
    const updated = await tx.orm.public.ProductImage.where({ id: productImageId, productId }).update({ storagePath: nextStoragePath });
    if (!updated) throw new Error("Product image replacement lost its scoped row");
    return { job, image: updated };
  });
}

export async function retryProductImageCleanup(
  dbClient: CleanupDb,
  workspaceId: string,
  productId: string,
  storage: ProductImageStorage | null,
) {
  const jobs = await dbClient.orm.public.ProductImageCleanup
    .where({ workspaceId, productId })
    .orderBy((job) => job.createdAt.asc())
    .all();
  return processProductImageCleanup(dbClient, storage, jobs);
}

async function processSafely(dbClient: CleanupDb, storage: ProductImageStorage | null, jobs: CleanupJob[]) {
  try {
    return await processProductImageCleanup(dbClient, storage, jobs);
  } catch {
    // The queue row was committed before Storage was touched; an error here is retryable.
    return { pendingCount: jobs.length, attemptedCount: 0 };
  }
}

export async function processProductImageCleanup(
  dbClient: CleanupDb,
  storage: ProductImageStorage | null,
  jobs: CleanupJob[],
): Promise<CleanupResult> {
  if (!storage) return { pendingCount: jobs.length, attemptedCount: 0 };
  let pendingCount = 0;
  let attemptedCount = 0;

  for (const job of jobs) {
    const now = new Date();
    if (job.lockedUntil && job.lockedUntil.getTime() > now.getTime()) {
      pendingCount += 1;
      continue;
    }
    const leaseUntil = new Date(now.getTime() + 120_000);
    const claimed = await dbClient.orm.public.ProductImageCleanup
      .where({ id: job.id, workspaceId: job.workspaceId, lockedUntil: job.lockedUntil, storageDeleted: job.storageDeleted })
      .update({ lockedUntil: leaseUntil, lastAttemptAt: now, retryAttempts: job.retryAttempts + 1 });
    if (!claimed) {
      pendingCount += 1;
      continue;
    }

    attemptedCount += 1;
    if (!claimed.storageDeleted) {
      try {
        await storage.remove(claimed.storagePath);
      } catch (error) {
        await dbClient.orm.public.ProductImageCleanup
          .where({ id: claimed.id, workspaceId: claimed.workspaceId, lockedUntil: leaseUntil })
          .update({ lastError: safeErrorDescription(error), lockedUntil: null });
        pendingCount += 1;
        continue;
      }

      const markedDeleted = await dbClient.orm.public.ProductImageCleanup
        .where({ id: claimed.id, workspaceId: claimed.workspaceId, lockedUntil: leaseUntil, storageDeleted: false })
        .update({ storageDeleted: true, lastError: null, lockedUntil: null });
      if (!markedDeleted) {
        pendingCount += 1;
        continue;
      }
    }

    const removed = await dbClient.orm.public.ProductImageCleanup
      .where({ id: claimed.id, workspaceId: claimed.workspaceId, storageDeleted: true })
      .delete();
    if (!removed) pendingCount += 1;
  }

  return { pendingCount, attemptedCount };
}
