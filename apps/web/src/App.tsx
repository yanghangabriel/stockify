
import { useEffect, useRef, useState } from "react";
import { AuthBoundary } from "./auth/AuthBoundary";
import { useAuth } from "./auth/AuthContext";
import { ProfilePage } from "./auth/AuthScreens";
import { TeamManagementPage, WorkspaceSettingsPage } from "./auth/WorkspacePages";
import { NotificationCenter } from "./auth/NotificationCenter";
import { NotificationPreferencesPage } from "./auth/NotificationPreferencesPage";
import { AuditLogsPage } from "./auth/AuditLogsPage";
import { StorefrontManagementPage } from "./auth/StorefrontManagementPage";
import { CustomerOrdersPage } from "./auth/CustomerOrdersPage";
import { useWorkspace } from "./auth/WorkspaceContext";
import { formatDemoCatalogSummary, loadDemoCatalog } from "./services/demoCatalog";
import "./App.css";
import {
  createProduct,
  createCategory,
  deleteCategory,
  deleteProduct,
  getCategories,
  getProducts,
  updateProduct,
  updateCategory,
  getInventory,
  getStockMovements,
  recordStockMovement,
  getWarehouses,
  createWarehouse,
  updateWarehouse,
  deleteWarehouse,
  type Category,
  type Product,
  type ProductInput,
  type CategoryInput,
  type InventoryRow,
  type Warehouse,
  type StockMovement,
  type StockMovementInput,
  getDashboardAnalytics,
  getMovementTrends,
  type DashboardAnalytics,
  type AnalyticsRange,
  getSuppliers,
  getSupplier,
  createSupplier,
  updateSupplier,
  deleteSupplier,
  getPurchaseOrders,
  getPurchaseOrder,
  createPurchaseOrder,
  updatePurchaseOrderStatus,
  receivePurchaseOrder,
  type Supplier,
  type SupplierInput,
  type PurchaseOrderSummary,
  type PurchaseOrderDetail,
  type PurchaseOrderInput,
  type PurchaseOrderReceiptInput,
} from "./services/productService";

