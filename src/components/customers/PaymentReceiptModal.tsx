/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Printer, Download, X, CheckCircle2, Receipt } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { Customer, PaymentRecord, StoreSettings } from '../../types/pharmacy';
import { formatPKR } from '../../utils/helpers';

interface PaymentReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  payment: PaymentRecord | null;
  customer: Customer | null;
  settings: StoreSettings;
}

export const PaymentReceiptModal: React.FC<PaymentReceiptModalProps> = ({
  isOpen,
  onClose,
  payment,
  customer,
  settings,
}) => {
  if (!isOpen || !payment) return null;

  const storeName = String(settings?.storeName || 'PharmaCare Medical & General Store').trim();
  const addressParts = [settings?.storeAddress?.trim(), settings?.city?.trim()].filter(Boolean);
  const fullAddress = addressParts.join(', ');
  const phone = String(settings?.phone || '').trim();
  const receiptNo = payment.receiptNumber || `RCP-${payment.id.slice(-6).toUpperCase()}`;
  const balanceBefore =
    payment.balanceBefore !== undefined && payment.balanceBefore !== null
      ? Number(payment.balanceBefore)
      : Number(customer?.outstandingBalance || 0) + Number(payment.amount || 0);
  const balanceAfter =
    payment.balanceAfter !== undefined && payment.balanceAfter !== null
      ? Number(payment.balanceAfter)
      : Math.max(0, balanceBefore - Number(payment.amount || 0));

  const customerName = customer?.name || payment.partyName || 'Customer';
  const customerId = customer?.id || payment.partyId || '';
  const customerPhone = customer?.phone?.trim() || '';
  const customerAddress = customer?.address?.trim() || '';

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPDF = () => {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a5',
    });

    const pageWidth = 148;
    const margin = 12;
    let y = 14;

    doc.setFillColor(11, 25, 30);
    doc.rect(0, 0, pageWidth, 26, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.text(storeName, pageWidth / 2, 10, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(167, 243, 208);
    if (fullAddress) {
      doc.text(fullAddress, pageWidth / 2, 15.5, { align: 'center' });
    }
    if (phone) {
      doc.text(`Ph: ${phone}`, pageWidth / 2, 20.5, { align: 'center' });
    }

    y = 34;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 118, 110);
    doc.text('CUSTOMER UDHAAR PAYMENT RECEIPT', pageWidth / 2, y, { align: 'center' });
    y += 6;

    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y, pageWidth - margin, y);
    y += 6;

    const addRow = (label: string, val: string, boldVal = false) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(71, 85, 105);
      doc.text(label, margin, y);
      doc.setFont('helvetica', boldVal ? 'bold' : 'normal');
      doc.setTextColor(15, 23, 42);
      doc.text(val, pageWidth - margin, y, { align: 'right' });
      y += 6;
    };

    addRow('Receipt #:', receiptNo, true);
    addRow('Payment Date:', `${payment.date} ${payment.time ? payment.time.slice(0, 5) : ''}`.trim());
    addRow('Customer Name:', customerName, true);
    if (customerId) addRow('Customer ID:', customerId);
    if (customerPhone) addRow('Mobile Number:', customerPhone);
    if (customerAddress) addRow('Address:', customerAddress.slice(0, 38));
    addRow('Payment Method:', payment.paymentMethod, true);
    if (payment.createdByName) addRow('Received By:', payment.createdByName);

    y += 2;
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(15, 118, 110);
    doc.rect(margin, y, pageWidth - margin * 2, 26, 'FD');
    y += 7;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text('Previous Outstanding Balance:', margin + 4, y);
    doc.text(formatPKR(balanceBefore), pageWidth - margin - 4, y, { align: 'right' });
    y += 6.5;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 118, 110);
    doc.text('Amount Received:', margin + 4, y);
    doc.text(formatPKR(payment.amount), pageWidth - margin - 4, y, { align: 'right' });
    y += 6.5;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(balanceAfter <= 0.01 ? 15 : 190, balanceAfter <= 0.01 ? 118 : 18, balanceAfter <= 0.01 ? 110 : 60);
    doc.text('Remaining Balance:', margin + 4, y);
    doc.text(balanceAfter <= 0.01 ? 'Rs. 0.00 (SETTLED)' : formatPKR(balanceAfter), pageWidth - margin - 4, y, { align: 'right' });
    y += 12;

    if (payment.remarks) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(`Remarks: ${payment.remarks}`, margin, y, { maxWidth: pageWidth - margin * 2 });
      y += 8;
    }

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, pageWidth - margin, y);
    y += 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Thank you for your payment. Computer-generated receipt.', pageWidth / 2, y, { align: 'center' });

    doc.save(`Payment_Receipt_${receiptNo}.pdf`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 print-invoice-modal">
      <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Toolbar */}
        <div className="px-4 py-3 bg-[#0B191E] text-white flex items-center justify-between no-print shrink-0">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-emerald-400" />
            <span className="font-bold text-sm">Payment Receipt</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePrint}
              className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            <button
              type="button"
              onClick={handleDownloadPDF}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-slate-950 text-xs font-bold flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" /> PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              aria-label="Close receipt"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Receipt Body */}
        <div className="p-5 overflow-y-auto print-invoice-paper text-xs space-y-4">
          <div className="text-center border-b border-dashed border-slate-300 pb-3">
            <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold mb-2">
              <CheckCircle2 className="w-3 h-3" /> PAYMENT CONFIRMED
            </div>
            <h3 className="font-black text-base text-slate-900">{storeName}</h3>
            {fullAddress && <p className="text-[11px] text-slate-500">{fullAddress}</p>}
            {phone && <p className="text-[11px] text-slate-500 font-mono">Ph: {phone}</p>}
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E] mt-2">
              Udhaar Payment Receipt
            </p>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Receipt #:</span>
              <span className="font-mono font-bold text-slate-900">{receiptNo}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Date &amp; Time:</span>
              <span className="font-mono text-slate-800">
                {payment.date} {payment.time ? payment.time.slice(0, 5) : ''}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Customer Name:</span>
              <span className="font-bold text-slate-900">{customerName}</span>
            </div>
            {customerId && (
              <div className="flex justify-between">
                <span className="text-slate-500">Customer ID:</span>
                <span className="font-mono text-[11px] text-slate-600">{customerId}</span>
              </div>
            )}
            {customerPhone && (
              <div className="flex justify-between">
                <span className="text-slate-500">Mobile:</span>
                <span className="font-mono text-slate-700">{customerPhone}</span>
              </div>
            )}
            {customerAddress && (
              <div className="flex justify-between gap-4">
                <span className="text-slate-500 shrink-0">Address:</span>
                <span className="text-slate-700 text-right">{customerAddress}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-500">Payment Method:</span>
              <span className="font-bold text-slate-900">{payment.paymentMethod}</span>
            </div>
            {payment.createdByName && (
              <div className="flex justify-between">
                <span className="text-slate-500">Received By:</span>
                <span className="text-slate-700">{payment.createdByName}</span>
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2 tabular-nums">
            <div className="flex justify-between text-slate-600">
              <span>Previous Balance:</span>
              <span className="font-mono font-semibold">{formatPKR(balanceBefore)}</span>
            </div>
            <div className="flex justify-between text-sm font-black text-[#0F766E] border-t border-emerald-200/80 pt-1.5">
              <span>Amount Received:</span>
              <span className="font-mono">{formatPKR(payment.amount)}</span>
            </div>
            <div className="flex justify-between text-xs font-bold border-t border-emerald-200/80 pt-1.5">
              <span className="text-slate-700">Remaining Balance:</span>
              <span className={`font-mono ${balanceAfter <= 0.01 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {balanceAfter <= 0.01 ? 'Rs. 0.00 (Paid in Full)' : formatPKR(balanceAfter)}
              </span>
            </div>
          </div>

          {payment.remarks && (
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-700">
              <span className="font-bold text-slate-900">Remarks: </span>
              {payment.remarks}
            </div>
          )}

          <p className="text-center text-[10px] text-slate-400 pt-1 border-t border-dashed border-slate-200">
            Thank you! Account ledger updated automatically.
          </p>
        </div>

        <div className="p-3 bg-slate-50 border-t border-slate-200 no-print">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
