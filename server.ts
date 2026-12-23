/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { type Request, type Response } from 'express';
import http from 'http';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { MongoClient, type Collection } from 'mongodb';
import {
  DATA_CLEAN_VERSION,
  INITIAL_SETTINGS,
  INITIAL_USERS,
  INITIAL_SUPPLIERS,
  INITIAL_CUSTOMERS,
  INITIAL_MEDICINES,
  INITIAL_EXPENSES,
  INITIAL_SALES,
  INITIAL_PURCHASES,
  INITIAL_ADJUSTMENTS,
  INITIAL_AUDIT_LOGS,
  INITIAL_NOTIFICATIONS,
  sanitizeStaffAccounts,
} from './src/data/initialData.ts';
import { requireAuth } from './src/middleware/auth.ts';
import { getOrCreateUser } from './src/db/users.ts';
import { loadStateFromCloudSql, syncStateToCloudSql } from './src/db/pharmacyStoreRepo.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.join(__dirname, 'data');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const DB_FILE = path.join(DATA_DIR, 'pharmacy_database.json');
const DEFAULT_STORE_ID = 'store-1';

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(BACKUPS_DIR)) {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
}

export function hashPassword(plain: string): string {
  return crypto.createHash('sha256').update(String(plain).trim()).digest('hex');
}

function getServerTodayDateStr(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().split('T')[0];
  }
}

function getServerTimeStr(): string {
  try {
    return new Date().toLocaleTimeString('en-PK', { timeZone: 'Asia/Karachi', hour12: false });
  } catch {
    return new Date().toTimeString().slice(0, 8);
  }
}

export interface DatabaseSchema {
  cleanVersion?: string;
  // 1. Stores
  stores: any[];
  // 2. Users & 3. Staff
  users: typeof INITIAL_USERS;
  staffMembers: typeof INITIAL_USERS;
  // 4. Medicines
  medicines: typeof INITIAL_MEDICINES;
  // 5. Medicine Categories
  categories: any[];
  // 6. Suppliers
  suppliers: typeof INITIAL_SUPPLIERS;
  // 7. Customers
  customers: typeof INITIAL_CUSTOMERS;
  // 8. Purchases & 9. Purchase Items
  purchases: typeof INITIAL_PURCHASES;
  purchaseItems: any[];
  // 10. Sales & 11. Sale Items + Additional Charges
  sales: typeof INITIAL_SALES;
  saleItems: any[];
  saleAdditionalCharges?: any[];
  saleReturns: any[];
  // 12. Stock Transactions
  stockTransactions: any[];
  adjustments: typeof INITIAL_ADJUSTMENTS;
  // 13. Expenses
  expenses: typeof INITIAL_EXPENSES;
  // 14. Payments
  payments: any[];
  // 15. Cash Memos / Invoices
  cashMemos: any[];
  // 16. Activity Logs
  auditLogs: typeof INITIAL_AUDIT_LOGS;
  notifications: typeof INITIAL_NOTIFICATIONS;
  // 17. Store Settings
  settings: typeof INITIAL_SETTINGS;
  // 18. Staff Permissions
  staffPermissions: any[];
  deletedIds?: string[];
  lastUpdated: string;
}

const DEFAULT_CATEGORIES = [
  'Analgesics & Antipyretics',
  'Antibiotics',
  'Gastrointestinal',
  'Antihistamines & Respiratory',
  'Cardiovascular & Hypertension',
  'Antidiabetics',
  'Vitamins & Supplements',
  'Dermatological',
  'Surgical & First Aid',
];

function getInitialDatabase(): DatabaseSchema {
  const now = new Date().toISOString();
  const usersWithHash = INITIAL_USERS.map(u => ({
    ...u,
    storeId: DEFAULT_STORE_ID,
    createdBy: 'usr-owner-1',
    passwordHash: hashPassword(u.password || 'admin'),
  }));
  return {
    cleanVersion: DATA_CLEAN_VERSION,
    stores: [
      {
        id: DEFAULT_STORE_ID,
        name: INITIAL_SETTINGS.storeName,
        ownerId: 'usr-owner-1',
        drugLicenseNumber: INITIAL_SETTINGS.drugLicenseNumber,
        taxRegistrationNumber: INITIAL_SETTINGS.taxRegistrationNumber,
        address: INITIAL_SETTINGS.storeAddress,
        city: INITIAL_SETTINGS.city,
        phone: INITIAL_SETTINGS.phone,
        email: INITIAL_SETTINGS.email,
        createdAt: now,
      },
    ],
    users: usersWithHash,
    staffMembers: usersWithHash,
    medicines: INITIAL_MEDICINES,
    categories: DEFAULT_CATEGORIES.map((name, idx) => ({
      id: `cat-${idx + 1}`,
      storeId: DEFAULT_STORE_ID,
      name,
      createdBy: 'usr-owner-1',
      createdAt: now,
    })),
    suppliers: INITIAL_SUPPLIERS,
    customers: INITIAL_CUSTOMERS,
    purchases: INITIAL_PURCHASES,
    purchaseItems: [],
    sales: INITIAL_SALES,
    saleItems: [],
    saleAdditionalCharges: [],
    saleReturns: [],
    stockTransactions: [],
    adjustments: INITIAL_ADJUSTMENTS,
    expenses: INITIAL_EXPENSES,
    payments: [],
    cashMemos: [],
    auditLogs: INITIAL_AUDIT_LOGS,
    notifications: INITIAL_NOTIFICATIONS,
    settings: INITIAL_SETTINGS,
    staffPermissions: usersWithHash.map(u => ({
      id: `perm-${u.id}`,
      storeId: DEFAULT_STORE_ID,
      userId: u.id,
      username: u.username,
      role: u.role,
      ...u.permissions,
    })),
    deletedIds: [],
    lastUpdated: now,
  };
}

function sanitizeDatabaseState(data: any): DatabaseSchema {
  if (!data || data.cleanVersion !== DATA_CLEAN_VERSION) {
    const clean = getInitialDatabase();
    const staff = sanitizeStaffAccounts(data?.staffMembers).map(u => ({
      ...u,
      storeId: DEFAULT_STORE_ID,
      createdBy: u.createdBy || 'usr-owner-1',
      passwordHash: u.passwordHash || hashPassword(u.password || (u.id === 'usr-owner-1' ? 'admin' : 'seller123')),
    }));
    clean.staffMembers = staff;
    clean.users = staff;
    return clean;
  }

  const now = new Date().toISOString();
  const deletedSet = new Set<string>(Array.isArray(data.deletedIds) ? data.deletedIds : []);

  const rawMedicines = Array.isArray(data.medicines) ? data.medicines : [];
  const cleanMedicines = rawMedicines
    .filter((m: any) => m && m.id && !deletedSet.has(m.id))
    .map((m: any) => {
      const batches = Array.isArray(m.batches) ? m.batches : [];
      const totalQuantity = batches.reduce((sum: number, b: any) => sum + Number(b.quantity || 0), 0);
      return {
        ...m,
        storeId: m.storeId || DEFAULT_STORE_ID,
        createdBy: m.createdBy || 'usr-owner-1',
        batches,
        totalQuantity,
      };
    });

  const cleanStaff = sanitizeStaffAccounts(data.staffMembers)
    .filter((u: any) => !deletedSet.has(u.id))
    .map((u: any) => {
      const r = u.role || 'staff';
      const isAdm = r === 'admin';
      const isCash = r === 'cashier';
      const rawP = u.permissions || {};
      return {
        ...u,
        storeId: u.storeId || DEFAULT_STORE_ID,
        createdBy: u.createdBy || 'usr-owner-1',
        passwordHash: u.passwordHash || hashPassword(u.password || (u.id === 'usr-owner-1' ? 'admin' : 'seller123')),
        permissions: {
          canMakeSales: rawP.canMakeSales !== undefined ? Boolean(rawP.canMakeSales) : true,
          canViewInventory: rawP.canViewInventory !== undefined ? Boolean(rawP.canViewInventory) : true,
          canAddCustomer: rawP.canAddCustomer !== undefined ? Boolean(rawP.canAddCustomer) : true,
          canViewReports: rawP.canViewReports !== undefined ? Boolean(rawP.canViewReports) : isAdm,
          canAdjustStock: rawP.canAdjustStock !== undefined ? Boolean(rawP.canAdjustStock) : isAdm || !isCash,
          canManagePurchases: rawP.canManagePurchases !== undefined ? Boolean(rawP.canManagePurchases) : isAdm || !isCash,
          canModifyPrices: rawP.canModifyPrices !== undefined ? Boolean(rawP.canModifyPrices) : isAdm || !isCash,
        },
      };
    });

  const cleanSuppliers = (Array.isArray(data.suppliers) ? data.suppliers : [])
    .filter((s: any) => s && s.id && !deletedSet.has(s.id))
    .map((s: any) => ({
      ...s,
      storeId: s.storeId || DEFAULT_STORE_ID,
      createdBy: s.createdBy || 'usr-owner-1',
    }));

  const cleanCustomers = (Array.isArray(data.customers) ? data.customers : [])
    .filter((c: any) => c && c.id && !deletedSet.has(c.id))
    .map((c: any) => {
      const tp = Number(Math.max(0, Number(c.totalPurchases || 0)).toFixed(2));
      const ob = Number(Math.max(0, Number(c.outstandingBalance || 0)).toFixed(2));
      const op = Number(Math.max(0, Number(c.openingBalance || 0)).toFixed(2));
      const derivedPaid = Math.max(0, op + tp - ob);
      return {
        ...c,
        storeId: c.storeId || DEFAULT_STORE_ID,
        createdBy: c.createdBy || 'usr-owner-1',
        phone: c.phone ? String(c.phone).trim() : '',
        address: c.address ? String(c.address).trim() : '',
        openingBalance: op,
        totalPurchases: tp,
        outstandingBalance: ob,
        totalPaid: c.totalPaid !== undefined && c.totalPaid !== null ? Number(Math.max(0, Number(c.totalPaid)).toFixed(2)) : Number(derivedPaid.toFixed(2)),
      };
    });

  const cleanSales = (Array.isArray(data.sales) ? data.sales : [])
    .filter((s: any) => s && s.id && !deletedSet.has(s.id))
    .map((s: any) => {
      const grand = Number(Math.max(0, Number(s.grandTotal || 0)).toFixed(2));
      const pMethod = s.paymentMethod || 'Cash';
      const rawPaid = s.amountPaid !== undefined && s.amountPaid !== null ? Number(s.amountPaid) : pMethod === 'Credit' ? 0 : grand;
      const paid = Number(Math.max(0, rawPaid).toFixed(2));
      const applied = Math.min(grand, paid);
      const recoveredPaid = Number(Math.max(0, Number(s.recoveredPaid || 0)).toFixed(2));
      const calcOut = Number(Math.max(0, grand - applied - recoveredPaid).toFixed(2));
      const saleOut = s.outstandingBalance !== undefined && s.outstandingBalance !== null ? Number(Math.max(0, Number(s.outstandingBalance)).toFixed(2)) : calcOut;
      const statusPay = saleOut <= 0.01 || grand <= 0 ? 'Paid' : applied + recoveredPaid > 0.01 ? 'Partial Paid' : 'Unpaid';
      return {
        ...s,
        storeId: s.storeId || DEFAULT_STORE_ID,
        createdBy: s.createdBy || s.staffId || 'usr-owner-1',
        amountPaid: paid,
        ...(recoveredPaid > 0 ? { recoveredPaid } : {}),
        outstandingBalance: saleOut,
        paymentStatus: statusPay,
      };
    });

  const cleanPurchases = (Array.isArray(data.purchases) ? data.purchases : [])
    .filter((p: any) => p && p.id && !deletedSet.has(p.id))
    .map((p: any) => ({
      ...p,
      storeId: p.storeId || DEFAULT_STORE_ID,
      createdBy: p.createdBy || 'usr-owner-1',
    }));

  const cleanExpenses = (Array.isArray(data.expenses) ? data.expenses : [])
    .filter((e: any) => e && e.id && !deletedSet.has(e.id))
    .map((e: any) => ({
      ...e,
      storeId: e.storeId || DEFAULT_STORE_ID,
      createdBy: e.createdBy || e.addedBy || 'usr-owner-1',
    }));

  const cleanAdjustments = (Array.isArray(data.adjustments) ? data.adjustments : [])
    .filter((a: any) => a && a.id && !deletedSet.has(a.id))
    .map((a: any) => ({
      ...a,
      storeId: a.storeId || DEFAULT_STORE_ID,
      createdBy: a.createdBy || a.performedBy || 'usr-owner-1',
    }));

  // Derive / synchronize relational child tables
  const categoryNames = new Set<string>(DEFAULT_CATEGORIES);
  cleanMedicines.forEach((m: any) => {
    if (m.category) categoryNames.add(m.category);
  });
  const categories = Array.from(categoryNames).map((name, idx) => ({
    id: `cat-${idx + 1}`,
    storeId: DEFAULT_STORE_ID,
    name,
    createdBy: 'usr-owner-1',
    createdAt: now,
  }));

  const saleItems: any[] = [];
  const saleAdditionalCharges: any[] = [];
  const cashMemos: any[] = [];
  cleanSales.forEach((sale: any) => {
    if (Array.isArray(sale.items)) {
      sale.items.forEach((item: any, idx: number) => {
        saleItems.push({
          ...item,
          id: item.id || `${sale.id}-item-${idx + 1}`,
          saleId: sale.id,
          storeId: DEFAULT_STORE_ID,
        });
      });
    }

    const rawCharges = Array.isArray(sale.additionalCharges) ? sale.additionalCharges : [];
    const normalizedCharges: any[] = [];
    let chargesTotal = 0;
    rawCharges.forEach((chg: any, idx: number) => {
      if (!chg || typeof chg !== 'object') return;
      const amt = Number(Number(chg.amount || 0).toFixed(2));
      if (!Number.isFinite(amt) || amt <= 0) return;
      const cName = String(chg.chargeName || chg.name || chg.category || 'Other Charges').trim().slice(0, 80) || 'Other Charges';
      const cCat = String(chg.category || cName).trim().slice(0, 60) || cName;
      const row = {
        id: String(chg.id || `${sale.id}-chg-${idx + 1}`),
        storeId: DEFAULT_STORE_ID,
        saleId: sale.id,
        invoiceNumber: String(chg.invoiceNumber || sale.invoiceNumber || sale.id),
        chargeName: cName,
        category: cCat,
        isCustom: Boolean(chg.isCustom),
        amount: amt,
        date: String(chg.date || sale.date || ''),
        time: String(chg.time || sale.time || ''),
        staffId: String(chg.staffId || sale.staffId || 'usr-owner-1'),
        staffName: String(chg.staffName || sale.staffName || 'Store Dispenser'),
      };
      normalizedCharges.push(row);
      saleAdditionalCharges.push(row);
      chargesTotal = Number((chargesTotal + amt).toFixed(2));
    });
    sale.additionalCharges = normalizedCharges;
    sale.additionalChargesTotal =
      normalizedCharges.length > 0 ? chargesTotal : Number(Number(sale.additionalChargesTotal || 0).toFixed(2));

    cashMemos.push({
      id: `memo-${sale.id}`,
      storeId: DEFAULT_STORE_ID,
      saleId: sale.id,
      invoiceNumber: sale.invoiceNumber,
      date: sale.date,
      time: sale.time,
      createdBy: sale.staffId || 'usr-owner-1',
      createdByName: sale.staffName || 'Store Dispenser',
      customerId: sale.customerId,
      customerName: sale.customerName,
      customerPhone: sale.customerPhone,
      subtotal: sale.subtotal,
      discountTotal: sale.discountTotal,
      taxTotal: sale.taxTotal,
      additionalChargesTotal: sale.additionalChargesTotal,
      grandTotal: sale.grandTotal,
      amountPaid: sale.amountPaid,
      changeGiven: sale.changeGiven,
      outstandingBalance: sale.outstandingBalance,
      paymentStatus: sale.paymentStatus,
      paymentMethod: sale.paymentMethod,
      itemsCount: Array.isArray(sale.items) ? sale.items.length : 0,
      status: sale.status || 'completed',
    });
  });

  const purchaseItems: any[] = [];
  cleanPurchases.forEach((po: any) => {
    if (Array.isArray(po.items)) {
      po.items.forEach((item: any, idx: number) => {
        purchaseItems.push({
          ...item,
          id: item.id || `${po.id}-pitem-${idx + 1}`,
          purchaseId: po.id,
          storeId: DEFAULT_STORE_ID,
        });
      });
    }
  });

  const settings = { ...INITIAL_SETTINGS, ...(data.settings || {}) };
  const stores = [
    {
      id: DEFAULT_STORE_ID,
      name: settings.storeName,
      ownerId: 'usr-owner-1',
      drugLicenseNumber: settings.drugLicenseNumber,
      taxRegistrationNumber: settings.taxRegistrationNumber,
      address: settings.storeAddress,
      city: settings.city,
      phone: settings.phone,
      email: settings.email,
      createdAt: data.stores?.[0]?.createdAt || now,
    },
  ];

  const staffPermissions = cleanStaff.map((u: any) => ({
    id: `perm-${u.id}`,
    storeId: DEFAULT_STORE_ID,
    userId: u.id,
    username: u.username,
    role: u.role,
    ...(u.permissions || {}),
  }));

  return {
    ...data,
    cleanVersion: DATA_CLEAN_VERSION,
    stores,
    users: cleanStaff,
    staffMembers: cleanStaff,
    medicines: cleanMedicines,
    categories,
    suppliers: cleanSuppliers,
    customers: cleanCustomers,
    purchases: cleanPurchases,
    purchaseItems,
    sales: cleanSales,
    saleItems,
    saleAdditionalCharges,
    saleReturns: Array.isArray(data.saleReturns) ? data.saleReturns : [],
    stockTransactions: (Array.isArray(data.stockTransactions) ? data.stockTransactions : []).filter(
      (t: any) => t && (!t.id || !deletedSet.has(t.id)) && (!t.referenceId || !deletedSet.has(t.referenceId))
    ),
    adjustments: cleanAdjustments,
    expenses: cleanExpenses,
    payments: Array.isArray(data.payments) ? data.payments : [],
    cashMemos,
    auditLogs: Array.isArray(data.auditLogs) ? data.auditLogs : [],
    notifications: Array.isArray(data.notifications) ? data.notifications : [],
    settings,
    staffPermissions,
    deletedIds: Array.from(deletedSet),
    lastUpdated: data.lastUpdated || now,
  };
}

