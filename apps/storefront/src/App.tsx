import { ArrowLeft, ArrowRight, ArrowUp, ArrowUpDown, ChevronDown, Eye, EyeOff, LayoutGrid, SlidersHorizontal, X, Check, ChevronRight, CreditCard, MapPin, Package, Trash2, UserRound, Search, ShoppingBag } from "lucide-react";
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
  const { pathname, key } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname, key]);
  const refreshSignal = useRefreshSignal();
  const [store, setStore] = useState<PublicStore | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    let active = true;
    setError(null);
    getStore(workspaceSlug).then((result) => { if (active) setStore(result); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof ApiError ? reason : new ApiError("Could not load store.", 500)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [workspaceSlug, refreshSignal]);

  if (loading || (!error && store?.storefrontSlug !== workspaceSlug)) return <PageState label="Loading store" />;
  if (error || !store) return <UnavailableStore />;
  return <CartProvider key={workspaceSlug} slug={workspaceSlug}>
    <div className="store-shell">
      <StoreHeader store={store} />
      <main className="store-main" id="store-content" tabIndex={-1}><Outlet context={{ store, slug: workspaceSlug } satisfies StoreContextValue} /></main>
      <StoreFooter store={store} />
    </div>
  </CartProvider>;
}

function StoreBrand({ store }: { store: PublicStore }) {
  return <Link className="brand" to={`/${store.storefrontSlug}`} aria-label={`${store.storeName} home`}>
    <img className="brand-mark-img" src={LOGO_URL} alt="" /><span>{store.storeName}</span>
  </Link>;
}

function StoreHeader({ store }: { store: PublicStore }) {
  const location = useLocation();
  const shop = location.pathname === `/${store.storefrontSlug}/products`;
  const currentSearch = shop ? new URLSearchParams(location.search).get("search") ?? "" : "";
  const [query, setQuery] = useState(currentSearch);
  const [expanded, setExpanded] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (expanded) searchInput.current?.focus(); }, [expanded]);
  useEffect(() => { setExpanded(false); }, [location.key]);
  useEffect(() => setQuery(currentSearch), [currentSearch, location.pathname]);
  const navigate = useNavigate();
  function submit(event: FormEvent) {
    event.preventDefault();
    const params = new URLSearchParams(shop ? location.search : "");
    params.delete("page");
    if (query.trim()) params.set("search", query.trim());
    else params.delete("search");
    setExpanded(false);
    searchInput.current?.blur();
    navigate(`/${store.storefrontSlug}/products${params.size ? `?${params}` : ""}`);
  }
  return <header className="site-header" onFocus={(event) => {
    if (event.target instanceof Element && event.target.closest(".mini-cart-wrap")) setExpanded(false);
  }} onKeyDown={(event) => {
    if (event.key === "Escape" && expanded) {
      setExpanded(false);
      toggle.current?.focus();
    }
  }}>
    <a className="skip-link" href="#store-content">Skip to content</a>
    <div className="header-inner">
      <StoreBrand store={store} />
      <nav className="header-nav" aria-label="Main navigation">
        <Link aria-current={shop ? "page" : undefined} to={`/${store.storefrontSlug}/products`}>Shop</Link>
        <Link aria-label="Track order" title="Track order" aria-current={location.pathname.endsWith("/track-order") ? "page" : undefined}
          to={`/${store.storefrontSlug}/track-order`}><Package size={20} /><span>Track order</span></Link>
      </nav>
      <button ref={toggle} className="search-toggle" type="button" aria-expanded={expanded}
        aria-controls="store-search" aria-label={expanded ? "Close search" : "Open search"} onClick={() => setExpanded(!expanded)}>
        {expanded ? <X size={21} /> : <Search size={21} />}
      </button>
      <form className={expanded ? "header-search expanded" : "header-search"} id="store-search" onSubmit={submit} role="search">
        <label className="sr-only" htmlFor="site-search">Search products</label>
        <input ref={searchInput} id="site-search" maxLength={120} value={query} onChange={(event) => setQuery(event.target.value)}
          type="search" placeholder="Search products or SKU" />
        <button type="submit" aria-label="Search"><Search size={19} /></button>
      </form>
      <MiniCart slug={store.storefrontSlug} />
    </div>
  </header>;
}

