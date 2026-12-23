import {
  Medicine,
  MedicineBatch,
  Sale,
  SaleItem,
  Purchase,
  PurchaseItem,
  AuditLog,
  PharmacyNotification,
  StoreSettings,
  User,
  UserRole,
  Customer,
  PaymentRecord,
  PaymentMethod,
  PaymentSplit,
  BillPaymentStatus,
  StockTransaction,
} from '../types/pharmacy';
import { INITIAL_SETTINGS, OWNER_ACCOUNT, sanitizeStaffAccounts } from '../data/initialData';
import { getStoreTodayDateStr } from './helpers';

export function normalizeMedicine(raw: any): Medicine | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const rawBatches = Array.isArray(raw.batches) ? raw.batches : [];
  const batches: MedicineBatch[] = rawBatches
    .filter((b: any) => b && typeof b === 'object')
    .map((b: any, idx: number) => ({
      id: String(b.id || `bat-${raw.id}-${idx}`),
      medicineId: String(b.medicineId || raw.id),
      batchNumber: String(b.batchNumber || 'DEFAULT'),
      purchasePrice: Number(b.purchasePrice || 0),
      salePrice: Number(b.salePrice || 0),
      wholesalePrice: Number(b.wholesalePrice || b.salePrice || 0),
      quantity: Number(b.quantity || 0),
      initialQuantity: Number(b.initialQuantity ?? b.quantity ?? 0),
      mfgDate: String(b.mfgDate || ''),
      expiryDate: String(b.expiryDate || '2028-12-31'),
      supplierId: b.supplierId ? String(b.supplierId) : undefined,
      supplierName: b.supplierName ? String(b.supplierName) : undefined,
      receivedDate: String(b.receivedDate || getStoreTodayDateStr()),
    }));

  const totalQuantity = batches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);
  const name = String(raw.name || 'Unnamed Medicine');

  return {
    ...raw,
    id: String(raw.id),
    code: String(raw.code || raw.id),
    name,
    genericName: String(raw.genericName || name),
    brandName: String(raw.brandName || name.split(' ')[0] || 'General'),
    category: String(raw.category || 'General'),
    manufacturer: String(raw.manufacturer || 'Standard Pharma'),
    medicineType: raw.medicineType || 'Tablet',
    strength: String(raw.strength || ''),
    packingSize: String(raw.packingSize || 'Pack'),
    barcode: String(raw.barcode || raw.id),
    minStockLevel: Number(raw.minStockLevel ?? 15),
    storageLocation: String(raw.storageLocation || 'General Shelf'),
    requiresPrescription: Boolean(raw.requiresPrescription),
    fixedSalePrice: Number(raw.fixedSalePrice ?? batches[0]?.salePrice ?? 0),
    fixedPurchasePrice: Number(raw.fixedPurchasePrice ?? batches[0]?.purchasePrice ?? 0),
    batches,
    totalQuantity: batches.length > 0 ? totalQuantity : Number(raw.totalQuantity || 0),
    status: raw.status === 'inactive' ? 'inactive' : 'active',
  };
}