// Optional MongoDB Atlas Cloud Persistence
const MONGODB_URI =
  process.env.MONGODB_URI ||
  process.env.MONGO_URI ||
  (process.env.DATABASE_URL?.startsWith('mongodb') ? process.env.DATABASE_URL : '');

let mongoClientInstance: MongoClient | null = null;
let mongoCollection: Collection<any> | null = null;
let mongoConnected = false;
let lastMongoSyncAt: string | null = null;
let mongoErrorMsg: string | null = null;
const MONGO_DB_NAME = process.env.MONGODB_DB_NAME || 'pharmacare_erp';

async function syncCollectionsToMongo(clean: DatabaseSchema): Promise<void> {
  if (!mongoClientInstance || !mongoConnected || !mongoCollection) return;
  try {
    const db = mongoClientInstance.db(MONGO_DB_NAME);
    await mongoCollection.updateOne(
      { _id: 'primary_store_state' },
      { $set: { state: clean, updatedAt: clean.lastUpdated } },
      { upsert: true }
    );

    const staffCol = db.collection('staff_accounts');
    if (Array.isArray(clean.staffMembers) && clean.staffMembers.length > 0) {
      await Promise.all(
        clean.staffMembers.map(user =>
          staffCol.updateOne({ id: user.id }, { $set: { ...user, updatedAt: clean.lastUpdated } }, { upsert: true })
        )
      );
      const validIds = clean.staffMembers.map(u => u.id);
      await staffCol.deleteMany({ id: { $nin: validIds } });
    }

    lastMongoSyncAt = new Date().toISOString();
    mongoErrorMsg = null;
  } catch (err: any) {
    mongoErrorMsg = err?.message || 'Failed to sync to MongoDB Atlas';
    console.error('Failed to sync state to MongoDB Atlas:', err);
  }
}

async function initMongoDB(): Promise<void> {
  if (!MONGODB_URI) return;
  try {
    mongoClientInstance = new MongoClient(MONGODB_URI);
    await mongoClientInstance.connect();
    const db = mongoClientInstance.db(MONGO_DB_NAME);
    mongoCollection = db.collection('pharmacy_store_state');
    mongoConnected = true;
    mongoErrorMsg = null;
    console.log('Connected to MongoDB Atlas cloud database successfully.');

    const existingDoc = await mongoCollection.findOne({ _id: 'primary_store_state' });
    if (existingDoc && existingDoc.state && existingDoc.state.cleanVersion === DATA_CLEAN_VERSION) {
      const cloudState = sanitizeDatabaseState(existingDoc.state);
      writeLocalFileOnly(cloudState);
      lastMongoSyncAt = new Date().toISOString();
    } else {
      const currentLocal = readDatabase();
      await syncCollectionsToMongo(currentLocal);
    }
  } catch (err: any) {
    mongoConnected = false;
    mongoErrorMsg = err?.message || 'Connection error';
  }
}