function MiniCart({ slug }: { slug: string }) {
  const cart = useCart();
  const refreshSignal = useRefreshSignal();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<CartViewLine[]>([]);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.key]);
  function dismiss() {
    setOpen(false);
    trigger.current?.focus();
  }
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") dismiss(); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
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
  return <div ref={wrapper} className="mini-cart-wrap">
    <button ref={trigger} className="cart-link mini-cart-trigger" aria-label={`Shopping bag, ${cart.quantity} items`} type="button" aria-expanded={open} aria-controls="mini-cart-panel" onClick={() => setOpen((value) => !value)}>
      <ShoppingBag size={20} /><span className="bag-label">Bag</span><span className="cart-count">{cart.quantity}</span>
    </button>
    {open && <div className="mini-cart-panel" id="mini-cart-panel" role="region" aria-label="Bag preview">
      <div className="mini-cart-heading"><strong>Your bag</strong><button type="button" className="mini-cart-close" onClick={dismiss} aria-label="Close bag preview"><X size={19} /></button></div>
      {loading ? <p className="mini-cart-state">Checking current products…</p> : items.length === 0 ? <p className="mini-cart-state">Your bag is empty.</p> : <>
        <div className="mini-cart-items">{items.map((item) => <div className="mini-cart-item" key={item.slug}>
          <div className="mini-cart-thumb">{(() => { const img = resolveProductImage(item.product); return img ? <SafeProductImage src={img.url} alt={img.altText || item.product?.name || ""} fallback={<span className="image-load-fallback" aria-hidden="true">S</span>} /> : <span aria-hidden="true">S</span>; })()}</div>
          <div><strong>{item.product?.name ?? item.slug.replaceAll("-", " ")}</strong><small>{item.product ? `${item.quantity} × ${formatPrice(item.product.price)}` : "Unavailable"}</small></div>
          <strong>{item.product ? formatPrice((lineSubtotalCents(item.product.price, item.quantity) / 100).toFixed(2)) : "—"}</strong>
        </div>)}</div>
        <div className="mini-cart-subtotal"><span>Subtotal</span><strong>{formatPrice((subtotal / 100).toFixed(2))}</strong></div>
      </>}
      <Link className="button button-dark mini-cart-full" to={`/${slug}/${cart.quantity ? "cart" : "products"}`} onClick={() => setOpen(false)}>{cart.quantity ? "View bag" : "Browse products"}<ArrowRight size={17} /></Link>
    </div>}
  </div>;
}

function StoreFooter({ store }: { store: PublicStore }) {
  const home = `/${store.storefrontSlug}`;
  return <footer className="site-footer">
    <div className="footer-inner">
      <div className="footer-row">
        <StoreBrand store={store} />
        <nav aria-label="Footer navigation">
          <Link to={`${home}/products`}>Shop all products</Link>
          <Link to={`${home}/cart`}>Your bag</Link>
          <Link to={`${home}/track-order`}>Track order</Link>
        </nav>
        <button className="back-top" aria-label="Back to top" onClick={() => {
          document.querySelector<HTMLAnchorElement>(".site-header .brand")?.focus({ preventScroll: true });
          window.scrollTo(0, 0);
        }}><ArrowUp size={20} /></button>
      </div>
      <div className="footer-meta">
        <span>© {new Date().getFullYear()} {store.storeName}</span>
        {isStaticDemo && <span>Demo store · No real payments</span>}
        <span>Powered by Stockify</span>
      </div>
    </div>
  </footer>;
}

const categoryPhotos: Record<string, string> = {
  "Computer Accessories": "wireless-mouse",
  Workspace: "monitor",
  "Audio & Video": "wireless-headphones",
};

