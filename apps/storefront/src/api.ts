import {
  staticCreateOrder,
  staticGetCategories,
  staticGetProduct,
  staticGetProducts,
  staticGetStore,
  staticSimulateDemoPayment,
  staticTrackOrder,
} from "./staticDemo";

const rawApiBase = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/$/, "");
const API_BASE = rawApiBase || "/api";
export const isStaticDemo = import.meta.env.VITE_DEMO_STATIC === "true" && !rawApiBase;
const inFlight = new Map<string, Promise<unknown>>();

function throwApiError(message: string, status: number): never {
  throw new ApiError(message, status);
}

export type Availability = "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK";
export type PublicStore = { storeName: string; storefrontSlug: string; description: string | null };
export type PublicCategory = { id: string; name: string; description: string | null };
export type PublicImage = { altText: string | null; sortOrder: number; isPrimary: boolean; url: string };
export type PublicProduct = {
  id: string;
  name: string;
  slug: string;
  sku: string;
  description: string | null;
  price: string;
  category: PublicCategory | null;
  availability: Availability;
  primaryImage?: { altText: string | null; url: string } | null;
};
export type PublicProductDetail = PublicProduct & { images: PublicImage[]; primaryImage: PublicImage | null };
export type ProductPage = { data: PublicProduct[]; pagination: { page: number; limit: number; total: number; totalPages: number } };
export type CheckoutInput = { trackingToken: string; customer: { name: string; email: string; phone?: string; shippingAddress: string }; items: Array<{ productId: string; quantity: number }> };
export type CheckoutResult = { orderNumber: string; status: string; paymentStatus: string; total: string; createdAt: string; items: Array<{ productName: string; productSku: string; quantity: number; unitPrice: string; lineTotal: string }> };
export type TrackedOrder = CheckoutResult & { subtotal: string; shippingFee: string; paymentMethod: DemoPaymentMethod | null; demoPaymentReference: string | null; isDemo: boolean; items: Array<{ productName: string; productSku: string; productSlug: string; quantity: number; unitPrice: string; lineTotal: string }> };
export type DemoPaymentMethod = "FPX_ONLINE_BANKING" | "CARD" | "EWALLET" | "CASH_ON_DELIVERY";
export type DemoPaymentScenario = "success" | "failure" | "cancelled";
export type DemoPaymentResult = { isDemo: true; orderNumber: string; orderStatus: string; paymentMethod: DemoPaymentMethod; paymentStatus: "DEMO_SUCCESS" | "DEMO_FAILED" | "DEMO_CANCELLED"; transactionReference: string; total: string; createdAt: string; reason: string | null; items: CheckoutResult["items"] };

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type Envelope<T> = { success: boolean; data?: T; message?: string; pagination?: ProductPage["pagination"] };

async function request<T>(path: string): Promise<Envelope<T>> {
  const url = `${API_BASE}${path}`;
  const active = inFlight.get(url);
  if (active) return active as Promise<Envelope<T>>;
  const promise = (async () => {
    let response: Response | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        response = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store" });
        if (response.status < 500 || attempt === 1) break;
      } catch {
        if (attempt === 1) throw new ApiError("We could not connect to this store. Check your connection and try again.", 0);
      }
      await new Promise((resolve) => window.setTimeout(resolve, 200));
    }
    if (!response) throw new ApiError("We could not connect to this store. Check your connection and try again.", 0);
    let body: Envelope<T>;
    try {
      body = await response.json() as Envelope<T>;
    } catch {
      throw new ApiError("The store returned an unreadable response.", response.status);
    }
    if (!response.ok || body.success !== true || body.data === undefined) {
      throw new ApiError(body.message || (response.status === 404 ? "This store or product is unavailable." : "We could not load this page."), response.status);
    }
    return body;
  })();
  inFlight.set(url, promise);
  try {
    return await promise;
  } finally {
    inFlight.delete(url);
  }
}

export async function getStore(slug: string) {
  if (isStaticDemo) return staticGetStore(slug, throwApiError);
  return (await request<PublicStore>(`/storefront/${encodeURIComponent(slug)}`)).data!;
}

export async function getProducts(slug: string, params: URLSearchParams = new URLSearchParams()) {
  if (isStaticDemo) return staticGetProducts(slug, params, throwApiError);
  const query = params.toString();
  const response = await request<PublicProduct[]>(`/storefront/${encodeURIComponent(slug)}/products${query ? `?${query}` : ""}`);
  return { data: response.data!, pagination: response.pagination! };
}

export async function getProduct(slug: string, productSlug: string) {
  if (isStaticDemo) return staticGetProduct(slug, productSlug, throwApiError);
  return (await request<PublicProductDetail>(`/storefront/${encodeURIComponent(slug)}/products/${encodeURIComponent(productSlug)}`)).data!;
}

export async function getCategories(slug: string) {
  if (isStaticDemo) return staticGetCategories(slug, throwApiError);
  return (await request<PublicCategory[]>(`/storefront/${encodeURIComponent(slug)}/categories`)).data!;
}

export async function createOrder(slug: string, input: CheckoutInput): Promise<CheckoutResult> {
  if (isStaticDemo) return staticCreateOrder(slug, input, throwApiError);
  let response: Response;
  try { response = await fetch(`${API_BASE}/storefront/${encodeURIComponent(slug)}/orders`, { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(input), cache: "no-store" }); }
  catch { throw new ApiError("We could not connect to this store. Check your connection and try again.", 0); }
  const body = await response.json() as Envelope<CheckoutResult>;
  if (!response.ok || body.success !== true || !body.data) throw new ApiError(body.message || "Checkout could not be completed.", response.status);
  return body.data;
}

export async function trackOrder(slug: string, orderNumber: string, trackingToken: string): Promise<TrackedOrder> {
  if (isStaticDemo) return staticTrackOrder(slug, orderNumber, trackingToken, throwApiError);
  let response: Response;
  try { response = await fetch(`${API_BASE}/storefront/${encodeURIComponent(slug)}/orders/track`, { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify({ orderNumber, trackingToken }), cache: "no-store" }); }
  catch { throw new ApiError("We could not connect to this store. Check your connection and try again.", 0); }
  const body = await response.json() as Envelope<TrackedOrder>;
  if (!response.ok || body.success !== true || !body.data) throw new ApiError(body.message || "Order could not be found.", response.status);
  return body.data;
}

export async function simulateDemoPayment(slug: string, input: { orderNumber: string; trackingToken: string; idempotencyKey: string; paymentMethod: DemoPaymentMethod; scenario: DemoPaymentScenario }): Promise<DemoPaymentResult> {
  if (isStaticDemo) return staticSimulateDemoPayment(slug, input, throwApiError);
  let response: Response;
  try { response = await fetch(`${API_BASE}/storefront/${encodeURIComponent(slug)}/orders/demo-payment`, { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(input), cache: "no-store" }); }
  catch { throw new ApiError("We could not connect to this store. Check your connection and try again.", 0); }
  const body = await response.json() as Envelope<DemoPaymentResult>;
  if (!response.ok || body.success !== true || !body.data) throw new ApiError(body.message || "The demo payment could not be completed.", response.status);
  return body.data;
}

export function formatPrice(value: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return value;
  return new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR", maximumFractionDigits: 2 }).format(amount);
}
