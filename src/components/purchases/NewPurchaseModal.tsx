/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { X, FileText, Plus, Trash2 } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { PurchaseItem, PaymentMethod } from '../../types/pharmacy';
import { formatPKR, getStoreTodayDateStr } from '../../utils/helpers';

interface NewPurchaseModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const createEmptyInvoiceItem = (): PurchaseItem => ({
  medicineId: '',
  medicineName: '',
  batchNumber: '',
  quantity: 1,
  purchasePrice: 0,
  salePrice: 0,
  mfgDate: '',
  expiryDate: '',
  total: 0,
  skipStockAddition: true,
});

export const NewPurchaseModal: React.FC<NewPurchaseModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { currentUser } = useAuth();
  const { suppliers, addPurchase } = useStore();

  const [supplierId, setSupplierId] = useState(suppliers[0]?.id || 'custom');
  const [customSupplierName, setCustomSupplierName] = useState('');
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => getStoreTodayDateStr());
  const [paymentStatus, setPaymentStatus] = useState<'Paid' | 'Partial' | 'Pending'>('Paid');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Bank Transfer');
  const [paidAmount, setPaidAmount] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<PurchaseItem[]>([createEmptyInvoiceItem()]);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setFormError('');
    if (suppliers.length === 0) {
      setSupplierId('custom');
    } else if (!supplierId || (supplierId !== 'custom' && !suppliers.some(s => s.id === supplierId))) {
      setSupplierId(suppliers[0].id);
    }
  }, [isOpen, suppliers, supplierId]);

  if (!isOpen) return null;

  const handleAddItem = () => {
    setItems(prev => [...prev, createEmptyInvoiceItem()]);
  };

  const handleRemoveItem = (index: number) => {
    setItems(prev => prev.filter((_, i) => i !== index));
  };

  const handleItemChange = (index: number, field: keyof PurchaseItem, value: string | number) => {
    setItems(prev => {
      const updated = [...prev];
      const nextItem: PurchaseItem = {
        ...updated[index],
        [field]: value,
        medicineId: '',
        skipStockAddition: true,
      };
      if (field === 'quantity' || field === 'purchasePrice') {
        const q = Math.max(0, Number(field === 'quantity' ? value : nextItem.quantity) || 0);
        const p = Math.max(0, Number(field === 'purchasePrice' ? value : nextItem.purchasePrice) || 0);
        nextItem.total = Number((q * p).toFixed(2));
      }
      updated[index] = nextItem;
      return updated;
    });
  };

  const totalInvoiceAmount = items.reduce((sum, i) => sum + Number(i.total || 0), 0);

  const resetForm = () => {
    setSupplierInvoiceNumber('');
    setCustomSupplierName('');
    setPurchaseDate(getStoreTodayDateStr());
    setPaymentStatus('Paid');
    setPaymentMethod('Bank Transfer');
    setPaidAmount(0);
    setNotes('');
    setItems([createEmptyInvoiceItem()]);
    setFormError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const isCustomSupplier = supplierId === 'custom' || suppliers.length === 0;
    const matchedSupplier = !isCustomSupplier ? suppliers.find(s => s.id === supplierId) : undefined;
    const finalSupplierName = isCustomSupplier
      ? customSupplierName.trim() || 'Direct Supplier'
      : matchedSupplier?.companyName || 'Direct Supplier';
    const finalSupplierId = matchedSupplier?.id || '';

    const invNumber = supplierInvoiceNumber.trim();
    if (!invNumber) {
      setFormError('Please enter the Invoice / Bill number.');
      return;
    }

    const cleanedItems: PurchaseItem[] = items
      .filter(i => i.medicineName.trim() !== '' || Number(i.total || 0) > 0)
      .map(i => {
        const qty = Math.max(1, Number(i.quantity || 1));
        const rate = Math.max(0, Number(i.purchasePrice || 0));
        return {
          medicineId: '',
          medicineName: i.medicineName.trim() || 'Invoice Item',
          batchNumber: i.batchNumber.trim() || 'N/A',
          quantity: qty,
          purchasePrice: rate,
          salePrice: 0,
          mfgDate: '',
          expiryDate: i.expiryDate || '',
          total: Number((qty * rate).toFixed(2)),
          skipStockAddition: true,
        };
      });

    if (cleanedItems.length === 0) {
      setFormError('Please add at least one invoice item or description.');
      return;
    }

    const finalTotal = Number(cleanedItems.reduce((sum, i) => sum + i.total, 0).toFixed(2));
    const actualPaid =
      paymentStatus === 'Paid'
        ? finalTotal
        : paymentStatus === 'Pending'
        ? 0
        : Math.max(0, Math.min(finalTotal, Number(paidAmount || 0)));

    addPurchase({
      supplierId: finalSupplierId,
      supplierName: finalSupplierName,
      invoiceNumber: invNumber,
      purchaseDate,
      items: cleanedItems,
      totalAmount: finalTotal,
      paidAmount: actualPaid,
      balanceAmount: Number(Math.max(0, finalTotal - actualPaid).toFixed(2)),
      paymentStatus,
      paymentMethod,
      receivedBy: currentUser?.fullName || 'Dr. Abdul Rehman (Owner)',
      notes: notes.trim(),
      invoiceOnly: true,
    });

    resetForm();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4">
      <div className="bg-white rounded-2xl max-w-4xl w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="p-4 bg-[#0B191E] text-white flex items-center justify-between gap-2 shrink-0 border-b border-emerald-500/20">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-white truncate">
                Record Supplier Invoice
              </h3>
              <p className="text-[11px] text-slate-300">
                Saves invoice details, items, and total amount only — does not add to Medicine Catalogue
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 overflow-y-auto text-xs flex-1">
          {formError && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold text-xs">
              {formError}
            </div>
          )}

          {/* Supplier & Invoice Metadata */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Supplier *</label>
              {suppliers.length > 0 ? (
                <select
                  value={supplierId}
                  onChange={e => setSupplierId(e.target.value)}
                  className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs"
                >
                  {suppliers.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.companyName}
                    </option>
                  ))}
                  <option value="custom">+ Enter Supplier Name Manually</option>
                </select>
              ) : (
                <input
                  type="text"
                  required
                  value={customSupplierName}
                  onChange={e => setCustomSupplierName(e.target.value)}
                  placeholder="e.g. GSK Distributor"
                  className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold"
                />
              )}
              {suppliers.length > 0 && supplierId === 'custom' && (
                <input
                  type="text"
                  required
                  value={customSupplierName}
                  onChange={e => setCustomSupplierName(e.target.value)}
                  placeholder="Type supplier name..."
                  className="w-full p-2 mt-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold"
                />
              )}
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Invoice / Bill # *</label>
              <input
                type="text"
                required
                value={supplierInvoiceNumber}
                onChange={e => setSupplierInvoiceNumber(e.target.value)}
                placeholder="e.g. INV-9921"
                className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Invoice Date</label>
              <input
                type="date"
                value={purchaseDate}
                onChange={e => setPurchaseDate(e.target.value)}
                className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Payment Status</label>
              <select
                value={paymentStatus}
                onChange={e => setPaymentStatus(e.target.value as 'Paid' | 'Partial' | 'Pending')}
                className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs font-bold"
              >
                <option value="Paid">Fully Paid</option>
                <option value="Partial">Partial Payment</option>
                <option value="Pending">Pending / Unpaid</option>
              </select>
            </div>
          </div>

          {/* Invoice Line Items (Free-text — Not linked to Medicine Catalogue) */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div>
                <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                  Invoice Items &amp; Details
                </h4>
                <p className="text-[11px] text-slate-500">
                  Saved strictly on this invoice record — will not be added to Medicine Catalogue or stock
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddItem}
                className="min-h-[36px] flex items-center gap-1 px-3 py-1.5 bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold rounded-lg text-xs"
              >
                <Plus className="w-3.5 h-3.5" /> Add Item
              </button>
            </div>

            <div className="space-y-2">
              {items.map((item, index) => (
                <div
                  key={index}
                  className="p-3 bg-white border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                >
                  <div className="sm:col-span-4">
                    <label className="text-[10px] text-slate-500 font-semibold block mb-0.5">
                      Item / Description *
                    </label>
                    <input
                      type="text"
                      required
                      value={item.medicineName}
                      onChange={e => handleItemChange(index, 'medicineName', e.target.value)}
                      placeholder="e.g. Augmentin 625mg / Carton"
                      className="w-full p-2 border border-slate-200 rounded-lg text-xs font-semibold"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="text-[10px] text-slate-500 font-semibold block mb-0.5">
                      Batch # (Optional)
                    </label>
                    <input
                      type="text"
                      value={item.batchNumber}
                      onChange={e => handleItemChange(index, 'batchNumber', e.target.value)}
                      placeholder="e.g. BAT-01"
                      className="w-full p-2 border border-slate-200 rounded-lg text-xs font-mono"
                    />
                  </div>

                  <div className="sm:col-span-1">
                    <label className="text-[10px] text-slate-500 font-semibold block mb-0.5">
                      Qty *
                    </label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={item.quantity}
                      onChange={e => handleItemChange(index, 'quantity', parseInt(e.target.value, 10) || 1)}
                      className="w-full p-2 border border-slate-200 rounded-lg text-xs text-center font-bold"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="text-[10px] text-slate-500 font-semibold block mb-0.5">
                      Unit Amount (PKR) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={item.purchasePrice}
                      onChange={e => handleItemChange(index, 'purchasePrice', parseFloat(e.target.value) || 0)}
                      className="w-full p-2 border border-slate-200 rounded-lg text-xs font-mono"
                    />
                  </div>

                  <div className="sm:col-span-2 flex items-end justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <label className="text-[10px] text-slate-500 font-semibold block mb-0.5">
                        Expiry (Opt.)
                      </label>
                      <input
                        type="date"
                        value={item.expiryDate}
                        onChange={e => handleItemChange(index, 'expiryDate', e.target.value)}
                        className="w-full p-2 border border-slate-200 rounded-lg text-[10px]"
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-1 flex items-center justify-between sm:flex-col sm:items-end gap-1 pt-1 sm:pt-0">
                    <span className="font-mono font-bold text-slate-900 text-xs whitespace-nowrap">
                      {formatPKR(item.total)}
                    </span>
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(index)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded"
                        title="Remove item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Notes / Complete Invoice Data */}
          <div>
            <label className="font-semibold text-slate-700 block mb-1">
              Invoice Notes / Additional Data (Optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Any extra invoice details, discounts, distributor contact, or remarks..."
              className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs"
            />
          </div>

          {/* Payment & Total Summary */}
          <div className="p-4 bg-emerald-50/50 border border-emerald-200 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="text-xs text-slate-600 space-y-1">
              <div>
                <span className="font-semibold text-slate-700">Total Invoice Amount:</span>{' '}
                <strong className="text-base font-black text-slate-900 font-mono tabular-nums">
                  {formatPKR(totalInvoiceAmount)}
                </strong>
              </div>
              {paymentStatus === 'Partial' && (
                <div className="flex flex-wrap items-center gap-2">
                  <span>Paid Now:</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={paidAmount}
                    onChange={e => setPaidAmount(parseFloat(e.target.value) || 0)}
                    className="w-28 p-1.5 bg-white border border-slate-300 rounded font-mono text-xs font-bold"
                  />
                  <span>
                    Balance:{' '}
                    <strong className="tabular-nums">
                      {formatPKR(Math.max(0, totalInvoiceAmount - paidAmount))}
                    </strong>
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <label className="font-semibold text-slate-700 shrink-0">Payment Mode:</label>
              <select
                value={paymentMethod}
                onChange={e => setPaymentMethod(e.target.value as PaymentMethod)}
                className="flex-1 sm:flex-initial min-h-[38px] p-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold"
              >
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Cash">Cash</option>
                <option value="Card">Corporate Card</option>
                <option value="EasyPaisa">EasyPaisa</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[42px] py-2.5 bg-slate-100 hover:bg-slate-200 rounded-xl font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 min-h-[42px] py-2.5 px-3 bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold rounded-xl shadow-xs"
            >
              Save Supplier Invoice
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