function HomePage() {
  const { store, slug } = useStore();
  const isNova = isStaticDemo || ["novastore", "novatech-demo"].includes(slug) || store.storeName.toLowerCase() === "novastore";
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
    <section className={isNova ? "hero workspace-hero" : "hero"}>
      <div className="hero-copy">
        <p className="eyebrow">{isNova ? "Desk essentials" : store.storeName}</p>
        <h1>{isNova ? <>Upgrade your<br />workspace.</> : "Good things, well chosen."}</h1>
        <p className="hero-description">{isNova ? "Thoughtfully selected tech for a more comfortable, productive desk." : store.description}</p>
        <Link className="button button-dark" to={`/${slug}/products`}>Shop all products <ArrowRight size={18} /></Link>
      </div>
    </section>

    <section className="section category-section" aria-labelledby="category-title">
      <div className="section-heading">
        <h2 id="category-title">Shop by category</h2>
        <Link className="inline-link" to={`/${slug}/products`}>View all <ArrowRight size={16} /></Link>
      </div>
      {loading ? <CategorySkeleton /> : error ? <InlineError message={error} /> : categories.length ? (
        <div className="category-list">
          {categories.map((category) => {
            const image = isNova && DEMO_PRODUCT_IMAGES[categoryPhotos[category.name]];
            return <Link className="category-tile" key={category.id} to={`/${slug}/products?categoryId=${category.id}`}>
              {image && <SafeProductImage src={image} alt="" fallback={<></>} />}
              <span>{category.name}</span>
              <ArrowRight size={18} />
            </Link>;
          })}
        </div>
      ) : <p className="muted">New collections are on the way.</p>}
    </section>

    <section className="section featured-section" aria-labelledby="featured-title">
      <div className="section-heading">
        <h2 id="featured-title">New arrivals</h2>
        <Link className="inline-link" to={`/${slug}/products?sort=newest`}>View all <ArrowRight size={16} /></Link>
      </div>
      {loading ? <ProductSkeleton count={4} /> : error ? <InlineError message={error} /> : products.length ? <ProductGrid products={products} slug={slug} /> : <EmptyProducts />}
    </section>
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
  const minPrice = searchParams.get("minPrice") ?? "";
  const maxPrice = searchParams.get("maxPrice") ?? "";
  const filtered = Boolean(search || categoryId || minPrice || maxPrice || pageNumber > 1);
  const [categories, setCategories] = useState<PublicCategory[]>([]);
  const filterKey = searchParams.toString();
  const [response, setResponse] = useState<{ filterKey: string; data: PublicProduct[]; pagination: { page: number; limit: number; total: number; totalPages: number } } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({ page: String(pageNumber), limit: "12", sort });
    if (minPrice) params.set("minPrice", minPrice);
    if (maxPrice) params.set("maxPrice", maxPrice);
    if (search) params.set("search", search);
    if (categoryId) params.set("categoryId", categoryId);
    Promise.all([getProducts(slug, params), getCategories(slug)])
      .then(([pageResult, categoryRows]) => { if (active) { setResponse({ ...pageResult, filterKey }); setCategories(categoryRows); setError(""); } })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Could not load products."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug, search, categoryId, sort, minPrice, maxPrice, pageNumber, refreshSignal, filterKey]);
  function update(values: Record<string, string>) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(values)) value ? next.set(key, value) : next.delete(key);
    if (Object.keys(values).some((key) => key !== "page")) next.delete("page");
    setSearchParams(next);
  }
  const result = response?.filterKey === filterKey ? response : null;
  const selectedCategory = categories.find(({ id }) => id === categoryId);
  return <section className="catalogue-page">
    <nav className="product-path" aria-label="Breadcrumb">
      <Link to={`/${slug}`}>Home</Link><ChevronRight size={14} /><span aria-current="page">Shop</span>
    </nav>
    <div className="shop-heading">
      <h1>{search ? "Search results" : selectedCategory?.name ?? "Shop all products"}</h1>
      <span role="status">{result && !error && `${result.pagination.total} ${result.pagination.total === 1 ? "product" : "products"}`}</span>
    </div>
    <div className="catalogue-controls">
      <div className="shop-categories" role="group" aria-label="Filter by category">
        <button aria-pressed={!categoryId} onClick={() => update({ categoryId: "" })}><LayoutGrid size={16} />All</button>
        {categories.map(({ id, name }) => <button key={id} aria-pressed={categoryId === id}
          onClick={() => update({ categoryId: id })}>{name}</button>)}
      </div>
      <div className="shop-options">
        <label className={minPrice || maxPrice ? "active" : ""}>
          <SlidersHorizontal size={16} />
          <select aria-label="Price range" value={`${minPrice}:${maxPrice}`} onChange={(event) => {
            const [minPrice, maxPrice] = event.target.value.split(":");
            update({ minPrice, maxPrice });
          }}>
            <option value=":">All prices</option>
            <option value=":49.99">Under RM 50</option>
            <option value="50:99.99">RM 50–99.99</option>
            <option value="100:199.99">RM 100–199.99</option>
            <option value="200:">RM 200+</option>
          </select>
          <ChevronDown size={16} />
        </label>
        <label>
          <ArrowUpDown size={16} />
          <select aria-label="Sort products" value={sort} onChange={(event) => update({ sort: event.target.value })}>
            <option value="newest">Newest</option>
            <option value="name">Name A–Z</option>
            <option value="price_asc">Price: low to high</option>
            <option value="price_desc">Price: high to low</option>
          </select>
          <ChevronDown size={16} />
        </label>
      </div>
    </div>
    {(filtered || sort !== "newest" || error) && <div className="filter-actions">
      {search && <button onClick={() => update({ search: "" })}>“{search}” <X size={15} /></button>}
      <button onClick={() => setSearchParams({})}>Reset filters</button>
    </div>}
    {loading && !result ? <ProductSkeleton count={6} /> : error ? <InlineError message={error} /> : result?.data.length ? <>
      <ProductGrid products={result.data} slug={slug} />
      <Pagination page={result.pagination.page} totalPages={result.pagination.totalPages} onChange={(next) => update({ page: String(next) })} />
    </> : <EmptyProducts filtered={filtered} />}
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
    <div className="product-card-cart"><button type="button" className="button button-outline" onClick={() => void addProduct()} disabled={adding || !canAddToCart(product.availability)}>{canAddToCart(product.availability) && <ShoppingBag size={16} />}{adding ? "Checking…" : product.availability === "OUT_OF_STOCK" ? "Out of stock" : "Add to bag"}</button>{feedback && <span role="status">{feedback}</span>}</div>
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
  const [added, setAdded] = useState(false);
  const [addFeedback, setAddFeedback] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    getProduct(slug, productSlug).then((value) => { if (active) { setProduct(value); setError(null); } })
      .catch((reason: unknown) => { if (active) setError(reason instanceof ApiError ? reason : new ApiError("Could not load this product.", 500)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug, productSlug, refreshSignal]);
  useEffect(() => { setQuantity(1); setSelectedImage(0); setAdded(false); setAddFeedback(""); }, [productSlug]);
  if (loading && product?.slug !== productSlug) return <PageState label="Loading product" />;
  if (error?.status === 404) return <NotFoundPage title="Product not found" message="This product may be unavailable or no longer published." />;
  if (error || !product) return <InlineError message={error?.message || "Could not load this product."} />;
  const loadedProduct = product;
  const images = loadedProduct.images;
  const currentImage = images[selectedImage] ?? resolveProductImage(loadedProduct);
  const canAdd = canAddToCart(loadedProduct.availability);
  async function addFreshProduct() {
    setAdding(true); setAdded(false); setAddFeedback("");
    try {
      const current = await getProduct(slug, loadedProduct.slug);
      setProduct(current);
      if (!canAddToCart(current.availability)) {
        setAddFeedback("This product is out of stock and was not added.");
        return;
      }
      for (let count = 0; count < quantity; count += 1) cart.add(current);
      setAdded(true);
      setAddFeedback(`${current.name} added to your bag${Number(current.price) !== Number(loadedProduct.price) ? ` at the updated price ${formatPrice(current.price)}` : ""}.`);
    } catch (cause) {
      setAddFeedback(cause instanceof ApiError && cause.status === 404
        ? "This product or storefront is no longer available, so it was not added."
        : cause instanceof Error ? cause.message : "Could not verify this product. Try again.");
    } finally { setAdding(false); }
  }
  return <>
    <nav className="product-path" aria-label="Breadcrumb">
      <Link to={`/${slug}`}>Home</Link><ChevronRight size={14} />
      <Link to={`/${slug}/products`}>Shop</Link><ChevronRight size={14} />
      <span aria-current="page">{product.name}</span>
    </nav>
    <section className="product-detail">
    <div className="detail-gallery">
      <div className="detail-main-image">{currentImage ? <SafeProductImage src={currentImage.url} alt={currentImage.altText || product.name} large /> : <ProductPlaceholder large />}</div>
      {images.length > 1 && <div className="thumbnail-list" aria-label="Product images">{images.map((image, index) => <button className={index === selectedImage ? "thumbnail active" : "thumbnail"} key={`${image.sortOrder}-${image.url}`} onClick={() => setSelectedImage(index)} aria-label={`Show image ${index + 1}: ${image.altText || product.name}`} aria-pressed={index === selectedImage}><SafeProductImage src={image.url} alt="" loading="lazy" fallback={<span className="image-load-fallback" aria-hidden="true">S</span>} /></button>)}</div>}
    </div>
    <div className="detail-copy">
      {product.category && <Link className="eyebrow" to={`/${slug}/products?categoryId=${product.category.id}`}>{product.category.name}</Link>}
      <h1>{product.name}</h1>
      <div className="detail-price">{formatPrice(product.price)}<AvailabilityBadge value={product.availability} /></div>
      {product.description && <p className="detail-description">{product.description}</p>}
      <div className="purchase-row"><div className="quantity-control" role="group" aria-label="Quantity"><button type="button" aria-label="Decrease quantity" onClick={() => setQuantity((value) => Math.max(1, value - 1))} disabled={quantity <= 1}>−</button><output aria-live="polite">{quantity}</output><button type="button" aria-label="Increase quantity" disabled={quantity >= 99} onClick={() => setQuantity((value) => Math.min(99, value + 1))}>+</button></div>
        <button className="button button-dark add-button" disabled={!canAdd || adding} onClick={() => void addFreshProduct()}><ShoppingBag size={19} />{adding ? "Checking…" : canAdd ? "Add to bag" : "Out of stock"}</button>
      </div>
      {addFeedback && <div className={added ? "cart-add-feedback" : "error-text"} role="status">
        {added && <Check size={18} />}{addFeedback}
        {added && <Link to={`/${slug}/cart`}>View bag</Link>}
      </div>}
      {!canAdd && <p className="stock-note" role="status">This item is currently out of stock.</p>}
      <p className="detail-sku">SKU &nbsp;{product.sku}</p>
    </div>
    </section>
  </>;
}

