/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import {
  X,
  Printer,
  Download,
  FileText,
  Banknote,
  BookOpen,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { Customer, StoreSettings } from '../../types/pharmacy';
import { useStore } from '../../context/StoreContext';
import {
  buildCustomerLedger,
  exportToCSV,
  formatPKR,
  getCustomerAccountSummary,
} from '../../utils/helpers';

interface CustomerLedgerModalProps {
  isOpen: boolean;
  onClose: () => void;
  customer: Customer | null;
  settings: StoreSettings;
  onReceivePayment?: (customer: Customer) => void;
}

export const CustomerLedgerModal: React.FC<CustomerLedgerModalProps> = ({
  isOpen,
  onClose,
  customer,
  settings,
  onReceivePayment,
}) => {
  const { customers, sales, payments, saleReturns } = useStore();

  const liveCustomer = useMemo(() => {
    if (!customer) return null;
    return customers.find(c => c.id === customer.id) || customer;
  }, [customers, customer]);

  const summary = useMemo(() => {
    if (!liveCustomer) return null;
    return getCustomerAccountSummary(liveCustomer, sales, payments);
  }, [liveCustomer, sales, payments]);

  const ledger = useMemo(() => {
    if (!liveCustomer) return null;
    return buildCustomerLedger(liveCustomer, sales, payments, saleReturns);
  }, [liveCustomer, sales, payments, saleReturns]);

  if (!isOpen || !liveCustomer || !summary || !ledger) return null;

  const handleExportCSV = () => {
    const rows = ledger.entries.map(e => ({
      Date: e.date,
      Time: e.time,
      BillOrReceiptNo: e.referenceNumber,
      Description: e.description,
      PaymentMethod: e.paymentMethod || '-',
      Debit_PKR: e.debit,
      Credit_PKR: e.credit,
      RunningBalance_PKR: e.runningBalance,
      Remarks: e.remarks || '',
    }));
    if (rows.length === 0) {
      rows.push({
        Date: liveCustomer.createdAt || '',
        Time: '',
        BillOrReceiptNo: 'OPENING',
        Description: 'Opening Balance',
        PaymentMethod: '-',
        Debit_PKR: ledger.openingBalance,
        Credit_PKR: 0,
        RunningBalance_PKR: ledger.closingBalance,
        Remarks: '',
      });
    }
    const safeName = liveCustomer.name.replace(/[^a-zA-Z0-9]+/g, '_');
    exportToCSV(`Customer_Ledger_${safeName}_${new Date().toISOString().split('T')[0]}`, rows);
  };

  const handleDownloadPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = 210;
    const margin = 14;
    let y = 16;

    doc.setFillColor(11, 25, 30);
    doc.rect(0, 0, pageWidth, 26, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text(settings?.storeName || 'PharmaCare Medical & General Store', margin, 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(167, 243, 208);
    doc.text('CUSTOMER KHATA / UDHAAR LEDGER STATEMENT', margin, 18);

    y = 35;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(liveCustomer.name, margin, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `ID: ${liveCustomer.id}  |  Mobile: ${liveCustomer.phone?.trim() || 'N/A'}  |  Address: ${liveCustomer.address?.trim() || 'N/A'}`,
      margin,
      y + 5.5
    );
    y += 13;

    // Summary boxes
    const boxW = (pageWidth - margin * 2 - 9) / 4;
    const summaryBoxes = [
      { label: 'Opening Balance', val: formatPKR(ledger.openingBalance) },
      { label: 'New Purchases (Dr)', val: formatPKR(ledger.totalDebits - ledger.openingBalance) },
      { label: 'Payments / Cr', val: formatPKR(ledger.totalCredits) },
      { label: 'Closing Balance', val: formatPKR(ledger.closingBalance) },
    ];
    summaryBoxes.forEach((b, idx) => {
      const bx = margin + idx * (boxW + 3);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.rect(bx, y, boxW, 14, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(b.label, bx + 2.5, y + 5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(b.val, bx + 2.5, y + 11);
    });
    y += 21;

    // Table Header
    const colX = {
      date: margin,
      ref: margin + 23,
      desc: margin + 54,
      debit: margin + 128,
      credit: margin + 153,
      bal: pageWidth - margin,
    };

    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y - 4.5, pageWidth - margin * 2, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text('Date', colX.date + 1, y);
    doc.text('Bill / Ref #', colX.ref, y);
    doc.text('Description', colX.desc, y);
    doc.text('Debit', colX.debit, y, { align: 'right' });
    doc.text('Credit', colX.credit, y, { align: 'right' });
    doc.text('Balance', colX.bal - 1, y, { align: 'right' });
    y += 5.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);

    ledger.entries.forEach(entry => {
      if (y > 275) {
        doc.addPage();
        y = 18;
      }
      doc.setTextColor(30, 41, 59);
      doc.text(entry.date || '-', colX.date + 1, y);
      doc.text((entry.referenceNumber || '-').slice(0, 16), colX.ref, y);
      const descLines = doc.splitTextToSize(entry.description || '-', 48);
      doc.text(descLines[0], colX.desc, y);
      doc.text(entry.debit > 0 ? formatPKR(entry.debit, false) : '-', colX.debit, y, { align: 'right' });
      doc.text(entry.credit > 0 ? formatPKR(entry.credit, false) : '-', colX.credit, y, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(formatPKR(entry.runningBalance, false), colX.bal - 1, y, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      y += 5.5;
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y - 2, pageWidth - margin, y - 2);
    });

    const safeName = liveCustomer.name.replace(/[^a-zA-Z0-9]+/g, '_');
    doc.save(`Customer_Ledger_${safeName}.pdf`);
  };

  const statusBadgeClass =
    summary.accountStatus === 'Paid'
      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
      : summary.accountStatus === 'Partial Paid'
      ? 'bg-amber-100 text-amber-800 border-amber-200'
      : 'bg-rose-100 text-rose-800 border-rose-200';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 print-invoice-modal">
      <div className="bg-white rounded-2xl max-w-4xl w-full border border-slate-200 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden text-xs">
        {/* Top Bar */}
        <div className="px-5 py-3.5 bg-[#0B191E] text-white flex flex-wrap items-center justify-between gap-2 no-print shrink-0">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-4 h-4 text-emerald-400" />
            <div>
              <h4 className="font-bold text-sm leading-tight">
                Customer Ledger — {liveCustomer.name}
              </h4>
              <p className="text-[11px] text-slate-400">
                Complete chronological Debit/Credit Khata Statement
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {summary.outstandingBalance > 0.01 && onReceivePayment && (
              <button
                type="button"
                onClick={() => onReceivePayment(liveCustomer)}
                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold text-xs flex items-center gap-1"
              >
                <Banknote className="w-3.5 h-3.5" /> Receive Payment
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCSV}
              className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold text-xs flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={handleDownloadPDF}
              className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold text-xs flex items-center gap-1"
            >
              <FileText className="w-3.5 h-3.5" /> PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs flex items-center gap-1"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              aria-label="Close ledger"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 print-invoice-paper">
          {/* Customer Profile Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-black text-base text-slate-900">{liveCustomer.name}</h3>
                <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${statusBadgeClass}`}>
                  {summary.accountStatus}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                ID: {liveCustomer.id} · Mobile: {liveCustomer.phone?.trim() || 'Not provided'}
              </p>
              <p className="text-[11px] text-slate-500">
                Address: {liveCustomer.address?.trim() || 'Not provided'}
              </p>
            </div>
            <div className="text-left sm:text-right">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                Store Account Ledger
              </span>
              <span className="font-bold text-slate-800 block">
                {settings?.storeName || 'PharmaCare Medical Store'}
              </span>
              <span className="text-[11px] text-slate-500 font-mono">
                Last Activity: {summary.lastTransactionDate || 'No tx yet'}
              </span>
            </div>
          </div>

          {/* 4 Balance Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 tabular-nums">
            <div className="p-2.5 sm:p-3 rounded-xl border border-slate-200 bg-white min-w-0">
              <span className="text-[10px] font-semibold text-slate-500 uppercase block">
                Opening Balance
              </span>
              <strong className="text-xs sm:text-sm font-black font-mono text-slate-900 mt-0.5 block whitespace-nowrap">
                {formatPKR(ledger.openingBalance)}
              </strong>
            </div>
            <div className="p-2.5 sm:p-3 rounded-xl border border-slate-200 bg-white min-w-0">
              <span className="text-[10px] font-semibold text-slate-500 uppercase block">
                New Purchases (Debit)
              </span>
              <strong className="text-xs sm:text-sm font-black font-mono text-slate-900 mt-0.5 block whitespace-nowrap">
                {formatPKR(Math.max(0, ledger.totalDebits - ledger.openingBalance))}
              </strong>
            </div>
            <div className="p-2.5 sm:p-3 rounded-xl border border-emerald-200 bg-emerald-50/50 min-w-0">
              <span className="text-[10px] font-semibold text-emerald-700 uppercase block">
                Payments &amp; Credits
              </span>
              <strong className="text-xs sm:text-sm font-black font-mono text-[#0F766E] mt-0.5 block whitespace-nowrap">
                {formatPKR(ledger.totalCredits)}
              </strong>
            </div>
            <div
              className={`p-2.5 sm:p-3 rounded-xl border min-w-0 ${
                ledger.closingBalance > 0.01
                  ? 'border-rose-200 bg-rose-50/60'
                  : 'border-emerald-200 bg-emerald-50/60'
              }`}
            >
              <span className="text-[10px] font-semibold text-slate-600 uppercase block">
                Closing Balance
              </span>
              <strong
                className={`text-xs sm:text-sm font-black font-mono mt-0.5 block whitespace-nowrap ${
                  ledger.closingBalance > 0.01 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {formatPKR(ledger.closingBalance)}
              </strong>
            </div>
          </div>

          {/* Ledger Table */}
          {ledger.entries.length === 0 ? (
            <div className="border border-slate-200 rounded-xl px-4 py-8 text-center text-slate-400 bg-slate-50/50">
              No billing or payment transactions recorded yet for this customer.
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[640px]">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Transaction / Bill #</th>
                    <th className="py-2.5 px-3">Description</th>
                    <th className="py-2.5 px-3 text-right">Debit (Credit Purchase)</th>
                    <th className="py-2.5 px-3 text-right">Credit (Payment Recv)</th>
                    <th className="py-2.5 px-3 text-right">Running Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {ledger.entries.map(entry => (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        <div>{entry.date}</div>
                        <div className="text-[10px] text-slate-400">{entry.time?.slice(0, 5)}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-[#0F766E] whitespace-nowrap">
                        {entry.referenceNumber}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-semibold text-slate-800 block">{entry.description}</span>
                        {entry.remarks && (
                          <span className="text-[10px] text-slate-500 italic block">
                            Note: {entry.remarks}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-800">
                        {entry.debit > 0 ? formatPKR(entry.debit) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700">
                        {entry.credit > 0 ? formatPKR(entry.credit) : '—'}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-black ${
                          entry.runningBalance > 0.01 ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatPKR(entry.runningBalance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-200 font-bold tabular-nums">
                    <td colSpan={3} className="py-2.5 px-3 text-right text-slate-700 uppercase text-[10px]">
                      Ledger Totals &amp; Closing Balance:
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-900">
                      {formatPKR(ledger.totalDebits)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                      {formatPKR(ledger.totalCredits)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono font-black ${
                        ledger.closingBalance > 0.01 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatPKR(ledger.closingBalance)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
