/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { X, Banknote, AlertCircle, CheckCircle2 } from 'lucide-react';
import { Customer, PaymentMethod, PaymentRecord } from '../../types/pharmacy';
import { useStore } from '../../context/StoreContext';
import { formatPKR, getStoreTodayDateStr } from '../../utils/helpers';

interface ReceivePaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  customer: Customer | null;
  onSuccess?: (payment: PaymentRecord, updatedCustomer: Customer) => void;
}

const PAYMENT_METHODS: Exclude<PaymentMethod, 'Credit'>[] = [
  'Cash',
  'Card',
  'Bank Transfer',
  'EasyPaisa',
  'JazzCash',
];

export const ReceivePaymentModal: React.FC<ReceivePaymentModalProps> = ({
  isOpen,
  onClose,
  customer,
  onSuccess,
}) => {
  const { recordCustomerPayment } = useStore();

  const [amountStr, setAmountStr] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<Exclude<PaymentMethod, 'Credit'>>('Cash');
  const [paymentDate, setPaymentDate] = useState(getStoreTodayDateStr());
  const [remarks, setRemarks] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const lastInitKeyRef = React.useRef<string>('');
  const outstanding = Number(Math.max(0, Number(customer?.outstandingBalance || 0)).toFixed(2));

  useEffect(() => {
    if (!isOpen || !customer) {
      lastInitKeyRef.current = '';
      return;
    }
    const initKey = `${customer.id}`;
    if (lastInitKeyRef.current !== initKey) {
      lastInitKeyRef.current = initKey;
      setAmountStr(outstanding > 0 ? String(outstanding) : '');
      setPaymentMethod('Cash');
      setPaymentDate(getStoreTodayDateStr());
      setRemarks('');
      setErrorMsg('');
      setIsSubmitting(false);
    }
  }, [isOpen, customer?.id, outstanding]);

  if (!isOpen || !customer) return null;

  const parsedAmount = Number(amountStr || 0);
  const projectedRemaining =
    Number.isFinite(parsedAmount) && parsedAmount > 0
      ? Number(Math.max(0, outstanding - parsedAmount).toFixed(2))
      : outstanding;
  const isPartialProjection =
    Number.isFinite(parsedAmount) && parsedAmount > 0 && projectedRemaining > 0.01;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');

    if (outstanding <= 0.009) {
      setErrorMsg('This customer has no outstanding Udhaar balance.');
      return;
    }

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Please enter a valid payment amount greater than zero.');
      return;
    }

    if (parsedAmount > outstanding + 0.01) {
      setErrorMsg(
        `Payment amount cannot exceed total outstanding balance of ${formatPKR(outstanding)}.`
      );
      return;
    }

    setIsSubmitting(true);
    const result = recordCustomerPayment(customer.id, parsedAmount, {
      paymentMethod,
      date: paymentDate,
      remarks: remarks.trim() || undefined,
    });

    if (!result.success || !result.payment || !result.customer) {
      setErrorMsg(result.error || 'Unable to record payment. Please check the amount.');
      setIsSubmitting(false);
      return;
    }

    onClose();
    if (onSuccess) {
      onSuccess(result.payment, result.customer);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl max-w-md w-full max-h-[92dvh] flex flex-col border border-slate-200 shadow-2xl overflow-hidden text-xs">
        <div className="px-5 py-3.5 bg-[#0B191E] text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Banknote className="w-4 h-4 text-emerald-400" />
            <h4 className="font-bold text-sm">Receive Udhaar Payment</h4>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 flex-1 overflow-y-auto">
          {/* Customer Summary */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="font-extrabold text-sm text-slate-900 block">{customer.name}</span>
                <span className="text-[11px] font-mono text-slate-500">ID: {customer.id}</span>
              </div>
              <div className="text-right">
                <span className="text-[10px] uppercase tracking-wider text-slate-500 block">
                  Total Outstanding
                </span>
                <span className="font-mono font-black text-base text-rose-700 tabular-nums">
                  {formatPKR(outstanding)}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600 pt-1 border-t border-slate-200/80">
              <span>Mobile: {customer.phone?.trim() || 'Not provided'}</span>
              <span>Address: {customer.address?.trim() || 'Not provided'}</span>
            </div>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2 font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Amount Input + Quick Fills */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-bold text-slate-700">Payment Amount (PKR) *</label>
              {outstanding > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAmountStr(String(Number((outstanding / 2).toFixed(2))))}
                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[10px]"
                  >
                    50%
                  </button>
                  <button
                    type="button"
                    onClick={() => setAmountStr(String(outstanding))}
                    className="px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-[#0F766E] font-bold text-[10px]"
                  >
                    Full Balance
                  </button>
                </div>
              )}
            </div>
            <input
              type="number"
              step="0.01"
              min="0.01"
              max={outstanding}
              required
              value={amountStr}
              onChange={e => {
                setAmountStr(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder="Enter received amount"
              className="w-full px-3 py-2.5 border border-slate-300 rounded-xl font-mono font-bold text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-slate-700 block mb-1">Payment Method *</label>
              <select
                value={paymentMethod}
                onChange={e => setPaymentMethod(e.target.value as Exclude<PaymentMethod, 'Credit'>)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl font-semibold text-slate-800 bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
              >
                {PAYMENT_METHODS.map(m => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">Payment Date *</label>
              <input
                type="date"
                required
                value={paymentDate}
                onChange={e => setPaymentDate(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl font-mono text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="font-bold text-slate-700 block mb-1">Remarks (Optional)</label>
            <input
              type="text"
              value={remarks}
              onChange={e => setRemarks(e.target.value)}
              placeholder="e.g. Monthly installment / bank ref # / received by hand"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Live Projection */}
          <div
            className={`p-3 rounded-xl border flex items-center justify-between gap-2 tabular-nums ${
              isPartialProjection
                ? 'bg-amber-50/80 border-amber-200'
                : 'bg-emerald-50/70 border-emerald-200'
            }`}
          >
            <div className="flex items-center gap-2">
              <CheckCircle2
                className={`w-4 h-4 shrink-0 ${
                  isPartialProjection ? 'text-amber-700' : 'text-[#0F766E]'
                }`}
              />
              <div>
                <span className="font-semibold text-slate-900 block">
                  Balance After Payment:
                </span>
                <span className="text-[10px] text-slate-600">
                  Will automatically reflect in Today&apos;s Sale &amp; Customer Ledger
                </span>
              </div>
            </div>
            <div className="text-right shrink-0">
              <span
                className={`font-mono font-black text-sm block ${
                  projectedRemaining <= 0.01 ? 'text-emerald-700' : 'text-amber-800'
                }`}
              >
                {projectedRemaining <= 0.01 ? 'Rs. 0.00' : formatPKR(projectedRemaining)}
              </span>
              <span
                className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  projectedRemaining <= 0.01
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {projectedRemaining <= 0.01 ? 'Paid (Settled)' : 'Partial Paid'}
              </span>
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || outstanding <= 0.009}
              className="flex-1 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white font-bold shadow-xs"
            >
              {isSubmitting
                ? 'Saving...'
                : isPartialProjection
                ? 'Confirm Partial Payment'
                : 'Confirm Full Settlement'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
