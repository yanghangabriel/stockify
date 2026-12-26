import { randomUUID } from "node:crypto";
import express, { Router, type Request, type RequestHandler } from "express";
import { db } from "../prisma/db.js";
import { requireWorkspaceRole } from "../middleware/auth.js";
import { logFailure } from "../services/logger.js";
import {
  createProductImageStorage,
  PRODUCT_IMAGE_MAX_BYTES,
  type ProductImageMimeType,
  type ProductImageStorage,
} from "../services/productImageStorage.js";
import {
  deleteImageAndQueueCleanup,
  processProductImageCleanup,
  replaceImagePathAndQueueCleanup,
  retryProductImageCleanup,
  ProductImageCleanupUnavailableError,
} from "../services/productImageCleanup.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXTENSIONS: Record<ProductImageMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const writeRoles = ["Owner", "Admin", "Staff"] as const;

type ImageDb = typeof db;
type RouterOptions = {
  dbClient?: ImageDb;
  getStorage?: () => ProductImageStorage | null;
  logger?: (context: string, error?: unknown) => void;
};

let cachedStorage: ProductImageStorage | null | undefined;
function defaultStorage(): ProductImageStorage | null {
  if (cachedStorage === undefined || cachedStorage === null) cachedStorage = createProductImageStorage();
  return cachedStorage;
}

function fail(res: express.Response, status: number, message: string) {
  res.status(status).json({ success: false, message });
}

function getParam(req: Request, name: string): string {
  const value = req.params[name];
  return typeof value === "string" ? value : "";
}

function parseMimeType(req: Request): ProductImageMimeType | null {
  const value = req.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  return value === "image/jpeg" || value === "image/png" || value === "image/webp" ? value : null;
}

function hasMatchingImageSignature(body: Buffer, mimeType: ProductImageMimeType): boolean {
  if (mimeType === "image/jpeg") return body.length >= 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff;
  if (mimeType === "image/png") return body.length >= 8 && body.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return body.length >= 12 && body.toString("ascii", 0, 4) === "RIFF" && body.toString("ascii", 8, 12) === "WEBP";
}

function parsedBody(req: Request): Buffer | null {
  return Buffer.isBuffer(req.body) ? req.body : null;
}

function imageDto(image: {
  id: string;
  productId: string;
  altText: string | null;
  sortOrder: number;
  isPrimary: boolean;
  createdAt: Date;
}, url: string) {
  return {
    id: image.id,
    productId: image.productId,
    altText: image.altText,
    sortOrder: image.sortOrder,
    isPrimary: image.isPrimary,
    createdAt: image.createdAt,
    url,
  };
}

function imageBody(req: Request): { body: Buffer; mimeType: ProductImageMimeType } | null {
  const mimeType = parseMimeType(req);
  const body = parsedBody(req);
  if (!mimeType || !body || body.length === 0 || body.length > PRODUCT_IMAGE_MAX_BYTES) return null;
  if (!hasMatchingImageSignature(body, mimeType)) return null;
  return { body, mimeType };
}

function storagePath(workspaceId: string, productId: string, mimeType: ProductImageMimeType) {
  return `${workspaceId}/${productId}/${randomUUID()}.${EXTENSIONS[mimeType]}`;
}

function uploadBodyParser(): RequestHandler {
  return express.raw({ type: () => true, limit: PRODUCT_IMAGE_MAX_BYTES });
}