export function normalizeSale(raw: any): Sale | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items: SaleItem[] = rawItems
    .filter((i: any) => i && typeof i === 'object')
    .map((i: any) => {
      const qty = Number(i.quantity || 0);
      const unitPrice = Number(i.unitPrice || 0);
      const discountAmount = Number(i.discountAmount || 0);
      const totalAmount = Number(i.totalAmount ?? Math.max(0, qty * unitPrice - discountAmount));
      return {
        medicineId: String(i.medicineId || ''),
        medicineName: String(i.medicineName || 'Medicine'),
        genericName: String(i.genericName || ''),
        batchId: String(i.batchId || ''),
        batchNumber: String(i.batchNumber || 'N/A'),
        quantity: qty,
        unitPrice,
        purchaseCost: Number(i.purchaseCost || 0),
        discountAmount,
        taxAmount: Number(i.taxAmount || 0),
        totalAmount,
      };
    });

  const rawAdditionalCharges = Array.isArray(raw.additionalCharges) ? raw.additionalCharges : [];
  const additionalCharges = rawAdditionalCharges
    .filter((c: any) => c && typeof c === 'object' && Number(c.amount || 0) > 0)
    .map((c: any, idx: number) => {
      const chargeName = String(c.chargeName || c.name || c.category || 'Other Charges').trim() || 'Other Charges';
      const category = String(c.category || chargeName).trim() || chargeName;
      return {
        id: String(c.id || `${raw.id}-chg-${idx + 1}`),
        saleId: String(c.saleId || raw.id),
        invoiceNumber: String(c.invoiceNumber || raw.invoiceNumber || raw.id),
        storeId: c.storeId ? String(c.storeId) : undefined,
        chargeName,
        category,
        isCustom: Boolean(c.isCustom),
        amount: Number(Number(c.amount || 0).toFixed(2)),
        date: String(c.date || raw.date || ''),
        time: String(c.time || raw.time || ''),
        staffId: String(c.staffId || raw.staffId || raw.createdBy || OWNER_ACCOUNT.id),
        staffName: String(c.staffName || raw.staffName || 'Store Staff'),
      };
    });

  const computedAdditionalTotal = Number(
    additionalCharges.reduce((sum: number, c: any) => sum + Number(c.amount || 0), 0).toFixed(2)
  );
  const additionalChargesTotal =
    additionalCharges.length > 0
      ? computedAdditionalTotal
      : Number(Number(raw.additionalChargesTotal || 0).toFixed(2));

  const computedSubtotal = items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
  const subtotal = Number(raw.subtotal ?? computedSubtotal);
  const discountTotal = Number(raw.discountTotal || 0);
  const taxTotal = Number(raw.taxTotal || 0);
  const grandTotal = Number(
    Number(raw.grandTotal ?? Math.max(0, subtotal - discountTotal + taxTotal + additionalChargesTotal)).toFixed(2)
  );
  const totalCost = Number(raw.totalCost ?? items.reduce((s, i) => s + i.quantity * i.purchaseCost, 0));
  const paymentMethod: PaymentMethod = raw.paymentMethod || 'Cash';

  const rawSplits: PaymentSplit[] = Array.isArray(raw.paymentSplits)
    ? raw.paymentSplits
        .filter((s: any) => s && typeof s === 'object' && Number(s.amount || 0) > 0)
        .map((s: any) => ({
          method: (s.method || 'Cash') as PaymentMethod,
          amount: Number(Number(s.amount || 0).toFixed(2)),
        }))
    : [];

  const rawPaid =
    raw.amountPaid !== undefined && raw.amountPaid !== null
      ? Number(raw.amountPaid)
      : paymentMethod === 'Credit'
      ? 0
      : grandTotal;
  const amountPaid = Number(Math.max(0, isNaN(rawPaid) ? 0 : rawPaid).toFixed(2));
  const appliedPaid = Number(Math.min(grandTotal, amountPaid).toFixed(2));
  const recoveredPaid = Number(Math.max(0, Number(raw.recoveredPaid || 0)).toFixed(2));
  const computedOutstanding = Number(Math.max(0, grandTotal - appliedPaid - recoveredPaid).toFixed(2));
  const outstandingBalance =
    raw.outstandingBalance !== undefined && raw.outstandingBalance !== null
      ? Number(Math.max(0, Number(raw.outstandingBalance)).toFixed(2))
      : computedOutstanding;

  let paymentStatus: BillPaymentStatus;
  if (outstandingBalance <= 0.009 || grandTotal <= 0) {
    paymentStatus = 'Paid';
  } else if (appliedPaid + recoveredPaid > 0.009) {
    paymentStatus = 'Partial Paid';
  } else {
    paymentStatus = 'Unpaid';
  }

  return {
    ...raw,
    id: String(raw.id),
    invoiceNumber: String(raw.invoiceNumber || raw.id),
    date: String(raw.date || getStoreTodayDateStr()),
    time: String(raw.time || '12:00 PM'),
    customerId: raw.customerId ? String(raw.customerId) : undefined,
    customerName: String(raw.customerName || 'Walk-in Customer'),
    customerPhone: raw.customerPhone ? String(raw.customerPhone) : undefined,
    customerAddress: raw.customerAddress ? String(raw.customerAddress) : undefined,
    staffId: String(raw.staffId || raw.createdBy || OWNER_ACCOUNT.id),
    staffName: String(raw.staffName || 'Store Staff'),
    items,
    additionalCharges,
    additionalChargesTotal,
    subtotal,
    discountTotal,
    taxTotal,
    grandTotal,
    totalCost,
    netProfit: Number(raw.netProfit ?? grandTotal - totalCost),
    paymentMethod,
    paymentSplits: rawSplits.length > 0 ? rawSplits : undefined,
    amountPaid,
    recoveredPaid: recoveredPaid > 0 ? recoveredPaid : undefined,
    changeGiven: Number(Math.max(0, Number(raw.changeGiven || 0)).toFixed(2)),
    outstandingBalance,
    paymentStatus,
    status:
      raw.status === 'returned'
        ? 'returned'
        : raw.status === 'partially_returned' || raw.status === 'partial_return'
        ? 'partially_returned'
        : 'completed',
  };
}

