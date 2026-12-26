import type { Availability, PublicProductDetail } from "./api";

export type CartLine = { workspaceSlug: string; productId?: string; productSlug: string; quantity: number; priceAtAdd?: string };
export type CartProductRef = { workspaceSlug: string; productId: string; productSlug: string; priceAtAdd: string };

export function cartStorageKey(workspaceSlug: string) {
  return `stockify-cart:${workspaceSlug}`;
}

export function getBrowserStorage(): Storage | null {
  try { return window.localStorage; }
  catch { return null; }
}

export function parseCart(value: unknown, workspaceSlug = ""): CartLine[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): CartLine[] => {
    if (!item || typeof item.productSlug !== "string" || item.productSlug.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.productSlug)
      || !Number.isInteger(item.quantity) || item.quantity <= 0 || item.quantity > 99) return [];
    if (typeof item.workspaceSlug === "string" && workspaceSlug && item.workspaceSlug !== workspaceSlug) return [];
    const line: CartLine = { workspaceSlug: workspaceSlug || (typeof item.workspaceSlug === "string" ? item.workspaceSlug : ""), productSlug: item.productSlug, quantity: item.quantity };
    if (typeof item.productId === "string") line.productId = item.productId;
    if (typeof item.priceAtAdd === "string" && Number.isFinite(Number(item.priceAtAdd)) && Number(item.priceAtAdd) >= 0) line.priceAtAdd = item.priceAtAdd;
    return [line];
  });
}

export function readCart(storage: Pick<Storage, "getItem"> | null, key: string, workspaceSlug = ""): CartLine[] {
  if (!storage) return [];
  try { return parseCart(JSON.parse(storage.getItem(key) || "[]"), workspaceSlug); }
  catch { return []; }
}

export function writeCart(storage: Pick<Storage, "setItem"> | null, key: string, lines: CartLine[]) {
  if (!storage) return false;
  try { storage.setItem(key, JSON.stringify(parseCart(lines, key.slice("stockify-cart:".length)))); return true; }
  catch { return false; }
}

export function addCartLine(lines: CartLine[], product: CartProductRef): CartLine[] {
  const line = lines.find((item) => item.workspaceSlug === product.workspaceSlug && item.productSlug === product.productSlug);
  if (line) return lines.map((item) => item === line ? { ...item, productId: product.productId, quantity: Math.min(item.quantity + 1, 99) } : item);
  return [...lines, { workspaceSlug: product.workspaceSlug, productId: product.productId, productSlug: product.productSlug, quantity: 1, priceAtAdd: product.priceAtAdd }];
}

export function changeCartQuantity(lines: CartLine[], productSlug: string, quantity: number): CartLine[] {
  return lines.map((line) => line.productSlug === productSlug
    ? { ...line, quantity: Math.max(1, Math.min(99, Math.floor(quantity) || 1)) }
    : line);
}

export function removeCartLine(lines: CartLine[], productSlug: string): CartLine[] {
  return lines.filter((line) => line.productSlug !== productSlug);
}

export function cartQuantity(lines: CartLine[]) {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

export function canAddToCart(availability: Availability) {
  return availability !== "OUT_OF_STOCK";
}

export function didPriceChange(priceAtAdd: string | undefined, currentPrice: string) {
  if (priceAtAdd === undefined) return false;
  const previous = priceToCents(priceAtAdd);
  const current = priceToCents(currentPrice);
  return previous === null || current === null || previous !== current;
}

export function lineSubtotalCents(price: string, quantity: number) {
  const cents = priceToCents(price);
  if (cents === null || !Number.isSafeInteger(quantity) || quantity <= 0) return 0;
  const result = BigInt(cents) * BigInt(quantity);
  return result <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(result) : 0;
}

function priceToCents(value: string): number | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) return null;
  const whole = BigInt(match[1]!);
  const fraction = match[2] ?? "";
  let cents = whole * 100n + BigInt((fraction.slice(0, 2) + "00").slice(0, 2));
  if (fraction.length > 2 && fraction[2]! >= "5") cents += 1n;
  return cents <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(cents) : null;
}

export function subtotalCents(items: Array<{ product: PublicProductDetail | null; quantity: number }>) {
  return items.reduce((sum, item) => item.product && canAddToCart(item.product.availability)
    ? sum + lineSubtotalCents(item.product.price, item.quantity)
    : sum, 0);
}
