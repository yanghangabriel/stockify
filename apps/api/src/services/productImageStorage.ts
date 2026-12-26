import { createClient } from "@supabase/supabase-js";

export const PRODUCT_IMAGE_BUCKET = "product-images";
export const PRODUCT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PRODUCT_IMAGE_SIGNED_URL_TTL_SECONDS = 60 * 60;

export type ProductImageMimeType = "image/jpeg" | "image/png" | "image/webp";

export interface ProductImageStorage {
  upload(path: string, body: Buffer, contentType: ProductImageMimeType): Promise<void>;
  remove(path: string): Promise<void>;
  createSignedUrl(path: string): Promise<string>;
}

/** Creates a server-only Storage client. The secret key is never read by Vite code. */
export function createProductImageStorage(
  env: NodeJS.ProcessEnv = process.env,
): ProductImageStorage | null {
  const url = env.SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) return null;

  const client = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const bucket = client.storage.from(PRODUCT_IMAGE_BUCKET);

  return {
    async upload(path, body, contentType) {
      const { error } = await bucket.upload(path, body, {
        contentType,
        cacheControl: "3600",
        upsert: false,
      });
      if (error) throw error;
    },
    async remove(path) {
      const { error } = await bucket.remove([path]);
      if (error) throw error;
    },
    async createSignedUrl(path) {
      const { data, error } = await bucket.createSignedUrl(path, PRODUCT_IMAGE_SIGNED_URL_TTL_SECONDS);
      if (error || !data?.signedUrl) throw error ?? new Error("Storage did not return a signed URL");
      return data.signedUrl;
    },
  };
}
