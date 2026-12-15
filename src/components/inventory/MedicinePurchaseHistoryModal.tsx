/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  X,
  Truck,
  PackageCheck,
  Receipt,
  Calendar,
  Hash,
  Download,
  Boxes,
  Wallet,
} from 'lucide-react';
import { Medicine } from '../../types/pharmacy';
import { formatPKR, exportToCSV, getStoreTodayDateStr } from '../../utils/helpers';
import {
  EMPTY_MEDICINE_PURCHASE_SUMMARY,
  MedicinePurchaseSummary,
} from '../../utils/purchaseTracking';

interface MedicinePurchaseHistoryModalProps {
  isOpen: boolean;
  medicine: Medicine | null;
  summary?: MedicinePurchaseSummary | null;
  onClose: () => void;
}

export const MedicinePurchaseHistoryModal: React.FC<MedicinePurchaseHistoryModalProps> = ({
  isOpen,
  medicine,
  summary,
  onClose,
}) => {
  if (!isOpen || !medicine) return null;

  const resolvedSummary: MedicinePurchaseSummary = summary || {
    ...EMPTY_MEDICINE_PURCHASE_SUMMARY,
    medicineId: medicine.id,
  };

  const currentStock = Number(medicine.totalQuantity || 0);
  const rows = resolvedSummary.history || [];

  const handleExportHistoryCSV = () => {
    const csvRows = rows.map(entry => ({
      MedicineName: medicine.name,
      GenericName: medicine.genericName || 'N/A',
      PurchaseDate: entry.purchaseDate,
      InvoiceNumber: entry.invoiceNumber,
      PurchaseOrder: entry.purchaseNumber,
      SupplierName: entry.supplierName,
      BatchNumber: entry.batchNumber || '-',
      PurchasedQuantity: entry.quantity,
      UnitPurchasePricePKR: entry.unitPurchasePrice,
      TotalPurchaseAmountPKR: entry.totalPurchaseAmount,
    }));

    const safeName = String(medicine.name || 'Medicine')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 40);

    exportToCSV(
      `Purchase_History_${safeName}_${getStoreTodayDateStr()}`,
      csvRows.length > 0
        ? csvRows
        : [
            {
              MedicineName: medicine.name,
              GenericName: medicine.genericName || 'N/A',
              PurchaseDate: '-',
              InvoiceNumber: '-',
              PurchaseOrder: '-',
              SupplierName: '-',
              BatchNumber: '-',
              PurchasedQuantity: 0,
              UnitPurchasePricePKR: 0,
              TotalPurchaseAmountPKR: 0,
            },
          ]
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-t-2xl sm:rounded-2xl max-w-4xl w-full border border-slate-200 shadow-2xl overflow-hidden sm:my-auto max-h-[94dvh] sm:max-h-[92vh] flex flex-col animate-in fade-in"
        onClick={e => e.stopPropagation()}
      >
        {/* Dark Branded Header */}
        <div className="p-3.5 sm:p-5 bg-[#0B191E] text-white flex items-start justify-between gap-2.5 shrink-0">
          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-teal-500/25">
              <Truck className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 block">
                Medicine-Wise Purchase Tracking &amp; History
              </span>
              <h3 className="font-bold text-sm sm:text-lg text-white break-words leading-snug mt-0.5">
                {medicine.name || 'Medicine'}
                {medicine.strength ? (
                  <span className="text-xs font-semibold text-teal-200 ml-1.5">
                    ({medicine.strength})
                  </span>
                ) : null}
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-300 break-words mt-0.5">
                Generic: <span className="text-white font-semibold">{medicine.genericName || 'N/A'}</span>
                {medicine.manufacturer ? ` · ${medicine.manufacturer}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportHistoryCSV}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-emerald-200 hover:text-white text-xs font-semibold border border-white/10 transition-colors"
              title="Export Purchase History CSV"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-white rounded-xl hover:bg-white/10 transition-colors"
              aria-label="Close Purchase History Modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-3.5 sm:p-5 space-y-3.5 sm:space-y-4 overflow-y-auto flex-1">
          {/* Summary KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <div className="rounded-xl p-3 bg-gradient-to-br from-teal-50 via-emerald-50/60 to-white border border-teal-200/80 min-w-0">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] sm:text-[10.5px] font-bold uppercase tracking-wider text-teal-800">
                  Total Purchased Qty
                </span>
                <PackageCheck className="w-4 h-4 text-teal-600 shrink-0" />
              </div>
              <div className="text-base sm:text-xl font-black text-teal-950 font-mono tabular-nums mt-1 break-words">
                {resolvedSummary.totalPurchasedQty.toLocaleString()}
              </div>
              <span className="text-[10px] sm:text-[10.5px] text-teal-700 font-medium block mt-0.5 leading-snug">
                Units purchased in history
              </span>
            </div>

            <div className="rounded-xl p-3 bg-gradient-to-br from-indigo-50 via-blue-50/50 to-white border border-indigo-200/80 min-w-0">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] sm:text-[10.5px] font-bold uppercase tracking-wider text-indigo-800">
                  Total Purchase Amount
                </span>
                <Wallet className="w-4 h-4 text-indigo-600 shrink-0" />
              </div>
              <div className="text-[15px] sm:text-xl font-black text-indigo-950 font-mono tabular-nums mt-1 break-words">
                {formatPKR(resolvedSummary.totalPurchaseAmount)}
              </div>
              <span className="text-[10px] sm:text-[10.5px] text-indigo-700 font-medium block mt-0.5 leading-snug">
                Total purchase cost spent
              </span>
            </div>

            <div className="rounded-xl p-3 bg-gradient-to-br from-slate-50 to-white border border-slate-200 min-w-0">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] sm:text-[10.5px] font-bold uppercase tracking-wider text-slate-600">
                  Current Stock
                </span>
                <Boxes className="w-4 h-4 text-slate-500 shrink-0" />
              </div>
              <div
                className={`text-base sm:text-xl font-black font-mono tabular-nums mt-1 break-words ${
                  currentStock === 0 ? 'text-rose-600' : 'text-slate-900'
                }`}
              >
                {currentStock.toLocaleString()}
              </div>
              <span className="text-[10px] sm:text-[10.5px] text-slate-500 font-medium block mt-0.5 leading-snug">
                Current available stock
              </span>
            </div>

            <div className="rounded-xl p-3 bg-gradient-to-br from-amber-50/70 to-white border border-amber-200/80 min-w-0">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] sm:text-[10.5px] font-bold uppercase tracking-wider text-amber-800">
                  Purchase Transactions
                </span>
                <Receipt className="w-4 h-4 text-amber-600 shrink-0" />
              </div>
              <div className="text-base sm:text-xl font-black text-amber-950 font-mono tabular-nums mt-1 break-words">
                {resolvedSummary.transactionCount}
              </div>
              <span className="text-[10px] sm:text-[10.5px] text-amber-700 font-medium block mt-0.5 leading-snug">
                Valid purchase record{resolvedSummary.transactionCount === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          {/* Mobile Export Button */}
          <div className="sm:hidden">
            <button
              type="button"
              onClick={handleExportHistoryCSV}
              className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Purchase History CSV</span>
            </button>
          </div>

          {/* Complete Purchase History Table */}
          {rows.length === 0 ? (
            <div className="py-12 px-4 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/70">
              <Truck className="w-9 h-9 mx-auto mb-2 text-slate-300" />
              <p className="text-sm font-bold text-slate-700">
                No purchase records found for this medicine
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                Total Purchased Qty is <strong className="font-mono text-slate-700">0</strong> and Total Purchase Amount is{' '}
                <strong className="font-mono text-slate-700">{formatPKR(0)}</strong>. New purchase invoices recorded in Purchases will appear here automatically.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Card View (<640px) */}
              <div className="sm:hidden space-y-2.5">
                {rows.map(entry => (
                  <div
                    key={entry.key}
                    className="p-3 rounded-xl border border-slate-200 bg-white shadow-2xs space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="inline-flex items-center gap-1 font-mono font-bold text-[#0F766E] break-all">
                          <Hash className="w-3 h-3 shrink-0" />
                          {entry.invoiceNumber}
                        </span>
                        {(entry.purchaseNumber && entry.purchaseNumber !== entry.invoiceNumber) || entry.batchNumber ? (
                          <span className="text-[10px] text-slate-400 font-mono block break-words">
                            {entry.purchaseNumber && entry.purchaseNumber !== entry.invoiceNumber
                              ? `PO: ${entry.purchaseNumber}`
                              : ''}
                            {entry.purchaseNumber &&
                            entry.purchaseNumber !== entry.invoiceNumber &&
                            entry.batchNumber
                              ? ' · '
                              : ''}
                            {entry.batchNumber ? `Batch: ${entry.batchNumber}` : ''}
                          </span>
                        ) : null}
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 shrink-0">
                        <Calendar className="w-3 h-3" />
                        {entry.purchaseDate || '-'}
                      </span>
                    </div>

                    <div className="font-bold text-slate-900 break-words">
                      {entry.supplierName}
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 tabular-nums">
                      <div className="min-w-0">
                        <span className="text-[10px] text-slate-400 block">Qty</span>
                        <strong className="font-mono text-slate-900 text-[11.5px] break-words">
                          {entry.quantity.toLocaleString()}
                        </strong>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] text-slate-400 block">Unit Cost</span>
                        <strong className="font-mono text-slate-700 text-[11.5px] break-words">
                          {formatPKR(entry.unitPurchasePrice)}
                        </strong>
                      </div>
                      <div className="text-right min-w-0">
                        <span className="text-[10px] text-slate-400 block">Total</span>
                        <strong className="font-mono text-[#0F766E] text-[11.5px] break-words">
                          {formatPKR(entry.totalPurchaseAmount)}
                        </strong>
                      </div>
                    </div>
                  </div>
                ))}

                {/* Mobile Grand Total Bar */}
                <div className="p-3 rounded-xl bg-[#0B191E] text-white flex flex-wrap items-center justify-between gap-2.5 text-xs">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-slate-300 block">
                      Grand Total Qty
                    </span>
                    <strong className="text-sm font-black font-mono text-emerald-300 tabular-nums">
                      {resolvedSummary.totalPurchasedQty.toLocaleString()}
                    </strong>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase tracking-wider text-slate-300 block">
                      Grand Total Amount
                    </span>
                    <strong className="text-sm font-black font-mono text-white tabular-nums">
                      {formatPKR(resolvedSummary.totalPurchaseAmount)}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Desktop / Tablet History Table (>=640px) */}
              <div className="hidden sm:block rounded-xl border border-slate-200 overflow-hidden bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#0B191E] text-slate-200 text-[11px] font-semibold tracking-wide">
                        <th className="py-3 px-3 whitespace-nowrap">Purchase Date</th>
                        <th className="py-3 px-3 whitespace-nowrap">Invoice Number</th>
                        <th className="py-3 px-3 whitespace-nowrap">Supplier Name</th>
                        <th className="py-3 px-3 text-right whitespace-nowrap">Purchased Quantity</th>
                        <th className="py-3 px-3 text-right whitespace-nowrap">Unit Purchase Price</th>
                        <th className="py-3 px-3 text-right whitespace-nowrap">Total Purchase Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.map(entry => (
                        <tr key={entry.key} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                            {entry.purchaseDate || '-'}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="font-mono font-bold text-[#0F766E] block">
                              {entry.invoiceNumber}
                            </span>
                            {(entry.source === 'purchase_order' &&
                              entry.purchaseNumber &&
                              entry.purchaseNumber !== entry.invoiceNumber) ||
                            entry.batchNumber ? (
                              <span className="text-[10px] text-slate-400 font-mono block">
                                {entry.source === 'purchase_order' &&
                                entry.purchaseNumber &&
                                entry.purchaseNumber !== entry.invoiceNumber
                                  ? `PO: ${entry.purchaseNumber}`
                                  : ''}
                                {entry.source === 'purchase_order' &&
                                entry.purchaseNumber &&
                                entry.purchaseNumber !== entry.invoiceNumber &&
                                entry.batchNumber
                                  ? ' · '
                                  : ''}
                                {entry.batchNumber ? `Batch: ${entry.batchNumber}` : ''}
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900">
                            {entry.supplierName}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {entry.quantity.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                            {formatPKR(entry.unitPurchasePrice)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-[#0F766E] tabular-nums whitespace-nowrap">
                            {formatPKR(entry.totalPurchaseAmount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100 border-t-2 border-slate-200 font-bold text-slate-900">
                        <td colSpan={3} className="py-3 px-3 text-xs uppercase tracking-wider text-slate-700">
                          Grand Total ({resolvedSummary.transactionCount} Purchase Transaction
                          {resolvedSummary.transactionCount === 1 ? '' : 's'})
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-black text-slate-950 tabular-nums whitespace-nowrap">
                          {resolvedSummary.totalPurchasedQty.toLocaleString()}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-slate-400 text-[11px] whitespace-nowrap">
                          —
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-black text-[#0F766E] tabular-nums whitespace-nowrap">
                          {formatPKR(resolvedSummary.totalPurchaseAmount)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-3.5 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <span className="text-[11px] text-slate-500 text-center sm:text-left">
            Calculated from recorded purchase invoices and medicine inventory purchase costs.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[42px] px-4 py-2 rounded-xl bg-[#0B191E] hover:bg-slate-800 text-white text-xs font-bold transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