type CartViewLine = { slug: string; quantity: number; priceAtAdd?: string; status: "available" | "unavailable" | "error"; product: PublicProductDetail | null; error: string };
function OrderSteps({ step }: { step: number }) {
  return <ol className="order-steps" aria-label="Order progress">
    {["Bag", "Checkout", "Payment"].map((label, index) => <li key={label} aria-current={step === index ? "step" : undefined}>
      <span>{index < step ? <Check size={15} /> : index + 1}</span>{label}
    </li>)}
  </ol>;
}

function CartPage() {
  const [params, setParams] = useSearchParams();
  const checkout = params.get("step") === "checkout";
  const { slug } = useStore();
  const cart = useCart();
  const refreshSignal = useRefreshSignal();
  const [items, setItems] = useState<CartViewLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [customer, setCustomer] = useState({ name: "", email: "", phone: "", shippingAddress: "" });
  const [checkoutError, setCheckoutError] = useState("");
  const [checkingOut, setCheckingOut] = useState(false);
  const checkoutToken = useRef<string | null>(null);
  useEffect(() => { checkoutToken.current = null; setCheckoutError(""); }, [cart.lines]);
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
    if (checkingOut || loading) return;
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
  const blocked = items.some((item) => !item.product || item.product.availability === "OUT_OF_STOCK");
  const total = formatPrice((currentSubtotalCents / 100).toFixed(2));
  const retry = () => window.dispatchEvent(new Event("focus"));
  if (loading && !items.length && cart.lines.length) return <PageState label="Refreshing your bag" />;
  if (cart.lines.length === 0) return <section className="cart-page purchase-page"><OrderSteps step={0} /><EmptyCart slug={slug} /></section>;
  const remove = (item: CartViewLine) => { if (window.confirm(`Remove ${item.product?.name ?? item.slug.replaceAll("-", " ")} from your bag?`)) cart.remove(item.slug); };
  const clear = () => { if (window.confirm("Clear all items from your bag?")) cart.clear(); };
  return <section className="cart-page purchase-page">
    <OrderSteps step={checkout ? 1 : 0} />
    <div className="cart-page-heading">
      <h1>{checkout ? "Checkout" : "Your bag"}</h1>
      {checkout ? <button className="inline-link" disabled={checkingOut} onClick={() => setParams({}, { replace: true })}><ArrowLeft size={16} />Edit bag</button>
        : <button className="remove-button" type="button" onClick={clear}><Trash2 size={16} />Clear bag</button>}
    </div>
    {hasVerificationError && <div className="cart-validation-error" role="alert"><strong>Some items could not be checked.</strong><span>Prices and availability need to be verified before checkout.</span><button className="button button-outline" type="button" onClick={retry}>Try again</button></div>}
    <div className="cart-layout">
      {checkout ? <form id="checkout" className="checkout-form" onSubmit={(event) => void submitCheckout(event)}>
        <h2><UserRound size={21} />Contact details</h2>
        <label><span>Full name</span><input required maxLength={120} autoComplete="name" value={customer.name} onChange={(event) => { checkoutToken.current = null; setCustomer({ ...customer, name: event.target.value }); }} /></label>
        <label><span>Email</span><input required type="email" maxLength={254} autoComplete="email" value={customer.email} onChange={(event) => { checkoutToken.current = null; setCustomer({ ...customer, email: event.target.value }); }} /></label>
        <label><span>Phone (optional)</span><input type="tel" maxLength={40} autoComplete="tel" value={customer.phone} onChange={(event) => { checkoutToken.current = null; setCustomer({ ...customer, phone: event.target.value }); }} /></label>
        <h2><MapPin size={21} />Delivery</h2>
        <label><span>Shipping address</span><textarea required minLength={5} maxLength={1000} autoComplete="street-address" value={customer.shippingAddress} onChange={(event) => { checkoutToken.current = null; setCustomer({ ...customer, shippingAddress: event.target.value }); }} /></label>
      </form> : <div className="cart-lines">{items.map((item) => <article className={`cart-item ${item.status !== "available" ? "cart-item-unavailable" : ""}`} key={item.slug}>
      <div className="cart-item-image">{(() => { const img = resolveProductImage(item.product); return img ? <SafeProductImage src={img.url} alt={img.altText || item.product?.name || ""} loading="lazy" /> : <ProductPlaceholder />; })()}</div>
      <div className="cart-item-details">{item.product ? <><h2><Link to={`/${slug}/product/${item.slug}`}>{item.product.name}</Link></h2><p>{formatPrice(item.product.price)} each</p><AvailabilityBadge value={item.product.availability} /></> : <><h2>{item.slug.replaceAll("-", " ")}</h2><p className="error-text">{item.error}</p></>}
        {item.product && didPriceChange(item.priceAtAdd, item.product.price) && <p className="price-change-note" role="status">Price changed since you added this item: {formatPrice(item.priceAtAdd!)} → {formatPrice(item.product.price)} each. The current price is shown in your bag.</p>}
        {(item.status === "unavailable" || item.product?.availability === "OUT_OF_STOCK") && <p className="error-text" role="status">This item is unavailable and is excluded from your subtotal. Remove it to continue.</p>}
        {item.status === "error" && <p className="error-text">This item is temporarily unverified. It is excluded from your subtotal.</p>}
        <div className="cart-item-actions"><div className="quantity-control" role="group" aria-label={`Quantity for ${item.product?.name ?? item.slug}`}><button type="button" aria-label={`Decrease ${item.product?.name ?? "item"} quantity`} onClick={() => cart.setQuantity(item.slug, item.quantity - 1)} disabled={item.quantity <= 1}>−</button><output aria-live="polite">{item.quantity}</output><button type="button" aria-label={`Increase ${item.product?.name ?? "item"} quantity`} onClick={() => cart.setQuantity(item.slug, item.quantity + 1)} disabled={!item.product || item.product.availability === "OUT_OF_STOCK" || item.quantity >= 99}>+</button></div><button type="button" className="remove-button" onClick={() => remove(item)}>Remove</button></div>
      </div><strong className="cart-line-total">{item.product ? formatPrice((lineSubtotalCents(item.product.price, item.quantity) / 100).toFixed(2)) : "—"}</strong>
    </article>)}
      <Link className="inline-link continue-shopping" to={`/${slug}/products`}><ArrowLeft size={16} />Continue shopping</Link>
      </div>}
      <aside className="cart-summary">
        <h2>Order summary</h2>
        {checkout && items.map(({ slug, product, quantity }) => {
          const image = resolveProductImage(product);
          return <div key={slug} className="order-line">
            {image && <SafeProductImage src={image.url} alt="" />}
            <span>{product?.name ?? slug} ×&nbsp;{quantity}</span>
            {product && <strong>{formatPrice((lineSubtotalCents(product.price, quantity) / 100).toFixed(2))}</strong>}
          </div>;
        })}
        <div><span>Subtotal ({cart.quantity} {cart.quantity === 1 ? "item" : "items"})</span><strong>{total}</strong></div>
        <div><span>Shipping</span><strong>Free</strong></div>
        <div className="summary-total"><span>Total</span><strong>{total}</strong></div>
        {blocked && <p role="alert">Check your bag and remove unavailable items to continue.</p>}
        {checkoutError && <p className="form-error" role="alert">{checkoutError}</p>}
        {checkout ? <button className="button button-dark" type="submit" form="checkout" disabled={checkingOut || loading || blocked}>
          {checkingOut ? "Placing order…" : "Place order"} <ArrowRight size={18} />
        </button> : <button className="button button-dark" disabled={blocked || loading} onClick={() => setParams({ step: "checkout" })}>
          Checkout <ArrowRight size={18} />
        </button>}
        <p>{checkout ? "Choose a demo payment method next. No real money will be transferred." : "Prices and availability are checked again when you place your order."}</p>
      </aside>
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
  { value: "FPX_ONLINE_BANKING", title: "FPX Online Banking", description: "Online banking" },
  { value: "CARD", title: "Credit / Debit Card", description: "Pay by card" },
  { value: "EWALLET", title: "E-wallet", description: "Digital wallet" },
  { value: "CASH_ON_DELIVERY", title: "Cash on Delivery", description: "Pay when your order arrives" },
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
  return <section className="cart-page demo-payment-page"><OrderSteps step={2} /><h1><CreditCard size={32} /> Payment</h1><div className="demo-disclaimer" role="note"><strong>DEMO ONLY</strong><span>No money will be transferred. Do not enter card or bank details, security codes or one-time passwords.</span></div>
    <div className="demo-order-summary"><strong>Order {data.result.orderNumber}</strong><span>{data.result.items.length} {data.result.items.length === 1 ? "product" : "products"}</span><strong>{formatPrice(data.result.total)}</strong></div>
    <form onSubmit={(event) => void pay(event)}><fieldset className="payment-methods"><legend>Payment method</legend>{paymentOptions.map((option) => <label className={`payment-method-card ${method === option.value ? "selected" : ""}`} key={option.value}><input type="radio" name="paymentMethod" value={option.value} checked={method === option.value} onChange={() => { attemptKey.current = null; setMethod(option.value); }} /><span><strong>{option.title}</strong><small>{option.description}</small></span></label>)}</fieldset>
      <fieldset className="demo-scenarios"><legend>Demo outcome</legend><p>Select the payment result you want to test.</p>{(["success", "failure", "cancelled"] as const).map((value) => <label key={value}><input type="radio" name="demoScenario" checked={scenario === value} onChange={() => { attemptKey.current = null; setScenario(value); }} /> {value === "success" ? "Successful" : value === "failure" ? "Declined" : "Cancelled"}</label>)}</fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}<button className="button button-dark" type="submit" disabled={processing}>Simulate payment · {formatPrice(data.result.total)}</button>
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
  return <section className="cart-page demo-result-page"><div className={`demo-result-card ${success ? "success" : cancelled ? "cancelled" : "failed"}`}><p className="eyebrow">DEMO PAYMENT RESULT</p><h1>{success ? "Demo payment successful." : cancelled ? "Demo payment cancelled." : "Demo payment failed."}</h1><p>This was a simulation. No money was transferred.</p><dl><div><dt>Order</dt><dd>{result.orderNumber}</dd></div><div><dt>Selected method</dt><dd>{paymentOptions.find((option) => option.value === result.paymentMethod)?.title ?? result.paymentMethod}</dd></div><div><dt>Demo status</dt><dd>{result.paymentStatus}</dd></div><div><dt>Demo transaction reference</dt><dd>{result.transactionReference}</dd></div><div><dt>Order total</dt><dd>{formatPrice(result.total)}</dd></div><div><dt>Order status</dt><dd>{result.orderStatus.replaceAll("_", " ")}</dd></div></dl>{result.reason && <p>{result.reason}</p>}<p className="demo-order-note">The order remains unpaid because this was a demo payment.</p><h2>Order summary</h2><ul>{result.items.map((item, index) => <li key={`${item.productSku}-${index}`}>{item.productName} ×&nbsp;{item.quantity} — {formatPrice(item.lineTotal)}</li>)}</ul><div className="demo-result-actions">{!success && <button className="button button-dark" onClick={() => navigate(`/${slug}/payment`, { state: { result: { orderNumber: result.orderNumber, status: result.orderStatus, paymentStatus: result.paymentStatus, total: result.total, createdAt: result.createdAt, items: result.items }, trackingToken: data.trackingToken } })}>Retry demo payment</button>}<Link className="button button-outline" to={`/${slug}/track-order`} state={{ orderNumber: result.orderNumber, trackingToken: data.trackingToken }}>Review order</Link></div></div></section>;
}

