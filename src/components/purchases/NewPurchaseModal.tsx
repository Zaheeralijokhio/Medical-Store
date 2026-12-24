/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { X, FileText } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { PaymentMethod } from '../../types/pharmacy';
import { formatPKR, getStoreTodayDateStr } from '../../utils/helpers';

interface NewPurchaseModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const NewPurchaseModal: React.FC<NewPurchaseModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { currentUser } = useAuth();
  const { addPurchase } = useStore();

  const [supplierName, setSupplierName] = useState('');
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => getStoreTodayDateStr());
  const [totalAmount, setTotalAmount] = useState<string>('');
  const [paymentStatus, setPaymentStatus] = useState<'Paid' | 'Partial' | 'Pending'>('Paid');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Bank Transfer');
  const [paidAmount, setPaidAmount] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setFormError('');
  }, [isOpen]);

  if (!isOpen) return null;

  const parsedTotal = Math.max(0, Number(parseFloat(totalAmount) || 0));
  const parsedPaid =
    paymentStatus === 'Paid'
      ? parsedTotal
      : paymentStatus === 'Pending'
      ? 0
      : Math.max(0, Math.min(parsedTotal, Number(parseFloat(paidAmount) || 0)));
  const remainingBalance = Number(Math.max(0, parsedTotal - parsedPaid).toFixed(2));

  const resetForm = () => {
    setSupplierName('');
    setSupplierInvoiceNumber('');
    setPurchaseDate(getStoreTodayDateStr());
    setTotalAmount('');
    setPaymentStatus('Paid');
    setPaymentMethod('Bank Transfer');
    setPaidAmount('');
    setNotes('');
    setFormError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanSupplier = supplierName.trim();
    const invNumber = supplierInvoiceNumber.trim();
    if (!cleanSupplier) {
      setFormError('Please enter the supplier or vendor name.');
      return;
    }
    if (!invNumber) {
      setFormError('Please enter the invoice or bill number.');
      return;
    }
    if (!Number.isFinite(parsedTotal) || parsedTotal <= 0) {
      setFormError('Please enter a valid total invoice bill amount greater than 0.');
      return;
    }

    const finalTotal = Number(parsedTotal.toFixed(2));
    const finalPaid = Number(parsedPaid.toFixed(2));
    const finalBalance = Number(Math.max(0, finalTotal - finalPaid).toFixed(2));
    const computedStatus: 'Paid' | 'Partial' | 'Pending' =
      finalBalance <= 0 ? 'Paid' : finalPaid > 0 ? 'Partial' : 'Pending';

    addPurchase({
      supplierId: '',
      supplierName: cleanSupplier,
      invoiceNumber: invNumber,
      purchaseDate,
      items: [],
      totalAmount: finalTotal,
      paidAmount: finalPaid,
      balanceAmount: finalBalance,
      paymentStatus: computedStatus,
      paymentMethod,
      receivedBy: currentUser?.fullName || 'Dr. Abdul Rehman (Owner)',
      notes: notes.trim(),
      invoiceOnly: true,
    });

    resetForm();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-2xl max-w-2xl w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="p-3.5 sm:p-4 bg-[#0B191E] text-white flex items-start sm:items-center justify-between gap-2 shrink-0 border-b border-emerald-500/20">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-white leading-snug">
                Record Cumulative Invoice Bill
              </h3>
              <p className="text-[11px] text-slate-300 leading-snug mt-0.5">
                Standalone invoice record — not linked to medicines, stock, suppliers, payments, or dashboard totals
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/10 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form */}
        <form onSubmit={handleSubmit} className="p-3.5 sm:p-5 space-y-3.5 sm:space-y-4 overflow-y-auto overscroll-contain text-xs flex-1">
          {formError && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold text-xs">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Supplier / Vendor Name *
              </label>
              <input
                type="text"
                required
                value={supplierName}
                onChange={e => setSupplierName(e.target.value)}
                placeholder="e.g. GSK Distributor"
                className="w-full min-h-[44px] px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-xs font-semibold focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Invoice / Bill Number *
              </label>
              <input
                type="text"
                required
                value={supplierInvoiceNumber}
                onChange={e => setSupplierInvoiceNumber(e.target.value)}
                placeholder="e.g. INV-9921"
                className="w-full min-h-[44px] px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-xs font-mono font-bold focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Invoice Date *
              </label>
              <input
                type="date"
                required
                value={purchaseDate}
                onChange={e => setPurchaseDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-xs focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Cumulative Total Bill Amount (PKR) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={totalAmount}
                onChange={e => setTotalAmount(e.target.value)}
                placeholder="e.g. 45000"
                className="w-full min-h-[44px] px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-sm font-mono font-black text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Payment Status
              </label>
              <select
                value={paymentStatus}
                onChange={e => setPaymentStatus(e.target.value as 'Paid' | 'Partial' | 'Pending')}
                className="w-full min-h-[44px] px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-xs font-bold focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
              >
                <option value="Paid">Fully Paid</option>
                <option value="Partial">Partial Payment</option>
                <option value="Pending">Pending / Unpaid</option>
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Payment Mode
              </label>
              <select
                value={paymentMethod}
                onChange={e => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full min-h-[44px] px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-base sm:text-xs font-semibold focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
              >
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Cash">Cash</option>
                <option value="Card">Corporate Card</option>
                <option value="JazzCash">JazzCash</option>
                <option value="EasyPaisa">EasyPaisa</option>
              </select>
            </div>
          </div>

          {paymentStatus === 'Partial' && (
            <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
                <label className="font-semibold text-slate-700 shrink-0">Paid Now (PKR):</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  max={parsedTotal || undefined}
                  value={paidAmount}
                  onChange={e => setPaidAmount(e.target.value)}
                  placeholder="0"
                  className="w-full sm:w-36 min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-base sm:text-xs font-bold"
                />
              </div>
              <div className="text-xs text-slate-700 tabular-nums">
                Remaining Balance:{' '}
                <strong className="font-mono text-rose-700">
                  {formatPKR(remainingBalance)}
                </strong>
              </div>
            </div>
          )}

          <div>
            <label className="font-semibold text-slate-700 block mb-1">
              Invoice Notes / Bill Details (Optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Write any bill details, discounts, distributor contact, cheque #, or remarks..."
              className="w-full p-3 bg-white border border-slate-200 rounded-xl text-base sm:text-xs focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Summary Strip */}
          <div className="p-3.5 bg-emerald-50/60 border border-emerald-200 rounded-xl grid grid-cols-1 min-[400px]:grid-cols-3 gap-1.5 min-[400px]:gap-2 tabular-nums">
            <div className="flex items-center justify-between min-[400px]:block min-w-0">
              <span className="text-[10px] font-semibold text-slate-500 uppercase block">Total Bill</span>
              <strong className="text-sm sm:text-base font-black text-slate-900 font-mono break-words">
                {formatPKR(parsedTotal)}
              </strong>
            </div>
            <div className="flex items-center justify-between min-[400px]:block min-w-0">
              <span className="text-[10px] font-semibold text-slate-500 uppercase block">Paid</span>
              <strong className="text-sm sm:text-base font-black text-emerald-700 font-mono break-words">
                {formatPKR(parsedPaid)}
              </strong>
            </div>
            <div className="flex items-center justify-between min-[400px]:block min-[400px]:text-right min-w-0">
              <span className="text-[10px] font-semibold text-slate-500 uppercase block">Balance</span>
              <strong className="text-sm sm:text-base font-black text-rose-700 font-mono break-words">
                {formatPKR(remainingBalance)}
              </strong>
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2 safe-area-pb">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:flex-1 min-h-[44px] py-2.5 bg-slate-100 hover:bg-slate-200 rounded-xl font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="w-full sm:flex-1 min-h-[44px] py-2.5 px-3 bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold rounded-xl shadow-xs"
            >
              Save Invoice Bill
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
