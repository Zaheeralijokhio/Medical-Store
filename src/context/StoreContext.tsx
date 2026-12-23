/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import {
  Medicine,
  MedicineBatch,
  Supplier,
  Customer,
  Sale,
  SaleItem,
  SaleAdditionalCharge,
  SaleReturn,
  SaleReturnItem,
  Purchase,
  Expense,
  StockAdjustment,
  StockTransaction,
  AuditLog,
  PharmacyNotification,
  StoreSettings,
  User,
  PaymentMethod,
  PaymentRecord,
  PaymentSplit,
  BillPaymentStatus,
  BackupSnapshot,
} from '../types/pharmacy';
import {
  DATA_CLEAN_VERSION,
  INITIAL_SETTINGS,
  INITIAL_USERS,
  OWNER_ACCOUNT,
  sanitizeStaffAccounts,
  INITIAL_SUPPLIERS,
  INITIAL_CUSTOMERS,
  INITIAL_MEDICINES,
  INITIAL_EXPENSES,
  INITIAL_SALES,
  INITIAL_PURCHASES,
  INITIAL_ADJUSTMENTS,
  INITIAL_AUDIT_LOGS,
  INITIAL_NOTIFICATIONS,
} from '../data/initialData';
import {
  generateInvoiceNumber,
  generatePurchaseNumber,
  getEffectiveSaleReturns,
  getSaleAppliedPaid,
  getSaleMedicineRevenue,
  getSaleOutstandingBalance,
  getSaleRecoveredPaid,
  getSaleReturnedQtyMap,
  getStoreTodayDateStr,
  isExpired,
  isNearExpiry,
} from '../utils/helpers';
import { useAuth } from './AuthContext';
import {
  cacheMedicinesOffline,
  enqueueOfflineSale,
  getPendingSalesQueue,
  removePendingSale,
} from '../services/offlineDb';
import {
  pushCloudMedicineRealtime,
  broadcastFullRefresh,
} from '../services/cloudSync';
import {
  normalizeMedicine,
  normalizeSale,
  normalizePurchase,
  normalizeAuditLog,
  normalizeNotification,
  normalizeSettings,
  normalizeStaffList,
  normalizeCustomer,
  normalizePayment,
  normalizeStockTransaction,
} from '../utils/normalizers';

interface StoreContextType {
  // Data
  settings: StoreSettings;
  medicines: Medicine[];
  suppliers: Supplier[];
  customers: Customer[];
  sales: Sale[];
  saleReturns: SaleReturn[];
  purchases: Purchase[];
  expenses: Expense[];
  adjustments: StockAdjustment[];
  stockTransactions: StockTransaction[];
  payments: PaymentRecord[];
  auditLogs: AuditLog[];
  notifications: PharmacyNotification[];
  staffMembers: User[];

  // Offline & Sync Engine
  isOnline: boolean;
  isHydrating: boolean;
  pendingSyncCount: number;
  syncOfflineQueue: () => Promise<{ synced: number; conflicts: number }>;
  offlineSyncStatus: 'synced' | 'syncing' | 'offline' | 'pending';

  // Backup & Restore
  backupSnapshots: BackupSnapshot[];
  fetchBackupSnapshots: () => Promise<void>;
  createInstantSnapshot: (comment?: string) => Promise<boolean>;
  restoreSnapshot: (filename: string) => Promise<boolean>;

  // Medicine Actions
  addMedicine: (medicine: Omit<Medicine, 'id' | 'totalQuantity'>, initialBatch?: Partial<MedicineBatch>) => Medicine;
  updateMedicine: (id: string, updated: Partial<Medicine>) => void;
  deleteMedicine: (id: string) => void;
  addBatch: (
    medicineId: string,
    batchData: Omit<MedicineBatch, 'id' | 'medicineId'>,
    options?: { syncFixedPrices?: boolean; existingBatchId?: string }
  ) => void;
  updateBatch: (medicineId: string, batchId: string, updated: Partial<MedicineBatch>) => void;
  deleteBatch: (medicineId: string, batchId: string) => void;
  addStockToMedicine: (medicineId: string, batchId: string, additionalQty: number, costPrice?: number, salePrice?: number) => void;
  bulkImportMedicines: (items: any[]) => { imported: number; errors: string[] };

  // Sales & POS Actions
  processSale: (saleInput: {
    customerId?: string;
    customerName: string;
    customerPhone?: string;
    customerAddress?: string;
    items: {
      medicineId: string;
      batchId: string;
      quantity: number;
      unitPrice: number;
      discountAmount?: number;
    }[];
    additionalCharges?: {
      id?: string;
      chargeName: string;
      category: string;
      isCustom?: boolean;
      amount: number;
    }[];
    discountTotal: number;
    paymentMethod: PaymentMethod;
    paymentSplits?: PaymentSplit[];
    amountPaid: number;
    notes?: string;
    autoCreateCustomer?: {
      name: string;
      phone?: string;
      address?: string;
    };
  }) => { success: boolean; sale?: Sale; error?: string };

  processSaleReturn: (
    saleId: string,
    returnItems: {
      medicineId: string;
      batchId: string;
      quantity: number;
      refundAmount: number;
      reason: string;
    }[],
    notes?: string
  ) => { success: boolean; returnRecord?: SaleReturn; error?: string };

  deleteSale: (saleId: string) => { success: boolean; error?: string };

  // Purchases
  addPurchase: (purchaseData: Omit<Purchase, 'id' | 'purchaseNumber'>) => { success: boolean; purchase?: Purchase };
  recordPurchasePayment: (purchaseId: string, amount: number) => void;
  updatePurchase: (
    purchaseId: string,
    updates: {
      supplierName: string;
      invoiceNumber: string;
      purchaseDate: string;
      totalAmount: number;
      paidAmount: number;
      paymentMethod: PaymentMethod;
      notes?: string;
    }
  ) => { success: boolean; error?: string };
  deletePurchase: (purchaseId: string) => { success: boolean; error?: string };

  // Suppliers & Customers
  addSupplier: (supplier: Omit<Supplier, 'id' | 'totalPurchases' | 'totalPaid' | 'outstandingBalance' | 'createdAt'>) => void;
  updateSupplier: (id: string, updated: Partial<Supplier>) => void;
  deleteSupplier: (id: string) => void;
  recordSupplierPayment: (supplierId: string, amount: number) => void;

  addCustomer: (
    customer: Omit<Customer, 'id' | 'totalPurchases' | 'outstandingBalance' | 'createdAt'> & {
      openingBalance?: number;
    }
  ) => { success: boolean; customer?: Customer; error?: string };
  updateCustomer: (id: string, updated: Partial<Customer>) => { success: boolean; error?: string };
  deleteCustomer: (id: string, options?: { force?: boolean }) => { success: boolean; error?: string };
  deleteCustomerPayment: (paymentId: string) => { success: boolean; error?: string };
  recordCustomerPayment: (
    customerId: string,
    amount: number,
    options?: {
      paymentMethod?: PaymentMethod;
      date?: string;
      remarks?: string;
      receiptNumber?: string;
      id?: string;
    }
  ) => { success: boolean; payment?: PaymentRecord; customer?: Customer; error?: string };

  // Expenses
  addExpense: (expense: Omit<Expense, 'id' | 'addedBy' | 'addedByName'>) => void;
  updateExpense: (id: string, updated: Partial<Expense>) => void;
  deleteExpense: (id: string) => void;

  // Stock Adjustment
  recordStockAdjustment: (adjustment: {
    medicineId: string;
    batchId: string;
    adjustedQuantity: number; // + or -
    adjustmentType: StockAdjustment['adjustmentType'];
    reason: string;
  }) => { success: boolean; error?: string };
  updateStockAdjustment: (
    id: string,
    updates: {
      adjustedQuantity: number;
      adjustmentType: StockAdjustment['adjustmentType'];
      reason: string;
    }
  ) => { success: boolean; error?: string };
  deleteStockAdjustment: (id: string) => { success: boolean; error?: string };

  // Staff Management
  addStaff: (user: Omit<User, 'id' | 'joiningDate'>) => void;
  updateStaff: (id: string, updated: Partial<User>) => void;
  toggleStaffStatus: (id: string) => void;
  deleteStaff: (id: string) => void;
  removeAllOtherStaff: () => void;

  // Notifications
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  clearNotification: (id: string) => void;

  // Settings & System
  updateSettings: (newSettings: Partial<StoreSettings>) => void;
  resetToDemoData: () => void;
  refreshData: () => Promise<void>;

  // Multi-select POS Queue (from Inventory or Quick Selection)
  queuedPosItems: { medicineId: string; quantity: number }[];
  queueMedicinesForPos: (items: { medicineId: string; quantity: number }[]) => void;
  clearQueuedPosItems: () => void;
}

const StoreContext = createContext<StoreContextType | undefined>(undefined);

// Ensure any legacy dummy or stale cache data in localStorage is wiped once for DATA_CLEAN_VERSION
function ensureCleanStorageVersion(): void {
  try {
    const ver = localStorage.getItem('pharmacare_clean_version');
    if (ver !== DATA_CLEAN_VERSION) {
      const keysToClear = [
        'pharmacare_suppliers',
        'pharmacare_customers',
        'pharmacare_sales',
        'pharmacare_returns',
        'pharmacare_purchases',
        'pharmacare_expenses',
        'pharmacare_adjustments',
        'pharmacare_stock_transactions',
        'pharmacare_audit_logs',
        'pharmacare_notifications',
        'pharmacare_deleted_ids',
      ];
      keysToClear.forEach(k => localStorage.removeItem(k));
      localStorage.setItem('pharmacare_clean_version', DATA_CLEAN_VERSION);
    }
  } catch {}
}

function isTestOrDummyId(id: unknown): boolean {
  const s = String(id || '');
  if (!s) return true;
  if (s.includes('-e2e-') || s.includes('-test-') || s === 'sal-test-dup' || s.includes('e2estaff')) {
    return true;
  }
  return false;
}

