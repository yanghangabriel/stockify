import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  addCartLine, canAddToCart, cartQuantity, cartStorageKey, changeCartQuantity,
  didPriceChange, lineSubtotalCents, parseCart, readCart, removeCartLine, subtotalCents, writeCart,
} from "./cart";

describe("storefront cart", () => {
  it("keeps each workspace cart under its own local storage key and restores saved lines", () => {
    const values = new Map<string, string>([["stockify-cart:alpha", JSON.stringify([{ workspaceSlug: "alpha", productId: "p-1", productSlug: "mug", quantity: 2 }])]]);
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    assert.equal(cartStorageKey("alpha"), "stockify-cart:alpha");
    assert.notEqual(cartStorageKey("alpha"), cartStorageKey("beta"));
    assert.deepEqual(readCart(storage, cartStorageKey("alpha"), "alpha"), [{ workspaceSlug: "alpha", productId: "p-1", productSlug: "mug", quantity: 2 }]);
    assert.deepEqual(readCart(storage, cartStorageKey("beta")), []);
    assert.equal(writeCart(storage, cartStorageKey("beta"), [{ productSlug: "bowl", quantity: 3 }]), true);
    assert.deepEqual(readCart(storage, cartStorageKey("beta"), "beta"), [{ workspaceSlug: "beta", productSlug: "bowl", quantity: 3 }]);
    assert.equal(writeCart(null, cartStorageKey("beta"), []), false);
    assert.equal(writeCart(storage, cartStorageKey("alpha"), []), true);
    assert.deepEqual(readCart(storage, cartStorageKey("alpha"), "alpha"), []);
  });

  it("adds, increments, clamps, changes, and removes quantities", () => {
    let lines = addCartLine([], { workspaceSlug: "alpha", productId: "p-1", productSlug: "mug", priceAtAdd: "4.00" });
    lines = addCartLine(lines, { workspaceSlug: "alpha", productId: "p-1", productSlug: "mug", priceAtAdd: "4.00" });
    assert.equal(cartQuantity(lines), 2);
    lines = changeCartQuantity(lines, "mug", 150);
    assert.equal(lines[0]?.quantity, 99);
    lines = changeCartQuantity(lines, "mug", 0);
    assert.equal(lines[0]?.quantity, 1);
    assert.deepEqual(removeCartLine(lines, "mug"), []);
  });

  it("rejects malformed stored data and only allows available products to be added", () => {
    assert.deepEqual(parseCart([{ productSlug: "valid", quantity: 1 }, { productSlug: "bad", quantity: 100 }, null], "alpha"), [{ workspaceSlug: "alpha", productSlug: "valid", quantity: 1 }]);
    assert.equal(canAddToCart("OUT_OF_STOCK"), false);
    assert.equal(canAddToCart("LOW_STOCK"), true);
    assert.equal(canAddToCart("IN_STOCK"), true);
  });

  it("calculates subtotal from current API prices and excludes unavailable lines", () => {
    const product = (price: string, availability: "IN_STOCK" | "OUT_OF_STOCK") => ({
      id: "p", name: "Mug", slug: "mug", sku: "M-1", description: null, price,
      category: null, availability, images: [], primaryImage: null,
    });
    assert.equal(subtotalCents([
      { product: product("12.35", "IN_STOCK"), quantity: 2 },
      { product: product("99.00", "OUT_OF_STOCK"), quantity: 1 },
    ]), 2470);
    assert.equal(lineSubtotalCents("0.10", 3), 30);
    assert.equal(lineSubtotalCents("12.345", 3), 3705);
  });

  it("keeps a non-authoritative price snapshot so customers can be told when current API prices change", () => {
    const lines = addCartLine([], { workspaceSlug: "alpha", productId: "p-1", productSlug: "mug", priceAtAdd: "12.50" });
    assert.deepEqual(parseCart(lines, "alpha"), [{ workspaceSlug: "alpha", productId: "p-1", productSlug: "mug", quantity: 1, priceAtAdd: "12.50" }]);
    assert.equal(didPriceChange(lines[0]?.priceAtAdd, "12.50"), false);
    assert.equal(didPriceChange(lines[0]?.priceAtAdd, "13.00"), true);
    assert.equal(didPriceChange(undefined, "13.00"), false);
  });

  it("rejects lines stored under another workspace and merges duplicate product identifiers", () => {
    assert.deepEqual(parseCart([{ workspaceSlug: "beta", productId: "p-1", productSlug: "mug", quantity: 2 }], "alpha"), []);
    const first = addCartLine([], { workspaceSlug: "alpha", productId: "p-1", productSlug: "mug", priceAtAdd: "1.00" });
    const second = addCartLine(first, { workspaceSlug: "alpha", productId: "p-1", productSlug: "mug", priceAtAdd: "2.00" });
    assert.equal(second.length, 1);
    assert.equal(second[0]?.quantity, 2);
    assert.equal(second[0]?.priceAtAdd, "1.00");
  });
});