function OrderConfirmationPage() {
  const { slug } = useStore();
  const location = useLocation();
  const data = location.state as ConfirmationState | null;
  if (!data?.result || !data.trackingToken) return <section className="cart-page"><PageHeading eyebrow="ORDER STATUS" title="Check an order" /><p>This confirmation link does not contain an order session.</p><Link className="button button-dark" to={`/${slug}/track-order`}>Track an order</Link></section>;
  return <section className="cart-page order-confirmation"><PageHeading eyebrow="ORDER RECEIVED" title="Thank you for your order." /><p>Your order is recorded as <strong>{data.result.orderNumber}</strong>.</p><p>Status: {data.result.status.replaceAll("_", " ")} · Payment: unpaid</p><p>Total: <strong>{formatPrice(data.result.total)}</strong></p><div className="order-customer-summary"><h2>Order summary</h2><ul>{data.result.items.map((item, index) => <li key={`${item.productSku}-${index}`}>{item.productName} ×&nbsp;{item.quantity} — {formatPrice(item.lineTotal)}</li>)}</ul><h2>Confirmation details</h2><p>{data.customer.name} · {data.customer.email}</p><p>{data.customer.shippingAddress}</p><p>Payment has not been collected. Keep the tracking token below to securely check this order later.</p><label>Tracking token <input readOnly value={data.trackingToken} onFocus={(event) => event.currentTarget.select()} /></label></div><Link className="button button-dark" to={`/${slug}/track-order`} state={{ orderNumber: data.result.orderNumber, trackingToken: data.trackingToken }}>Track this order</Link></section>;
}

