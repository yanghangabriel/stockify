import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgresql://stockify_test:unused@127.0.0.1:5432/stockify_test";
const { newProductPublicationFields, parseProductBody, publicationFields } = await import("./routes/products.js");

describe("product publishing", () => {
  it("creates product input as a draft unless publication is explicitly handled later", () => {
    const parsed = parseProductBody({ sku: "SKU-1", name: "Item", price: 10 }, { requireMinStock: false });
    assert.equal(parsed.ok, true);
    if (parsed.ok) assert.equal(parsed.value.isPublished, undefined);
    assert.deepEqual(newProductPublicationFields(), { isPublished: false, publishedAt: null });
  });

  it("requires a valid product slug before publishing", () => {
    assert.equal(parseProductBody({ sku: "SKU-1", name: "Item", price: 10, isPublished: true }, { requireMinStock: false }).ok, false);
    assert.equal(parseProductBody({ sku: "SKU-1", name: "Item", price: 10, slug: "Bad slug", isPublished: true }, { requireMinStock: false }).ok, false);
    const parsed = parseProductBody({ sku: "SKU-1", name: "Item", price: 10, slug: "item-1", isPublished: true }, { requireMinStock: false });
    assert.equal(parsed.ok, true);
  });

  it("sets publication time when publishing and clears it on unpublish", () => {
    const now = new Date("2026-12-23T12:00:00.000Z");
    const draft = publicationFields({ isPublished: false, publishedAt: null, slug: "item" }, { isPublished: true }, now);
    assert.deepEqual(draft, { isPublished: true, publishedAt: now, slug: "item" });
    const live = publicationFields({ isPublished: true, publishedAt: now, slug: "item" }, { isPublished: false }, new Date());
    assert.deepEqual(live, { isPublished: false, publishedAt: null, slug: "item" });
  });

  it("preserves a publication date while saving other product fields", () => {
    const publishedAt = new Date("2026-12-20T12:00:00.000Z");
    assert.deepEqual(publicationFields({ isPublished: true, publishedAt, slug: "item" }, { slug: "new-item" }), {
      isPublished: true, publishedAt, slug: "new-item",
    });
  });
});
