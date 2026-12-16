/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BillPaymentStatus,
  Customer,
  DEFAULT_ADDITIONAL_CHARGE_OPTIONS,
  Medicine,
  MedicineBatch,
  PaymentMethod,
  PaymentRecord,
  PaymentSplit,
  Purchase,
  Sale,
  SaleAdditionalCharge,
  SaleReturn,
  StockStatusType,
} from '../types/pharmacy';

// Returns current store date in YYYY-MM-DD using Asia/Karachi timezone
export function getStoreTodayDateStr(): string {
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

// Formats number to PKR currency: Rs. 1,250.00
export function formatPKR(amount: number | undefined | null, includeDecimals = true): string {
  if (amount === undefined || amount === null || isNaN(amount)) return 'Rs. 0';
  return 'Rs. ' + amount.toLocaleString('en-PK', {
    minimumFractionDigits: includeDecimals ? 2 : 0,
    maximumFractionDigits: includeDecimals ? 2 : 0,
  });
}

// Calculates days remaining until an expiry date (negative if expired)
export function getDaysUntilExpiry(expiryDateStr: string): number {
  if (!expiryDateStr) return 9999;
  const expiry = new Date(expiryDateStr);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  expiry.setHours(0, 0, 0, 0);
  const diffTime = expiry.getTime() - today.getTime();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

// Checks if a date is strictly before today
export function isExpired(expiryDateStr: string): boolean {
  return getDaysUntilExpiry(expiryDateStr) < 0;
}

// Checks if a date expires within the threshold (e.g. 90 days) but is not yet expired
export function isNearExpiry(expiryDateStr: string, alertDays = 90): boolean {
  const days = getDaysUntilExpiry(expiryDateStr);
  return days >= 0 && days <= alertDays;
}

// Calculates composite stock status for a medicine
export function getMedicineStockStatus(
  medicine: Medicine,
  expiryAlertDays = 90
): {
  status: StockStatusType;
  label: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
} {
  // Check if all batches are expired or if active quantity is 0
  const activeBatches = (medicine.batches || []).filter(b => b.quantity > 0);
  const nonExpiredBatches = activeBatches.filter(b => !isExpired(b.expiryDate));
  const availableQty = nonExpiredBatches.reduce((acc, b) => acc + b.quantity, 0);

  // If any active batch is strictly expired
  const hasExpiredBatch = activeBatches.some(b => isExpired(b.expiryDate));
  const hasNearExpiryBatch = nonExpiredBatches.some(b => isNearExpiry(b.expiryDate, expiryAlertDays));

  if (availableQty === 0) {
    if (hasExpiredBatch) {
      return {
        status: 'expired',
        label: 'Expired',
        badgeBg: 'bg-gradient-to-r from-rose-800 to-red-950 text-white shadow-xs shadow-rose-900/25',
        badgeText: 'text-white font-bold',
        badgeBorder: 'border-rose-900/40',
      };
    }
    return {
      status: 'out_of_stock',
      label: 'Out of Stock',
      badgeBg: 'bg-gradient-to-r from-rose-500 to-red-600 text-white shadow-xs shadow-rose-500/25',
      badgeText: 'text-white font-bold',
      badgeBorder: 'border-rose-600/20',
    };
  }

  if (hasExpiredBatch) {
    return {
      status: 'expired',
      label: 'Has Expired Batch',
      badgeBg: 'bg-gradient-to-r from-rose-700 to-red-900 text-white shadow-xs shadow-rose-800/25',
      badgeText: 'text-white font-bold',
      badgeBorder: 'border-rose-800/30',
    };
  }

  if (hasNearExpiryBatch) {
    return {
      status: 'near_expiry',
      label: 'Near Expiry',
      badgeBg: 'bg-gradient-to-r from-amber-400 to-yellow-400 text-slate-950 shadow-xs shadow-amber-400/30',
      badgeText: 'text-slate-950 font-bold',
      badgeBorder: 'border-amber-500/40',
    };
  }

  if (availableQty <= medicine.minStockLevel) {
    return {
      status: 'low',
      label: 'Low Stock',
      badgeBg: 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-xs shadow-orange-500/25',
      badgeText: 'text-white font-bold',
      badgeBorder: 'border-orange-600/20',
    };
  }

  return {
    status: 'available',
    label: 'In Stock',
    badgeBg: 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-xs shadow-emerald-500/25',
    badgeText: 'text-white font-bold',
    badgeBorder: 'border-emerald-600/20',
  };
}

// FEFO (First Expiry, First Out) batch selector
// Automatically sorts available batches with earliest expiry first and skips expired batches!
export function getFefoBatches(medicine: Medicine): MedicineBatch[] {
  return [...(medicine.batches || [])]
    .filter(b => b.quantity > 0 && !isExpired(b.expiryDate))
    .sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());
}

// Auto-allocates items from FEFO batches for a given requested quantity
export function allocateFefoStock(
  medicine: Medicine,
  requestedQty: number
): {
  success: boolean;
  allocations: { batch: MedicineBatch; quantity: number }[];
  error?: string;
} {
  const fefoBatches = getFefoBatches(medicine);
  const totalAvailable = fefoBatches.reduce((sum, b) => sum + b.quantity, 0);

  if (requestedQty <= 0) {
    return { success: false, allocations: [], error: 'Requested quantity must be at least 1' };
  }

  if (requestedQty > totalAvailable) {
    return {
      success: false,
      allocations: [],
      error: `Insufficient non-expired stock for ${medicine.name}. Available: ${totalAvailable}, Requested: ${requestedQty}`,
    };
  }

  let remaining = requestedQty;
  const allocations: { batch: MedicineBatch; quantity: number }[] = [];

  for (const batch of fefoBatches) {
    if (remaining <= 0) break;
    const take = Math.min(batch.quantity, remaining);
    allocations.push({ batch, quantity: take });
    remaining -= take;
  }

  return { success: true, allocations };
}

// Formats timestamp nicely
export function formatDateTime(isoOrDateStr: string): string {
  if (!isoOrDateStr) return '';
  const date = new Date(isoOrDateStr);
  if (isNaN(date.getTime())) return isoOrDateStr;
  return date.toLocaleString('en-PK', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Generates next sequence number safely even if historical records were deleted
export function generateInvoiceNumber(salesOrCount: Sale[] | number): string {
  const year = new Date().getFullYear();
  const prefix = `INV-${year}-`;

  if (typeof salesOrCount === 'number') {
    const seq = (salesOrCount + 101).toString().padStart(5, '0');
    return `${prefix}${seq}`;
  }

  const list = Array.isArray(salesOrCount) ? salesOrCount : [];
  const existingSet = new Set<string>();
  let maxSeq = 0;

  for (const s of list) {
    if (!s || !s.invoiceNumber) continue;
    const inv = String(s.invoiceNumber).trim();
    existingSet.add(inv);
    if (inv.startsWith(prefix)) {
      const tail = Number.parseInt(inv.slice(prefix.length), 10);
      if (Number.isFinite(tail) && tail > maxSeq) {
        maxSeq = tail;
      }
    } else {
      const m = /^INV-\d+-(\d+)$/i.exec(inv);
      if (m) {
        const tail = Number.parseInt(m[1], 10);
        if (Number.isFinite(tail) && tail > maxSeq) {
          maxSeq = tail;
        }
      }
    }
  }

  let nextSeq = Math.max(maxSeq, list.length + 100) + 1;
  let candidate = `${prefix}${String(nextSeq).padStart(5, '0')}`;
  while (existingSet.has(candidate)) {
    nextSeq += 1;
    candidate = `${prefix}${String(nextSeq).padStart(5, '0')}`;
  }
  return candidate;
}

export function generatePurchaseNumber(purchasesOrCount: Purchase[] | number): string {
  const year = new Date().getFullYear();
  const prefix = `PO-${year}-`;

  if (typeof purchasesOrCount === 'number') {
    const seq = (purchasesOrCount + 51).toString().padStart(4, '0');
    return `${prefix}${seq}`;
  }

  const list = Array.isArray(purchasesOrCount) ? purchasesOrCount : [];
  const existingSet = new Set<string>();
  let maxSeq = 0;

  for (const p of list) {
    if (!p || !p.purchaseNumber) continue;
    const po = String(p.purchaseNumber).trim();
    existingSet.add(po);
    if (po.startsWith(prefix)) {
      const tail = Number.parseInt(po.slice(prefix.length), 10);
      if (Number.isFinite(tail) && tail > maxSeq) {
        maxSeq = tail;
      }
    } else {
      const m = /^PO-\d+-(\d+)$/i.exec(po);
      if (m) {
        const tail = Number.parseInt(m[1], 10);
        if (Number.isFinite(tail) && tail > maxSeq) {
          maxSeq = tail;
        }
      }
    }
  }

  let nextSeq = Math.max(maxSeq, list.length + 50) + 1;
  let candidate = `${prefix}${String(nextSeq).padStart(4, '0')}`;
  while (existingSet.has(candidate)) {
    nextSeq += 1;
    candidate = `${prefix}${String(nextSeq).padStart(4, '0')}`;
  }
  return candidate;
}

// Exports any array of objects to standard CSV
export function exportToCSV(filename: string, rows: Record<string, any>[]): void {
  if (!rows || !rows.length) return;
  const separator = ',';
  const keys = Object.keys(rows[0]);
  const csvContent =
    keys.join(separator) +
    '\n' +
    rows
      .map(row => {
        return keys
          .map(k => {
            let cell = row[k] === null || row[k] === undefined ? '' : row[k];
            cell = cell instanceof Date ? cell.toLocaleString() : cell.toString();
            cell = cell.replace(/"/g, '""');
            if (cell.search(/("|,|\n)/g) >= 0) cell = `"${cell}"`;
            return cell;
          })
          .join(separator);
      })
      .join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  if (link.download !== undefined) {
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `${filename}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

// Safely extract additional charges list from a Sale (backward-compatible)
export function getSaleAdditionalCharges(sale?: Sale | null): SaleAdditionalCharge[] {
  if (!sale || !Array.isArray(sale.additionalCharges)) return [];
  return sale.additionalCharges.filter(c => c && Number(c.amount || 0) > 0);
}

// Safely compute total additional charges for a Sale
export function getSaleAdditionalChargesTotal(sale?: Sale | null): number {
  if (!sale) return 0;
  const charges = getSaleAdditionalCharges(sale);
  if (charges.length > 0) {
    return Number(charges.reduce((sum, c) => sum + Number(c.amount || 0), 0).toFixed(2));
  }
  return Number(Number(sale.additionalChargesTotal || 0).toFixed(2));
}

// Safely compute medicine-only portion of a Sale's grandTotal so medicine + additional === grandTotal
export function getSaleMedicineRevenue(sale?: Sale | null): number {
  if (!sale) return 0;
  const grand = Number(sale.grandTotal || 0);
  const additional = getSaleAdditionalChargesTotal(sale);
  return Number(Math.max(0, grand - additional).toFixed(2));
}

export interface AdditionalChargeCategorySummary {
  name: string;
  isDefault: boolean;
  total: number;
  count: number;
  unpaid: number;
}

// Aggregate additional charges by category/custom name across a list of sales
export function aggregateAdditionalChargesByCategory(
  salesList: Sale[],
  includeZeroDefaults = true,
  collectedOnly = false
): {
  categories: AdditionalChargeCategorySummary[];
  totalAdditionalCharges: number;
  totalEntries: number;
  totalUnpaidAdditionalCharges: number;
} {
  const defaultLowerMap = new Map<string, string>();
  DEFAULT_ADDITIONAL_CHARGE_OPTIONS.forEach(opt => {
    defaultLowerMap.set(opt.toLowerCase(), opt);
  });

  const bucketMap = new Map<string, AdditionalChargeCategorySummary>();

  if (includeZeroDefaults) {
    DEFAULT_ADDITIONAL_CHARGE_OPTIONS.forEach(opt => {
      bucketMap.set(opt.toLowerCase(), {
        name: opt,
        isDefault: true,
        total: 0,
        count: 0,
        unpaid: 0,
      });
    });
  }

  let totalAdditionalCharges = 0;
  let totalEntries = 0;
  let totalUnpaidAdditionalCharges = 0;

  (salesList || []).forEach(sale => {
    if (!sale) return;
    const charges = getSaleAdditionalCharges(sale);
    if (charges.length === 0) return;

    const billedChargesTotal = getSaleAdditionalChargesTotal(sale);
    let collectedChargesTotal = billedChargesTotal;
    if (collectedOnly) {
      collectedChargesTotal = getSaleCollectedBreakdown(sale).chargesCollected;
    } else if (sale.status === 'returned') {
      return;
    }

    const validCharges = charges.filter(c => {
      const amt = Number(c.amount || 0);
      return Number.isFinite(amt) && amt > 0;
    });
    if (validCharges.length === 0) return;

    const sumValidRaw = validCharges.reduce((s, c) => s + Number(c.amount || 0), 0);
    const hasCollected = !collectedOnly || collectedChargesTotal > 0.005;
    const unpaidChargesTotal =
      collectedOnly && sale.status !== 'returned'
        ? Number(Math.max(0, billedChargesTotal - collectedChargesTotal).toFixed(2))
        : 0;
    const hasUnpaid = unpaidChargesTotal > 0.005;

    if (!hasCollected && !hasUnpaid) return;

    const ratio =
      collectedOnly && sumValidRaw > 0.005
        ? Math.min(1, collectedChargesTotal / sumValidRaw)
        : 1;
    const unpaidRatio =
      hasUnpaid && sumValidRaw > 0.005
        ? Math.min(1, unpaidChargesTotal / sumValidRaw)
        : 0;

    let runningCollected = 0;
    let runningUnpaid = 0;

    validCharges.forEach((charge, idx) => {
      const rawAmount = Number(charge.amount || 0);
      const isLast = idx === validCharges.length - 1;

      let amount = 0;
      if (hasCollected) {
        if (!collectedOnly || ratio >= 0.999999) {
          amount = Number(rawAmount.toFixed(2));
        } else if (isLast) {
          amount = Number(Math.max(0, collectedChargesTotal - runningCollected).toFixed(2));
        } else {
          amount = Number((rawAmount * ratio).toFixed(2));
        }
        runningCollected = Number((runningCollected + amount).toFixed(2));
      }

      let unpaidAmt = 0;
      if (hasUnpaid) {
        if (unpaidRatio >= 0.999999) {
          unpaidAmt = Number(rawAmount.toFixed(2));
        } else if (isLast) {
          unpaidAmt = Number(Math.max(0, unpaidChargesTotal - runningUnpaid).toFixed(2));
        } else {
          unpaidAmt = Number((rawAmount * unpaidRatio).toFixed(2));
        }
        runningUnpaid = Number((runningUnpaid + unpaidAmt).toFixed(2));
      }

      if (amount <= 0 && unpaidAmt <= 0) return;

      const rawName = String(charge.chargeName || charge.category || 'Other Charges').trim() || 'Other Charges';
      const key = rawName.toLowerCase();
      const canonicalDefault = defaultLowerMap.get(key);
      const displayName = canonicalDefault || rawName;
      const isDefault = Boolean(canonicalDefault);

      const existing = bucketMap.get(key);
      if (existing) {
        if (amount > 0) {
          existing.total = Number((existing.total + amount).toFixed(2));
          existing.count += 1;
        }
        if (unpaidAmt > 0) {
          existing.unpaid = Number((existing.unpaid + unpaidAmt).toFixed(2));
        }
      } else {
        bucketMap.set(key, {
          name: displayName,
          isDefault,
          total: amount,
          count: amount > 0 ? 1 : 0,
          unpaid: unpaidAmt,
        });
      }

      if (amount > 0) {
        totalAdditionalCharges = Number((totalAdditionalCharges + amount).toFixed(2));
        totalEntries += 1;
      }
      if (unpaidAmt > 0) {
        totalUnpaidAdditionalCharges = Number((totalUnpaidAdditionalCharges + unpaidAmt).toFixed(2));
      }
    });
  });

  // Preserve default category order first, followed by custom service names sorted by total desc
  const defaults: AdditionalChargeCategorySummary[] = [];
  const customs: AdditionalChargeCategorySummary[] = [];

  DEFAULT_ADDITIONAL_CHARGE_OPTIONS.forEach(opt => {
    const entry = bucketMap.get(opt.toLowerCase());
    if (entry && (includeZeroDefaults || entry.total > 0 || entry.unpaid > 0)) {
      defaults.push(entry);
    }
  });

  bucketMap.forEach(entry => {
    if (!entry.isDefault && (entry.total > 0 || entry.unpaid > 0)) {
      customs.push(entry);
    }
  });

  customs.sort((a, b) => b.total - a.total || b.unpaid - a.unpaid || a.name.localeCompare(b.name));

  return {
    categories: [...defaults, ...customs],
    totalAdditionalCharges,
    totalEntries,
    totalUnpaidAdditionalCharges,
  };
}

export interface EffectiveSaleReturn {
  returnRecord: SaleReturn;
  sale: Sale;
  returnDate: string;
  effectiveRefund: number;
  effectiveCashRefunded: number;
  effectiveCreditAdjusted: number;
  effectiveCogs: number;
}

// Compute effective per-return refund and COGS deductions capped by each invoice's net medicine revenue
// (prevents over-deduction from historical duplicate return clicks or discounts, and supports cross-day & partial returns)
export function getEffectiveSaleReturns(
  salesList: Sale[],
  saleReturnsList: SaleReturn[]
): EffectiveSaleReturn[] {
  const saleById = new Map<string, Sale>();
  const remainingRefundCap = new Map<string, number>();
  const remainingSaleCreditCap = new Map<string, number>();
  const remainingItemQty = new Map<string, number>();

  (salesList || []).forEach(sale => {
    if (!sale || !sale.id) return;
    saleById.set(sale.id, sale);
    remainingRefundCap.set(sale.id, getSaleMedicineRevenue(sale));
    const saleCreditCap = Math.max(
      0,
      Number(
        (
          Number(sale.grandTotal || 0) -
          getSaleAppliedPaid(sale) -
          getSaleRecoveredPaid(sale)
        ).toFixed(2)
      )
    );
    remainingSaleCreditCap.set(sale.id, saleCreditCap);
    (sale.items || []).forEach(item => {
      if (!item) return;
      const key = `${sale.id}::${item.medicineId}::${item.batchId || ''}`;
      remainingItemQty.set(key, (remainingItemQty.get(key) || 0) + Number(item.quantity || 0));
    });
  });

  // Process chronologically (oldest first) so the original return claims the invoice cap and duplicates resolve to 0
  const sortedReturns = [...(saleReturnsList || [])]
    .filter(r => r && r.saleId)
    .sort((a, b) => {
      const dateCmp = String(a.returnDate || '').localeCompare(String(b.returnDate || ''));
      if (dateCmp !== 0) return dateCmp;
      const timeCmp = String(a.returnTime || '').localeCompare(String(b.returnTime || ''));
      if (timeCmp !== 0) return timeCmp;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });

  const results: EffectiveSaleReturn[] = [];

  sortedReturns.forEach(ret => {
    const sale = saleById.get(ret.saleId);
    if (!sale) return;

    const cap = remainingRefundCap.get(ret.saleId) ?? 0;
    const rawRefund = Math.max(0, Number(ret.totalRefund || 0));
    const effectiveRefund = Number(Math.min(rawRefund, cap).toFixed(2));
    remainingRefundCap.set(ret.saleId, Number(Math.max(0, cap - effectiveRefund).toFixed(2)));

    let effectiveCogs = 0;
    if (effectiveRefund > 0) {
      (ret.items || []).forEach(rItem => {
        if (!rItem) return;
        const requestedQty = Math.max(0, Number(rItem.quantity || 0));
        if (requestedQty <= 0) return;

        const exactKey = `${sale.id}::${rItem.medicineId}::${rItem.batchId || ''}`;
        const availQty = remainingItemQty.get(exactKey) ?? 0;
        const effectiveQty = Math.min(requestedQty, availQty);
        if (effectiveQty > 0) {
          remainingItemQty.set(exactKey, Math.max(0, availQty - effectiveQty));
          const origItem =
            (sale.items || []).find(
              si => si && si.medicineId === rItem.medicineId && (!rItem.batchId || si.batchId === rItem.batchId)
            ) || (sale.items || []).find(si => si && si.medicineId === rItem.medicineId);
          effectiveCogs += effectiveQty * Number(origItem?.purchaseCost || 0);
        }
      });
    }

    const creditCap = remainingSaleCreditCap.get(ret.saleId) ?? 0;
    const hasExplicitSplit =
      ret.cashRefunded !== undefined || ret.creditAdjusted !== undefined;
    let effectiveCreditAdjusted = 0;
    let effectiveCashRefunded = effectiveRefund;
    if (effectiveRefund > 0) {
      if (hasExplicitSplit) {
        effectiveCreditAdjusted = Number(
          Math.min(effectiveRefund, creditCap, Math.max(0, Number(ret.creditAdjusted || 0))).toFixed(2)
        );
        effectiveCashRefunded = Number(
          Math.max(0, effectiveRefund - effectiveCreditAdjusted).toFixed(2)
        );
      } else if (creditCap > 0.005 || (sale.paymentMethod === 'Credit' && getSaleAppliedPaid(sale) <= 0.01)) {
        effectiveCreditAdjusted = Number(Math.min(effectiveRefund, creditCap).toFixed(2));
        effectiveCashRefunded = Number(
          Math.max(0, effectiveRefund - effectiveCreditAdjusted).toFixed(2)
        );
      }
      remainingSaleCreditCap.set(
        ret.saleId,
        Number(Math.max(0, creditCap - effectiveCreditAdjusted).toFixed(2))
      );
    }

    results.push({
      returnRecord: ret,
      sale,
      returnDate: String(ret.returnDate || '').slice(0, 10),
      effectiveRefund,
      effectiveCashRefunded,
      effectiveCreditAdjusted,
      effectiveCogs: Number(effectiveCogs.toFixed(2)),
    });
  });

  return results;
}

// Compute already-returned quantities per medicine+batch for a specific invoice
export function getSaleReturnedQtyMap(
  saleId: string,
  saleReturnsList: SaleReturn[]
): Map<string, number> {
  const map = new Map<string, number>();
  (saleReturnsList || []).forEach(ret => {
    if (!ret || ret.saleId !== saleId) return;
    (ret.items || []).forEach(item => {
      if (!item) return;
      const key = `${item.medicineId}::${item.batchId || ''}`;
      map.set(key, (map.get(key) || 0) + Math.max(0, Number(item.quantity || 0)));
    });
  });
  return map;
}

// =========================================================================
// CUSTOMER CREDIT, PARTIAL PAYMENT & LEDGER FINANCIAL HELPERS
// =========================================================================

// Actual money received at POS for a sale (never counts unpaid Credit portion or cash change)
export function getSaleAppliedPaid(sale?: Sale | null): number {
  if (!sale) return 0;
  const grandTotal = Math.max(0, Number(sale.grandTotal || 0));
  if (grandTotal <= 0) return 0;
  const rawPaid =
    sale.amountPaid !== undefined && sale.amountPaid !== null
      ? Number(sale.amountPaid)
      : sale.paymentMethod === 'Credit'
      ? 0
      : grandTotal;
  if (!Number.isFinite(rawPaid) || rawPaid <= 0) return 0;
  return Number(Math.min(grandTotal, rawPaid).toFixed(2));
}

// Subsequent Udhaar recovery payments allocated to this specific sale (never added to amountPaid to avoid double counting POS cash)
export function getSaleRecoveredPaid(sale?: Sale | null): number {
  if (!sale) return 0;
  const val = Number(sale.recoveredPaid || 0);
  if (!Number.isFinite(val) || val <= 0) return 0;
  return Number(val.toFixed(2));
}

// Collected POS payment settles service/additional charges first so clinical fees remain exact without fractional proration drift
export function getSaleCollectedBreakdown(sale?: Sale | null): {
  medicineCollected: number;
  chargesCollected: number;
  totalCollected: number;
} {
  if (!sale) return { medicineCollected: 0, chargesCollected: 0, totalCollected: 0 };
  const totalCollected = getSaleAppliedPaid(sale);
  const grandTotal = Math.max(0, Number(sale.grandTotal || 0));
  if (totalCollected <= 0 || grandTotal <= 0) {
    return { medicineCollected: 0, chargesCollected: 0, totalCollected: 0 };
  }
  const chargesTotal = getSaleAdditionalChargesTotal(sale);
  const chargesCollected = Number(Math.min(totalCollected, chargesTotal).toFixed(2));
  const medicineCollected = Number(Math.max(0, totalCollected - chargesCollected).toFixed(2));
  return { medicineCollected, chargesCollected, totalCollected };
}

// Outstanding balance created on a specific sale (accounts for initial payment, subsequent Udhaar recoveries & return adjustments)
export function getSaleOutstandingBalance(sale?: Sale | null): number {
  if (!sale) return 0;
  const grandTotal = Math.max(0, Number(sale.grandTotal || 0));
  if (sale.outstandingBalance !== undefined && sale.outstandingBalance !== null) {
    return Number(Math.max(0, Number(sale.outstandingBalance)).toFixed(2));
  }
  const applied = getSaleAppliedPaid(sale);
  const recovered = getSaleRecoveredPaid(sale);
  return Number(Math.max(0, grandTotal - applied - recovered).toFixed(2));
}

export function getSalePaymentStatus(sale?: Sale | null): BillPaymentStatus {
  if (!sale) return 'Paid';
  const outstanding = getSaleOutstandingBalance(sale);
  const totalSettled = getSaleAppliedPaid(sale) + getSaleRecoveredPaid(sale);
  if (outstanding <= 0.01 || Number(sale.grandTotal || 0) <= 0) {
    return 'Paid';
  }
  if (totalSettled > 0.01) {
    return 'Partial Paid';
  }
  return 'Unpaid';
}

export function getSalePaymentMethodDisplay(sale?: Sale | null): string {
  if (!sale) return 'Cash';
  if (Array.isArray(sale.paymentSplits) && sale.paymentSplits.length > 1) {
    return sale.paymentSplits
      .filter(s => Number(s.amount || 0) > 0)
      .map(s => `${s.method} (${formatPKR(s.amount, false)})`)
      .join(' + ');
  }
  if (Array.isArray(sale.paymentSplits) && sale.paymentSplits.length === 1) {
    return sale.paymentSplits[0].method;
  }
  return sale.paymentMethod || 'Cash';
}

export interface CustomerAccountSummary {
  totalPurchases: number;
  totalPaymentsReceived: number;
  outstandingBalance: number;
  lastTransactionDate: string;
  accountStatus: BillPaymentStatus;
  billsCount: number;
  partialBillsCount: number;
  unpaidBillsCount: number;
}

export function getCustomerAccountSummary(
  customer: Customer,
  salesList: Sale[],
  paymentsList: PaymentRecord[]
): CustomerAccountSummary {
  const custSales = (salesList || []).filter(s => s && s.customerId === customer.id);
  const custRecoveryPayments = (paymentsList || []).filter(
    p =>
      p &&
      p.type === 'customer_payment' &&
      (p.partyId === customer.id) &&
      !p.isInitialSalePayment &&
      !custSales.some(s => s.id === p.referenceId)
  );

  const outstandingBalance = Number(Math.max(0, Number(customer.outstandingBalance || 0)).toFixed(2));
  const rawSalesSum = custSales.reduce((sum, s) => sum + Number(s.grandTotal || 0), 0);
  const totalPurchases = Number(
    Math.max(
      0,
      customer.totalPurchases !== undefined && customer.totalPurchases !== null
        ? Number(customer.totalPurchases)
        : rawSalesSum
    ).toFixed(2)
  );

  const computedPaidFromRecords =
    custSales.reduce((sum, s) => sum + getSaleAppliedPaid(s), 0) +
    custRecoveryPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const totalPaymentsReceived =
    customer.totalPaid !== undefined && customer.totalPaid !== null
      ? Number(Math.max(0, Number(customer.totalPaid)).toFixed(2))
      : Number(
          Math.max(
            computedPaidFromRecords,
            Number(customer.openingBalance || 0) + totalPurchases - outstandingBalance
          ).toFixed(2)
        );

  let accountStatus: BillPaymentStatus = 'Paid';
  if (outstandingBalance > 0.01) {
    accountStatus = totalPaymentsReceived > 0.01 ? 'Partial Paid' : 'Unpaid';
  }

  const dates = [
    customer.lastPurchaseDate || '',
    customer.lastPaymentDate || '',
    ...custSales.map(s => String(s.date || '').slice(0, 10)),
    ...custRecoveryPayments.map(p => String(p.date || '').slice(0, 10)),
  ].filter(Boolean);
  dates.sort((a, b) => b.localeCompare(a));

  const partialBillsCount = custSales.filter(
    s => s.status !== 'returned' && getSalePaymentStatus(s) === 'Partial Paid'
  ).length;
  const unpaidBillsCount = custSales.filter(
    s => s.status !== 'returned' && getSalePaymentStatus(s) === 'Unpaid'
  ).length;

  return {
    totalPurchases,
    totalPaymentsReceived,
    outstandingBalance,
    lastTransactionDate: dates[0] || '',
    accountStatus,
    billsCount: custSales.length,
    partialBillsCount,
    unpaidBillsCount,
  };
}

export interface CustomerLedgerEntry {
  id: string;
  date: string;
  time: string;
  referenceNumber: string;
  description: string;
  debit: number; // New Credit / Purchase charge
  credit: number; // Payment Received or Return Credit Adjustment
  runningBalance: number;
  entryType: 'opening' | 'purchase' | 'initial_payment' | 'recovery_payment' | 'sale_return';
  paymentMethod?: string;
  staffName?: string;
  remarks?: string;
}

export interface CustomerLedgerResult {
  openingBalance: number;
  totalDebits: number;
  totalCredits: number;
  closingBalance: number;
  entries: CustomerLedgerEntry[];
}

export function buildCustomerLedger(
  customer: Customer,
  salesList: Sale[],
  paymentsList: PaymentRecord[],
  saleReturnsList: SaleReturn[]
): CustomerLedgerResult {
  const custSales = (salesList || []).filter(s => s && s.customerId === customer.id);
  const custSaleIds = new Set(custSales.map(s => s.id));

  const recoveryPayments = (paymentsList || []).filter(
    p =>
      p &&
      p.type === 'customer_payment' &&
      p.partyId === customer.id &&
      !p.isInitialSalePayment &&
      !custSaleIds.has(p.referenceId)
  );

  const custReturns = (saleReturnsList || []).filter(
    r => r && custSaleIds.has(r.saleId) && Number(r.creditAdjusted || 0) > 0.009
  );

  interface RawEvent {
    id: string;
    date: string;
    time: string;
    orderWeight: number;
    referenceNumber: string;
    description: string;
    debit: number;
    credit: number;
    entryType: CustomerLedgerEntry['entryType'];
    paymentMethod?: string;
    staffName?: string;
    remarks?: string;
  }

  const events: RawEvent[] = [];

  custSales.forEach(sale => {
    const d = String(sale.date || '').slice(0, 10);
    const t = String(sale.time || '00:00:00');
    const grand = Number(Math.max(0, Number(sale.grandTotal || 0)).toFixed(2));
    const applied = getSaleAppliedPaid(sale);
    const itemCount = (sale.items || []).reduce((sum, i) => sum + Number(i.quantity || 0), 0);
    const svcTotal = getSaleAdditionalChargesTotal(sale);
    const descParts = [`Invoice Bill (${itemCount} item${itemCount === 1 ? '' : 's'}`];
    if (svcTotal > 0) descParts[0] += ` + Services ${formatPKR(svcTotal, false)}`;
    descParts[0] += ')';

    events.push({
      id: `sale-debit-${sale.id}`,
      date: d,
      time: t,
      orderWeight: 1,
      referenceNumber: sale.invoiceNumber,
      description: descParts[0],
      debit: grand,
      credit: 0,
      entryType: 'purchase',
      paymentMethod: getSalePaymentMethodDisplay(sale),
      staffName: sale.staffName,
      remarks: sale.notes || undefined,
    });

    if (applied > 0.009) {
      events.push({
        id: `sale-pay-${sale.id}`,
        date: d,
        time: t,
        orderWeight: 2,
        referenceNumber: sale.invoiceNumber,
        description: `Payment at Billing (${getSalePaymentMethodDisplay(sale)})`,
        debit: 0,
        credit: applied,
        entryType: 'initial_payment',
        paymentMethod: getSalePaymentMethodDisplay(sale),
        staffName: sale.staffName,
      });
    }
  });

  custReturns.forEach(ret => {
    const creditAdj = Number(Math.max(0, Number(ret.creditAdjusted || 0)).toFixed(2));
    if (creditAdj <= 0.009) return;
    events.push({
      id: `ret-credit-${ret.id}`,
      date: String(ret.returnDate || '').slice(0, 10),
      time: String(ret.returnTime || '23:59:59'),
      orderWeight: 3,
      referenceNumber: ret.invoiceNumber,
      description: `Sale Return Credit Adjustment (${(ret.items || []).length} item${(ret.items || []).length === 1 ? '' : 's'})`,
      debit: 0,
      credit: creditAdj,
      entryType: 'sale_return',
      staffName: ret.staffName,
      remarks: ret.notes || undefined,
    });
  });

  recoveryPayments.forEach(pay => {
    events.push({
      id: `rec-pay-${pay.id}`,
      date: String(pay.date || '').slice(0, 10),
      time: String(pay.time || '12:00:00'),
      orderWeight: 4,
      referenceNumber: pay.receiptNumber || `RCP-${pay.id.slice(-6).toUpperCase()}`,
      description: `Udhaar Payment Received (${pay.paymentMethod})`,
      debit: 0,
      credit: Number(Math.max(0, Number(pay.amount || 0)).toFixed(2)),
      entryType: 'recovery_payment',
      paymentMethod: pay.paymentMethod,
      staffName: pay.createdByName,
      remarks: pay.remarks || pay.notes || undefined,
    });
  });

  events.sort((a, b) => {
    const dc = a.date.localeCompare(b.date);
    if (dc !== 0) return dc;
    const tc = a.time.localeCompare(b.time);
    if (tc !== 0) return tc;
    return a.orderWeight - b.orderWeight;
  });

  const netFromEvents = Number(
    events.reduce((acc, e) => acc + e.debit - e.credit, 0).toFixed(2)
  );
  const storedOutstanding = Number(Math.max(0, Number(customer.outstandingBalance || 0)).toFixed(2));
  const explicitOpening = Number(Math.max(0, Number(customer.openingBalance || 0)).toFixed(2));
  const openingBalance =
    customer.openingBalance !== undefined && customer.openingBalance !== null
      ? explicitOpening
      : Number(Math.max(0, storedOutstanding - netFromEvents).toFixed(2));

  let runningBalance = openingBalance;
  const entries: CustomerLedgerEntry[] = [];

  if (openingBalance > 0.009) {
    entries.push({
      id: `opening-${customer.id}`,
      date: String(customer.createdAt || '').slice(0, 10),
      time: '00:00:00',
      referenceNumber: 'OPENING',
      description: 'Opening Balance Carried Forward',
      debit: openingBalance,
      credit: 0,
      runningBalance: openingBalance,
      entryType: 'opening',
    });
  }

  let totalDebits = openingBalance;
  let totalCredits = 0;

  events.forEach(ev => {
    runningBalance = Number((runningBalance + ev.debit - ev.credit).toFixed(2));
    totalDebits = Number((totalDebits + ev.debit).toFixed(2));
    totalCredits = Number((totalCredits + ev.credit).toFixed(2));
    entries.push({
      id: ev.id,
      date: ev.date,
      time: ev.time,
      referenceNumber: ev.referenceNumber,
      description: ev.description,
      debit: ev.debit,
      credit: ev.credit,
      runningBalance,
      entryType: ev.entryType,
      paymentMethod: ev.paymentMethod,
      staffName: ev.staffName,
      remarks: ev.remarks,
    });
  });

  return {
    openingBalance,
    totalDebits,
    totalCredits,
    closingBalance: runningBalance,
    entries,
  };
}

export interface DashboardCreditCollectionStats {
  totalOutstandingAmount: number;
  customersWithOutstandingCount: number;
  paymentsReceivedToday: number;
  posPaymentsToday: number;
  recoveryPaymentsToday: number;
  partialPaidBillsCount: number;
  unpaidBillsCount: number;
  totalCreditSalesAmount: number;
  totalCreditSalesCount: number;
}

export function getDashboardCreditAndCollectionStats(
  salesList: Sale[],
  customersList: Customer[],
  paymentsList: PaymentRecord[],
  todayStr: string
): DashboardCreditCollectionStats {
  const safeSales = (salesList || []).filter(Boolean);
  const safeCustomers = (customersList || []).filter(Boolean);
  const safePayments = (paymentsList || []).filter(Boolean);
  const saleIdSet = new Set(safeSales.map(s => s.id));

  const totalOutstandingAmount = Number(
    safeCustomers.reduce((sum, c) => sum + Math.max(0, Number(c.outstandingBalance || 0)), 0).toFixed(2)
  );
  const customersWithOutstandingCount = safeCustomers.filter(
    c => Number(c.outstandingBalance || 0) > 0.01
  ).length;

  const posPaymentsToday = Number(
    safeSales
      .filter(s => String(s.date || '').slice(0, 10) === todayStr && s.status !== 'returned')
      .reduce((sum, s) => sum + getSaleAppliedPaid(s), 0)
      .toFixed(2)
  );

  // Subsequent Udhaar recovery payments dated today (not duplicate initial POS sale payment records)
  const recoveryPaymentsToday = Number(
    safePayments
      .filter(
        p =>
          p.type === 'customer_payment' &&
          String(p.date || '').slice(0, 10) === todayStr &&
          !p.isInitialSalePayment &&
          !saleIdSet.has(p.referenceId)
      )
      .reduce((sum, p) => sum + Math.max(0, Number(p.amount || 0)), 0)
      .toFixed(2)
  );

  const paymentsReceivedToday = Number((posPaymentsToday + recoveryPaymentsToday).toFixed(2));

  const activeSales = safeSales.filter(s => s.status !== 'returned');
  const partialPaidBillsCount = activeSales.filter(
    s => getSalePaymentStatus(s) === 'Partial Paid'
  ).length;
  const unpaidBillsCount = activeSales.filter(
    s => getSalePaymentStatus(s) === 'Unpaid'
  ).length;

  const creditOrPartialSales = activeSales.filter(s => {
    const st = getSalePaymentStatus(s);
    return s.paymentMethod === 'Credit' || st === 'Partial Paid' || st === 'Unpaid';
  });

  const totalCreditSalesAmount = Number(
    creditOrPartialSales.reduce((sum, s) => sum + Math.max(0, Number(s.grandTotal || 0)), 0).toFixed(2)
  );

  return {
    totalOutstandingAmount,
    customersWithOutstandingCount,
    paymentsReceivedToday,
    posPaymentsToday,
    recoveryPaymentsToday,
    partialPaidBillsCount,
    unpaidBillsCount,
    totalCreditSalesAmount,
    totalCreditSalesCount: creditOrPartialSales.length,
  };
}

// Compute real received money breakdown by PaymentMethod + unpaid credit receivable
export function aggregatePaymentCollections(
  salesList: Sale[],
  paymentsList: PaymentRecord[],
  allSaleIds?: Set<string>,
  effectiveReturnsList?: EffectiveSaleReturn[]
): {
  byMethod: Record<'Cash' | 'Card' | 'Bank Transfer' | 'EasyPaisa' | 'JazzCash', number>;
  totalCollected: number;
  unpaidCreditReceivable: number;
} {
  const byMethod: Record<'Cash' | 'Card' | 'Bank Transfer' | 'EasyPaisa' | 'JazzCash', number> = {
    Cash: 0,
    Card: 0,
    'Bank Transfer': 0,
    EasyPaisa: 0,
    JazzCash: 0,
  };
  let unpaidCreditReceivable = 0;
  const knownSaleIds = allSaleIds || new Set((salesList || []).map(s => s.id));

  const addMethodAmt = (method: PaymentMethod, amount: number) => {
    if (!Number.isFinite(amount) || amount === 0) return;
    if (method === 'Cash' || method === 'Card' || method === 'Bank Transfer' || method === 'EasyPaisa' || method === 'JazzCash') {
      byMethod[method] = Number((byMethod[method] + amount).toFixed(2));
    }
  };

  const useExplicitCashReturns = Array.isArray(effectiveReturnsList);

  (salesList || []).forEach(sale => {
    if (!sale) return;
    if (!useExplicitCashReturns && sale.status === 'returned') return;
    const appliedPaid = getSaleAppliedPaid(sale);
    const outstanding = sale.status === 'returned' ? 0 : getSaleOutstandingBalance(sale);
    unpaidCreditReceivable = Number((unpaidCreditReceivable + outstanding).toFixed(2));

    if (appliedPaid <= 0) return;

    if (Array.isArray(sale.paymentSplits) && sale.paymentSplits.length > 0) {
      let remaining = appliedPaid;
      sale.paymentSplits.forEach(sp => {
        if (sp.method === 'Credit' || remaining <= 0) return;
        const take = Math.min(remaining, Math.max(0, Number(sp.amount || 0)));
        addMethodAmt(sp.method, take);
        remaining = Number((remaining - take).toFixed(2));
      });
      if (remaining > 0.01 && sale.paymentMethod !== 'Credit') {
        addMethodAmt(sale.paymentMethod, remaining);
      }
    } else if (sale.paymentMethod !== 'Credit') {
      addMethodAmt(sale.paymentMethod, appliedPaid);
    } else {
      // Partial down-payment collected on a Credit bill defaults to Cash if split wasn't specified
      addMethodAmt('Cash', appliedPaid);
    }
  });

  (paymentsList || []).forEach(pay => {
    if (
      !pay ||
      pay.type !== 'customer_payment' ||
      pay.isInitialSalePayment ||
      knownSaleIds.has(pay.referenceId)
    ) {
      return;
    }
    if (Array.isArray(pay.paymentSplits) && pay.paymentSplits.length > 0) {
      pay.paymentSplits.forEach(sp => addMethodAmt(sp.method, Number(sp.amount || 0)));
    } else {
      addMethodAmt(pay.paymentMethod, Number(pay.amount || 0));
    }
  });

  if (useExplicitCashReturns && effectiveReturnsList) {
    effectiveReturnsList.forEach(er => {
      const cashRef = Number(er?.effectiveCashRefunded || 0);
      if (cashRef <= 0) return;
      const sale = er.sale;
      let targetMethod: PaymentMethod = 'Cash';
      if (sale) {
        if (Array.isArray(sale.paymentSplits) && sale.paymentSplits.length > 0) {
          const nonCreditSplit = sale.paymentSplits.find(sp => sp.method !== 'Credit' && Number(sp.amount || 0) > 0);
          if (nonCreditSplit) targetMethod = nonCreditSplit.method;
        } else if (sale.paymentMethod && sale.paymentMethod !== 'Credit') {
          targetMethod = sale.paymentMethod;
        }
      }
      addMethodAmt(targetMethod, -cashRef);
    });
  }

  const totalCollected = Number(
    (
      byMethod.Cash +
      byMethod.Card +
      byMethod['Bank Transfer'] +
      byMethod.EasyPaisa +
      byMethod.JazzCash
    ).toFixed(2)
  );

  return {
    byMethod,
    totalCollected,
    unpaidCreditReceivable,
  };
}

export interface RealizedRecoveryDateSummary {
  amount: number;
  realizedCogs: number;
}

export interface RealizedCogsReconciliationResult {
  saleTotalCogsMap: Map<string, number>;
  salePosRealizedCogsMap: Map<string, number>;
  recoveryByDate: Map<string, RealizedRecoveryDateSummary>;
  totalRecoveryAmount: number;
  totalRecoveryRealizedCogs: number;
  getReturnRealizedCogs: (er: EffectiveSaleReturn) => number;
}

// Compute Cash-Basis Realized COGS matched to actual collected revenue (POS paid + Udhaar recoveries - cash refunds)
// so COGS + Gross Profit === Collected Revenue and Gross Profit never inflates from unpaid Udhaar.
export function computeRealizedSaleCogsAndCollections(
  salesList: Sale[],
  paymentsList: PaymentRecord[],
  effectiveReturnsList: EffectiveSaleReturn[]
): RealizedCogsReconciliationResult {
  const safeSales = (salesList || []).filter(Boolean);
  const saleById = new Map<string, Sale>();
  const saleTotalCogsMap = new Map<string, number>();
  const salePosRealizedCogsMap = new Map<string, number>();
  const remainingCogsMap = new Map<string, number>();
  const remainingPrincipalMap = new Map<string, number>();

  safeSales.forEach(sale => {
    saleById.set(sale.id, sale);
    const grandTotal = Math.max(0, Number(sale.grandTotal || 0));
    const appliedPaid = getSaleAppliedPaid(sale);
    const saleCogs = (sale.items || []).reduce(
      (sum, item) => sum + Number(item?.quantity || 0) * Number(item?.purchaseCost || 0),
      0
    );

    // 100%-discounted / free Rs. 0 bills are fully settled at POS, so their dispensed item cost is realized immediately
    const posSettledRatio = grandTotal <= 0.005 ? 1 : Math.min(1, appliedPaid / grandTotal);
    const posRealizedCogs = saleCogs * posSettledRatio;

    saleTotalCogsMap.set(sale.id, saleCogs);
    salePosRealizedCogsMap.set(sale.id, posRealizedCogs);
    remainingCogsMap.set(sale.id, Math.max(0, saleCogs - posRealizedCogs));
    remainingPrincipalMap.set(
      sale.id,
      sale.status === 'returned' ? 0 : Math.max(0, grandTotal - appliedPaid)
    );
  });

  // Deduct credit-adjusted return COGS from unrealized pool so later unrelated payments cannot double-realize returned stock
  (effectiveReturnsList || []).forEach(er => {
    if (!er || !er.sale || er.effectiveRefund <= 0) return;
    const creditCogs =
      er.effectiveCogs * (er.effectiveCreditAdjusted / er.effectiveRefund);
    if (creditCogs > 0) {
      const remCogs = remainingCogsMap.get(er.sale.id) ?? 0;
      remainingCogsMap.set(er.sale.id, Math.max(0, remCogs - creditCogs));
    }
    if (er.effectiveCreditAdjusted > 0) {
      const remPrincipal = remainingPrincipalMap.get(er.sale.id) ?? 0;
      remainingPrincipalMap.set(
        er.sale.id,
        Math.max(0, remPrincipal - er.effectiveCreditAdjusted)
      );
    }
  });

  // Process subsequent Udhaar recovery payments chronologically (excluding initial POS payment records)
  const sortedRecoveries = (paymentsList || [])
    .filter(
      p =>
        p &&
        p.type === 'customer_payment' &&
        !p.isInitialSalePayment &&
        !saleById.has(p.referenceId) &&
        Number(p.amount || 0) > 0
    )
    .sort((a, b) => {
      const dc = String(a.date || '').localeCompare(String(b.date || ''));
      if (dc !== 0) return dc;
      const tc = String(a.time || '').localeCompare(String(b.time || ''));
      if (tc !== 0) return tc;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });

  const recoveryByDate = new Map<string, RealizedRecoveryDateSummary>();
  let totalRecoveryAmount = 0;
  let totalRecoveryRealizedCogs = 0;

  sortedRecoveries.forEach(pay => {
    const payAmt = Number(Math.max(0, Number(pay.amount || 0)).toFixed(2));
    if (payAmt <= 0) return;

    let recCogs = 0;
    const explicitAllocs = Array.isArray(pay.allocations) ? pay.allocations : [];

    if (explicitAllocs.length > 0) {
      explicitAllocs.forEach(alloc => {
        if (!alloc || !alloc.saleId) return;
        const take = Math.max(0, Number(alloc.amount || 0));
        if (take <= 0) return;
        const bill = saleById.get(alloc.saleId);
        if (!bill) return;
        const billGrand = Math.max(0, Number(bill.grandTotal || 0));
        const billCogs = saleTotalCogsMap.get(bill.id) || 0;
        const remCogs = remainingCogsMap.get(bill.id) ?? 0;
        if (billGrand > 0.005 && remCogs > 0) {
          const portion = Math.min(remCogs, billCogs * (take / billGrand));
          recCogs += portion;
          remainingCogsMap.set(bill.id, Math.max(0, remCogs - portion));
        }
        const remPrincipal = remainingPrincipalMap.get(bill.id) ?? 0;
        remainingPrincipalMap.set(bill.id, Math.max(0, remPrincipal - take));
      });
    } else if (pay.partyId) {
      // Legacy fallback: allocate FIFO across customer's open bills
      const openBills = safeSales
        .filter(
          s =>
            s.customerId === pay.partyId &&
            (remainingPrincipalMap.get(s.id) ?? 0) > 0.009
        )
        .sort((a, b) => {
          const dc = String(a.date || '').localeCompare(String(b.date || ''));
          if (dc !== 0) return dc;
          const tc = String(a.time || '').localeCompare(String(b.time || ''));
          if (tc !== 0) return tc;
          return String(a.id || '').localeCompare(String(b.id || ''));
        });

      let rem = payAmt;
      for (const bill of openBills) {
        if (rem <= 0.009) break;
        const billRemPrincipal = remainingPrincipalMap.get(bill.id) ?? 0;
        const take = Math.min(rem, billRemPrincipal);
        if (take > 0) {
          const billGrand = Math.max(0, Number(bill.grandTotal || 0));
          const billCogs = saleTotalCogsMap.get(bill.id) || 0;
          const remCogs = remainingCogsMap.get(bill.id) ?? 0;
          if (billGrand > 0.005 && remCogs > 0) {
            const portion = Math.min(remCogs, billCogs * (take / billGrand));
            recCogs += portion;
            remainingCogsMap.set(bill.id, Math.max(0, remCogs - portion));
          }
          remainingPrincipalMap.set(bill.id, Math.max(0, billRemPrincipal - take));
          rem -= take;
        }
      }
    }

    const d = String(pay.date || '').slice(0, 10);
    if (d) {
      const prev = recoveryByDate.get(d) || { amount: 0, realizedCogs: 0 };
      recoveryByDate.set(d, {
        amount: Number((prev.amount + payAmt).toFixed(2)),
        realizedCogs: prev.realizedCogs + recCogs,
      });
    }
    totalRecoveryAmount = Number((totalRecoveryAmount + payAmt).toFixed(2));
    totalRecoveryRealizedCogs += recCogs;
  });

  const getReturnRealizedCogs = (er: EffectiveSaleReturn): number => {
    if (!er || er.effectiveRefund <= 0 || er.effectiveCashRefunded <= 0) return 0;
    return er.effectiveCogs * (er.effectiveCashRefunded / er.effectiveRefund);
  };

  return {
    saleTotalCogsMap,
    salePosRealizedCogsMap,
    recoveryByDate,
    totalRecoveryAmount,
    totalRecoveryRealizedCogs,
    getReturnRealizedCogs,
  };
}