function TrackOrderPage() {
  const { slug } = useStore();
  const location = useLocation();
  const seeded = location.state as { orderNumber?: string; trackingToken?: string } | null;
  const [orderNumber, setOrderNumber] = useState(seeded?.orderNumber ?? "");
  const [trackingToken, setTrackingToken] = useState(seeded?.trackingToken ?? "");
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError("");
    try { setOrder(await trackOrder(slug, orderNumber.trim(), trackingToken.trim())); }
    catch (cause) { setOrder(null); setError(cause instanceof Error ? cause.message : "Order could not be found."); }
    finally { setLoading(false); }
  }
  function resetResult() { setOrder(null); setError(""); }
  return <section className="tracking-page">
    <nav className="product-path" aria-label="Breadcrumb">
      <Link to={`/${slug}`}>Home</Link><ChevronRight size={14} /><span aria-current="page">Track order</span>
    </nav>
    <div className="tracking-layout">
      <form className="track-order-form" onSubmit={(event) => void submit(event)}>
        <h1>Track your order</h1>
        <p>Enter your order number and tracking token to check your order and payment status.</p>
        <label htmlFor="order-number">Order number</label>
        <input id="order-number" required placeholder="Enter order number" readOnly={loading}
          value={orderNumber} onChange={(event) => { resetResult(); setOrderNumber(event.target.value); }} />
        <label htmlFor="order-token">Tracking token</label>
        <div className="token-field">
          <input id="order-token" required type={visible ? "text" : "password"} autoComplete="off" readOnly={loading}
            spellCheck={false} placeholder="Paste tracking token" value={trackingToken}
            onChange={(event) => { resetResult(); setTrackingToken(event.target.value); }} />
          <button type="button" aria-label={visible ? "Hide tracking token" : "Show tracking token"} onClick={() => setVisible(!visible)}>
            {visible ? <EyeOff size={19} /> : <Eye size={19} />}
          </button>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-dark" disabled={loading}>{loading ? "Checking…" : "Check order"}<ArrowRight size={18} /></button>
        <details>
          <summary>Where can I find my tracking token?</summary>
          <p>On the payment result page, select Review order to fill in both fields. Use the eye icon to reveal your token and save it privately for later.</p>
          {isStaticDemo && <p>Demo orders are available only in the browser where you placed them.</p>}
        </details>
      </form>
      {order ? <OrderDetails order={order} /> : <img className="tracking-photo" src={assetUrl("images/parcel.webp")} alt="" />}
    </div>
  </section>;
}