// Storage helper with fallback
function loadFromStorage<T>(key: string, fallback: T): T {
  ensureCleanStorageVersion();
  try {
    const item = localStorage.getItem(`pharmacare_${key}`);
    if (!item) return fallback;
    const parsed = JSON.parse(item);
    if (Array.isArray(parsed)) {
      return parsed.filter((row: any) => row && !isTestOrDummyId(row.id)) as unknown as T;
    }
    return parsed;
  } catch {
    return fallback;
  }
}

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, isAdmin, syncStaffList } = useAuth();

  const [settings, setSettings] = useState<StoreSettings>(() =>
    normalizeSettings(loadFromStorage('settings', INITIAL_SETTINGS))
  );
  const [medicines, setMedicines] = useState<Medicine[]>(() =>
    (loadFromStorage<any[]>('medicines', INITIAL_MEDICINES) || [])
      .map(normalizeMedicine)
      .filter((m): m is Medicine => m !== null && !isTestOrDummyId(m.id))
  );
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => loadFromStorage('suppliers', INITIAL_SUPPLIERS));
  const [customers, setCustomers] = useState<Customer[]>(() =>
    (loadFromStorage<any[]>('customers', INITIAL_CUSTOMERS) || [])
      .map(normalizeCustomer)
      .filter((c): c is Customer => c !== null && !isTestOrDummyId(c.id))
  );
  const [sales, setSales] = useState<Sale[]>(() =>
    (loadFromStorage<any[]>('sales', INITIAL_SALES) || [])
      .map(normalizeSale)
      .filter((s): s is Sale => s !== null && !isTestOrDummyId(s.id))
  );
  const [saleReturns, setSaleReturns] = useState<SaleReturn[]>(() => loadFromStorage('returns', []));
  const [purchases, setPurchases] = useState<Purchase[]>(() =>
    (loadFromStorage<any[]>('purchases', INITIAL_PURCHASES) || [])
      .map(normalizePurchase)
      .filter((p): p is Purchase => p !== null && !isTestOrDummyId(p.id))
  );
  const [expenses, setExpenses] = useState<Expense[]>(() => loadFromStorage('expenses', INITIAL_EXPENSES));
  const [adjustments, setAdjustments] = useState<StockAdjustment[]>(() => loadFromStorage('adjustments', INITIAL_ADJUSTMENTS));
  const [stockTransactions, setStockTransactions] = useState<StockTransaction[]>(() =>
    (loadFromStorage<any[]>('stock_transactions', []) || [])
      .map(normalizeStockTransaction)
      .filter((t): t is StockTransaction => t !== null && !isTestOrDummyId(t.id))
  );
  const [payments, setPayments] = useState<PaymentRecord[]>(() =>
    (loadFromStorage<any[]>('payments', []) || [])
      .map(normalizePayment)
      .filter((p): p is PaymentRecord => p !== null && !isTestOrDummyId(p.id))
  );
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(() =>
    (loadFromStorage<any[]>('audit_logs', INITIAL_AUDIT_LOGS) || [])
      .map(normalizeAuditLog)
      .filter((l): l is AuditLog => l !== null && !isTestOrDummyId(l.id))
  );
  const [notifications, setNotifications] = useState<PharmacyNotification[]>(() =>
    (loadFromStorage<any[]>('notifications', INITIAL_NOTIFICATIONS) || [])
      .map(normalizeNotification)
      .filter((n): n is PharmacyNotification => n !== null && !isTestOrDummyId(n.id))
  );
  const [staffMembers, setStaffMembers] = useState<User[]>(() =>
    normalizeStaffList(loadFromStorage('staff', INITIAL_USERS))
  );

  const medicinesRef = useRef<Medicine[]>(medicines);
  useEffect(() => {
    medicinesRef.current = medicines;
  }, [medicines]);

  const salesRef = useRef<Sale[]>(sales);
  useEffect(() => {
    salesRef.current = sales;
  }, [sales]);

  const purchasesRef = useRef<Purchase[]>(purchases);
  useEffect(() => {
    purchasesRef.current = purchases;
  }, [purchases]);

  const customersRef = useRef<Customer[]>(customers);
  useEffect(() => {
    customersRef.current = customers;
  }, [customers]);

  const staffMembersRef = useRef<User[]>(staffMembers);
  useEffect(() => {
    staffMembersRef.current = staffMembers;
  }, [staffMembers]);

  // Connectivity & Sync States
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [isHydrating, setIsHydrating] = useState<boolean>(true);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [offlineSyncStatus, setOfflineSyncStatus] = useState<'synced' | 'syncing' | 'offline' | 'pending'>('synced');
  const [backupSnapshots, setBackupSnapshots] = useState<BackupSnapshot[]>([]);
  const [queuedPosItems, setQueuedPosItems] = useState<{ medicineId: string; quantity: number }[]>([]);

  const queueMedicinesForPos = (items: { medicineId: string; quantity: number }[]) => {
    setQueuedPosItems(prev => {
      const merged = [...prev];
      items.forEach(incoming => {
        const existingIdx = merged.findIndex(m => m.medicineId === incoming.medicineId);
        if (existingIdx >= 0) {
          merged[existingIdx] = {
            ...merged[existingIdx],
            quantity: merged[existingIdx].quantity + incoming.quantity,
          };
        } else {
          merged.push({ ...incoming });
        }
      });
      return merged;
    });
  };

  const clearQueuedPosItems = () => {
    setQueuedPosItems([]);
  };

  const hasHydratedFromServer = useRef(false);
  const hasCheckedUnsyncedLocalMeds = useRef(false);
  const staffForceReplaceRef = useRef(false);
  const localDirtyVersionRef = useRef(0);
  const lastSyncedVersionRef = useRef(0);
  const lastLocalMutationAtRef = useRef(0);

  const markLocalDirty = (): number => {
    localDirtyVersionRef.current += 1;
    lastLocalMutationAtRef.current = Date.now();
    return localDirtyVersionRef.current;
  };

  const ackDedicatedMutation = (versionAtStart: number) => {
    lastSyncedVersionRef.current = Math.max(lastSyncedVersionRef.current, versionAtStart);
  };

  const getAuthHeaders = (): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (currentUser?.id) {
      headers['X-User-Id'] = currentUser.id;
      headers['X-User-Role'] = currentUser.role || 'staff';
      return headers;
    }
    try {
      const raw = sessionStorage.getItem('pharmacare_auth_session_v2');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.id) {
          headers['X-User-Id'] = String(parsed.id);
          headers['X-User-Role'] = String(parsed.role || 'staff');
        }
      }
    } catch {}
    return headers;
  };

  // Connectivity Listener
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      syncOfflineQueue();
    };
    const handleOffline = () => {
      setIsOnline(false);
      setOfflineSyncStatus('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Check pending offline queue count
  const refreshPendingQueueCount = async () => {
    try {
      const queue = await getPendingSalesQueue();
      setPendingSyncCount(queue.length);
      if (queue.length > 0) {
        setOfflineSyncStatus(isOnline ? 'pending' : 'offline');
      } else {
        setOfflineSyncStatus(isOnline ? 'synced' : 'offline');
      }
    } catch {
      setPendingSyncCount(0);
    }
  };

  useEffect(() => {
    refreshPendingQueueCount();
  }, [sales]);

  // Helper to merge arrays by ID when local unsynced mutations are still in flight
  const mergeById = <T extends { id: string }>(
    olderArr: T[] = [],
    newerArr: T[] = [],
    deletedSet: Set<string> = new Set()
  ): T[] => {
    const map = new Map<string, T>();
    olderArr.forEach(item => {
      if (item && item.id && !deletedSet.has(item.id) && !isTestOrDummyId(item.id)) map.set(item.id, item);
    });
    newerArr.forEach(item => {
      if (item && item.id && !deletedSet.has(item.id) && !isTestOrDummyId(item.id)) map.set(item.id, item);
    });
    return Array.from(map.values());
  };

  const isSameJson = (a: unknown, b: unknown): boolean => {
    if (a === b) return true;
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch {
      return false;
    }
  };

  const deletedRecordIdsRef = useRef<Set<string>>(new Set());

  const recordDeletedId = (id: string) => {
    deletedRecordIdsRef.current.add(id);
    try {
      localStorage.setItem('pharmacare_deleted_ids', JSON.stringify(Array.from(deletedRecordIdsRef.current)));
    } catch {}
  };

  // Pull and sync latest state from same-origin SQL Backend API (/api/state)
  const pullLatestDatabaseState = async (force = false): Promise<boolean> => {
    if (!force && Date.now() - lastLocalMutationAtRef.current < 4500) {
      return false;
    }

    const fetchStartedDirtyVersion = localDirtyVersionRef.current;
    const fetchStartedAt = Date.now();

    const applyIncomingState = (d: any) => {
      if (!d) return;
      const mutatedDuringFetch =
        localDirtyVersionRef.current !== fetchStartedDirtyVersion ||
        Date.now() - lastLocalMutationAtRef.current < 5000;
      const hasUnsyncedLocalEdits =
        localDirtyVersionRef.current > lastSyncedVersionRef.current || mutatedDuringFetch;

      // Trust server's authoritative deletedIds list so old browser cache never hides active server medicines
      if (Array.isArray(d.deletedIds)) {
        const serverDelSet = new Set<string>(d.deletedIds.map(String));
        if (!hasUnsyncedLocalEdits) {
          deletedRecordIdsRef.current = serverDelSet;
        } else {
          serverDelSet.forEach(id => deletedRecordIdsRef.current.add(id));
        }
        try {
          localStorage.setItem('pharmacare_deleted_ids', JSON.stringify(Array.from(deletedRecordIdsRef.current)));
        } catch {}
      }
      const delSet = deletedRecordIdsRef.current;

      if (d.settings) {
        const cleanSettings = normalizeSettings(d.settings);
        setSettings(prev => {
          if (isSameJson(prev, cleanSettings)) return prev;
          try {
            localStorage.setItem('pharmacare_settings', JSON.stringify(cleanSettings));
          } catch {}
          return cleanSettings;
        });
      }

      if (Array.isArray(d.medicines)) {
        const cleanIncomingMeds = d.medicines
          .map(normalizeMedicine)
          .filter((m: Medicine | null): m is Medicine => m !== null && !delSet.has(m.id) && !isTestOrDummyId(m.id));

        // On first boot, if this device (e.g. staff mobile) had a real medicine saved in localStorage
        // while offline or cached that is not on the server yet and not deleted, upload it automatically
        if (!hasCheckedUnsyncedLocalMeds.current) {
          hasCheckedUnsyncedLocalMeds.current = true;
          const serverMedIds = new Set(cleanIncomingMeds.map((m: Medicine) => m.id));
          const localOnlyRealMeds = medicinesRef.current.filter(
            m => m && m.id && !serverMedIds.has(m.id) && !delSet.has(m.id) && !isTestOrDummyId(m.id)
          );
          if (localOnlyRealMeds.length > 0) {
            localOnlyRealMeds.forEach(med => {
              fetch('/api/medicine', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify(med),
              }).catch(() => {});
            });
          }
        }

        setMedicines(prev => {
          const next = hasUnsyncedLocalEdits
            ? mergeById(cleanIncomingMeds, prev, delSet)
            : cleanIncomingMeds;
          medicinesRef.current = next;
          try {
            localStorage.setItem('pharmacare_medicines', JSON.stringify(next));
          } catch {}
          if (isSameJson(prev, next)) return prev;
          return next;
        });
      }

      if (Array.isArray(d.suppliers)) {
        const cleanIncoming = d.suppliers.filter((s: any) => s && s.id && !delSet.has(s.id) && !isTestOrDummyId(s.id));
        setSuppliers(prev => {
          const next = hasUnsyncedLocalEdits
            ? mergeById(cleanIncoming, prev, delSet)
            : cleanIncoming;
          try {
            localStorage.setItem('pharmacare_suppliers', JSON.stringify(next));
          } catch {}
          if (isSameJson(prev, next)) return prev;
          return next;
        });
      }

      if (Array.isArray(d.customers)) {
        const cleanIncoming = d.customers
          .map(normalizeCustomer)
          .filter((c: Customer | null): c is Customer => c !== null && !delSet.has(c.id) && !isTestOrDummyId(c.id));
        setCustomers(prev => {
          const next = hasUnsyncedLocalEdits
            ? mergeById(cleanIncoming, prev, delSet)
            : cleanIncoming;
          try {
            localStorage.setItem('pharmacare_customers', JSON.stringify(next));
          } catch {}
          if (isSameJson(prev, next)) return prev;
          return next;
        });
      }

      if (Array.isArray(d.sales)) {
        const cleanSales = d.sales
          .map(normalizeSale)
          .filter((s: Sale | null): s is Sale => s !== null && !delSet.has(s.id) && !isTestOrDummyId(s.id));
        setSales(prev => {
          const next = hasUnsyncedLocalEdits
            ? mergeById(cleanSales, prev, delSet)
            : cleanSales;
          try {
            localStorage.setItem('pharmacare_sales', JSON.stringify(next));
          } catch {}
          if (isSameJson(prev, next)) return prev;
          return next;
        });
      }

      if (Array.isArray(d.saleReturns)) {
        const cleanReturns = d.saleReturns.filter((r: any) => r && r.id && !delSet.has(r.id) && !isTestOrDummyId(r.id));
        setSaleReturns(prev => {
          const next = hasUnsyncedLocalEdits
            ? mergeById(cleanReturns, prev, delSet)
            : cleanReturns;
          try {
            localStorage.setItem('pharmacare_returns', JSON.stringify(next));
          } catch {}
          if (isSameJson(prev, next)) return prev;
          return next;
        });
      }

      if (Array.isArray(d.purchases)) {
        const cleanPurchases = d.purchases
          .map(normalizePurchase)
          .filter((p: Purchase | null): p is Purchase => p !== null && !delSet.has(p.id) && !isTestOrDummyId(p.id));
        setPurchases(prev => {
          const next = hasUnsyncedLocalEdits
            ? mergeById(cleanPurchases, prev, delSet)
            : cleanPurchases;
          try {
            localStorage.setItem('pharmacare_purchases', JSON.stringify(next));
          } catch {}
          if (isSameJson(prev, next)) return prev;
          return next;
        });
      }

      if (Array.isArray(d.expenses)) {
        const cleanExpenses = d.expenses.filter((e: any) => e && e.id && !delSet.has(e.id) && !isTestOrDummyId(e.id));
        setExpenses(prev => {
          const next = hasUnsyncedLocalEdits
            ? mergeById(cleanExpenses, prev, delSet)
            : cleanExpenses;
          try {
            localStorage.setItem('pharmacare_expenses', JSON.stringify(next));
          } catch {}
          if (isSameJson(prev, next)) return prev;
          return next;
        });
      }

      if (Array.isArray(d.adjustments)) {
        const cleanAdjustments = d.adjustments.filter((a: any) => a && a.id && !delSet.has(a.id) && !isTestOrDummyId(a.id));
        setAdjustments(prev => {
          const next = hasUnsyncedLocalEdits
            ? mergeById(cleanAdjustments, prev, delSet)
            : cleanAdjustments;
          try {
            localStorage.setItem('pharmacare_adjustments', JSON.stringify(next));
          } catch {}
          if (isSameJson(prev, next)) return prev;
          return next;
        });
      }

      if (Array.isArray(d.stockTransactions)) {
        const cleanStx = d.stockTransactions
          .map(normalizeStockTransaction)
          .filter((t: StockTransaction | null): t is StockTransaction => t !== null && !delSet.has(t.id) && !isTestOrDummyId(t.id));
        setStockTransactions(prev => {
          const localRestocks = prev.filter(t => t.type === 'restock' && !delSet.has(t.id));
          const mergedBase = hasUnsyncedLocalEdits
            ? mergeById(cleanStx, prev, delSet)
            : mergeById(cleanStx, localRestocks, delSet);
          try {
            localStorage.setItem('pharmacare_stock_transactions', JSON.stringify(mergedBase));
          } catch {}
          if (isSameJson(prev, mergedBase)) return prev;
          return mergedBase;
        });
      }

      if (Array.isArray(d.payments)) {
        const cleanPayments = d.payments
          .map(normalizePayment)
          .filter((p: PaymentRecord | null): p is PaymentRecord => p !== null && !delSet.has(p.id) && !isTestOrDummyId(p.id));
        setPayments(prev => {
          const next = hasUnsyncedLocalEdits
            ? mergeById(cleanPayments, prev, delSet)
            : cleanPayments;
          try {
            localStorage.setItem('pharmacare_payments', JSON.stringify(next));
          } catch {}
          if (isSameJson(prev, next)) return prev;
          return next;
        });
      }

      if (Array.isArray(d.auditLogs)) {
        const cleanLogs = d.auditLogs
          .map(normalizeAuditLog)
          .filter((l: AuditLog | null): l is AuditLog => l !== null && !delSet.has(l.id) && !isTestOrDummyId(l.id));
        setAuditLogs(prev => {
          const next = hasUnsyncedLocalEdits
            ? mergeById(cleanLogs, prev, delSet)
            : cleanLogs;
          try {
            localStorage.setItem('pharmacare_audit_logs', JSON.stringify(next));
          } catch {}
          if (isSameJson(prev, next)) return prev;
          return next;
        });
      }

      if (Array.isArray(d.notifications)) {
        const cleanNotifs = d.notifications
          .map(normalizeNotification)
          .filter((n: PharmacyNotification | null): n is PharmacyNotification => n !== null && !delSet.has(n.id) && !isTestOrDummyId(n.id));
        setNotifications(prev => {
          const next = hasUnsyncedLocalEdits
            ? mergeById(cleanNotifs, prev, delSet)
            : cleanNotifs;
          try {
            localStorage.setItem('pharmacare_notifications', JSON.stringify(next));
          } catch {}
          if (isSameJson(prev, next)) return prev;
          return next;
        });
      }

      if (Array.isArray(d.staffMembers) && d.staffMembers.length > 0) {
        const incomingStaff = normalizeStaffList(
          d.staffMembers.filter((u: any) => u && u.id && !delSet.has(u.id) && !isTestOrDummyId(u.id))
        );
        staffForceReplaceRef.current = !hasUnsyncedLocalEdits;
        setStaffMembers(prevLocal => {
          const nextStaff = normalizeStaffList(
            hasUnsyncedLocalEdits
              ? mergeById<User>(incomingStaff, prevLocal, delSet)
              : incomingStaff
          );
          staffMembersRef.current = nextStaff;
          try {
            localStorage.setItem('pharmacare_staff', JSON.stringify(nextStaff));
          } catch {}
          if (isSameJson(prevLocal, nextStaff)) return prevLocal;
          return nextStaff;
        });
      }
    };

    try {
      const res = await fetch('/api/state', {
        cache: 'no-store',
        headers: {
          ...getAuthHeaders(),
          Accept: 'application/json',
        },
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.success && json?.data) {
          // If a local mutation occurred while this poll was in flight, do NOT overwrite with stale server data
          if (
            localDirtyVersionRef.current !== fetchStartedDirtyVersion ||
            lastLocalMutationAtRef.current >= fetchStartedAt - 1000
          ) {
            return false;
          }
          hasHydratedFromServer.current = true;
          applyIncomingState(json.data);
          return true;
        }
      }
    } catch {}
    return false;
  };

  // Initial Boot + Force Re-sync whenever Owner or Staff logs in / out (critical for Incognito sessions)
  useEffect(() => {
    let active = true;
    setIsHydrating(true);
    pullLatestDatabaseState(true)
      .then(ok => {
        if (!active) return;
        if (ok) {
          hasHydratedFromServer.current = true;
        }
        if (currentUser && isAdmin) {
          fetchBackupSnapshots();
        }
        if (typeof navigator === 'undefined' || navigator.onLine) {
          syncOfflineQueue();
        }
      })
      .finally(() => {
        if (active) setIsHydrating(false);
      });
    return () => {
      active = false;
    };
  }, [currentUser?.id]);

  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'pharmacare_medicines' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            const cleanMeds = parsed
              .map(normalizeMedicine)
              .filter((m): m is Medicine => m !== null);
            setMedicines(prev => mergeById(prev, cleanMeds, deletedRecordIdsRef.current));
          }
        } catch {}
      } else if (e.key === 'pharmacare_sales' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            const cleanSales = parsed
              .map(normalizeSale)
              .filter((s): s is Sale => s !== null);
            setSales(prev => mergeById(prev, cleanSales, deletedRecordIdsRef.current));
          }
        } catch {}
      } else if (e.key === 'pharmacare_deleted_ids' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            parsed.forEach((id: string) => recordDeletedId(id));
            setMedicines(prev => prev.filter(m => !deletedRecordIdsRef.current.has(m.id)));
          }
        } catch {}
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        pullLatestDatabaseState();
      }
    };

    // Fast 2.5-second polling interval for cross-device cloud updates
    const interval = setInterval(() => {
      if (navigator.onLine) {
        pullLatestDatabaseState();
      }
    }, 2500);

    // Real-Time WebSocket connection to /ws when running on Node Express; stops cleanly on Apache/PHP hosting
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let isUnmounted = false;
    let wsEverConnected = false;
    let wsAttempts = 0;

    const connectWebSocket = () => {
      if (isUnmounted || typeof window === 'undefined') return;
      if (!wsEverConnected && wsAttempts >= 2) return;
      wsAttempts += 1;
      try {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws`;
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          wsEverConnected = true;
          wsAttempts = 0;
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(String(event.data));
            if ((msg.type === 'DB_UPDATED' || msg.type === 'CONNECTED') && msg.data) {
              const d = msg.data;
              const hasUnsyncedLocalEdits =
                localDirtyVersionRef.current > lastSyncedVersionRef.current ||
                Date.now() - lastLocalMutationAtRef.current < 5000;
              if (Array.isArray(d.deletedIds)) {
                d.deletedIds.forEach((id: string) => recordDeletedId(id));
              }
              const delSet = deletedRecordIdsRef.current;
              if (d.settings) {
                const cleanSettings = normalizeSettings(d.settings);
                setSettings(prev => (isSameJson(prev, cleanSettings) ? prev : cleanSettings));
              }
              if (Array.isArray(d.medicines)) {
                const incomingMeds = d.medicines
                  .filter((m: any) => m && !delSet.has(m.id))
                  .map(normalizeMedicine)
                  .filter((m: Medicine | null): m is Medicine => m !== null);
                setMedicines(prev => {
                  const next = hasUnsyncedLocalEdits
                    ? mergeById(incomingMeds, prev, delSet)
                    : mergeById(prev, incomingMeds, delSet);
                  medicinesRef.current = next;
                  return isSameJson(prev, next) ? prev : next;
                });
              }
              if (Array.isArray(d.suppliers)) {
                const incoming = d.suppliers.filter((s: any) => s && !delSet.has(s.id));
                setSuppliers(prev => {
                  const next = hasUnsyncedLocalEdits
                    ? mergeById(incoming, prev, delSet)
                    : mergeById(prev, incoming, delSet);
                  return isSameJson(prev, next) ? prev : next;
                });
              }
              if (Array.isArray(d.customers)) {
                const incoming = d.customers
                  .map(normalizeCustomer)
                  .filter((c: Customer | null): c is Customer => c !== null && !delSet.has(c.id));
                setCustomers(prev => {
                  const next = hasUnsyncedLocalEdits
                    ? mergeById(incoming, prev, delSet)
                    : mergeById(prev, incoming, delSet);
                  return isSameJson(prev, next) ? prev : next;
                });
              }
              if (Array.isArray(d.sales)) {
                const incoming = d.sales
                  .filter((s: any) => s && !delSet.has(s.id))
                  .map(normalizeSale)
                  .filter((s: Sale | null): s is Sale => s !== null);
                setSales(prev => {
                  const next = hasUnsyncedLocalEdits
                    ? mergeById(incoming, prev, delSet)
                    : mergeById(prev, incoming, delSet);
                  return isSameJson(prev, next) ? prev : next;
                });
              }
              if (Array.isArray(d.saleReturns)) {
                setSaleReturns(prev => {
                  const next = hasUnsyncedLocalEdits
                    ? mergeById(d.saleReturns, prev, delSet)
                    : mergeById(prev, d.saleReturns, delSet);
                  return isSameJson(prev, next) ? prev : next;
                });
              }
              if (Array.isArray(d.purchases)) {
                const cleanIncoming = d.purchases
                  .map(normalizePurchase)
                  .filter((p: Purchase | null): p is Purchase => p !== null && !delSet.has(p.id) && !isTestOrDummyId(p.id));
                setPurchases(prev => {
                  const next = hasUnsyncedLocalEdits
                    ? mergeById(cleanIncoming, prev, delSet)
                    : cleanIncoming;
                  return isSameJson(prev, next) ? prev : next;
                });
              }
              if (Array.isArray(d.expenses)) {
                const incoming = d.expenses.filter((e: any) => e && !delSet.has(e.id));
                setExpenses(prev => {
                  const next = hasUnsyncedLocalEdits
                    ? mergeById(incoming, prev, delSet)
                    : mergeById(prev, incoming, delSet);
                  return isSameJson(prev, next) ? prev : next;
                });
              }
              if (Array.isArray(d.adjustments)) {
                const cleanIncoming = d.adjustments.filter((a: any) => a && a.id && !delSet.has(a.id) && !isTestOrDummyId(a.id));
                setAdjustments(prev => {
                  const next = hasUnsyncedLocalEdits
                    ? mergeById(cleanIncoming, prev, delSet)
                    : cleanIncoming;
                  return isSameJson(prev, next) ? prev : next;
                });
              }
              if (Array.isArray(d.stockTransactions)) {
                const incoming = d.stockTransactions
                  .map(normalizeStockTransaction)
                  .filter((t: StockTransaction | null): t is StockTransaction => t !== null && !delSet.has(t.id));
                setStockTransactions(prev => {
                  const next = hasUnsyncedLocalEdits
                    ? mergeById(incoming, prev, delSet)
                    : mergeById(prev, incoming, delSet);
                  return isSameJson(prev, next) ? prev : next;
                });
              }
              if (Array.isArray(d.payments)) {
                const incoming = d.payments
                  .map(normalizePayment)
                  .filter((p: PaymentRecord | null): p is PaymentRecord => p !== null && !delSet.has(p.id));
                setPayments(prev => {
                  const next = hasUnsyncedLocalEdits
                    ? mergeById(incoming, prev, delSet)
                    : mergeById(prev, incoming, delSet);
                  return isSameJson(prev, next) ? prev : next;
                });
              }
              if (Array.isArray(d.auditLogs)) {
                const incoming = d.auditLogs
                  .map(normalizeAuditLog)
                  .filter((l: AuditLog | null): l is AuditLog => l !== null);
                setAuditLogs(prev => {
                  const next = hasUnsyncedLocalEdits
                    ? mergeById(incoming, prev, delSet)
                    : mergeById(prev, incoming, delSet);
                  return isSameJson(prev, next) ? prev : next;
                });
              }
              if (Array.isArray(d.staffMembers) && d.staffMembers.length > 0) {
                const incomingStaff = normalizeStaffList(d.staffMembers.filter((u: any) => u && !delSet.has(u.id)));
                staffForceReplaceRef.current = !hasUnsyncedLocalEdits;
                setStaffMembers(prev => {
                  const nextStaff = normalizeStaffList(
                    hasUnsyncedLocalEdits
                      ? mergeById<User>(incomingStaff, prev, delSet)
                      : mergeById<User>(prev, incomingStaff, delSet)
                  );
                  staffMembersRef.current = nextStaff;
                  if (isSameJson(prev, nextStaff)) return prev;
                  try {
                    localStorage.setItem('pharmacare_staff', JSON.stringify(nextStaff));
                  } catch {}
                  return nextStaff;
                });
              }
            }
          } catch {}
        };

        ws.onclose = () => {
          if (!isUnmounted && (wsEverConnected || wsAttempts < 2)) {
            reconnectTimer = setTimeout(connectWebSocket, 3000);
          }
        };

        ws.onerror = () => {
          try {
            ws?.close();
          } catch {}
        };
      } catch {}
    };

    // Check backend engine once; only open /ws WebSocket on Express server (avoids wss:// error logs on PHP/Apache)
    fetch('/api/db-status', { cache: 'no-store' })
      .then(res => (res.ok ? res.json() : null))
      .then(info => {
        if (!isUnmounted && info && info.storageEngine === 'server_local_disk') {
          connectWebSocket();
        }
      })
      .catch(() => {});

    // Instant cross-tab & cross-account sync on same device (0ms)
    let bc: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('pharmacare_erp_realtime_sync');
        bc.onmessage = (event) => {
          if (event.data?.type === 'MEDICINE_SYNC' && event.data?.medicine) {
            const incomingMed = normalizeMedicine(event.data.medicine);
            if (!incomingMed) return;
            deletedRecordIdsRef.current.delete(incomingMed.id);
            setMedicines(prev => {
              const next = [incomingMed, ...prev.filter(m => m.id !== incomingMed.id)];
              try {
                localStorage.setItem('pharmacare_medicines', JSON.stringify(next));
              } catch {}
              return next;
            });
          } else if (event.data?.type === 'MEDICINE_DELETE' && event.data?.id) {
            recordDeletedId(event.data.id);
            setMedicines(prev => {
              const next = prev.filter(m => m.id !== event.data.id);
              try {
                localStorage.setItem('pharmacare_medicines', JSON.stringify(next));
              } catch {}
              return next;
            });
          } else if (event.data?.type === 'FULL_REFRESH') {
            pullLatestDatabaseState();
          }
        };
      }
    } catch {}

    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      isUnmounted = true;
      clearInterval(interval);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try { ws?.close(); } catch {}
      try { bc?.close(); } catch {}
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, []);

  // Keep AuthContext availableUsers synchronized whenever staffMembers state updates after hydration
  useEffect(() => {
    if (!hasHydratedFromServer.current && staffMembers.length <= 1) {
      return;
    }
    const shouldForceReplace = staffForceReplaceRef.current;
    staffForceReplaceRef.current = false;
    try {
      localStorage.setItem('pharmacare_staff', JSON.stringify(staffMembers));
    } catch {}
    syncStaffList(staffMembers, shouldForceReplace ? { forceReplace: true } : undefined);
  }, [staffMembers]);

  // Cache medicines in IndexedDB whenever medicines update
  useEffect(() => {
    cacheMedicinesOffline(medicines);
  }, [medicines]);

  // Sync to localStorage
  useEffect(() => { localStorage.setItem('pharmacare_settings', JSON.stringify(settings)); }, [settings]);
  useEffect(() => { localStorage.setItem('pharmacare_medicines', JSON.stringify(medicines)); }, [medicines]);
  useEffect(() => { localStorage.setItem('pharmacare_suppliers', JSON.stringify(suppliers)); }, [suppliers]);
  useEffect(() => { localStorage.setItem('pharmacare_customers', JSON.stringify(customers)); }, [customers]);
  useEffect(() => { localStorage.setItem('pharmacare_sales', JSON.stringify(sales)); }, [sales]);
  useEffect(() => { localStorage.setItem('pharmacare_returns', JSON.stringify(saleReturns)); }, [saleReturns]);
  useEffect(() => { localStorage.setItem('pharmacare_purchases', JSON.stringify(purchases)); }, [purchases]);
  useEffect(() => { localStorage.setItem('pharmacare_expenses', JSON.stringify(expenses)); }, [expenses]);
  useEffect(() => { localStorage.setItem('pharmacare_adjustments', JSON.stringify(adjustments)); }, [adjustments]);
  useEffect(() => { localStorage.setItem('pharmacare_stock_transactions', JSON.stringify(stockTransactions)); }, [stockTransactions]);
  useEffect(() => { localStorage.setItem('pharmacare_payments', JSON.stringify(payments)); }, [payments]);
  useEffect(() => { localStorage.setItem('pharmacare_audit_logs', JSON.stringify(auditLogs)); }, [auditLogs]);
  useEffect(() => { localStorage.setItem('pharmacare_notifications', JSON.stringify(notifications)); }, [notifications]);

  // Dedicated atomic endpoints (/api/medicine, /api/sale, /api/purchase, /api/staff, etc.)
  // handle all database mutations directly so stale client localStorage never overwrites server state.

  // Helper to append audit log
  const logActivity = (action: string, description: string, details?: Record<string, any>) => {
    const newLog: AuditLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      action,
      description,
      userId: currentUser?.id || 'system',
      userName: currentUser?.fullName || 'System Automated',
      userRole: currentUser?.role || 'admin',
      timestamp: new Date().toLocaleString('en-PK', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      details,
    };
    setAuditLogs(prev => [newLog, ...prev]);
  };

  // Helper to add notification
  const addNotification = (
    type: PharmacyNotification['type'],
    title: string,
    message: string,
    severity: PharmacyNotification['severity'] = 'info',
    referenceId?: string
  ) => {
    const newNotif: PharmacyNotification = {
      id: `notif-${Date.now()}`,
      type,
      title,
      message,
      date: getStoreTodayDateStr(),
      timestamp: new Date().toLocaleString('en-PK', { timeZone: 'Asia/Karachi' }),
      read: false,
      severity,
      referenceId,
    };
    setNotifications(prev => [newNotif, ...prev]);
  };

  // Background Sync Queue Engine
  const syncOfflineQueue = async (): Promise<{ synced: number; conflicts: number }> => {
    setOfflineSyncStatus('syncing');
    let synced = 0;
    let conflicts = 0;

    try {
      const queue = await getPendingSalesQueue();
      if (queue.length === 0) {
        setOfflineSyncStatus('synced');
        setPendingSyncCount(0);
        return { synced: 0, conflicts: 0 };
      }

      for (const item of queue) {
        try {
          const res = await fetch('/api/sale', {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify(item.saleData),
          });

          const resJson = await res.json().catch(() => null);
          if (res.ok) {
            if (resJson?.sale?.id) {
              const serverSale = normalizeSale(resJson.sale);
              if (serverSale) {
                setSales(prev => {
                  const next = prev.map(s => (s.id === serverSale.id ? serverSale : s));
                  salesRef.current = next;
                  try {
                    localStorage.setItem('pharmacare_sales', JSON.stringify(next));
                  } catch {}
                  return next;
                });
              }
            }
            await removePendingSale(item.offlineId);
            synced++;
          } else {
            if (res.status === 409 && resJson?.duplicate) {
              // Already exists on server, safe to remove from local queue
              await removePendingSale(item.offlineId);
              synced++;
            } else {
              conflicts++;
              console.warn(`Sync conflict on sale ${item.offlineId}:`, resJson?.error);
            }
          }
        } catch {
          conflicts++;
        }
      }

      await refreshPendingQueueCount();
      setOfflineSyncStatus(conflicts > 0 ? 'pending' : 'synced');
      return { synced, conflicts };
    } catch {
      setOfflineSyncStatus('offline');
      return { synced, conflicts };
    }
  };

  // Backup & Restore
  const fetchBackupSnapshots = async () => {
    try {
      const res = await fetch('/api/backups');
      const data = await res.json();
      if (data.success && Array.isArray(data.snapshots)) {
        setBackupSnapshots(data.snapshots);
      }
    } catch {}
  };

  const createInstantSnapshot = async (comment = 'Manual User Backup'): Promise<boolean> => {
    try {
      const res = await fetch('/api/backups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ comment }),
      });
      const data = await res.json();
      if (data.success) {
        logActivity('BACKUP_CREATED', `Created database snapshot: ${data.filename}`);
        await fetchBackupSnapshots();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const restoreSnapshot = async (filename: string): Promise<boolean> => {
    try {
      const res = await fetch('/api/backups/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename }),
      });
      const data = await res.json();
      if (data.success) {
        // Reload state from server
        const stateRes = await fetch('/api/state');
        const stateData = await stateRes.json();
        if (stateData.success && stateData.data) {
          const d = stateData.data;
          if (d.settings) setSettings(d.settings);
          if (d.medicines) setMedicines(d.medicines);
          if (d.suppliers) setSuppliers(d.suppliers);
          if (d.customers) setCustomers(d.customers);
          if (d.sales) setSales(d.sales);
          if (d.saleReturns) setSaleReturns(d.saleReturns);
          if (d.purchases) setPurchases(d.purchases);
          if (d.expenses) setExpenses(d.expenses);
          if (d.payments) setPayments(d.payments);
        }
        logActivity('BACKUP_RESTORED', `Restored database from snapshot ${filename}`);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  // Medicine Actions
  const addMedicine = (
    medicineData: Omit<Medicine, 'id' | 'totalQuantity'>,
    initialBatch?: Partial<MedicineBatch>
  ): Medicine => {
    const medId = `med-${Date.now()}`;
    const batches: MedicineBatch[] = [];

    if (initialBatch && initialBatch.batchNumber) {
      batches.push({
        id: `bat-${Date.now()}`,
        medicineId: medId,
        batchNumber: initialBatch.batchNumber,
        purchasePrice: Number(initialBatch.purchasePrice || 0),
        salePrice: Number(initialBatch.salePrice || 0),
        wholesalePrice: Number(initialBatch.wholesalePrice || initialBatch.salePrice || 0),
        quantity: Number(initialBatch.quantity || 0),
        initialQuantity: Number(initialBatch.quantity || 0),
        mfgDate: initialBatch.mfgDate || getStoreTodayDateStr(),
        expiryDate: initialBatch.expiryDate || new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString().split('T')[0],
        supplierId: initialBatch.supplierId,
        supplierName: initialBatch.supplierName,
        receivedDate: getStoreTodayDateStr(),
      });
    }

    const totalQuantity = batches.reduce((sum, b) => sum + b.quantity, 0);
    const resolvedFixedSalePrice =
      medicineData.fixedSalePrice !== undefined
        ? Number(medicineData.fixedSalePrice)
        : initialBatch?.salePrice !== undefined
        ? Number(initialBatch.salePrice)
        : batches[0]?.salePrice || 0;
    const resolvedFixedPurchasePrice =
      medicineData.fixedPurchasePrice !== undefined
        ? Number(medicineData.fixedPurchasePrice)
        : initialBatch?.purchasePrice !== undefined
        ? Number(initialBatch.purchasePrice)
        : batches[0]?.purchasePrice || 0;

    const syncedBatches = batches.map(b => ({
      ...b,
      salePrice: resolvedFixedSalePrice > 0 ? resolvedFixedSalePrice : b.salePrice,
      purchasePrice: resolvedFixedPurchasePrice > 0 ? resolvedFixedPurchasePrice : b.purchasePrice,
    }));

    const newMed: Medicine = {
      ...medicineData,
      id: medId,
      createdBy: currentUser?.id || 'usr-owner-1',
      fixedSalePrice: resolvedFixedSalePrice,
      fixedPurchasePrice: resolvedFixedPurchasePrice,
      batches: syncedBatches,
      totalQuantity,
      status: 'active',
    };

    deletedRecordIdsRef.current.delete(medId);
    try {
      localStorage.setItem('pharmacare_deleted_ids', JSON.stringify(Array.from(deletedRecordIdsRef.current)));
    } catch {}

    const nextMedicines = [newMed, ...medicinesRef.current.filter(m => m.id !== medId)];
    medicinesRef.current = nextMedicines;
    const ver = markLocalDirty();
    setMedicines(nextMedicines);
    try {
      localStorage.setItem('pharmacare_medicines', JSON.stringify(nextMedicines));
    } catch {}

    fetch('/api/medicine', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(newMed),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          pushCloudMedicineRealtime(newMed).catch(() => {});
        }
      })
      .catch(() => {});

    logActivity('MEDICINE_ADDED', `Added new medicine: ${newMed.name} (${newMed.strength}) - Fixed Price Rs. ${resolvedFixedSalePrice}`, { medId });
    addNotification('stock_adjustment', 'New Medicine Registered', `${newMed.name} added to inventory catalog at Fixed Price Rs. ${resolvedFixedSalePrice}.`, 'info', medId);
    return newMed;
  };

  const syncUpdatedMedicineToServer = (
    med: Medicine,
    ver: number,
    meta?: {
      restockTransaction?: StockTransaction;
      inwardAuditLog?: {
        id?: string;
        action: string;
        description: string;
        details?: Record<string, any>;
      };
    }
  ) => {
    const payload: Record<string, any> = { ...med };
    if (meta?.restockTransaction) {
      payload._restockTransaction = meta.restockTransaction;
    }
    if (meta?.inwardAuditLog) {
      payload._inwardAuditLog = {
        ...meta.inwardAuditLog,
        userId: currentUser?.id || 'usr-owner-1',
        userName: currentUser?.fullName || 'Store Owner',
        userRole: currentUser?.role || 'admin',
        timestamp: new Date().toISOString(),
      };
    }
    fetch(`/api/medicine/${encodeURIComponent(med.id)}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    })
      .then(async res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          return;
        }
        if (res.status === 404) {
          const postRes = await fetch('/api/medicine', {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify(payload),
          });
          if (postRes.ok) ackDedicatedMutation(ver);
        }
      })
      .catch(() => {});
    pushCloudMedicineRealtime(med).catch(() => {});
  };

  const updateMedicine = (id: string, updated: Partial<Medicine>) => {
    const ver = markLocalDirty();
    let updatedTarget: Medicine | null = null;
    const next = medicinesRef.current.map(med => {
      if (med.id !== id) return med;
      let newBatches = updated.batches || med.batches || [];
      if (updated.fixedSalePrice !== undefined || updated.fixedPurchasePrice !== undefined) {
        newBatches = newBatches.map(b => ({
          ...b,
          salePrice: updated.fixedSalePrice !== undefined ? Number(updated.fixedSalePrice) : b.salePrice,
          purchasePrice: updated.fixedPurchasePrice !== undefined ? Number(updated.fixedPurchasePrice) : b.purchasePrice,
        }));
      }
      const totalQuantity = newBatches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);
      updatedTarget = {
        ...med,
        ...updated,
        batches: newBatches,
        totalQuantity,
      };
      return updatedTarget;
    });
    medicinesRef.current = next;
    setMedicines(next);
    try {
      localStorage.setItem('pharmacare_medicines', JSON.stringify(next));
    } catch {}
    if (updatedTarget) {
      syncUpdatedMedicineToServer(updatedTarget, ver);
    }
    logActivity('MEDICINE_EDITED', `Updated medicine specifications & fixed inventory price for ID: ${id}`);
  };

  const deleteMedicine = (id: string) => {
    const ver = markLocalDirty();
    const target = medicinesRef.current.find(m => m.id === id);
    recordDeletedId(id);
    const next = medicinesRef.current.filter(m => m.id !== id);
    medicinesRef.current = next;
    setMedicines(next);
    try {
      localStorage.setItem('pharmacare_medicines', JSON.stringify(next));
    } catch {}

    fetch(`/api/medicine/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    })
      .then(res => {
        if (res.ok) ackDedicatedMutation(ver);
      })
      .catch(() => {});

    pushCloudMedicineRealtime(null, id).catch(() => {});

    logActivity('MEDICINE_DELETED', `Deleted medicine: ${target?.name || id}`);
  };

  const addBatch = (
    medicineId: string,
    batchData: Omit<MedicineBatch, 'id' | 'medicineId'>,
    options?: { syncFixedPrices?: boolean; existingBatchId?: string }
  ) => {
    const ver = markLocalDirty();
    const addedQty = Math.max(0, Number(batchData.quantity || 0));
    const batchId = `bat-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`;
    const cleanBatchNumber = (batchData.batchNumber || `BAT-${Date.now()}`).trim();
    const newSalePrice = Number(batchData.salePrice || 0);
    const newPurchasePrice = Number(batchData.purchasePrice || 0);

    const newBatch: MedicineBatch = {
      ...batchData,
      id: batchId,
      medicineId,
      batchNumber: cleanBatchNumber,
      quantity: addedQty,
      initialQuantity: Number(batchData.initialQuantity || addedQty),
      purchasePrice: newPurchasePrice,
      salePrice: newSalePrice,
      receivedDate: batchData.receivedDate || getStoreTodayDateStr(),
    };

    let updatedMed: Medicine | null = null;
    let previousMedTotal = 0;
    let resolvedBatchId = batchId;
    let resolvedBatchNumber = cleanBatchNumber;
    const next = medicinesRef.current.map(med => {
      if (med.id !== medicineId) return med;
      const existingBatches = Array.isArray(med.batches) ? med.batches : [];
      previousMedTotal = Number(med.totalQuantity ?? existingBatches.reduce((sum, b) => sum + Number(b.quantity || 0), 0));
      const targetBatchIdx = options?.existingBatchId
        ? existingBatches.findIndex(b => b.id === options.existingBatchId)
        : -1;

      let updatedBatches: MedicineBatch[];
      if (targetBatchIdx >= 0) {
        resolvedBatchId = existingBatches[targetBatchIdx].id;
        resolvedBatchNumber = existingBatches[targetBatchIdx].batchNumber || cleanBatchNumber;
        updatedBatches = existingBatches.map((b, idx) => {
          if (idx !== targetBatchIdx) return b;
          return {
            ...b,
            quantity: Number(b.quantity || 0) + addedQty,
            initialQuantity: Number(b.initialQuantity || b.quantity || 0) + addedQty,
            purchasePrice: newPurchasePrice >= 0 ? newPurchasePrice : b.purchasePrice,
            salePrice: newSalePrice > 0 ? newSalePrice : b.salePrice,
            mfgDate: batchData.mfgDate || b.mfgDate,
            expiryDate: batchData.expiryDate || b.expiryDate,
            receivedDate: batchData.receivedDate || getStoreTodayDateStr(),
          };
        });
      } else {
        updatedBatches = [...existingBatches, newBatch];
      }

      const nextFixedSale =
        options?.syncFixedPrices && newSalePrice > 0 ? newSalePrice : med.fixedSalePrice;
      const nextFixedCost =
        options?.syncFixedPrices && batchData.purchasePrice !== undefined
          ? newPurchasePrice
          : med.fixedPurchasePrice;

      if (options?.syncFixedPrices && newSalePrice > 0) {
        updatedBatches = updatedBatches.map(b => ({
          ...b,
          salePrice: newSalePrice,
          purchasePrice: batchData.purchasePrice !== undefined ? newPurchasePrice : b.purchasePrice,
        }));
      }

      const totalQuantity = updatedBatches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);
      updatedMed = {
        ...med,
        fixedSalePrice: nextFixedSale,
        fixedPurchasePrice: nextFixedCost,
        batches: updatedBatches,
        totalQuantity,
        status: 'active',
      };
      return updatedMed;
    });

    medicinesRef.current = next;
    setMedicines(next);
    try {
      localStorage.setItem('pharmacare_medicines', JSON.stringify(next));
    } catch {}

    if (updatedMed) {
      const medName = (updatedMed as Medicine).name;
      const medTotal = (updatedMed as Medicine).totalQuantity;
      const resolvedReceivedDate = batchData.receivedDate || getStoreTodayDateStr();
      const restockTx: StockTransaction | undefined =
        addedQty > 0
          ? {
              id: `stx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              storeId: (updatedMed as Medicine).storeId || currentUser?.storeId || 'store-1',
              medicineId,
              medicineName: medName,
              batchId: resolvedBatchId,
              batchNumber: resolvedBatchNumber,
              type: 'restock',
              quantityChange: addedQty,
              previousQuantity: previousMedTotal,
              newQuantity: medTotal,
              purchasePrice: newPurchasePrice,
              createdBy: currentUser?.id || 'usr-owner-1',
              createdByName: currentUser?.fullName || 'Store Owner',
              timestamp: new Date().toISOString(),
            }
          : undefined;
      if (restockTx) {
        setStockTransactions(prev => [restockTx, ...prev]);
      }
      const inwardDesc = `Added +${addedQty} units (${resolvedBatchNumber}) to ${medName} — Total Stock: ${medTotal}`;
      const inwardDetails = {
        medId: medicineId,
        batchId: resolvedBatchId,
        batchNumber: resolvedBatchNumber,
        addedQty,
        previousQuantity: previousMedTotal,
        totalQuantity: medTotal,
        purchasePrice: newPurchasePrice,
        receivedDate: resolvedReceivedDate,
      };
      const serverAuditId = `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      syncUpdatedMedicineToServer(updatedMed, ver, {
        restockTransaction: restockTx,
        inwardAuditLog: {
          id: serverAuditId,
          action: 'INWARD_STOCK_ADDED',
          description: inwardDesc,
          details: inwardDetails,
        },
      });
      logActivity('INWARD_STOCK_ADDED', inwardDesc, inwardDetails);
      addNotification(
        'stock_adjustment',
        'Inward Stock Added',
        `+${addedQty} units (${resolvedBatchNumber}) added to ${medName}. Current stock: ${medTotal}.`,
        'info',
        medicineId
      );
    }
  };

  const updateBatch = (medicineId: string, batchId: string, updated: Partial<MedicineBatch>) => {
    const ver = markLocalDirty();
    let updatedMed: Medicine | null = null;
    const next = medicinesRef.current.map(med => {
      if (med.id !== medicineId) return med;
      const updatedBatches = (med.batches || []).map(b => (b.id === batchId ? { ...b, ...updated } : b));
      const totalQuantity = updatedBatches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);
      updatedMed = {
        ...med,
        batches: updatedBatches,
        totalQuantity,
      };
      return updatedMed;
    });
    medicinesRef.current = next;
    setMedicines(next);
    try {
      localStorage.setItem('pharmacare_medicines', JSON.stringify(next));
    } catch {}
    if (updatedMed) {
      syncUpdatedMedicineToServer(updatedMed, ver);
    }
    logActivity('BATCH_UPDATED', `Updated batch ID ${batchId} on medicine ID ${medicineId}`);
  };

  const deleteBatch = (medicineId: string, batchId: string) => {
    const ver = markLocalDirty();
    let updatedMed: Medicine | null = null;
    const next = medicinesRef.current.map(med => {
      if (med.id !== medicineId) return med;
      const updatedBatches = (med.batches || []).filter(b => b.id !== batchId);
      const totalQuantity = updatedBatches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);
      updatedMed = {
        ...med,
        batches: updatedBatches,
        totalQuantity,
      };
      return updatedMed;
    });
    medicinesRef.current = next;
    setMedicines(next);
    try {
      localStorage.setItem('pharmacare_medicines', JSON.stringify(next));
    } catch {}
    if (updatedMed) {
      syncUpdatedMedicineToServer(updatedMed, ver);
    }
    logActivity('BATCH_DELETED', `Deleted batch ID ${batchId} on medicine ID ${medicineId}`);
  };

  const addStockToMedicine = (
    medicineId: string,
    batchId: string,
    additionalQty: number,
    costPrice?: number,
    salePrice?: number
  ) => {
    const ver = markLocalDirty();
    let updatedMed: Medicine | null = null;
    let prevTotal = 0;
    let resolvedBatchNumber = '';
    let resolvedPurchasePrice = costPrice;
    const next = medicinesRef.current.map(med => {
      if (med.id !== medicineId) return med;
      prevTotal = Number(med.totalQuantity || 0);
      const updatedBatches = (med.batches || []).map(b => {
        if (b.id !== batchId) return b;
        resolvedBatchNumber = b.batchNumber || '';
        if (resolvedPurchasePrice === undefined) resolvedPurchasePrice = b.purchasePrice;
        return {
          ...b,
          quantity: Number(b.quantity || 0) + additionalQty,
          initialQuantity: Number(b.initialQuantity ?? b.quantity ?? 0) + additionalQty,
          purchasePrice: costPrice !== undefined ? costPrice : b.purchasePrice,
          salePrice: salePrice !== undefined ? salePrice : b.salePrice,
        };
      });
      const totalQuantity = updatedBatches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);
      updatedMed = {
        ...med,
        batches: updatedBatches,
        totalQuantity,
      };
      return updatedMed;
    });
    medicinesRef.current = next;
    setMedicines(next);
    try {
      localStorage.setItem('pharmacare_medicines', JSON.stringify(next));
    } catch {}
    const nextTotal = updatedMed ? (updatedMed as Medicine).totalQuantity : prevTotal + additionalQty;
    const stockAddedDesc = `Added +${additionalQty} units to medicine ID ${medicineId} (Batch ID: ${batchId})`;
    const stockAddedDetails = {
      medId: medicineId,
      batchId,
      batchNumber: resolvedBatchNumber,
      addedQty: additionalQty,
      previousQuantity: prevTotal,
      totalQuantity: nextTotal,
      purchasePrice: resolvedPurchasePrice,
      receivedDate: getStoreTodayDateStr(),
    };
    if (updatedMed) {
      const restockTx: StockTransaction | undefined =
        additionalQty > 0
          ? {
              id: `stx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              storeId: (updatedMed as Medicine).storeId || currentUser?.storeId || 'store-1',
              medicineId,
              medicineName: (updatedMed as Medicine).name,
              batchId,
              batchNumber: resolvedBatchNumber,
              type: 'restock',
              quantityChange: additionalQty,
              previousQuantity: prevTotal,
              newQuantity: (updatedMed as Medicine).totalQuantity,
              purchasePrice: resolvedPurchasePrice,
              createdBy: currentUser?.id || 'usr-owner-1',
              createdByName: currentUser?.fullName || 'Store Owner',
              timestamp: new Date().toISOString(),
            }
          : undefined;
      if (restockTx) {
        setStockTransactions(prev => [restockTx, ...prev]);
      }
      syncUpdatedMedicineToServer(updatedMed, ver, {
        restockTransaction: restockTx,
        inwardAuditLog: {
          id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          action: 'STOCK_ADDED',
          description: stockAddedDesc,
          details: stockAddedDetails,
        },
      });
    }
    logActivity('STOCK_ADDED', stockAddedDesc, stockAddedDetails);
  };

  const bulkImportMedicines = (items: any[]): { imported: number; errors: string[] } => {
    let imported = 0;
    const errors: string[] = [];

    items.forEach((item, index) => {
      try {
        if (!item.name) {
          errors.push(`Row ${index + 1}: Name is required`);
          return;
        }

        const medId = `med-${Date.now()}-${index}`;
        const batchNum = item.batchNumber || `BAT-${Math.floor(1000 + Math.random() * 9000)}`;
        const pPrice = Number(item.purchasePrice || 10);
        const sPrice = Number(item.salePrice || 15);
        const qty = Number(item.quantity || 50);

        const newBatch: MedicineBatch = {
          id: `bat-${Date.now()}-${index}`,
          medicineId: medId,
          batchNumber: batchNum,
          purchasePrice: pPrice,
          salePrice: sPrice,
          wholesalePrice: Number(item.wholesalePrice || sPrice * 0.9),
          quantity: qty,
          initialQuantity: qty,
          mfgDate: item.mfgDate || '2025-01-01',
          expiryDate: item.expiryDate || '2027-12-31',
          supplierName: item.manufacturer || 'Bulk Import',
          receivedDate: getStoreTodayDateStr(),
        };

        const newMed: Medicine = {
          id: medId,
          code: item.code || `MED-${Math.floor(100 + Math.random() * 900)}`,
          name: item.name,
          genericName: item.genericName || item.name,
          brandName: item.brandName || item.name.split(' ')[0],
          category: item.category || 'General Medicine',
          manufacturer: item.manufacturer || 'Local Pharma',
          medicineType: item.medicineType || 'Tablet',
          strength: item.strength || 'Standard',
          packingSize: item.packingSize || 'Pack',
          barcode: item.barcode || `${Math.floor(1000000000000 + Math.random() * 9000000000000)}`,
          minStockLevel: Number(item.minStockLevel || 20),
          storageLocation: item.storageLocation || 'General Rack',
          description: item.description || '',
          batches: [newBatch],
          totalQuantity: qty,
          status: 'active',
        };

        const ver = markLocalDirty();
        const nextMeds = [newMed, ...medicinesRef.current];
        medicinesRef.current = nextMeds;
        setMedicines(nextMeds);
        try {
          localStorage.setItem('pharmacare_medicines', JSON.stringify(nextMeds));
        } catch {}
        fetch('/api/medicine', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify(newMed),
        })
          .then(res => {
            if (res.ok) ackDedicatedMutation(ver);
          })
          .catch(() => {});
        imported++;
      } catch (err: any) {
        errors.push(`Row ${index + 1}: ${err.message || 'Unknown error'}`);
      }
    });

    if (imported > 0) {
      markLocalDirty();
      broadcastFullRefresh();
    }
    logActivity('BULK_IMPORT', `Bulk imported ${imported} medicines`);
    return { imported, errors };
  };

  // Sales / POS Transaction Processing with Atomic FEFO stock deductions & validation
  const processSale = (saleInput: {
    customerId?: string;
    customerName: string;
    customerPhone?: string;
    customerAddress?: string;
    items: {
      medicineId: string;
      batchId: string;
      quantity: number;
      unitPrice: number;
      discountAmount?: number;
    }[];
    additionalCharges?: {
      id?: string;
      chargeName: string;
      category: string;
      isCustom?: boolean;
      amount: number;
    }[];
    discountTotal: number;
    paymentMethod: PaymentMethod;
    paymentSplits?: PaymentSplit[];
    amountPaid: number;
    notes?: string;
    autoCreateCustomer?: {
      name: string;
      phone?: string;
      address?: string;
    };
  }): { success: boolean; sale?: Sale; error?: string } => {
    const incomingItems = Array.isArray(saleInput.items) ? saleInput.items : [];
    const incomingCharges = Array.isArray(saleInput.additionalCharges) ? saleInput.additionalCharges : [];

    // Validate additional charges if any
    for (const chg of incomingCharges) {
      const amt = Number(chg.amount);
      if (!Number.isFinite(amt) || amt <= 0) {
        return { success: false, error: 'Additional charge amount must be greater than zero.' };
      }
      if (!String(chg.chargeName || chg.category || '').trim()) {
        return { success: false, error: 'Each additional charge must have a valid name.' };
      }
    }

    if (incomingItems.length === 0 && incomingCharges.length === 0) {
      return { success: false, error: 'Cart is empty. Add at least one medicine or additional service charge.' };
    }

    const currentMeds = medicinesRef.current.length > 0 ? medicinesRef.current : medicines;

    // Step 1: Strict validation of stock availability and expiry (medicine items only)
    for (const item of incomingItems) {
      const med = currentMeds.find(m => m.id === item.medicineId);
      if (!med) {
        return { success: false, error: `Medicine not found for ID: ${item.medicineId}` };
      }

      const batch = med.batches.find(b => b.id === item.batchId);
      if (!batch) {
        return { success: false, error: `Batch not found for ${med.name}` };
      }

      // STRICT SAFETY REQUIREMENT: NEVER allow expired medicines to be sold!
      if (isExpired(batch.expiryDate)) {
        return {
          success: false,
          error: `CRITICAL SAFETY VIOLATION: Batch ${batch.batchNumber} of ${med.name} is EXPIRED (${batch.expiryDate}). Expired medicines cannot be dispensed!`,
        };
      }

      if (batch.quantity < item.quantity) {
        return {
          success: false,
          error: `Insufficient stock in batch ${batch.batchNumber} of ${med.name}. Available: ${batch.quantity}, Requested: ${item.quantity}`,
        };
      }
    }

    // Step 2: Build enriched SaleItems with actual batch purchase cost for real COGS calculation
    const processedSaleItems: SaleItem[] = [];
    let calculatedSubtotal = 0;

    for (const item of incomingItems) {
      const med = currentMeds.find(m => m.id === item.medicineId)!;
      const batch = med.batches.find(b => b.id === item.batchId)!;

      const lineDiscount = item.discountAmount || 0;
      const lineTotal = item.unitPrice * item.quantity - lineDiscount;
      calculatedSubtotal += item.unitPrice * item.quantity;

      processedSaleItems.push({
        medicineId: med.id,
        medicineName: med.name,
        genericName: med.genericName,
        batchId: batch.id,
        batchNumber: batch.batchNumber,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        purchaseCost: batch.purchasePrice,
        discountAmount: lineDiscount,
        totalAmount: lineTotal,
        expiryDate: batch.expiryDate,
      });
    }

    const now = new Date();
    const dateStr = getStoreTodayDateStr();
    const timeStr = now.toLocaleTimeString('en-PK', { timeZone: 'Asia/Karachi', hour12: false });
    const currentSales = salesRef.current.length > 0 ? salesRef.current : sales;
    const invoiceNumber = generateInvoiceNumber(currentSales);
    const saleId = `sal-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const staffId = currentUser?.id || 'usr-staff-1';
    const staffName = currentUser?.fullName || 'Cashier Attendant';

    // Step 2B: Build enriched SaleAdditionalCharges
    const processedAdditionalCharges: SaleAdditionalCharge[] = incomingCharges.map((chg, idx) => {
      const cleanName = String(chg.chargeName || chg.category || 'Other Charges').trim().slice(0, 80);
      const cleanCategory = String(chg.category || cleanName).trim().slice(0, 60);
      return {
        id: chg.id || `${saleId}-chg-${idx + 1}`,
        saleId,
        invoiceNumber,
        chargeName: cleanName,
        category: cleanCategory,
        isCustom: Boolean(chg.isCustom),
        amount: Number(Number(chg.amount).toFixed(2)),
        date: dateStr,
        time: timeStr,
        staffId,
        staffName,
      };
    });

    const additionalChargesTotal = Number(
      processedAdditionalCharges.reduce((sum, c) => sum + c.amount, 0).toFixed(2)
    );

    const discountTotal = saleInput.discountTotal || 0;
    const subtotalAfterDiscounts = Math.max(0, calculatedSubtotal - discountTotal);
    const taxRate = settings.taxRatePercentage || 0;
    const taxTotal = Number(((subtotalAfterDiscounts * taxRate) / 100).toFixed(2));
    // Final Payable = Existing Medicine Subtotal - Existing Medicine Discount (+ Tax) + Total Additional Charges
    const grandTotal = Number((subtotalAfterDiscounts + taxTotal + additionalChargesTotal).toFixed(2));

    const hasIncomingSplits = Array.isArray(saleInput.paymentSplits) && saleInput.paymentSplits.length > 0;
    const normalizedSplits: PaymentSplit[] | undefined = hasIncomingSplits
      ? saleInput.paymentSplits!
          .filter(sp => sp && sp.method && sp.method !== 'Credit' && Number(sp.amount || 0) > 0)
          .map(sp => ({ method: sp.method, amount: Number(Number(sp.amount).toFixed(2)) }))
      : undefined;

    const rawAmountPaid = hasIncomingSplits
      ? Number((normalizedSplits || []).reduce((sum, sp) => sum + sp.amount, 0).toFixed(2))
      : saleInput.amountPaid !== undefined && saleInput.amountPaid !== null
      ? Number(Number(saleInput.amountPaid).toFixed(2))
      : saleInput.paymentMethod === 'Credit'
      ? 0
      : grandTotal;

    if (!Number.isFinite(rawAmountPaid) || rawAmountPaid < 0) {
      return { success: false, error: 'Received amount cannot be negative.' };
    }

    const allowCashTenderOverpay = !hasIncomingSplits && saleInput.paymentMethod === 'Cash';
    if (!allowCashTenderOverpay && rawAmountPaid > grandTotal + 0.01) {
      return {
        success: false,
        error: 'Received amount cannot exceed the payable bill amount for non-cash or split payments.',
      };
    }

    const appliedPaid = Number(Math.min(grandTotal, rawAmountPaid).toFixed(2));
    const changeGiven = allowCashTenderOverpay
      ? Math.max(0, Number((rawAmountPaid - grandTotal).toFixed(2)))
      : 0;
    const outstandingBalance = Number(Math.max(0, grandTotal - appliedPaid).toFixed(2));
    const paymentStatus: BillPaymentStatus =
      outstandingBalance <= 0.01 || grandTotal <= 0
        ? 'Paid'
        : appliedPaid > 0.01
        ? 'Partial Paid'
        : 'Unpaid';

    const cleanCustomerName = String(saleInput.customerName || '').trim();
    const currentCustomers = customersRef.current.length > 0 ? customersRef.current : customers;
    let resolvedCustomerId = saleInput.customerId ? String(saleInput.customerId).trim() : '';
    let resolvedCustomerName = cleanCustomerName || 'Walk-in Customer';
    let resolvedCustomerPhone = saleInput.customerPhone ? String(saleInput.customerPhone).trim() : '';
    let resolvedCustomerAddress = saleInput.customerAddress ? String(saleInput.customerAddress).trim() : '';
    let newlyAutoCreatedCustomer: Customer | null = null;

    if (!resolvedCustomerId && saleInput.autoCreateCustomer) {
      const acName = String(saleInput.autoCreateCustomer.name || cleanCustomerName).trim();
      const acPhone = String(saleInput.autoCreateCustomer.phone || resolvedCustomerPhone || '').trim();
      const acAddr = String(saleInput.autoCreateCustomer.address || resolvedCustomerAddress || '').trim();
      if (!acName || ['walk-in customer', 'walk-in', 'walkin'].includes(acName.toLowerCase())) {
        return {
          success: false,
          error: 'Customer name is required for Credit or Partial Paid transactions. Please select or add a customer.',
        };
      }
      const normPhone = acPhone.replace(/\D+/g, '');
      if (normPhone) {
        const dupPhone = currentCustomers.find(c => String(c.phone || '').replace(/\D+/g, '') === normPhone);
        if (dupPhone) {
          return {
            success: false,
            error: `A customer with this mobile number already exists (${dupPhone.name}). Please select them from the customer search.`,
          };
        }
      }
      const newCustId = `cust-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`;
      resolvedCustomerId = newCustId;
      resolvedCustomerName = acName;
      resolvedCustomerPhone = acPhone;
      resolvedCustomerAddress = acAddr;
      newlyAutoCreatedCustomer = {
        id: newCustId,
        name: acName,
        phone: acPhone,
        email: '',
        address: acAddr,
        openingBalance: 0,
        totalPurchases: grandTotal,
        totalPaid: appliedPaid,
        outstandingBalance,
        lastPurchaseDate: dateStr,
        lastPaymentDate: appliedPaid > 0.009 ? dateStr : undefined,
        createdAt: dateStr,
      };
    }

    if (
      outstandingBalance > 0.01 &&
      (!resolvedCustomerId ||
        !resolvedCustomerName ||
        ['walk-in customer', 'walk-in', 'walkin'].includes(resolvedCustomerName.toLowerCase()))
    ) {
      return {
        success: false,
        error: 'Customer name is required for Credit or Partial Paid transactions. Please select or add a customer.',
      };
    }

    const effectivePaymentMethod: PaymentMethod =
      outstandingBalance > 0.01 && appliedPaid <= 0.01
        ? 'Credit'
        : saleInput.paymentMethod;

    const newSale: Sale = {
      id: saleId,
      invoiceNumber,
      date: dateStr,
      time: timeStr,
      staffId,
      staffName,
      customerId: resolvedCustomerId || undefined,
      customerName: resolvedCustomerName || 'Walk-in Customer',
      customerPhone: resolvedCustomerPhone || undefined,
      customerAddress: resolvedCustomerAddress || undefined,
      items: processedSaleItems,
      additionalCharges: processedAdditionalCharges,
      additionalChargesTotal,
      subtotal: calculatedSubtotal,
      discountTotal,
      taxTotal,
      grandTotal,
      amountPaid: rawAmountPaid,
      changeGiven,
      outstandingBalance,
      paymentStatus,
      paymentMethod: effectivePaymentMethod,
      paymentSplits: normalizedSplits && normalizedSplits.length > 0 ? normalizedSplits : undefined,
      notes: saleInput.notes,
      status: 'completed',
    };

    // Step 3: Deduct sold quantities from batches atomically (medicine items only; additional charges NEVER affect stock)
    if (incomingItems.length > 0) {
      const nextMedicinesAfterSale = currentMeds.map(med => {
        const itemsForThisMed = incomingItems.filter(i => i.medicineId === med.id);
        if (itemsForThisMed.length === 0) return med;

        const updatedBatches = med.batches.map(batch => {
          const matchedItem = itemsForThisMed.find(i => i.batchId === batch.id);
          if (!matchedItem) return batch;
          const newQty = Math.max(0, batch.quantity - matchedItem.quantity);
          return {
            ...batch,
            quantity: newQty,
          };
        });

        const newTotalQty = updatedBatches.reduce((acc, b) => acc + b.quantity, 0);

        if (newTotalQty === 0) {
          addNotification('out_of_stock', `Out of Stock: ${med.name}`, `${med.name} stock has reached 0 units.`, 'danger', med.id);
        } else if (newTotalQty <= med.minStockLevel) {
          addNotification('low_stock', `Low Stock Alert: ${med.name}`, `${med.name} quantity (${newTotalQty}) is at or below minimum threshold (${med.minStockLevel}).`, 'warning', med.id);
        }

        return {
          ...med,
          batches: updatedBatches,
          totalQuantity: newTotalQty,
        };
      });
      medicinesRef.current = nextMedicinesAfterSale;
      setMedicines(nextMedicinesAfterSale);
      try {
        localStorage.setItem('pharmacare_medicines', JSON.stringify(nextMedicinesAfterSale));
      } catch {}
    }

    // Step 4: Record customer purchase, paid amount, and outstanding balance if registered or auto-created customer exists
    if (resolvedCustomerId) {
      if (newlyAutoCreatedCustomer) {
        const nextCustomers = [newlyAutoCreatedCustomer, ...currentCustomers.filter(c => c.id !== newlyAutoCreatedCustomer!.id)];
        customersRef.current = nextCustomers;
        setCustomers(nextCustomers);
        try {
          localStorage.setItem('pharmacare_customers', JSON.stringify(nextCustomers));
        } catch {}
        logActivity(
          'CUSTOMER_ADDED',
          `Registered customer: ${newlyAutoCreatedCustomer.name}${newlyAutoCreatedCustomer.phone ? ` (${newlyAutoCreatedCustomer.phone})` : ''}`
        );
      } else {
        setCustomers(prev => {
          const next = prev.map(c => {
            if (c.id !== resolvedCustomerId) return c;
            const prevPaid =
              c.totalPaid !== undefined && c.totalPaid !== null
                ? Number(c.totalPaid)
                : Math.max(0, Number(c.totalPurchases || 0) - Number(c.outstandingBalance || 0));
            return {
              ...c,
              totalPurchases: Number((Number(c.totalPurchases || 0) + grandTotal).toFixed(2)),
              totalPaid: Number((prevPaid + appliedPaid).toFixed(2)),
              outstandingBalance: Number((Number(c.outstandingBalance || 0) + outstandingBalance).toFixed(2)),
              lastPurchaseDate: dateStr,
              lastPaymentDate: appliedPaid > 0.009 ? dateStr : c.lastPaymentDate,
            };
          });
          customersRef.current = next;
          try {
            localStorage.setItem('pharmacare_customers', JSON.stringify(next));
          } catch {}
          return next;
        });
      }
    }

    // Step 4B: Record initial payment entry if any amount was received at POS (tagged isInitialSalePayment: true)
    if (appliedPaid > 0.009) {
      const initialPaymentRecord: PaymentRecord = {
        id: `pay-${saleId}-init`,
        storeId: currentUser?.storeId || 'store-main',
        type: 'customer_payment',
        referenceId: saleId,
        partyId: resolvedCustomerId || 'walk-in',
        partyName: newSale.customerName,
        amount: appliedPaid,
        paymentMethod: effectivePaymentMethod,
        paymentSplits: normalizedSplits && normalizedSplits.length > 0 ? normalizedSplits : undefined,
        date: dateStr,
        time: timeStr,
        isInitialSalePayment: true,
        createdBy: staffId,
        createdByName: staffName,
        notes: `POS payment for ${invoiceNumber}`,
      };
      setPayments(prev => {
        const next = [initialPaymentRecord, ...prev];
        try {
          localStorage.setItem('pharmacare_payments', JSON.stringify(next));
        } catch {}
        return next;
      });
    }

    // Step 5: Save Sale record locally (update ref synchronously so rapid sequential bills never collide)
    const ver = markLocalDirty();
    const optimisticNextSales = [newSale, ...currentSales.filter(s => s.id !== newSale.id)];
    salesRef.current = optimisticNextSales;
    setSales(optimisticNextSales);
    try {
      localStorage.setItem('pharmacare_sales', JSON.stringify(optimisticNextSales));
    } catch {}

    // Step 6: Post to server or enqueue in IndexedDB if offline
    if (isOnline) {
      fetch('/api/sale', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          ...newSale,
          customerPhone: resolvedCustomerPhone || '',
          customerAddress: resolvedCustomerAddress || '',
        }),
      })
        .then(async res => {
          const json = await res.json().catch(() => null);
          if (res.ok || (res.status === 409 && json?.duplicate)) {
            const authSale = json?.sale ? normalizeSale(json.sale) : null;
            if (authSale && authSale.id === newSale.id && authSale.invoiceNumber !== newSale.invoiceNumber) {
              setSales(prev => {
                const next = prev.map(s => (s.id === authSale.id ? authSale : s));
                salesRef.current = next;
                try {
                  localStorage.setItem('pharmacare_sales', JSON.stringify(next));
                } catch {}
                return next;
              });
              setPayments(prev => {
                const next = prev.map(p =>
                  p.referenceId === authSale.id && p.isInitialSalePayment
                    ? { ...p, notes: `POS payment for ${authSale.invoiceNumber}` }
                    : p
                );
                try {
                  localStorage.setItem('pharmacare_payments', JSON.stringify(next));
                } catch {}
                return next;
              });
            }
            ackDedicatedMutation(ver);
            broadcastFullRefresh();
          } else if (res.status >= 400 && res.status < 500) {
            const errMsg = json?.error || `Sale sync rejected (${invoiceNumber})`;
            addNotification('payment_due', 'Sale Sync Notice', errMsg, 'warning', newSale.id);
            ackDedicatedMutation(ver);
            pullLatestDatabaseState(true);
          } else {
            enqueueOfflineSale(newSale).then(refreshPendingQueueCount);
          }
        })
        .catch(() => {
          // Enqueue if network fail
          enqueueOfflineSale(newSale).then(refreshPendingQueueCount);
        });
    } else {
      enqueueOfflineSale(newSale).then(refreshPendingQueueCount);
    }

    // Step 7: Log activity & notification
    logActivity(
      'SALE_CREATED',
      `Completed sale ${invoiceNumber} for Rs. ${grandTotal} (${paymentStatus}, Paid Rs. ${appliedPaid}) via ${effectivePaymentMethod} (Operator: ${currentUser?.fullName})`,
      { invoiceNumber, grandTotal, appliedPaid, outstandingBalance, paymentStatus }
    );

    addNotification(
      'sale_completed',
      `Sale Completed (${invoiceNumber})`,
      `Invoice ${invoiceNumber} generated for Rs. ${grandTotal} (${paymentStatus}).`,
      'success',
      newSale.id
    );

    return { success: true, sale: newSale };
  };

  // Sale Return & Stock Restoration
  const processSaleReturn = (
    saleId: string,
    returnItems: {
      medicineId: string;
      batchId: string;
      quantity: number;
      refundAmount: number;
      reason: string;
    }[],
    notes?: string
  ): { success: boolean; returnRecord?: SaleReturn; error?: string } => {
    const sale = sales.find(s => s.id === saleId);
    if (!sale) return { success: false, error: 'Sale record not found' };
    if (sale.status === 'returned') {
      return { success: false, error: `Invoice ${sale.invoiceNumber} has already been fully returned.` };
    }

    const prevReturnedMap = getSaleReturnedQtyMap(sale.id, saleReturns);
    const totalRefund = Number(
      returnItems.reduce((sum, item) => sum + Number(item.refundAmount || 0), 0).toFixed(2)
    );
    const priorEffectiveRefund = getEffectiveSaleReturns(sales, saleReturns)
      .filter(er => er.sale.id === sale.id)
      .reduce((sum, er) => sum + er.effectiveRefund, 0);
    const medCapRemaining = Math.max(0, Number((getSaleMedicineRevenue(sale) - priorEffectiveRefund).toFixed(2)));
    const effectiveRefund = Number(Math.min(totalRefund, medCapRemaining).toFixed(2));

    const saleOut = getSaleOutstandingBalance(sale);
    const linkedCustomer = sale.customerId ? customers.find(c => c.id === sale.customerId) : undefined;
    const custOut = linkedCustomer ? Math.max(0, Number(linkedCustomer.outstandingBalance || 0)) : 0;
    const saleCreditDrop = Number(Math.min(saleOut, effectiveRefund).toFixed(2));
    const creditAdjusted =
      linkedCustomer && effectiveRefund > 0 && saleCreditDrop > 0
        ? Number(Math.min(custOut, saleCreditDrop).toFixed(2))
        : 0;
    const cashRefunded = Number(Math.max(0, effectiveRefund - creditAdjusted).toFixed(2));
    const newSaleOutstanding = Number(Math.max(0, saleOut - saleCreditDrop).toFixed(2));

    const now = new Date();

    const currentMeds = medicinesRef.current.length > 0 ? medicinesRef.current : medicines;

    const returnRecord: SaleReturn = {
      id: `ret-${Date.now()}`,
      saleId: sale.id,
      invoiceNumber: sale.invoiceNumber,
      returnDate: getStoreTodayDateStr(),
      returnTime: now.toLocaleTimeString('en-PK', { timeZone: 'Asia/Karachi', hour12: false }),
      staffId: currentUser?.id || 'admin',
      staffName: currentUser?.fullName || 'Admin Pharmacist',
      items: returnItems.map(item => {
        const med = currentMeds.find(m => m.id === item.medicineId);
        const batch = med?.batches.find(b => b.id === item.batchId);
        return {
          medicineId: item.medicineId,
          batchId: item.batchId,
          medicineName: med?.name || 'Medicine',
          batchNumber: batch?.batchNumber || 'Batch',
          quantity: item.quantity,
          unitPrice: item.refundAmount / item.quantity,
          refundAmount: item.refundAmount,
          reason: item.reason,
        };
      }),
      totalRefund,
      creditAdjusted,
      cashRefunded,
      notes,
    };

    // Determine whether all medicine items on the invoice are now returned
    const cumulativeReturnedMap = new Map<string, number>(prevReturnedMap);
    returnItems.forEach(ri => {
      const key = `${ri.medicineId}::${ri.batchId || ''}`;
      cumulativeReturnedMap.set(key, (cumulativeReturnedMap.get(key) || 0) + Number(ri.quantity || 0));
    });
    const allItemsReturned = (sale.items || []).every(si => {
      const key = `${si.medicineId}::${si.batchId || ''}`;
      return (cumulativeReturnedMap.get(key) || 0) >= Number(si.quantity || 0);
    });
    const nextSaleStatus: Sale['status'] = allItemsReturned ? 'returned' : 'partially_returned';

    // Restore stock to batches
    const nextMedicinesAfterReturn = currentMeds.map(med => {
      const itemsToRestore = returnItems.filter(i => i.medicineId === med.id);
      if (itemsToRestore.length === 0) return med;

      const updatedBatches = med.batches.map(batch => {
        const matched = itemsToRestore.find(i => i.batchId === batch.id);
        if (!matched) return batch;
        return {
          ...batch,
          quantity: batch.quantity + matched.quantity,
        };
      });

      const newTotalQty = updatedBatches.reduce((acc, b) => acc + b.quantity, 0);
      return {
        ...med,
        batches: updatedBatches,
        totalQuantity: newTotalQty,
      };
    });
    medicinesRef.current = nextMedicinesAfterReturn;
    setMedicines(nextMedicinesAfterReturn);
    try {
      localStorage.setItem('pharmacare_medicines', JSON.stringify(nextMedicinesAfterReturn));
    } catch {}

    // Update Sale status & remaining outstandingBalance
    setSales(prev =>
      prev.map(s => {
        if (s.id !== saleId) return s;
        return {
          ...s,
          status: nextSaleStatus,
          outstandingBalance: newSaleOutstanding,
          paymentStatus: newSaleOutstanding <= 0.01 ? 'Paid' : s.paymentStatus,
        };
      })
    );

    // Reconcile linked customer purchases & outstanding Udhaar balance
    if (sale.customerId && effectiveRefund > 0) {
      setCustomers(prev => {
        const next = prev.map(c => {
          if (c.id !== sale.customerId) return c;
          const prevPaid =
            c.totalPaid !== undefined && c.totalPaid !== null
              ? Number(c.totalPaid)
              : Math.max(0, Number(c.totalPurchases || 0) - Number(c.outstandingBalance || 0));
          return {
            ...c,
            totalPurchases: Number(Math.max(0, Number(c.totalPurchases || 0) - effectiveRefund).toFixed(2)),
            totalPaid: Number(Math.max(0, prevPaid - cashRefunded).toFixed(2)),
            outstandingBalance: Number(Math.max(0, Number(c.outstandingBalance || 0) - creditAdjusted).toFixed(2)),
          };
        });
        customersRef.current = next;
        try {
          localStorage.setItem('pharmacare_customers', JSON.stringify(next));
        } catch {}
        return next;
      });
    }

    const ver = markLocalDirty();
    setSaleReturns(prev => [returnRecord, ...prev]);

    fetch('/api/sale-return', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ ...returnRecord, saleStatus: nextSaleStatus }),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        }
      })
      .catch(() => {});

    logActivity(
      'SALE_RETURN',
      `Processed return for invoice ${sale.invoiceNumber}. Refund Rs. ${effectiveRefund}${
        creditAdjusted > 0 ? ` (Credit Adjusted Rs. ${creditAdjusted})` : ''
      }`,
      { invoiceNumber: sale.invoiceNumber, totalRefund: effectiveRefund, creditAdjusted, cashRefunded }
    );

    addNotification(
      'stock_adjustment',
      `Sale Return Processed (${sale.invoiceNumber})`,
      `Refunded Rs. ${effectiveRefund}${creditAdjusted > 0 ? ` (Udhaar reduced by Rs. ${creditAdjusted})` : ''} and restored stock.`,
      'info'
    );

    return { success: true, returnRecord };
  };

  const deleteSale = (saleId: string): { success: boolean; error?: string } => {
    if (currentUser?.id !== OWNER_ACCOUNT.id) {
      return { success: false, error: 'Only the Store Owner can delete invoices.' };
    }

    const targetSale = sales.find(s => s.id === saleId);
    if (!targetSale) {
      return { success: false, error: 'Invoice not found.' };
    }

    const ver = markLocalDirty();
    recordDeletedId(saleId);

    const linkedReturnIds = saleReturns.filter(r => r.saleId === saleId).map(r => r.id);
    linkedReturnIds.forEach(rid => {
      if (rid) recordDeletedId(rid);
    });

    // Restore batch stock if the sale was not already returned
    if (targetSale.status !== 'returned') {
      const currentMeds = medicinesRef.current.length > 0 ? medicinesRef.current : medicines;
      const nextMedicines = currentMeds.map(med => {
        const itemsForMed = (targetSale.items || []).filter(i => i.medicineId === med.id);
        if (itemsForMed.length === 0) return med;
        const updatedBatches = med.batches.map(batch => {
          const restoredQty = itemsForMed
            .filter(i => i.batchId === batch.id || i.batchNumber === batch.batchNumber)
            .reduce((sum, i) => sum + Number(i.quantity || 0), 0);
          if (restoredQty <= 0) return batch;
          return {
            ...batch,
            quantity: Number(batch.quantity || 0) + restoredQty,
          };
        });
        const newTotalQty = updatedBatches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);
        return {
          ...med,
          batches: updatedBatches,
          totalQuantity: newTotalQty,
        };
      });
      medicinesRef.current = nextMedicines;
      setMedicines(nextMedicines);
      try {
        localStorage.setItem('pharmacare_medicines', JSON.stringify(nextMedicines));
      } catch {}
    }

    // Reverse linked customer totals if customerId was set (without double-subtracting return adjustments)
    if (targetSale.customerId) {
      const linkedReturns = saleReturns.filter(r => r.saleId === saleId);
      const alreadyReturnedPurchases = linkedReturns.reduce((s, r) => s + Number(r.totalRefund || 0), 0);
      const alreadyCreditAdj = linkedReturns.reduce((s, r) => s + Number(r.creditAdjusted || 0), 0);

      setCustomers(prev => {
        const next = prev.map(c => {
          if (c.id !== targetSale.customerId) return c;
          const grandTotal = Number(targetSale.grandTotal || 0);
          const appliedPaid = getSaleAppliedPaid(targetSale);
          const recoveredPaid = getSaleRecoveredPaid(targetSale);
          const purchaseDrop = Math.max(0, grandTotal - alreadyReturnedPurchases);
          const unpaid = Math.max(0, grandTotal - appliedPaid - recoveredPaid);
          const creditDrop = Math.max(0, unpaid - alreadyCreditAdj);
          const isCredit = targetSale.paymentMethod === 'Credit' || creditDrop > 0;
          const prevPaid =
            c.totalPaid !== undefined && c.totalPaid !== null
              ? Number(c.totalPaid)
              : Math.max(0, Number(c.totalPurchases || 0) - Number(c.outstandingBalance || 0));
          return {
            ...c,
            totalPurchases: Number(Math.max(0, Number(c.totalPurchases || 0) - purchaseDrop).toFixed(2)),
            totalPaid: Number(Math.max(0, prevPaid - appliedPaid).toFixed(2)),
            outstandingBalance: isCredit
              ? Number(Math.max(0, Number(c.outstandingBalance || 0) - creditDrop).toFixed(2))
              : c.outstandingBalance,
          };
        });
        customersRef.current = next;
        try {
          localStorage.setItem('pharmacare_customers', JSON.stringify(next));
        } catch {}
        return next;
      });
    }

    setPayments(prev => prev.filter(p => p.referenceId !== saleId));

    setSaleReturns(prev => {
      const next = prev.filter(r => r.saleId !== saleId);
      try {
        localStorage.setItem('pharmacare_returns', JSON.stringify(next));
      } catch {}
      return next;
    });

    setSales(prev => {
      const next = prev.filter(s => s.id !== saleId);
      try {
        localStorage.setItem('pharmacare_sales', JSON.stringify(next));
      } catch {}
      return next;
    });

    fetch(`/api/sale/${encodeURIComponent(saleId)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        }
      })
      .catch(() => {});

    logActivity(
      'SALE_DELETED',
      `Owner permanently deleted invoice ${targetSale.invoiceNumber} (Rs. ${targetSale.grandTotal})`,
      { invoiceNumber: targetSale.invoiceNumber, grandTotal: targetSale.grandTotal }
    );

    addNotification(
      'sale_completed',
      `Invoice Deleted (${targetSale.invoiceNumber})`,
      `Owner deleted invoice ${targetSale.invoiceNumber} (Rs. ${targetSale.grandTotal}).`,
      'warning'
    );

    return { success: true };
  };

  // Purchase Management
  const addPurchase = (purchaseData: Omit<Purchase, 'id' | 'purchaseNumber'>) => {
    const purchaseId = `pur-${Date.now()}`;
    const currentPurchases = purchasesRef.current.length > 0 ? purchasesRef.current : purchases;
    const purchaseNumber = generatePurchaseNumber(currentPurchases);

    const newPurchase: Purchase = {
      ...purchaseData,
      id: purchaseId,
      purchaseNumber,
    };

    const isInvoiceOnly =
      Boolean(purchaseData.invoiceOnly) ||
      purchaseData.items.every(i => Boolean(i.skipStockAddition) || !i.medicineId);

    // Update or add batches to medicines only when NOT invoice-only
    if (!isInvoiceOnly) {
      const currentMeds = medicinesRef.current.length > 0 ? medicinesRef.current : medicines;
      const nextMedicinesAfterPurchase = currentMeds.map(med => {
        const purchaseItemsForMed = purchaseData.items.filter(
          i => i.medicineId === med.id && !i.skipStockAddition
        );
        if (purchaseItemsForMed.length === 0) return med;

        let updatedBatches = [...(med.batches || [])];
        let nextFixedSale = med.fixedSalePrice;
        let nextFixedCost = med.fixedPurchasePrice;

        for (const pItem of purchaseItemsForMed) {
          const existingBatchIndex = updatedBatches.findIndex(b => b.batchNumber === pItem.batchNumber);
          if (pItem.salePrice && Number(pItem.salePrice) > 0) {
            nextFixedSale = Number(pItem.salePrice);
          }
          if (pItem.purchasePrice !== undefined) {
            nextFixedCost = Number(pItem.purchasePrice);
          }

          if (existingBatchIndex >= 0) {
            const existing = updatedBatches[existingBatchIndex];
            updatedBatches[existingBatchIndex] = {
              ...existing,
              quantity: existing.quantity + pItem.quantity,
              purchasePrice: pItem.purchasePrice,
              salePrice: pItem.salePrice,
              expiryDate: pItem.expiryDate || existing.expiryDate,
              mfgDate: pItem.mfgDate || existing.mfgDate,
            };
          } else {
            updatedBatches.push({
              id: `bat-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              medicineId: med.id,
              batchNumber: pItem.batchNumber,
              purchasePrice: pItem.purchasePrice,
              salePrice: pItem.salePrice,
              wholesalePrice: pItem.salePrice * 0.9,
              quantity: pItem.quantity,
              initialQuantity: pItem.quantity,
              mfgDate: pItem.mfgDate,
              expiryDate: pItem.expiryDate,
              supplierId: purchaseData.supplierId,
              supplierName: purchaseData.supplierName,
              receivedDate: purchaseData.purchaseDate,
            });
          }
        }

        const newTotalQty = updatedBatches.reduce((acc, b) => acc + b.quantity, 0);
        return {
          ...med,
          fixedSalePrice: nextFixedSale,
          fixedPurchasePrice: nextFixedCost,
          batches: updatedBatches,
          totalQuantity: newTotalQty,
        };
      });
      medicinesRef.current = nextMedicinesAfterPurchase;
      setMedicines(nextMedicinesAfterPurchase);
      try {
        localStorage.setItem('pharmacare_medicines', JSON.stringify(nextMedicinesAfterPurchase));
      } catch {}
    }

    // Update Supplier ledger only when NOT a standalone invoice-only bill
    if (!isInvoiceOnly && purchaseData.supplierId) {
      setSuppliers(prev =>
        prev.map(sup => {
          if (sup.id !== purchaseData.supplierId) return sup;
          const totalPurchases = sup.totalPurchases + purchaseData.totalAmount;
          const totalPaid = sup.totalPaid + purchaseData.paidAmount;
          const outstandingBalance = totalPurchases - totalPaid;
          return {
            ...sup,
            totalPurchases,
            totalPaid,
            outstandingBalance,
          };
        })
      );
    }

    const ver = markLocalDirty();
    const nextPurchases = [newPurchase, ...currentPurchases];
    purchasesRef.current = nextPurchases;
    setPurchases(nextPurchases);
    try {
      localStorage.setItem('pharmacare_purchases', JSON.stringify(nextPurchases));
    } catch {}

    // Send to server
    if (isOnline) {
      fetch('/api/purchase', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(newPurchase),
      })
        .then(res => {
          if (res.ok) {
            ackDedicatedMutation(ver);
            broadcastFullRefresh();
          } else {
            pullLatestDatabaseState(true);
          }
        })
        .catch(() => {});
    }

    logActivity(
      'PURCHASE_CREATED',
      isInvoiceOnly
        ? `Recorded supplier invoice ${purchaseData.invoiceNumber || purchaseNumber} (${purchaseNumber}) from ${purchaseData.supplierName} for Rs. ${purchaseData.totalAmount} (invoice-only, catalogue unchanged)`
        : `Recorded purchase order ${purchaseNumber} from ${purchaseData.supplierName} for Rs. ${purchaseData.totalAmount}`,
      { purchaseNumber, totalAmount: purchaseData.totalAmount, invoiceOnly: isInvoiceOnly }
    );

    addNotification(
      'purchase_recorded',
      isInvoiceOnly ? 'Supplier Invoice Recorded' : 'New Stock Purchase Recorded',
      isInvoiceOnly
        ? `Invoice ${purchaseData.invoiceNumber || purchaseNumber} (Rs. ${purchaseData.totalAmount}) saved from ${purchaseData.supplierName}. Medicine catalogue was not changed.`
        : `Order ${purchaseNumber} (Rs. ${purchaseData.totalAmount}) received from ${purchaseData.supplierName}. Inventory increased.`,
      'success',
      newPurchase.id
    );

    return { success: true, purchase: newPurchase };
  };

  const recordPurchasePayment = (purchaseId: string, amount: number) => {
    const currentPurchases = purchasesRef.current.length > 0 ? purchasesRef.current : purchases;
    const targetPurchase = currentPurchases.find(p => p.id === purchaseId);
    const actualPay = targetPurchase
      ? Math.max(0, Math.min(amount, Number(targetPurchase.balanceAmount || 0)))
      : Math.max(0, amount);
    if (actualPay <= 0) return;

    const ver = markLocalDirty();
    const isInvoiceOnly =
      Boolean(targetPurchase?.invoiceOnly) ||
      !Array.isArray(targetPurchase?.items) ||
      targetPurchase.items.length === 0;
    const targetSupplierId = isInvoiceOnly ? '' : (targetPurchase?.supplierId || '');

    setPurchases(prev => {
      const next = prev.map(p => {
        if (p.id !== purchaseId) return p;
        const pay = Math.max(0, Math.min(actualPay, Number(p.balanceAmount || 0)));
        const newPaid = Number((p.paidAmount + pay).toFixed(2));
        const newBalance = Number(Math.max(0, p.totalAmount - newPaid).toFixed(2));
        const newStatus: Purchase['paymentStatus'] = newBalance === 0 ? 'Paid' : newPaid > 0 ? 'Partial' : 'Pending';

        return {
          ...p,
          paidAmount: newPaid,
          balanceAmount: newBalance,
          paymentStatus: newStatus,
        };
      });
      purchasesRef.current = next;
      try {
        localStorage.setItem('pharmacare_purchases', JSON.stringify(next));
      } catch {}
      return next;
    });

    if (targetSupplierId) {
      setSuppliers(sups =>
        sups.map(s => {
          if (s.id !== targetSupplierId) return s;
          const updatedPaid = s.totalPaid + actualPay;
          const updatedOutstanding = Math.max(0, s.outstandingBalance - actualPay);
          return {
            ...s,
            totalPaid: updatedPaid,
            outstandingBalance: updatedOutstanding,
          };
        })
      );
    }

    if (isOnline) {
      fetch(`/api/purchase/${encodeURIComponent(purchaseId)}/payment`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ amount: actualPay }),
      })
        .then(res => {
          if (res.ok) {
            ackDedicatedMutation(ver);
            broadcastFullRefresh();
          } else {
            pullLatestDatabaseState(true);
          }
        })
        .catch(() => {});
    }

    logActivity('PAYMENT_RECORDED', `Paid Rs. ${actualPay} for Purchase ID ${purchaseId}`);
  };

  const updatePurchase = (
    purchaseId: string,
    updates: {
      supplierName: string;
      invoiceNumber: string;
      purchaseDate: string;
      totalAmount: number;
      paidAmount: number;
      paymentMethod: PaymentMethod;
      notes?: string;
    }
  ): { success: boolean; error?: string } => {
    const isAdminActor = currentUser?.role === 'admin' || currentUser?.id === OWNER_ACCOUNT.id;
    if (!isAdminActor) {
      return { success: false, error: 'Only Admin / Store Owner can edit supplier invoices.' };
    }

    const currentPurchases = purchasesRef.current.length > 0 ? purchasesRef.current : purchases;
    const target = currentPurchases.find(p => p && p.id === purchaseId);
    if (!target) {
      return { success: false, error: 'Invoice record not found.' };
    }

    const cleanSupplier = String(updates.supplierName || '').trim();
    const cleanInvoiceNo = String(updates.invoiceNumber || '').trim();
    const totalAmount = Number(Math.max(0, Number(updates.totalAmount || 0)).toFixed(2));
    const paidAmount = Number(Math.min(totalAmount, Math.max(0, Number(updates.paidAmount || 0))).toFixed(2));
    const balanceAmount = Number(Math.max(0, totalAmount - paidAmount).toFixed(2));

    if (!cleanSupplier) return { success: false, error: 'Please enter the supplier or vendor name.' };
    if (!cleanInvoiceNo) return { success: false, error: 'Please enter the invoice or bill number.' };
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      return { success: false, error: 'Total invoice bill amount must be greater than 0.' };
    }

    const paymentStatus: Purchase['paymentStatus'] =
      balanceAmount <= 0.01 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Pending';
    const cleanNotes = String(updates.notes || '').trim();
    const cleanDate = String(updates.purchaseDate || target.purchaseDate).trim();
    const isStandalone = Boolean(target.invoiceOnly) || !Array.isArray(target.items) || target.items.length === 0;

    const ver = markLocalDirty();
    const nextPurchases = currentPurchases.map(p =>
      p.id === purchaseId
        ? {
            ...p,
            supplierId: isStandalone ? '' : p.supplierId,
            supplierName: cleanSupplier,
            invoiceNumber: cleanInvoiceNo,
            purchaseDate: cleanDate,
            totalAmount,
            paidAmount,
            balanceAmount,
            paymentStatus,
            paymentMethod: updates.paymentMethod || p.paymentMethod,
            notes: cleanNotes,
            ...(isStandalone ? { invoiceOnly: true } : {}),
          }
        : p
    );
    purchasesRef.current = nextPurchases;
    setPurchases(nextPurchases);
    try {
      localStorage.setItem('pharmacare_purchases', JSON.stringify(nextPurchases));
    } catch {}

    if (isOnline) {
      fetch(`/api/purchase/${encodeURIComponent(purchaseId)}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          supplierName: cleanSupplier,
          invoiceNumber: cleanInvoiceNo,
          purchaseDate: cleanDate,
          totalAmount,
          paidAmount,
          paymentMethod: updates.paymentMethod,
          notes: cleanNotes,
        }),
      })
        .then(res => {
          if (res.ok) {
            ackDedicatedMutation(ver);
            broadcastFullRefresh();
          } else {
            pullLatestDatabaseState(true);
          }
        })
        .catch(() => {});
    }

    logActivity(
      'PURCHASE_UPDATED',
      `Admin updated supplier invoice #${cleanInvoiceNo} (${cleanSupplier}) — Rs. ${totalAmount}`
    );

    addNotification(
      'purchase_recorded',
      'Supplier Invoice Updated',
      `Invoice #${cleanInvoiceNo} (${cleanSupplier}) updated successfully.`,
      'info',
      purchaseId
    );

    return { success: true };
  };

  const deletePurchase = (purchaseId: string): { success: boolean; error?: string } => {
    const isAdminActor = currentUser?.role === 'admin' || currentUser?.id === OWNER_ACCOUNT.id;
    if (!isAdminActor) {
      return { success: false, error: 'Only Admin / Store Owner can delete supplier invoices.' };
    }

    const currentPurchases = purchasesRef.current.length > 0 ? purchasesRef.current : purchases;
    const target = currentPurchases.find(p => p && p.id === purchaseId);
    if (!target) {
      return { success: false, error: 'Invoice record not found.' };
    }

    const ver = markLocalDirty();
    recordDeletedId(purchaseId);

    const nextPurchases = currentPurchases.filter(p => p.id !== purchaseId);
    purchasesRef.current = nextPurchases;
    setPurchases(nextPurchases);
    try {
      localStorage.setItem('pharmacare_purchases', JSON.stringify(nextPurchases));
    } catch {}

    if (isOnline) {
      fetch(`/api/purchase/${encodeURIComponent(purchaseId)}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      })
        .then(res => {
          if (res.ok) {
            ackDedicatedMutation(ver);
            broadcastFullRefresh();
          } else {
            pullLatestDatabaseState(true);
          }
        })
        .catch(() => {});
    }

    logActivity(
      'PURCHASE_DELETED',
      `Admin deleted supplier invoice #${target.invoiceNumber || purchaseId} (${target.supplierName || ''})`
    );

    addNotification(
      'purchase_recorded',
      'Supplier Invoice Deleted',
      `Removed invoice #${target.invoiceNumber || target.purchaseNumber}.`,
      'warning',
      purchaseId
    );

    return { success: true };
  };

  // Suppliers & Customers
  const addSupplier = (supplier: Omit<Supplier, 'id' | 'totalPurchases' | 'totalPaid' | 'outstandingBalance' | 'createdAt'>) => {
    const ver = markLocalDirty();
    const newSup: Supplier = {
      ...supplier,
      id: `sup-${Date.now()}`,
      totalPurchases: 0,
      totalPaid: 0,
      outstandingBalance: supplier.openingBalance || 0,
      createdAt: getStoreTodayDateStr(),
    };
    setSuppliers(prev => [newSup, ...prev]);
    fetch('/api/supplier', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(newSup),
    })
      .then(res => {
        if (res.ok) ackDedicatedMutation(ver);
      })
      .catch(() => {});
    logActivity('SUPPLIER_ADDED', `Registered supplier: ${newSup.companyName}`);
  };

  const updateSupplier = (id: string, updated: Partial<Supplier>) => {
    const ver = markLocalDirty();
    setSuppliers(prev => prev.map(s => (s.id === id ? { ...s, ...updated } : s)));
    fetch(`/api/supplier/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(updated),
    })
      .then(res => {
        if (res.ok) ackDedicatedMutation(ver);
      })
      .catch(() => {});
    logActivity('SUPPLIER_UPDATED', `Updated supplier ID ${id}`);
  };

  const deleteSupplier = (id: string) => {
    const ver = markLocalDirty();
    recordDeletedId(id);
    setSuppliers(prev => prev.filter(s => s.id !== id));
    fetch(`/api/supplier/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    })
      .then(res => {
        if (res.ok) ackDedicatedMutation(ver);
      })
      .catch(() => {});
    logActivity('SUPPLIER_DELETED', `Deleted supplier ID ${id}`);
  };

  const recordSupplierPayment = (supplierId: string, amount: number) => {
    const targetSupplier = suppliers.find(s => s.id === supplierId);
    const actualPay = targetSupplier
      ? Math.max(0, Math.min(amount, Number(targetSupplier.outstandingBalance || 0)))
      : Math.max(0, amount);
    if (actualPay <= 0) return;

    const ver = markLocalDirty();
    setSuppliers(prev =>
      prev.map(s => {
        if (s.id !== supplierId) return s;
        const pay = Math.max(0, Math.min(actualPay, Number(s.outstandingBalance || 0)));
        const totalPaid = s.totalPaid + pay;
        const outstandingBalance = Math.max(0, s.outstandingBalance - pay);
        return {
          ...s,
          totalPaid,
          outstandingBalance,
        };
      })
    );
    fetch(`/api/supplier/${encodeURIComponent(supplierId)}/payment`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ amount: actualPay }),
    })
      .then(res => {
        if (res.ok) ackDedicatedMutation(ver);
      })
      .catch(() => {});
    logActivity('SUPPLIER_PAYMENT', `Disbursed supplier payment of Rs. ${actualPay} to ID: ${supplierId}`);
  };

  const addCustomer = (
    customer: Omit<Customer, 'id' | 'totalPurchases' | 'outstandingBalance' | 'createdAt'> & {
      openingBalance?: number;
    }
  ): { success: boolean; customer?: Customer; error?: string } => {
    const cleanName = String(customer?.name || '').trim();
    if (!cleanName) {
      return { success: false, error: 'Customer name is required.' };
    }
    const cleanPhone = String(customer?.phone || '').trim();
    const cleanAddress = String(customer?.address || '').trim();
    const cleanEmail = String(customer?.email || '').trim();

    const normPhone = cleanPhone.replace(/\D+/g, '');
    const normName = cleanName.replace(/\s+/g, ' ').toLowerCase();
    const normAddr = cleanAddress.replace(/\s+/g, ' ').toLowerCase();

    const currentCustomers = customersRef.current.length > 0 ? customersRef.current : customers;
    if (normPhone) {
      const dupPhone = currentCustomers.find(c => String(c.phone || '').replace(/\D+/g, '') === normPhone);
      if (dupPhone) {
        return {
          success: false,
          error: `A customer with this mobile number already exists (${dupPhone.name}).`,
        };
      }
    }

    const dupExact = currentCustomers.find(
      c =>
        String(c.name || '').replace(/\s+/g, ' ').toLowerCase() === normName &&
        String(c.address || '').replace(/\s+/g, ' ').toLowerCase() === normAddr &&
        String(c.phone || '').replace(/\D+/g, '') === normPhone
    );
    if (dupExact) {
      return {
        success: false,
        error: 'A matching customer profile already exists.',
      };
    }

    const opening = Number(Math.max(0, Number(customer?.openingBalance || 0)).toFixed(2));
    const ver = markLocalDirty();
    const newCust: Customer = {
      name: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      address: cleanAddress,
      id: `cust-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
      openingBalance: opening,
      totalPurchases: 0,
      totalPaid: 0,
      outstandingBalance: opening,
      createdAt: getStoreTodayDateStr(),
    };
    const nextCustomers = [newCust, ...currentCustomers];
    customersRef.current = nextCustomers;
    setCustomers(nextCustomers);
    try {
      localStorage.setItem('pharmacare_customers', JSON.stringify(nextCustomers));
    } catch {}
    fetch('/api/customer', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(newCust),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        }
      })
      .catch(() => {});
    logActivity('CUSTOMER_ADDED', `Registered customer: ${newCust.name}${newCust.phone ? ` (${newCust.phone})` : ''}`);
    return { success: true, customer: newCust };
  };

  const updateCustomer = (id: string, updated: Partial<Customer>): { success: boolean; error?: string } => {
    if ('name' in updated && !String(updated.name || '').trim()) {
      return { success: false, error: 'Customer name cannot be empty.' };
    }
    const target = customers.find(c => c.id === id);
    if (!target) {
      return { success: false, error: 'Customer not found.' };
    }

    const cleanName = 'name' in updated ? String(updated.name || '').trim() : target.name;
    const cleanPhone = 'phone' in updated ? String(updated.phone || '').trim() : String(target.phone || '').trim();
    const cleanAddress = 'address' in updated ? String(updated.address || '').trim() : String(target.address || '').trim();
    const cleanEmail = 'email' in updated ? String(updated.email || '').trim() : String(target.email || '').trim();

    const normPhone = cleanPhone.replace(/\D+/g, '');
    if (normPhone) {
      const dupPhone = customers.find(
        c => c.id !== id && String(c.phone || '').replace(/\D+/g, '') === normPhone
      );
      if (dupPhone) {
        return {
          success: false,
          error: `Another customer already uses this mobile number (${dupPhone.name}).`,
        };
      }
    }

    const sanitizedUpdate: Partial<Customer> = {
      ...updated,
      name: cleanName,
      phone: cleanPhone,
      address: cleanAddress,
      email: cleanEmail,
    };

    const ver = markLocalDirty();
    setCustomers(prev => {
      const next = prev.map(c => (c.id === id ? { ...c, ...sanitizedUpdate } : c));
      customersRef.current = next;
      try {
        localStorage.setItem('pharmacare_customers', JSON.stringify(next));
      } catch {}
      return next;
    });
    fetch(`/api/customer/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(sanitizedUpdate),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        }
      })
      .catch(() => {});
    logActivity('CUSTOMER_UPDATED', `Updated customer ${cleanName} (${id})`);
    return { success: true };
  };

  const deleteCustomer = (id: string, options?: { force?: boolean }): { success: boolean; error?: string } => {
    const target = customers.find(c => c.id === id);
    if (!target) {
      return { success: false, error: 'Customer not found.' };
    }
    const isAdminActor = currentUser?.role === 'admin' || currentUser?.id === OWNER_ACCOUNT.id;
    const allowForce = Boolean(options?.force && isAdminActor);

    if (Number(target.outstandingBalance || 0) > 0.01 && !allowForce) {
      return {
        success: false,
        error: `Cannot delete ${target.name} while Rs. ${Number(target.outstandingBalance).toLocaleString('en-PK')} Udhaar balance is outstanding.`,
      };
    }

    const ver = markLocalDirty();
    recordDeletedId(id);

    // Clean up orphaned Udhaar recovery payments belonging to this customer
    const knownSaleIds = new Set(sales.map(s => s.id));
    const orphanRecoveryIds = payments
      .filter(
        p =>
          p.type === 'customer_payment' &&
          p.partyId === id &&
          !p.isInitialSalePayment &&
          (p.referenceId === id || !knownSaleIds.has(p.referenceId))
      )
      .map(p => p.id);

    orphanRecoveryIds.forEach(pid => {
      if (pid) recordDeletedId(pid);
    });

    if (orphanRecoveryIds.length > 0) {
      const orphanSet = new Set(orphanRecoveryIds);
      setPayments(prev => {
        const next = prev.filter(p => !orphanSet.has(p.id));
        try {
          localStorage.setItem('pharmacare_payments', JSON.stringify(next));
        } catch {}
        return next;
      });
    }

    setCustomers(prev => {
      const next = prev.filter(c => c.id !== id);
      customersRef.current = next;
      try {
        localStorage.setItem('pharmacare_customers', JSON.stringify(next));
      } catch {}
      return next;
    });

    fetch(`/api/customer/${encodeURIComponent(id)}${allowForce ? '?force=1' : ''}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        }
      })
      .catch(() => {});
    logActivity(
      'CUSTOMER_DELETED',
      `Deleted customer ${target.name} (${id})${allowForce ? ' [Admin Entry Delete]' : ''}`
    );
    return { success: true };
  };

  const deleteCustomerPayment = (paymentId: string): { success: boolean; error?: string } => {
    const isAdminActor = currentUser?.role === 'admin' || currentUser?.id === OWNER_ACCOUNT.id;
    if (!isAdminActor) {
      return { success: false, error: 'Only Admin / Store Owner can delete payment entries.' };
    }

    const targetPay = payments.find(p => p.id === paymentId);
    if (!targetPay) {
      return { success: false, error: 'Payment record not found.' };
    }

    const payAmt = Number(Math.max(0, Number(targetPay.amount || 0)).toFixed(2));
    const ver = markLocalDirty();
    recordDeletedId(paymentId);

    setPayments(prev => {
      const next = prev.filter(p => p.id !== paymentId);
      try {
        localStorage.setItem('pharmacare_payments', JSON.stringify(next));
      } catch {}
      return next;
    });

    if (targetPay.type === 'customer_payment' && targetPay.partyId) {
      setCustomers(prev => {
        const next = prev.map(c => {
          if (c.id !== targetPay.partyId) return c;
          const prevPaid =
            c.totalPaid !== undefined && c.totalPaid !== null
              ? Number(c.totalPaid)
              : Math.max(0, Number(c.totalPurchases || 0) - Number(c.outstandingBalance || 0));
          const nextTotalPaid = Number(Math.max(0, prevPaid - payAmt).toFixed(2));
          const maxReceivable = Math.max(
            0,
            Number(c.openingBalance || 0) + Number(c.totalPurchases || 0) - nextTotalPaid
          );
          const nextOutstanding = Number(
            Math.min(Number(c.outstandingBalance || 0) + payAmt, maxReceivable).toFixed(2)
          );
          return {
            ...c,
            totalPaid: nextTotalPaid,
            outstandingBalance: nextOutstanding,
          };
        });
        customersRef.current = next;
        try {
          localStorage.setItem('pharmacare_customers', JSON.stringify(next));
        } catch {}
        return next;
      });
    }

    if (targetPay.isInitialSalePayment && targetPay.referenceId) {
      setSales(prev => {
        const next = prev.map(s => {
          if (s.id !== targetPay.referenceId) return s;
          const grandTotal = Number(Math.max(0, Number(s.grandTotal || 0)).toFixed(2));
          const nextPaid = Number(Math.max(0, Number(s.amountPaid || 0) - payAmt).toFixed(2));
          const recovered = getSaleRecoveredPaid(s);
          const nextOut = Number(Math.max(0, grandTotal - Math.min(grandTotal, nextPaid) - recovered).toFixed(2));
          const paymentStatus: BillPaymentStatus =
            nextOut <= 0.01 ? 'Paid' : nextPaid + recovered > 0.01 ? 'Partial Paid' : 'Unpaid';
          return {
            ...s,
            amountPaid: nextPaid,
            outstandingBalance: nextOut,
            paymentStatus,
          };
        });
        try {
          localStorage.setItem('pharmacare_sales', JSON.stringify(next));
        } catch {}
        return next;
      });
    } else if (targetPay.type === 'customer_payment' && targetPay.partyId) {
      const explicitAllocs = Array.isArray(targetPay.allocations) ? targetPay.allocations : [];
      setSales(prev => {
        let next = prev;
        if (explicitAllocs.length > 0) {
          const allocMap = new Map<string, number>();
          explicitAllocs.forEach(a => {
            if (a && a.saleId && Number(a.amount || 0) > 0) {
              allocMap.set(a.saleId, Number(((allocMap.get(a.saleId) || 0) + Number(a.amount || 0)).toFixed(2)));
            }
          });
          next = prev.map(s => {
            const revAmt = allocMap.get(s.id);
            if (!revAmt) return s;
            const grandTotal = Number(Math.max(0, Number(s.grandTotal || 0)).toFixed(2));
            const applied = getSaleAppliedPaid(s);
            const prevRec = getSaleRecoveredPaid(s);
            const restored = Math.min(prevRec > 0 ? prevRec : revAmt, revAmt);
            const nextRec = Number(Math.max(0, prevRec - restored).toFixed(2));
            const curOut = getSaleOutstandingBalance(s);
            const maxOut = Number(Math.max(0, grandTotal - applied - nextRec).toFixed(2));
            const nextOut = Number(Math.min(maxOut, curOut + restored).toFixed(2));
            const paymentStatus: BillPaymentStatus =
              nextOut <= 0.01 ? 'Paid' : applied + nextRec > 0.01 ? 'Partial Paid' : 'Unpaid';
            return {
              ...s,
              recoveredPaid: nextRec > 0 ? nextRec : undefined,
              outstandingBalance: nextOut,
              paymentStatus,
            };
          });
        } else {
          // Safe LIFO fallback for legacy recovery payments recorded before per-bill allocations
          const candidateIds = prev
            .filter(
              s =>
                s &&
                s.customerId === targetPay.partyId &&
                s.status !== 'returned' &&
                getSaleRecoveredPaid(s) > 0.009
            )
            .sort((a, b) => {
              const dc = String(b.date || '').localeCompare(String(a.date || ''));
              if (dc !== 0) return dc;
              const tc = String(b.time || '').localeCompare(String(a.time || ''));
              if (tc !== 0) return tc;
              return String(b.id || '').localeCompare(String(a.id || ''));
            })
            .map(s => s.id);

          if (candidateIds.length > 0) {
            let remRev = payAmt;
            const revBySaleId = new Map<string, number>();
            const saleById = new Map(prev.map(s => [s.id, s]));
            for (const sid of candidateIds) {
              if (remRev <= 0.009) break;
              const s = saleById.get(sid);
              if (!s) continue;
              const take = Number(Math.min(remRev, getSaleRecoveredPaid(s)).toFixed(2));
              if (take > 0) {
                revBySaleId.set(sid, take);
                remRev = Number((remRev - take).toFixed(2));
              }
            }
            next = prev.map(s => {
              const take = revBySaleId.get(s.id);
              if (!take) return s;
              const grandTotal = Number(Math.max(0, Number(s.grandTotal || 0)).toFixed(2));
              const applied = getSaleAppliedPaid(s);
              const nextRec = Number(Math.max(0, getSaleRecoveredPaid(s) - take).toFixed(2));
              const curOut = getSaleOutstandingBalance(s);
              const maxOut = Number(Math.max(0, grandTotal - applied - nextRec).toFixed(2));
              const nextOut = Number(Math.min(maxOut, curOut + take).toFixed(2));
              const paymentStatus: BillPaymentStatus =
                nextOut <= 0.01 ? 'Paid' : applied + nextRec > 0.01 ? 'Partial Paid' : 'Unpaid';
              return {
                ...s,
                recoveredPaid: nextRec > 0 ? nextRec : undefined,
                outstandingBalance: nextOut,
                paymentStatus,
              };
            });
          }
        }
        try {
          localStorage.setItem('pharmacare_sales', JSON.stringify(next));
        } catch {}
        return next;
      });
    }

    fetch(`/api/payment/${encodeURIComponent(paymentId)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        }
      })
      .catch(() => {});

    logActivity(
      'CUSTOMER_PAYMENT_DELETED',
      `Admin deleted payment entry ${targetPay.receiptNumber || paymentId} (Rs. ${payAmt}) for ${targetPay.partyName || 'Customer'}`
    );

    return { success: true };
  };

  const recordCustomerPayment = (
    customerId: string,
    amount: number,
    options?: {
      paymentMethod?: PaymentMethod;
      date?: string;
      remarks?: string;
      receiptNumber?: string;
      id?: string;
    }
  ): { success: boolean; payment?: PaymentRecord; customer?: Customer; error?: string } => {
    const targetCustomer = customers.find(c => c.id === customerId);
    if (!targetCustomer) {
      return { success: false, error: 'Customer account not found.' };
    }

    const payAmt = Number(Number(amount || 0).toFixed(2));
    if (!Number.isFinite(payAmt) || payAmt <= 0) {
      return { success: false, error: 'Payment amount must be greater than zero.' };
    }

    const currentOutstanding = Number(Math.max(0, Number(targetCustomer.outstandingBalance || 0)).toFixed(2));
    if (currentOutstanding <= 0.009) {
      return { success: false, error: `${targetCustomer.name} has no outstanding Udhaar balance.` };
    }

    if (payAmt > currentOutstanding + 0.01) {
      return {
        success: false,
        error: `Payment amount cannot exceed outstanding balance of Rs. ${currentOutstanding.toLocaleString('en-PK')}.`,
      };
    }

    if (options?.id && payments.some(p => p.id === options.id)) {
      return { success: false, error: 'Duplicate payment submission blocked.' };
    }

    const actualPay = Number(Math.min(payAmt, currentOutstanding).toFixed(2));
    const balanceAfter = Number(Math.max(0, currentOutstanding - actualPay).toFixed(2));
    const prevPaid =
      targetCustomer.totalPaid !== undefined && targetCustomer.totalPaid !== null
        ? Math.max(0, Number(targetCustomer.totalPaid))
        : Math.max(0, Number(targetCustomer.totalPurchases || 0) - currentOutstanding);
    const nextTotalPaid = Number((prevPaid + actualPay).toFixed(2));

    const payDate =
      options?.date && /^\d{4}-\d{2}-\d{2}$/.test(options.date.trim())
        ? options.date.trim()
        : getStoreTodayDateStr();
    const payTime = new Date().toLocaleTimeString('en-PK', { timeZone: 'Asia/Karachi', hour12: false });
    const paymentMethod: PaymentMethod = options?.paymentMethod || 'Cash';
    const receiptNumber =
      options?.receiptNumber?.trim() ||
      `RCP-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}${Math.random().toString(36).substring(2, 4).toUpperCase()}`;
    const cleanRemarks = String(options?.remarks || '').trim();
    const payId = options?.id || `pay-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

    // FIFO allocate payment across this customer's unpaid / partial-paid bills (oldest first)
    const openBills = (sales || [])
      .filter(
        s =>
          s &&
          s.customerId === customerId &&
          s.status !== 'returned' &&
          getSaleOutstandingBalance(s) > 0.009
      )
      .sort((a, b) => {
        const dc = String(a.date || '').localeCompare(String(b.date || ''));
        if (dc !== 0) return dc;
        const tc = String(a.time || '').localeCompare(String(b.time || ''));
        if (tc !== 0) return tc;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });

    let remToAllocate = actualPay;
    const allocations: { saleId: string; amount: number }[] = [];
    const allocMap = new Map<string, number>();
    for (const bill of openBills) {
      if (remToAllocate <= 0.009) break;
      const billOut = getSaleOutstandingBalance(bill);
      const take = Number(Math.min(remToAllocate, billOut).toFixed(2));
      if (take > 0) {
        allocations.push({ saleId: bill.id, amount: take });
        allocMap.set(bill.id, take);
        remToAllocate = Number((remToAllocate - take).toFixed(2));
      }
    }

    const paymentRecord: PaymentRecord = {
      id: payId,
      storeId: currentUser?.storeId || targetCustomer.storeId || 'store-main',
      type: 'customer_payment',
      referenceId: targetCustomer.id,
      partyId: targetCustomer.id,
      partyName: targetCustomer.name,
      amount: actualPay,
      paymentMethod,
      date: payDate,
      time: payTime,
      receiptNumber,
      remarks: cleanRemarks || undefined,
      notes: cleanRemarks || `Udhaar payment received from ${targetCustomer.name}`,
      balanceBefore: currentOutstanding,
      balanceAfter,
      isInitialSalePayment: false,
      allocations: allocations.length > 0 ? allocations : undefined,
      createdBy: currentUser?.id || 'usr-owner-1',
      createdByName: currentUser?.fullName || 'Store Staff',
    };

    const updatedCustomer: Customer = {
      ...targetCustomer,
      outstandingBalance: balanceAfter,
      totalPaid: nextTotalPaid,
      lastPaymentDate: payDate,
    };

    const ver = markLocalDirty();
    setCustomers(prev => {
      const next = prev.map(c => (c.id === customerId ? updatedCustomer : c));
      customersRef.current = next;
      try {
        localStorage.setItem('pharmacare_customers', JSON.stringify(next));
      } catch {}
      return next;
    });
    if (allocMap.size > 0) {
      setSales(prev => {
        const next = prev.map(s => {
          const take = allocMap.get(s.id);
          if (!take) return s;
          const applied = getSaleAppliedPaid(s);
          const nextRec = Number((getSaleRecoveredPaid(s) + take).toFixed(2));
          const curOut = getSaleOutstandingBalance(s);
          const nextOut = Number(Math.max(0, curOut - take).toFixed(2));
          const paymentStatus: BillPaymentStatus =
            nextOut <= 0.01 ? 'Paid' : applied + nextRec > 0.01 ? 'Partial Paid' : 'Unpaid';
          return {
            ...s,
            recoveredPaid: nextRec,
            outstandingBalance: nextOut,
            paymentStatus,
          };
        });
        try {
          localStorage.setItem('pharmacare_sales', JSON.stringify(next));
        } catch {}
        return next;
      });
    }
    setPayments(prev => {
      const next = [paymentRecord, ...prev];
      try {
        localStorage.setItem('pharmacare_payments', JSON.stringify(next));
      } catch {}
      return next;
    });

    fetch(`/api/customer/${encodeURIComponent(customerId)}/payment`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        id: payId,
        amount: actualPay,
        paymentMethod,
        date: payDate,
        time: payTime,
        remarks: cleanRemarks,
        receiptNumber,
      }),
    })
      .then(async res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        } else {
          let errMsg = `Could not save Udhaar payment (${receiptNumber}) on server.`;
          try {
            const j = await res.json();
            if (j?.error) errMsg = j.error;
          } catch {}
          addNotification('payment_due', 'Payment Sync Error', errMsg, 'warning', payId);
          ackDedicatedMutation(ver);
          pullLatestDatabaseState(true);
        }
      })
      .catch(() => {});

    logActivity(
      'CUSTOMER_PAYMENT',
      `Received Rs. ${actualPay} credit recovery from ${targetCustomer.name} via ${paymentMethod} (${receiptNumber}). Remaining due: Rs. ${balanceAfter}`,
      { customerId, customerName: targetCustomer.name, amount: actualPay, receiptNumber, balanceAfter }
    );

    addNotification(
      'sale_completed',
      `Payment Received (${receiptNumber})`,
      `Received Rs. ${actualPay} from ${targetCustomer.name} (${paymentMethod}). Remaining Udhaar: Rs. ${balanceAfter}.`,
      'success',
      paymentRecord.id
    );

    return { success: true, payment: paymentRecord, customer: updatedCustomer };
  };

  // Expenses
  const addExpense = (expense: Omit<Expense, 'id' | 'addedBy' | 'addedByName'>) => {
    const ver = markLocalDirty();
    const newExp: Expense = {
      ...expense,
      id: `exp-${Date.now()}`,
      addedBy: currentUser?.id || 'admin',
      addedByName: currentUser?.fullName || 'Pharmacist',
    };
    setExpenses(prev => [newExp, ...prev]);
    fetch('/api/expense', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(newExp),
    })
      .then(res => {
        if (res.ok) ackDedicatedMutation(ver);
      })
      .catch(() => {});
    logActivity('EXPENSE_ADDED', `Recorded ${newExp.category} expense: Rs. ${newExp.amount} - ${newExp.description}`);
  };

  const updateExpense = (id: string, updated: Partial<Expense>) => {
    const ver = markLocalDirty();
    setExpenses(prev => prev.map(e => (e.id === id ? { ...e, ...updated } : e)));
    fetch(`/api/expense/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(updated),
    })
      .then(res => {
        if (res.ok) ackDedicatedMutation(ver);
      })
      .catch(() => {});
    logActivity('EXPENSE_UPDATED', `Updated expense record ID: ${id}`);
  };

  const deleteExpense = (id: string) => {
    const ver = markLocalDirty();
    recordDeletedId(id);
    setExpenses(prev => prev.filter(e => e.id !== id));
    fetch(`/api/expense/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    })
      .then(res => {
        if (res.ok) ackDedicatedMutation(ver);
      })
      .catch(() => {});
    logActivity('EXPENSE_DELETED', `Removed expense record ID: ${id}`);
  };

  // Stock Adjustment
  const recordStockAdjustment = (adjustment: {
    medicineId: string;
    batchId: string;
    adjustedQuantity: number;
    adjustmentType: StockAdjustment['adjustmentType'];
    reason: string;
  }): { success: boolean; error?: string } => {
    const currentMeds = medicinesRef.current.length > 0 ? medicinesRef.current : medicines;
    const med = currentMeds.find(m => m.id === adjustment.medicineId);
    if (!med) return { success: false, error: 'Medicine not found' };

    const batch = med.batches.find(b => b.id === adjustment.batchId);
    if (!batch) return { success: false, error: 'Batch not found' };

    const previousQuantity = batch.quantity;
    const newQuantity = Math.max(0, previousQuantity + adjustment.adjustedQuantity);

    const adjRecord: StockAdjustment = {
      id: `adj-${Date.now()}`,
      medicineId: med.id,
      medicineName: med.name,
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      previousQuantity,
      adjustedQuantity: adjustment.adjustedQuantity,
      newQuantity,
      adjustmentType: adjustment.adjustmentType,
      reason: adjustment.reason,
      performedBy: currentUser?.id || 'admin',
      performedByName: currentUser?.fullName || 'Admin Pharmacist',
      timestamp: new Date().toLocaleString('en-PK', { timeZone: 'Asia/Karachi' }),
    };

    const ver = markLocalDirty();
    const nextMedicinesAfterAdj = currentMeds.map(m => {
      if (m.id !== med.id) return m;
      const updatedBatches = m.batches.map(b => (b.id === batch.id ? { ...b, quantity: newQuantity } : b));
      const totalQuantity = updatedBatches.reduce((acc, b) => acc + b.quantity, 0);
      return {
        ...m,
        batches: updatedBatches,
        totalQuantity,
      };
    });
    medicinesRef.current = nextMedicinesAfterAdj;
    setMedicines(nextMedicinesAfterAdj);
    try {
      localStorage.setItem('pharmacare_medicines', JSON.stringify(nextMedicinesAfterAdj));
    } catch {}

    setAdjustments(prev => [adjRecord, ...prev]);

    fetch('/api/adjustment', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(adjRecord),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        }
      })
      .catch(() => {});

    logActivity(
      'STOCK_ADJUSTED',
      `Adjusted ${med.name} (Batch ${batch.batchNumber}) by ${adjustment.adjustedQuantity > 0 ? '+' : ''}${adjustment.adjustedQuantity} units [${adjustment.adjustmentType}]: ${adjustment.reason}`
    );

    addNotification(
      'stock_adjustment',
      'Stock Adjustment Logged',
      `${med.name} batch ${batch.batchNumber} was adjusted (${adjustment.adjustedQuantity} units).`,
      'warning'
    );

    return { success: true };
  };

  const updateStockAdjustment = (
    id: string,
    updates: {
      adjustedQuantity: number;
      adjustmentType: StockAdjustment['adjustmentType'];
      reason: string;
    }
  ): { success: boolean; error?: string } => {
    const isAdminActor = currentUser?.role === 'admin' || currentUser?.id === OWNER_ACCOUNT.id;
    if (!isAdminActor) {
      return { success: false, error: 'Only Admin / Store Owner can update stock audit records.' };
    }

    const target = adjustments.find(a => a && a.id === id);
    if (!target) {
      return { success: false, error: 'Stock adjustment record not found.' };
    }

    const cleanReason = String(updates.reason || '').trim();
    if (!cleanReason) {
      return { success: false, error: 'Audit reason is required.' };
    }

    const newDelta = Number(updates.adjustedQuantity);
    if (!Number.isFinite(newDelta)) {
      return { success: false, error: 'Valid adjustment quantity is required.' };
    }

    const oldDelta =
      Number.isFinite(Number(target.newQuantity)) && Number.isFinite(Number(target.previousQuantity))
        ? Number(target.newQuantity) - Number(target.previousQuantity)
        : Number(target.adjustedQuantity || 0);
    const diffToApply = newDelta - oldDelta;

    const ver = markLocalDirty();

    const currentMeds = medicinesRef.current.length > 0 ? medicinesRef.current : medicines;
    const nextMedicines = currentMeds.map(m => {
      if (m.id !== target.medicineId) return m;
      const updatedBatches = m.batches.map(b => {
        if (b.id !== target.batchId && b.batchNumber !== target.batchNumber) return b;
        return {
          ...b,
          quantity: Math.max(0, Number(b.quantity || 0) + diffToApply),
        };
      });
      const totalQuantity = updatedBatches.reduce((acc, b) => acc + Number(b.quantity || 0), 0);
      return {
        ...m,
        batches: updatedBatches,
        totalQuantity,
      };
    });
    medicinesRef.current = nextMedicines;
    setMedicines(nextMedicines);
    try {
      localStorage.setItem('pharmacare_medicines', JSON.stringify(nextMedicines));
    } catch {}

    const nextNewQty = Math.max(0, Number(target.previousQuantity || 0) + newDelta);
    const updatedRecord: StockAdjustment = {
      ...target,
      adjustedQuantity: newDelta,
      newQuantity: nextNewQty,
      adjustmentType: updates.adjustmentType,
      reason: cleanReason,
    };

    setAdjustments(prev => {
      const next = prev.map(a => (a.id === id ? updatedRecord : a));
      try {
        localStorage.setItem('pharmacare_adjustments', JSON.stringify(next));
      } catch {}
      return next;
    });
    setStockTransactions(prev =>
      prev.map(stx =>
        stx && stx.referenceId === id && stx.type === 'adjustment'
          ? { ...stx, quantityChange: newDelta, newQuantity: nextNewQty }
          : stx
      )
    );

    fetch(`/api/adjustment/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        adjustedQuantity: newDelta,
        adjustmentType: updates.adjustmentType,
        reason: cleanReason,
      }),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        } else {
          pullLatestDatabaseState(true);
        }
      })
      .catch(() => {});

    logActivity(
      'STOCK_ADJUSTED',
      `Admin updated stock adjustment for ${target.medicineName} (Batch ${target.batchNumber}): change ${oldDelta > 0 ? `+${oldDelta}` : oldDelta} -> ${newDelta > 0 ? `+${newDelta}` : newDelta} [${updates.adjustmentType}]: ${cleanReason}`
    );

    addNotification(
      'stock_adjustment',
      'Stock Audit Updated',
      `${target.medicineName} (Batch ${target.batchNumber}) adjustment updated.`,
      'info'
    );

    return { success: true };
  };

  const deleteStockAdjustment = (id: string): { success: boolean; error?: string } => {
    const isAdminActor = currentUser?.role === 'admin' || currentUser?.id === OWNER_ACCOUNT.id;
    if (!isAdminActor) {
      return { success: false, error: 'Only Admin / Store Owner can delete stock audit records.' };
    }

    const target = adjustments.find(a => a && a.id === id);
    if (!target) {
      return { success: false, error: 'Stock adjustment record not found.' };
    }

    const delta =
      Number.isFinite(Number(target.newQuantity)) && Number.isFinite(Number(target.previousQuantity))
        ? Number(target.newQuantity) - Number(target.previousQuantity)
        : Number(target.adjustedQuantity || 0);

    const ver = markLocalDirty();
    recordDeletedId(id);

    const currentMeds = medicinesRef.current.length > 0 ? medicinesRef.current : medicines;
    const nextMedicines = currentMeds.map(m => {
      if (m.id !== target.medicineId) return m;
      const updatedBatches = m.batches.map(b => {
        if (b.id !== target.batchId && b.batchNumber !== target.batchNumber) return b;
        return {
          ...b,
          quantity: Math.max(0, Number(b.quantity || 0) - delta),
        };
      });
      const totalQuantity = updatedBatches.reduce((acc, b) => acc + Number(b.quantity || 0), 0);
      return {
        ...m,
        batches: updatedBatches,
        totalQuantity,
      };
    });
    medicinesRef.current = nextMedicines;
    setMedicines(nextMedicines);
    try {
      localStorage.setItem('pharmacare_medicines', JSON.stringify(nextMedicines));
    } catch {}

    setAdjustments(prev => {
      const next = prev.filter(a => a.id !== id);
      try {
        localStorage.setItem('pharmacare_adjustments', JSON.stringify(next));
      } catch {}
      return next;
    });
    setStockTransactions(prev => {
      const next = prev.filter(stx => {
        const isLinked = stx && stx.referenceId === id && stx.type === 'adjustment';
        if (isLinked && stx.id) recordDeletedId(stx.id);
        return !isLinked;
      });
      try {
        localStorage.setItem('pharmacare_stock_transactions', JSON.stringify(next));
      } catch {}
      return next;
    });

    fetch(`/api/adjustment/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        } else {
          pullLatestDatabaseState(true);
        }
      })
      .catch(() => {});

    logActivity(
      'STOCK_ADJUSTED',
      `Admin deleted stock adjustment for ${target.medicineName} (Batch ${target.batchNumber}) and reversed ${delta > 0 ? `+${delta}` : delta} units.`
    );

    addNotification(
      'stock_adjustment',
      'Stock Audit Record Deleted',
      `Removed adjustment for ${target.medicineName} (Batch ${target.batchNumber}) and reversed stock.`,
      'warning'
    );

    return { success: true };
  };

  // Staff Management
  const addStaff = (userData: Omit<User, 'id' | 'joiningDate'>) => {
    const ver = markLocalDirty();
    const newUser: User = {
      ...userData,
      id: `usr-staff-${Date.now()}`,
      username: userData.username.trim().toLowerCase().replace(/^@/, ''),
      password: userData.password || 'seller123',
      pin: userData.pin || '5678',
      joiningDate: getStoreTodayDateStr(),
      status: 'active',
    };
    deletedRecordIdsRef.current.delete(newUser.id);
    try {
      localStorage.setItem('pharmacare_deleted_ids', JSON.stringify(Array.from(deletedRecordIdsRef.current)));
    } catch {}
    const nextList = sanitizeStaffAccounts([...staffMembersRef.current, newUser]);
    staffMembersRef.current = nextList;
    setStaffMembers(nextList);
    try {
      localStorage.setItem('pharmacare_staff', JSON.stringify(nextList));
    } catch {}
    syncStaffList(nextList);

    fetch('/api/staff', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(newUser),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        }
      })
      .catch(() => {});

    logActivity('STAFF_CREATED', `Dr. Abdul Rehman (Owner) created new account for ${newUser.fullName} (${newUser.designation})`);
    addNotification('staff_activity', 'New Staff Account Created', `${newUser.fullName} (@${newUser.username}) was added as ${newUser.designation}.`, 'info');
  };

  const updateStaff = (id: string, updated: Partial<User>) => {
    const ver = markLocalDirty();
    const nextList = sanitizeStaffAccounts(
      staffMembersRef.current.map(u => (u.id === id ? { ...u, ...updated } : u))
    );
    staffMembersRef.current = nextList;
    setStaffMembers(nextList);
    try {
      localStorage.setItem('pharmacare_staff', JSON.stringify(nextList));
    } catch {}
    syncStaffList(nextList);

    fetch(`/api/staff/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(updated),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        }
      })
      .catch(() => {});

    logActivity('STAFF_UPDATED', `Updated staff account details for ID ${id}`);
  };

  const toggleStaffStatus = (id: string) => {
    if (id === OWNER_ACCOUNT.id) return;
    const ver = markLocalDirty();
    let toggledStatus: 'active' | 'inactive' = 'active';
    const nextList = sanitizeStaffAccounts(
      staffMembersRef.current.map(u => {
        if (u.id !== id) return u;
        toggledStatus = u.status === 'active' ? 'inactive' : 'active';
        return { ...u, status: toggledStatus };
      })
    );
    staffMembersRef.current = nextList;
    setStaffMembers(nextList);
    try {
      localStorage.setItem('pharmacare_staff', JSON.stringify(nextList));
    } catch {}
    syncStaffList(nextList);

    fetch(`/api/staff/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ status: toggledStatus }),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        }
      })
      .catch(() => {});
  };

  const deleteStaff = (id: string) => {
    if (id === OWNER_ACCOUNT.id) return;
    const ver = markLocalDirty();
    const target = staffMembersRef.current.find(u => u.id === id);
    recordDeletedId(id);
    const nextList = sanitizeStaffAccounts(staffMembersRef.current.filter(u => u.id !== id));
    staffMembersRef.current = nextList;
    staffForceReplaceRef.current = true;
    setStaffMembers(nextList);
    try {
      localStorage.setItem('pharmacare_staff', JSON.stringify(nextList));
    } catch {}
    syncStaffList(nextList, { forceReplace: true });

    fetch(`/api/staff/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        }
      })
      .catch(() => {});

    logActivity('STAFF_DELETED', `Dr. Abdul Rehman (Owner) removed staff account: ${target?.fullName || id}`);
    if (target) {
      addNotification('staff_activity', 'Staff Account Removed', `Account for ${target.fullName} (@${target.username}) was removed.`, 'warning');
    }
  };

  const removeAllOtherStaff = () => {
    const ver = markLocalDirty();
    staffMembersRef.current.forEach(u => {
      if (u && u.id && u.id !== OWNER_ACCOUNT.id) {
        recordDeletedId(u.id);
      }
    });
    const ownerOnly = staffMembersRef.current.filter(u => u.id === OWNER_ACCOUNT.id);
    const nextList = ownerOnly.length > 0 ? ownerOnly : [OWNER_ACCOUNT];
    staffMembersRef.current = nextList;
    staffForceReplaceRef.current = true;
    setStaffMembers(nextList);
    try {
      localStorage.setItem('pharmacare_staff', JSON.stringify(nextList));
    } catch {}
    syncStaffList(nextList, { forceReplace: true });

    fetch('/api/staff/all-others', {
      method: 'DELETE',
      headers: getAuthHeaders(),
    })
      .then(res => {
        if (res.ok) {
          ackDedicatedMutation(ver);
          broadcastFullRefresh();
        }
      })
      .catch(() => {});

    logActivity('STAFF_CLEARED', 'Dr. Abdul Rehman (Owner) removed all other staff accounts.');
    addNotification('staff_activity', 'All Other Staff Accounts Removed', 'Only Dr. Abdul Rehman (Owner) account remains active.', 'warning');
  };

  // Notifications
  const markNotificationRead = (id: string) => {
    setNotifications(prev => {
      const next = prev.map(n => (n.id === id ? { ...n, read: true } : n));
      try {
        localStorage.setItem('pharmacare_notifications', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const markAllNotificationsRead = () => {
    setNotifications(prev => {
      const next = prev.map(n => ({ ...n, read: true }));
      try {
        localStorage.setItem('pharmacare_notifications', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const clearNotification = (id: string) => {
    setNotifications(prev => {
      const next = prev.filter(n => n.id !== id);
      try {
        localStorage.setItem('pharmacare_notifications', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  // Settings
  const updateSettings = (newSettings: Partial<StoreSettings>) => {
    const ver = markLocalDirty();
    const merged = { ...settings, ...newSettings };
    setSettings(merged);
    fetch('/api/settings', {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(merged),
    })
      .then(res => {
        if (res.ok) ackDedicatedMutation(ver);
      })
      .catch(() => {});
    logActivity('SETTINGS_UPDATED', 'Updated store configuration & parameters');
  };

  const resetToDemoData = () => {
    setSettings(INITIAL_SETTINGS);
    setMedicines(INITIAL_MEDICINES);
    setSuppliers(INITIAL_SUPPLIERS);
    setCustomers(INITIAL_CUSTOMERS);
    setSales(INITIAL_SALES);
    setSaleReturns([]);
    setPurchases(INITIAL_PURCHASES);
    setExpenses(INITIAL_EXPENSES);
    setAdjustments(INITIAL_ADJUSTMENTS);
    setStockTransactions([]);
    setPayments([]);
    setAuditLogs(INITIAL_AUDIT_LOGS);
    setNotifications(INITIAL_NOTIFICATIONS);
    setStaffMembers(INITIAL_USERS);
    syncStaffList(INITIAL_USERS);
    logActivity('SYSTEM_RESET', 'Database was reset to default realistic demo fixtures.');
  };

  return (
    <StoreContext.Provider
      value={{
        settings,
        medicines,
        suppliers,
        customers,
        sales,
        saleReturns,
        purchases,
        expenses,
        adjustments,
        stockTransactions,
        payments,
        auditLogs,
        notifications,
        staffMembers,

        isOnline,
        isHydrating,
        pendingSyncCount,
        syncOfflineQueue,
        offlineSyncStatus,
        refreshData: async () => {
          await pullLatestDatabaseState(true);
        },

        backupSnapshots,
        fetchBackupSnapshots,
        createInstantSnapshot,
        restoreSnapshot,

        addMedicine,
        updateMedicine,
        deleteMedicine,
        addBatch,
        updateBatch,
        deleteBatch,
        addStockToMedicine,
        bulkImportMedicines,

        processSale,
        processSaleReturn,
        deleteSale,

        addPurchase,
        recordPurchasePayment,
        updatePurchase,
        deletePurchase,

        addSupplier,
        updateSupplier,
        deleteSupplier,
        recordSupplierPayment,

        addCustomer,
        updateCustomer,
        deleteCustomer,
        deleteCustomerPayment,
        recordCustomerPayment,

        addExpense,
        updateExpense,
        deleteExpense,

        recordStockAdjustment,
        updateStockAdjustment,
        deleteStockAdjustment,

        addStaff,
        updateStaff,
        toggleStaffStatus,
        deleteStaff,
        removeAllOtherStaff,

        markNotificationRead,
        markAllNotificationsRead,
        clearNotification,

        updateSettings,
        resetToDemoData,

        queuedPosItems,
        queueMedicinesForPos,
        clearQueuedPosItems,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
};

export function useStore() {
  const context = useContext(StoreContext);
  if (!context) {
    throw new Error('useStore must be used within a StoreProvider');
  }
  return context;
}
