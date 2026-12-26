import { Component, createContext, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, Outlet, Route, Routes, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { addCartLine, canAddToCart, cartQuantity, cartStorageKey, changeCartQuantity, didPriceChange, getBrowserStorage, lineSubtotalCents, readCart, removeCartLine, subtotalCents, writeCart, type CartLine } from "./cart";
import {
  ApiError, createOrder, formatPrice, getCategories, getProduct, getProducts, getStore, isStaticDemo, simulateDemoPayment, trackOrder,
  type Availability, type CheckoutResult, type DemoPaymentMethod, type DemoPaymentResult, type DemoPaymentScenario, type PublicCategory, type PublicProduct, type PublicProductDetail, type PublicStore, type TrackedOrder,
} from "./api";

const assetUrl = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, "")}`;
const LOGO_URL = assetUrl("images/novastore-logo.jpg");

const DEMO_PRODUCT_IMAGES: Record<string, string> = {
  "wireless-mouse": assetUrl("demo-products/wireless-mouse.jpg"),
  "mechanical-keyboard": assetUrl("demo-products/mechanical-keyboard.png"),
  "usb-c-hub": assetUrl("demo-products/usb-c-hub.jpg"),
  "laptop-stand": assetUrl("demo-products/adjustable-laptop-stand.png"),
  "wireless-headphones": assetUrl("demo-products/wireless-headphones.jpg"),
  monitor: assetUrl("demo-products/monitor.jpg"),
  webcam: assetUrl("demo-products/webcam.jpg"),
};

function resolveProductImage(product: Pick<PublicProduct, "slug" | "name" | "primaryImage"> | null | undefined) {
  if (!product) return null;
  if (product.primaryImage?.url) return product.primaryImage;
  const fallbackUrl = DEMO_PRODUCT_IMAGES[product.slug];
  return fallbackUrl ? { url: fallbackUrl, altText: product.name } : null;
}

type CartContextValue = {
  lines: CartLine[];
  quantity: number;
  add: (product: PublicProductDetail) => void;
  setQuantity: (slug: string, quantity: number) => void;
  remove: (slug: string) => void;
  clear: () => void;
};
const CartContext = createContext<CartContextValue | null>(null);

function CartProvider({ slug, children }: { slug: string; children: ReactNode }) {
  const key = cartStorageKey(slug);
  const storage = getBrowserStorage();
  const [lines, setLines] = useState<CartLine[]>(() => readCart(storage, key, slug));
  useEffect(() => { setLines(readCart(storage, key, slug)); }, [key, slug]);
  useEffect(() => { writeCart(storage, key, lines); }, [key, lines]);
  const value = useMemo<CartContextValue>(() => ({
    lines,
    quantity: cartQuantity(lines),
    add: (product) => setLines((current) => addCartLine(current, { workspaceSlug: slug, productId: product.id, productSlug: product.slug, priceAtAdd: product.price })),
    setQuantity: (productSlug, quantity) => setLines((current) => changeCartQuantity(current, productSlug, quantity)),
    remove: (productSlug) => setLines((current) => removeCartLine(current, productSlug)),
    clear: () => setLines([]),
  }), [lines, slug]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error("Cart is unavailable outside a storefront");
  return value;
}

type StoreContextValue = { store: PublicStore; slug: string };
function useStore() { return useOutletContext<StoreContextValue>(); }

export default function App() {
  return <AppErrorBoundary><Routes>
    <Route path="/" element={<StorefrontLandingPage />} />
    <Route path="/:workspaceSlug" element={<StoreLayout />}>
      <Route index element={<HomePage />} />
      <Route path="products" element={<CataloguePage />} />
      <Route path="product/:productSlug" element={<ProductPage />} />
      <Route path="cart" element={<CartPage />} />
      <Route path="order-confirmation" element={<OrderConfirmationPage />} />
      <Route path="payment" element={<DemoPaymentPage />} />
      <Route path="payment-result" element={<DemoPaymentResultPage />} />
      <Route path="track-order" element={<TrackOrderPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Route>
    <Route path="*" element={<main><NotFoundPage /></main>} />
  </Routes></AppErrorBoundary>;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <main className="standalone-state"><p className="eyebrow">STOCKIFY STOREFRONT</p><h1>This page could not load.</h1><p>Refresh the page to try again.</p><button className="button button-outline" onClick={() => window.location.reload()}>Refresh page</button></main>
      : this.props.children;
  }
}

function useRefreshSignal(intervalMs = 30_000) {
  const [signal, setSignal] = useState(0);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") setSignal((current) => current + 1); };
    const timer = window.setInterval(refresh, intervalMs);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [intervalMs]);
  return signal;
}

function StoreLayout() {
  const { workspaceSlug = "" } = useParams();
  const refreshSignal = useRefreshSignal();
  const [store, setStore] = useState<PublicStore | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getStore(workspaceSlug).then((result) => { if (active) setStore(result); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof ApiError ? reason : new ApiError("Could not load store.", 500)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [workspaceSlug, refreshSignal]);

  if (loading) return <PageState label="Loading store" />;
  if (error || !store) return <UnavailableStore />;
  return <CartProvider key={workspaceSlug} slug={workspaceSlug}>
    <div className="store-shell">
      <StoreHeader store={store} />
      <main className="store-main"><Outlet context={{ store, slug: workspaceSlug } satisfies StoreContextValue} /></main>
      <StoreFooter store={store} />
    </div>
  </CartProvider>;
}

function StoreHeader({ store }: { store: PublicStore }) {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  function submit(event: FormEvent) {
    event.preventDefault();
    const params = new URLSearchParams();
    if (query.trim()) params.set("search", query.trim());
    navigate(`/${store.storefrontSlug}/products${params.size ? `?${params}` : ""}`);
  }
  return <header className="site-header">
    <div className="header-inner">
      <Link className="brand" to={`/${store.storefrontSlug}`} aria-label={`${store.storeName} home`}>
        <img className="brand-mark-img" src={LOGO_URL} alt="" aria-hidden="true" /><span>{store.storeName}</span>
      </Link>
      <form className="header-search" onSubmit={submit} role="search">
        <label className="sr-only" htmlFor="site-search">Search products</label>
        <input id="site-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search products or SKU" />
        <button type="submit" aria-label="Search">⌕</button>
      </form>
      <nav className="header-nav" aria-label="Main navigation">
        <Link to={`/${store.storefrontSlug}/products`}>Shop</Link>
        <Link to={`/${store.storefrontSlug}/track-order`}>Track order</Link>
        <MiniCart slug={store.storefrontSlug} />
      </nav>
    </div>
  </header>;
}

function MiniCart({ slug }: { slug: string }) {
  const cart = useCart();
  const refreshSignal = useRefreshSignal();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<CartViewLine[]>([]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    Promise.all(cart.lines.map(async (line) => {
      try { return { slug: line.productSlug, quantity: line.quantity, priceAtAdd: line.priceAtAdd, status: "available" as const, product: await getProduct(slug, line.productSlug), error: "" }; }
      catch (cause) { return { slug: line.productSlug, quantity: line.quantity, priceAtAdd: line.priceAtAdd, status: "unavailable" as const, product: null, error: cause instanceof Error ? cause.message : "Unavailable" }; }
    })).then((fresh) => { if (active) setItems(fresh); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, cart.lines, slug, refreshSignal]);
  const subtotal = subtotalCents(items);
  return <div className="mini-cart-wrap">
    <button className="cart-link mini-cart-trigger" type="button" aria-expanded={open} aria-controls="mini-cart-panel" onClick={() => setOpen((value) => !value)}>
      <span aria-hidden="true">Bag</span><span className="cart-count">{cart.quantity}</span>
    </button>
    {open && <div className="mini-cart-panel" id="mini-cart-panel" role="dialog" aria-label="Bag preview">
      <div className="mini-cart-heading"><strong>Your bag</strong><button type="button" className="mini-cart-close" onClick={() => setOpen(false)} aria-label="Close bag preview">×</button></div>
      {loading ? <p className="mini-cart-state">Checking current products…</p> : items.length === 0 ? <p className="mini-cart-state">Your bag is empty.</p> : <>
        <div className="mini-cart-items">{items.map((item) => <div className="mini-cart-item" key={item.slug}>
          <div className="mini-cart-thumb">{(() => { const img = resolveProductImage(item.product); return img ? <SafeProductImage src={img.url} alt={img.altText || item.product?.name || ""} fallback={<span className="image-load-fallback" aria-hidden="true">S</span>} /> : <span aria-hidden="true">S</span>; })()}</div>
          <div><strong>{item.product?.name ?? item.slug.replaceAll("-", " ")}</strong><small>{item.product ? `${item.quantity} × ${formatPrice(item.product.price)}` : "Unavailable"}</small></div>
          <strong>{item.product ? formatPrice((lineSubtotalCents(item.product.price, item.quantity) / 100).toFixed(2)) : "—"}</strong>
        </div>)}</div>
        <div className="mini-cart-subtotal"><span>Subtotal</span><strong>{formatPrice((subtotal / 100).toFixed(2))}</strong></div>
      </>}
      <Link className="button button-dark mini-cart-full" to={`/${slug}/cart`} onClick={() => setOpen(false)}>View full bag</Link>
    </div>}
  </div>;
}

function StoreFooter({ store }: { store: PublicStore }) {
  return <footer className="site-footer">
    <div className="footer-inner"><span>{store.storeName}</span><span>{isStaticDemo ? "Portfolio demo mode · No live backend connected" : "Thoughtfully selected. Ready for you."}</span><span>Powered by Stockify</span></div>
  </footer>;
}

function HomePage() {
  const { store, slug } = useStore();
  const refreshSignal = useRefreshSignal();
  const [categories, setCategories] = useState<PublicCategory[]>([]);
  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    Promise.all([getCategories(slug), getProducts(slug, new URLSearchParams({ limit: "8", sort: "newest" }))])
      .then(([categoryRows, page]) => { if (active) { setCategories(categoryRows); setProducts(page.data); } })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Could not load this store."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug, refreshSignal]);
  return <>
    <section className="hero">
      <div className="hero-copy"><p className="eyebrow">WELCOME TO {store.storeName.toLocaleUpperCase()}</p><h1>Good things,<br /><em>well chosen.</em></h1>
        <p className="hero-description">{store.description || "Explore a thoughtful collection of products, selected with care and ready for everyday life."}</p>
        <Link className="button button-dark" to={`/${slug}/products`}>Explore the collection <span aria-hidden="true">→</span></Link>
      </div>
      <div className="hero-art" aria-label={`${store.storeName} logo display`} role="img"><div className="hero-art-orb" /><div className="hero-art-card hero-art-logo-card"><img src={LOGO_URL} alt={`${store.storeName} logo`} /><small>{store.storeName.toLocaleUpperCase()}</small></div><div className="hero-art-stem" /></div>
    </section>

    <section className="section category-section" aria-labelledby="category-title">
      <div className="section-heading"><div><p className="eyebrow">BROWSE BY</p><h2 id="category-title">Categories</h2></div><Link className="inline-link" to={`/${slug}/products`}>View all products <span aria-hidden="true">→</span></Link></div>
      {loading ? <CategorySkeleton /> : error ? <InlineError message={error} /> : categories.length ? <div className="category-list">{categories.map((category) => <Link className="category-chip" key={category.id} to={`/${slug}/products?categoryId=${category.id}`}>{category.name}<span aria-hidden="true">↗</span></Link>)}</div> : <p className="muted">New collections are on the way.</p>}
    </section>

    <section className="section featured-section" aria-labelledby="featured-title">
      <div className="section-heading"><div><p className="eyebrow">A FEW FAVOURITES</p><h2 id="featured-title">The latest edit</h2></div><Link className="inline-link" to={`/${slug}/products`}>Shop the collection <span aria-hidden="true">→</span></Link></div>
      {loading ? <ProductSkeleton count={4} /> : error ? <InlineError message={error} /> : products.length ? <ProductGrid products={products} slug={slug} /> : <EmptyProducts />}
    </section>
    <section className="promise-strip"><span>Thoughtful selection</span><span>Secure image delivery</span><span>Independent stores</span></section>
  </>;
}

function CataloguePage() {
  const { slug } = useStore();
  const refreshSignal = useRefreshSignal();
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get("search") ?? "";
  const categoryId = searchParams.get("categoryId") ?? "";
  const sort = searchParams.get("sort") ?? "newest";
  const pageNumber = Math.max(1, Number(searchParams.get("page") || 1));
  const [draftSearch, setDraftSearch] = useState(search);
  const [categories, setCategories] = useState<PublicCategory[]>([]);
  const [result, setResult] = useState<{ data: PublicProduct[]; pagination: { page: number; limit: number; total: number; totalPages: number } } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => setDraftSearch(search), [search]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({ page: String(pageNumber), limit: "12", sort });
    if (search) params.set("search", search);
    if (categoryId) params.set("categoryId", categoryId);
    Promise.all([getProducts(slug, params), getCategories(slug)])
      .then(([pageResult, categoryRows]) => { if (active) { setResult(pageResult); setCategories(categoryRows); setError(""); } })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Could not load products."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug, search, categoryId, sort, pageNumber, refreshSignal]);
  function update(values: Record<string, string>) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(values)) value ? next.set(key, value) : next.delete(key);
    if (Object.keys(values).some((key) => key !== "page")) next.delete("page");
    setSearchParams(next);
  }
  function submit(event: FormEvent) { event.preventDefault(); update({ search: draftSearch.trim() }); }
  return <section className="catalogue-page">
    <div className="page-intro"><p className="eyebrow">THE COLLECTION</p><h1>Find your <em>favourite.</em></h1><p>Discover the pieces selected for this store.</p></div>
    <form className="catalogue-controls" onSubmit={submit} role="search">
      <label className="catalogue-search"><span className="sr-only">Search by name or SKU</span><input value={draftSearch} onChange={(event) => setDraftSearch(event.target.value)} placeholder="Search by name or SKU" /><button type="submit">Search</button></label>
      <label><span className="sr-only">Filter by category</span><select value={categoryId} onChange={(event) => update({ categoryId: event.target.value })}><option value="">All categories</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
      <label><span className="sr-only">Sort products</span><select value={sort} onChange={(event) => update({ sort: event.target.value })}><option value="newest">Newest</option><option value="name">Name</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option></select></label>
    </form>
    {loading ? <ProductSkeleton count={6} /> : error ? <InlineError message={error} /> : result?.data.length ? <>
      <div className="results-note"><span>{result.pagination.total} {result.pagination.total === 1 ? "product" : "products"}</span>{search && <span>Results for “{search}”</span>}</div>
      <ProductGrid products={result.data} slug={slug} />
      <Pagination page={result.pagination.page} totalPages={result.pagination.totalPages} onChange={(next) => update({ page: String(next) })} />
    </> : <EmptyProducts search={search} />}
  </section>;
}

function ProductGrid({ products, slug }: { products: PublicProduct[]; slug: string }) {
  return <div className="product-grid">{products.map((product) => <ProductCard key={product.id} product={product} slug={slug} />)}</div>;
}

function ProductCard({ product, slug }: { product: PublicProduct; slug: string }) {
  const cart = useCart();
  const [adding, setAdding] = useState(false);
  const [feedback, setFeedback] = useState("");
  async function addProduct() {
    setAdding(true); setFeedback("");
    try {
      const current = await getProduct(slug, product.slug);
      if (!canAddToCart(current.availability)) { setFeedback("Out of stock"); return; }
      cart.add(current);
      setFeedback(`Added${Number(current.price) !== Number(product.price) ? ` at updated price ${formatPrice(current.price)}` : " to bag"}.`);
    } catch (cause) { setFeedback(cause instanceof Error ? cause.message : "Could not verify this product."); }
    finally { setAdding(false); }
  }
  return <article className="product-card">
    <Link className="product-card-image" to={`/${slug}/product/${product.slug}`} aria-label={`View ${product.name}`}>
      {(() => { const img = resolveProductImage(product); return img ? <SafeProductImage src={img.url} alt={img.altText || product.name} loading="lazy" /> : <ProductPlaceholder />; })()}
      <AvailabilityBadge value={product.availability} />
    </Link>
    <div className="product-card-copy"><div><h3><Link to={`/${slug}/product/${product.slug}`}>{product.name}</Link></h3><p>{product.category?.name || "Selected product"}</p></div><strong>{formatPrice(product.price)}</strong></div>
    <div className="product-card-cart"><button type="button" className="button button-outline" onClick={() => void addProduct()} disabled={adding || !canAddToCart(product.availability)}>{adding ? "Checking…" : product.availability === "OUT_OF_STOCK" ? "Out of stock" : "Add to bag"}</button>{feedback && <span role="status">{feedback}</span>}</div>
  </article>;
}

function ProductPage() {
  const { slug } = useStore();
  const refreshSignal = useRefreshSignal();
  const { productSlug = "" } = useParams();
  const cart = useCart();
  const [product, setProduct] = useState<PublicProductDetail | null>(null);
  const [selectedImage, setSelectedImage] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [adding, setAdding] = useState(false);
  const [addFeedback, setAddFeedback] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setProduct(null);
    getProduct(slug, productSlug).then((value) => { if (active) { setProduct(value); setError(null); setSelectedImage(0); } })
      .catch((reason: unknown) => { if (active) setError(reason instanceof ApiError ? reason : new ApiError("Could not load this product.", 500)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug, productSlug, refreshSignal]);
  if (loading) return <PageState label="Loading product" />;
  if (error?.status === 404) return <NotFoundPage title="Product not found" message="This product may be unavailable or no longer published." />;
  if (error || !product) return <InlineError message={error?.message || "Could not load this product."} />;
  const loadedProduct = product;
  const images = loadedProduct.images;
  const currentImage = images[selectedImage] ?? resolveProductImage(loadedProduct);
  const canAdd = canAddToCart(loadedProduct.availability);
  async function addFreshProduct() {
    setAdding(true); setAddFeedback("");
    try {
      const current = await getProduct(slug, loadedProduct.slug);
      setProduct(current);
      if (!canAddToCart(current.availability)) {
        setAddFeedback("This product is out of stock and was not added.");
        return;
      }
      for (let count = 0; count < quantity; count += 1) cart.add(current);
      setAddFeedback(`${current.name} added to your bag${Number(current.price) !== Number(loadedProduct.price) ? ` at the updated price ${formatPrice(current.price)}` : ""}.`);
    } catch (cause) {
      setAddFeedback(cause instanceof ApiError && cause.status === 404
        ? "This product or storefront is no longer available, so it was not added."
        : cause instanceof Error ? cause.message : "Could not verify this product. Try again.");
    } finally { setAdding(false); }
  }
  return <section className="product-detail">
    <div className="detail-gallery">
      <div className="detail-main-image">{currentImage ? <SafeProductImage src={currentImage.url} alt={currentImage.altText || product.name} large /> : <ProductPlaceholder large />}</div>
      {images.length > 1 && <div className="thumbnail-list" aria-label="Product images">{images.map((image, index) => <button className={index === selectedImage ? "thumbnail active" : "thumbnail"} key={`${image.sortOrder}-${image.url}`} onClick={() => setSelectedImage(index)} aria-label={`Show image ${index + 1}: ${image.altText || product.name}`} aria-pressed={index === selectedImage}><SafeProductImage src={image.url} alt="" loading="lazy" fallback={<span className="image-load-fallback" aria-hidden="true">S</span>} /></button>)}</div>}
    </div>
    <div className="detail-copy"><Link className="back-link" to={`/${slug}/products`}>← Back to collection</Link>
      {product.category && <p className="eyebrow">{product.category.name}</p>}<h1>{product.name}</h1><p className="detail-price">{formatPrice(product.price)}</p>
      <AvailabilityBadge value={product.availability} />
      {product.description && <p className="detail-description">{product.description}</p>}
      <p className="detail-sku">SKU {product.sku}</p>
      <div className="purchase-row"><label>Quantity <span className="sr-only">for {product.name}</span><div className="quantity-control"><button type="button" aria-label="Decrease quantity" onClick={() => setQuantity((value) => Math.max(1, value - 1))} disabled={quantity <= 1}>−</button><output aria-live="polite">{quantity}</output><button type="button" aria-label="Increase quantity" onClick={() => setQuantity((value) => Math.min(99, value + 1))}>+</button></div></label>
        <button className="button button-dark add-button" disabled={!canAdd || adding} onClick={() => void addFreshProduct()}>{adding ? "Checking availability…" : "Add to bag"}</button>
      </div>
      {addFeedback && <p className={addFeedback.includes("not available") || addFeedback.includes("out of stock") ? "error-text" : "cart-add-feedback"} role="status">{addFeedback}</p>}
      {!canAdd && <p className="stock-note" role="status">This item is currently out of stock.</p>}
      {product.availability === "LOW_STOCK" && <p className="stock-note">Limited availability. Stock status may change.</p>}
    </div>
  </section>;
}

type CartViewLine = { slug: string; quantity: number; priceAtAdd?: string; status: "available" | "unavailable" | "error"; product: PublicProductDetail | null; error: string };
function CartPage() {
  const { slug } = useStore();
  const cart = useCart();
  const refreshSignal = useRefreshSignal();
  const [items, setItems] = useState<CartViewLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [customer, setCustomer] = useState({ name: "", email: "", phone: "", shippingAddress: "" });
  const [checkoutError, setCheckoutError] = useState("");
  const [checkingOut, setCheckingOut] = useState(false);
  const checkoutToken = useRef<string | null>(null);
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all(cart.lines.map(async (line) => {
      try { return { slug: line.productSlug, quantity: line.quantity, priceAtAdd: line.priceAtAdd, status: "available" as const, product: await getProduct(slug, line.productSlug), error: "" }; }
      catch (cause) {
        const isUnavailable = cause instanceof ApiError && cause.status === 404;
        return { slug: line.productSlug, quantity: line.quantity, priceAtAdd: line.priceAtAdd, status: isUnavailable ? "unavailable" as const : "error" as const, product: null, error: cause instanceof Error ? cause.message : "Could not verify product availability" };
      }
    })).then((fresh) => { if (active) setItems(fresh); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [cart.lines, slug, refreshSignal]);
  const currentSubtotalCents = subtotalCents(items);
  const hasVerificationError = items.some((item) => item.status === "error");
  async function submitCheckout(event: FormEvent) {
    event.preventDefault(); setCheckoutError("");
    if (hasVerificationError || items.some((item) => item.status !== "available" || !item.product || item.product.availability === "OUT_OF_STOCK")) { setCheckoutError("Refresh the bag and remove unavailable items before checkout."); return; }
    setCheckingOut(true);
    try {
      if (!checkoutToken.current) {
        const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
        checkoutToken.current = Array.from(tokenBytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
      }
      const trackingToken = checkoutToken.current;
      const result = await createOrder(slug, { trackingToken, customer, items: items.map((item) => ({ productId: item.product!.id, quantity: item.quantity })) });
      cart.clear();
      checkoutToken.current = null;
      navigate(`/${slug}/payment`, { state: { result, trackingToken } });
    } catch (cause) { setCheckoutError(cause instanceof Error ? cause.message : "Checkout could not be completed."); }
    finally { setCheckingOut(false); }
  }
  const retry = () => window.dispatchEvent(new Event("focus"));
  if (loading) return <PageState label="Refreshing your bag" />;
  if (cart.lines.length === 0) return <section className="cart-page"><PageHeading eyebrow="YOUR SELECTION" title="Your bag" /><EmptyCart slug={slug} /></section>;
  const remove = (item: CartViewLine) => { if (window.confirm(`Remove ${item.product?.name ?? item.slug.replaceAll("-", " ")} from your bag?`)) cart.remove(item.slug); };
  const clear = () => { if (window.confirm("Clear all items from your bag?")) cart.clear(); };
  return <section className="cart-page"><div className="cart-page-heading"><PageHeading eyebrow="YOUR SELECTION" title="Your bag" /><button className="remove-button clear-cart-button" type="button" onClick={clear}>Clear bag</button></div>
    {hasVerificationError && <div className="cart-validation-error" role="alert"><strong>Some items could not be checked.</strong><span>Prices and availability need to be verified before checkout.</span><button className="button button-outline" type="button" onClick={retry}>Try again</button></div>}
    <div className="cart-layout"><div className="cart-lines">{items.map((item) => <article className={`cart-item ${item.status !== "available" ? "cart-item-unavailable" : ""}`} key={item.slug}>
      <div className="cart-item-image">{(() => { const img = resolveProductImage(item.product); return img ? <SafeProductImage src={img.url} alt={img.altText || item.product?.name || ""} loading="lazy" /> : <ProductPlaceholder />; })()}</div>
      <div className="cart-item-details">{item.product ? <><h2><Link to={`/${slug}/product/${item.slug}`}>{item.product.name}</Link></h2><p>{formatPrice(item.product.price)} each</p><AvailabilityBadge value={item.product.availability} /></> : <><h2>{item.slug.replaceAll("-", " ")}</h2><p className="error-text">{item.error}</p></>}
        {item.product && didPriceChange(item.priceAtAdd, item.product.price) && <p className="price-change-note" role="status">Price changed since you added this item: {formatPrice(item.priceAtAdd!)} → {formatPrice(item.product.price)} each. The current price is shown in your bag.</p>}
        {(item.status === "unavailable" || item.product?.availability === "OUT_OF_STOCK") && <p className="error-text" role="status">This item is unavailable and is excluded from your subtotal. Remove it to continue.</p>}
        {item.status === "error" && <p className="error-text">This item is temporarily unverified. It is excluded from your subtotal.</p>}
        <div className="cart-item-actions"><div className="quantity-control" role="group" aria-label={`Quantity for ${item.product?.name ?? item.slug}`}><button type="button" aria-label={`Decrease ${item.product?.name ?? "item"} quantity`} onClick={() => cart.setQuantity(item.slug, item.quantity - 1)} disabled={item.quantity <= 1}>−</button><output aria-live="polite">{item.quantity}</output><button type="button" aria-label={`Increase ${item.product?.name ?? "item"} quantity`} onClick={() => cart.setQuantity(item.slug, item.quantity + 1)} disabled={!item.product || item.product.availability === "OUT_OF_STOCK" || item.quantity >= 99}>+</button></div><button type="button" className="remove-button" onClick={() => remove(item)}>Remove</button></div>
      </div><strong className="cart-line-total">{item.product ? formatPrice((lineSubtotalCents(item.product.price, item.quantity) / 100).toFixed(2)) : "—"}</strong>
    </article>)}</div>
      <aside className="cart-summary"><p className="eyebrow">ORDER SUMMARY</p><div><span>Total item count</span><strong>{cart.quantity}</strong></div><div className="summary-total"><span>Estimated subtotal</span><strong>{formatPrice((currentSubtotalCents / 100).toFixed(2))}</strong></div><p>The server checks current prices and stock again before creating your order.</p>
        <form className="checkout-form" onSubmit={(event) => void submitCheckout(event)}><h2>Checkout details</h2><label><span>Full name</span><input required maxLength={120} autoComplete="name" value={customer.name} onChange={(event) => { checkoutToken.current = null; setCustomer({ ...customer, name: event.target.value }); }} /></label><label><span>Email</span><input required type="email" maxLength={254} autoComplete="email" value={customer.email} onChange={(event) => { checkoutToken.current = null; setCustomer({ ...customer, email: event.target.value }); }} /></label><label><span>Phone (optional)</span><input maxLength={40} autoComplete="tel" value={customer.phone} onChange={(event) => { checkoutToken.current = null; setCustomer({ ...customer, phone: event.target.value }); }} /></label><label><span>Shipping address</span><textarea required minLength={5} maxLength={1000} autoComplete="street-address" value={customer.shippingAddress} onChange={(event) => { checkoutToken.current = null; setCustomer({ ...customer, shippingAddress: event.target.value }); }} /></label>{checkoutError && <p className="form-error" role="alert">{checkoutError}</p>}<button className="button button-dark" type="submit" disabled={checkingOut || hasVerificationError}>{checkingOut ? "Placing order…" : "Place order"}</button></form>
        <Link className="button button-outline" to={`/${slug}/products`}>Continue shopping</Link></aside>
    </div>
  </section>;
}

function AvailabilityBadge({ value }: { value: Availability }) {
  const labels: Record<Availability, string> = { IN_STOCK: "In stock", LOW_STOCK: "Low stock", OUT_OF_STOCK: "Out of stock" };
  return <span className={`availability ${value.toLowerCase().replaceAll("_", "-")}`}><i aria-hidden="true" />{labels[value]}</span>;
}

type ConfirmationState = { result: CheckoutResult; customer: { name: string; email: string; phone: string; shippingAddress: string }; trackingToken: string };
type DemoPaymentState = { result: CheckoutResult; trackingToken: string };
const paymentOptions: Array<{ value: DemoPaymentMethod; title: string; description: string }> = [
  { value: "FPX_ONLINE_BANKING", title: "FPX Online Banking", description: "Bank redirect concept" },
  { value: "CARD", title: "Credit / Debit Card", description: "Card payment concept" },
  { value: "EWALLET", title: "E-wallet", description: "Wallet payment concept" },
  { value: "CASH_ON_DELIVERY", title: "Cash on Delivery", description: "Pay on delivery concept" },
];

function DemoPaymentPage() {
  const { slug } = useStore();
  const location = useLocation();
  const navigate = useNavigate();
  const data = location.state as DemoPaymentState | null;
  const [method, setMethod] = useState<DemoPaymentMethod>("FPX_ONLINE_BANKING");
  const [scenario, setScenario] = useState<DemoPaymentScenario>("success");
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const attemptKey = useRef<string | null>(null);
  async function pay(event: FormEvent) {
    event.preventDefault();
    if (!data?.result?.orderNumber || !data.trackingToken || processing) return;
    setProcessing(true); setError("");
    if (!attemptKey.current) attemptKey.current = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 850));
      const result = await simulateDemoPayment(slug, { orderNumber: data.result.orderNumber, trackingToken: data.trackingToken, idempotencyKey: attemptKey.current, paymentMethod: method, scenario });
      navigate(`/${slug}/payment-result`, { state: { result, trackingToken: data.trackingToken } });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Demo simulation failed. Retry this same attempt."); }
    finally { setProcessing(false); }
  }
  if (!data?.result || !data.trackingToken) return <section className="cart-page"><PageHeading eyebrow="DEMO PAYMENT" title="Review your order first." /><p>Start with checkout to create an order before choosing a demo payment.</p><Link className="button button-dark" to={`/${slug}/cart`}>Return to bag</Link></section>;
  if (processing) return <section className="cart-page demo-processing" aria-live="polite"><div className="spinner" aria-hidden="true" /><p className="eyebrow">DEMO ONLY</p><h1>Simulating {paymentOptions.find((option) => option.value === method)?.title}</h1><p>No provider is contacted and no payment details are requested.</p></section>;
  return <section className="cart-page demo-payment-page"><PageHeading eyebrow="DEMO PAYMENT" title="Choose how to simulate payment." /><div className="demo-disclaimer" role="note"><strong>DEMO ONLY</strong><span>This is a portfolio simulation. Do not enter card, bank, CVV, or OTP details. No real money will be transferred.</span></div>
    <div className="demo-order-summary"><strong>Order {data.result.orderNumber}</strong><span>{data.result.items.length} line items</span><strong>{formatPrice(data.result.total)}</strong></div>
    <form onSubmit={(event) => void pay(event)}><fieldset className="payment-methods"><legend>Payment method</legend>{paymentOptions.map((option) => <label className={`payment-method-card ${method === option.value ? "selected" : ""}`} key={option.value}><input type="radio" name="paymentMethod" value={option.value} checked={method === option.value} onChange={() => { attemptKey.current = null; setMethod(option.value); }} /><span><strong>{option.title}</strong><small>{option.description}</small></span><b>DEMO ONLY</b></label>)}</fieldset>
      <fieldset className="demo-scenarios"><legend>Demonstration outcome</legend><p>Choose a deterministic result for this demo.</p>{(["success", "failure", "cancelled"] as const).map((value) => <label key={value}><input type="radio" name="demoScenario" checked={scenario === value} onChange={() => { attemptKey.current = null; setScenario(value); }} /> Simulate {value}</label>)}</fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}<button className="button button-dark" type="submit" disabled={processing}>Pay Now — Demo</button>
    </form>
  </section>;
}

type DemoResultState = { result: DemoPaymentResult; trackingToken: string };
function DemoPaymentResultPage() {
  const { slug } = useStore();
  const location = useLocation();
  const navigate = useNavigate();
  const data = location.state as DemoResultState | null;
  if (!data?.result?.isDemo || !data.trackingToken) return <section className="cart-page"><PageHeading eyebrow="DEMO PAYMENT" title="Payment result unavailable." /><p>Use your order number and tracking token to review the current demo status.</p><Link className="button button-dark" to={`/${slug}/track-order`}>Track order</Link></section>;
  const result = data.result;
  const success = result.paymentStatus === "DEMO_SUCCESS";
  const cancelled = result.paymentStatus === "DEMO_CANCELLED";
  return <section className="cart-page demo-result-page"><div className={`demo-result-card ${success ? "success" : cancelled ? "cancelled" : "failed"}`}><p className="eyebrow">DEMO PAYMENT RESULT</p><h1>{success ? "Demo payment successful." : cancelled ? "Demo payment cancelled." : "Demo payment failed."}</h1><p><strong>THIS IS A SIMULATED PAYMENT.</strong><br />NO REAL MONEY WAS TRANSFERRED.</p><dl><div><dt>Order</dt><dd>{result.orderNumber}</dd></div><div><dt>Selected method</dt><dd>{paymentOptions.find((option) => option.value === result.paymentMethod)?.title ?? result.paymentMethod}</dd></div><div><dt>Demo status</dt><dd>{result.paymentStatus}</dd></div><div><dt>Demo transaction reference</dt><dd>{result.transactionReference}</dd></div><div><dt>Order total</dt><dd>{formatPrice(result.total)}</dd></div><div><dt>Order status</dt><dd>{result.orderStatus.replaceAll("_", " ")}</dd></div></dl>{result.reason && <p>{result.reason}</p>}<p className="demo-order-note">The order remains unpaid for fulfillment purposes. This demo result does not mark it as genuinely paid.</p><h2>Order summary</h2><ul>{result.items.map((item, index) => <li key={`${item.productSku}-${index}`}>{item.productName} × {item.quantity} — {formatPrice(item.lineTotal)}</li>)}</ul><div className="demo-result-actions">{!success && <button className="button button-dark" onClick={() => navigate(`/${slug}/payment`, { state: { result: { orderNumber: result.orderNumber, status: result.orderStatus, paymentStatus: result.paymentStatus, total: result.total, createdAt: result.createdAt, items: result.items }, trackingToken: data.trackingToken } })}>Retry demo payment</button>}<Link className="button button-outline" to={`/${slug}/track-order`} state={{ orderNumber: result.orderNumber, trackingToken: data.trackingToken }}>Review order</Link></div></div></section>;
}

function OrderConfirmationPage() {
  const { slug } = useStore();
  const location = useLocation();
  const data = location.state as ConfirmationState | null;
  if (!data?.result || !data.trackingToken) return <section className="cart-page"><PageHeading eyebrow="ORDER STATUS" title="Check an order" /><p>This confirmation link does not contain an order session.</p><Link className="button button-dark" to={`/${slug}/track-order`}>Track an order</Link></section>;
  return <section className="cart-page order-confirmation"><PageHeading eyebrow="ORDER RECEIVED" title="Thank you for your order." /><p>Your order is recorded as <strong>{data.result.orderNumber}</strong>.</p><p>Status: {data.result.status.replaceAll("_", " ")} · Payment: unpaid</p><p>Total: <strong>{formatPrice(data.result.total)}</strong></p><div className="order-customer-summary"><h2>Order summary</h2><ul>{data.result.items.map((item, index) => <li key={`${item.productSku}-${index}`}>{item.productName} × {item.quantity} — {formatPrice(item.lineTotal)}</li>)}</ul><h2>Confirmation details</h2><p>{data.customer.name} · {data.customer.email}</p><p>{data.customer.shippingAddress}</p><p>Payment has not been collected. Keep the tracking token below to securely check this order later.</p><label>Tracking token <input readOnly value={data.trackingToken} onFocus={(event) => event.currentTarget.select()} /></label></div><Link className="button button-dark" to={`/${slug}/track-order`} state={{ orderNumber: data.result.orderNumber, trackingToken: data.trackingToken }}>Track this order</Link></section>;
}

function TrackOrderPage() {
  const { slug } = useStore();
  const location = useLocation();
  const seeded = location.state as { orderNumber?: string; trackingToken?: string } | null;
  const [orderNumber, setOrderNumber] = useState(seeded?.orderNumber ?? "");
  const [trackingToken, setTrackingToken] = useState(seeded?.trackingToken ?? "");
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError("");
    try { setOrder(await trackOrder(slug, orderNumber.trim(), trackingToken.trim())); }
    catch (cause) { setOrder(null); setError(cause instanceof Error ? cause.message : "Order could not be found."); }
    finally { setLoading(false); }
  }
  return <section className="cart-page"><PageHeading eyebrow="ORDER STATUS" title="Track your order" /><form className="checkout-form track-order-form" onSubmit={(event) => void submit(event)}><label><span>Order number</span><input required value={orderNumber} onChange={(event) => setOrderNumber(event.target.value)} /></label><label><span>Tracking token</span><input required autoComplete="off" value={trackingToken} onChange={(event) => setTrackingToken(event.target.value)} /></label><button className="button button-dark" disabled={loading}>{loading ? "Checking…" : "Check order"}</button>{error && <p className="form-error" role="alert">{error}</p>}</form>{order && <article className="panel order-tracking-result"><h2>{order.orderNumber}</h2><p>{order.status.replaceAll("_", " ")} · {order.isDemo ? "DEMO PAYMENT: " : "Payment: "}{order.paymentStatus}</p>{order.paymentMethod && <p>Selected demo method: {paymentOptions.find((option) => option.value === order.paymentMethod)?.title ?? order.paymentMethod}</p>}{order.demoPaymentReference && <p>Demo reference: {order.demoPaymentReference}</p>}<p>Placed {new Date(order.createdAt).toLocaleString()} · Total {formatPrice(order.total)}</p>{order.isDemo && <p className="demo-disclaimer"><strong>SIMULATED PAYMENT</strong><span>No real money was transferred.</span></p>}<ul>{order.items.map((item, index) => <li key={`${item.productSku}-${index}`}>{item.productName} × {item.quantity} — {formatPrice(item.lineTotal)}</li>)}</ul></article>}</section>;
}

function SafeProductImage({ src, alt, loading, large = false, fallback }: { src: string; alt: string; loading?: "eager" | "lazy"; large?: boolean; fallback?: ReactNode }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  if (failedSource === src) return fallback ?? <ProductPlaceholder large={large} />;
  return <img src={src} alt={alt} loading={loading} onError={() => setFailedSource(src)} />;
}

function ProductPlaceholder({ large = false }: { large?: boolean }) {
  return <div className={large ? "product-placeholder large" : "product-placeholder"} aria-label="Product image unavailable" role="img"><span aria-hidden="true">S</span></div>;
}

function PageHeading({ eyebrow, title }: { eyebrow: string; title: string }) {
  return <div className="page-intro"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1></div>;
}

function PageState({ label }: { label: string }) {
  return <section className="state-page" aria-live="polite"><div className="spinner" aria-hidden="true" /><p>{label}…</p></section>;
}

function InlineError({ message }: { message: string }) {
  return <div className="inline-error" role="alert"><strong>Something went wrong</strong><p>{message}</p><button className="button button-outline" onClick={() => window.location.reload()}>Try again</button></div>;
}

function EmptyProducts({ search = "" }: { search?: string }) {
  return <div className="empty-state"><span aria-hidden="true">○</span><h2>{search ? "No matches found" : "Nothing here just yet"}</h2><p>{search ? "Try another name, SKU, or category." : "Check back soon for new products."}</p></div>;
}

function EmptyCart({ slug }: { slug: string }) {
  return <div className="empty-state"><span aria-hidden="true">◇</span><h2>Your bag is taking a break</h2><p>Add something you like and it will be waiting here.</p><Link className="button button-dark" to={`/${slug}/products`}>Browse the collection</Link></div>;
}

function CategorySkeleton() {
  return <div className="category-list" aria-label="Loading categories">{[1, 2, 3].map((item) => <span className="skeleton category-skeleton" key={item} />)}</div>;
}

function ProductSkeleton({ count }: { count: number }) {
  return <div className="product-grid" aria-label="Loading products">{Array.from({ length: count }, (_, index) => <div className="skeleton-card" key={index}><div className="skeleton skeleton-image" /><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line short" /></div>)}</div>;
}

function Pagination({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (page: number) => void }) {
  if (totalPages <= 1) return null;
  return <nav className="pagination" aria-label="Product pages"><button disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</button><span aria-live="polite">Page {page} of {totalPages}</span><button disabled={page >= totalPages} onClick={() => onChange(page + 1)}>Next</button></nav>;
}

function StorefrontLandingPage() {
  const [slug, setSlug] = useState("");
  const navigate = useNavigate();
  if (isStaticDemo) return <Navigate to="/novatech-demo" replace />;
  const normalized = slug.trim().toLowerCase();
  const valid = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalized);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid) navigate(`/${normalized}`);
  }
  return <main className="standalone-state">
    <img className="standalone-mark-img" src={LOGO_URL} alt="NovaStore logo" />
    <p className="eyebrow">NOVASTORE · STOCKIFY STOREFRONT</p>
    <h1>Open a store.</h1>
    <p>Each Stockify storefront lives at its workspace slug, such as <code>/novatech-demo</code>. Enter a store slug below to browse it.</p>
    <form className="landing-slug-form" onSubmit={submit}>
      <label className="sr-only" htmlFor="storefront-slug-input">Storefront slug</label>
      <input
        id="storefront-slug-input"
        value={slug}
        onChange={(event) => setSlug(event.target.value)}
        placeholder="e.g. novatech-demo"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
      <button className="button button-dark" type="submit" disabled={!valid}>Open store</button>
    </form>
    <Link className="inline-link" to="/novatech-demo">Browse NovaStore demo <span aria-hidden="true">→</span></Link>
  </main>;
}

function UnavailableStore() {
  return <main className="standalone-state"><img className="standalone-mark-img" src={LOGO_URL} alt="NovaStore logo" /><p className="eyebrow">STOCKIFY STOREFRONT</p><h1>This store is unavailable.</h1><p>The store may be disabled or the address may be incorrect.</p><Link to="/" className="inline-link">Return home</Link></main>;
}

function NotFoundPage({ title = "Page not found", message = "We couldn't find that page." }: { title?: string; message?: string }) {
  const { workspaceSlug } = useParams();
  return <section className="standalone-state"><img className="standalone-mark-img" src={LOGO_URL} alt="NovaStore logo" /><p className="eyebrow">404</p><h1>{title}</h1><p>{message}</p>{workspaceSlug && <Link to={`/${workspaceSlug}`} className="inline-link">Return to store</Link>}<NavigateCheck workspaceSlug={workspaceSlug} /></section>;
}

function NavigateCheck({ workspaceSlug }: { workspaceSlug?: string }) {
  return workspaceSlug ? null : <Link to="/" className="inline-link">Return home</Link>;
}
