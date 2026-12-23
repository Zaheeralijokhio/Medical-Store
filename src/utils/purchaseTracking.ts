/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AuditLog,
  Medicine,
  MedicineBatch,
  Purchase,
  PurchaseItem,
  Sale,
  SaleReturn,
  StockAdjustment,
  StockTransaction,
} from '../types/pharmacy';

export interface MedicinePurchaseHistoryEntry {
  key: string;
  source: 'purchase_order' | 'inventory_batch' | 'inventory_restock';
  entryType?: 'purchase_order' | 'initial_stock' | 'restock';
  purchaseId: string;
  purchaseNumber: string;
  purchaseDate: string;
  invoiceNumber: string;
  supplierId: string;
  supplierName: string;
  batchNumber: string;
  quantity: number;
  unitPurchasePrice: number;
  totalPurchaseAmount: number;
  paymentStatus: Purchase['paymentStatus'] | 'Recorded';
}

export interface MedicinePurchaseSummary {
  medicineId: string;
  totalPurchasedQty: number;
  totalPurchaseAmount: number;
  transactionCount: number;
  history: MedicinePurchaseHistoryEntry[];
}

export const EMPTY_MEDICINE_PURCHASE_SUMMARY: MedicinePurchaseSummary = {
  medicineId: '',
  totalPurchasedQty: 0,
  totalPurchaseAmount: 0,
  transactionCount: 0,
  history: [],
};

const CANCELLED_OR_RETURNED_STATUSES = new Set([
  'cancelled',
  'canceled',
  'void',
  'voided',
  'deleted',
  'returned',
]);

const STORE_TIMEZONE = 'Asia/Karachi';

/**
 * Normalizes legacy default store identifiers ('store-1' from PHP API and 'store-main' from client fallback)
 * while strictly isolating any distinct multi-store IDs (e.g., 'store-2').
 */
export function normalizePurchaseStoreScope(storeId?: string | null): string {
  const clean = String(storeId || '').trim();
  if (!clean || clean === 'store-1' || clean === 'store-main') {
    return 'DEFAULT_STORE';
  }
  return clean;
}

function normalizeBatchKey(batchNumber?: string | null): string {
  return String(batchNumber || '').trim().toUpperCase();
}

const MONTH_MAP: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

/**
 * Parses ISO timestamps and PKT locale strings (e.g. "13/12/2026, 2:48:42 pm" or "13 Dec 2026, 2:48:42 pm")
 * into UTC epoch milliseconds.
 */
function parseTimestampMs(raw?: string | null): number | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;

  // ISO-8601 strings (with timezone or Z, or bare YYYY-MM-DD...)
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const normalized =
      s.includes('T') && !/[Z+-]\d{0,2}:?\d{0,2}$/.test(s)
        ? `${s}+05:00`
        : /^\d{4}-\d{2}-\d{2}$/.test(s)
        ? `${s}T12:00:00+05:00`
        : s;
    const ms = Date.parse(normalized);
    if (Number.isFinite(ms)) return ms;
  }

  // Numeric locale: DD/MM/YYYY, hh:mm:ss am/pm
  const numMatch = s.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i
  );
  if (numMatch) {
    const day = Number(numMatch[1]);
    const month = Number(numMatch[2]) - 1;
    const year = Number(numMatch[3]);
    let hour = Number(numMatch[4]);
    const minute = Number(numMatch[5]);
    const second = Number(numMatch[6] || 0);
    const ampm = (numMatch[7] || '').toLowerCase();
    if (ampm === 'pm' && hour < 12) hour += 12;
    if (ampm === 'am' && hour === 12) hour = 0;
    // PKT is UTC+5
    return Date.UTC(year, month, day, hour - 5, minute, second);
  }

  // Named-month locale: DD MMM YYYY, hh:mm:ss am/pm
  const textMatch = s.match(
    /^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i
  );
  if (textMatch) {
    const day = Number(textMatch[1]);
    const monthKey = textMatch[2].slice(0, 3).toLowerCase();
    const month = MONTH_MAP[monthKey];
    const year = Number(textMatch[3]);
    if (month !== undefined) {
      let hour = Number(textMatch[4]);
      const minute = Number(textMatch[5]);
      const second = Number(textMatch[6] || 0);
      const ampm = (textMatch[7] || '').toLowerCase();
      if (ampm === 'pm' && hour < 12) hour += 12;
      if (ampm === 'am' && hour === 12) hour = 0;
      return Date.UTC(year, month, day, hour - 5, minute, second);
    }
  }

  const fallback = Date.parse(s);
  return Number.isFinite(fallback) ? fallback : null;
}

function toStoreDateStr(epochMs: number): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: STORE_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(epochMs));
  } catch {
    return new Date(epochMs + 5 * 3600 * 1000).toISOString().slice(0, 10);
  }
}

function extractIdEpochMs(id?: string | null): number | null {
  if (!id) return null;
  const match = String(id).match(/^(?:med|bat|stx|log)-(\d{13})(?:\b|-)/);
  if (!match) return null;
  const ms = Number(match[1]);
  if (!Number.isFinite(ms) || ms < 1500000000000 || ms > 4000000000000) return null;
  return ms;
}