function writeLocalFileOnly(data: DatabaseSchema): void {
  data.cleanVersion = DATA_CLEAN_VERSION;
  data.lastUpdated = new Date().toISOString();
  const serialized = JSON.stringify(data, null, 2);
  const tmpFile = `${DB_FILE}.tmp.${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
  try {
    fs.writeFileSync(tmpFile, serialized, 'utf-8');
    fs.renameSync(tmpFile, DB_FILE);

    const hasRealData =
      (Array.isArray(data.staffMembers) && data.staffMembers.length > 1) ||
      (Array.isArray(data.medicines) && data.medicines.length > 0) ||
      (Array.isArray(data.sales) && data.sales.length > 0);
    if (hasRealData) {
      const autoBackup = path.join(BACKUPS_DIR, 'auto_latest.json');
      const autoTmp = `${autoBackup}.tmp.${Date.now()}`;
      fs.writeFileSync(autoTmp, serialized, 'utf-8');
      fs.renameSync(autoTmp, autoBackup);
    }
  } catch (err) {
    console.error('Failed atomic write to database:', err);
    if (fs.existsSync(tmpFile)) {
      try {
        fs.unlinkSync(tmpFile);
      } catch {}
    }
  }
}

function readDatabase(): DatabaseSchema {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.cleanVersion === DATA_CLEAN_VERSION) {
        return sanitizeDatabaseState(parsed);
      }
    }
  } catch (err) {
    console.error('Error reading pharmacy_database.json:', err);
  }

  // Try rolling backup recovery before ever falling back to clean initial DB
  try {
    const autoBackup = path.join(BACKUPS_DIR, 'auto_latest.json');
    if (fs.existsSync(autoBackup)) {
      const rawBak = fs.readFileSync(autoBackup, 'utf-8');
      const parsedBak = JSON.parse(rawBak);
      const payload = parsedBak?.data || parsedBak;
      if (payload && payload.cleanVersion === DATA_CLEAN_VERSION) {
        const recovered = sanitizeDatabaseState(payload);
        writeLocalFileOnly(recovered);
        return recovered;
      }
    }
  } catch {}

  const initial = getInitialDatabase();
  writeLocalFileOnly(initial);
  return initial;
}

// Active WebSocket clients for Real-Time Synchronization (Part 3)
let wssInstance: WebSocketServer | null = null;

function broadcastRealtimeUpdate(clean: DatabaseSchema, event = 'STATE_SYNC'): void {
  if (!wssInstance) return;
  const payload = JSON.stringify({
    type: 'DB_UPDATED',
    event,
    storeId: DEFAULT_STORE_ID,
    timestamp: clean.lastUpdated,
    data: clean,
  });
  wssInstance.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(payload);
      } catch {}
    }
  });
}

function writeDatabase(data: DatabaseSchema, event = 'STATE_SYNC'): DatabaseSchema {
  const clean = sanitizeDatabaseState(data);
  writeLocalFileOnly(clean);
  if (mongoCollection && mongoConnected) {
    syncCollectionsToMongo(clean);
  }
  if (process.env.SQL_HOST) {
    syncStateToCloudSql(clean).catch(() => {});
  }
  broadcastRealtimeUpdate(clean, event);
  return clean;
}

async function initCloudSql(): Promise<void> {
  if (!process.env.SQL_HOST) return;
  try {
    const cloudState = await loadStateFromCloudSql();
    if (cloudState && cloudState.cleanVersion === DATA_CLEAN_VERSION) {
      const clean = sanitizeDatabaseState(cloudState);
      writeLocalFileOnly(clean);
    } else {
      const currentLocal = readDatabase();
      await syncStateToCloudSql(currentLocal);
    }
  } catch (err: any) {
    console.error('[Database Error]:', { message: err?.message });
  }
}

function createBackupSnapshot(comment = 'Manual backup'): { snapshotId: string; filename: string } {
  const db = readDatabase();
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `backup_${timestamp}.json`;
  const filePath = path.join(BACKUPS_DIR, filename);

  const payload = {
    snapshotId: `snap-${Date.now()}`,
    comment,
    createdAt: new Date().toISOString(),
    data: db,
  };

  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf-8');
  return { snapshotId: payload.snapshotId, filename };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;

  // Attach Real-Time WebSocket Server on /ws
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  wssInstance = wss;

  wss.on('error', () => {
    // Ignore transient WebSocket server errors
  });

  wss.on('connection', ws => {
    ws.on('error', () => {
      // Ignore client connection drop errors
    });

    try {
      const db = readDatabase();
      ws.send(
        JSON.stringify({
          type: 'CONNECTED',
          storeId: DEFAULT_STORE_ID,
          timestamp: db.lastUpdated,
          data: db,
        })
      );
    } catch {}

    ws.on('message', raw => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'PING') {
          ws.send(JSON.stringify({ type: 'PONG', timestamp: new Date().toISOString() }));
        } else if (msg.type === 'REQUEST_STATE') {
          const db = readDatabase();
          ws.send(
            JSON.stringify({
              type: 'DB_UPDATED',
              event: 'REQUEST_STATE',
              storeId: DEFAULT_STORE_ID,
              timestamp: db.lastUpdated,
              data: db,
            })
          );
        }
      } catch {}
    });
  });

  app.use((req: Request, res: Response, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-User-Id, X-User-Role, X-Store-Id');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  app.use(express.json({ limit: '15mb' }));

  readDatabase();
  await initMongoDB();
  initCloudSql().catch(() => {});

  // Firebase Auth + Cloud SQL user synchronization endpoint
  app.post('/api/auth/google-sync', requireAuth, async (req: Request, res: Response) => {
    try {
      const decodedToken = (req as any).user;
      const syncedUser = await getOrCreateUser(decodedToken);
      res.json({ success: true, user: syncedUser });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to synchronize user account' });
    }
  });

  // Helper to inspect request actor role & permissions
  function getActorFromReq(req: Request, db: DatabaseSchema) {
    const headerUserId = String(req.headers['x-user-id'] || req.body?.actorId || '').trim();
    const headerRole = String(req.headers['x-user-role'] || req.body?.actorRole || '').trim();
    if (headerUserId) {
      const found = db.staffMembers.find(u => u.id === headerUserId || u.username === headerUserId);
      if (found) return found;
    }
    if (headerRole === 'staff' || headerRole === 'cashier' || headerRole === 'pharmacist') {
      const isCash = headerRole === 'cashier';
      return {
        id: headerUserId || 'staff-actor',
        role: headerRole,
        status: 'active',
        permissions: {
          canMakeSales: true,
          canViewInventory: true,
          canAddCustomer: true,
          canViewReports: false,
          canAdjustStock: !isCash,
          canManagePurchases: !isCash,
          canModifyPrices: !isCash,
        },
      } as any;
    }
    return db.staffMembers.find(u => u.id === 'usr-owner-1') || db.staffMembers[0];
  }

  // -------------------------------------------------------------
  // PART 1: COMPLETE DATABASE AUDIT ENDPOINT
  // -------------------------------------------------------------
  app.get('/api/audit-schema', (_req: Request, res: Response) => {
    try {
      const db = readDatabase();
      const tables = [
        { id: 1, name: 'Stores', key: 'stores', pk: 'id', fk: ['ownerId'], count: db.stores.length },
        { id: 2, name: 'Users', key: 'users', pk: 'id', fk: ['storeId', 'createdBy'], count: db.users.length },
        { id: 3, name: 'Staff', key: 'staffMembers', pk: 'id', fk: ['storeId', 'createdBy'], count: db.staffMembers.length },
        { id: 4, name: 'Medicines', key: 'medicines', pk: 'id', fk: ['storeId', 'createdBy', 'category'], count: db.medicines.length },
        { id: 5, name: 'Medicine Categories', key: 'categories', pk: 'id', fk: ['storeId'], count: db.categories.length },
        { id: 6, name: 'Suppliers', key: 'suppliers', pk: 'id', fk: ['storeId', 'createdBy'], count: db.suppliers.length },
        { id: 7, name: 'Customers', key: 'customers', pk: 'id', fk: ['storeId', 'createdBy'], count: db.customers.length },
        { id: 8, name: 'Purchases', key: 'purchases', pk: 'id', fk: ['storeId', 'supplierId', 'createdBy'], count: db.purchases.length },
        { id: 9, name: 'Purchase Items', key: 'purchaseItems', pk: 'id', fk: ['purchaseId', 'medicineId', 'storeId'], count: db.purchaseItems.length },
        { id: 10, name: 'Sales', key: 'sales', pk: 'id', fk: ['storeId', 'staffId', 'customerId', 'createdBy'], count: db.sales.length },
        { id: 11, name: 'Sale Items', key: 'saleItems', pk: 'id', fk: ['saleId', 'medicineId', 'batchId', 'storeId'], count: db.saleItems.length },
        { id: 12, name: 'Stock Transactions', key: 'stockTransactions', pk: 'id', fk: ['storeId', 'medicineId', 'batchId', 'createdBy'], count: db.stockTransactions.length },
        { id: 13, name: 'Expenses', key: 'expenses', pk: 'id', fk: ['storeId', 'addedBy', 'createdBy'], count: db.expenses.length },
        { id: 14, name: 'Payments', key: 'payments', pk: 'id', fk: ['storeId', 'referenceId', 'partyId', 'createdBy'], count: db.payments.length },
        { id: 15, name: 'Cash Memos / Invoices', key: 'cashMemos', pk: 'id', fk: ['storeId', 'saleId', 'invoiceNumber', 'createdBy'], count: db.cashMemos.length },
        { id: 16, name: 'Activity Logs', key: 'auditLogs', pk: 'id', fk: ['userId'], count: db.auditLogs.length },
        { id: 17, name: 'Store Settings', key: 'settings', pk: 'storeName', fk: ['storeId'], count: 1 },
        { id: 18, name: 'Staff Permissions', key: 'staffPermissions', pk: 'id', fk: ['storeId', 'userId'], count: db.staffPermissions.length },
        { id: 19, name: 'Sale Additional Charges', key: 'saleAdditionalCharges', pk: 'id', fk: ['saleId', 'storeId', 'staffId'], count: (db.saleAdditionalCharges || []).length },
      ];
      res.json({
        success: true,
        storeId: DEFAULT_STORE_ID,
        totalTablesVerified: tables.length,
        wsClientsConnected: wss.clients.size,
        tables,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/db-status
  app.get('/api/db-status', (_req: Request, res: Response) => {
    try {
      const db = readDatabase();
      res.json({
        success: true,
        storageEngine: mongoConnected ? 'hostinger_mongodb_atlas' : 'server_local_disk',
        mongoConfigured: Boolean(MONGODB_URI),
        mongoConnected,
        mongoDbName: MONGO_DB_NAME,
        lastMongoSyncAt,
        mongoErrorMsg,
        wsClientsConnected: wss.clients.size,
        localFilePath: 'data/pharmacy_database.json',
        lastUpdated: db.lastUpdated,
        counts: {
          stores: db.stores.length,
          staffAccounts: db.staffMembers.length,
          medicines: db.medicines.length,
          categories: db.categories.length,
          sales: db.sales.length,
          saleItems: db.saleItems.length,
          saleAdditionalCharges: (db.saleAdditionalCharges || []).length,
          purchases: db.purchases.length,
          purchaseItems: db.purchaseItems.length,
          suppliers: db.suppliers.length,
          customers: db.customers.length,
          expenses: db.expenses.length,
          payments: db.payments.length,
          cashMemos: db.cashMemos.length,
          stockTransactions: db.stockTransactions.length,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/db-sync-now
  app.post('/api/db-sync-now', async (_req: Request, res: Response) => {
    try {
      const db = readDatabase();
      writeDatabase(db, 'MANUAL_SYNC');
      if (MONGODB_URI && !mongoConnected) {
        await initMongoDB();
      }
      if (mongoConnected) {
        await syncCollectionsToMongo(db);
      }
      res.json({
        success: true,
        storageEngine: mongoConnected ? 'hostinger_mongodb_atlas' : 'server_local_disk',
        mongoConnected,
        lastUpdated: db.lastUpdated,
        lastMongoSyncAt,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  function mergeCollectionById<T extends { id: string }>(
    existingArr: T[] = [],
    incomingArr: T[] = [],
    deletedSet: Set<string> = new Set()
  ): T[] {
    const map = new Map<string, T>();
    if (Array.isArray(existingArr)) {
      existingArr.forEach(item => {
        if (item && item.id && !deletedSet.has(item.id)) map.set(item.id, item);
      });
    }
    if (Array.isArray(incomingArr)) {
      incomingArr.forEach(item => {
        if (item && item.id && !deletedSet.has(item.id)) map.set(item.id, item);
      });
    }
    return Array.from(map.values());
  }

  async function readLatestDatabaseWithMongo(): Promise<DatabaseSchema> {
    const localDb = readDatabase();
    if (!mongoClientInstance || !mongoConnected) {
      return localDb;
    }
    try {
      const db = mongoClientInstance.db(MONGO_DB_NAME);
      const staffCol = db.collection('staff_accounts');
      const mongoStaff = await staffCol.find({}).toArray();
      const stateDoc = await mongoCollection?.findOne({ _id: 'primary_store_state' });

      const mergedStaffMap = new Map<string, any>();
      (localDb.staffMembers || []).forEach(u => {
        if (u && u.id) mergedStaffMap.set(u.id, u);
      });
      if (stateDoc?.state?.staffMembers && Array.isArray(stateDoc.state.staffMembers)) {
        stateDoc.state.staffMembers.forEach((u: any) => {
          if (u && u.id) mergedStaffMap.set(u.id, u);
        });
      }
      mongoStaff.forEach((u: any) => {
        if (u && u.id) {
          const { _id, ...rest } = u;
          mergedStaffMap.set(rest.id, rest);
        }
      });

      const mergedDb = sanitizeDatabaseState({
        ...(stateDoc?.state || {}),
        ...localDb,
        medicines:
          localDb.medicines.length >= (stateDoc?.state?.medicines?.length || 0)
            ? localDb.medicines
            : stateDoc.state.medicines,
        staffMembers: sanitizeStaffAccounts(Array.from(mergedStaffMap.values())),
      });
      writeLocalFileOnly(mergedDb);
      return mergedDb;
    } catch {
      return localDb;
    }
  }

  // GET /api/state
  app.get('/api/state', async (_req: Request, res: Response) => {
    try {
      const db = await readLatestDatabaseWithMongo();
      res.json({
        success: true,
        storageEngine: mongoConnected ? 'mongodb_atlas' : 'local_disk',
        data: db,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/sync
  app.post('/api/sync', async (req: Request, res: Response) => {
    try {
      const incoming = req.body;
      if (!incoming || !Array.isArray(incoming.medicines)) {
        return res.status(400).json({ success: false, error: 'Invalid state payload' });
      }

      const existingDb = await readLatestDatabaseWithMongo();
      const deletedSet = new Set<string>(incoming.resetDeletedIds ? [] : existingDb.deletedIds || []);
      if (Array.isArray(incoming.deletedIds)) {
        incoming.deletedIds.forEach((id: string) => deletedSet.add(id));
      }

      if (incoming.forceReplaceAll) {
        const replaced = writeDatabase(
          {
            ...existingDb,
            ...incoming,
            cleanVersion: DATA_CLEAN_VERSION,
            deletedIds: Array.from(deletedSet),
            lastUpdated: new Date().toISOString(),
          },
          'CLIENT_SYNC'
        );
        return res.json({
          success: true,
          storageEngine: mongoConnected ? 'mongodb_atlas' : 'local_disk',
          message: 'Database state replaced and persisted',
          staffCount: replaced.staffMembers.length,
          medicineCount: replaced.medicines.length,
          data: replaced,
        });
      }

      const mergedStaff = incoming.forceStaffReplace
        ? incoming.staffMembers.filter((u: any) => !deletedSet.has(u.id))
        : mergeCollectionById(existingDb.staffMembers, incoming.staffMembers, deletedSet);

      const mergedMedicines = incoming.forceMedicineReplace
        ? incoming.medicines.filter((m: any) => !deletedSet.has(m.id))
        : mergeCollectionById(existingDb.medicines, incoming.medicines, deletedSet);

      const safeIncomingSettings = { ...(existingDb.settings || {}) } as any;
      if (incoming.settings && typeof incoming.settings === 'object') {
        Object.entries(incoming.settings).forEach(([k, v]) => {
          if (v !== '' && v !== null && v !== undefined) {
            safeIncomingSettings[k] = v;
          }
        });
      }

      const nextDb: DatabaseSchema = {
        ...existingDb,
        ...incoming,
        settings: safeIncomingSettings,
        cleanVersion: DATA_CLEAN_VERSION,
        medicines: mergedMedicines,
        suppliers: mergeCollectionById(existingDb.suppliers, incoming.suppliers, deletedSet),
        customers: mergeCollectionById(existingDb.customers, incoming.customers, deletedSet),
        sales: mergeCollectionById(existingDb.sales, incoming.sales, deletedSet),
        saleReturns: mergeCollectionById(existingDb.saleReturns, incoming.saleReturns, deletedSet),
        purchases: mergeCollectionById(existingDb.purchases, incoming.purchases, deletedSet),
        expenses: mergeCollectionById(existingDb.expenses, incoming.expenses, deletedSet),
        adjustments: mergeCollectionById(existingDb.adjustments, incoming.adjustments, deletedSet),
        payments: mergeCollectionById(existingDb.payments, incoming.payments, deletedSet),
        stockTransactions: mergeCollectionById(existingDb.stockTransactions, incoming.stockTransactions, deletedSet),
        staffMembers: sanitizeStaffAccounts(mergedStaff),
        deletedIds: Array.from(deletedSet),
        lastUpdated: new Date().toISOString(),
      };

      const saved = writeDatabase(nextDb, 'CLIENT_SYNC');
      res.json({
        success: true,
        storageEngine: mongoConnected ? 'mongodb_atlas' : 'local_disk',
        message: 'Database state updated and persisted',
        staffCount: saved.staffMembers.length,
        medicineCount: saved.medicines.length,
        data: saved,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // -------------------------------------------------------------
  // MEDICINE ENDPOINTS (Part 2.B & Part 7)
  // -------------------------------------------------------------
  app.post('/api/medicine', (req: Request, res: Response) => {
    try {
      const rawBody = req.body || {};
      const restockTx = rawBody._restockTransaction;
      const inwardAuditLog = rawBody._inwardAuditLog;
      const medicine = { ...rawBody };
      delete medicine._restockTransaction;
      delete medicine._inwardAuditLog;
      if (!medicine || !String(medicine.name || '').trim()) {
        return res.status(400).json({ success: false, error: 'Medicine name is required' });
      }

      const batches = Array.isArray(medicine.batches) ? medicine.batches : [];
      for (const b of batches) {
        if (Number(b.quantity) < 0) {
          return res.status(400).json({ success: false, error: 'Batch quantity cannot be negative' });
        }
        if (Number(b.purchasePrice) < 0 || Number(b.salePrice) <= 0) {
          return res.status(400).json({ success: false, error: 'Sale price must be greater than zero' });
        }
        if (!b.expiryDate || isNaN(Date.parse(b.expiryDate))) {
          return res.status(400).json({ success: false, error: 'Valid batch expiry date is required' });
        }
      }

      const db = readDatabase();
      const actor = getActorFromReq(req, db);

      if (!Array.isArray(db.deletedIds)) db.deletedIds = [];
      db.deletedIds = db.deletedIds.filter(delId => delId !== medicine.id);

      const totalQuantity = batches.reduce((sum: number, b: any) => sum + Number(b.quantity || 0), 0);
      const medRecord = {
        ...medicine,
        id: medicine.id || `med-${Date.now()}`,
        storeId: DEFAULT_STORE_ID,
        createdBy: medicine.createdBy || actor?.id || 'usr-owner-1',
        batches,
        totalQuantity,
      };

      const existingIdx = db.medicines.findIndex(m => m.id === medRecord.id);
      if (existingIdx >= 0) {
        db.medicines[existingIdx] = medRecord;
      } else {
        db.medicines.unshift(medRecord);
        // Record opening stock transactions for initial batches
        for (const b of batches) {
          if (Number(b.quantity) > 0) {
            db.stockTransactions.unshift({
              id: `stx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              storeId: DEFAULT_STORE_ID,
              medicineId: medRecord.id,
              medicineName: medRecord.name,
              batchId: b.id,
              batchNumber: b.batchNumber,
              type: 'opening',
              quantityChange: Number(b.quantity),
              previousQuantity: 0,
              newQuantity: Number(b.quantity),
              purchasePrice: Number(b.purchasePrice || 0),
              referenceId: medRecord.id,
              createdBy: medRecord.createdBy,
              createdByName: actor?.fullName || 'Store User',
              timestamp: new Date().toISOString(),
            });
          }
        }
      }

      if (restockTx && restockTx.id && !db.stockTransactions.some(t => t.id === restockTx.id)) {
        db.stockTransactions.unshift({ ...restockTx, storeId: DEFAULT_STORE_ID });
      }

      if (inwardAuditLog && inwardAuditLog.action) {
        db.auditLogs.unshift({
          id: inwardAuditLog.id || `log-${Date.now()}`,
          action: inwardAuditLog.action,
          description: inwardAuditLog.description || `Updated stock for ${medRecord.name}`,
          details: inwardAuditLog.details,
          userId: inwardAuditLog.userId || actor?.id || 'usr-owner-1',
          userName: inwardAuditLog.userName || actor?.fullName || 'Store User',
          userRole: inwardAuditLog.userRole || actor?.role || 'admin',
          timestamp: inwardAuditLog.timestamp || new Date().toISOString(),
        });
      } else {
        db.auditLogs.unshift({
          id: `log-${Date.now()}`,
          action: 'MEDICINE_CREATED',
          description: `Registered formulation ${medRecord.name} (${medRecord.strength || ''}) with ${totalQuantity} units`,
          userId: actor?.id || 'usr-owner-1',
          userName: actor?.fullName || 'Store User',
          userRole: actor?.role || 'admin',
          timestamp: new Date().toISOString(),
        });
      }

      const saved = writeDatabase(db, 'MEDICINE_ADDED');
      res.json({ success: true, medicine: medRecord, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/medicine/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const rawBody = req.body || {};
      const restockTx = rawBody._restockTransaction;
      const inwardAuditLog = rawBody._inwardAuditLog;
      const updates = { ...rawBody };
      delete updates._restockTransaction;
      delete updates._inwardAuditLog;

      const db = readDatabase();
      const index = db.medicines.findIndex(m => m.id === id);

      if (index === -1) {
        return res.status(404).json({ success: false, error: 'Medicine not found' });
      }

      const actor = getActorFromReq(req, db);
      const merged = { ...db.medicines[index], ...updates, storeId: DEFAULT_STORE_ID };
      if (Array.isArray(merged.batches)) {
        merged.totalQuantity = merged.batches.reduce((sum: number, b: any) => sum + Number(b.quantity || 0), 0);
      }
      db.medicines[index] = merged;

      if (restockTx && restockTx.id && !db.stockTransactions.some(t => t.id === restockTx.id)) {
        db.stockTransactions.unshift({ ...restockTx, storeId: DEFAULT_STORE_ID });
      }

      if (inwardAuditLog && inwardAuditLog.action) {
        db.auditLogs.unshift({
          id: inwardAuditLog.id || `log-${Date.now()}`,
          action: inwardAuditLog.action,
          description: inwardAuditLog.description || `Updated medicine ${merged.name} (Stock: ${merged.totalQuantity})`,
          details: inwardAuditLog.details,
          userId: inwardAuditLog.userId || actor?.id || 'usr-owner-1',
          userName: inwardAuditLog.userName || actor?.fullName || 'Store User',
          userRole: inwardAuditLog.userRole || actor?.role || 'admin',
          timestamp: inwardAuditLog.timestamp || new Date().toISOString(),
        });
      } else {
        db.auditLogs.unshift({
          id: `log-${Date.now()}`,
          action: 'MEDICINE_UPDATED',
          description: `Updated medicine ${merged.name} (Stock: ${merged.totalQuantity})`,
          userId: actor?.id || 'usr-owner-1',
          userName: actor?.fullName || 'Store User',
          userRole: actor?.role || 'admin',
          timestamp: new Date().toISOString(),
        });
      }

      const saved = writeDatabase(db, 'MEDICINE_UPDATED');
      res.json({ success: true, medicine: merged, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/medicine/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const db = readDatabase();
      const actor = getActorFromReq(req, db);

      // Part 6 Security: Check if staff without stock/inventory permission tries to delete medicine
      if (
        actor &&
        actor.role !== 'admin' &&
        actor.role !== 'pharmacist' &&
        !actor.permissions?.canAdjustStock
      ) {
        return res.status(403).json({
          success: false,
          error: 'Unauthorized: Staff without stock management permission cannot delete medicines',
        });
      }

      const target = db.medicines.find(m => m.id === id);
      if (!target) {
        return res.status(404).json({ success: false, error: 'Medicine not found' });
      }

      db.medicines = db.medicines.filter(m => m.id !== id);
      if (!Array.isArray(db.deletedIds)) db.deletedIds = [];
      if (!db.deletedIds.includes(id)) db.deletedIds.push(id);

      db.auditLogs.unshift({
        id: `log-${Date.now()}`,
        action: 'MEDICINE_DELETED',
        description: `Removed medicine formulation ${target.name}`,
        userId: actor?.id || 'usr-owner-1',
        userName: actor?.fullName || 'Store Owner',
        userRole: actor?.role || 'admin',
        timestamp: new Date().toISOString(),
      });

      const saved = writeDatabase(db, 'MEDICINE_DELETED');
      res.json({ success: true, message: 'Medicine deleted successfully', data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // -------------------------------------------------------------
  // SALES & CASH MEMO ENDPOINTS (Part 2.D, Part 5, Part 7)
  // -------------------------------------------------------------
  app.post('/api/sale', (req: Request, res: Response) => {
    try {
      const sale = req.body;
      const incomingItems = Array.isArray(sale?.items) ? sale.items : [];
      const incomingCharges = Array.isArray(sale?.additionalCharges) ? sale.additionalCharges : [];

      const validCharges: any[] = [];
      let chargesTotal = 0;
      const todayStr = getServerTodayDateStr();
      const saleId = String(sale?.id || `sal-${Date.now()}`);

      for (let idx = 0; idx < incomingCharges.length; idx++) {
        const chg = incomingCharges[idx];
        if (!chg || typeof chg !== 'object') continue;
        const amt = Number(Number(chg.amount || 0).toFixed(2));
        if (!Number.isFinite(amt) || amt <= 0) {
          return res.status(400).json({ success: false, error: 'Additional charge amount must be greater than zero' });
        }
        const cName = String(chg.chargeName || chg.name || chg.category || '').trim().slice(0, 80);
        if (!cName) {
          return res.status(400).json({ success: false, error: 'Additional charge name is required' });
        }
        const cCat = String(chg.category || cName).trim().slice(0, 60) || cName;
        validCharges.push({
          id: String(chg.id || `${saleId}-chg-${idx + 1}`),
          storeId: DEFAULT_STORE_ID,
          saleId,
          invoiceNumber: String(chg.invoiceNumber || sale.invoiceNumber || saleId),
          chargeName: cName,
          category: cCat,
          isCustom: Boolean(chg.isCustom),
          amount: amt,
          date: String(chg.date || sale.date || todayStr),
          time: String(chg.time || sale.time || ''),
          staffId: String(chg.staffId || sale.staffId || 'usr-owner-1'),
          staffName: String(chg.staffName || sale.staffName || 'Store Dispenser'),
        });
        chargesTotal = Number((chargesTotal + amt).toFixed(2));
      }

      if (!sale || (incomingItems.length === 0 && validCharges.length === 0)) {
        return res.status(400).json({ success: false, error: 'Cart items or additional charges cannot both be empty' });
      }

      const db = readDatabase();

      // Idempotent retry by sale ID
      const existingSaleById = db.sales.find(s => s.id === saleId);
      if (existingSaleById) {
        return res.json({ success: true, duplicate: true, sale: existingSaleById, data: db });
      }

      // Auto-resolve colliding invoiceNumber cleanly so deleted-sale count lag never blocks billing
      const invYear = new Date().getFullYear();
      const invPrefix = `INV-${invYear}-`;
      const existingInvSet = new Set<string>();
      let maxInvSeq = 0;
      for (const s of db.sales) {
        const eInv = String(s.invoiceNumber || '').trim();
        if (!eInv) continue;
        existingInvSet.add(eInv);
        if (eInv.startsWith(invPrefix)) {
          const tail = Number.parseInt(eInv.slice(invPrefix.length), 10);
          if (Number.isFinite(tail) && tail > maxInvSeq) maxInvSeq = tail;
        } else {
          const m = /^INV-\d+-(\d+)$/i.exec(eInv);
          if (m) {
            const tail = Number.parseInt(m[1], 10);
            if (Number.isFinite(tail) && tail > maxInvSeq) maxInvSeq = tail;
          }
        }
      }
      let resolvedInvoiceNumber = String(sale.invoiceNumber || '').trim();
      if (!resolvedInvoiceNumber || existingInvSet.has(resolvedInvoiceNumber)) {
        let nextSeq = Math.max(maxInvSeq, db.sales.length + 100) + 1;
        resolvedInvoiceNumber = `${invPrefix}${String(nextSeq).padStart(5, '0')}`;
        while (existingInvSet.has(resolvedInvoiceNumber)) {
          nextSeq += 1;
          resolvedInvoiceNumber = `${invPrefix}${String(nextSeq).padStart(5, '0')}`;
        }
      }
      for (const vc of validCharges) {
        vc.invoiceNumber = resolvedInvoiceNumber;
      }

      // First pass: validate all medicine items, stock quantities, and expiry dates BEFORE mutating any stock
      for (const item of incomingItems) {
        if (!item.quantity || Number(item.quantity) <= 0) {
          return res.status(400).json({ success: false, error: 'Sale item quantity must be greater than zero' });
        }
        const med = db.medicines.find(m => m.id === item.medicineId);
        if (!med) {
          return res.status(404).json({ success: false, error: `Medicine ${item.medicineName} not found` });
        }

        const batch =
          (item.batchId ? med.batches.find(b => b.id === item.batchId) : undefined) ||
          med.batches.find(b => b.batchNumber === item.batchNumber);
        if (!batch) {
          return res.status(404).json({ success: false, error: `Batch ${item.batchNumber} not found` });
        }

        if (batch.expiryDate && batch.expiryDate < todayStr) {
          return res.status(400).json({
            success: false,
            error: `Cannot sell expired batch ${batch.batchNumber} of ${med.name} (Expired: ${batch.expiryDate})`,
          });
        }

        if (batch.quantity < item.quantity) {
          return res.status(400).json({
            success: false,
            error: `Insufficient stock in batch ${batch.batchNumber} for ${med.name}. Available: ${batch.quantity}, Requested: ${item.quantity}`,
          });
        }
      }

      // Second pass: atomically deduct stock and record StockTransactions (medicine items only)
      for (const item of incomingItems) {
        const med = db.medicines.find(m => m.id === item.medicineId)!;
        const batch =
          ((item.batchId ? med.batches.find(b => b.id === item.batchId) : undefined) ||
            med.batches.find(b => b.batchNumber === item.batchNumber))!;
        const prevQty = batch.quantity;
        batch.quantity -= Number(item.quantity);
        med.totalQuantity = med.batches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);

        db.stockTransactions.unshift({
          id: `stx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          storeId: DEFAULT_STORE_ID,
          medicineId: med.id,
          medicineName: med.name,
          batchId: batch.id,
          batchNumber: batch.batchNumber,
          type: 'sale',
          quantityChange: -Number(item.quantity),
          previousQuantity: prevQty,
          newQuantity: batch.quantity,
          referenceId: saleId,
          createdBy: sale.staffId || 'usr-owner-1',
          createdByName: sale.staffName || 'Store Dispenser',
          timestamp: new Date().toISOString(),
        });
      }

      const grandTotal = Number(Math.max(0, Number(sale.grandTotal || 0)).toFixed(2));
      const rawPaid =
        sale.amountPaid !== undefined && sale.amountPaid !== null
          ? Number(sale.amountPaid)
          : (sale.paymentMethod || 'Cash') === 'Credit'
          ? 0
          : grandTotal;
      if (!Number.isFinite(rawPaid) || rawPaid < 0) {
        return res.status(400).json({ success: false, error: 'Received amount cannot be negative' });
      }
      const paymentSplits: { method: string; amount: number }[] = [];
      if (Array.isArray(sale.paymentSplits)) {
        for (const sp of sale.paymentSplits) {
          if (!sp || typeof sp !== 'object') continue;
          const spAmt = Number(Number(sp.amount || 0).toFixed(2));
          if (!Number.isFinite(spAmt) || spAmt < 0) {
            return res.status(400).json({ success: false, error: 'Split payment amount cannot be negative' });
          }
          if (spAmt > 0) {
            paymentSplits.push({ method: String(sp.method || 'Cash'), amount: spAmt });
          }
        }
      }

      const amtPaid = Number(rawPaid.toFixed(2));
      const appliedPaid = Number(Math.min(grandTotal, amtPaid).toFixed(2));
      const outstandingBalance = Number(Math.max(0, grandTotal - appliedPaid).toFixed(2));
      const paymentStatus =
        outstandingBalance <= 0.01 || grandTotal <= 0
          ? 'Paid'
          : appliedPaid > 0.01
          ? 'Partial Paid'
          : 'Unpaid';

      const custId = String(sale.customerId || '').trim();
      const custName = String(sale.customerName || 'Walk-in Customer').trim();
      if (outstandingBalance > 0.01) {
        const lc = custName.toLowerCase();
        if (!custName || (!custId && (lc === 'walk-in customer' || lc === 'walk-in' || lc === 'walkin'))) {
          return res.status(400).json({
            success: false,
            error: 'Customer name is required for Credit or Partial Paid bills',
          });
        }
      }

      const saleRecord = {
        ...sale,
        id: saleId,
        invoiceNumber: resolvedInvoiceNumber,
        storeId: DEFAULT_STORE_ID,
        createdBy: sale.staffId || 'usr-owner-1',
        items: incomingItems,
        additionalCharges: validCharges,
        additionalChargesTotal: chargesTotal,
        grandTotal,
        amountPaid: amtPaid,
        outstandingBalance,
        paymentStatus,
        paymentSplits: paymentSplits.length > 0 ? paymentSplits : undefined,
        status: sale.status || 'completed',
      };

      db.sales.unshift(saleRecord);

      // Update Customer ledger if customerId is linked (auto-upsert if created concurrently)
      if (custId) {
        if (Array.isArray(db.deletedIds)) {
          db.deletedIds = db.deletedIds.filter((d: string) => d !== custId);
        }
        const cust: any = db.customers.find(c => c.id === custId);
        if (cust) {
          const prevPaid =
            cust.totalPaid !== undefined
              ? Number(cust.totalPaid)
              : Math.max(0, Number(cust.totalPurchases || 0) - Number(cust.outstandingBalance || 0));
          cust.totalPurchases = Number((Number(cust.totalPurchases || 0) + grandTotal).toFixed(2));
          cust.totalPaid = Number((prevPaid + appliedPaid).toFixed(2));
          cust.lastPurchaseDate = saleRecord.date || todayStr;
          if (appliedPaid > 0) {
            cust.lastPaymentDate = saleRecord.date || todayStr;
          }
          if (outstandingBalance > 0) {
            cust.outstandingBalance = Number((Number(cust.outstandingBalance || 0) + outstandingBalance).toFixed(2));
          }
        } else {
          db.customers.unshift({
            id: custId,
            storeId: DEFAULT_STORE_ID,
            name: custName || 'Customer',
            phone: String(sale.customerPhone || '').trim(),
            address: String(sale.customerAddress || '').trim(),
            openingBalance: 0,
            totalPurchases: Number(grandTotal.toFixed(2)),
            totalPaid: Number(appliedPaid.toFixed(2)),
            outstandingBalance: Number(outstandingBalance.toFixed(2)),
            lastPurchaseDate: saleRecord.date || todayStr,
            lastPaymentDate: appliedPaid > 0 ? (saleRecord.date || todayStr) : undefined,
            createdBy: saleRecord.staffId || 'usr-owner-1',
            createdAt: todayStr,
          });
        }
      }

      // Record Payment entry ONLY for actual received money (never for unpaid credit)
      if (appliedPaid > 0) {
        db.payments.unshift({
          id: `pay-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
          storeId: DEFAULT_STORE_ID,
          type: 'customer_payment',
          partyType: 'customer',
          referenceId: saleRecord.id,
          partyId: custId || undefined,
          partyName: custName || 'Walk-in Customer',
          amount: appliedPaid,
          paymentMethod: saleRecord.paymentMethod || 'Cash',
          paymentSplits: paymentSplits.length > 0 ? paymentSplits : undefined,
          date: saleRecord.date || todayStr,
          time: saleRecord.time || new Date().toTimeString().slice(0, 8),
          isInitialSalePayment: true,
          createdBy: saleRecord.staffId || 'usr-owner-1',
          createdByName: saleRecord.staffName || 'Store Dispenser',
          notes: `Payment for Invoice ${saleRecord.invoiceNumber}`,
        });
      }

      db.auditLogs.unshift({
        id: `log-${Date.now()}`,
        action: 'SALE_COMPLETED',
        description: `Dispensed invoice ${saleRecord.invoiceNumber} for Rs. ${saleRecord.grandTotal} (${paymentStatus}) via ${saleRecord.paymentMethod}`,
        userId: saleRecord.staffId || 'usr-owner-1',
        userName: saleRecord.staffName || 'Staff Cashier',
        userRole: 'staff',
        timestamp: new Date().toISOString(),
      });

      const saved = writeDatabase(db, 'SALE_COMPLETED');
      res.json({ success: true, sale: saleRecord, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/sale-return
  app.post('/api/sale-return', (req: Request, res: Response) => {
    try {
      const saleReturn = req.body;
      if (!saleReturn || !saleReturn.saleId || !Array.isArray(saleReturn.items)) {
        return res.status(400).json({ success: false, error: 'Valid sale return payload required' });
      }

      const db = readDatabase();
      if (saleReturn.id && db.saleReturns.some(r => r.id === saleReturn.id)) {
        return res.json({ success: true, duplicate: true, saleReturn, data: db });
      }

      const targetSale: any = db.sales.find(s => s.id === saleReturn.saleId);
      if (!targetSale) {
        return res.status(404).json({ success: false, error: 'Original sale not found' });
      }
      if (targetSale.status === 'returned') {
        return res.status(409).json({ success: false, error: 'Sale has already been returned' });
      }

      const saleMedRev = Math.max(0, Number(targetSale.grandTotal || 0) - Number(targetSale.additionalChargesTotal || 0));
      const priorReturnsRefund = db.saleReturns
        .filter(r => r.saleId === saleReturn.saleId)
        .reduce((s, r) => s + Number(r.totalRefund || 0), 0);
      const remainingCap = Math.max(0, Number((saleMedRev - priorReturnsRefund).toFixed(2)));
      const effectiveRefund = Number(Math.min(Math.max(0, Number(saleReturn.totalRefund || 0)), remainingCap).toFixed(2));
      const saleOut =
        targetSale.outstandingBalance !== undefined
          ? Math.max(0, Number(targetSale.outstandingBalance))
          : Math.max(
              0,
              Number(targetSale.grandTotal || 0) -
                Math.min(Number(targetSale.grandTotal || 0), Number(targetSale.amountPaid || 0)) -
                Number(targetSale.recoveredPaid || 0)
            );
      const saleCreditDrop = Number(Math.min(saleOut, effectiveRefund).toFixed(2));

      let creditAdjusted = 0;
      let cashRefunded = effectiveRefund;
      if (targetSale.customerId && effectiveRefund > 0) {
        const cust: any = db.customers.find(c => c.id === targetSale.customerId);
        if (cust) {
          const custOut = Math.max(0, Number(cust.outstandingBalance || 0));
          creditAdjusted = saleCreditDrop > 0 ? Number(Math.min(custOut, saleCreditDrop).toFixed(2)) : 0;
          cashRefunded = Number(Math.max(0, effectiveRefund - creditAdjusted).toFixed(2));
          const prevPaid =
            cust.totalPaid !== undefined && cust.totalPaid !== null
              ? Number(cust.totalPaid)
              : Math.max(0, Number(cust.totalPurchases || 0) - custOut);
          cust.totalPurchases = Number(Math.max(0, Number(cust.totalPurchases || 0) - effectiveRefund).toFixed(2));
          cust.totalPaid = Number(Math.max(0, prevPaid - cashRefunded).toFixed(2));
          cust.outstandingBalance = Number(Math.max(0, custOut - creditAdjusted).toFixed(2));
        }
      }
      const newSaleOut = Number(Math.max(0, saleOut - saleCreditDrop).toFixed(2));
      targetSale.outstandingBalance = newSaleOut;
      if (newSaleOut <= 0.01) {
        targetSale.paymentStatus = 'Paid';
      }

      targetSale.status =
        saleReturn.saleStatus === 'partially_returned' || saleReturn.saleStatus === 'partial_return'
          ? 'partially_returned'
          : 'returned';

      for (const rItem of saleReturn.items) {
        const med = db.medicines.find(m => m.id === rItem.medicineId);
        if (med) {
          const batch = med.batches.find(b => b.id === rItem.batchId || b.batchNumber === rItem.batchNumber);
          if (batch) {
            const prevQty = batch.quantity;
            batch.quantity += Number(rItem.quantity);
            med.totalQuantity = med.batches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);

            db.stockTransactions.unshift({
              id: `stx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              storeId: DEFAULT_STORE_ID,
              medicineId: med.id,
              medicineName: med.name,
              batchId: batch.id,
              batchNumber: batch.batchNumber,
              type: 'return',
              quantityChange: Number(rItem.quantity),
              previousQuantity: prevQty,
              newQuantity: batch.quantity,
              referenceId: saleReturn.id,
              createdBy: saleReturn.staffId || 'usr-owner-1',
              createdByName: saleReturn.staffName || 'Store Staff',
              timestamp: new Date().toISOString(),
            });
          }
        }
      }

      const savedReturn = {
        ...saleReturn,
        storeId: DEFAULT_STORE_ID,
        createdBy: saleReturn.staffId || 'usr-owner-1',
        creditAdjusted,
        cashRefunded,
      };
      delete savedReturn.saleStatus;
      db.saleReturns.unshift(savedReturn);

      db.auditLogs.unshift({
        id: `log-${Date.now()}`,
        action: 'SALE_RETURN',
        description: `Processed return for Invoice ${saleReturn.invoiceNumber} (Refund Rs. ${effectiveRefund}${creditAdjusted > 0 ? `, Credit Adjusted Rs. ${creditAdjusted}` : ''})`,
        userId: saleReturn.staffId || 'usr-owner-1',
        userName: saleReturn.staffName || 'Store Staff',
        userRole: 'staff',
        timestamp: new Date().toISOString(),
      });

      const saved = writeDatabase(db, 'SALE_RETURNED');
      res.json({ success: true, saleReturn: savedReturn, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // DELETE /api/sale/:id (Strictly Store Owner Only)
  app.delete('/api/sale/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const actorId = String(req.headers['x-user-id'] || '').trim();
      if (actorId !== 'usr-owner-1') {
        return res.status(403).json({
          success: false,
          error: 'Unauthorized: Only the Store Owner can delete invoices.',
        });
      }

      const db = readDatabase();
      const targetSale = db.sales.find(s => s.id === id);
      if (!targetSale) {
        return res.status(404).json({ success: false, error: 'Invoice not found' });
      }

      // Restore stock if the sale was not already returned
      if (targetSale.status !== 'returned') {
        for (const item of targetSale.items || []) {
          const qty = Number(item.quantity || 0);
          if (qty <= 0) continue;
          const med = db.medicines.find(m => m.id === item.medicineId);
          if (!med) continue;
          const batch =
            (item.batchId ? med.batches.find(b => b.id === item.batchId) : undefined) ||
            med.batches.find(b => b.batchNumber === item.batchNumber);
          if (batch) {
            const prevQty = Number(batch.quantity || 0);
            batch.quantity = prevQty + qty;
            med.totalQuantity = med.batches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);
            db.stockTransactions.unshift({
              id: `stx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              storeId: DEFAULT_STORE_ID,
              medicineId: med.id,
              medicineName: med.name,
              batchId: batch.id,
              batchNumber: batch.batchNumber,
              type: 'adjustment',
              quantityChange: qty,
              previousQuantity: prevQty,
              newQuantity: batch.quantity,
              referenceId: id,
              createdBy: 'usr-owner-1',
              createdByName: 'Store Owner',
              timestamp: new Date().toISOString(),
            });
          }
        }
      }

      // Reverse linked customer balance/purchases (without double-subtracting return adjustments)
      if (targetSale.customerId) {
        const linkedReturns = db.saleReturns.filter(r => r.saleId === id);
        const alreadyReturnedPurchases = linkedReturns.reduce((s, r) => s + Number(r.totalRefund || 0), 0);
        const alreadyCreditAdj = linkedReturns.reduce((s, r) => s + Number(r.creditAdjusted || 0), 0);
        const cust: any = db.customers.find(c => c.id === targetSale.customerId);
        if (cust) {
          const grandTotal = Number(targetSale.grandTotal || 0);
          const paid = Math.min(grandTotal, Math.max(0, Number(targetSale.amountPaid || 0)));
          const recoveredPaid = Math.max(0, Number((targetSale as any).recoveredPaid || 0));
          const purchaseDrop = Math.max(0, grandTotal - alreadyReturnedPurchases);
          cust.totalPurchases = Number(Math.max(0, Number(cust.totalPurchases || 0) - purchaseDrop).toFixed(2));
          cust.totalPaid = Number(Math.max(0, Number(cust.totalPaid || 0) - paid).toFixed(2));
          const unpaidAmount = Math.max(0, grandTotal - paid - recoveredPaid);
          const creditDrop = Math.max(0, unpaidAmount - alreadyCreditAdj);
          if (targetSale.paymentMethod === 'Credit' || creditDrop > 0) {
            cust.outstandingBalance = Number(Math.max(0, Number(cust.outstandingBalance || 0) - creditDrop).toFixed(2));
          }
        }
      }

      if (!Array.isArray(db.deletedIds)) db.deletedIds = [];
      if (!db.deletedIds.includes(id)) db.deletedIds.push(id);

      const linkedReturnIds = db.saleReturns.filter(r => r.saleId === id).map(r => r.id);
      linkedReturnIds.forEach(rid => {
        if (rid && !db.deletedIds!.includes(rid)) db.deletedIds!.push(rid);
      });
      db.saleReturns = db.saleReturns.filter(r => r.saleId !== id);
      db.payments = db.payments.filter(p => p.referenceId !== id);
      db.sales = db.sales.filter(s => s.id !== id);

      db.auditLogs.unshift({
        id: `log-${Date.now()}`,
        action: 'SALE_DELETED',
        description: `Owner permanently deleted invoice ${targetSale.invoiceNumber} (Rs. ${targetSale.grandTotal})`,
        userId: 'usr-owner-1',
        userName: 'Dr. Abdul Rehman (Owner)',
        userRole: 'admin',
        timestamp: new Date().toISOString(),
      });

      const saved = writeDatabase(db, 'SALE_DELETED');
      res.json({ success: true, message: 'Invoice deleted successfully', data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // -------------------------------------------------------------
  // PURCHASE ENDPOINTS (Part 2.C)
  // -------------------------------------------------------------
  app.post('/api/purchase', (req: Request, res: Response) => {
    try {
      const purchase = req.body;
      const isInvoiceOnly = Boolean(purchase?.invoiceOnly);
      const rawItems = Array.isArray(purchase?.items) ? purchase.items : [];
      if (!purchase || (!isInvoiceOnly && rawItems.length === 0)) {
        return res.status(400).json({ success: false, error: 'Purchase items required' });
      }
      if (isInvoiceOnly && Number(purchase.totalAmount || 0) <= 0) {
        return res.status(400).json({ success: false, error: 'Total invoice bill amount must be positive' });
      }

      for (const pItem of rawItems) {
        const skipItem = isInvoiceOnly || Boolean(pItem.skipStockAddition) || !pItem.medicineId;
        if (!pItem.quantity || Number(pItem.quantity) <= 0) {
          return res.status(400).json({ success: false, error: 'Purchase item quantity must be positive' });
        }
        if (Number(pItem.purchasePrice) < 0 || (!skipItem && Number(pItem.purchasePrice) <= 0)) {
          return res.status(400).json({ success: false, error: 'Purchase price must be valid' });
        }
        if (!skipItem && Number(pItem.salePrice) <= 0) {
          return res.status(400).json({ success: false, error: 'Sale price must be positive' });
        }
      }

      const db = readDatabase();
      const actor = getActorFromReq(req, db);

      const totalAmount = Number(purchase.totalAmount || 0);
      const paidAmount = Number(purchase.paidAmount || 0);
      const balanceAmount = Math.max(0, totalAmount - paidAmount);
      const paymentStatus =
        balanceAmount === 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Pending';

      const poRecord = {
        ...purchase,
        items: rawItems,
        id: purchase.id || `po-${Date.now()}`,
        storeId: DEFAULT_STORE_ID,
        createdBy: purchase.createdBy || actor?.id || 'usr-owner-1',
        supplierId: isInvoiceOnly ? '' : (purchase.supplierId || ''),
        totalAmount,
        paidAmount,
        balanceAmount,
        paymentStatus,
        ...(isInvoiceOnly ? { invoiceOnly: true } : {}),
      };

      db.purchases.unshift(poRecord);

      // Update medicine batches & stock transactions only for non-invoice-only items
      if (!isInvoiceOnly) {
        for (const pItem of poRecord.items) {
          if (pItem.skipStockAddition || !pItem.medicineId) continue;
          const med = db.medicines.find(m => m.id === pItem.medicineId);
          if (med) {
            const existingBatch = med.batches.find(b => b.batchNumber === pItem.batchNumber);
            let batchId = existingBatch?.id || `bat-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
            const prevQty = existingBatch ? Number(existingBatch.quantity || 0) : 0;

            if (existingBatch) {
              existingBatch.quantity += Number(pItem.quantity);
              existingBatch.purchasePrice = Number(pItem.purchasePrice);
              existingBatch.salePrice = Number(pItem.salePrice);
              if (pItem.expiryDate) existingBatch.expiryDate = pItem.expiryDate;
            } else {
              med.batches.push({
                id: batchId,
                medicineId: med.id,
                batchNumber: pItem.batchNumber,
                purchasePrice: Number(pItem.purchasePrice),
                salePrice: Number(pItem.salePrice),
                quantity: Number(pItem.quantity),
                initialQuantity: Number(pItem.quantity),
                mfgDate: pItem.mfgDate || getServerTodayDateStr(),
                expiryDate: pItem.expiryDate,
                supplierId: poRecord.supplierId,
                supplierName: poRecord.supplierName,
                receivedDate: poRecord.purchaseDate,
              });
            }
            if (pItem.salePrice && Number(pItem.salePrice) > 0) {
              med.fixedSalePrice = Number(pItem.salePrice);
            }
            if (pItem.purchasePrice !== undefined) {
              med.fixedPurchasePrice = Number(pItem.purchasePrice);
            }
            med.totalQuantity = med.batches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);

            db.stockTransactions.unshift({
              id: `stx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              storeId: DEFAULT_STORE_ID,
              medicineId: med.id,
              medicineName: med.name,
              batchId,
              batchNumber: pItem.batchNumber,
              type: 'purchase',
              quantityChange: Number(pItem.quantity),
              previousQuantity: prevQty,
              newQuantity: prevQty + Number(pItem.quantity),
              referenceId: poRecord.id,
              createdBy: poRecord.createdBy,
              createdByName: poRecord.receivedBy || actor?.fullName || 'Store Owner',
              timestamp: new Date().toISOString(),
            });
          }
        }
      }

      // Update supplier ledger balances & payment ledger ONLY when NOT a standalone invoice-only bill
      if (!isInvoiceOnly) {
        const sup = db.suppliers.find(s => s.id === poRecord.supplierId);
        if (sup) {
          sup.totalPurchases = Number(sup.totalPurchases || 0) + totalAmount;
          sup.totalPaid = Number(sup.totalPaid || 0) + paidAmount;
          sup.outstandingBalance = Number(sup.outstandingBalance || 0) + balanceAmount;
        }

        // Record payment if paidAmount > 0
        if (paidAmount > 0) {
          db.payments.unshift({
            id: `pay-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
            storeId: DEFAULT_STORE_ID,
            type: 'purchase_payment',
            referenceId: poRecord.id,
            partyId: poRecord.supplierId,
            partyName: poRecord.supplierName,
            amount: paidAmount,
            paymentMethod: poRecord.paymentMethod || 'Cash',
            date: poRecord.purchaseDate,
            createdBy: poRecord.createdBy,
            createdByName: poRecord.receivedBy || 'Store Owner',
            notes: `Payment on PO ${poRecord.purchaseNumber}`,
          });
        }
      }

      db.auditLogs.unshift({
        id: `log-${Date.now()}`,
        action: 'PURCHASE_RECORDED',
        description: `Received PO ${poRecord.purchaseNumber} from ${poRecord.supplierName} (Rs. ${totalAmount})`,
        userId: poRecord.createdBy,
        userName: poRecord.receivedBy || 'Store Owner',
        userRole: actor?.role || 'admin',
        timestamp: new Date().toISOString(),
      });

      const saved = writeDatabase(db, 'PURCHASE_ADDED');
      res.json({ success: true, purchase: poRecord, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/purchase/:id/payment
  app.post('/api/purchase/:id/payment', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const { amount, paymentMethod = 'Cash' } = req.body;
      const payAmt = Number(amount || 0);
      if (payAmt <= 0) {
        return res.status(400).json({ success: false, error: 'Payment amount must be greater than zero' });
      }

      const db = readDatabase();
      const po = db.purchases.find(p => p.id === id);
      if (!po) {
        return res.status(404).json({ success: false, error: 'Purchase order not found' });
      }

      const actualPay = Math.min(payAmt, po.balanceAmount);
      po.paidAmount += actualPay;
      po.balanceAmount = Math.max(0, po.totalAmount - po.paidAmount);
      po.paymentStatus = po.balanceAmount === 0 ? 'Paid' : 'Partial';

      const isStandalonePo = Boolean((po as any).invoiceOnly) || !Array.isArray(po.items) || po.items.length === 0;
      if (!isStandalonePo) {
        const sup = db.suppliers.find(s => s.id === po.supplierId);
        if (sup) {
          sup.totalPaid += actualPay;
          sup.outstandingBalance = Math.max(0, sup.outstandingBalance - actualPay);
        }

        db.payments.unshift({
          id: `pay-${Date.now()}`,
          storeId: DEFAULT_STORE_ID,
          type: 'purchase_payment',
          referenceId: po.id,
          partyId: po.supplierId,
          partyName: po.supplierName,
          amount: actualPay,
          paymentMethod,
          date: getServerTodayDateStr(),
          createdBy: 'usr-owner-1',
          createdByName: 'Store Owner',
          notes: `Installment payment for PO ${po.purchaseNumber}`,
        });
      }

      const saved = writeDatabase(db, 'PURCHASE_PAYMENT');
      res.json({ success: true, purchase: po, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // PUT /api/purchase/:id (Admin only)
  app.put('/api/purchase/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const db = readDatabase();
      const actor = getActorFromReq(req, db);
      const isAdminActor = actor ? actor.role === 'admin' || actor.id === 'usr-owner-1' : String(req.headers['x-user-id'] || '').trim() === 'usr-owner-1';
      if (!isAdminActor) {
        return res.status(403).json({ success: false, error: 'Unauthorized: Only Admin can edit supplier invoices.' });
      }

      const targetIdx = db.purchases.findIndex(p => p && p.id === id);
      if (targetIdx < 0) {
        return res.status(404).json({ success: false, error: 'Invoice record not found' });
      }

      const target: any = db.purchases[targetIdx];
      const nextSupplier = String(req.body?.supplierName ?? target.supplierName ?? '').trim();
      const nextInvNo = String(req.body?.invoiceNumber ?? target.invoiceNumber ?? '').trim();
      const nextDate = String(req.body?.purchaseDate ?? target.purchaseDate ?? '').trim();
      const nextTotal = Number(Math.max(0, Number(req.body?.totalAmount ?? target.totalAmount ?? 0)).toFixed(2));
      const nextPaidRaw = Number(Math.max(0, Number(req.body?.paidAmount ?? target.paidAmount ?? 0)).toFixed(2));
      const nextPaid = Number(Math.min(nextTotal, nextPaidRaw).toFixed(2));
      const nextBalance = Number(Math.max(0, nextTotal - nextPaid).toFixed(2));

      if (!nextSupplier) return res.status(400).json({ success: false, error: 'Supplier / Vendor name is required' });
      if (!nextInvNo) return res.status(400).json({ success: false, error: 'Invoice / Bill number is required' });
      if (!Number.isFinite(nextTotal) || nextTotal <= 0) {
        return res.status(400).json({ success: false, error: 'Total invoice bill amount must be greater than 0' });
      }

      const nextStatus: 'Paid' | 'Partial' | 'Pending' =
        nextBalance <= 0.01 ? 'Paid' : nextPaid > 0 ? 'Partial' : 'Pending';
      const nextMethod = String(req.body?.paymentMethod ?? target.paymentMethod ?? 'Cash').trim() || 'Cash';
      const nextNotes = req.body?.notes !== undefined ? String(req.body.notes).trim() : String(target.notes || '');

      const isStandalone = Boolean(target.invoiceOnly) || !Array.isArray(target.items) || target.items.length === 0;
      const updated = {
        ...target,
        supplierId: isStandalone ? '' : target.supplierId,
        supplierName: nextSupplier,
        invoiceNumber: nextInvNo,
        purchaseDate: nextDate || target.purchaseDate,
        totalAmount: nextTotal,
        paidAmount: nextPaid,
        balanceAmount: nextBalance,
        paymentStatus: nextStatus,
        paymentMethod: nextMethod,
        notes: nextNotes,
        ...(isStandalone ? { invoiceOnly: true } : {}),
      };
      db.purchases[targetIdx] = updated;

      db.auditLogs.unshift({
        id: `log-${Date.now()}`,
        action: 'PURCHASE_UPDATED',
        description: `Admin updated supplier invoice #${nextInvNo} (${nextSupplier}) — Rs. ${nextTotal}`,
        userId: actor?.id || 'usr-owner-1',
        userName: actor?.fullName || 'Store Owner',
        userRole: 'admin',
        timestamp: new Date().toISOString(),
      });

      const saved = writeDatabase(db, 'PURCHASE_UPDATED');
      res.json({ success: true, purchase: updated, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // DELETE /api/purchase/:id (Admin only)
  app.delete('/api/purchase/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const db = readDatabase();
      const actor = getActorFromReq(req, db);
      const isAdminActor = actor ? actor.role === 'admin' || actor.id === 'usr-owner-1' : String(req.headers['x-user-id'] || '').trim() === 'usr-owner-1';
      if (!isAdminActor) {
        return res.status(403).json({ success: false, error: 'Unauthorized: Only Admin can delete supplier invoices.' });
      }

      const target: any = db.purchases.find(p => p && p.id === id);
      if (!target) {
        return res.status(404).json({ success: false, error: 'Invoice record not found' });
      }

      if (!Array.isArray(db.deletedIds)) db.deletedIds = [];
      if (!db.deletedIds.includes(id)) db.deletedIds.push(id);
      db.purchases = db.purchases.filter(p => p && p.id !== id);

      db.auditLogs.unshift({
        id: `log-${Date.now()}`,
        action: 'PURCHASE_DELETED',
        description: `Admin deleted supplier invoice #${target.invoiceNumber || id} (${target.supplierName || ''})`,
        userId: actor?.id || 'usr-owner-1',
        userName: actor?.fullName || 'Store Owner',
        userRole: 'admin',
        timestamp: new Date().toISOString(),
      });

      const saved = writeDatabase(db, 'PURCHASE_DELETED');
      res.json({ success: true, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // -------------------------------------------------------------
  // STOCK ADJUSTMENT ENDPOINT (Part 2.E)
  // -------------------------------------------------------------
  app.post('/api/adjustment', (req: Request, res: Response) => {
    try {
      const adj = req.body;
      if (!adj || !adj.medicineId || !adj.batchId) {
        return res.status(400).json({ success: false, error: 'Medicine and batch are required for stock adjustment' });
      }

      const db = readDatabase();
      const actor = getActorFromReq(req, db);
      if (
        actor &&
        actor.role !== 'admin' &&
        actor.role !== 'pharmacist' &&
        !actor.permissions?.canAdjustStock
      ) {
        return res.status(403).json({
          success: false,
          error: 'Unauthorized: You do not have permission to adjust stock',
        });
      }

      const med = db.medicines.find(m => m.id === adj.medicineId);
      if (!med) {
        return res.status(404).json({ success: false, error: 'Medicine not found' });
      }

      const batch = med.batches.find(b => b.id === adj.batchId || b.batchNumber === adj.batchNumber);
      if (!batch) {
        return res.status(404).json({ success: false, error: 'Batch not found' });
      }

      const prevQty = Number(batch.quantity || 0);
      const newQty =
        typeof adj.newQuantity === 'number'
          ? Math.max(0, adj.newQuantity)
          : Math.max(0, prevQty + Number(adj.adjustedQuantity || 0));
      const diff = newQty - prevQty;

      batch.quantity = newQty;
      med.totalQuantity = med.batches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);

      const adjRecord = {
        ...adj,
        id: adj.id || `adj-${Date.now()}`,
        storeId: DEFAULT_STORE_ID,
        createdBy: adj.performedBy || actor?.id || 'usr-owner-1',
        previousQuantity: prevQty,
        adjustedQuantity: diff,
        newQuantity: newQty,
        timestamp: adj.timestamp || new Date().toISOString(),
      };

      db.adjustments.unshift(adjRecord);

      db.stockTransactions.unshift({
        id: `stx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        storeId: DEFAULT_STORE_ID,
        medicineId: med.id,
        medicineName: med.name,
        batchId: batch.id,
        batchNumber: batch.batchNumber,
        type: 'adjustment',
        quantityChange: diff,
        previousQuantity: prevQty,
        newQuantity: newQty,
        referenceId: adjRecord.id,
        createdBy: adjRecord.createdBy,
        createdByName: adjRecord.performedByName || actor?.fullName || 'Store User',
        timestamp: adjRecord.timestamp,
      });

      db.auditLogs.unshift({
        id: `log-${Date.now()}`,
        action: 'STOCK_ADJUSTED',
        description: `Adjusted ${med.name} (${batch.batchNumber}): ${prevQty} -> ${newQty} (${adjRecord.adjustmentType})`,
        userId: adjRecord.createdBy,
        userName: adjRecord.performedByName || 'Store User',
        userRole: actor?.role || 'admin',
        timestamp: new Date().toISOString(),
      });

      const saved = writeDatabase(db, 'STOCK_ADJUSTED');
      res.json({ success: true, adjustment: adjRecord, medicine: med, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/adjustment/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const db = readDatabase();
      const actor = getActorFromReq(req, db);
      const isAdminActor = actor ? actor.role === 'admin' || actor.id === 'usr-owner-1' : String(req.headers['x-user-id'] || '').trim() === 'usr-owner-1';
      if (!isAdminActor) {
        return res.status(403).json({ success: false, error: 'Unauthorized: Only Admin can update stock audit records.' });
      }

      const targetIdx = db.adjustments.findIndex(a => a && a.id === id);
      if (targetIdx < 0) {
        return res.status(404).json({ success: false, error: 'Stock adjustment record not found' });
      }

      const target: any = db.adjustments[targetIdx];
      const newDelta = Number(req.body?.adjustedQuantity ?? target.adjustedQuantity ?? 0);
      if (!Number.isFinite(newDelta)) {
        return res.status(400).json({ success: false, error: 'Valid adjustment quantity required' });
      }
      const oldDelta =
        Number.isFinite(Number(target.newQuantity)) && Number.isFinite(Number(target.previousQuantity))
          ? Number(target.newQuantity) - Number(target.previousQuantity)
          : Number(target.adjustedQuantity || 0);
      const diffToApply = newDelta - oldDelta;

      const med = db.medicines.find(m => m.id === target.medicineId);
      if (med) {
        const batch = med.batches.find(b => b.id === target.batchId || b.batchNumber === target.batchNumber);
        if (batch) {
          batch.quantity = Math.max(0, Number(batch.quantity || 0) + diffToApply);
          med.totalQuantity = med.batches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);
        }
      }

      const nextNewQty = Math.max(0, Number(target.previousQuantity || 0) + newDelta);
      const nextReason = String(req.body?.reason ?? target.reason ?? '').trim() || target.reason;
      const nextType = req.body?.adjustmentType || target.adjustmentType;

      const updated = {
        ...target,
        adjustedQuantity: newDelta,
        newQuantity: nextNewQty,
        adjustmentType: nextType,
        reason: nextReason,
      };
      db.adjustments[targetIdx] = updated;

      db.stockTransactions = db.stockTransactions.map(stx =>
        stx && stx.referenceId === id && stx.type === 'adjustment'
          ? { ...stx, quantityChange: newDelta, newQuantity: nextNewQty }
          : stx
      );

      db.auditLogs.unshift({
        id: `log-${Date.now()}`,
        action: 'STOCK_ADJUSTED',
        description: `Admin updated adjustment for ${target.medicineName} (${target.batchNumber}): ${oldDelta} -> ${newDelta} (${nextType})`,
        userId: actor?.id || 'usr-owner-1',
        userName: actor?.fullName || 'Store Owner',
        userRole: 'admin',
        timestamp: new Date().toISOString(),
      });

      const saved = writeDatabase(db, 'STOCK_ADJUSTMENT_UPDATED');
      res.json({ success: true, adjustment: updated, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/adjustment/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const db = readDatabase();
      const actor = getActorFromReq(req, db);
      const isAdminActor = actor ? actor.role === 'admin' || actor.id === 'usr-owner-1' : String(req.headers['x-user-id'] || '').trim() === 'usr-owner-1';
      if (!isAdminActor) {
        return res.status(403).json({ success: false, error: 'Unauthorized: Only Admin can delete stock audit records.' });
      }

      const target: any = db.adjustments.find(a => a && a.id === id);
      if (!target) {
        return res.status(404).json({ success: false, error: 'Stock adjustment record not found' });
      }

      const delta =
        Number.isFinite(Number(target.newQuantity)) && Number.isFinite(Number(target.previousQuantity))
          ? Number(target.newQuantity) - Number(target.previousQuantity)
          : Number(target.adjustedQuantity || 0);

      const med = db.medicines.find(m => m.id === target.medicineId);
      if (med) {
        const batch = med.batches.find(b => b.id === target.batchId || b.batchNumber === target.batchNumber);
        if (batch) {
          batch.quantity = Math.max(0, Number(batch.quantity || 0) - delta);
          med.totalQuantity = med.batches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);
        }
      }

      if (!Array.isArray(db.deletedIds)) db.deletedIds = [];
      if (!db.deletedIds.includes(id)) db.deletedIds.push(id);
      db.stockTransactions.forEach(stx => {
        if (stx && stx.referenceId === id && stx.type === 'adjustment' && stx.id && !db.deletedIds!.includes(stx.id)) {
          db.deletedIds!.push(stx.id);
        }
      });
      db.adjustments = db.adjustments.filter(a => a.id !== id);
      db.stockTransactions = db.stockTransactions.filter(
        stx => !(stx && stx.referenceId === id && stx.type === 'adjustment')
      );

      db.auditLogs.unshift({
        id: `log-${Date.now()}`,
        action: 'STOCK_ADJUSTED',
        description: `Admin deleted adjustment for ${target.medicineName} (${target.batchNumber}) and reversed ${delta} units.`,
        userId: actor?.id || 'usr-owner-1',
        userName: actor?.fullName || 'Store Owner',
        userRole: 'admin',
        timestamp: new Date().toISOString(),
      });

      const saved = writeDatabase(db, 'STOCK_ADJUSTMENT_DELETED');
      res.json({ success: true, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // -------------------------------------------------------------
  // CUSTOMER ENDPOINTS (Part 2.F)
  // -------------------------------------------------------------
  app.post('/api/customer', (req: Request, res: Response) => {
    try {
      const customer = req.body;
      const cName = String(customer?.name || '').trim();
      if (!customer || !cName) {
        return res.status(400).json({ success: false, error: 'Customer name is required' });
      }
      const cPhone = String(customer.phone || '').trim();
      const cAddr = String(customer.address || '').trim();
      const db = readDatabase();
      const actor = getActorFromReq(req, db);
      const cid = String(customer.id || `cust-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`);

      const existingCust: any = db.customers.find(c => c.id === cid);
      const isExisting = Boolean(existingCust);
      if (!isExisting) {
        const normPhone = cPhone.replace(/\D+/g, '');
        const normName = cName.replace(/\s+/g, ' ').toLowerCase();
        const normAddr = cAddr.replace(/\s+/g, ' ').toLowerCase();
        const dupPhone = normPhone
          ? db.customers.find(c => String(c.phone || '').replace(/\D+/g, '') === normPhone)
          : undefined;
        if (dupPhone) {
          return res.status(409).json({
            success: false,
            error: `A customer with this mobile number already exists (${dupPhone.name})`,
          });
        }
        const dupExact = db.customers.find(
          c =>
            String(c.name || '').replace(/\s+/g, ' ').toLowerCase() === normName &&
            String(c.address || '').replace(/\s+/g, ' ').toLowerCase() === normAddr &&
            String(c.phone || '').replace(/\D+/g, '') === normPhone
        );
        if (dupExact) {
          return res.status(409).json({
            success: false,
            error: 'A matching customer profile already exists',
          });
        }
      }

      const custRecord = {
        ...(existingCust || {}),
        ...customer,
        id: cid,
        storeId: DEFAULT_STORE_ID,
        name: cName,
        phone: cPhone,
        address: cAddr,
        createdBy: customer.createdBy || existingCust?.createdBy || actor?.id || 'usr-owner-1',
        openingBalance: Number(Math.max(0, Number(customer.openingBalance ?? existingCust?.openingBalance ?? 0)).toFixed(2)),
        totalPurchases: Number(
          Math.max(Number(existingCust?.totalPurchases || 0), Math.max(0, Number(customer.totalPurchases || 0))).toFixed(2)
        ),
        totalPaid: Number(
          Math.max(Number(existingCust?.totalPaid || 0), Math.max(0, Number(customer.totalPaid || 0))).toFixed(2)
        ),
        outstandingBalance: Number(
          (existingCust && Number(customer.totalPurchases || 0) <= 0
            ? Math.max(0, Number(existingCust.outstandingBalance || 0))
            : Math.max(0, Number(customer.outstandingBalance ?? customer.openingBalance ?? existingCust?.outstandingBalance ?? 0))
          ).toFixed(2)
        ),
        lastPurchaseDate: existingCust?.lastPurchaseDate || customer.lastPurchaseDate,
        lastPaymentDate: existingCust?.lastPaymentDate || customer.lastPaymentDate,
        createdAt: existingCust?.createdAt || customer.createdAt || getServerTodayDateStr(),
      };

      if (!Array.isArray(db.deletedIds)) db.deletedIds = [];
      db.deletedIds = db.deletedIds.filter(id => id !== custRecord.id);

      const idx = db.customers.findIndex(c => c.id === custRecord.id);
      if (idx >= 0) db.customers[idx] = custRecord;
      else db.customers.unshift(custRecord);

      const saved = writeDatabase(db, 'CUSTOMER_ADDED');
      res.json({ success: true, customer: custRecord, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/customer/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      if (updates && 'name' in updates && !String(updates.name || '').trim()) {
        return res.status(400).json({ success: false, error: 'Customer name cannot be empty' });
      }
      const db = readDatabase();
      const idx = db.customers.findIndex(c => c.id === id);
      if (idx === -1) return res.status(404).json({ success: false, error: 'Customer not found' });

      const merged: any = { ...db.customers[idx], ...updates, id, storeId: DEFAULT_STORE_ID };
      if (merged.name) merged.name = String(merged.name).trim();
      merged.phone = merged.phone ? String(merged.phone).trim() : '';
      merged.address = merged.address ? String(merged.address).trim() : '';
      db.customers[idx] = merged;
      const saved = writeDatabase(db, 'CUSTOMER_UPDATED');
      res.json({ success: true, customer: db.customers[idx], data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/customer/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const db = readDatabase();
      const headerUserId = String(req.headers['x-user-id'] || '').trim();
      const actor = getActorFromReq(req, db);
      const matchedStaff = headerUserId
        ? db.staffMembers.find(u => u.id === headerUserId || u.username === headerUserId)
        : undefined;
      const isExplicitAdmin =
        headerUserId === 'usr-owner-1' ||
        Boolean(
          matchedStaff &&
            (matchedStaff.role === 'admin' || matchedStaff.id === 'usr-owner-1') &&
            matchedStaff.status !== 'inactive'
        );

      if (actor && actor.role !== 'admin' && !actor.permissions?.canAddCustomer) {
        return res.status(403).json({ success: false, error: 'Unauthorized to delete customer' });
      }
      const target = db.customers.find(c => c.id === id);
      if (!target) return res.status(404).json({ success: false, error: 'Customer not found' });

      const isForce = req.query.force === '1' || req.query.force === 'true' || req.body?.force === true;
      if (Number(target.outstandingBalance || 0) > 0.01) {
        if (isForce && !isExplicitAdmin) {
          return res.status(403).json({
            success: false,
            error: 'Unauthorized: Only Admin / Store Owner can delete a customer with outstanding balance',
          });
        }
        if (!isForce) {
          return res.status(400).json({
            success: false,
            error: 'Cannot delete customer with outstanding Udhaar balance',
          });
        }
      }

      if (!Array.isArray(db.deletedIds)) db.deletedIds = [];
      if (!db.deletedIds.includes(id)) db.deletedIds.push(id);

      // Remove orphaned Udhaar recovery payments belonging to this customer
      const saleIdSet = new Set(db.sales.map(s => s.id));
      const orphanPayIds: string[] = [];
      db.payments = db.payments.filter(p => {
        const isOrphanCustomerRecovery =
          p.type === 'customer_payment' &&
          p.partyId === id &&
          !p.isInitialSalePayment &&
          (p.referenceId === id || !saleIdSet.has(p.referenceId));
        if (isOrphanCustomerRecovery && p.id) {
          orphanPayIds.push(p.id);
          return false;
        }
        return true;
      });
      orphanPayIds.forEach(pid => {
        if (!db.deletedIds!.includes(pid)) db.deletedIds!.push(pid);
      });

      db.customers = db.customers.filter(c => c.id !== id);
      db.auditLogs.unshift({
        id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        action: 'CUSTOMER_DELETED',
        description: `Deleted customer ${target.name} (${id})${isForce ? ' [Admin Entry Delete]' : ''}`,
        userId: actor?.id || 'usr-owner-1',
        userName: actor?.fullName || 'Store Admin',
        userRole: actor?.role || 'admin',
        timestamp: new Date().toISOString(),
      });

      const saved = writeDatabase(db, 'CUSTOMER_DELETED');
      res.json({ success: true, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/customer/:id/payment', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const {
        id: reqPayId,
        amount,
        paymentMethod = 'Cash',
        date,
        time,
        remarks,
        notes,
        receiptNumber,
      } = req.body;
      const payAmt = Number(Number(amount || 0).toFixed(2));
      if (!Number.isFinite(payAmt) || payAmt <= 0) {
        return res.status(400).json({ success: false, error: 'Payment amount must be greater than zero' });
      }

      const db = readDatabase();
      const actor = getActorFromReq(req, db);
      if (reqPayId) {
        const existingPay = db.payments.find(p => p.id === String(reqPayId));
        if (existingPay) {
          const custObj = db.customers.find(c => c.id === id);
          return res.json({ success: true, duplicate: true, payment: existingPay, customer: custObj, data: db });
        }
      }

      const cust: any = db.customers.find(c => c.id === id);
      if (!cust) return res.status(404).json({ success: false, error: 'Customer not found' });

      const currentOut = Number(Math.max(0, Number(cust.outstandingBalance || 0)).toFixed(2));
      if (currentOut <= 0.009) {
        return res.status(400).json({ success: false, error: 'Customer has no outstanding balance due' });
      }
      if (payAmt > currentOut + 0.01) {
        return res.status(400).json({
          success: false,
          error: `Payment amount cannot exceed total outstanding balance of Rs. ${currentOut}`,
        });
      }

      const actualPay = Number(Math.min(payAmt, currentOut).toFixed(2));
      const balanceAfter = Number(Math.max(0, currentOut - actualPay).toFixed(2));
      const payDate =
        typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())
          ? date.trim()
          : getServerTodayDateStr();
      const payTime = typeof time === 'string' && time.trim() ? time.trim() : getServerTimeStr();
      const rcpNo =
        typeof receiptNumber === 'string' && receiptNumber.trim()
          ? receiptNumber.trim()
          : `RCP-${new Date().getFullYear()}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
      const cleanRemarks = String(remarks || notes || '').trim();

      const prevPaid =
        cust.totalPaid !== undefined && cust.totalPaid !== null
          ? Math.max(0, Number(cust.totalPaid))
          : Math.max(0, Number(cust.totalPurchases || 0) - currentOut);

      cust.outstandingBalance = balanceAfter;
      cust.totalPaid = Number((prevPaid + actualPay).toFixed(2));
      cust.lastPaymentDate = payDate;

      // FIFO allocate recovery payment across this customer's open bills
      const openBills = (db.sales || [])
        .filter((s: any) => {
          if (!s || s.customerId !== cust.id || s.status === 'returned') return false;
          const grand = Math.max(0, Number(s.grandTotal || 0));
          const applied = Math.min(grand, Math.max(0, Number(s.amountPaid || 0)));
          const rec = Math.max(0, Number(s.recoveredPaid || 0));
          const out =
            s.outstandingBalance !== undefined && s.outstandingBalance !== null
              ? Math.max(0, Number(s.outstandingBalance))
              : Math.max(0, grand - applied - rec);
          return out > 0.009;
        })
        .sort((a: any, b: any) => {
          const dc = String(a.date || '').localeCompare(String(b.date || ''));
          if (dc !== 0) return dc;
          const tc = String(a.time || '').localeCompare(String(b.time || ''));
          if (tc !== 0) return tc;
          return String(a.id || '').localeCompare(String(b.id || ''));
        });

      let remAlloc = actualPay;
      const allocations: { saleId: string; amount: number }[] = [];
      for (const bill of openBills as any[]) {
        if (remAlloc <= 0.009) break;
        const grand = Math.max(0, Number(bill.grandTotal || 0));
        const applied = Math.min(grand, Math.max(0, Number(bill.amountPaid || 0)));
        const prevRec = Math.max(0, Number(bill.recoveredPaid || 0));
        const billOut =
          bill.outstandingBalance !== undefined && bill.outstandingBalance !== null
            ? Math.max(0, Number(bill.outstandingBalance))
            : Math.max(0, grand - applied - prevRec);
        const take = Number(Math.min(remAlloc, billOut).toFixed(2));
        if (take > 0) {
          const nextRec = Number((prevRec + take).toFixed(2));
          const nextOut = Number(Math.max(0, billOut - take).toFixed(2));
          bill.recoveredPaid = nextRec;
          bill.outstandingBalance = nextOut;
          bill.paymentStatus =
            nextOut <= 0.01 ? 'Paid' : applied + nextRec > 0.01 ? 'Partial Paid' : 'Unpaid';
          allocations.push({ saleId: bill.id, amount: take });
          remAlloc = Number((remAlloc - take).toFixed(2));
        }
      }

      const paymentRecord = {
        id: reqPayId ? String(reqPayId) : `pay-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        storeId: DEFAULT_STORE_ID,
        type: 'customer_payment',
        partyType: 'customer',
        referenceId: cust.id,
        partyId: cust.id,
        partyName: cust.name,
        amount: actualPay,
        paymentMethod,
        date: payDate,
        time: payTime,
        receiptNumber: rcpNo,
        remarks: cleanRemarks,
        notes: cleanRemarks || `Udhaar payment received from ${cust.name}`,
        balanceBefore: currentOut,
        balanceAfter,
        isInitialSalePayment: false,
        ...(allocations.length > 0 ? { allocations } : {}),
        createdBy: actor?.id || 'usr-owner-1',
        createdByName: actor?.fullName || 'Store Staff',
      };
      db.payments.unshift(paymentRecord);

      db.auditLogs.unshift({
        id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        action: 'CUSTOMER_PAYMENT_RECEIVED',
        description: `Received Rs. ${actualPay} from ${cust.name} via ${paymentMethod} (${rcpNo}). Remaining due: Rs. ${balanceAfter}`,
        userId: actor?.id || 'usr-owner-1',
        userName: actor?.fullName || 'Store Staff',
        userRole: actor?.role || 'staff',
        timestamp: new Date().toISOString(),
      });

      const saved = writeDatabase(db, 'CUSTOMER_PAYMENT');
      res.json({ success: true, payment: paymentRecord, customer: cust, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // DELETE /api/payment/:id (Strictly Admin / Store Owner Only)
  app.delete('/api/payment/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const db = readDatabase();
      const headerUserId = String(req.headers['x-user-id'] || '').trim();
      const matchedStaff = headerUserId
        ? db.staffMembers.find(u => u.id === headerUserId || u.username === headerUserId)
        : undefined;
      const isExplicitAdmin =
        headerUserId === 'usr-owner-1' ||
        Boolean(
          matchedStaff &&
            (matchedStaff.role === 'admin' || matchedStaff.id === 'usr-owner-1') &&
            matchedStaff.status !== 'inactive'
        );

      if (!isExplicitAdmin) {
        return res.status(403).json({
          success: false,
          error: 'Unauthorized: Only Admin / Store Owner can delete payment entries.',
        });
      }

      const targetPay = db.payments.find(p => p.id === id);
      if (!targetPay) {
        return res.status(404).json({ success: false, error: 'Payment record not found' });
      }

      const payAmt = Number(Math.max(0, Number(targetPay.amount || 0)).toFixed(2));
      db.payments = db.payments.filter(p => p.id !== id);
      if (!Array.isArray(db.deletedIds)) db.deletedIds = [];
      if (!db.deletedIds.includes(id)) db.deletedIds.push(id);

      if (targetPay.type === 'customer_payment' && targetPay.partyId) {
        const cust: any = db.customers.find(c => c.id === targetPay.partyId);
        if (cust) {
          const prevPaid =
            cust.totalPaid !== undefined && cust.totalPaid !== null
              ? Number(cust.totalPaid)
              : Math.max(0, Number(cust.totalPurchases || 0) - Number(cust.outstandingBalance || 0));
          const nextTotalPaid = Number(Math.max(0, prevPaid - payAmt).toFixed(2));
          const maxReceivable = Math.max(
            0,
            Number(cust.openingBalance || 0) + Number(cust.totalPurchases || 0) - nextTotalPaid
          );
          cust.totalPaid = nextTotalPaid;
          cust.outstandingBalance = Number(
            Math.min(Number(cust.outstandingBalance || 0) + payAmt, maxReceivable).toFixed(2)
          );
        }
      }

      if (targetPay.isInitialSalePayment && targetPay.referenceId) {
        const linkedSale: any = db.sales.find(s => s.id === targetPay.referenceId);
        if (linkedSale) {
          const grandTotal = Number(Math.max(0, Number(linkedSale.grandTotal || 0)).toFixed(2));
          const nextPaid = Number(Math.max(0, Number(linkedSale.amountPaid || 0) - payAmt).toFixed(2));
          const recovered = Number(Math.max(0, Number(linkedSale.recoveredPaid || 0)).toFixed(2));
          const nextOut = Number(Math.max(0, grandTotal - Math.min(grandTotal, nextPaid) - recovered).toFixed(2));
          linkedSale.amountPaid = nextPaid;
          linkedSale.outstandingBalance = nextOut;
          linkedSale.paymentStatus =
            nextOut <= 0.01 ? 'Paid' : nextPaid + recovered > 0.01 ? 'Partial Paid' : 'Unpaid';
        }
      } else if (targetPay.type === 'customer_payment' && targetPay.partyId) {
        const explicitAllocs = Array.isArray((targetPay as any).allocations) ? (targetPay as any).allocations : [];
        if (explicitAllocs.length > 0) {
          for (const alloc of explicitAllocs) {
            if (!alloc || !alloc.saleId) continue;
            const linkedSale: any = db.sales.find(s => s.id === alloc.saleId);
            if (!linkedSale) continue;
            const grandTotal = Number(Math.max(0, Number(linkedSale.grandTotal || 0)).toFixed(2));
            const applied = Math.min(grandTotal, Math.max(0, Number(linkedSale.amountPaid || 0)));
            const prevRec = Math.max(0, Number(linkedSale.recoveredPaid || 0));
            const reqRev = Math.max(0, Number(alloc.amount || 0));
            const restored = Math.min(prevRec > 0 ? prevRec : reqRev, reqRev);
            const nextRec = Number(Math.max(0, prevRec - restored).toFixed(2));
            const curOut =
              linkedSale.outstandingBalance !== undefined && linkedSale.outstandingBalance !== null
                ? Math.max(0, Number(linkedSale.outstandingBalance))
                : Math.max(0, grandTotal - applied - prevRec);
            const maxOut = Number(Math.max(0, grandTotal - applied - nextRec).toFixed(2));
            const nextOut = Number(Math.min(maxOut, curOut + restored).toFixed(2));
            if (nextRec > 0) linkedSale.recoveredPaid = nextRec;
            else delete linkedSale.recoveredPaid;
            linkedSale.outstandingBalance = nextOut;
            linkedSale.paymentStatus =
              nextOut <= 0.01 ? 'Paid' : applied + nextRec > 0.01 ? 'Partial Paid' : 'Unpaid';
          }
        } else {
          const candidates = (db.sales || [])
            .filter(
              (s: any) =>
                s &&
                s.customerId === targetPay.partyId &&
                s.status !== 'returned' &&
                Number(s.recoveredPaid || 0) > 0.009
            )
            .sort((a: any, b: any) => {
              const dc = String(b.date || '').localeCompare(String(a.date || ''));
              if (dc !== 0) return dc;
              const tc = String(b.time || '').localeCompare(String(a.time || ''));
              if (tc !== 0) return tc;
              return String(b.id || '').localeCompare(String(a.id || ''));
            });
          let remRev = payAmt;
          for (const linkedSale of candidates as any[]) {
            if (remRev <= 0.009) break;
            const grandTotal = Number(Math.max(0, Number(linkedSale.grandTotal || 0)).toFixed(2));
            const applied = Math.min(grandTotal, Math.max(0, Number(linkedSale.amountPaid || 0)));
            const prevRec = Math.max(0, Number(linkedSale.recoveredPaid || 0));
            const take = Number(Math.min(remRev, prevRec).toFixed(2));
            if (take <= 0) continue;
            const nextRec = Number(Math.max(0, prevRec - take).toFixed(2));
            const curOut =
              linkedSale.outstandingBalance !== undefined && linkedSale.outstandingBalance !== null
                ? Math.max(0, Number(linkedSale.outstandingBalance))
                : Math.max(0, grandTotal - applied - prevRec);
            const maxOut = Number(Math.max(0, grandTotal - applied - nextRec).toFixed(2));
            const nextOut = Number(Math.min(maxOut, curOut + take).toFixed(2));
            if (nextRec > 0) linkedSale.recoveredPaid = nextRec;
            else delete linkedSale.recoveredPaid;
            linkedSale.outstandingBalance = nextOut;
            linkedSale.paymentStatus =
              nextOut <= 0.01 ? 'Paid' : applied + nextRec > 0.01 ? 'Partial Paid' : 'Unpaid';
            remRev = Number((remRev - take).toFixed(2));
          }
        }
      }

      db.auditLogs.unshift({
        id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        action: 'CUSTOMER_PAYMENT_DELETED',
        description: `Admin deleted payment entry ${targetPay.receiptNumber || id} (Rs. ${payAmt}) for ${targetPay.partyName || 'Customer'}`,
        userId: matchedStaff?.id || headerUserId,
        userName: matchedStaff?.fullName || 'Store Admin',
        userRole: matchedStaff?.role || 'admin',
        timestamp: new Date().toISOString(),
      });

      const saved = writeDatabase(db, 'CUSTOMER_PAYMENT_DELETED');
      res.json({ success: true, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // -------------------------------------------------------------
  // SUPPLIER ENDPOINTS (Part 2.F)
  // -------------------------------------------------------------
  app.post('/api/supplier', (req: Request, res: Response) => {
    try {
      const supplier = req.body;
      if (!supplier || !String(supplier.companyName || '').trim()) {
        return res.status(400).json({ success: false, error: 'Supplier company name is required' });
      }
      const db = readDatabase();
      const actor = getActorFromReq(req, db);
      const supRecord = {
        ...supplier,
        id: supplier.id || `sup-${Date.now()}`,
        storeId: DEFAULT_STORE_ID,
        createdBy: supplier.createdBy || actor?.id || 'usr-owner-1',
        openingBalance: Number(supplier.openingBalance || 0),
        totalPurchases: Number(supplier.totalPurchases || 0),
        totalPaid: Number(supplier.totalPaid || 0),
        outstandingBalance: Number(
          supplier.outstandingBalance !== undefined ? supplier.outstandingBalance : supplier.openingBalance || 0
        ),
        createdAt: supplier.createdAt || getServerTodayDateStr(),
      };

      if (!Array.isArray(db.deletedIds)) db.deletedIds = [];
      db.deletedIds = db.deletedIds.filter(id => id !== supRecord.id);

      const idx = db.suppliers.findIndex(s => s.id === supRecord.id);
      if (idx >= 0) db.suppliers[idx] = supRecord;
      else db.suppliers.unshift(supRecord);

      const saved = writeDatabase(db, 'SUPPLIER_ADDED');
      res.json({ success: true, supplier: supRecord, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/supplier/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      const db = readDatabase();
      const idx = db.suppliers.findIndex(s => s.id === id);
      if (idx === -1) return res.status(404).json({ success: false, error: 'Supplier not found' });

      db.suppliers[idx] = { ...db.suppliers[idx], ...updates, storeId: DEFAULT_STORE_ID };
      const saved = writeDatabase(db, 'SUPPLIER_UPDATED');
      res.json({ success: true, supplier: db.suppliers[idx], data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/supplier/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const db = readDatabase();
      const target = db.suppliers.find(s => s.id === id);
      if (!target) return res.status(404).json({ success: false, error: 'Supplier not found' });

      db.suppliers = db.suppliers.filter(s => s.id !== id);
      if (!Array.isArray(db.deletedIds)) db.deletedIds = [];
      if (!db.deletedIds.includes(id)) db.deletedIds.push(id);

      const saved = writeDatabase(db, 'SUPPLIER_DELETED');
      res.json({ success: true, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/supplier/:id/payment', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const { amount, paymentMethod = 'Cash' } = req.body;
      const payAmt = Number(amount || 0);
      if (payAmt <= 0) return res.status(400).json({ success: false, error: 'Payment amount must be positive' });

      const db = readDatabase();
      const sup = db.suppliers.find(s => s.id === id);
      if (!sup) return res.status(404).json({ success: false, error: 'Supplier not found' });

      const actualPay = Math.min(payAmt, sup.outstandingBalance);
      sup.totalPaid += actualPay;
      sup.outstandingBalance = Math.max(0, sup.outstandingBalance - actualPay);

      db.payments.unshift({
        id: `pay-${Date.now()}`,
        storeId: DEFAULT_STORE_ID,
        type: 'supplier_payment',
        referenceId: sup.id,
        partyId: sup.id,
        partyName: sup.companyName,
        amount: actualPay,
        paymentMethod,
        date: getServerTodayDateStr(),
        createdBy: 'usr-owner-1',
        createdByName: 'Store Owner',
        notes: `Direct supplier ledger payment to ${sup.companyName}`,
      });

      const saved = writeDatabase(db, 'SUPPLIER_PAYMENT');
      res.json({ success: true, supplier: sup, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // -------------------------------------------------------------
  // EXPENSE ENDPOINTS (Part 2.G)
  // -------------------------------------------------------------
  app.post('/api/expense', (req: Request, res: Response) => {
    try {
      const expense = req.body;
      if (!expense || !String(expense.description || '').trim() || Number(expense.amount) <= 0) {
        return res.status(400).json({ success: false, error: 'Valid expense description and positive amount required' });
      }
      const db = readDatabase();
      const actor = getActorFromReq(req, db);
      const expRecord = {
        ...expense,
        id: expense.id || `exp-${Date.now()}`,
        storeId: DEFAULT_STORE_ID,
        createdBy: expense.addedBy || actor?.id || 'usr-owner-1',
        amount: Number(expense.amount),
      };

      if (!Array.isArray(db.deletedIds)) db.deletedIds = [];
      db.deletedIds = db.deletedIds.filter(id => id !== expRecord.id);

      const idx = db.expenses.findIndex(e => e.id === expRecord.id);
      if (idx >= 0) db.expenses[idx] = expRecord;
      else db.expenses.unshift(expRecord);

      db.payments.unshift({
        id: `pay-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        storeId: DEFAULT_STORE_ID,
        type: 'expense_payment',
        referenceId: expRecord.id,
        partyName: expRecord.category,
        amount: expRecord.amount,
        paymentMethod: expRecord.paymentMethod || 'Cash',
        date: expRecord.date,
        createdBy: expRecord.createdBy,
        createdByName: expRecord.addedByName || 'Store Owner',
        notes: expRecord.description,
      });

      const saved = writeDatabase(db, 'EXPENSE_ADDED');
      res.json({ success: true, expense: expRecord, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/expense/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      const db = readDatabase();
      const idx = db.expenses.findIndex(e => e.id === id);
      if (idx === -1) return res.status(404).json({ success: false, error: 'Expense not found' });

      db.expenses[idx] = {
        ...db.expenses[idx],
        ...updates,
        amount: updates.amount !== undefined ? Number(updates.amount) : db.expenses[idx].amount,
        storeId: DEFAULT_STORE_ID,
      };
      const saved = writeDatabase(db, 'EXPENSE_UPDATED');
      res.json({ success: true, expense: db.expenses[idx], data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/expense/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const db = readDatabase();
      const actor = getActorFromReq(req, db);
      if (actor && actor.role !== 'admin' && !actor.permissions?.canViewReports) {
        return res.status(403).json({ success: false, error: 'Unauthorized: Only Owner can delete expenses' });
      }
      const target = db.expenses.find(e => e.id === id);
      if (!target) return res.status(404).json({ success: false, error: 'Expense not found' });

      db.expenses = db.expenses.filter(e => e.id !== id);
      if (!Array.isArray(db.deletedIds)) db.deletedIds = [];
      if (!db.deletedIds.includes(id)) db.deletedIds.push(id);

      const saved = writeDatabase(db, 'EXPENSE_DELETED');
      res.json({ success: true, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // -------------------------------------------------------------
  // SETTINGS ENDPOINT (Part 6 Security Guarded)
  // -------------------------------------------------------------
  app.put('/api/settings', (req: Request, res: Response) => {
    try {
      const db = readDatabase();
      const actor = getActorFromReq(req, db);
      if (actor && actor.role !== 'admin') {
        return res.status(403).json({ success: false, error: 'Unauthorized: Only Store Owner can modify Store Settings' });
      }
      db.settings = { ...db.settings, ...req.body };
      const saved = writeDatabase(db, 'SETTINGS_UPDATED');
      res.json({ success: true, settings: saved.settings, data: saved });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // -------------------------------------------------------------
  // BACKUP ENDPOINTS
  // -------------------------------------------------------------
  app.get('/api/backups', (_req: Request, res: Response) => {
    try {
      const files = fs.readdirSync(BACKUPS_DIR).filter(f => f.endsWith('.json'));
      const snapshots = files
        .map(file => {
          const filePath = path.join(BACKUPS_DIR, file);
          const stats = fs.statSync(filePath);
          return {
            id: file.replace('.json', ''),
            filename: file,
            timestamp: stats.mtime.toISOString(),
            sizeBytes: stats.size,
          };
        })
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

      res.json({ success: true, snapshots });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/backups', (req: Request, res: Response) => {
    try {
      const { comment } = req.body || {};
      const result = createBackupSnapshot(comment);
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/backups/restore', (req: Request, res: Response) => {
    try {
      const { filename } = req.body;
      if (!filename) {
        return res.status(400).json({ success: false, error: 'Filename is required' });
      }

      const filePath = path.join(BACKUPS_DIR, filename);
      if (!fs.existsSync(filePath)) {
        return res.status(404).json({ success: false, error: 'Backup snapshot file not found' });
      }

      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      const snapshotData = parsed.data || parsed;

      if (!snapshotData.medicines || !snapshotData.sales) {
        return res.status(400).json({ success: false, error: 'Corrupt or invalid backup snapshot' });
      }

      createBackupSnapshot('Auto safety snapshot before restore');
      writeDatabase(snapshotData, 'BACKUP_RESTORED');
      res.json({ success: true, message: 'Database restored successfully' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // -------------------------------------------------------------
  // STAFF & AUTHENTICATION ENDPOINTS (Part 2.A & Part 6)
  // -------------------------------------------------------------
  app.get('/api/staff', async (_req: Request, res: Response) => {
    try {
      const db = await readLatestDatabaseWithMongo();
      res.json({ success: true, staffMembers: db.staffMembers });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/staff', async (req: Request, res: Response) => {
    try {
      const db = await readLatestDatabaseWithMongo();
      const actor = getActorFromReq(req, db);
      if (actor && actor.role !== 'admin') {
        return res.status(403).json({
          success: false,
          error: 'Unauthorized: Only Store Owner can create staff accounts',
        });
      }

      const newStaff = req.body;
      if (!newStaff || !newStaff.username || !newStaff.fullName) {
        return res.status(400).json({ success: false, error: 'Full name and username are required' });
      }

      const cleanUsername = String(newStaff.username).trim().toLowerCase().replace(/^@/, '');
      const plainPassword = String(newStaff.password || 'seller123').trim();

      const existingIdx = db.staffMembers.findIndex(
        u => u.id === newStaff.id || u.username.toLowerCase() === cleanUsername
      );

      const userToSave = {
        ...newStaff,
        id: existingIdx >= 0 ? db.staffMembers[existingIdx].id : newStaff.id || `usr-staff-${Date.now()}`,
        storeId: DEFAULT_STORE_ID,
        createdBy: 'usr-owner-1',
        username: cleanUsername,
        password: plainPassword,
        passwordHash: hashPassword(plainPassword),
        pin: String(newStaff.pin || '5678').trim(),
        status: newStaff.status || 'active',
        joiningDate: newStaff.joiningDate || getServerTodayDateStr(),
      };

      if (existingIdx >= 0) {
        db.staffMembers[existingIdx] = userToSave;
      } else {
        db.staffMembers.push(userToSave);
      }

      if (!Array.isArray(db.deletedIds)) db.deletedIds = [];
      db.deletedIds = db.deletedIds.filter(delId => delId !== userToSave.id);
      db.staffMembers = sanitizeStaffAccounts(db.staffMembers);

      db.auditLogs.unshift({
        id: `log-${Date.now()}`,
        action: 'STAFF_CREATED',
        description: `Owner saved staff account for ${userToSave.fullName} (@${userToSave.username})`,
        userId: 'usr-owner-1',
        userName: 'Dr. Abdul Rehman (Owner)',
        userRole: 'admin',
        timestamp: new Date().toISOString(),
      });

      const saved = writeDatabase(db, 'STAFF_UPDATED');
      if (mongoConnected) {
        await syncCollectionsToMongo(saved);
      }

      res.json({ success: true, user: userToSave, staffMembers: saved.staffMembers });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.put('/api/staff/:id', async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      const db = await readLatestDatabaseWithMongo();
      const actor = getActorFromReq(req, db);

      // Staff cannot escalate their own permissions or modify other accounts
      if (actor && actor.role !== 'admin') {
        if (actor.id !== id || updates.permissions || updates.role || updates.status) {
          return res.status(403).json({
            success: false,
            error: 'Unauthorized: Staff cannot modify roles, permissions, or other accounts',
          });
        }
      }

      const idx = db.staffMembers.findIndex(u => u.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: 'Staff account not found' });
      }

      const nextPassword =
        updates.password !== undefined ? String(updates.password).trim() : db.staffMembers[idx].password;

      db.staffMembers[idx] = {
        ...db.staffMembers[idx],
        ...updates,
        password: nextPassword,
        passwordHash: nextPassword ? hashPassword(nextPassword) : db.staffMembers[idx].passwordHash,
      };
      db.staffMembers = sanitizeStaffAccounts(db.staffMembers);

      const saved = writeDatabase(db, 'STAFF_UPDATED');
      if (mongoConnected) {
        await syncCollectionsToMongo(saved);
      }
      res.json({ success: true, user: saved.staffMembers[idx], staffMembers: saved.staffMembers });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete('/api/staff/:id', async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const db = await readLatestDatabaseWithMongo();
      const actor = getActorFromReq(req, db);

      if (actor && actor.role !== 'admin') {
        return res.status(403).json({
          success: false,
          error: 'Unauthorized: Only Store Owner can delete staff accounts',
        });
      }

      if (id === 'all-others') {
        db.staffMembers = sanitizeStaffAccounts([]);
        if (mongoClientInstance && mongoConnected) {
          await mongoClientInstance
            .db(MONGO_DB_NAME)
            .collection('staff_accounts')
            .deleteMany({ id: { $ne: 'usr-owner-1' } });
        }
      } else {
        if (id === 'usr-owner-1') {
          return res.status(403).json({ success: false, error: 'Owner account cannot be deleted' });
        }
        db.staffMembers = sanitizeStaffAccounts(db.staffMembers.filter(u => u.id !== id));
        if (!Array.isArray(db.deletedIds)) db.deletedIds = [];
        if (!db.deletedIds.includes(id)) db.deletedIds.push(id);
        if (mongoClientInstance && mongoConnected) {
          await mongoClientInstance
            .db(MONGO_DB_NAME)
            .collection('staff_accounts')
            .deleteOne({ id });
        }
      }

      const saved = writeDatabase(db, 'STAFF_DELETED');
      if (mongoConnected) {
        await syncCollectionsToMongo(saved);
      }
      res.json({ success: true, staffMembers: saved.staffMembers });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/auth/login
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const { username, password } = req.body || {};
      if (!username) {
        return res.status(400).json({ success: false, error: 'Username is required' });
      }

      const rawInput = String(username).trim().toLowerCase().replace(/^@/, '');
      const cleanCompact = rawInput.replace(/\s+/g, '');
      const cleanPass = String(password || '').trim();
      const incomingHash = hashPassword(cleanPass);

      const db = await readLatestDatabaseWithMongo();
      const user = db.staffMembers.find(u => {
        const uName = (u.username || '').trim().toLowerCase().replace(/^@/, '');
        const uFull = (u.fullName || '').trim().toLowerCase();
        const uCompact = uFull.replace(/[^a-z0-9]/g, '');
        const uEmail = (u.email || '').trim().toLowerCase();
        return (
          uName === rawInput ||
          uName === cleanCompact ||
          uFull === rawInput ||
          uCompact === cleanCompact ||
          uEmail === rawInput ||
          (u.id === 'usr-owner-1' && ['admin', 'owner', 'abdulrehman'].includes(cleanCompact))
        );
      });

      if (!user) {
        return res.status(401).json({
          success: false,
          error: 'Account not found. Enter "admin" for Owner or a valid staff username created by the Owner.',
        });
      }

      if (user.status !== 'active') {
        return res.status(403).json({ success: false, error: 'This staff account is deactivated.' });
      }

      const expectedPassword =
        user.id === 'usr-owner-1' ? (user.password || 'admin').trim() : (user.password || '').trim();
      const expectedHash = user.passwordHash || hashPassword(expectedPassword);

      if (expectedPassword && cleanPass !== expectedPassword && incomingHash !== expectedHash) {
        return res.status(401).json({
          success: false,
          error:
            user.id === 'usr-owner-1'
              ? 'Invalid password for Owner account.'
              : `Incorrect password for @${user.username}.`,
        });
      }

      user.lastLogin = new Date().toISOString();
      writeDatabase(db, 'USER_LOGIN');

      res.json({ success: true, user, staffMembers: db.staffMembers });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/auth/pin-login
  app.post('/api/auth/pin-login', async (req: Request, res: Response) => {
    try {
      const { pin, username } = req.body;
      if (!pin) {
        return res.status(400).json({ success: false, error: 'PIN is required' });
      }

      const db = await readLatestDatabaseWithMongo();
      const user = db.staffMembers.find(u => {
        if (u.id === 'usr-owner-1') return false;
        const matchesPin = u.pin === pin;
        if (username) {
          return (
            matchesPin &&
            (u.id.toLowerCase() === username.toLowerCase() ||
              u.username.toLowerCase() === username.toLowerCase() ||
              u.fullName.toLowerCase() === username.toLowerCase())
          );
        }
        return matchesPin;
      });

      if (!user) {
        return res.status(401).json({ success: false, error: 'Invalid 4-digit PIN' });
      }

      if (user.status !== 'active') {
        return res.status(403).json({ success: false, error: 'Account is deactivated' });
      }

      user.lastLogin = new Date().toISOString();
      writeDatabase(db, 'USER_LOGIN');

      res.json({ success: true, user, staffMembers: db.staffMembers });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // -------------------------------------------------------------
  // VITE DEV SERVER OR PRODUCTION STATIC SERVING
  // -------------------------------------------------------------
  const distPath = path.join(__dirname, 'dist');
  const publicSwPath = path.join(__dirname, 'public', 'sw.js');
  const distSwPath = path.join(distPath, 'sw.js');

  // Always serve Service Worker script with strict JavaScript MIME type (even with query params like ?v=28)
  app.get('/sw.js', (_req: Request, res: Response) => {
    const swFile = fs.existsSync(publicSwPath) ? publicSwPath : distSwPath;
    if (fs.existsSync(swFile)) {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Service-Worker-Allowed', '/');
      return res.sendFile(swFile);
    }
    return res.status(404).type('application/javascript').send('// sw not found');
  });

  const isProdMode =
    process.env.NODE_ENV === 'production' ||
    (process.env.VITE_DEV !== 'true' && fs.existsSync(path.join(distPath, 'index.html')));

  if (!isProdMode) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, () => {
    console.log(`PharmaCare ERP & POS server + WebSocket running at http://localhost:${PORT}`);
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
});
