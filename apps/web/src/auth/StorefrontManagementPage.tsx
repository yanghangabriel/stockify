import { AdminDialog } from "../AdminDialog";
import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { useWorkspace } from "./WorkspaceContext";
import {
  deleteProductImage, getInventory, getProductImages, getProducts, updateProduct, updateProductImage,
  updateWorkspace, uploadProductImage, type InventoryRow, type Product, type ProductImage,
} from "../services/productService";
import { attachDemoProductImages, formatDemoCatalogSummary, loadDemoCatalog } from "../services/demoCatalog";
import "./storefront-management.css";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const storefrontBase = (import.meta.env.VITE_STOREFRONT_BASE_URL as string | undefined)?.trim().replace(/\/$/, "")
  || (import.meta.env.DEV && window.location.hostname === "localhost" ? "http://localhost:5174" : window.location.origin);

export function StorefrontManagementPage() {
  const { current, refresh: refreshWorkspace } = useWorkspace();
  const [products, setProducts] = useState<Product[]>([]);
  const [inventory, setInventory] = useState<InventoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Product | null>(null);
  const [images, setImages] = useState<ProductImage[]>([]);
  const [imageCounts, setImageCounts] = useState<Record<string, number>>({});
  const [imageCountsComplete, setImageCountsComplete] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [preview, setPreview] = useState<Product | null>(null);
  const [productSlugs, setProductSlugs] = useState<Record<string, string>>({});
  const [enabled, setEnabled] = useState(current?.storefrontEnabled ?? false);
  const [slug, setSlug] = useState(current?.storefrontSlug ?? "");
  const [description, setDescription] = useState(current?.description ?? "");
  const [loadingDemo, setLoadingDemo] = useState(false);

  const canManage = current?.role === "Owner" || current?.role === "Admin";
  const storefrontUrl = slugPattern.test(slug) ? `${storefrontBase}/${slug}` : "";
  const load = useCallback(async () => {
    if (!current) return;
    setLoading(true); setError("");
    try {
      const [productRows, stockRows] = await Promise.all([getProducts(), getInventory()]);
      setProducts(productRows); setInventory(stockRows);
      let complete = true;
      const counts = await Promise.all(productRows.map(async (product) => {
        try { return [product.id, (await getProductImages(product.id)).length] as const; }
        catch { complete = false; return [product.id, null] as const; }
      }));
      setImageCounts(Object.fromEntries(counts.filter((count): count is readonly [string, number] => count[1] !== null)));
      setImageCountsComplete(complete);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load storefront data"); }
    finally { setLoading(false); }
  }, [current]);
  // Loading remote workspace data is an intentional effect; load updates state after awaiting API calls.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);
  const selectedProductId = selected?.id;
  useEffect(() => {
    if (!selectedProductId) return;
    let active = true;
    void getProductImages(selectedProductId).then((value) => { if (active) setImages(value); }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Could not load product images"); });
    return () => { active = false; };
  }, [selectedProductId]);

  const publishedCount = products.filter((product) => product.isPublished).length;
  const draftsCount = products.length - publishedCount;
  const withoutImages = products.filter((product) => (imageCounts[product.id] ?? 0) === 0).length;
  const lowStockCount = useMemo(() => new Set(inventory.filter((row) => row.quantity <= row.minStock).map((row) => row.productId)).size, [inventory]);

  const publish = async (product: Product, next: boolean) => {
    if (!next && !window.confirm(`Unpublish “${product.name}”? It will be removed from the public storefront.`)) return;
    if (next && !product.slug) { setSelected(product); setNotice("Add a product slug in the product editor before publishing."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const updated = await updateProduct(product.id, { sku: product.sku, name: product.name, description: product.description, price: Number(product.price), costPrice: product.costPrice === null ? null : Number(product.costPrice), minStock: product.minStock, categoryId: product.categoryId, slug: product.slug, isPublished: next });
      setProducts((rows) => rows.map((row) => row.id === updated.id ? updated : row)); setNotice(next ? "Product published." : "Product unpublished.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not change publication status"); }
    finally { setBusy(false); }
  };
  const saveProductSlug = async (product: Product) => {
    const nextSlug = (productSlugs[product.id] ?? product.slug ?? "").trim().toLowerCase();
    if (nextSlug && !slugPattern.test(nextSlug)) { setError("Product slug must use lowercase letters, numbers, and single hyphens."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const updated = await updateProduct(product.id, { sku: product.sku, name: product.name, description: product.description, price: Number(product.price), costPrice: product.costPrice === null ? null : Number(product.costPrice), minStock: product.minStock, categoryId: product.categoryId, slug: nextSlug || null });
      setProducts((rows) => rows.map((row) => row.id === updated.id ? updated : row)); setNotice("Product slug saved.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save product slug"); }
    finally { setBusy(false); }
  };

  const saveSettings = async () => {
    if (!canManage) return;
    if (slug && !slugPattern.test(slug)) { setError("Use lowercase letters, numbers, and single hyphens in the storefront slug."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      await updateWorkspace({ description: description.trim() || null, storefrontSlug: slug.trim() || null, storefrontEnabled: enabled });
      await refreshWorkspace(); setNotice("Storefront settings saved.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save storefront settings"); }
    finally { setBusy(false); }
  };

  const handleLoadDemo = async () => {
    if (!canManage || loadingDemo || busy) return;
    if (!window.confirm(
      "Load the 8 NovaTech demo products (6 published for the storefront, 2 drafts) with 3 categories, 2 warehouses, and opening stock?\n\nExisting SKUs, categories, and warehouses will be skipped safely."
    )) return;
    setLoadingDemo(true); setError(""); setNotice("");
    try {
      const result = await loadDemoCatalog(current);
      if (result.storefrontSlug) setSlug(result.storefrontSlug);
      setEnabled(result.storefrontEnabled);
      if (!description.trim() && result.storefrontEnabled) setDescription("Thoughtful tools for modern workspaces.");
      await Promise.all([load(), refreshWorkspace()]);
      if (result.storefrontWarning) setError(result.storefrontWarning);
      else setNotice(formatDemoCatalogSummary(result));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load demo products");
    } finally {
      setLoadingDemo(false);
    }
  };

  const handleAttachDemoPhotos = async () => {
    if (!canManage || loadingDemo || busy) return;
    setLoadingDemo(true); setError(""); setNotice("");
    try {
      const result = await attachDemoProductImages(products);
      await load();
      if (selected) setImages(await getProductImages(selected.id));
      if (result.warning) setError(result.warning);
      else setNotice(result.attached > 0
        ? `Attached ${result.attached} demo photo${result.attached === 1 ? "" : "s"} to your products.`
        : "Matching demo products already have images (or no matching SKUs found).");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not attach demo photos");
    } finally {
      setLoadingDemo(false);
    }
  };

  const uploadFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []); event.target.value = "";
    if (!selected || files.length === 0) return;
    if (files.some((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)) {
      setError("Use JPEG, PNG, or WebP images up to 5 MB each."); return;
    }
    setBusy(true); setError("");
    try {
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        setProgress(`Uploading ${i + 1} of ${files.length}: 0%`);
        await uploadProductImage(selected.id, file, (percent) => setProgress(`Uploading ${i + 1} of ${files.length}: ${percent}%`));
      }
      setImages(await getProductImages(selected.id)); setNotice(`${files.length} image${files.length === 1 ? "" : "s"} uploaded.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Image upload failed"); }
    finally { setProgress(""); setBusy(false); }
  };

  const updateImage = async (image: ProductImage, changes: Partial<Pick<ProductImage, "altText" | "sortOrder" | "isPrimary">>) => {
    if (!selected) return;
    setBusy(true); setError("");
    try { const updated = await updateProductImage(selected.id, image.id, changes); setImages((rows) => rows.map((row) => row.id === image.id ? updated : changes.isPrimary ? { ...row, isPrimary: false } : row)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update image"); }
    finally { setBusy(false); }
  };
  const replaceImage = async (event: ChangeEvent<HTMLInputElement>, image: ProductImage) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file || !selected) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) { setError("Use a JPEG, PNG, or WebP image up to 5 MB."); return; }
    setBusy(true); setError(""); setProgress("Replacing image: 0%");
    try { await uploadProductImage(selected.id, file, (percent) => setProgress(`Replacing image: ${percent}%`), image.id); setImages(await getProductImages(selected.id)); setNotice("Image replaced."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Image replacement failed"); }
    finally { setProgress(""); setBusy(false); }
  };
  const removeImage = async (image: ProductImage) => {
    if (!selected || !window.confirm("Delete this product image?")) return;
    setBusy(true); setError("");
    try { const result = await deleteProductImage(selected.id, image.id); setImages((rows) => rows.filter((row) => row.id !== image.id)); setNotice(result.cleanupPending ? "Image removed; Storage cleanup is pending." : "Image deleted."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not delete image"); }
    finally { setBusy(false); }
  };
  const moveImage = async (index: number, step: -1 | 1) => {
    const nextIndex = index + step;
    if (nextIndex < 0 || nextIndex >= images.length || !selected) return;
    const reordered = [...images]; [reordered[index], reordered[nextIndex]] = [reordered[nextIndex], reordered[index]];
    setImages(reordered);
    try { await Promise.all(reordered.map((image, order) => updateProductImage(selected.id, image.id, { sortOrder: order }))); setImages(await getProductImages(selected.id)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save image order"); setImages(await getProductImages(selected.id)); }
  };

  return <section className="panel storefront-admin">
    <div className="panel-header"><div><h2>Storefront management</h2><p>Publish products and manage your customer facing catalog.</p></div><span className={`storefront-state ${current?.storefrontEnabled ? "is-live" : "is-off"}`}>{current?.storefrontEnabled ? "LIVE" : "DISABLED"}</span></div>
    {(error || notice) && <p className={error ? "auth-error" : "auth-success"} role={error ? "alert" : "status"}>{error || notice}</p>}
    <div className="storefront-stats"><article><span>Published products</span><strong>{publishedCount}</strong></article><article><span>Draft products</span><strong>{draftsCount}</strong></article><article><span>Products without images</span><strong>{imageCountsComplete ? withoutImages : "—"}</strong>{!imageCountsComplete && <small>Image storage status could not be checked.</small>}</article><article><span>Products with low stock</span><strong>{lowStockCount}</strong></article></div>
    <div className="storefront-settings"><div><h3>Storefront settings</h3><p>Configure the public store URL and description.</p></div><label className="storefront-toggle"><input type="checkbox" checked={enabled} disabled={!canManage || busy} onChange={(event) => setEnabled(event.target.checked)} /> Storefront enabled</label><label>Storefront slug<input value={slug} onChange={(event) => setSlug(event.target.value.toLowerCase())} disabled={!canManage || busy} maxLength={63} placeholder="your-store" /></label><label>Public description<textarea value={description} onChange={(event) => setDescription(event.target.value)} disabled={!canManage || busy} maxLength={500} rows={3} /></label>{storefrontUrl && <div className="storefront-url"><span>{storefrontUrl}</span><button className="secondary-button" type="button" onClick={() => void navigator.clipboard.writeText(storefrontUrl)}>Copy URL</button><a className="secondary-button" href={storefrontUrl} target="_blank" rel="noreferrer">Open preview</a></div>}<button className="primary-button" type="button" onClick={() => void saveSettings()} disabled={!canManage || busy}>Save storefront settings</button>{!canManage && <small>Only workspace owners and admins can manage storefront settings.</small>}</div>
    <div className="storefront-products"><div className="storefront-section-heading"><div><h3>Product publishing and gallery</h3><p>Publishing changes are saved through the authenticated workspace API.</p></div><div className="storefront-actions">{canManage && products.length > 0 && <button className="secondary-button" type="button" onClick={() => void handleAttachDemoPhotos()} disabled={loadingDemo || busy}>{loadingDemo ? "Uploading…" : "Attach demo photos"}</button>}{canManage && <button className="secondary-button" type="button" onClick={() => void handleLoadDemo()} disabled={loadingDemo || busy}>{loadingDemo ? "Loading demo…" : "Load demo products"}</button>}<button className="secondary-button" type="button" onClick={() => void load()} disabled={loading || busy || loadingDemo}>Refresh</button></div></div>
      {loading ? <p>Loading products…</p> : products.length === 0 ? <p>No products yet. Create products in Products or click “Load demo products” above.</p> : <div className="storefront-product-grid">{products.map((product) => <article className={`storefront-product ${selected?.id === product.id ? "selected" : ""}`} key={product.id}><div className="storefront-product-head"><div><strong>{product.name}</strong><small>{product.slug ? `/${product.slug}` : "No storefront slug"} · RM {Number(product.price).toFixed(2)}</small></div><span className={`storefront-state ${product.isPublished ? "is-live" : "is-off"}`}>{product.isPublished ? "PUBLISHED" : "DRAFT"}</span></div><div className="storefront-product-slug"><input aria-label={`Product slug for ${product.name}`} value={productSlugs[product.id] ?? product.slug ?? ""} onChange={(event) => setProductSlugs((values) => ({ ...values, [product.id]: event.target.value.toLowerCase() }))} placeholder="product-slug" disabled={!canManage || busy} /><button type="button" className="secondary-button" onClick={() => void saveProductSlug(product)} disabled={!canManage || busy}>Save slug</button></div>{product.publishedAt && <small>Published {new Date(product.publishedAt).toLocaleString()}</small>}<div className="storefront-actions"><button type="button" className="secondary-button" onClick={() => setSelected(product)}>Manage gallery</button><button type="button" className="secondary-button" onClick={() => { setSelected(product); setPreview(product); }}>Private preview</button>{canManage && <button type="button" className={product.isPublished ? "danger-button" : "primary-button"} disabled={busy} onClick={() => void publish(product, !product.isPublished)}>{product.isPublished ? "Unpublish" : "Publish"}</button>}</div></article>)}</div>}
    </div>
    {selected && <div className="storefront-gallery"><div className="storefront-section-heading"><div><h3>Images for {selected.name}</h3><p>JPEG, PNG, or WebP · up to 5 MB per image</p></div><label className="primary-button upload-label">Upload images<input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={(event) => void uploadFiles(event)} /></label></div>{progress && <p role="status">{progress}</p>}<div className="storefront-image-grid">{images.map((image, index) => <article key={image.id}><img src={image.url} alt={image.altText ?? ""} /><label>Alt text<input defaultValue={image.altText ?? ""} maxLength={500} onBlur={(event) => { const value = event.target.value.trim() || null; if (value !== image.altText) void updateImage(image, { altText: value }); }} /></label><div className="storefront-actions"><button type="button" className="secondary-button" onClick={() => void updateImage(image, { isPrimary: true })} disabled={image.isPrimary || busy}>{image.isPrimary ? "Primary image" : "Set primary"}</button><button type="button" className="secondary-button" onClick={() => void moveImage(index, -1)} disabled={index === 0 || busy}>Move up</button><button type="button" className="secondary-button" onClick={() => void moveImage(index, 1)} disabled={index === images.length - 1 || busy}>Move down</button><label className="secondary-button upload-label">Replace<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => void replaceImage(event, image)} /></label><button type="button" className="danger-button" onClick={() => void removeImage(image)} disabled={busy}>Delete</button></div></article>)}</div>{images.length === 0 && <p>No images have been added for this product.</p>}</div>}
    {preview && <AdminDialog titleId="preview-title" className="storefront-preview" onDismiss={() => setPreview(null)}><button className="secondary-button" type="button" onClick={() => setPreview(null)}>Close</button><span className="storefront-preview-badge">PRIVATE PREVIEW · DOES NOT PUBLISH</span><h2 id="preview-title">{preview.name}</h2><p>{preview.description || "No product description."}</p><strong>RM {Number(preview.price).toFixed(2)}</strong>{selected?.id === preview.id && images.length > 0 && <div className="storefront-preview-images">{images.map((image) => <img key={image.id} src={image.url} alt={image.altText ?? ""} />)}</div>}</AdminDialog>}
  </section>;
}