function OrderDetails({ order }: { order: TrackedOrder }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [order]);
  const status = (value: string) => value.replaceAll("_", " ").toLowerCase();
  return <article className="order-tracking-result">
    <h2 ref={heading} tabIndex={-1}><Package size={24} />{order.orderNumber}</h2>
    <p>Placed {new Date(order.createdAt).toLocaleString()}</p>
    <dl>
      <div><dt>Order status</dt><dd>{status(order.status)}</dd></div>
      <div><dt>{order.isDemo ? "Demo payment" : "Payment"}</dt><dd>{status(order.paymentStatus.replace(/^DEMO_/, ""))}</dd></div>
      {order.paymentMethod && <div><dt>Method</dt><dd>{paymentOptions.find((option) => option.value === order.paymentMethod)?.title ?? order.paymentMethod}</dd></div>}
      {order.demoPaymentReference && <div><dt>Demo reference</dt><dd>{order.demoPaymentReference}</dd></div>}
    </dl>
    {order.isDemo && <p className="demo-disclaimer">Simulated payment. No real money was transferred.</p>}
    <h3>Order summary</h3>
    {order.items.map((item, index) => <div key={`${item.productSku}-${index}`}>
      <span>{item.productName} ×&nbsp;{item.quantity}</span><strong>{formatPrice(item.lineTotal)}</strong>
    </div>)}
    <div><span>Shipping</span><strong>{Number(order.shippingFee) === 0 ? "Free" : formatPrice(order.shippingFee)}</strong></div>
    <div className="tracking-total"><span>Total</span><strong>{formatPrice(order.total)}</strong></div>
  </article>;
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

function EmptyProducts({ filtered = false }: { filtered?: boolean }) {
  return <div className="empty-state"><Search size={28} /><h2>{filtered ? "No matches found" : "Nothing here just yet"}</h2><p>{filtered ? "Try another name, SKU, category or price range." : "Check back soon for new products."}</p></div>;
}

function EmptyCart({ slug }: { slug: string }) {
  return <div className="empty-state"><ShoppingBag size={40} /><h1>Your bag is empty</h1><p>Add something you like and it will be waiting here.</p><Link className="button button-dark" to={`/${slug}/products`}>Browse the collection</Link></div>;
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