function isPurchaseRecordInvalidOrReturned(purchase: Purchase): boolean {
  const anyPurchase = purchase as Purchase & {
    status?: string;
    isCancelled?: boolean;
    isDeleted?: boolean;
    isReturned?: boolean;
  };
  if (anyPurchase.isCancelled || anyPurchase.isDeleted || anyPurchase.isReturned) {
    return true;
  }
  const status = String(anyPurchase.status || '').trim().toLowerCase();
  return CANCELLED_OR_RETURNED_STATUSES.has(status);
}

function computeValidItemValues(item: PurchaseItem): {
  quantity: number;
  returnedQuantity: number;
  unitPurchasePrice: number;
  totalPurchaseAmount: number;
} | null {
  const anyItem = item as PurchaseItem & {
    status?: string;
    isCancelled?: boolean;
    isReturned?: boolean;
    returnedQuantity?: number;
    returnedQty?: number;
    totalCost?: number;
  };

  if (anyItem.isCancelled || anyItem.isReturned) return null;
  const itemStatus = String(anyItem.status || '').trim().toLowerCase();
  if (CANCELLED_OR_RETURNED_STATUSES.has(itemStatus)) return null;

  const rawQty = Number(anyItem.quantity || 0);
  if (!Number.isFinite(rawQty) || rawQty <= 0) return null;

  const returnedQty = Math.max(0, Number(anyItem.returnedQuantity ?? anyItem.returnedQty ?? 0));
  const safeReturned = Number.isFinite(returnedQty) ? returnedQty : 0;
  const netQty = Number((rawQty - safeReturned).toFixed(4));
  if (netQty <= 0) return null;

  const unitCost = Math.max(0, Number(anyItem.purchasePrice || 0));
  const safeUnitCost = Number.isFinite(unitCost) ? unitCost : 0;

  const rawCandidateTotal = anyItem.totalCost ?? anyItem.total;
  const parsedCandidateTotal = Number(rawCandidateTotal);
  const hasExplicitLineTotal =
    rawCandidateTotal !== undefined &&
    rawCandidateTotal !== null &&
    String(rawCandidateTotal) !== '' &&
    Number.isFinite(parsedCandidateTotal) &&
    parsedCandidateTotal >= 0;

  const fullLineTotal = hasExplicitLineTotal
    ? parsedCandidateTotal
    : Number((rawQty * safeUnitCost).toFixed(2));

  const netLineTotal =
    netQty < rawQty
      ? Number(((fullLineTotal * netQty) / rawQty).toFixed(2))
      : Number(fullLineTotal.toFixed(2));

  return {
    quantity: netQty,
    returnedQuantity: safeReturned,
    unitPurchasePrice: safeUnitCost,
    totalPurchaseAmount: netLineTotal,
  };
}

interface ParsedCreatedUpdatedLog {
  kind: 'created' | 'updated';
  ts: number;
  dateStr: string;
  qty: number;
}

interface ParsedInwardLog {
  medId: string;
  batchId?: string;
  batchNumber?: string;
  addedQty: number;
  previousQuantity?: number;
  totalQuantity?: number;
  purchasePrice?: number;
  receivedDate?: string;
  ts: number;
  dateStr: string;
}

interface ReconstructedSlice {
  kind: 'initial_stock' | 'restock';
  dateStr: string;
  sortTs: number;
  quantity: number;
  unitCost: number;
  batchNumber: string;
}

/**
 * Computes accurate per-medicine purchase totals and date-wise transaction history from:
 * 1) Recorded purchase invoice records (`purchases`), excluding cancelled/returned purchases, AND
 * 2) Existing medicine batch stock & date-wise restock reconstruction using `stockTransactions`,
 *    `auditLogs`, and `medicines[].batches[]`, ensuring POs and batches are NEVER double-counted.
 */