export function normalizePurchase(raw: any): Purchase | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items: PurchaseItem[] = rawItems
    .filter((i: any) => i && typeof i === 'object')
    .map((i: any) => {
      const qty = Number(i.quantity || 0);
      const pPrice = Number(i.purchasePrice || 0);
      const computedTotal = Number(i.total ?? i.totalCost ?? qty * pPrice);
      return {
        medicineId: String(i.medicineId || ''),
        medicineName: String(i.medicineName || 'Medicine'),
        batchNumber: String(i.batchNumber || 'N/A'),
        quantity: qty,
        bonusQuantity: Number(i.bonusQuantity || 0),
        purchasePrice: pPrice,
        salePrice: Number(i.salePrice || 0),
        wholesalePrice: Number(i.wholesalePrice || i.salePrice || 0),
        mfgDate: String(i.mfgDate || ''),
        expiryDate: String(i.expiryDate || ''),
        total: computedTotal,
        totalCost: computedTotal,
        ...(i.skipStockAddition ? { skipStockAddition: true } : {}),
      };
    });

  return {
    ...raw,
    id: String(raw.id),
    purchaseNumber: String(raw.purchaseNumber || raw.purchaseOrderNumber || raw.id),
    supplierId: String(raw.supplierId || ''),
    supplierName: String(raw.supplierName || 'Supplier'),
    invoiceNumber: String(raw.invoiceNumber || raw.supplierInvoiceNumber || 'N/A'),
    purchaseDate: String(raw.purchaseDate || getStoreTodayDateStr()),
    items,
    totalAmount: Number(raw.totalAmount ?? raw.grandTotal ?? 0),
    paidAmount: Number(raw.paidAmount ?? raw.amountPaid ?? 0),
    balanceAmount: Number(raw.balanceAmount ?? raw.balanceDue ?? 0),
    paymentStatus: raw.paymentStatus || 'Paid',
    paymentMethod: raw.paymentMethod || 'Cash',
    notes: raw.notes ? String(raw.notes) : '',
    receivedBy: String(raw.receivedBy || 'Store Staff'),
    ...(raw.invoiceOnly ? { invoiceOnly: true } : {}),
  };
}

export function normalizeAuditLog(raw: any): AuditLog | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const r = String(raw.userRole || 'admin');
  const userRole: UserRole =
    r === 'admin' || r === 'pharmacist' || r === 'cashier' || r === 'staff' ? r : 'admin';
  return {
    id: String(raw.id),
    action: String(raw.action || 'ACTIVITY'),
    description: String(raw.description || raw.details || ''),
    userId: String(raw.userId || 'system'),
    userName: String(raw.userName || 'System'),
    userRole,
    timestamp: String(raw.timestamp || ''),
    details: typeof raw.details === 'object' ? raw.details : undefined,
  };
}

export function normalizeNotification(raw: any): PharmacyNotification | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  return {
    id: String(raw.id),
    type: raw.type || 'stock_adjustment',
    title: String(raw.title || 'Notification'),
    message: String(raw.message || ''),
    date: String(raw.date || ''),
    timestamp: String(raw.timestamp || ''),
    read: Boolean(raw.read),
    severity: raw.severity || 'info',
    referenceId: raw.referenceId ? String(raw.referenceId) : undefined,
  };
}

