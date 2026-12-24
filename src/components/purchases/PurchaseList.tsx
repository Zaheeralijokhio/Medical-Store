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
  Pencil,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { PaymentMethod, Purchase } from '../../types/pharmacy';
import { formatPKR, exportToCSV, getStoreTodayDateStr } from '../../utils/helpers';
import { NewPurchaseModal } from './NewPurchaseModal';

export const PurchaseList: React.FC = () => {
  const { currentUser } = useAuth();
  const isAdmin = currentUser?.role === 'admin' || currentUser?.id === 'usr-owner-1';
  const { purchases, recordPurchasePayment, updatePurchase, deletePurchase } = useStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [showNewModal, setShowNewModal] = useState(false);
  const [selectedPurchaseDetails, setSelectedPurchaseDetails] = useState<Purchase | null>(null);
  const [paymentAmount, setPaymentAmount] = useState<number>(0);
  const [payingPurchaseId, setPayingPurchaseId] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState('');

  // Edit & Delete modals state (Admin only)
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [editSupplierName, setEditSupplierName] = useState('');
  const [editInvoiceNumber, setEditInvoiceNumber] = useState('');
  const [editPurchaseDate, setEditPurchaseDate] = useState('');
  const [editTotalAmount, setEditTotalAmount] = useState('');
  const [editPaymentStatus, setEditPaymentStatus] = useState<'Paid' | 'Partial' | 'Pending'>('Paid');
  const [editPaidAmount, setEditPaidAmount] = useState('');
  const [editPaymentMethod, setEditPaymentMethod] = useState<PaymentMethod>('Bank Transfer');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState('');

  const [deletingPurchase, setDeletingPurchase] = useState<Purchase | null>(null);
  const [actionError, setActionError] = useState('');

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

  // Aggregations (standalone on this page only)
  const totalPurchased = purchases.reduce((sum, p) => sum + Number(p.totalAmount || 0), 0);
  const totalPaid = purchases.reduce((sum, p) => sum + Number(p.paidAmount || 0), 0);
  const totalPending = purchases.reduce((sum, p) => sum + Number(p.balanceAmount || 0), 0);

  const handleExportCSV = () => {
    const rows = filteredPurchases.map(p => ({
      InvoiceNumber: p.invoiceNumber,
      ReferenceNumber: p.purchaseNumber,
      Supplier: p.supplierName,
      InvoiceDate: p.purchaseDate,
      TotalBillAmount: p.totalAmount,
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
    setPaymentError('');
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      setPaymentError('Please enter a payment amount greater than 0.');
      return;
    }
    if (paymentAmount > Number(purchase.balanceAmount || 0) + 0.01) {
      setPaymentError(`Payment cannot exceed the remaining balance (${formatPKR(purchase.balanceAmount)}).`);
      return;
    }
    recordPurchasePayment(purchase.id, paymentAmount);
    setPayingPurchaseId(null);
    setPaymentAmount(0);
  };

  const openEditModal = (p: Purchase) => {
    setEditError('');
    setActionError('');
    setEditingPurchase(p);
    setEditSupplierName(p.supplierName || '');
    setEditInvoiceNumber(p.invoiceNumber || '');
    setEditPurchaseDate(String(p.purchaseDate || getStoreTodayDateStr()).slice(0, 10));
    setEditTotalAmount(String(p.totalAmount ?? ''));
    const status: 'Paid' | 'Partial' | 'Pending' =
      p.paymentStatus === 'Paid' || p.paymentStatus === 'Partial' || p.paymentStatus === 'Pending'
        ? p.paymentStatus
        : Number(p.balanceAmount || 0) <= 0.01
        ? 'Paid'
        : Number(p.paidAmount || 0) > 0
        ? 'Partial'
        : 'Pending';
    setEditPaymentStatus(status);
    setEditPaidAmount(String(p.paidAmount ?? ''));
    setEditPaymentMethod(p.paymentMethod || 'Bank Transfer');
    setEditNotes(p.notes || '');
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPurchase) return;
    setEditError('');

    const parsedTotal = Math.max(0, Number(parseFloat(editTotalAmount) || 0));
    const parsedPaid =
      editPaymentStatus === 'Paid'
        ? parsedTotal
        : editPaymentStatus === 'Pending'
        ? 0
        : Math.max(0, Math.min(parsedTotal, Number(parseFloat(editPaidAmount) || 0)));

    const res = updatePurchase(editingPurchase.id, {
      supplierName: editSupplierName,
      invoiceNumber: editInvoiceNumber,
      purchaseDate: editPurchaseDate,
      totalAmount: parsedTotal,
      paidAmount: parsedPaid,
      paymentMethod: editPaymentMethod,
      notes: editNotes,
    });

    if (!res.success) {
      setEditError(res.error || 'Could not update invoice bill.');
      return;
    }

    setEditingPurchase(null);
  };

  const handleConfirmDelete = () => {
    if (!deletingPurchase) return;
    setActionError('');
    const res = deletePurchase(deletingPurchase.id);
    if (!res.success) {
      setActionError(res.error || 'Could not delete invoice bill.');
      setDeletingPurchase(null);
      return;
    }
    if (selectedPurchaseDetails?.id === deletingPurchase.id) {
      setSelectedPurchaseDetails(null);
    }
    setDeletingPurchase(null);
  };

  const parsedEditTotal = Math.max(0, Number(parseFloat(editTotalAmount) || 0));
  const parsedEditPaid =
    editPaymentStatus === 'Paid'
      ? parsedEditTotal
      : editPaymentStatus === 'Pending'
      ? 0
      : Math.max(0, Math.min(parsedEditTotal, Number(parseFloat(editPaidAmount) || 0)));
  const computedEditBalance = Number(Math.max(0, parsedEditTotal - parsedEditPaid).toFixed(2));

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pro-card p-3.5 sm:p-4">
        <div className="min-w-0">
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <FileText className="w-5 h-5 text-[#0F766E] shrink-0" />
            <span>Supplier Invoices</span>
          </h3>
          <p className="text-xs text-slate-500 leading-snug mt-0.5">
            Standalone cumulative invoice bills — does not affect Medicine Catalogue, Stock, Suppliers, Payments, or Dashboard
          </p>
        </div>

        <div className="grid grid-cols-1 min-[390px]:grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={handleExportCSV}
            className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition-colors min-h-[44px] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" /> Export CSV
          </button>

          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-xs shadow-xs transition-colors min-h-[44px] whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" /> Record New Invoice
          </button>
        </div>
      </div>

      {actionError && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-between gap-2">
          <span className="min-w-0 break-words">{actionError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setActionError('')}
            className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-rose-500 hover:text-rose-800 hover:bg-rose-100 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
        <div className="p-3.5 sm:p-4 pro-card min-w-0 min-[360px]:col-span-2 sm:col-span-1">
          <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
            Total Invoice Bills
          </span>
          <h4 className="text-lg sm:text-xl font-black text-slate-900 mt-1 tabular-nums break-words">
            {formatPKR(totalPurchased)}
          </h4>
          <span className="text-[11px] text-slate-400">
            {purchases.length} cumulative invoice{purchases.length !== 1 ? 's' : ''}
          </span>
        </div>

        <div className="p-3.5 sm:p-4 pro-card min-w-0">
          <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
            Total Paid
          </span>
          <h4 className="text-base sm:text-xl font-black text-emerald-700 mt-1 tabular-nums break-words">
            {formatPKR(totalPaid)}
          </h4>
          <span className="text-[11px] text-slate-400">Paid across bills</span>
        </div>

        <div className="p-3.5 sm:p-4 pro-card min-w-0">
          <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
            Outstanding
          </span>
          <h4 className="text-base sm:text-xl font-black text-rose-700 mt-1 tabular-nums break-words">
            {formatPKR(totalPending)}
          </h4>
          <span className="text-[11px] text-slate-400">Unpaid balance</span>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="p-3.5 sm:p-4 pro-card space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search invoice #, ref #, supplier, notes..."
              className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500 min-h-[44px]"
            />
          </div>

          <div>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-xs text-slate-700 focus:bg-white font-semibold min-h-[44px]"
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
            <p className="text-xs">No invoice bills found matching your search.</p>
          </div>
        ) : (
          filteredPurchases.map(p => (
            <div key={p.id} className="pro-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono font-bold text-xs text-[#0F766E] block">
                    Invoice #{p.invoiceNumber}
                  </span>
                  <h4 className="font-bold text-sm text-slate-900 break-words leading-snug mt-0.5">
                    {p.supplierName}
                  </h4>
                  <p className="text-[11px] text-slate-500 break-words">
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

              <div className="grid grid-cols-1 min-[340px]:grid-cols-3 gap-2 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100 tabular-nums">
                <div className="min-w-0">
                  <span className="text-[10px] text-slate-400 block">Total Bill</span>
                  <strong className="font-mono text-[11px] text-slate-900 break-words">{formatPKR(p.totalAmount)}</strong>
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] text-slate-400 block">Paid</span>
                  <strong className="font-mono text-[11px] text-emerald-700 break-words">{formatPKR(p.paidAmount)}</strong>
                </div>
                <div className="min-w-0 min-[340px]:text-right">
                  <span className="text-[10px] text-slate-400 block">Balance</span>
                  <strong className="font-mono text-[11px] text-rose-700 break-words">
                    {p.balanceAmount > 0 ? formatPKR(p.balanceAmount) : 'Rs. 0'}
                  </strong>
                </div>
              </div>

              {p.notes && (
                <p className="text-[11px] text-slate-600 line-clamp-2 break-words">{p.notes}</p>
              )}

              <div className="space-y-2">
                {p.balanceAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentError('');
                      setPayingPurchaseId(p.id);
                      setPaymentAmount(p.balanceAmount);
                    }}
                    className="w-full py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-xs min-h-[44px] transition-colors"
                  >
                    Pay Balance
                  </button>
                )}
                <div className={`grid gap-2 ${isAdmin ? 'grid-cols-1 min-[340px]:grid-cols-3' : 'grid-cols-1'}`}>
                  <button
                    type="button"
                    onClick={() => setSelectedPurchaseDetails(p)}
                    className="py-2.5 px-1.5 min-[380px]:px-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-[11px] min-[380px]:text-xs flex items-center justify-center gap-1 min-h-[44px] transition-colors whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                    <span>View</span>
                  </button>
                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        className="py-2.5 px-1.5 min-[380px]:px-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 font-semibold text-[11px] min-[380px]:text-xs flex items-center justify-center gap-1 min-h-[44px] transition-colors whitespace-nowrap"
                      >
                        <Pencil className="w-3.5 h-3.5 shrink-0" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActionError('');
                          setDeletingPurchase(p);
                        }}
                        className="py-2.5 px-1.5 min-[380px]:px-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-[11px] min-[380px]:text-xs flex items-center justify-center gap-1 min-h-[44px] transition-colors whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Delete</span>
                      </button>
                    </>
                  )}
                </div>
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
                <th className="py-3 px-3">Supplier / Vendor</th>
                <th className="py-3 px-3 text-right">Total Bill</th>
                <th className="py-3 px-3 text-right">Paid</th>
                <th className="py-3 px-3 text-right">Balance</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPurchases.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    No invoice bills found matching your search.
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
                              setPaymentError('');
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
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] cursor-pointer"
                          title="View Complete Invoice Bill Data"
                        >
                          <Eye className="w-3.5 h-3.5" /> View
                        </button>
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 font-semibold text-[11px] cursor-pointer"
                              title="Edit Invoice Bill"
                            >
                              <Pencil className="w-3.5 h-3.5" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActionError('');
                                setDeletingPurchase(p);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-[11px] cursor-pointer"
                              title="Delete Invoice Bill"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pay Balance Modal */}
      {payingPurchaseId && (() => {
        const payingTarget = purchases.find(p => p.id === payingPurchaseId) || null;
        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4">
            <div className="bg-white rounded-2xl max-w-sm w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-4 sm:p-5 border border-slate-200 shadow-2xl">
              <h4 className="font-bold text-sm text-slate-900 mb-2">Update Invoice Bill Payment</h4>
              <p className="text-xs text-slate-500 mb-3 leading-snug">
                Enter the amount paid toward this invoice bill balance. This only updates this invoice record.
              </p>
              {payingTarget && (
                <div className="mb-3 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs tabular-nums">
                  <span className="text-slate-500">Remaining Balance</span>
                  <strong className="font-mono text-rose-700">{formatPKR(payingTarget.balanceAmount)}</strong>
                </div>
              )}
              {paymentError && (
                <div className="mb-3 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {paymentError}
                </div>
              )}
              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Payment Amount (PKR)</label>
                  <input
                    type="number"
                    min="0.01"
                    max={payingTarget ? payingTarget.balanceAmount : undefined}
                    step="0.01"
                    value={paymentAmount || ''}
                    onChange={e => {
                      setPaymentError('');
                      setPaymentAmount(parseFloat(e.target.value) || 0);
                    }}
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl font-mono font-bold text-base sm:text-sm"
                  />
                </div>
                <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentError('');
                      setPayingPurchaseId(null);
                    }}
                    className="w-full sm:flex-1 min-h-[44px] py-2.5 bg-slate-100 text-slate-600 rounded-xl font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (payingTarget) handlePayBalance(payingTarget);
                    }}
                    className="w-full sm:flex-1 min-h-[44px] py-2.5 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl"
                  >
                    Confirm Payment
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Full Invoice Bill Details Modal */}
      {selectedPurchaseDetails && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-4 sm:p-5 border border-slate-200 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="min-w-0">
                <h4 className="font-bold text-sm text-slate-900 break-words">
                  Invoice Bill #{selectedPurchaseDetails.invoiceNumber}
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5 break-words">
                  Ref: {selectedPurchaseDetails.purchaseNumber} • Supplier: {selectedPurchaseDetails.supplierName}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setSelectedPurchaseDetails(null)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Complete Invoice Metadata */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
              <div className="min-w-0">
                <span className="text-[10px] text-slate-400 uppercase font-semibold block">Invoice Date</span>
                <strong className="text-slate-800 font-mono break-words">{selectedPurchaseDetails.purchaseDate}</strong>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] text-slate-400 uppercase font-semibold block">Payment Status</span>
                <strong className="text-slate-800">{selectedPurchaseDetails.paymentStatus}</strong>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] text-slate-400 uppercase font-semibold block">Payment Mode</span>
                <strong className="text-slate-800 break-words">{selectedPurchaseDetails.paymentMethod}</strong>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] text-slate-400 uppercase font-semibold block">Recorded By</span>
                <strong className="text-slate-800 break-words">{selectedPurchaseDetails.receivedBy}</strong>
              </div>
            </div>

            {/* Totals Strip */}
            <div className="grid grid-cols-1 min-[400px]:grid-cols-3 gap-1.5 min-[400px]:gap-2 text-xs bg-emerald-50/50 p-3 rounded-xl border border-emerald-200 tabular-nums">
              <div className="flex items-center justify-between min-[400px]:block min-w-0">
                <span className="text-[10px] text-slate-500 block">Total Bill</span>
                <strong className="font-mono text-sm text-slate-900 break-words">
                  {formatPKR(selectedPurchaseDetails.totalAmount)}
                </strong>
              </div>
              <div className="flex items-center justify-between min-[400px]:block min-w-0">
                <span className="text-[10px] text-slate-500 block">Paid Amount</span>
                <strong className="font-mono text-sm text-emerald-700 break-words">
                  {formatPKR(selectedPurchaseDetails.paidAmount)}
                </strong>
              </div>
              <div className="flex items-center justify-between min-[400px]:block min-[400px]:text-right min-w-0">
                <span className="text-[10px] text-slate-500 block">Balance Due</span>
                <strong className="font-mono text-sm text-rose-700 break-words">
                  {formatPKR(selectedPurchaseDetails.balanceAmount)}
                </strong>
              </div>
            </div>

            {/* Legacy items if any exist on older records */}
            {(selectedPurchaseDetails.items || []).length > 0 && (
              <div className="space-y-2 text-xs">
                <span className="font-bold text-slate-700 block">
                  Recorded Lines ({(selectedPurchaseDetails.items || []).length})
                </span>
                <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-56 overflow-y-auto">
                  <table className="w-full text-left text-xs min-w-[360px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-semibold">
                        <th className="py-2 px-3">Description</th>
                        <th className="py-2 px-3 text-center">Qty</th>
                        <th className="py-2 px-3 text-right">Rate</th>
                        <th className="py-2 px-3 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(selectedPurchaseDetails.items || []).map((item, idx) => (
                        <tr key={idx}>
                          <td className="py-2 px-3 font-semibold text-slate-900">{item.medicineName}</td>
                          <td className="py-2 px-3 text-center font-mono">{item.quantity}</td>
                          <td className="py-2 px-3 text-right font-mono">{formatPKR(item.purchasePrice)}</td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                            {formatPKR(item.total ?? (item as any).totalCost ?? Number(item.quantity || 0) * Number(item.purchasePrice || 0))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {selectedPurchaseDetails.notes ? (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                  Invoice Notes / Bill Details
                </span>
                <p className="text-slate-700 whitespace-pre-wrap break-words">{selectedPurchaseDetails.notes}</p>
              </div>
            ) : null}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-200">
              <span className="text-[11px] text-slate-500 leading-snug">
                Standalone cumulative bill (not linked to other store data)
              </span>
              <button
                type="button"
                onClick={() => setSelectedPurchaseDetails(null)}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 bg-slate-800 text-white rounded-xl text-xs font-bold shrink-0"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Invoice Bill Modal (Admin only) */}
      {editingPurchase && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
            <div className="p-3.5 sm:p-4 bg-[#0B191E] text-white flex items-start sm:items-center justify-between gap-2 shrink-0 border-b border-emerald-500/20">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <Pencil className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
                <div className="min-w-0">
                  <h3 className="font-bold text-sm text-white leading-snug break-words">
                    Edit Invoice Bill #{editingPurchase.invoiceNumber}
                  </h3>
                  <p className="text-[11px] text-slate-300 leading-snug mt-0.5">
                    Ref: {editingPurchase.purchaseNumber} — updates only this standalone bill
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setEditingPurchase(null)}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 rounded-lg shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-3.5 sm:p-5 overflow-y-auto overscroll-contain space-y-3.5 sm:space-y-4 text-xs flex-1">
              {editError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                  {editError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Supplier / Vendor Name</label>
                  <input
                    type="text"
                    value={editSupplierName}
                    onChange={e => setEditSupplierName(e.target.value)}
                    required
                    className="w-full min-h-[44px] px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Invoice / Bill Number</label>
                  <input
                    type="text"
                    value={editInvoiceNumber}
                    onChange={e => setEditInvoiceNumber(e.target.value)}
                    required
                    className="w-full min-h-[44px] px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-base sm:text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Invoice Date</label>
                  <input
                    type="date"
                    value={editPurchaseDate}
                    onChange={e => setEditPurchaseDate(e.target.value)}
                    required
                    className="w-full min-h-[44px] px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-base sm:text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Cumulative Total Bill Amount (PKR)</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={editTotalAmount}
                    onChange={e => setEditTotalAmount(e.target.value)}
                    required
                    className="w-full min-h-[44px] px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-base sm:text-sm focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Payment Status</label>
                  <select
                    value={editPaymentStatus}
                    onChange={e => setEditPaymentStatus(e.target.value as 'Paid' | 'Partial' | 'Pending')}
                    className="w-full min-h-[44px] px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-base sm:text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="Paid">Paid (Full)</option>
                    <option value="Partial">Partial Payment</option>
                    <option value="Pending">Pending / Unpaid</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Payment Mode</label>
                  <select
                    value={editPaymentMethod}
                    onChange={e => setEditPaymentMethod(e.target.value as PaymentMethod)}
                    className="w-full min-h-[44px] px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-base sm:text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cash">Cash</option>
                    <option value="Card">Card</option>
                    <option value="JazzCash">JazzCash</option>
                    <option value="EasyPaisa">EasyPaisa</option>
                  </select>
                </div>
              </div>

              {editPaymentStatus === 'Partial' && (
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Paid Amount (PKR)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    max={parsedEditTotal || undefined}
                    value={editPaidAmount}
                    onChange={e => setEditPaidAmount(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-base sm:text-sm focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              )}

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Notes / Bill Details (Optional)</label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={e => setEditNotes(e.target.value)}
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 min-[400px]:grid-cols-3 gap-1.5 min-[400px]:gap-2 bg-slate-50 border border-slate-200 p-3 rounded-xl tabular-nums">
                <div className="flex items-center justify-between min-[400px]:block min-w-0">
                  <span className="text-[10px] text-slate-500 block">Total Bill</span>
                  <strong className="font-mono text-slate-900 text-xs sm:text-sm break-words">{formatPKR(parsedEditTotal)}</strong>
                </div>
                <div className="flex items-center justify-between min-[400px]:block min-w-0">
                  <span className="text-[10px] text-slate-500 block">Paid</span>
                  <strong className="font-mono text-emerald-700 text-xs sm:text-sm break-words">{formatPKR(parsedEditPaid)}</strong>
                </div>
                <div className="flex items-center justify-between min-[400px]:block min-[400px]:text-right min-w-0">
                  <span className="text-[10px] text-slate-500 block">Balance</span>
                  <strong className="font-mono text-rose-700 text-xs sm:text-sm break-words">{formatPKR(computedEditBalance)}</strong>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row items-center gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingPurchase(null)}
                  className="w-full sm:flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="w-full sm:flex-1 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold min-h-[44px]"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Invoice Confirmation Modal (Admin only) */}
      {deletingPurchase && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-4 sm:p-5 border border-slate-200 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-100 text-rose-700 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h4 className="font-bold text-sm text-slate-900">Delete Invoice Bill?</h4>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed break-words">
                  This permanently deletes Invoice <strong>#{deletingPurchase.invoiceNumber}</strong> ({deletingPurchase.supplierName}, {formatPKR(deletingPurchase.totalAmount)}). Medicines, stock, suppliers, and P&amp;L are not affected.
                </p>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 shrink-0">Ref #</span>
                <span className="font-mono font-semibold text-slate-800 break-all text-right">{deletingPurchase.purchaseNumber}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 shrink-0">Date</span>
                <span className="font-mono text-slate-800">{deletingPurchase.purchaseDate}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 shrink-0">Total Bill</span>
                <span className="font-mono font-bold text-slate-900 tabular-nums">{formatPKR(deletingPurchase.totalAmount)}</span>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-center gap-2">
              <button
                type="button"
                onClick={() => setDeletingPurchase(null)}
                className="w-full sm:flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs min-h-[44px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="w-full sm:flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs min-h-[44px]"
              >
                Delete Invoice
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Cumulative Invoice Bill Modal */}
      <NewPurchaseModal
        isOpen={showNewModal}
        onClose={() => setShowNewModal(false)}
      />
    </div>
  );
};