function StockifyApplication() {
  const { user, signOut } = useAuth();
  const { current: activeWorkspace, workspaces, selectWorkspace, refresh: refreshWorkspace } = useWorkspace();
  const canManageCatalog = activeWorkspace?.role === "Owner" || activeWorkspace?.role === "Admin";
  const [loadingDemoCatalog, setLoadingDemoCatalog] = useState(false);
  const [active, setActive] = useState("Overview");
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<AnalyticsRange>("30d");
  const [analytics, setAnalytics] = useState<DashboardAnalytics | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(true);
  const [analyticsError, setAnalyticsError] = useState("");
  const [analyticsRefresh, setAnalyticsRefresh] = useState(0);
  const [trendData, setTrendData] = useState<DashboardAnalytics["trends"]>([]);
  const [loadingTrends, setLoadingTrends] = useState(false);
  const [trendError, setTrendError] = useState("");
  const selectedPeriodRef = useRef<AnalyticsRange>("30d");

  // ----- Add / Edit product form -----
  const [showProductForm, setShowProductForm] = useState(false);
  // null = the form is adding a new product; a product = the form is editing it
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [formError, setFormError] = useState("");

  const [newProduct, setNewProduct] = useState({
    sku: "",
    name: "",
    description: "",
    price: "",
    costPrice: "",
    minStock: "10",
    categoryId: "",
  });

  // ----- Delete confirmation -----
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [deletingProduct, setDeletingProduct] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  // ----- Toast notification (success / error message in the corner) -----
  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  function showToast(type: "success" | "error", message: string) {
    window.clearTimeout(toastTimer.current);
    setToast({ type, message });
    toastTimer.current = window.setTimeout(() => setToast(null), 5000);
  }

  function dismissToast() {
    window.clearTimeout(toastTimer.current);
    setToast(null);
  }

  useEffect(() => {
    return () => window.clearTimeout(toastTimer.current);
  }, []);

  // ----- Data from the API -----
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productsError, setProductsError] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [categoriesError, setCategoriesError] = useState("");
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [categoryName, setCategoryName] = useState("");
  const [categoryDescription, setCategoryDescription] = useState("");
  const [categoryFormError, setCategoryFormError] = useState("");
  const [savingCategory, setSavingCategory] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<Category | null>(null);
  const [categoryDeleteError, setCategoryDeleteError] = useState("");
  const [deletingCategory, setDeletingCategory] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [inventoryRows, setInventoryRows] = useState<InventoryRow[]>([]);
  const [loadingInventory, setLoadingInventory] = useState(true);
  const [inventoryError, setInventoryError] = useState("");
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loadingWarehouses, setLoadingWarehouses] = useState(true);
  const [warehouseError, setWarehouseError] = useState("");
  const [movementHistory, setMovementHistory] = useState<StockMovement[]>([]);
  const [loadingMovements, setLoadingMovements] = useState(true);
  const [movementError, setMovementError] = useState("");
  const [warehouseFilter, setWarehouseFilter] = useState("all");
  const [stockFilter, setStockFilter] = useState("all");
  const [inventorySort, setInventorySort] = useState("product");
  const [inventoryPage, setInventoryPage] = useState(1);
  const [showMovementForm, setShowMovementForm] = useState(false);
  const [movementType, setMovementType] = useState<StockMovementInput["type"]>("IN");
  const [movementProductId, setMovementProductId] = useState("");
  const [movementWarehouseId, setMovementWarehouseId] = useState("");
  const [movementQuantity, setMovementQuantity] = useState("");
  const [movementUnitCost, setMovementUnitCost] = useState("");
  const [adjustmentQuantity, setAdjustmentQuantity] = useState("");
  const [movementReference, setMovementReference] = useState("");
  const [movementNotes, setMovementNotes] = useState("");
  const [adjustmentReason, setAdjustmentReason] = useState("");
  const [movementFormError, setMovementFormError] = useState("");
  const [savingMovement, setSavingMovement] = useState(false);
  const [showWarehouseForm, setShowWarehouseForm] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState<Warehouse | null>(null);
  const [warehouseName, setWarehouseName] = useState("");
  const [warehouseLocation, setWarehouseLocation] = useState("");
  const [warehouseFormError, setWarehouseFormError] = useState("");
  const [savingWarehouse, setSavingWarehouse] = useState(false);
  const [warehouseToDelete, setWarehouseToDelete] = useState<Warehouse | null>(null);
  const [warehouseDeleteError, setWarehouseDeleteError] = useState("");
  const [deletingWarehouse, setDeletingWarehouse] = useState(false);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loadingSuppliers, setLoadingSuppliers] = useState(true);
  const [suppliersError, setSuppliersError] = useState("");
  const [selectedSupplierId, setSelectedSupplierId] = useState<string | null>(null);
  const [supplierDetail, setSupplierDetail] = useState<Awaited<ReturnType<typeof getSupplier>> | null>(null);
  const [loadingSupplierDetail, setLoadingSupplierDetail] = useState(false);
  const [showSupplierForm, setShowSupplierForm] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supplierForm, setSupplierForm] = useState<SupplierInput>({ companyName: "", contactPerson: "", email: "", phone: "", address: "", notes: "" });
  const [supplierFormError, setSupplierFormError] = useState("");
  const [savingSupplier, setSavingSupplier] = useState(false);
  const [supplierToDelete, setSupplierToDelete] = useState<Supplier | null>(null);
  const [supplierDeleteError, setSupplierDeleteError] = useState("");
  const [deletingSupplier, setDeletingSupplier] = useState(false);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderSummary[]>([]);
  const [loadingPurchaseOrders, setLoadingPurchaseOrders] = useState(true);
  const [purchaseOrdersError, setPurchaseOrdersError] = useState("");
  const [selectedPurchaseOrderId, setSelectedPurchaseOrderId] = useState<string | null>(null);
  const [purchaseOrderDetail, setPurchaseOrderDetail] = useState<PurchaseOrderDetail | null>(null);
  const [loadingPurchaseOrderDetail, setLoadingPurchaseOrderDetail] = useState(false);
  const [showPurchaseOrderForm, setShowPurchaseOrderForm] = useState(false);
  const [purchaseOrderForm, setPurchaseOrderForm] = useState({ supplierId: "", expectedDeliveryAt: "", notes: "" });
  const [purchaseOrderLines, setPurchaseOrderLines] = useState<Array<{ key: string; productId: string; quantity: string; unitCost: string }>>([]);
  const [purchaseOrderFormError, setPurchaseOrderFormError] = useState("");
  const [savingPurchaseOrder, setSavingPurchaseOrder] = useState(false);
  const [showReceiveForm, setShowReceiveForm] = useState(false);
  const [receiveWarehouseId, setReceiveWarehouseId] = useState("");
  const [receiveLines, setReceiveLines] = useState<Array<{ itemId: string; productName: string; outstanding: number; quantity: string }>>([]);
  const [receiveReference, setReceiveReference] = useState("");
  const [receiveNotes, setReceiveNotes] = useState("");
  const [receiveFormError, setReceiveFormError] = useState("");
  const [savingReceipt, setSavingReceipt] = useState(false);
  const [updatingOrderStatus, setUpdatingOrderStatus] = useState(false);

  useEffect(() => {
    async function loadProducts() {
      try {
        setLoadingProducts(true);
        setProductsError("");

        const data = await getProducts();
        setProducts(data);
      } catch (error) {
        console.error(error);
        setProductsError("Unable to load products. Please try again.");
      } finally {
        setLoadingProducts(false);
      }
    }

    loadProducts();
  }, [activeWorkspace?.id]);

  useEffect(() => {
    refreshCategories();
  }, [activeWorkspace?.id]);

  useEffect(() => { refreshPhase4Data(); }, [activeWorkspace?.id]);
  useEffect(() => { refreshSuppliers(); }, [activeWorkspace?.id]);
  useEffect(() => { refreshPurchaseOrders(); }, [activeWorkspace?.id]);

  useEffect(() => {
    if (!selectedSupplierId) { setSupplierDetail(null); return; }
    let cancelled = false;
    setLoadingSupplierDetail(true);
    getSupplier(selectedSupplierId).then((detail) => { if (!cancelled) setSupplierDetail(detail); })
      .catch((error) => { if (!cancelled) showToast("error", error instanceof Error ? error.message : "Could not load supplier details"); })
      .finally(() => { if (!cancelled) setLoadingSupplierDetail(false); });
    return () => { cancelled = true; };
  }, [selectedSupplierId, activeWorkspace?.id]);

  useEffect(() => {
    if (!selectedPurchaseOrderId) { setPurchaseOrderDetail(null); return; }
    let cancelled = false;
    setLoadingPurchaseOrderDetail(true);
    getPurchaseOrder(selectedPurchaseOrderId).then((detail) => { if (!cancelled) setPurchaseOrderDetail(detail); })
      .catch((error) => { if (!cancelled) showToast("error", error instanceof Error ? error.message : "Could not load order details"); })
      .finally(() => { if (!cancelled) setLoadingPurchaseOrderDetail(false); });
    return () => { cancelled = true; };
  }, [selectedPurchaseOrderId, activeWorkspace?.id]);

  useEffect(() => {
    let cancelled = false;
    setLoadingAnalytics(true);
    setAnalyticsError("");
    getDashboardAnalytics(selectedPeriodRef.current)
      .then((data) => { if (!cancelled) { setAnalytics(data); if (data.range === selectedPeriodRef.current) setTrendData(data.trends); } })
      .catch((error) => {
        console.error("Unable to load dashboard analytics:", error);
        if (!cancelled) setAnalyticsError(error instanceof Error ? error.message : "Unable to load analytics.");
      })
      .finally(() => { if (!cancelled) setLoadingAnalytics(false); });
    return () => { cancelled = true; };
  }, [analyticsRefresh, activeWorkspace?.id]);

  async function handlePeriodChange(range: AnalyticsRange) {
    setPeriod(range);
    selectedPeriodRef.current = range;
    if (!analytics) { setAnalyticsRefresh((value) => value + 1); return; }
    setLoadingTrends(true); setTrendError("");
    try {
      const result = await getMovementTrends(range);
      if (selectedPeriodRef.current === range) setTrendData(result.trends);
    } catch (error) {
      if (selectedPeriodRef.current === range) setTrendError(error instanceof Error ? error.message : "Unable to load movement trends.");
    } finally { if (selectedPeriodRef.current === range) setLoadingTrends(false); }
  }

  async function refreshPhase4Data() {
    setLoadingInventory(true); setLoadingWarehouses(true); setLoadingMovements(true);
    const results = await Promise.allSettled([getInventory(), getWarehouses(), getStockMovements()]);
    if (results[0].status === "fulfilled") { setInventoryRows(results[0].value); setInventoryError(""); }
    else setInventoryError("Unable to load inventory. Please try again.");
    if (results[1].status === "fulfilled") { setWarehouses(results[1].value); setWarehouseError(""); }
    else setWarehouseError("Unable to load warehouses. Please try again.");
    if (results[2].status === "fulfilled") { setMovementHistory(results[2].value); setMovementError(""); }
    else setMovementError("Unable to load stock movement history.");
    setLoadingInventory(false);
    setLoadingWarehouses(false);
    setLoadingMovements(false);
  }

  async function refreshSuppliers() {
    try { setSuppliersError(""); setSuppliers(await getSuppliers()); }
    catch (error) { setSuppliersError(error instanceof Error ? error.message : "Unable to load suppliers"); }
    finally { setLoadingSuppliers(false); }
  }

  async function refreshPurchaseOrders() {
    try { setPurchaseOrdersError(""); setPurchaseOrders(await getPurchaseOrders()); }
    catch (error) { setPurchaseOrdersError(error instanceof Error ? error.message : "Unable to load purchase orders"); }
    finally { setLoadingPurchaseOrders(false); }
  }

  async function refreshCategories() {
    try {
      setCategoriesError("");
      setCategories(await getCategories());
    } catch (error) {
      console.error("Unable to load categories:", error);
      setCategoriesError("Unable to load categories. Please try again.");
    } finally {
      setLoadingCategories(false);
    }
  }

  function openCategoryForm(category: Category | null = null) {
    setEditingCategory(category);
    setCategoryName(category?.name ?? "");
    setCategoryDescription(category?.description ?? "");
    setCategoryFormError("");
    setShowCategoryForm(true);
  }

  async function handleSaveCategory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingCategory) return;
    const name = categoryName.trim();
    if (!name) {
      setCategoryFormError("Category name is required.");
      return;
    }
    if (name.length > 100) {
      setCategoryFormError("Category name must be 100 characters or fewer.");
      return;
    }
    const input: CategoryInput = { name, description: categoryDescription.trim() || null };
    try {
      setSavingCategory(true);
      setCategoryFormError("");
      const saved = editingCategory
        ? await updateCategory(editingCategory.id, input)
        : await createCategory(input);
      setCategories((previous) => editingCategory
        ? previous.map((category) => category.id === saved.id ? saved : category).sort((a, b) => a.name.localeCompare(b.name))
        : [...previous, saved].sort((a, b) => a.name.localeCompare(b.name)));
      if (editingCategory) await refreshProducts();
      setShowCategoryForm(false);
      showToast("success", `“${saved.name}” was ${editingCategory ? "updated" : "created"}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong";
      setCategoryFormError(message);
      showToast("error", message);
    } finally {
      setSavingCategory(false);
    }
  }

  async function handleConfirmDeleteCategory() {
    if (!categoryToDelete || deletingCategory) return;
    try {
      setDeletingCategory(true);
      setCategoryDeleteError("");
      await deleteCategory(categoryToDelete.id);
      setCategories((previous) => previous.filter((category) => category.id !== categoryToDelete.id));
      setCategoryToDelete(null);
      showToast("success", `“${categoryToDelete.name}” was deleted.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong";
      setCategoryDeleteError(message);
      showToast("error", message);
    } finally {
      setDeletingCategory(false);
    }
  }

  function openStockMovement(type: StockMovementInput["type"] = "IN", row?: InventoryRow) {
    setMovementType(type);
    setMovementProductId(row?.productId ?? products[0]?.id ?? "");
    setMovementWarehouseId(row?.warehouseId ?? warehouses[0]?.id ?? "");
    setMovementQuantity(""); setMovementUnitCost(""); setAdjustmentQuantity(""); setMovementReference("");
    setMovementNotes(""); setAdjustmentReason(""); setMovementFormError("");
    setShowMovementForm(true);
  }

  async function handleSaveMovement(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingMovement) return;
    if (!movementProductId || !movementWarehouseId) { setMovementFormError("Choose a product and warehouse."); return; }
    const quantity = Number(movementQuantity);
    const newQuantity = Number(adjustmentQuantity);
    const unitCost = movementUnitCost.trim() ? Number(movementUnitCost) : undefined;
    if (movementType === "ADJUSTMENT") {
      if (!Number.isInteger(newQuantity) || newQuantity < 0 || !adjustmentReason.trim()) {
        setMovementFormError("Enter a valid new quantity and a reason for the adjustment."); return;
      }
    } else if (!Number.isInteger(quantity) || quantity <= 0) {
      setMovementFormError("Quantity must be a whole number greater than zero."); return;
    }
    if (unitCost !== undefined && (!Number.isFinite(unitCost) || unitCost < 0)) { setMovementFormError("Unit cost must be zero or more, or left empty."); return; }
    try {
      setSavingMovement(true); setMovementFormError("");
      await recordStockMovement({
        type: movementType, productId: movementProductId, warehouseId: movementWarehouseId,
        ...(movementType === "ADJUSTMENT" ? { newQuantity, reason: adjustmentReason.trim() } : { quantity }),
        ...(movementType === "IN" && unitCost !== undefined ? { unitCost } : {}),
        reference: movementReference.trim(), notes: movementNotes.trim(),
      });
      setShowMovementForm(false);
      await refreshPhase4Data();
      showToast("success", movementType === "IN" ? "Stock received and recorded." : movementType === "OUT" ? "Stock removal recorded." : "Stock adjustment recorded.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save stock movement.";
      setMovementFormError(message); showToast("error", message);
    } finally { setSavingMovement(false); }
  }

  function openWarehouseForm(warehouse: Warehouse | null = null) {
    setEditingWarehouse(warehouse); setWarehouseName(warehouse?.name ?? "");
    setWarehouseLocation(warehouse?.location ?? ""); setWarehouseFormError(""); setShowWarehouseForm(true);
  }

  async function handleSaveWarehouse(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = warehouseName.trim();
    if (!name) { setWarehouseFormError("Warehouse name is required."); return; }
    try {
      setSavingWarehouse(true); setWarehouseFormError("");
      if (editingWarehouse) await updateWarehouse(editingWarehouse.id, { name, location: warehouseLocation.trim() || null });
      else await createWarehouse({ name, location: warehouseLocation.trim() || null });
      setShowWarehouseForm(false); await refreshPhase4Data();
      showToast("success", `Warehouse “${name}” ${editingWarehouse ? "updated" : "created"}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save warehouse.";
      setWarehouseFormError(message); showToast("error", message);
    } finally { setSavingWarehouse(false); }
  }

  async function handleConfirmDeleteWarehouse() {
    if (!warehouseToDelete || deletingWarehouse) return;
    try {
      setDeletingWarehouse(true); setWarehouseDeleteError("");
      await deleteWarehouse(warehouseToDelete.id);
      setWarehouseToDelete(null); await refreshPhase4Data();
      showToast("success", `Warehouse “${warehouseToDelete.name}” deleted.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not delete warehouse.";
      setWarehouseDeleteError(message); showToast("error", message);
    } finally { setDeletingWarehouse(false); }
  }

  function openSupplierForm(supplier: Supplier | null = null) {
    setEditingSupplier(supplier);
    setSupplierForm({ companyName: supplier?.companyName ?? "", contactPerson: supplier?.contactPerson ?? "", email: supplier?.email ?? "", phone: supplier?.phone ?? "", address: supplier?.address ?? "", notes: supplier?.notes ?? "" });
    setSupplierFormError(""); setShowSupplierForm(true);
  }

  async function handleSaveSupplier(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const companyName = supplierForm.companyName.trim();
    if (!companyName) { setSupplierFormError("Company name is required."); return; }
    const input: SupplierInput = {
      companyName, contactPerson: supplierForm.contactPerson?.trim() || null,
      email: supplierForm.email?.trim() || null, phone: supplierForm.phone?.trim() || null,
      address: supplierForm.address?.trim() || null, notes: supplierForm.notes?.trim() || null,
    };
    try {
      setSavingSupplier(true); setSupplierFormError("");
      const saved = editingSupplier ? await updateSupplier(editingSupplier.id, input) : await createSupplier(input);
      setShowSupplierForm(false); await refreshSuppliers();
      if (editingSupplier && selectedSupplierId === editingSupplier.id) setSupplierDetail(await getSupplier(editingSupplier.id));
      showToast("success", `Supplier “${saved.companyName}” ${editingSupplier ? "updated" : "created"}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save supplier.";
      setSupplierFormError(message); showToast("error", message);
    } finally { setSavingSupplier(false); }
  }

  async function handleConfirmDeleteSupplier() {
    if (!supplierToDelete || deletingSupplier) return;
    try {
      setDeletingSupplier(true); setSupplierDeleteError("");
      await deleteSupplier(supplierToDelete.id);
      if (selectedSupplierId === supplierToDelete.id) setSelectedSupplierId(null);
      setSupplierToDelete(null); await refreshSuppliers();
      showToast("success", `Supplier “${supplierToDelete.companyName}” deleted.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not delete supplier.";
      setSupplierDeleteError(message); showToast("error", message);
    } finally { setDeletingSupplier(false); }
  }

  function openPurchaseOrderForm() {
    setPurchaseOrderForm({ supplierId: suppliers[0]?.id ?? "", expectedDeliveryAt: "", notes: "" });
    setPurchaseOrderLines([{ key: crypto.randomUUID(), productId: "", quantity: "1", unitCost: "" }]);
    setPurchaseOrderFormError(""); setShowPurchaseOrderForm(true);
  }

  function updatePurchaseOrderLine(key: string, field: "productId" | "quantity" | "unitCost", value: string) {
    setPurchaseOrderLines((current) => current.map((line) => {
      if (line.key !== key) return line;
      if (field === "productId") return { ...line, productId: value, unitCost: products.find((product) => product.id === value)?.costPrice ?? line.unitCost };
      return { ...line, [field]: value };
    }));
  }

  async function handleCreatePurchaseOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const lines = purchaseOrderLines.map((line) => ({ productId: line.productId, quantity: Number(line.quantity), unitCost: Number(line.unitCost) }));
    if (!purchaseOrderForm.supplierId || lines.length === 0 || lines.some((line) => !line.productId || !Number.isInteger(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.unitCost) || line.unitCost < 0)) {
      setPurchaseOrderFormError("Select a supplier and enter a product, positive whole quantity, and non-negative unit cost for each line."); return;
    }
    if (new Set(lines.map((line) => line.productId)).size !== lines.length) { setPurchaseOrderFormError("Each product can appear once per purchase order. Combine its quantities on one line."); return; }
    const input: PurchaseOrderInput = { supplierId: purchaseOrderForm.supplierId, expectedDeliveryAt: purchaseOrderForm.expectedDeliveryAt || null, notes: purchaseOrderForm.notes.trim() || null, items: lines };
    try {
      setSavingPurchaseOrder(true); setPurchaseOrderFormError("");
      const created = await createPurchaseOrder(input);
      setShowPurchaseOrderForm(false); await refreshPurchaseOrders();
      setSelectedPurchaseOrderId(created.id); setActive("Orders");
      showToast("success", `Purchase order ${created.orderNumber} created as Draft.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not create purchase order.";
      setPurchaseOrderFormError(message); showToast("error", message);
    } finally { setSavingPurchaseOrder(false); }
  }

  async function handleOrderStatus(status: string) {
    if (!purchaseOrderDetail || updatingOrderStatus) return;
    try {
      setUpdatingOrderStatus(true);
      await updatePurchaseOrderStatus(purchaseOrderDetail.id, status);
      setPurchaseOrderDetail(await getPurchaseOrder(purchaseOrderDetail.id)); await refreshPurchaseOrders();
      showToast("success", `Order status updated to ${status}.`);
    } catch (error) { showToast("error", error instanceof Error ? error.message : "Could not update order status."); }
    finally { setUpdatingOrderStatus(false); }
  }

  function openReceivePurchaseOrder() {
    if (!purchaseOrderDetail) return;
    setReceiveWarehouseId(warehouses[0]?.id ?? "");
    setReceiveLines(purchaseOrderDetail.items.filter((item) => item.quantity > item.receivedQuantity).map((item) => ({
      itemId: item.id, productName: item.productName, outstanding: item.quantity - item.receivedQuantity,
      quantity: String(item.quantity - item.receivedQuantity),
    })));
    setReceiveReference(""); setReceiveNotes(""); setReceiveFormError(""); setShowReceiveForm(true);
  }

  async function handleReceivePurchaseOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!purchaseOrderDetail || !receiveWarehouseId) { setReceiveFormError("Choose a destination warehouse."); return; }
    const items = receiveLines.map((line) => ({ itemId: line.itemId, quantity: Number(line.quantity) })).filter((line) => line.quantity > 0);
    if (!items.length || items.some((line) => !Number.isInteger(line.quantity))) { setReceiveFormError("Enter at least one positive whole quantity to receive."); return; }
    if (items.some((line) => line.quantity > (receiveLines.find((entry) => entry.itemId === line.itemId)?.outstanding ?? 0))) { setReceiveFormError("A quantity exceeds the outstanding amount."); return; }
    const input: PurchaseOrderReceiptInput = { warehouseId: receiveWarehouseId, items, reference: receiveReference.trim() || null, notes: receiveNotes.trim() || null };
    try {
      setSavingReceipt(true); setReceiveFormError("");
      await receivePurchaseOrder(purchaseOrderDetail.id, input);
      setShowReceiveForm(false); setPurchaseOrderDetail(await getPurchaseOrder(purchaseOrderDetail.id));
      await Promise.all([refreshPurchaseOrders(), refreshPhase4Data()]);
      showToast("success", "Receipt recorded. Inventory and stock movement history were updated.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not receive this purchase order.";
      setReceiveFormError(message); showToast("error", message);
    } finally { setSavingReceipt(false); }
  }

  // Re-reads the product list from the database (used after edit / delete).
  async function refreshProducts() {
    try {
      setProducts(await getProducts());
    } catch (error) {
      console.error("Unable to refresh products:", error);
    }
  }

  async function handleLoadDemoProducts() {
    if (!canManageCatalog || loadingDemoCatalog) return;
    if (!window.confirm(
      "Load the 8 NovaTech demo products (6 published for the storefront, 2 drafts) with 3 categories, 2 warehouses, and opening stock?\n\nExisting SKUs, categories, and warehouses will be skipped safely."
    )) return;

    setLoadingDemoCatalog(true);
    try {
      const result = await loadDemoCatalog(activeWorkspace);
      await Promise.all([refreshProducts(), refreshCategories(), refreshPhase4Data(), refreshWorkspace()]);
      setAnalyticsRefresh((value) => value + 1);
      showToast(result.storefrontWarning || result.imageWarning ? "error" : "success", formatDemoCatalogSummary(result));
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "Could not load demo products.");
    } finally {
      setLoadingDemoCatalog(false);
    }
  }

  // Shows the category name instead of the raw ID
  function categoryLabel(categoryId: string | null) {
    if (!categoryId) return "Unassigned";
    return categories.find((category) => category.id === categoryId)?.name ?? "Unknown category";
  }

  // ----- Add / Edit form handlers -----
  const emptyProductForm = {
    sku: "",
    name: "",
    description: "",
    price: "",
    costPrice: "",
    minStock: "10",
    categoryId: "",
  };

  function openAddProduct() {
    setEditingProduct(null);
    setNewProduct(emptyProductForm);
    setFormError("");
    setShowProductForm(true);
  }

  function openEditProduct(product: Product) {
    setEditingProduct(product);
    // Pre-fill the form with the product's current values
    setNewProduct({
      sku: product.sku,
      name: product.name,
      description: product.description ?? "",
      price: String(product.price),
      costPrice: product.costPrice ?? "",
      minStock: String(product.minStock),
      categoryId: product.categoryId ?? "",
    });
    setFormError("");
    setShowProductForm(true);
  }

  function closeProductForm() {
    // Don't allow closing while a save is in progress
    if (savingProduct) return;
    setShowProductForm(false);
    setEditingProduct(null);
    setFormError("");
    setNewProduct(emptyProductForm);
  }

  function updateNewProduct(field: keyof typeof emptyProductForm, value: string) {
    setNewProduct((previous) => ({ ...previous, [field]: value }));
  }

  async function handleSaveProduct(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    // Block double submissions (for example pressing Enter twice quickly)
    if (savingProduct) return;

    // Check the form BEFORE calling the API, so the user gets a clear message
    const sku = newProduct.sku.trim();
    const name = newProduct.name.trim();
    const price = Number(newProduct.price);
    const costPrice = newProduct.costPrice.trim() === "" ? null : Number(newProduct.costPrice);
    const minStock = Number(newProduct.minStock);

    if (!sku || !name) {
      setFormError("SKU and product name are required.");
      return;
    }
    if (newProduct.price.trim() === "" || !Number.isFinite(price) || price < 0) {
      setFormError("Enter a valid price (0 or more).");
      return;
    }
    if (costPrice !== null && (!Number.isFinite(costPrice) || costPrice < 0)) {
      setFormError("Cost price must be 0 or more, or left empty.");
      return;
    }
    if (newProduct.minStock.trim() === "" || !Number.isInteger(minStock) || minStock < 0) {
      setFormError("Minimum stock must be a whole number (0 or more).");
      return;
    }

    const input: ProductInput = {
      sku,
      name,
      description: newProduct.description.trim() || null,
      price,
      costPrice,
      minStock,
      categoryId: newProduct.categoryId || null,
    };

    const isEditing = editingProduct !== null;

    try {
      setSavingProduct(true);
      setFormError("");

      if (editingProduct) {
        const updated = await updateProduct(editingProduct.id, input);
        // Show the change immediately, then re-read from the database
        setProducts((previous) => previous.map((p) => (p.id === updated.id ? updated : p)));
        showToast("success", `"${updated.name}" was updated.`);
      } else {
        const created = await createProduct(input);
        // Show the new product at the top of the table right away
        setProducts((previous) => [created, ...previous]);
        showToast("success", `"${created.name}" was added.`);
      }

      setNewProduct(emptyProductForm);
      setEditingProduct(null);
      setShowProductForm(false);

      if (isEditing) refreshProducts();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong";
      setFormError(message);
      showToast("error", message);
    } finally {
      setSavingProduct(false);
    }
  }

  // ----- Delete handlers -----
  function openDeleteProduct(product: Product) {
    setDeleteError("");
    setProductToDelete(product);
  }

  function closeDeleteDialog() {
    // Don't allow closing while the delete is in progress
    if (deletingProduct) return;
    setProductToDelete(null);
    setDeleteError("");
  }

  async function handleConfirmDelete() {
    if (!productToDelete || deletingProduct) return;

    const target = productToDelete;

    try {
      setDeletingProduct(true);
      setDeleteError("");

      await deleteProduct(target.id);

      setProducts((previous) => previous.filter((p) => p.id !== target.id));
      setProductToDelete(null);
      showToast("success", `"${target.name}" was deleted.`);
      refreshProducts();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong";
      setDeleteError(message);
      showToast("error", message);
    } finally {
      setDeletingProduct(false);
    }
  }

  const filteredProducts = products.filter((product) =>
  (categoryFilter === "all" || (categoryFilter === "unassigned" ? !product.categoryId : product.categoryId === categoryFilter)) &&
  `${product.name} ${product.sku} ${categoryLabel(product.categoryId)}`
    .toLowerCase()
    .includes(search.toLowerCase())
);

  const filteredInventory = inventoryRows.filter((row) => {
    const matchesSearch = `${row.productName} ${row.sku} ${row.categoryName} ${row.warehouseName}`.toLowerCase().includes(search.toLowerCase());
    const matchesCategory = categoryFilter === "all" || (categoryFilter === "unassigned" ? row.categoryId === null : row.categoryId === categoryFilter);
    const matchesWarehouse = warehouseFilter === "all" || row.warehouseId === warehouseFilter;
    const matchesStatus = stockFilter === "all" || (stockFilter === "low" ? row.quantity <= row.minStock : stockFilter === "out" ? row.quantity === 0 : row.quantity > row.minStock);
    return matchesSearch && matchesCategory && matchesWarehouse && matchesStatus;
  }).sort((a, b) => inventorySort === "quantity" ? a.quantity - b.quantity
    : inventorySort === "updated" ? new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime()
    : a.productName.localeCompare(b.productName) || a.warehouseName.localeCompare(b.warehouseName));
  const inventoryPageSize = 12;
  const inventoryPageCount = Math.max(1, Math.ceil(filteredInventory.length / inventoryPageSize));
  const visibleInventory = filteredInventory.slice((Math.min(inventoryPage, inventoryPageCount) - 1) * inventoryPageSize, Math.min(inventoryPage, inventoryPageCount) * inventoryPageSize);
  const lowStockRows = inventoryRows.filter((row) => row.quantity <= row.minStock);
  const dashboardMovements = (analytics?.recentMovements ?? []).map((movement) => ({
    ...movement, name: movement.productName, color: movement.quantity >= 0 ? "green" : "red",
    time: `${movement.warehouseName} · ${new Date(movement.createdAt).toLocaleString()}`,
    qty: `${movement.quantity > 0 ? "+" : ""}${movement.quantity}`, rowKey: movement.id,
  }));
  const stockHealthTotal = analytics ? analytics.distributions.stockHealth.lowStock + analytics.distributions.stockHealth.healthy + analytics.distributions.stockHealth.outOfStock : 0;

  const navigation = [
    { section: "WORKSPACE", items: ["Overview", "Products", "Inventory", "Warehouses", "Stock Movements", "Low Stock Alerts"] },
    { section: "STOREFRONT", items: ["Storefront"] },
    { section: "MANAGEMENT", items: ["Categories", "Suppliers", "Orders", "Customer Orders", "Reports", "Notifications", "Audit Logs"] },
    { section: "ACCOUNT", items: ["Team", "Workspace Settings", "Notification Preferences", "Profile"] },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">S</div>
          <span>stockify<span className="brand-dot">.</span></span>
        </div>

        <label className="workspace workspace-select"><span className="workspace-avatar">{(activeWorkspace?.name ?? "S").slice(0, 1).toUpperCase()}</span><span className="workspace-label"><strong>{activeWorkspace?.name}</strong><small>{activeWorkspace?.role} workspace</small></span><select aria-label="Current workspace" value={activeWorkspace?.id ?? ""} onChange={(event) => selectWorkspace(event.target.value)}>{workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}</select><span className="workspace-arrow">⌄</span></label>

        <nav>
          {navigation.map((group) => (
            <div className="nav-group" key={group.section}>
              <p className="nav-heading">{group.section}</p>
              {group.items.map((item) => (
                <button
                  key={item}
                  className={`nav-item ${active === item ? "active" : ""}`}
                  onClick={() => setActive(item)}
                >
                  <span className="nav-symbol">
                    {({ Overview: "◫", Products: "▦", Inventory: "▤", Warehouses: "⇄", "Stock Movements": "↕", "Low Stock Alerts": "!", Storefront: "▣", Categories: "◈", Suppliers: "♙", Orders: "▣", "Customer Orders": "▣", Reports: "▥", Notifications: "♧", "Audit Logs": "≡", Team: "♙", "Workspace Settings": "⚙", "Notification Preferences": "⚙", Profile: "●" } as Record<string, string>)[item]}
                  </span>
                  {item}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <button className="nav-item" onClick={() => setActive("Settings")}>
            <span className="nav-symbol">⚙</span> Settings
          </button>
          <div className="profile">
            <div className="profile-avatar">YH</div>
            <div className="profile-info">
              <strong>Admin User</strong>
              <small>Administrator</small>
            </div>
            <span>•••</span>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <span>/</span> <strong>{active}</strong>
          </div>
          <div className="topbar-actions">
            <div className="search-box">
              <span>⌕</span>
              <input
                placeholder="Search anything..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <kbd>⌘ K</kbd>
            </div>
            <NotificationCenter onNavigate={(destination) => setActive(destination)} />
            <button className="top-account" onClick={() => setActive("Profile")} title={user?.email ?? "Profile"}><span className="top-avatar">{String(user?.user_metadata?.full_name ?? user?.email ?? "S").slice(0, 1).toUpperCase()}</span><span>{user?.user_metadata?.full_name || user?.email}</span></button>
            <button className="secondary-button signout-button" onClick={() => void signOut().catch((error) => showToast("error", error instanceof Error ? error.message : "Sign out failed"))}>Sign out</button>
          </div>
        </header>

        <div className="dashboard-content">
          {active === "Storefront" ? <StorefrontManagementPage key={activeWorkspace?.id ?? "none"} /> : active === "Customer Orders" ? <CustomerOrdersPage key={activeWorkspace?.id ?? "none"} /> : active === "Profile" ? <ProfilePage /> : active === "Workspace Settings" ? <WorkspaceSettingsPage /> : active === "Team" ? <TeamManagementPage /> : active === "Notification Preferences" ? <NotificationPreferencesPage /> : active === "Audit Logs" ? <AuditLogsPage /> : active === "Notifications" ? <NotificationCenter variant="page" onNavigate={(destination) => setActive(destination)} /> : active === "Categories" ? (
            <section className="panel products-panel">
              <div className="panel-header">
                <div>
                  <h2>Categories</h2>
                  <p>Organize products into categories</p>
                </div>
                <button className="primary-button" onClick={() => openCategoryForm()}>+ Add Category</button>
              </div>
              <div className="category-summary">{categories.length} {categories.length === 1 ? "category" : "categories"}</div>
              <div className="table-wrapper">
                <table>
                  <thead><tr><th>CATEGORY</th><th>DESCRIPTION</th><th>PRODUCTS</th><th>CREATED</th><th>ACTIONS</th></tr></thead>
                  <tbody>
                    {loadingCategories ? <tr><td colSpan={5}>Loading categories...</td></tr> : categoriesError ? (
                      <tr><td colSpan={5}><span className="form-error">{categoriesError}</span> <button className="text-button" onClick={refreshCategories}>Try again</button></td></tr>
                    ) : categories.filter((category) => `${category.name} ${category.description ?? ""}`.toLowerCase().includes(search.toLowerCase())).length === 0 ? (
                      <tr><td colSpan={5}>{categories.length === 0 ? "No categories yet. Add one to organize your products." : "No categories match your search."}</td></tr>
                    ) : categories.filter((category) => `${category.name} ${category.description ?? ""}`.toLowerCase().includes(search.toLowerCase())).map((category) => (
                      <tr key={category.id}>
                        <td><strong>{category.name}</strong></td>
                        <td>{category.description || "—"}</td>
                        <td>{category.productCount} {category.productCount === 1 ? "product" : "products"}</td>
                        <td>{new Date(category.createdAt).toLocaleDateString()}</td>
                        <td><div className="row-actions">
                          <button className="row-button" onClick={() => openCategoryForm(category)}>Edit</button>
                          <button className="row-button danger" onClick={() => { setCategoryDeleteError(""); setCategoryToDelete(category); }}>Delete</button>
                        </div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : active === "Inventory" ? (
            <section className="panel products-panel">
              <div className="panel-header">
                <div><h2>Inventory</h2><p>Track stock levels across all warehouses</p></div>
                <div className="row-actions">
                  <button className="primary-button" onClick={() => openStockMovement("IN")}>+ Stock In</button>
                  <button className="secondary-button" onClick={() => openStockMovement("OUT")}>Stock Out</button>
                  <button className="secondary-button" onClick={() => openStockMovement("ADJUSTMENT")}>Adjust Stock</button>
                </div>
              </div>
              <div className="inventory-filters">
                <label>Category<select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setInventoryPage(1); }}><option value="all">All categories</option><option value="unassigned">Unassigned</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
                <label>Warehouse<select value={warehouseFilter} onChange={(event) => { setWarehouseFilter(event.target.value); setInventoryPage(1); }}><option value="all">All warehouses</option>{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></label>
                <label>Status<select value={stockFilter} onChange={(event) => { setStockFilter(event.target.value); setInventoryPage(1); }}><option value="all">All statuses</option><option value="low">Low stock</option><option value="out">Out of stock</option><option value="healthy">Healthy</option></select></label>
                <label>Sort by<select value={inventorySort} onChange={(event) => setInventorySort(event.target.value)}><option value="product">Product name</option><option value="quantity">Lowest quantity</option><option value="updated">Recently updated</option></select></label>
              </div>
              <div className="table-wrapper"><table>
                <thead><tr><th>PRODUCT</th><th>SKU</th><th>CATEGORY</th><th>WAREHOUSE</th><th>AVAILABLE</th><th>MINIMUM</th><th>STATUS</th><th>UPDATED</th><th>ACTIONS</th></tr></thead>
                <tbody>{loadingInventory ? <tr><td colSpan={9}>Loading inventory...</td></tr> : inventoryError ? <tr><td colSpan={9}><span className="form-error">{inventoryError}</span> <button className="text-button" onClick={refreshPhase4Data}>Try again</button></td></tr> : visibleInventory.length === 0 ? <tr><td colSpan={9}>No inventory rows match these filters.</td></tr> : visibleInventory.map((row) => (
                  <tr key={row.id}><td><strong>{row.productName}</strong></td><td>{row.sku}</td><td>{row.categoryName}</td><td>{row.warehouseName}</td><td>{row.quantity}</td><td>{row.minStock}</td><td><span className={`stock-badge ${row.quantity === 0 ? "out" : row.quantity <= row.minStock ? "low" : "healthy"}`}>{row.quantity === 0 ? "Out of stock" : row.quantity <= row.minStock ? "Low stock" : "Healthy"}</span></td><td>{row.updatedAt ? new Date(row.updatedAt).toLocaleDateString() : "Never"}</td><td><div className="row-actions"><button className="row-button" onClick={() => openStockMovement("IN", row)}>In</button><button className="row-button" onClick={() => openStockMovement("OUT", row)}>Out</button><button className="row-button" onClick={() => openStockMovement("ADJUSTMENT", row)}>Adjust</button></div></td></tr>
                ))}</tbody>
              </table></div>
              <div className="pagination"><span>{filteredInventory.length} inventory rows · Page {Math.min(inventoryPage, inventoryPageCount)} of {inventoryPageCount}</span><div className="row-actions"><button className="secondary-button" disabled={inventoryPage <= 1} onClick={() => setInventoryPage((page) => Math.max(1, page - 1))}>Previous</button><button className="secondary-button" disabled={inventoryPage >= inventoryPageCount} onClick={() => setInventoryPage((page) => Math.min(inventoryPageCount, page + 1))}>Next</button></div></div>
            </section>
          ) : active === "Warehouses" ? (
            <section className="panel products-panel">
              <div className="panel-header"><div><h2>Warehouses</h2><p>Manage storage locations and the stock held at each one</p></div><button className="primary-button" onClick={() => openWarehouseForm()}>+ Add Warehouse</button></div>
              <div className="table-wrapper"><table><thead><tr><th>WAREHOUSE</th><th>LOCATION</th><th>PRODUCTS</th><th>STOCK HELD</th><th>ACTIONS</th></tr></thead><tbody>
                {loadingWarehouses ? <tr><td colSpan={5}>Loading warehouses...</td></tr> : warehouseError ? <tr><td colSpan={5}><span className="form-error">{warehouseError}</span> <button className="text-button" onClick={refreshPhase4Data}>Try again</button></td></tr> : warehouses.filter((warehouse) => `${warehouse.name} ${warehouse.location ?? ""}`.toLowerCase().includes(search.toLowerCase())).length === 0 ? <tr><td colSpan={5}>No warehouses found.</td></tr> : warehouses.filter((warehouse) => `${warehouse.name} ${warehouse.location ?? ""}`.toLowerCase().includes(search.toLowerCase())).map((warehouse) => <tr key={warehouse.id}><td><strong>{warehouse.name}</strong></td><td>{warehouse.location || "—"}</td><td>{warehouse.productCount}</td><td>{warehouse.stockHeld} units</td><td><div className="row-actions"><button className="row-button" onClick={() => openWarehouseForm(warehouse)}>Edit</button><button className="row-button danger" onClick={() => { setWarehouseDeleteError(""); setWarehouseToDelete(warehouse); }}>Delete</button></div></td></tr>)}
              </tbody></table></div>
            </section>
          ) : active === "Stock Movements" ? (
            <section className="panel products-panel"><div className="panel-header"><div><h2>Stock Movement History</h2><p>Every stock-in, stock-out and adjustment</p></div><button className="primary-button" onClick={() => openStockMovement("IN")}>+ Record Movement</button></div><div className="table-wrapper"><table><thead><tr><th>DATE</th><th>PRODUCT</th><th>SKU</th><th>TYPE</th><th>CHANGE</th><th>DETAILS</th></tr></thead><tbody>
              {loadingMovements ? <tr><td colSpan={6}>Loading stock history...</td></tr> : movementError ? <tr><td colSpan={6}><span className="form-error">{movementError}</span> <button className="text-button" onClick={refreshPhase4Data}>Try again</button></td></tr> : movementHistory.filter((movement) => `${movement.productName} ${movement.sku} ${movement.type} ${movement.note ?? ""}`.toLowerCase().includes(search.toLowerCase())).length === 0 ? <tr><td colSpan={6}>No stock movements recorded.</td></tr> : movementHistory.filter((movement) => `${movement.productName} ${movement.sku} ${movement.type} ${movement.note ?? ""}`.toLowerCase().includes(search.toLowerCase())).map((movement) => <tr key={movement.id}><td>{new Date(movement.createdAt).toLocaleString()}</td><td><strong>{movement.productName}</strong></td><td>{movement.sku}</td><td>{movement.type}</td><td className={movement.quantity >= 0 ? "quantity-positive" : "quantity-negative"}>{movement.quantity > 0 ? "+" : ""}{movement.quantity}</td><td className="movement-note">{movement.note || "—"}</td></tr>)}
            </tbody></table></div></section>
          ) : active === "Low Stock Alerts" ? (
            <section className="panel products-panel"><div className="panel-header"><div><h2>Low Stock Alerts</h2><p>{lowStockRows.length} product and warehouse combinations at or below minimum</p></div><button className="text-button" onClick={() => setActive("Inventory")}>View inventory →</button></div><div className="table-wrapper"><table><thead><tr><th>PRODUCT</th><th>SKU</th><th>CATEGORY</th><th>WAREHOUSE</th><th>CURRENT</th><th>MINIMUM</th><th>ACTION</th></tr></thead><tbody>
              {loadingInventory ? <tr><td colSpan={7}>Checking stock levels...</td></tr> : inventoryError ? <tr><td colSpan={7}>{inventoryError}</td></tr> : lowStockRows.filter((row) => `${row.productName} ${row.sku} ${row.warehouseName}`.toLowerCase().includes(search.toLowerCase())).length === 0 ? <tr><td colSpan={7}>No low-stock items. All tracked stock is above its minimum.</td></tr> : lowStockRows.filter((row) => `${row.productName} ${row.sku} ${row.warehouseName}`.toLowerCase().includes(search.toLowerCase())).map((row) => <tr key={row.id}><td><strong>{row.productName}</strong></td><td>{row.sku}</td><td>{row.categoryName}</td><td>{row.warehouseName}</td><td>{row.quantity}</td><td>{row.minStock}</td><td><button className="row-button" onClick={() => openStockMovement("IN", row)}>Receive stock</button></td></tr>)}
            </tbody></table></div></section>
          ) : active === "Suppliers" ? (
            selectedSupplierId ? (
              <section className="panel products-panel">
                {loadingSupplierDetail || !supplierDetail ? <p className="analytics-empty">Loading supplier details...</p> : <>
                  <div className="panel-header"><div><button className="text-button" onClick={() => setSelectedSupplierId(null)}>← All suppliers</button><h2>{supplierDetail.supplier.companyName}</h2><p>{supplierDetail.supplier.contactPerson || "Supplier details"}</p></div><button className="secondary-button" onClick={() => openSupplierForm(supplierDetail.supplier)}>Edit Supplier</button></div>
                  <div className="supplier-detail-grid">
                    <div className="panel supplier-info-card"><h3>Contact information</h3><p><strong>Email</strong>{supplierDetail.supplier.email || "—"}</p><p><strong>Phone</strong>{supplierDetail.supplier.phone || "—"}</p><p><strong>Address</strong>{supplierDetail.supplier.address || "—"}</p><p><strong>Notes</strong>{supplierDetail.supplier.notes || "—"}</p></div>
                    <div className="panel supplier-info-card"><h3>Purchasing summary</h3><p><strong>Purchase orders</strong>{supplierDetail.purchaseOrderCount}</p><p><strong>Order value</strong>{formatCurrency(supplierDetail.purchasingValue)}</p><small>Value totals all orders except cancelled orders. Product links are available through order history; products do not have a direct supplier relation in the current schema.</small></div>
                  </div>
                  <div className="panel-header supplier-history-heading"><div><h2>Purchase order history</h2><p>Products and received quantities are available in each order.</p></div></div>
                  <div className="table-wrapper"><table><thead><tr><th>ORDER</th><th>STATUS</th><th>ITEMS</th><th>VALUE</th><th>CREATED</th><th></th></tr></thead><tbody>
                    {supplierDetail.purchaseOrders.length === 0 ? <tr><td colSpan={6}>No purchase orders for this supplier.</td></tr> : supplierDetail.purchaseOrders.map((order) => <tr key={order.id}><td><strong>{order.orderNumber}</strong></td><td><span className={`order-status ${order.status.toLowerCase().replaceAll(" ", "-")}`}>{order.status}</span></td><td>{order.items.length}</td><td>{formatCurrency(order.totalValue)}</td><td>{new Date(order.createdAt).toLocaleDateString()}</td><td><button className="row-button" onClick={() => { setSelectedPurchaseOrderId(order.id); setActive("Orders"); }}>View order</button></td></tr>)}
                  </tbody></table></div>
                </>}
              </section>
            ) : <section className="panel products-panel">
              <div className="panel-header"><div><h2>Suppliers</h2><p>Manage supplier contacts and purchasing history</p></div><button className="primary-button" onClick={() => openSupplierForm()}>+ Add Supplier</button></div>
              <div className="table-wrapper"><table><thead><tr><th>COMPANY</th><th>CONTACT</th><th>EMAIL</th><th>PHONE</th><th>ORDERS</th><th>PURCHASING VALUE</th><th>ACTIONS</th></tr></thead><tbody>
                {loadingSuppliers ? <tr><td colSpan={7}>Loading suppliers...</td></tr> : suppliersError ? <tr><td colSpan={7}><span className="form-error">{suppliersError}</span> <button className="text-button" onClick={refreshSuppliers}>Try again</button></td></tr> : suppliers.filter((supplier) => `${supplier.companyName} ${supplier.contactPerson ?? ""} ${supplier.email ?? ""}`.toLowerCase().includes(search.toLowerCase())).length === 0 ? <tr><td colSpan={7}>{suppliers.length ? "No suppliers match your search." : "No suppliers yet. Add a supplier to start purchasing."}</td></tr> : suppliers.filter((supplier) => `${supplier.companyName} ${supplier.contactPerson ?? ""} ${supplier.email ?? ""}`.toLowerCase().includes(search.toLowerCase())).map((supplier) => <tr key={supplier.id}><td><strong>{supplier.companyName}</strong></td><td>{supplier.contactPerson || "—"}</td><td>{supplier.email || "—"}</td><td>{supplier.phone || "—"}</td><td>{supplier.purchaseOrderCount}</td><td>{formatCurrency(supplier.purchasingValue)}</td><td><div className="row-actions"><button className="row-button" onClick={() => setSelectedSupplierId(supplier.id)}>Details</button><button className="row-button" onClick={() => openSupplierForm(supplier)}>Edit</button><button className="row-button danger" onClick={() => { setSupplierDeleteError(""); setSupplierToDelete(supplier); }}>Delete</button></div></td></tr>)}
              </tbody></table></div>
            </section>
          ) : active === "Orders" ? (
            selectedPurchaseOrderId ? (
              <section className="panel products-panel">
                {loadingPurchaseOrderDetail || !purchaseOrderDetail ? <p className="analytics-empty">Loading purchase order...</p> : <>
                  <div className="panel-header"><div><button className="text-button" onClick={() => setSelectedPurchaseOrderId(null)}>← All purchase orders</button><h2>{purchaseOrderDetail.orderNumber}</h2><p>{purchaseOrderDetail.supplier?.companyName ?? "Supplier unavailable"} · Created {new Date(purchaseOrderDetail.createdAt).toLocaleDateString()}</p></div><div className="order-action-buttons"><span className={`order-status ${purchaseOrderDetail.status.toLowerCase().replaceAll(" ", "-")}`}>{purchaseOrderDetail.status}</span>
                    {purchaseOrderDetail.status === "Draft" && <button className="primary-button" disabled={updatingOrderStatus} onClick={() => handleOrderStatus("Pending")}>Submit for approval</button>}
                    {purchaseOrderDetail.status === "Pending" && <><button className="secondary-button" disabled={updatingOrderStatus} onClick={() => handleOrderStatus("Draft")}>Return to Draft</button><button className="primary-button" disabled={updatingOrderStatus} onClick={() => handleOrderStatus("Approved")}>Approve</button><button className="danger-button" disabled={updatingOrderStatus} onClick={() => handleOrderStatus("Cancelled")}>Cancel Order</button></>}
                    {purchaseOrderDetail.status === "Approved" && <><button className="primary-button" onClick={openReceivePurchaseOrder}>Receive Stock</button><button className="danger-button" disabled={updatingOrderStatus} onClick={() => handleOrderStatus("Cancelled")}>Cancel Order</button></>}
                    {purchaseOrderDetail.status === "Partially Received" && <button className="primary-button" onClick={openReceivePurchaseOrder}>Receive More Stock</button>}
                  </div></div>
                  <div className="order-summary-grid"><div><span>Supplier</span><strong>{purchaseOrderDetail.supplier?.companyName ?? "—"}</strong></div><div><span>Order total</span><strong>{formatCurrency(purchaseOrderDetail.totalValue)}</strong></div><div><span>Expected delivery</span><strong>{purchaseOrderDetail.expectedDeliveryAt ? new Date(purchaseOrderDetail.expectedDeliveryAt).toLocaleDateString() : "—"}</strong></div><div><span>Notes</span><strong>{purchaseOrderDetail.notes || "—"}</strong></div></div>
                  <div className="table-wrapper"><table><thead><tr><th>PRODUCT</th><th>SKU</th><th>ORDERED</th><th>RECEIVED</th><th>OUTSTANDING</th><th>UNIT COST</th><th>LINE TOTAL</th></tr></thead><tbody>
                    {purchaseOrderDetail.items.map((item) => <tr key={item.id}><td><strong>{item.productName}</strong></td><td>{item.sku}</td><td>{item.quantity}</td><td>{item.receivedQuantity}</td><td>{item.quantity - item.receivedQuantity}</td><td>{formatCurrency(Number(item.unitCost))}</td><td>{formatCurrency(item.lineTotal)}</td></tr>)}
                  </tbody></table></div>
                  <div className="panel-header receipt-history-heading"><div><h2>Receipt history</h2><p>Warehouse and quantities recorded for each delivery</p></div></div>
                  {purchaseOrderDetail.receipts.length === 0 ? <p className="analytics-empty">No deliveries received yet.</p> : purchaseOrderDetail.receipts.map((receipt) => <div className="receipt-card" key={receipt.id}><div><strong>{receipt.warehouseName}</strong><small>{new Date(receipt.createdAt).toLocaleString()} {receipt.reference ? `· Ref ${receipt.reference}` : ""}</small></div><ul>{receipt.items.map((item) => <li key={item.id}>{item.productName}: {item.quantity} received</li>)}</ul>{receipt.notes && <p>{receipt.notes}</p>}</div>)}
                </>}
              </section>
            ) : <section className="panel products-panel">
              <div className="panel-header"><div><h2>Purchase Orders</h2><p>Create orders, track approvals and receive deliveries</p></div><button className="primary-button" onClick={openPurchaseOrderForm}>+ Create Purchase Order</button></div>
              <div className="table-wrapper"><table><thead><tr><th>ORDER</th><th>SUPPLIER</th><th>STATUS</th><th>PRODUCTS</th><th>ORDER VALUE</th><th>EXPECTED DELIVERY</th><th>CREATED</th><th></th></tr></thead><tbody>
                {loadingPurchaseOrders ? <tr><td colSpan={8}>Loading purchase orders...</td></tr> : purchaseOrdersError ? <tr><td colSpan={8}><span className="form-error">{purchaseOrdersError}</span> <button className="text-button" onClick={refreshPurchaseOrders}>Try again</button></td></tr> : purchaseOrders.filter((order) => `${order.orderNumber} ${order.supplierName} ${order.status}`.toLowerCase().includes(search.toLowerCase())).length === 0 ? <tr><td colSpan={8}>{purchaseOrders.length ? "No orders match your search." : "No purchase orders yet."}</td></tr> : purchaseOrders.filter((order) => `${order.orderNumber} ${order.supplierName} ${order.status}`.toLowerCase().includes(search.toLowerCase())).map((order) => <tr key={order.id}><td><strong>{order.orderNumber}</strong></td><td>{order.supplierName}</td><td><span className={`order-status ${order.status.toLowerCase().replaceAll(" ", "-")}`}>{order.status}</span></td><td>{order.itemCount}</td><td>{formatCurrency(order.totalValue)}</td><td>{order.expectedDeliveryAt ? new Date(order.expectedDeliveryAt).toLocaleDateString() : "—"}</td><td>{new Date(order.createdAt).toLocaleDateString()}</td><td><button className="row-button" onClick={() => setSelectedPurchaseOrderId(order.id)}>Details</button></td></tr>)}
              </tbody></table></div>
            </section>
          ) : active === "Products" ? (
  <section className="panel products-panel">
    <div className="panel-header">
      <div>
        <h2>All Products</h2>
        <p>Manage and monitor all your products</p>
      </div>
      <div className="products-toolbar">
  <label className="category-filter"><span>Category</span><select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
    <option value="all">All categories</option>
    <option value="unassigned">Unassigned</option>
    {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
  </select></label>
  <strong>
    {products.length} {products.length === 1 ? "product" : "products"}
  </strong>

  {canManageCatalog && (
    <button
      type="button"
      className="secondary-button"
      onClick={() => void handleLoadDemoProducts()}
      disabled={loadingDemoCatalog}
    >
      {loadingDemoCatalog ? "Loading demo…" : "Load demo products"}
    </button>
  )}

  <button
    className="primary-button"
    onClick={openAddProduct}
  >
    + Add Product
  </button>
</div>
    </div>

    <div className="table-wrapper">
      <table>
        <thead>
          <tr>
            <th>PRODUCT</th>
            <th>SKU</th>
            <th>CATEGORY</th>
            <th>STOCK</th>
            <th>PRICE</th>
            <th>STATUS</th>
            <th>ACTIONS</th>
          </tr>
        </thead>

        <tbody>
          {loadingProducts ? (
            <tr>
              <td colSpan={7}>Loading products...</td>
            </tr>
          ) : productsError ? (
            <tr>
              <td colSpan={7}>{productsError}</td>
            </tr>
          ) : filteredProducts.length === 0 ? (
            <tr>
              <td colSpan={7}>No products found.</td>
            </tr>
          ) : (
            filteredProducts.map((product) => (
              <tr key={product.id}>
                <td><strong>{product.name}</strong></td>
                <td>{product.sku}</td>
                <td>{categoryLabel(product.categoryId)}</td>
                <td>Not recorded</td>
                <td>RM {Number(product.price).toFixed(2)}</td>
                <td>
                  <span className="product-status">Not recorded</span>
                </td>
                <td>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="row-button"
                      onClick={() => openEditProduct(product)}
                      aria-label={`Edit ${product.name}`}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="row-button danger"
                      onClick={() => openDeleteProduct(product)}
                      aria-label={`Delete ${product.name}`}
                    >
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  </section>
) : active === "Overview" ? (
<>

          <section className="page-heading">
            <div>
              <p className="eyebrow">{new Date().toLocaleDateString("en-MY", { weekday: "long", year: "numeric", month: "long", day: "numeric" }).toUpperCase()}</p>
              <h1>Good afternoon, Admin <span>✦</span></h1>
              <p className="subtitle">Here's what's happening with your inventory today.</p>
            </div>
            <button
              className="primary-button"
              onClick={() => {
                setActive("Products");
                openAddProduct();
              }}
            >
              + Add Product
            </button>
          </section>

          {analyticsError && <div className="analytics-error" role="alert">{analyticsError}<button className="text-button" onClick={() => setAnalyticsRefresh((value) => value + 1)}>Retry</button></div>}
          <section className="kpi-grid analytics-kpis">
            {loadingAnalytics || !analytics ? <>{Array.from({ length: 6 }, (_, index) => <div className="panel kpi-card kpi-skeleton" key={index}><span /><strong /><small /></div>)}</> : <>
              <Kpi title="Total Products" value={analytics.kpis.totalProducts.toLocaleString()} change="In catalog" icon="▦" />
              <Kpi title="Total Stock Quantity" value={analytics.kpis.totalStockQuantity.toLocaleString()} change="Across warehouses" icon="▤" />
              <Kpi title="Total Inventory Value" value={formatCurrency(analytics.kpis.totalInventoryValue)} change={analytics.kpis.unvaluedStockQuantity ? `${analytics.kpis.unvaluedStockQuantity.toLocaleString()} units without cost price` : "Using saved product cost"} icon="◈" />
              <Kpi title="Low Stock Items" value={analytics.kpis.lowStockItems.toLocaleString()} change="At or below minimum" icon="⚠" warning />
              <Kpi title="Out of Stock Items" value={analytics.kpis.outOfStockItems.toLocaleString()} change="By product and warehouse" icon="⦸" warning />
              <Kpi title="Total Warehouses" value={analytics.kpis.totalWarehouses.toLocaleString()} change="Active locations" icon="▤" />
            </>}
          </section>

          <section className="middle-grid">
            <div className="panel chart-panel">
              <div className="panel-header">
                <div>
                  <h2>Inventory Overview</h2>
                  <p>Actual stock received, removed, and net movement</p>
                </div>
                <select value={period} onChange={(e) => handlePeriodChange(e.target.value as AnalyticsRange)}>
                  <option value="7d">7 days</option>
                  <option value="30d">30 days</option>
                  <option value="3m">3 months</option>
                  <option value="12m">12 months</option>
                </select>
              </div>

              <div className="chart-summary">
                <strong>{analytics ? `${trendData.reduce((sum, point) => sum + point.netChange, 0) > 0 ? "+" : ""}${trendData.reduce((sum, point) => sum + point.netChange, 0).toLocaleString()} units` : "—"}</strong>
                <span>Net stock movement <small>for selected period</small></span>
              </div>

              {loadingAnalytics || loadingTrends ? <div className="chart-skeleton" /> : trendError ? <div className="empty-chart">{trendError} <button className="text-button" onClick={() => handlePeriodChange(period)}>Retry</button></div> : analyticsError ? <div className="empty-chart">Analytics could not be loaded.</div> : trendData.some((point) => point.stockIn || point.stockOut || point.adjustment) ? <TrendChart points={trendData} /> : <div className="empty-chart">No stock movements in this period.</div>}
            </div>

            <div className="panel alerts-panel">
              <div className="panel-header">
                <div>
                  <h2>Low Stock Alerts</h2>
                  <p>Items at or below their minimum level</p>
                </div>
                <span className="alert-count">{analytics?.kpis.lowStockItems ?? "—"}</span>
              </div>

              {(analytics?.lowStockAlerts ?? []).slice(0, 5).map((item) => (
                <button className="analytics-alert" key={`${item.productId}-${item.warehouseId ?? "none"}`} onClick={() => { setActive("Inventory"); setSearch(item.productName); setCategoryFilter("all"); setWarehouseFilter(item.warehouseId ?? "all"); setInventoryPage(1); }}>
                  <div className="product-placeholder">▦</div>
                  <div className="alert-details">
                    <strong>{item.productName}</strong>
                    <small>{item.sku} · {item.quantity} / {item.minStock} · {item.warehouseName}</small>
                  </div>
                </button>
              ))}
              {!loadingAnalytics && !analyticsError && analytics?.lowStockAlerts.length === 0 && <p className="analytics-empty">No low-stock products.</p>}
              <button className="text-button" onClick={() => setActive("Low Stock Alerts")}>
                View all alerts →
              </button>
            </div>
          </section>

          <section className="distribution-grid">
            <div className="panel distribution-panel">
              <div className="panel-header"><div><h2>Stock by Category</h2><p>Current units on hand</p></div></div>
              {loadingAnalytics ? <div className="list-skeleton" /> : analyticsError ? <p className="analytics-empty">Distribution unavailable.</p> : <DistributionBars data={analytics?.distributions.byCategory ?? []} />}
            </div>
            <div className="panel distribution-panel">
              <div className="panel-header"><div><h2>Stock by Warehouse</h2><p>Current units on hand</p></div></div>
              {loadingAnalytics ? <div className="list-skeleton" /> : analyticsError ? <p className="analytics-empty">Distribution unavailable.</p> : <DistributionBars data={analytics?.distributions.byWarehouse ?? []} />}
            </div>
          </section>

          <section className="bottom-grid">
            <div className="panel movements-panel">
              <div className="panel-header">
                <div>
                  <h2>Recent Stock Movements</h2>
                  <p>Latest inventory transactions</p>
                </div>
                <button className="text-button" onClick={() => setActive("Stock Movements")}>View all →</button>
              </div>
              {loadingAnalytics ? <div className="list-skeleton" /> : analyticsError ? <p className="analytics-empty">Stock movements unavailable.</p> : dashboardMovements.map((movement) => (
                <div className="movement-item" key={movement.rowKey}>
                  <div className={`movement-icon ${movement.color}`}>
                    {movement.color === "green" ? "↓" : movement.color === "red" ? "↑" : "↔"}
                  </div>
                  <div className="movement-info">
                    <strong>{movement.name}</strong>
                    <small>{movement.type} · {movement.time}</small>
                  </div>
                  <strong className={`movement-qty ${movement.color}`}>{movement.qty}</strong>
                </div>
              ))}
              {!loadingAnalytics && !analyticsError && dashboardMovements.length === 0 && <p className="analytics-empty">No stock movements recorded yet.</p>}
            </div>

            <div className="panel activity-panel">
              <div className="panel-header">
                <div>
                  <h2>Stock Health</h2>
                  <p>Product and warehouse rows</p>
                </div>
              </div>
              {loadingAnalytics ? <div className="list-skeleton" /> : analyticsError ? <p className="analytics-empty">Stock health unavailable.</p> : <>
                <HealthMeter label="Healthy" count={analytics?.distributions.stockHealth.healthy ?? 0} total={stockHealthTotal} tone="green" />
                <HealthMeter label="Low stock" count={analytics?.distributions.stockHealth.lowStock ?? 0} total={stockHealthTotal} tone="yellow" />
                <HealthMeter label="Out of stock" count={analytics?.distributions.stockHealth.outOfStock ?? 0} total={stockHealthTotal} tone="red" />
              </>}
            </div>
          </section>

          <section className="panel products-panel">
            <div className="panel-header">
              <div>
                <h2>Recent Products</h2>
                <p>Manage and monitor your inventory</p>
              </div>
              <button className="text-button" onClick={() => setActive("Products")}>View all products →</button>
            </div>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>PRODUCT</th><th>SKU</th><th>CATEGORY</th>
                    <th>STOCK</th><th>ADDED</th>
                  </tr>
                </thead>
                
                <tbody>
                  {loadingAnalytics ? <tr><td colSpan={5}>Loading recent products...</td></tr> : analyticsError ? <tr><td colSpan={5}>{analyticsError}</td></tr> : (analytics?.recentProducts ?? []).filter((product) => `${product.name} ${product.sku} ${product.categoryName}`.toLowerCase().includes(search.toLowerCase())).length === 0 ? <tr><td colSpan={5}>No recent products found.</td></tr> : (analytics?.recentProducts ?? []).filter((product) => `${product.name} ${product.sku} ${product.categoryName}`.toLowerCase().includes(search.toLowerCase())).map((product) => (
                    <tr key={product.id}><td><strong>{product.name}</strong></td><td>{product.sku}</td><td>{product.categoryName}</td><td>{product.stockQuantity.toLocaleString()}</td><td>{new Date(product.createdAt).toLocaleDateString()}</td></tr>
                  ))}
                </tbody>

              </table>
            </div>
          </section>

          <footer>© 2026 Stockify. Built for smarter inventory management.</footer>
          </>
) : (
  <section className="panel products-panel">
    <h2>{active}</h2>
    <p>This section is not available yet. We're building it next.</p>
  </section>
)}
        </div>
      </main>

      {showProductForm && (
        <div className="modal-overlay" onClick={closeProductForm}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-form-title"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === "Escape") closeProductForm(); }}
          >
            <div className="modal-header">
              <div>
                <h2 id="product-form-title">
                  {editingProduct ? "Edit Product" : "Add Product"}
                </h2>
                <p>
                  {editingProduct
                    ? "Update the details of this product"
                    : "Create a new product in your catalog"}
                </p>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Close"
                onClick={closeProductForm}
                disabled={savingProduct}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveProduct} noValidate>
              <div className="form-grid">
                <label className="form-field">
                  <span>SKU *</span>
                  <input
                    autoFocus
                    value={newProduct.sku}
                    onChange={(e) => updateNewProduct("sku", e.target.value)}
                    placeholder="e.g. STK-007"
                  />
                </label>

                <label className="form-field">
                  <span>Product name *</span>
                  <input
                    value={newProduct.name}
                    onChange={(e) => updateNewProduct("name", e.target.value)}
                    placeholder="e.g. Wireless Mouse"
                  />
                </label>

                <label className="form-field full">
                  <span>Description</span>
                  <textarea
                    rows={3}
                    value={newProduct.description}
                    onChange={(e) => updateNewProduct("description", e.target.value)}
                    placeholder="Optional"
                  />
                </label>

                <label className="form-field">
                  <span>Price (RM) *</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={newProduct.price}
                    onChange={(e) => updateNewProduct("price", e.target.value)}
                    placeholder="0.00"
                  />
                </label>

                <label className="form-field">
                  <span>Cost price (RM)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={newProduct.costPrice}
                    onChange={(e) => updateNewProduct("costPrice", e.target.value)}
                    placeholder="Optional"
                  />
                </label>

                <label className="form-field">
                  <span>Minimum stock alert level</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={newProduct.minStock}
                    onChange={(e) => updateNewProduct("minStock", e.target.value)}
                  />
                </label>

                <label className="form-field">
                  <span>Category</span>
                  <select
                    value={newProduct.categoryId}
                    onChange={(e) => updateNewProduct("categoryId", e.target.value)}
                  >
                    <option value="">No category</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {formError && <p className="form-error" role="alert">{formError}</p>}

              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={closeProductForm}
                  disabled={savingProduct}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={savingProduct}
                >
                  {savingProduct ? "Saving..." : editingProduct ? "Save Changes" : "Save Product"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showCategoryForm && (
        <div className="modal-overlay" onClick={() => !savingCategory && setShowCategoryForm(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="category-form-title" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header"><div>
              <h2 id="category-form-title">{editingCategory ? "Edit Category" : "Add Category"}</h2>
              <p>{editingCategory ? "Update the category details" : "Create a category for your products"}</p>
            </div><button className="modal-close" aria-label="Close" onClick={() => !savingCategory && setShowCategoryForm(false)}>×</button></div>
            <form onSubmit={handleSaveCategory} noValidate>
              <div className="form-grid">
                <label className="form-field full"><span>Category name *</span><input autoFocus maxLength={100} value={categoryName} onChange={(event) => setCategoryName(event.target.value)} placeholder="e.g. Electronics" /></label>
                <label className="form-field full"><span>Description</span><textarea rows={4} value={categoryDescription} onChange={(event) => setCategoryDescription(event.target.value)} placeholder="Optional" /></label>
              </div>
              {categoryFormError && <p className="form-error" role="alert">{categoryFormError}</p>}
              <div className="modal-actions"><button type="button" className="secondary-button" disabled={savingCategory} onClick={() => setShowCategoryForm(false)}>Cancel</button><button type="submit" className="primary-button" disabled={savingCategory}>{savingCategory ? "Saving..." : editingCategory ? "Save Changes" : "Save Category"}</button></div>
            </form>
          </div>
        </div>
      )}

      {categoryToDelete && (
        <div className="modal-overlay" onClick={() => !deletingCategory && setCategoryToDelete(null)}>
          <div className="modal confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-category-title" onClick={(event) => event.stopPropagation()}>
            <div className="confirm-icon" aria-hidden="true">!</div>
            <h2 id="delete-category-title">Delete this category?</h2>
            <p>Delete <strong className="confirm-name">{categoryToDelete.name}</strong>? Products are never deleted with a category. Categories with assigned products must be reassigned first.</p>
            {categoryDeleteError && <p className="form-error" role="alert">{categoryDeleteError}</p>}
            <div className="modal-actions"><button className="secondary-button" autoFocus disabled={deletingCategory} onClick={() => setCategoryToDelete(null)}>Cancel</button><button className="danger-button" disabled={deletingCategory} onClick={handleConfirmDeleteCategory}>{deletingCategory ? "Deleting..." : "Delete Category"}</button></div>
          </div>
        </div>
      )}

      {showMovementForm && (
        <div className="modal-overlay" onClick={() => !savingMovement && setShowMovementForm(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="movement-form-title" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header"><div><h2 id="movement-form-title">{movementType === "IN" ? "Stock In" : movementType === "OUT" ? "Stock Out" : "Stock Adjustment"}</h2><p>Choose the product and warehouse for this movement</p></div><button className="modal-close" disabled={savingMovement} onClick={() => setShowMovementForm(false)} aria-label="Close">×</button></div>
            <form onSubmit={handleSaveMovement} noValidate><div className="form-grid">
              <label className="form-field"><span>Product *</span><select value={movementProductId} onChange={(event) => setMovementProductId(event.target.value)}><option value="">Choose product</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>)}</select></label>
              <label className="form-field"><span>Warehouse *</span><select value={movementWarehouseId} onChange={(event) => setMovementWarehouseId(event.target.value)}><option value="">Choose warehouse</option>{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></label>
              {movementType === "ADJUSTMENT" ? <>
                <label className="form-field"><span>New quantity *</span><input type="number" min="0" step="1" value={adjustmentQuantity} onChange={(event) => setAdjustmentQuantity(event.target.value)} /></label>
                <label className="form-field"><span>Reason *</span><input value={adjustmentReason} onChange={(event) => setAdjustmentReason(event.target.value)} placeholder="e.g. Cycle count correction" /></label>
                {movementProductId && movementWarehouseId && <p className="form-hint full">Current quantity: {inventoryRows.find((row) => row.productId === movementProductId && row.warehouseId === movementWarehouseId)?.quantity ?? 0}. The previous and new quantities will be recorded in the movement history.</p>}
              </> : <>
                <label className="form-field"><span>{movementType === "IN" ? "Quantity received *" : "Quantity removed *"}</span><input autoFocus type="number" min="1" step="1" value={movementQuantity} onChange={(event) => setMovementQuantity(event.target.value)} /></label>
                {movementType === "IN" && <label className="form-field"><span>Unit cost (optional)</span><input type="number" min="0" step="0.01" value={movementUnitCost} onChange={(event) => setMovementUnitCost(event.target.value)} placeholder="0.00" /></label>}
              </>}
              <label className="form-field"><span>Reference number</span><input value={movementReference} onChange={(event) => setMovementReference(event.target.value)} placeholder="Optional" /></label>
              <label className="form-field full"><span>Notes</span><textarea rows={3} value={movementNotes} onChange={(event) => setMovementNotes(event.target.value)} placeholder="Optional" /></label>
              <p className="form-hint full">Unit cost updates the product’s existing cost price and is included in this movement note. Reference and notes use the existing movement note field.</p>
            </div>{movementFormError && <p className="form-error" role="alert">{movementFormError}</p>}<div className="modal-actions"><button type="button" className="secondary-button" disabled={savingMovement} onClick={() => setShowMovementForm(false)}>Cancel</button><button className="primary-button" type="submit" disabled={savingMovement}>{savingMovement ? "Saving..." : "Save Movement"}</button></div></form>
          </div>
        </div>
      )}

      {showWarehouseForm && (
        <div className="modal-overlay" onClick={() => !savingWarehouse && setShowWarehouseForm(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="warehouse-form-title" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header"><div><h2 id="warehouse-form-title">{editingWarehouse ? "Edit Warehouse" : "Add Warehouse"}</h2><p>Set the warehouse name and optional location</p></div><button className="modal-close" disabled={savingWarehouse} onClick={() => setShowWarehouseForm(false)} aria-label="Close">×</button></div>
            <form onSubmit={handleSaveWarehouse} noValidate><div className="form-grid">
              <label className="form-field full"><span>Warehouse name *</span><input autoFocus maxLength={100} value={warehouseName} onChange={(event) => setWarehouseName(event.target.value)} /></label>
              <label className="form-field full"><span>Location</span><input value={warehouseLocation} onChange={(event) => setWarehouseLocation(event.target.value)} placeholder="Optional" /></label>
            </div>{warehouseFormError && <p className="form-error" role="alert">{warehouseFormError}</p>}<div className="modal-actions"><button type="button" className="secondary-button" disabled={savingWarehouse} onClick={() => setShowWarehouseForm(false)}>Cancel</button><button type="submit" className="primary-button" disabled={savingWarehouse}>{savingWarehouse ? "Saving..." : "Save Warehouse"}</button></div></form>
          </div>
        </div>
      )}

      {warehouseToDelete && (
        <div className="modal-overlay" onClick={() => !deletingWarehouse && setWarehouseToDelete(null)}>
          <div className="modal confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-warehouse-title" onClick={(event) => event.stopPropagation()}>
            <div className="confirm-icon" aria-hidden="true">!</div><h2 id="delete-warehouse-title">Delete this warehouse?</h2><p>Delete <strong className="confirm-name">{warehouseToDelete.name}</strong>? A warehouse with inventory records cannot be deleted; transfer or clear its stock first.</p>
            {warehouseDeleteError && <p className="form-error" role="alert">{warehouseDeleteError}</p>}
            <div className="modal-actions"><button className="secondary-button" autoFocus disabled={deletingWarehouse} onClick={() => setWarehouseToDelete(null)}>Cancel</button><button className="danger-button" disabled={deletingWarehouse} onClick={handleConfirmDeleteWarehouse}>{deletingWarehouse ? "Deleting..." : "Delete Warehouse"}</button></div>
          </div>
        </div>
      )}

      {showSupplierForm && (
        <div className="modal-overlay" onClick={() => !savingSupplier && setShowSupplierForm(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="supplier-form-title" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header"><div><h2 id="supplier-form-title">{editingSupplier ? "Edit Supplier" : "Add Supplier"}</h2><p>Supplier contact details</p></div><button className="modal-close" disabled={savingSupplier} onClick={() => setShowSupplierForm(false)} aria-label="Close">×</button></div>
            <form onSubmit={handleSaveSupplier} noValidate><div className="form-grid">
              <label className="form-field full"><span>Company name *</span><input autoFocus maxLength={200} value={supplierForm.companyName} onChange={(event) => setSupplierForm((current) => ({ ...current, companyName: event.target.value }))} /></label>
              <label className="form-field"><span>Contact person</span><input value={supplierForm.contactPerson ?? ""} onChange={(event) => setSupplierForm((current) => ({ ...current, contactPerson: event.target.value }))} /></label>
              <label className="form-field"><span>Email</span><input type="email" value={supplierForm.email ?? ""} onChange={(event) => setSupplierForm((current) => ({ ...current, email: event.target.value }))} /></label>
              <label className="form-field"><span>Phone</span><input value={supplierForm.phone ?? ""} onChange={(event) => setSupplierForm((current) => ({ ...current, phone: event.target.value }))} /></label>
              <label className="form-field full"><span>Address</span><textarea rows={2} value={supplierForm.address ?? ""} onChange={(event) => setSupplierForm((current) => ({ ...current, address: event.target.value }))} /></label>
              <label className="form-field full"><span>Notes</span><textarea rows={3} value={supplierForm.notes ?? ""} onChange={(event) => setSupplierForm((current) => ({ ...current, notes: event.target.value }))} /></label>
            </div>{supplierFormError && <p className="form-error" role="alert">{supplierFormError}</p>}<div className="modal-actions"><button type="button" className="secondary-button" disabled={savingSupplier} onClick={() => setShowSupplierForm(false)}>Cancel</button><button className="primary-button" type="submit" disabled={savingSupplier}>{savingSupplier ? "Saving..." : editingSupplier ? "Save Changes" : "Save Supplier"}</button></div></form>
          </div>
        </div>
      )}

      {supplierToDelete && (
        <div className="modal-overlay" onClick={() => !deletingSupplier && setSupplierToDelete(null)}>
          <div className="modal confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-supplier-title" onClick={(event) => event.stopPropagation()}>
            <div className="confirm-icon">!</div><h2 id="delete-supplier-title">Delete supplier?</h2><p>Delete <strong className="confirm-name">{supplierToDelete.companyName}</strong>? Suppliers with purchase history are protected.</p>{supplierDeleteError && <p className="form-error" role="alert">{supplierDeleteError}</p>}
            <div className="modal-actions"><button className="secondary-button" autoFocus disabled={deletingSupplier} onClick={() => setSupplierToDelete(null)}>Keep Supplier</button><button className="danger-button" disabled={deletingSupplier} onClick={handleConfirmDeleteSupplier}>{deletingSupplier ? "Deleting..." : "Delete Supplier"}</button></div>
          </div>
        </div>
      )}

      {showPurchaseOrderForm && (
        <div className="modal-overlay" onClick={() => !savingPurchaseOrder && setShowPurchaseOrderForm(false)}>
          <div className="modal purchase-order-modal" role="dialog" aria-modal="true" aria-labelledby="purchase-order-form-title" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header"><div><h2 id="purchase-order-form-title">Create Purchase Order</h2><p>New orders are saved as Draft until submitted</p></div><button className="modal-close" disabled={savingPurchaseOrder} onClick={() => setShowPurchaseOrderForm(false)} aria-label="Close">×</button></div>
            <form onSubmit={handleCreatePurchaseOrder} noValidate><div className="form-grid">
              <label className="form-field"><span>Supplier *</span><select value={purchaseOrderForm.supplierId} onChange={(event) => setPurchaseOrderForm((current) => ({ ...current, supplierId: event.target.value }))}><option value="">Select supplier</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.companyName}</option>)}</select></label>
              <label className="form-field"><span>Expected delivery</span><input type="date" value={purchaseOrderForm.expectedDeliveryAt} onChange={(event) => setPurchaseOrderForm((current) => ({ ...current, expectedDeliveryAt: event.target.value }))} /></label>
            </div>
            <div className="order-lines-heading"><strong>Products</strong><button className="text-button" type="button" onClick={() => setPurchaseOrderLines((current) => [...current, { key: crypto.randomUUID(), productId: "", quantity: "1", unitCost: "" }])}>+ Add product</button></div>
            <div className="po-edit-lines">{purchaseOrderLines.map((line, index) => <div className="po-edit-line" key={line.key}>
              <label className="form-field"><span>Product {index + 1} *</span><select value={line.productId} onChange={(event) => updatePurchaseOrderLine(line.key, "productId", event.target.value)}><option value="">Select product</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>)}</select></label>
              <label className="form-field"><span>Quantity *</span><input type="number" min="1" step="1" value={line.quantity} onChange={(event) => updatePurchaseOrderLine(line.key, "quantity", event.target.value)} /></label>
              <label className="form-field"><span>Unit cost *</span><input type="number" min="0" step="0.01" value={line.unitCost} onChange={(event) => updatePurchaseOrderLine(line.key, "unitCost", event.target.value)} /></label>
              <button className="row-button danger" type="button" disabled={purchaseOrderLines.length === 1} onClick={() => setPurchaseOrderLines((current) => current.filter((entry) => entry.key !== line.key))}>Remove</button>
            </div>)}</div>
            <div className="po-total-preview"><span>Estimated order total</span><strong>{formatCurrency(purchaseOrderLines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unitCost) || 0), 0))}</strong></div>
            <label className="form-field full"><span>Notes</span><textarea rows={3} value={purchaseOrderForm.notes} onChange={(event) => setPurchaseOrderForm((current) => ({ ...current, notes: event.target.value }))} /></label>
            {purchaseOrderFormError && <p className="form-error" role="alert">{purchaseOrderFormError}</p>}
            <div className="modal-actions"><button type="button" className="secondary-button" disabled={savingPurchaseOrder} onClick={() => setShowPurchaseOrderForm(false)}>Cancel</button><button type="submit" className="primary-button" disabled={savingPurchaseOrder || suppliers.length === 0 || products.length === 0}>{savingPurchaseOrder ? "Creating..." : "Create Draft Order"}</button></div></form>
          </div>
        </div>
      )}

      {showReceiveForm && purchaseOrderDetail && (
        <div className="modal-overlay" onClick={() => !savingReceipt && setShowReceiveForm(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="receive-order-title" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header"><div><h2 id="receive-order-title">Receive {purchaseOrderDetail.orderNumber}</h2><p>Choose a destination warehouse and enter delivered quantities</p></div><button className="modal-close" disabled={savingReceipt} onClick={() => setShowReceiveForm(false)} aria-label="Close">×</button></div>
            <form onSubmit={handleReceivePurchaseOrder} noValidate><label className="form-field"><span>Destination warehouse *</span><select value={receiveWarehouseId} onChange={(event) => setReceiveWarehouseId(event.target.value)}><option value="">Select warehouse</option>{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></label>
              <div className="receive-line-list">{receiveLines.map((line) => <label className="receive-line" key={line.itemId}><span><strong>{line.productName}</strong><small>{line.outstanding} outstanding</small></span><input aria-label={`Quantity received for ${line.productName}`} type="number" min="0" max={line.outstanding} step="1" value={line.quantity} onChange={(event) => setReceiveLines((current) => current.map((entry) => entry.itemId === line.itemId ? { ...entry, quantity: event.target.value } : entry))} /></label>)}</div>
              <div className="form-grid"><label className="form-field"><span>Reference</span><input value={receiveReference} onChange={(event) => setReceiveReference(event.target.value)} /></label><label className="form-field"><span>Notes</span><input value={receiveNotes} onChange={(event) => setReceiveNotes(event.target.value)} /></label></div>
              {receiveFormError && <p className="form-error" role="alert">{receiveFormError}</p>}<div className="modal-actions"><button type="button" className="secondary-button" disabled={savingReceipt} onClick={() => setShowReceiveForm(false)}>Cancel</button><button className="primary-button" type="submit" disabled={savingReceipt || warehouses.length === 0}>{savingReceipt ? "Recording receipt..." : "Receive Selected Stock"}</button></div>
            </form>
          </div>
        </div>
      )}

      {productToDelete && (
        <div className="modal-overlay" onClick={closeDeleteDialog}>
          <div
            className="modal confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-product-title"
            aria-describedby="delete-product-description"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === "Escape") closeDeleteDialog(); }}
          >
            <div className="confirm-icon" aria-hidden="true">⚠</div>
            <h2 id="delete-product-title">Delete this product?</h2>
            <p id="delete-product-description">
              You are about to permanently delete{" "}
              <strong className="confirm-name">{productToDelete.name}</strong>{" "}
              (SKU: {productToDelete.sku}). This cannot be undone.
            </p>

            {deleteError && <p className="form-error" role="alert">{deleteError}</p>}

            <div className="modal-actions">
              {/* Cancel has the focus by default, so pressing Enter will NOT delete */}
              <button
                type="button"
                className="secondary-button"
                autoFocus
                onClick={closeDeleteDialog}
                disabled={deletingProduct}
              >
                Cancel
              </button>
              <button
                type="button"
                className="danger-button"
                onClick={handleConfirmDelete}
                disabled={deletingProduct}
              >
                {deletingProduct ? "Deleting..." : "Delete Product"}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          className={`toast ${toast.type}`}
          role={toast.type === "error" ? "alert" : "status"}
        >
          <span className="toast-icon" aria-hidden="true">
            {toast.type === "success" ? "✓" : "!"}
          </span>
          <p>{toast.message}</p>
          <button type="button" aria-label="Dismiss notification" onClick={dismissToast}>
            ✕
          </button>
        </div>
      )}
    </div>
  );
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR", maximumFractionDigits: 2 }).format(value);
}

function TrendChart({ points }: { points: DashboardAnalytics["trends"] }) {
  const width = 940;
  const left = 36;
  const right = 924;
  const top = 18;
  const baseline = 190;
  const max = Math.max(1, ...points.flatMap((point) => [point.stockIn + point.stockOut, Math.abs(point.netChange)]));
  const step = (right - left) / Math.max(points.length, 1);
  const scale = (baseline - top) / max;
  const netY = (value: number) => top + ((max - value) / (2 * max)) * (baseline - top);
  const netPath = points.map((point, index) => `${index === 0 ? "M" : "L"}${left + step * index + step / 2},${netY(point.netChange)}`).join(" ");
  const labelEvery = Math.max(1, Math.ceil(points.length / 8));
  return <div className="trend-chart-wrap">
    <svg className="trend-chart" viewBox={`0 0 ${width} 245`} role="img" aria-label="Stock in, stock out and net change over time">
      <line className="chart-gridline" x1={left} x2={right} y1={baseline} y2={baseline} />
      <line className="chart-gridline chart-zero" x1={left} x2={right} y1={netY(0)} y2={netY(0)} />
      {points.map((point, index) => {
        const center = left + step * index + step / 2;
        const barWidth = Math.min(16, step * 0.28);
        const inHeight = point.stockIn * scale;
        const outHeight = point.stockOut * scale;
        return <g key={point.key}>
          <rect className="trend-in" x={center - barWidth - 1} y={baseline - inHeight} width={barWidth} height={Math.max(inHeight, point.stockIn ? 1 : 0)} rx="2"><title>{point.label}: stock in {point.stockIn}</title></rect>
          <rect className="trend-out" x={center + 1} y={baseline - outHeight} width={barWidth} height={Math.max(outHeight, point.stockOut ? 1 : 0)} rx="2"><title>{point.label}: stock out {point.stockOut}</title></rect>
          {index % labelEvery === 0 && <text className="chart-tick" x={center} y="218" textAnchor="middle">{point.label}</text>}
        </g>;
      })}
      <path d={netPath} className="trend-net" />
      {points.map((point, index) => <circle key={`net-${point.key}`} className="trend-net-point" cx={left + step * index + step / 2} cy={netY(point.netChange)} r="2.5"><title>{point.label}: net change {point.netChange}</title></circle>)}
    </svg>
    <div className="chart-legend"><span><i className="legend-in" />Stock in</span><span><i className="legend-out" />Stock out</span><span><i className="legend-net" />Net change</span><span className="legend-adjustment">Adjustments are included in net change.</span></div>
  </div>;
}

function DistributionBars({ data }: { data: Array<{ label: string; quantity: number }> }) {
  if (data.length === 0) return <p className="analytics-empty">No stock distribution data.</p>;
  const max = Math.max(...data.map((item) => item.quantity), 1);
  return <div className="distribution-list">{data.map((item) => <div className="distribution-row" key={item.label}>
    <div className="distribution-label"><span>{item.label}</span><strong>{item.quantity.toLocaleString()}</strong></div>
    <div className="distribution-track"><div style={{ width: `${Math.max(item.quantity ? 2 : 0, item.quantity / max * 100)}%` }} /></div>
  </div>)}</div>;
}

function HealthMeter({ label, count, total, tone }: { label: string; count: number; total: number; tone: "green" | "yellow" | "red" }) {
  const percent = total ? Math.round(count / total * 100) : 0;
  return <>
    <div className="summary-row"><span>{label}</span><strong>{count.toLocaleString()} <small>({percent}%)</small></strong></div>
    <div className={`progress-track ${tone}`}><div style={{ width: `${percent}%` }} /></div>
  </>;
}

function Kpi({ title, value, change, icon, warning = false }: {
  title: string; value: string; change: string; icon: string; warning?: boolean;
}) {
  return (
    <div className="panel kpi-card">
      <div className="kpi-top">
        <span>{title}</span>
        <div className={`kpi-icon ${warning ? "warning" : ""}`}>{icon}</div>
      </div>
      <strong className="kpi-value">{value}</strong>
      <span className={`kpi-change ${warning ? "warning-text" : ""}`}>
        {!warning && "↗ "}{change}
      </span>
    </div>
  );
}

export default function App() {
  return <AuthBoundary><StockifyApplication /></AuthBoundary>;
}
