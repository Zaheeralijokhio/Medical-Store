/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  FileText,
  Plus,
  Search,
  Download,
  Eye,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { Purchase } from '../../types/pharmacy';
import { formatPKR, exportToCSV, getStoreTodayDateStr } from '../../utils/helpers';
import { NewPurchaseModal } from './NewPurchaseModal';

export const PurchaseList: React.FC = () => {
  const { purchases, recordPurchasePayment } = useStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [showNewModal, setShowNewModal] = useState(false);
  const [selectedPurchaseDetails, setSelectedPurchaseDetails] = useState<Purchase | null>(null);
  const [paymentAmount, setPaymentAmount] = useState<number>(0);
  const [payingPurchaseId, setPayingPurchaseId] = useState<string | null>(null);

  // Filtered invoices
  const filteredPurchases = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();

    return purchases.filter(p => {
      if (statusFilter !== 'All' && p.paymentStatus !== statusFilter) return false;

      if (q) {
        const matchNum = String(p.purchaseNumber || '').toLowerCase().includes(q);
        const matchSup = String(p.supplierName || '').toLowerCase().includes(q);
        const matchInv = String(p.invoiceNumber || '').toLowerCase().includes(q);
        const matchNotes = String(p.notes || '').toLowerCase().includes(q);
        const matchItem = (p.items || []).some(i => String(i?.medicineName || '').toLowerCase().includes(q));
        if (!matchNum && !matchSup && !matchInv && !matchNotes && !matchItem) return false;
      }

      return true;
    });
  }, [purchases, searchQuery, statusFilter]);

  // Aggregations
  const totalPurchased = purchases.reduce((sum, p) => sum + Number(p.totalAmount || 0), 0);
  const totalPaid = purchases.reduce((sum, p) => sum + Number(p.paidAmount || 0), 0);
  const totalPending = purchases.reduce((sum, p) => sum + Number(p.balanceAmount || 0), 0);

  const handleExportCSV = () => {
    const rows = filteredPurchases.map(p => ({
      InvoiceNumber: p.invoiceNumber,
      ReferenceNumber: p.purchaseNumber,
      Supplier: p.supplierName,
      InvoiceDate: p.purchaseDate,
      ItemsCount: (p.items || []).length,
      TotalAmount: p.totalAmount,
      PaidAmount: p.paidAmount,
      BalanceAmount: p.balanceAmount,
      PaymentStatus: p.paymentStatus,
      PaymentMethod: p.paymentMethod,
      RecordedBy: p.receivedBy,
      Notes: p.notes || '',
    }));
    exportToCSV(`Supplier_Invoices_${getStoreTodayDateStr()}`, rows);
  };

  const handlePayBalance = (purchase: Purchase) => {
    if (paymentAmount <= 0) return;
    recordPurchasePayment(purchase.id, paymentAmount);
    setPayingPurchaseId(null);
    setPaymentAmount(0);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pro-card p-4">
        <div>
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <FileText className="w-5 h-5 text-[#0F766E]" />
            Supplier Invoices
          </h3>
          <p className="text-xs text-slate-500">
            View supplier invoices, total amounts, and complete invoice data (does not add to Medicine Catalogue)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            onClick={handleExportCSV}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition-colors min-h-[42px]"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" /> Export CSV
          </button>

          <button
            onClick={() => setShowNewModal(true)}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-xs shadow-xs transition-colors min-h-[42px]"
          >
            <Plus className="w-4 h-4" /> Record New Invoice
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 pro-card">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Total Invoice Amount
          </span>
          <h4 className="text-xl font-black text-slate-900 mt-1 tabular-nums">
            {formatPKR(totalPurchased)}
          </h4>
          <span className="text-[11px] text-slate-400">{purchases.length} supplier invoice{purchases.length !== 1 ? 's' : ''}</span>
        </div>

        <div className="p-4 pro-card">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Total Paid
          </span>
          <h4 className="text-xl font-black text-emerald-700 mt-1 tabular-nums">
            {formatPKR(totalPaid)}
          </h4>
          <span className="text-[11px] text-slate-400">Paid across recorded invoices</span>
        </div>

        <div className="p-4 pro-card">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Outstanding Balance
          </span>
          <h4 className="text-xl font-black text-rose-700 mt-1 tabular-nums">
            {formatPKR(totalPending)}
          </h4>
          <span className="text-[11px] text-slate-400">Remaining unpaid invoice balance</span>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="p-4 pro-card space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search invoice #, supplier, item, notes..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500 min-h-[40px]"
            />
          </div>

          <div>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 focus:bg-white font-semibold min-h-[40px]"
            >
              <option value="All">All Payment Statuses</option>
              <option value="Paid">Fully Paid</option>
              <option value="Partial">Partial Payments</option>
              <option value="Pending">Pending / Unpaid</option>
            </select>
          </div>
        </div>
      </div>

      {/* MOBILE INVOICE CARDS (<768px) */}
      <div className="md:hidden space-y-3">
        {filteredPurchases.length === 0 ? (
          <div className="py-12 text-center text-slate-400 pro-card">
            <FileText className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="text-xs">No invoices found matching your search.</p>
          </div>
        ) : (
          filteredPurchases.map(p => (
            <div key={p.id} className="pro-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono font-bold text-xs text-[#0F766E] block">
                    Invoice #{p.invoiceNumber}
                  </span>
                  <h4 className="font-bold text-sm text-slate-900 truncate mt-0.5">
                    {p.supplierName}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    {p.purchaseDate} · Ref: {p.purchaseNumber}
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                    p.paymentStatus === 'Paid'
                      ? 'bg-emerald-100 text-emerald-800'
                      : p.paymentStatus === 'Partial'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {p.paymentStatus}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100 tabular-nums">
                <div>
                  <span className="text-[10px] text-slate-400 block">Total</span>
                  <strong className="font-mono text-slate-900">{formatPKR(p.totalAmount)}</strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">Paid</span>
                  <strong className="font-mono text-emerald-700">{formatPKR(p.paidAmount)}</strong>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 block">Balance</span>
                  <strong className="font-mono text-rose-700">
                    {p.balanceAmount > 0 ? formatPKR(p.balanceAmount) : 'Rs. 0'}
                  </strong>
                </div>
              </div>

              {p.notes && (
                <p className="text-[11px] text-slate-600 line-clamp-2">{p.notes}</p>
              )}

              <div className="flex items-center gap-2">
                {p.balanceAmount > 0 && (
                  <button
                    onClick={() => {
                      setPayingPurchaseId(p.id);
                      setPaymentAmount(p.balanceAmount);
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-xs min-h-[42px] transition-colors"
                  >
                    Pay Balance
                  </button>
                )}
                <button
                  onClick={() => setSelectedPurchaseDetails(p)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs flex items-center justify-center gap-1.5 min-h-[42px] transition-colors"
                >
                  <Eye className="w-4 h-4" />
                  <span>View Invoice ({(p.items || []).length})</span>
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* DESKTOP INVOICES TABLE (>=768px) */}
      <div className="hidden md:block pro-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold uppercase text-[10px] tracking-wider">
                <th className="py-3 px-3">Invoice / Bill #</th>
                <th className="py-3 px-3">Ref #</th>
                <th className="py-3 px-3">Date</th>
                <th className="py-3 px-3">Supplier Name</th>
                <th className="py-3 px-3 text-center">Items</th>
                <th className="py-3 px-3 text-right">Total Amount</th>
                <th className="py-3 px-3 text-right">Paid</th>
                <th className="py-3 px-3 text-right">Balance</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPurchases.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-400">
                    No invoices found matching your search.
                  </td>
                </tr>
              ) : (
                filteredPurchases.map(p => (
                  <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-3 font-mono font-bold text-[#0F766E]">
                      {p.invoiceNumber}
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-500">
                      {p.purchaseNumber}
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {p.purchaseDate}
                    </td>
                    <td className="py-3 px-3 font-bold text-slate-900">
                      {p.supplierName}
                    </td>
                    <td className="py-3 px-3 text-center font-semibold">
                      {(p.items || []).length} item{(p.items || []).length !== 1 ? 's' : ''}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                      {formatPKR(p.totalAmount)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700 font-semibold whitespace-nowrap">
                      {formatPKR(p.paidAmount)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-rose-700 whitespace-nowrap">
                      {p.balanceAmount > 0 ? formatPKR(p.balanceAmount) : '-'}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          p.paymentStatus === 'Paid'
                            ? 'bg-emerald-100 text-emerald-800'
                            : p.paymentStatus === 'Partial'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {p.paymentStatus}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        {p.balanceAmount > 0 && (
                          <button
                            onClick={() => {
                              setPayingPurchaseId(p.id);
                              setPaymentAmount(p.balanceAmount);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#0F766E] font-semibold text-[11px]"
                          >
                            Pay Balance
                          </button>
                        )}
                        <button
                          onClick={() => setSelectedPurchaseDetails(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px]"
                          title="View Complete Invoice Data"
                        >
                          <Eye className="w-3.5 h-3.5" /> View
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pay Balance Popover */}
      {payingPurchaseId && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full max-h-[90dvh] overflow-y-auto p-5 border border-slate-200 shadow-2xl">
            <h4 className="font-bold text-sm text-slate-900 mb-2">Record Invoice Balance Payment</h4>
            <p className="text-xs text-slate-500 mb-3">
              Enter the amount paid to clear remaining balance on this invoice.
            </p>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Payment Amount (PKR)</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={paymentAmount}
                  onChange={e => setPaymentAmount(parseFloat(e.target.value) || 0)}
                  className="w-full p-2 border border-slate-200 rounded-lg font-mono font-bold text-sm"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  onClick={() => setPayingPurchaseId(null)}
                  className="flex-1 py-2 bg-slate-100 text-slate-600 rounded-lg font-semibold"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    const target = purchases.find(p => p.id === payingPurchaseId);
                    if (target) handlePayBalance(target);
                  }}
                  className="flex-1 py-2 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-lg"
                >
                  Confirm Payment
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full Invoice Data Modal */}
      {selectedPurchaseDetails && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90dvh] overflow-y-auto p-5 border border-slate-200 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h4 className="font-bold text-sm text-slate-900">
                  Invoice #{selectedPurchaseDetails.invoiceNumber}
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Ref: {selectedPurchaseDetails.purchaseNumber} • Supplier: {selectedPurchaseDetails.supplierName}
                </p>
              </div>
              <button
                onClick={() => setSelectedPurchaseDetails(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Complete Invoice Metadata */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-semibold block">Invoice Date</span>
                <strong className="text-slate-800 font-mono">{selectedPurchaseDetails.purchaseDate}</strong>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-semibold block">Payment Status</span>
                <strong className="text-slate-800">{selectedPurchaseDetails.paymentStatus}</strong>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-semibold block">Payment Mode</span>
                <strong className="text-slate-800">{selectedPurchaseDetails.paymentMethod}</strong>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-semibold block">Recorded By</span>
                <strong className="text-slate-800">{selectedPurchaseDetails.receivedBy}</strong>
              </div>
            </div>

            {/* Totals Strip */}
            <div className="grid grid-cols-3 gap-2 text-xs bg-emerald-50/50 p-3 rounded-xl border border-emerald-200 tabular-nums">
              <div>
                <span className="text-[10px] text-slate-500 block">Total Amount</span>
                <strong className="font-mono text-sm text-slate-900">
                  {formatPKR(selectedPurchaseDetails.totalAmount)}
                </strong>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">Paid Amount</span>
                <strong className="font-mono text-sm text-emerald-700">
                  {formatPKR(selectedPurchaseDetails.paidAmount)}
                </strong>
              </div>
              <div className="text-right">
                <span className="text-[10px] text-slate-500 block">Balance Due</span>
                <strong className="font-mono text-sm text-rose-700">
                  {formatPKR(selectedPurchaseDetails.balanceAmount)}
                </strong>
              </div>
            </div>

            {/* Full Invoice Items Table */}
            <div className="space-y-2 text-xs">
              <span className="font-bold text-slate-700 block">
                Invoice Items ({(selectedPurchaseDetails.items || []).length})
              </span>
              <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-semibold">
                      <th className="py-2 px-3">Item / Description</th>
                      <th className="py-2 px-3">Batch #</th>
                      <th className="py-2 px-3">Expiry</th>
                      <th className="py-2 px-3 text-center">Qty</th>
                      <th className="py-2 px-3 text-right">Rate</th>
                      <th className="py-2 px-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(selectedPurchaseDetails.items || []).map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">
                          {item.medicineName}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-600">
                          {item.batchNumber || '-'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                          {item.expiryDate || '-'}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono font-semibold text-slate-800">
                          {item.quantity}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-700 whitespace-nowrap">
                          {formatPKR(item.purchasePrice)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                          {formatPKR(item.total ?? (item as any).totalCost ?? Number(item.quantity || 0) * Number(item.purchasePrice || 0))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {selectedPurchaseDetails.notes && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                  Invoice Notes / Additional Data
                </span>
                <p className="text-slate-700 whitespace-pre-wrap">{selectedPurchaseDetails.notes}</p>
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-slate-200">
              <span className="text-[11px] text-slate-500">
                Invoice-only record (not added to Medicine Catalogue)
              </span>
              <button
                onClick={() => setSelectedPurchaseDetails(null)}
                className="px-4 py-2 bg-slate-800 text-white rounded-lg text-xs font-bold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Invoice Modal */}
      <NewPurchaseModal
        isOpen={showNewModal}
        onClose={() => setShowNewModal(false)}
      />
    </div>
  );
};