export function createProductImagesRouter(options: RouterOptions = {}) {
  const router = Router({ mergeParams: true });
  const dbClient = options.dbClient ?? db;
  const getStorage = options.getStorage ?? defaultStorage;
  const log = options.logger ?? logFailure;

  router.post("/cleanup/retry", requireWorkspaceRole(...writeRoles), async (req, res) => {
    const productId = getParam(req, "productId");
    if (!UUID.test(productId)) { fail(res, 400, "Invalid product ID"); return; }
    try {
      const result = await retryProductImageCleanup(dbClient, req.workspaceId!, productId, getStorage());
      const cleanupPending = result.pendingCount > 0;
      res.status(cleanupPending ? 202 : 200).json({
        success: true,
        message: cleanupPending ? "Image cleanup is still pending" : "Image cleanup completed",
        data: { cleanupPending, pendingCount: result.pendingCount, attemptedCount: result.attemptedCount },
      });
    } catch (error) {
      log("Failed to retry product image cleanup", error);
      fail(res, 503, "Could not retry product image cleanup");
    }
  });

  async function authorizedProduct(req: Request) {
    const productId = getParam(req, "productId");
    if (!UUID.test(productId)) return null;
    return dbClient.orm.public.Product.first({ id: productId, workspaceId: req.workspaceId! });
  }

  function storageOrRespond(res: express.Response): ProductImageStorage | null {
    const storage = getStorage();
    if (!storage) fail(res, 503, "Product image storage is not configured");
    return storage;
  }

  router.get("/", async (req, res) => {
    const productId = getParam(req, "productId");
    if (!UUID.test(productId)) { fail(res, 400, "Invalid product ID"); return; }
    const storage = storageOrRespond(res);
    if (!storage) return;
    try {
      const product = await authorizedProduct(req);
      if (!product) { fail(res, 404, "Product not found"); return; }
      const images = await dbClient.orm.public.ProductImage
        .where({ productId })
        .orderBy([(image) => image.sortOrder.asc(), (image) => image.createdAt.asc()])
        .all();
      const data = await Promise.all(images.map(async (image) => imageDto(image, await storage.createSignedUrl(image.storagePath))));
      res.json({ success: true, data });
    } catch (error) {
      log("Failed to list product images", error);
      fail(res, 500, "Could not load product images");
    }
  });

  router.post("/", requireWorkspaceRole(...writeRoles), uploadBodyParser(), async (req, res) => {
    const productId = getParam(req, "productId");
    if (!UUID.test(productId)) { fail(res, 400, "Invalid product ID"); return; }
    const upload = imageBody(req);
    if (!upload) { fail(res, 415, "Upload a valid JPEG, PNG, or WebP image under 5 MB"); return; }
    const storage = storageOrRespond(res);
    if (!storage) return;
    try {
      const product = await authorizedProduct(req);
      if (!product) { fail(res, 404, "Product not found"); return; }
      const path = storagePath(req.workspaceId!, productId, upload.mimeType);
      await storage.upload(path, upload.body, upload.mimeType);
      try {
        const url = await storage.createSignedUrl(path);
        const image = await dbClient.orm.public.ProductImage.create({
          productId,
          storagePath: path,
          altText: null,
          sortOrder: 0,
          isPrimary: false,
        });
        res.status(201).json({ success: true, data: imageDto(image, url) });
      } catch (error) {
        try { await storage.remove(path); } catch (cleanupError) { log("Failed to clean up an image upload", cleanupError); }
        throw error;
      }
    } catch (error) {
      log("Failed to upload product image", error);
      fail(res, 502, "Could not store the product image");
    }
  });

  router.patch("/:imageId", requireWorkspaceRole(...writeRoles), async (req, res) => {
    const productId = getParam(req, "productId");
    const imageId = getParam(req, "imageId");
    if (!UUID.test(productId) || !UUID.test(imageId)) { fail(res, 400, "Invalid product or image ID"); return; }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: { altText?: string | null; sortOrder?: number; isPrimary?: boolean } = {};
    if (Object.hasOwn(body, "altText")) {
      if (body.altText !== null && (typeof body.altText !== "string" || body.altText.length > 500)) { fail(res, 400, "Alt text must be 500 characters or fewer"); return; }
      patch.altText = body.altText as string | null;
    }
    if (Object.hasOwn(body, "sortOrder")) {
      if (typeof body.sortOrder !== "number" || !Number.isSafeInteger(body.sortOrder) || body.sortOrder < 0 || body.sortOrder > 1_000_000) { fail(res, 400, "Sort order must be a whole number from 0 to 1000000"); return; }
      patch.sortOrder = body.sortOrder;
    }
    if (Object.hasOwn(body, "isPrimary")) {
      if (typeof body.isPrimary !== "boolean") { fail(res, 400, "Primary status must be true or false"); return; }
      patch.isPrimary = body.isPrimary;
    }
    if (Object.keys(patch).length === 0) { fail(res, 400, "Provide altText, sortOrder, or isPrimary to update"); return; }
    const storage = storageOrRespond(res);
    if (!storage) return;
    try {
      const product = await authorizedProduct(req);
      if (!product) { fail(res, 404, "Product not found"); return; }
      const current = await dbClient.orm.public.ProductImage.first({ id: imageId, productId });
      if (!current) { fail(res, 404, "Product image not found"); return; }
      const updated = await dbClient.transaction(async (tx) => {
        if (patch.isPrimary === true) {
          const all = await tx.orm.public.ProductImage.where({ productId }).all();
          for (const image of all) {
            await tx.orm.public.ProductImage.where({ id: image.id, productId }).update({ isPrimary: false });
          }
        }
        return tx.orm.public.ProductImage.where({ id: imageId, productId }).update(patch as never);
      });
      if (!updated) { fail(res, 404, "Product image not found"); return; }
      const url = await storage.createSignedUrl(updated.storagePath);
      res.json({ success: true, data: imageDto(updated, url) });
    } catch (error) {
      log("Failed to update product image", error);
      fail(res, 500, "Could not update the product image");
    }
  });

  router.put("/:imageId/file", requireWorkspaceRole(...writeRoles), uploadBodyParser(), async (req, res) => {
    const productId = getParam(req, "productId");
    const imageId = getParam(req, "imageId");
    if (!UUID.test(productId) || !UUID.test(imageId)) { fail(res, 400, "Invalid product or image ID"); return; }
    const upload = imageBody(req);
    if (!upload) { fail(res, 415, "Upload a valid JPEG, PNG, or WebP image under 5 MB"); return; }
    const storage = storageOrRespond(res);
    if (!storage) return;
    try {
      const product = await authorizedProduct(req);
      if (!product) { fail(res, 404, "Product not found"); return; }
      const current = await dbClient.orm.public.ProductImage.first({ id: imageId, productId });
      if (!current) { fail(res, 404, "Product image not found"); return; }
      const nextPath = storagePath(req.workspaceId!, productId, upload.mimeType);
      await storage.upload(nextPath, upload.body, upload.mimeType);
      let nextUrl: string;
      try {
        nextUrl = await storage.createSignedUrl(nextPath);
      } catch (error) {
        try { await storage.remove(nextPath); } catch (cleanupError) { log("Failed to clean up a replacement upload", cleanupError); }
        throw error;
      }
      let replacement;
      try {
        replacement = await replaceImagePathAndQueueCleanup(dbClient, req.workspaceId!, productId, imageId, nextPath);
      } catch (error) {
        try { await storage.remove(nextPath); } catch (cleanupError) { log("Failed to clean up a replacement upload", cleanupError); }
        throw error;
      }
      if (!replacement) {
        try { await storage.remove(nextPath); } catch (cleanupError) { log("Failed to clean up a replacement upload", cleanupError); }
        fail(res, 404, "Product image not found");
        return;
      }
      let cleanupPending = false;
      try {
        cleanupPending = (await processProductImageCleanup(dbClient, storage, [replacement.job])).pendingCount > 0;
      } catch (error) {
        cleanupPending = true;
        log("Failed to process queued replacement cleanup", error);
      }
      res.status(cleanupPending ? 202 : 200).json({ success: true, data: { image: imageDto(replacement.image, nextUrl), storageCleanupPending: cleanupPending, cleanupPending } });
    } catch (error) {
      log("Failed to replace product image", error);
      fail(res, 502, "Could not replace the product image");
    }
  });

  router.delete("/:imageId", requireWorkspaceRole(...writeRoles), async (req, res) => {
    const productId = getParam(req, "productId");
    const imageId = getParam(req, "imageId");
    if (!UUID.test(productId) || !UUID.test(imageId)) { fail(res, 400, "Invalid product or image ID"); return; }
    const storage = storageOrRespond(res);
    if (!storage) return;
    try {
      const result = await deleteImageAndQueueCleanup(dbClient, req.workspaceId!, productId, imageId, storage);
      if (result.kind === "not-found") { fail(res, 404, "Product image not found"); return; }
      const cleanupPending = result.cleanup.pendingCount > 0;
      res.status(cleanupPending ? 202 : 200).json({
        success: true,
        message: cleanupPending ? "Image deleted; Storage cleanup is pending" : "Image deleted successfully",
        data: { deleted: true, cleanupPending, pendingCount: result.cleanup.pendingCount },
      });
    } catch (error) {
      log("Failed to delete product image", error);
      fail(res, error instanceof ProductImageCleanupUnavailableError ? 503 : 500,
        error instanceof ProductImageCleanupUnavailableError
          ? "Image cleanup could not be recorded; the image was not deleted"
          : "Could not safely delete the product image");
    }
  });

  return router;
}

export default createProductImagesRouter();
