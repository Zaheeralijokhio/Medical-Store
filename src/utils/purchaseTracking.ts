/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Purchase, PurchaseItem } from '../types/pharmacy';

export interface MedicinePurchaseHistoryEntry {
  key: string;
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
  paymentStatus: Purchase['paymentStatus'];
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
  const netQty = Number((rawQty - (Number.isFinite(returnedQty) ? returnedQty : 0)).toFixed(4));
  if (netQty <= 0) return null;

  const unitCost = Math.max(0, Number(anyItem.purchasePrice || 0));
  const safeUnitCost = Number.isFinite(unitCost) ? unitCost : 0;

  // Prefer actual stored purchase line total (totalCost / total), falling back to quantity * unitCost.
  // Never uses retail selling price or current stock quantity.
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
    unitPurchasePrice: safeUnitCost,
    totalPurchaseAmount: netLineTotal,
  };
}

/**
 * Computes accurate per-medicine purchase totals and chronological transaction history
 * strictly from actual purchase transaction records.
 */
export function computeMedicinePurchaseSummaryMap(
  purchases: Purchase[],
  options?: {
    storeId?: string | null;
  }
): Record<string, MedicinePurchaseSummary> {
  const map: Record<string, MedicinePurchaseSummary> = {};
  const txSets: Record<string, Set<string>> = {};
  const seenPurchaseIds = new Set<string>();

  const targetStoreScope = options?.storeId
    ? normalizePurchaseStoreScope(options.storeId)
    : null;

  (purchases || []).forEach(purchase => {
    if (!purchase || !purchase.id) return;

    // Prevent duplicate purchase record double-counting
    if (seenPurchaseIds.has(purchase.id)) return;
    seenPurchaseIds.add(purchase.id);

    // Multi-store isolation
    if (targetStoreScope) {
      const purchaseScope = normalizePurchaseStoreScope(purchase.storeId);
      if (purchaseScope !== targetStoreScope) return;
    }

    // Exclude cancelled or fully returned purchases
    if (isPurchaseRecordInvalidOrReturned(purchase)) return;

    const items = Array.isArray(purchase.items) ? purchase.items : [];
    const invoiceDisplay =
      purchase.invoiceNumber && String(purchase.invoiceNumber).trim() !== '' && purchase.invoiceNumber !== 'N/A'
        ? String(purchase.invoiceNumber).trim()
        : String(purchase.purchaseNumber || purchase.id);

    items.forEach((item, idx) => {
      if (!item || !item.medicineId) return;
      const computed = computeValidItemValues(item);
      if (!computed) return;

      const medId = String(item.medicineId);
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

      map[medId].totalPurchasedQty = Number(
        (map[medId].totalPurchasedQty + computed.quantity).toFixed(4)
      );
      map[medId].totalPurchaseAmount = Number(
        (map[medId].totalPurchaseAmount + computed.totalPurchaseAmount).toFixed(2)
      );
      txSets[medId].add(purchase.id);

      map[medId].history.push({
        key: `${purchase.id}-${idx}-${item.batchNumber || 'batch'}`,
        purchaseId: purchase.id,
        purchaseNumber: String(purchase.purchaseNumber || purchase.id),
        purchaseDate: String(purchase.purchaseDate || ''),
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

  Object.keys(map).forEach(medId => {
    map[medId].transactionCount = txSets[medId]?.size || 0;
    map[medId].history.sort((a, b) => {
      const dateCmp = String(b.purchaseDate || '').localeCompare(String(a.purchaseDate || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b.purchaseNumber || '').localeCompare(String(a.purchaseNumber || ''));
    });
  });

  return map;
}