export function computeMedicinePurchaseSummaryMap(
  purchases: Purchase[],
  options?: {
    storeId?: string | null;
    medicines?: Medicine[];
    stockTransactions?: StockTransaction[];
    auditLogs?: AuditLog[];
    sales?: Sale[];
    saleReturns?: SaleReturn[];
    adjustments?: StockAdjustment[];
  }
): Record<string, MedicinePurchaseSummary> {
  const map: Record<string, MedicinePurchaseSummary> = {};
  const txSets: Record<string, Set<string>> = {};
  const seenPurchaseIds = new Set<string>();

  const poQtyByMedBatch: Record<string, Record<string, number>> = {};
  const earliestPoDateByMedBatch: Record<string, Record<string, string>> = {};

  const targetStoreScope = options?.storeId
    ? normalizePurchaseStoreScope(options.storeId)
    : null;

  const ensureMedicineEntry = (medId: string): MedicinePurchaseSummary => {
    if (!map[medId]) {
      map[medId] = {
        medicineId: medId,
        totalPurchasedQty: 0,
        totalPurchaseAmount: 0,
        transactionCount: 0,
        history: [],
      };
      txSets[medId] = new Set<string>();
    }
    return map[medId];
  };

  const trackBatchCoverage = (
    medId: string,
    batchKey: string,
    qty: number,
    purchaseDate: string
  ) => {
    if (!batchKey || qty <= 0) return;
    if (!poQtyByMedBatch[medId]) poQtyByMedBatch[medId] = {};
    poQtyByMedBatch[medId][batchKey] = Number(
      ((poQtyByMedBatch[medId][batchKey] || 0) + qty).toFixed(4)
    );
    if (purchaseDate) {
      if (!earliestPoDateByMedBatch[medId]) earliestPoDateByMedBatch[medId] = {};
      const prev = earliestPoDateByMedBatch[medId][batchKey];
      if (!prev || purchaseDate < prev) {
        earliestPoDateByMedBatch[medId][batchKey] = purchaseDate;
      }
    }
  };

  // 1. Process Purchase Orders
  (purchases || []).forEach(purchase => {
    if (!purchase || !purchase.id || purchase.invoiceOnly) return;

    if (seenPurchaseIds.has(purchase.id)) return;
    seenPurchaseIds.add(purchase.id);

    if (targetStoreScope) {
      const purchaseScope = normalizePurchaseStoreScope(purchase.storeId);
      if (purchaseScope !== targetStoreScope) return;
    }

    const items = Array.isArray(purchase.items) ? purchase.items : [];
    const purchaseInvalid = isPurchaseRecordInvalidOrReturned(purchase);
    const pDate = String(purchase.purchaseDate || '');

    if (purchaseInvalid) {
      items.forEach(item => {
        if (!item || !item.medicineId) return;
        const medId = String(item.medicineId);
        const rawQty = Math.max(0, Number(item.quantity || 0));
        trackBatchCoverage(medId, normalizeBatchKey(item.batchNumber), rawQty, pDate);
      });
      return;
    }

    const invoiceDisplay =
      purchase.invoiceNumber &&
      String(purchase.invoiceNumber).trim() !== '' &&
      purchase.invoiceNumber !== 'N/A'
        ? String(purchase.invoiceNumber).trim()
        : String(purchase.purchaseNumber || purchase.id);

    items.forEach((item, idx) => {
      if (!item || !item.medicineId) return;
      const medId = String(item.medicineId);
      const batchKey = normalizeBatchKey(item.batchNumber);
      const rawQty = Math.max(0, Number(item.quantity || 0));

      const anyItem = item as PurchaseItem & {
        status?: string;
        isCancelled?: boolean;
        isReturned?: boolean;
      };
      const itemStatus = String(anyItem.status || '').trim().toLowerCase();
      if (
        anyItem.isCancelled ||
        anyItem.isReturned ||
        CANCELLED_OR_RETURNED_STATUSES.has(itemStatus)
      ) {
        trackBatchCoverage(medId, batchKey, rawQty, pDate);
        return;
      }

      const computed = computeValidItemValues(item);
      if (!computed) {
        trackBatchCoverage(medId, batchKey, rawQty, pDate);
        return;
      }

      trackBatchCoverage(medId, batchKey, rawQty, pDate);

      ensureMedicineEntry(medId);

      map[medId].totalPurchasedQty = Number(
        (map[medId].totalPurchasedQty + computed.quantity).toFixed(4)
      );
      map[medId].totalPurchaseAmount = Number(
        (map[medId].totalPurchaseAmount + computed.totalPurchaseAmount).toFixed(2)
      );
      txSets[medId].add(purchase.id);

      map[medId].history.push({
        key: `${purchase.id}-${idx}-${item.batchNumber || 'batch'}`,
        source: 'purchase_order',
        entryType: 'purchase_order',
        purchaseId: purchase.id,
        purchaseNumber: String(purchase.purchaseNumber || purchase.id),
        purchaseDate: pDate,
        invoiceNumber: invoiceDisplay,
        supplierId: String(purchase.supplierId || ''),
        supplierName: String(purchase.supplierName || 'Supplier'),
        batchNumber: String(item.batchNumber || ''),
        quantity: computed.quantity,
        unitPurchasePrice: computed.unitPurchasePrice,
        totalPurchaseAmount: computed.totalPurchaseAmount,
        paymentStatus: purchase.paymentStatus || 'Paid',
      });
    });
  });

  // Pre-index stockTransactions & auditLogs for fast O(N) medicine-wise lookup
  const allMedicines = options?.medicines || [];
  const nameCountMap: Record<string, number> = {};
  allMedicines.forEach(m => {
    if (!m || !m.name) return;
    if (targetStoreScope) {
      const mScope = normalizePurchaseStoreScope(m.storeId);
      if (mScope !== targetStoreScope) return;
    }
    const key = String(m.name).trim().toLowerCase();
    nameCountMap[key] = (nameCountMap[key] || 0) + 1;
  });

  const stxByMedId: Record<
    string,
    Array<{ stx: StockTransaction; ts: number; dateStr: string }>
  > = {};
  const seenStxIds = new Set<string>();
  (options?.stockTransactions || []).forEach(stx => {
    if (!stx || !stx.id || !stx.medicineId) return;
    if (seenStxIds.has(stx.id)) return;
    seenStxIds.add(stx.id);
    if (targetStoreScope && stx.storeId) {
      if (normalizePurchaseStoreScope(stx.storeId) !== targetStoreScope) return;
    }
    const ts = parseTimestampMs(stx.timestamp) ?? extractIdEpochMs(stx.id);
    if (ts === null) return;
    const medId = String(stx.medicineId);
    if (!stxByMedId[medId]) stxByMedId[medId] = [];
    stxByMedId[medId].push({
      stx,
      ts,
      dateStr: toStoreDateStr(ts),
    });
  });
  Object.keys(stxByMedId).forEach(medId => {
    stxByMedId[medId].sort((a, b) => {
      if (a.ts !== b.ts) return a.ts - b.ts;
      return String(a.stx.id).localeCompare(String(b.stx.id));
    });
  });

  const logsByNameLower: Record<string, ParsedCreatedUpdatedLog[]> = {};
  const inwardLogsByMedId: Record<string, ParsedInwardLog[]> = {};
  const seenLogIds = new Set<string>();

  (options?.auditLogs || []).forEach(log => {
    if (!log || !log.id) return;
    if (seenLogIds.has(log.id)) return;
    seenLogIds.add(log.id);

    const ts = parseTimestampMs(log.timestamp) ?? extractIdEpochMs(log.id);
    if (ts === null) return;
    const dateStr = toStoreDateStr(ts);
    const action = String(log.action || '');
    const desc = String(log.description || '');

    if (action === 'INWARD_STOCK_ADDED' || action === 'STOCK_ADDED') {
      const det = log.details as Record<string, any> | undefined;
      const medId = det?.medId ? String(det.medId) : '';
      const addedQty = Number(det?.addedQty || 0);
      if (medId && Number.isFinite(addedQty) && addedQty > 0) {
        if (!inwardLogsByMedId[medId]) inwardLogsByMedId[medId] = [];
        inwardLogsByMedId[medId].push({
          medId,
          batchId: det?.batchId ? String(det.batchId) : undefined,
          batchNumber: det?.batchNumber ? String(det.batchNumber) : undefined,
          addedQty,
          previousQuantity:
            det?.previousQuantity !== undefined ? Number(det.previousQuantity) : undefined,
          totalQuantity:
            det?.totalQuantity !== undefined ? Number(det.totalQuantity) : undefined,
          purchasePrice:
            det?.purchasePrice !== undefined ? Number(det.purchasePrice) : undefined,
          receivedDate: det?.receivedDate ? String(det.receivedDate) : undefined,
          ts,
          dateStr,
        });
      }
      return;
    }

    if (action === 'MEDICINE_CREATED') {
      const m = desc.match(/^Saved medicine (.+?) \(Qty: ([0-9.]+)\)$/);
      if (m) {
        const nameLower = m[1].trim().toLowerCase();
        const qty = Number(m[2]);
        if (Number.isFinite(qty)) {
          if (!logsByNameLower[nameLower]) logsByNameLower[nameLower] = [];
          logsByNameLower[nameLower].push({ kind: 'created', ts, dateStr, qty });
        }
      }
      return;
    }

    if (action === 'MEDICINE_UPDATED') {
      const m = desc.match(/^Updated medicine (.+?) \(Stock: ([0-9.]+)\)$/);
      if (m) {
        const nameLower = m[1].trim().toLowerCase();
        const qty = Number(m[2]);
        if (Number.isFinite(qty)) {
          if (!logsByNameLower[nameLower]) logsByNameLower[nameLower] = [];
          logsByNameLower[nameLower].push({ kind: 'updated', ts, dateStr, qty });
        }
      }
    }
  });

  Object.keys(logsByNameLower).forEach(k => {
    logsByNameLower[k].sort((a, b) => a.ts - b.ts);
  });
  Object.keys(inwardLogsByMedId).forEach(k => {
    inwardLogsByMedId[k].sort((a, b) => a.ts - b.ts);
  });

  // 2. Reconcile Existing Medicine Inventory Batches & Reconstruct Date-Wise Restocks
  allMedicines.forEach(med => {
    if (!med || !med.id) return;

    if (targetStoreScope) {
      const medScope = normalizePurchaseStoreScope(med.storeId);
      if (medScope !== targetStoreScope) return;
    }

    const medId = String(med.id);
    const medNameLower = String(med.name || '').trim().toLowerCase();
    const isUniqueName = (nameCountMap[medNameLower] || 0) <= 1;
    const medCreatedTs = extractIdEpochMs(medId);
    const medStxAll = stxByMedId[medId] || [];
    const medInwardLogs = inwardLogsByMedId[medId] || [];
    const rawNameLogs = logsByNameLower[medNameLower] || [];
    const medNameLogs =
      medCreatedTs !== null
        ? rawNameLogs.filter(l => l.ts >= medCreatedTs - 120_000)
        : rawNameLogs;
    const createdLogs = medNameLogs.filter(l => l.kind === 'created');
    const updatedLogs = medNameLogs.filter(l => l.kind === 'updated');

    const batches = Array.isArray(med.batches) ? med.batches : [];
    const consumedPoByBatch: Record<string, number> = { ...(poQtyByMedBatch[medId] || {}) };

    if (batches.length > 0) {
      // Map each stockTransaction of this medicine to its corresponding batch
      const stxByBatchIdx: Record<number, typeof medStxAll> = {};
      if (batches.length === 1) {
        stxByBatchIdx[0] = medStxAll;
      } else {
        medStxAll.forEach(item => {
          let matchedIdx = batches.findIndex(
            b => b && item.stx.batchId && String(b.id) === String(item.stx.batchId)
          );
          if (matchedIdx < 0 && item.stx.batchNumber) {
            const targetBKey = normalizeBatchKey(item.stx.batchNumber);
            matchedIdx = batches.findIndex(
              b => b && normalizeBatchKey(b.batchNumber) === targetBKey
            );
          }
          if (matchedIdx < 0) matchedIdx = 0;
          if (!stxByBatchIdx[matchedIdx]) stxByBatchIdx[matchedIdx] = [];
          stxByBatchIdx[matchedIdx].push(item);
        });
      }

      batches.forEach((batch, bIdx) => {
        if (!batch) return;
        const initQtyRaw = Number(batch.initialQuantity ?? 0);
        const curQtyRaw = Number(batch.quantity ?? 0);
        const batchInitialQty =
          Number.isFinite(initQtyRaw) && initQtyRaw > 0
            ? initQtyRaw
            : Number.isFinite(curQtyRaw) && curQtyRaw > 0
            ? curQtyRaw
            : 0;

        if (batchInitialQty <= 0) return;

        const batchKey = normalizeBatchKey(batch.batchNumber);
        const poCovered = batchKey ? consumedPoByBatch[batchKey] || 0 : 0;
        const earliestPoDate = batchKey ? earliestPoDateByMedBatch[medId]?.[batchKey] : undefined;
        const batchReceivedDate = String(batch.receivedDate || batch.mfgDate || '').trim();

        let extraBatchQty = batchInitialQty;
        if (poCovered > 0) {
          if (earliestPoDate && batchReceivedDate && batchReceivedDate < earliestPoDate) {
            extraBatchQty = batchInitialQty;
          } else {
            extraBatchQty = Number(Math.max(0, batchInitialQty - poCovered).toFixed(4));
            if (batchKey) {
              consumedPoByBatch[batchKey] = Number(
                Math.max(0, poCovered - batchInitialQty).toFixed(4)
              );
            }
          }
        }

        if (extraBatchQty <= 0) return;

        const batchCost = Number(batch.purchasePrice ?? 0);
        const fallbackCost = Number(med.fixedPurchasePrice ?? 0);
        const unitCost =
          Number.isFinite(batchCost) && batchCost > 0
            ? batchCost
            : Number.isFinite(fallbackCost) && fallbackCost > 0
            ? fallbackCost
            : 0;

        const batchSupplier =
          (batch.supplierName && String(batch.supplierName).trim()) ||
          (med.manufacturer &&
          String(med.manufacturer).trim() !== '' &&
          String(med.manufacturer).trim() !== 'Standard Pharma'
            ? `${String(med.manufacturer).trim()} (Direct Stock)`
            : 'Direct Inventory Stock');

        const batchStx = stxByBatchIdx[bIdx] || [];
        const batchNumberStr = String(batch.batchNumber || '');
        const isSingleBatch = batches.length === 1;
        const batchCurQty = Math.max(0, Number.isFinite(curQtyRaw) ? curQtyRaw : 0);
        const batchCreatedTs = extractIdEpochMs(batch.id) ?? medCreatedTs;

        // Filter inwardLogs relevant to this batch
        const batchInwardLogs = isSingleBatch
          ? medInwardLogs
          : medInwardLogs.filter(
              il => !il.batchId || String(il.batchId) === String(batch.id)
            );

        const slices: ReconstructedSlice[] = [];

        const resolveFallbackRestockDate = (
          pts: number | null,
          cts: number | null
        ): string => {
          const prevDate = pts !== null ? toStoreDateStr(pts) : null;
          const curDate = cts !== null ? toStoreDateStr(cts) : null;
          if (batchReceivedDate) {
            const gePrev = !prevDate || batchReceivedDate >= prevDate;
            const leCur = !curDate || batchReceivedDate <= curDate;
            if (gePrev && leCur) return batchReceivedDate;
          }
          if (curDate) return curDate;
          if (batchReceivedDate) return batchReceivedDate;
          return '-';
        };

        const emitRestocksInInterval = (
          pts: number | null,
          cts: number | null,
          startQty: number,
          targetQty: number
        ) => {
          let cur = startQty;
          if (targetQty <= cur + 0.001) return;

          const minTs = pts !== null ? pts - 60_000 : -Infinity;
          const maxTs = cts !== null ? cts + 60_000 : Infinity;

          // Priority 1: Explicit INWARD_STOCK_ADDED / STOCK_ADDED logs (carry exact addedQty & cost)
          const inwardCands = batchInwardLogs.filter(
            il => il.ts > minTs && il.ts <= maxTs && il.addedQty > 0
          );

          if (inwardCands.length > 0) {
            for (const il of inwardCands) {
              if (cur >= targetQty - 0.001) break;
              const take = Number(Math.min(il.addedQty, targetQty - cur).toFixed(4));
              if (take > 0.001) {
                slices.push({
                  kind: 'restock',
                  dateStr: il.receivedDate || il.dateStr,
                  sortTs: il.ts,
                  quantity: take,
                  unitCost:
                    il.purchasePrice !== undefined && Number.isFinite(il.purchasePrice)
                      ? il.purchasePrice
                      : unitCost,
                  batchNumber: il.batchNumber || batchNumberStr,
                });
                cur = Number((cur + take).toFixed(4));
              }
            }
            if (targetQty - cur <= 0.001) return;
          }

          // Priority 2: MEDICINE_UPDATED (Stock: S) audit logs from SQLite/server (single-batch exact stock)
          if (isSingleBatch) {
            const updCands = updatedLogs.filter(
              ul => ul.ts > minTs && ul.ts <= maxTs && ul.qty > cur + 0.001 && ul.qty <= targetQty + 0.001
            );

            if (updCands.length > 0) {
              if (isUniqueName) {
                // Walk monotonically increasing stock checkpoints up to targetQty
                for (const ul of updCands) {
                  if (ul.qty > cur + 0.001 && ul.qty <= targetQty + 0.001) {
                    const step = Number((ul.qty - cur).toFixed(4));
                    if (step > 0.001) {
                      slices.push({
                        kind: 'restock',
                        dateStr: ul.dateStr,
                        sortTs: ul.ts,
                        quantity: step,
                        unitCost,
                        batchNumber: batchNumberStr,
                      });
                      cur = ul.qty;
                    }
                  }
                }
              } else {
                // For duplicate-named medicines, only trust checkpoints whose Stock matches targetQty exactly
                const exactTarget = updCands.filter(ul => Math.abs(ul.qty - targetQty) < 0.01);
                if (exactTarget.length > 0) {
                  const chosen = exactTarget[exactTarget.length - 1];
                  const step = Number((targetQty - cur).toFixed(4));
                  if (step > 0.001) {
                    slices.push({
                      kind: 'restock',
                      dateStr: chosen.dateStr,
                      sortTs: chosen.ts,
                      quantity: step,
                      unitCost,
                      batchNumber: batchNumberStr,
                    });
                    cur = targetQty;
                  }
                }
              }
            }
          }

          // Remainder fallback (when audit log was purged or restock preceded log capture)
          const rem = Number((targetQty - cur).toFixed(4));
          if (rem > 0.001) {
            const fDate = resolveFallbackRestockDate(pts, cts);
            slices.push({
              kind: 'restock',
              dateStr: fDate,
              sortTs: cts ?? parseTimestampMs(fDate) ?? batchCreatedTs ?? 0,
              quantity: rem,
              unitCost,
              batchNumber: batchNumberStr,
            });
          }
        };

        const resolveInitialDate = (firstStxTs: number, firstQty: number): string => {
          const firstStxDate = toStoreDateStr(firstStxTs);
          const createdBefore = createdLogs.filter(cl => cl.ts <= firstStxTs + 120_000);
          if (createdBefore.length > 0) {
            const exactC = createdBefore.filter(cl => Math.abs(cl.qty - firstQty) < 0.01);
            if (exactC.length > 0) return exactC[0].dateStr;
            if (isUniqueName) return createdBefore[0].dateStr;
          }

          if (isSingleBatch) {
            const updatedExactBefore = updatedLogs.filter(
              ul => ul.ts <= firstStxTs + 120_000 && Math.abs(ul.qty - firstQty) < 0.01
            );
            if (updatedExactBefore.length > 0) {
              return updatedExactBefore[0].dateStr;
            }
          }

          if (batchReceivedDate && batchReceivedDate <= firstStxDate) {
            return batchReceivedDate;
          }
          return firstStxDate;
        };

        let running: number | null = null;
        let prevTs: number | null = null;

        for (const item of batchStx) {
          const { stx, ts, dateStr } = item;
          const pq = stx.previousQuantity;
          const nq = stx.newQuantity;
          const chg = Number(stx.quantityChange || 0);

          if (stx.type === 'restock') {
            if (running === null) {
              const initQty =
                pq !== undefined && Number.isFinite(pq) && pq > 0 ? pq : 0;
              if (initQty > 0) {
                const initDate = resolveInitialDate(ts, initQty);
                slices.push({
                  kind: 'initial_stock',
                  dateStr: initDate,
                  sortTs: parseTimestampMs(initDate) ?? batchCreatedTs ?? ts - 1,
                  quantity: initQty,
                  unitCost,
                  batchNumber: batchNumberStr,
                });
              }
              running = initQty;
            } else if (pq !== undefined && Number.isFinite(pq) && pq > running + 0.001) {
              emitRestocksInInterval(prevTs, ts, running, pq);
              running = pq;
            }

            if (chg > 0) {
              slices.push({
                kind: 'restock',
                dateStr,
                sortTs: ts,
                quantity: chg,
                unitCost:
                  stx.purchasePrice !== undefined && Number.isFinite(stx.purchasePrice)
                    ? stx.purchasePrice
                    : unitCost,
                batchNumber: stx.batchNumber || batchNumberStr,
              });
              running =
                nq !== undefined && Number.isFinite(nq)
                  ? nq
                  : Number((running + chg).toFixed(4));
            }
            prevTs = ts;
            continue;
          }

          if (pq !== undefined && Number.isFinite(pq)) {
            if (running === null) {
              const initDate = resolveInitialDate(ts, pq);
              slices.push({
                kind: 'initial_stock',
                dateStr: initDate,
                sortTs: parseTimestampMs(initDate) ?? batchCreatedTs ?? ts - 1,
                quantity: pq,
                unitCost,
                batchNumber: batchNumberStr,
              });
              running = pq;
            } else if (pq > running + 0.001) {
              emitRestocksInInterval(prevTs, ts, running, pq);
              running = pq;
            }
          }

          if (nq !== undefined && Number.isFinite(nq)) {
            running = nq;
          } else if (running !== null) {
            running = Number((running + chg).toFixed(4));
          }
          prevTs = ts;
        }

        if (running === null) {
          // No stockTransactions yet: check if createdLog + subsequent restocks exist (e.g. restocked before any sale)
          const explicitInwardSum = Number(
            batchInwardLogs.reduce((s, il) => s + il.addedQty, 0).toFixed(4)
          );
          if (
            batchInwardLogs.length > 0 &&
            explicitInwardSum < extraBatchQty - 0.001
          ) {
            const initialAmt = Number((extraBatchQty - explicitInwardSum).toFixed(4));
            const firstInwardTs = batchInwardLogs[0].ts;
            const createdMatch = createdLogs.find(
              cl => cl.ts <= firstInwardTs + 60_000 && Math.abs(cl.qty - initialAmt) < 0.01
            );
            const initDate =
              createdMatch?.dateStr ||
              (batchCreatedTs ? toStoreDateStr(batchCreatedTs) : '') ||
              (batchReceivedDate && batchReceivedDate <= batchInwardLogs[0].dateStr
                ? batchReceivedDate
                : batchInwardLogs[0].dateStr);

            slices.push({
              kind: 'initial_stock',
              dateStr: initDate,
              sortTs: createdMatch?.ts ?? batchCreatedTs ?? firstInwardTs - 1,
              quantity: initialAmt,
              unitCost,
              batchNumber: batchNumberStr,
            });
            for (const il of batchInwardLogs) {
              slices.push({
                kind: 'restock',
                dateStr: il.receivedDate || il.dateStr,
                sortTs: il.ts,
                quantity: il.addedQty,
                unitCost:
                  il.purchasePrice !== undefined && Number.isFinite(il.purchasePrice)
                    ? il.purchasePrice
                    : unitCost,
                batchNumber: il.batchNumber || batchNumberStr,
              });
            }
          } else if (isSingleBatch && createdLogs.length > 0) {
            const firstCl = createdLogs[0];
            if (
              firstCl.qty > 0 &&
              firstCl.qty < extraBatchQty - 0.001 &&
              Math.abs(batchCurQty - extraBatchQty) < 0.01
            ) {
              const postCreatedUpd = updatedLogs.filter(
                ul => ul.ts >= firstCl.ts - 60_000 && ul.qty > firstCl.qty + 0.001 && ul.qty <= extraBatchQty + 0.001
              );
              const hasFinalExact = postCreatedUpd.some(
                ul => Math.abs(ul.qty - extraBatchQty) < 0.01
              );
              if (hasFinalExact) {
                slices.push({
                  kind: 'initial_stock',
                  dateStr: firstCl.dateStr,
                  sortTs: firstCl.ts,
                  quantity: firstCl.qty,
                  unitCost,
                  batchNumber: batchNumberStr,
                });
                emitRestocksInInterval(firstCl.ts, null, firstCl.qty, extraBatchQty);
              }
            }
          }

          if (slices.length === 0) {
            const fallbackCreatedDate =
              (createdLogs.find(cl => Math.abs(cl.qty - extraBatchQty) < 0.01)?.dateStr) ||
              (isUniqueName ? createdLogs[0]?.dateStr : undefined) ||
              batchReceivedDate ||
              (batchCreatedTs ? toStoreDateStr(batchCreatedTs) : '') ||
              '-';
            slices.push({
              kind: 'initial_stock',
              dateStr: fallbackCreatedDate,
              sortTs: parseTimestampMs(fallbackCreatedDate) ?? batchCreatedTs ?? 0,
              quantity: extraBatchQty,
              unitCost,
              batchNumber: batchNumberStr,
            });
          }
        } else if (batchCurQty > running + 0.001) {
          // Post-last-sale restock(s) up to curBatchQty
          emitRestocksInInterval(prevTs, null, running, batchCurQty);
        }

        // Strict reconciliation: guarantee reconstructed sum === extraBatchQty (never differs from batch initialQuantity - PO)
        let reconstructedSum = Number(
          slices.reduce((sum, sl) => sum + sl.quantity, 0).toFixed(4)
        );
        if (reconstructedSum > extraBatchQty + 0.001) {
          let excess = Number((reconstructedSum - extraBatchQty).toFixed(4));
          for (let i = slices.length - 1; i >= 0 && excess > 0.001; i--) {
            if (slices[i].quantity <= excess + 0.001) {
              excess = Number((excess - slices[i].quantity).toFixed(4));
              slices[i].quantity = 0;
            } else {
              slices[i].quantity = Number((slices[i].quantity - excess).toFixed(4));
              excess = 0;
            }
          }
        } else if (reconstructedSum < extraBatchQty - 0.001) {
          const missing = Number((extraBatchQty - reconstructedSum).toFixed(4));
          slices.push({
            kind: slices.length === 0 ? 'initial_stock' : 'restock',
            dateStr: batchReceivedDate || '-',
            sortTs: parseTimestampMs(batchReceivedDate) ?? batchCreatedTs ?? 0,
            quantity: missing,
            unitCost,
            batchNumber: batchNumberStr,
          });
        }

        const finalSlices = slices.filter(sl => sl.quantity > 0.001);
        ensureMedicineEntry(medId);

        finalSlices.forEach((sl, sIdx) => {
          const lineTotal = Number((sl.quantity * sl.unitCost).toFixed(2));
          const entryId = `batch-${medId}-${batch.id || bIdx}-${sl.kind}-${sIdx}`;
          const isRestock = sl.kind === 'restock';

          map[medId].totalPurchasedQty = Number(
            (map[medId].totalPurchasedQty + sl.quantity).toFixed(4)
          );
          map[medId].totalPurchaseAmount = Number(
            (map[medId].totalPurchaseAmount + lineTotal).toFixed(2)
          );
          txSets[medId].add(entryId);

          map[medId].history.push({
            key: entryId,
            source: isRestock ? 'inventory_restock' : 'inventory_batch',
            entryType: isRestock ? 'restock' : 'initial_stock',
            purchaseId: entryId,
            purchaseNumber: sl.batchNumber
              ? `Batch ${sl.batchNumber}`
              : isRestock
              ? 'Restock'
              : 'Opening Stock',
            purchaseDate: sl.dateStr || '-',
            invoiceNumber: isRestock ? 'Restock Entry' : 'Direct Stock Entry',
            supplierId: String(batch.supplierId || ''),
            supplierName: batchSupplier,
            batchNumber: sl.batchNumber,
            quantity: sl.quantity,
            unitPurchasePrice: sl.unitCost,
            totalPurchaseAmount: lineTotal,
            paymentStatus: 'Recorded',
          });
        });
      });
    } else if (Number(med.totalQuantity || 0) > 0 && !map[medId]) {
      const qty = Number(med.totalQuantity || 0);
      const unitCost = Math.max(0, Number(med.fixedPurchasePrice || 0));
      const lineTotal = Number((qty * unitCost).toFixed(2));
      const entryId = `opening-${medId}`;

      const fallbackSummary = ensureMedicineEntry(medId);
      fallbackSummary.totalPurchasedQty = qty;
      fallbackSummary.totalPurchaseAmount = lineTotal;
      txSets[medId].add(entryId);
      fallbackSummary.history.push({
        key: entryId,
        source: 'inventory_batch',
        entryType: 'initial_stock',
        purchaseId: entryId,
        purchaseNumber: med.code || 'Opening Stock',
        purchaseDate: medCreatedTs ? toStoreDateStr(medCreatedTs) : '-',
        invoiceNumber: 'Direct Stock Entry',
        supplierId: '',
        supplierName:
          med.manufacturer && med.manufacturer !== 'Standard Pharma'
            ? med.manufacturer
            : 'Direct Inventory Stock',
        batchNumber: '',
        quantity: qty,
        unitPurchasePrice: unitCost,
        totalPurchaseAmount: lineTotal,
        paymentStatus: 'Recorded',
      });
    }
  });

  Object.keys(map).forEach(medId => {
    map[medId].transactionCount = txSets[medId]?.size || 0;
    map[medId].history.sort((a, b) => {
      const dateCmp = String(b.purchaseDate || '').localeCompare(String(a.purchaseDate || ''));
      if (dateCmp !== 0) return dateCmp;
      // On the same date, show restocks before initial stock, then newest key first
      const aRank = a.entryType === 'restock' ? 2 : a.entryType === 'purchase_order' ? 1 : 0;
      const bRank = b.entryType === 'restock' ? 2 : b.entryType === 'purchase_order' ? 1 : 0;
      if (bRank !== aRank) return bRank - aRank;
      return String(b.key || '').localeCompare(String(a.key || ''));
    });
  });

  return map;
}