export function normalizeSettings(raw: any): StoreSettings {
  if (!raw || typeof raw !== 'object') return INITIAL_SETTINGS;
  return {
    ...INITIAL_SETTINGS,
    ...raw,
    storeName: String(raw.storeName || INITIAL_SETTINGS.storeName),
    currencySymbol: String(raw.currencySymbol || INITIAL_SETTINGS.currencySymbol),
    expiryAlertDays: Number(raw.expiryAlertDays ?? INITIAL_SETTINGS.expiryAlertDays),
    lowStockThresholdDefault: Number(raw.lowStockThresholdDefault ?? INITIAL_SETTINGS.lowStockThresholdDefault),
  };
}

export function normalizePermissions(rawPerms: any, role?: string) {
  const isAdm = role === 'admin';
  const isCash = role === 'cashier';
  const base = {
    canMakeSales: true,
    canViewInventory: true,
    canAddCustomer: true,
    canViewReports: isAdm,
    canAdjustStock: isAdm || !isCash,
    canManagePurchases: isAdm || !isCash,
    canModifyPrices: isAdm || !isCash,
  };
  if (!rawPerms || typeof rawPerms !== 'object') {
    return base;
  }
  return {
    canMakeSales: rawPerms.canMakeSales !== undefined ? Boolean(rawPerms.canMakeSales) : base.canMakeSales,
    canViewInventory: rawPerms.canViewInventory !== undefined ? Boolean(rawPerms.canViewInventory) : base.canViewInventory,
    canAddCustomer: rawPerms.canAddCustomer !== undefined ? Boolean(rawPerms.canAddCustomer) : base.canAddCustomer,
    canViewReports: rawPerms.canViewReports !== undefined ? Boolean(rawPerms.canViewReports) : base.canViewReports,
    canAdjustStock: rawPerms.canAdjustStock !== undefined ? Boolean(rawPerms.canAdjustStock) : base.canAdjustStock,
    canManagePurchases: rawPerms.canManagePurchases !== undefined ? Boolean(rawPerms.canManagePurchases) : base.canManagePurchases,
    canModifyPrices: rawPerms.canModifyPrices !== undefined ? Boolean(rawPerms.canModifyPrices) : base.canModifyPrices,
  };
}

export function normalizeStaffList(rawList?: any[]): User[] {
  const safeArr = Array.isArray(rawList)
    ? rawList
        .filter((u: any) => u && typeof u === 'object')
        .map((u: any) => ({
          ...u,
          fullName: String(u.fullName || u.name || u.username || 'Store User'),
          username: String(u.username || u.id || 'user'),
          email: String(u.email || ''),
          designation: String(u.designation || (u.role === 'admin' ? 'Store Owner' : 'Staff Dispenser')),
          permissions: normalizePermissions(u.permissions, u.role),
        }))
    : [];
  return sanitizeStaffAccounts(safeArr);
}

export function normalizeCustomer(raw: any): Customer | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const totalPurchases = Number(Math.max(0, Number(raw.totalPurchases || 0)).toFixed(2));
  const outstandingBalance = Number(Math.max(0, Number(raw.outstandingBalance || 0)).toFixed(2));
  const openingBalance = Number(Math.max(0, Number(raw.openingBalance || 0)).toFixed(2));
  const derivedPaid = Math.max(0, openingBalance + totalPurchases - outstandingBalance);
  const totalPaid =
    raw.totalPaid !== undefined && raw.totalPaid !== null
      ? Number(Math.max(0, Number(raw.totalPaid)).toFixed(2))
      : Number(derivedPaid.toFixed(2));

  return {
    ...raw,
    id: String(raw.id),
    storeId: raw.storeId ? String(raw.storeId) : undefined,
    createdBy: raw.createdBy ? String(raw.createdBy) : undefined,
    name: String(raw.name || 'Unnamed Customer').trim() || 'Unnamed Customer',
    phone: raw.phone ? String(raw.phone).trim() : '',
    email: raw.email ? String(raw.email).trim() : undefined,
    address: raw.address ? String(raw.address).trim() : undefined,
    openingBalance,
    totalPurchases,
    totalPaid,
    outstandingBalance,
    lastPurchaseDate: raw.lastPurchaseDate ? String(raw.lastPurchaseDate) : undefined,
    lastPaymentDate: raw.lastPaymentDate ? String(raw.lastPaymentDate) : undefined,
    createdAt: String(raw.createdAt || getStoreTodayDateStr()),
  };
}

export function normalizePayment(raw: any): PaymentRecord | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const rawSplits: PaymentSplit[] = Array.isArray(raw.paymentSplits)
    ? raw.paymentSplits
        .filter((s: any) => s && typeof s === 'object' && Number(s.amount || 0) > 0)
        .map((s: any) => ({
          method: (s.method || 'Cash') as PaymentMethod,
          amount: Number(Number(s.amount || 0).toFixed(2)),
        }))
    : [];

  return {
    ...raw,
    id: String(raw.id),
    storeId: String(raw.storeId || 'store-main'),
    type: raw.type || 'customer_payment',
    referenceId: String(raw.referenceId || raw.partyId || ''),
    partyId: raw.partyId ? String(raw.partyId) : undefined,
    partyName: String(raw.partyName || 'Customer'),
    amount: Number(Math.max(0, Number(raw.amount || 0)).toFixed(2)),
    paymentMethod: (raw.paymentMethod || 'Cash') as PaymentMethod,
    paymentSplits: rawSplits.length > 0 ? rawSplits : undefined,
    date: String(raw.date || getStoreTodayDateStr()),
    time: raw.time ? String(raw.time) : undefined,
    receiptNumber: raw.receiptNumber ? String(raw.receiptNumber) : undefined,
    remarks: raw.remarks ? String(raw.remarks) : raw.notes ? String(raw.notes) : undefined,
    notes: raw.notes ? String(raw.notes) : raw.remarks ? String(raw.remarks) : undefined,
    balanceBefore:
      raw.balanceBefore !== undefined && raw.balanceBefore !== null
        ? Number(Number(raw.balanceBefore).toFixed(2))
        : undefined,
    balanceAfter:
      raw.balanceAfter !== undefined && raw.balanceAfter !== null
        ? Number(Number(raw.balanceAfter).toFixed(2))
        : undefined,
    isInitialSalePayment: Boolean(raw.isInitialSalePayment),
    allocations: Array.isArray(raw.allocations)
      ? raw.allocations
          .filter((a: any) => a && a.saleId && Number(a.amount || 0) > 0)
          .map((a: any) => ({
            saleId: String(a.saleId),
            amount: Number(Number(a.amount || 0).toFixed(2)),
          }))
      : undefined,
    createdBy: String(raw.createdBy || OWNER_ACCOUNT.id),
    createdByName: String(raw.createdByName || 'Store Staff'),
  };
}

export function normalizeStockTransaction(raw: any): StockTransaction | null {
  if (!raw || typeof raw !== 'object' || !raw.id || !raw.medicineId) return null;
  const rawType = String(raw.type || 'adjustment').toLowerCase();
  const type: StockTransaction['type'] =
    rawType === 'opening' ||
    rawType === 'purchase' ||
    rawType === 'restock' ||
    rawType === 'sale' ||
    rawType === 'return' ||
    rawType === 'adjustment'
      ? rawType
      : 'adjustment';

  const prevQty =
    raw.previousQuantity !== undefined && raw.previousQuantity !== null && raw.previousQuantity !== ''
      ? Number(raw.previousQuantity)
      : undefined;
  const nextQty =
    raw.newQuantity !== undefined && raw.newQuantity !== null && raw.newQuantity !== ''
      ? Number(raw.newQuantity)
      : undefined;
  const purchasePrice =
    raw.purchasePrice !== undefined && raw.purchasePrice !== null && raw.purchasePrice !== ''
      ? Number(raw.purchasePrice)
      : undefined;

  return {
    id: String(raw.id),
    storeId: String(raw.storeId || 'store-1'),
    medicineId: String(raw.medicineId),
    medicineName: String(raw.medicineName || ''),
    batchId: String(raw.batchId || ''),
    batchNumber: String(raw.batchNumber || ''),
    type,
    quantityChange: Number(raw.quantityChange || 0),
    previousQuantity: prevQty !== undefined && Number.isFinite(prevQty) ? prevQty : undefined,
    newQuantity: nextQty !== undefined && Number.isFinite(nextQty) ? nextQty : undefined,
    purchasePrice: purchasePrice !== undefined && Number.isFinite(purchasePrice) ? purchasePrice : undefined,
    referenceId: raw.referenceId ? String(raw.referenceId) : undefined,
    createdBy: String(raw.createdBy || OWNER_ACCOUNT.id),
    createdByName: String(raw.createdByName || 'Store Staff'),
    timestamp: String(raw.timestamp || ''),
  };
}
