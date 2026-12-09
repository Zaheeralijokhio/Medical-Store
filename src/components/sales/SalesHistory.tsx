/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  Receipt,
  Search,
  Download,
  Eye,
  RotateCcw,
  Calendar,
  Filter,
  User,
  CreditCard,
  Banknote,
  DollarSign,
  CheckCircle2,
  Trash2,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  BarChart3,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import { BillPaymentStatus, Sale } from '../../types/pharmacy';
import {
  formatPKR,
  exportToCSV,
  getEffectiveSaleReturns,
  getStoreTodayDateStr,
  getSaleAdditionalCharges,
  getSaleAdditionalChargesTotal,
  getSaleAppliedPaid,
  getSaleOutstandingBalance,
  getSalePaymentMethodDisplay,
  getSalePaymentStatus,
  getSaleRecoveredPaid,
} from '../../utils/helpers';
import { InvoiceModal } from '../pos/InvoiceModal';
import { SaleReturnModal } from '../pos/SaleReturnModal';

export const SalesHistory: React.FC = () => {
  const { currentUser, isAdmin, isOwner } = useAuth();
  const { sales, saleReturns, payments, settings, staffMembers, deleteSale } = useStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'mine'>('all');
  const [selectedStaff, setSelectedStaff] = useState<string>('All');
  const [selectedPayment, setSelectedPayment] = useState<string>('All');
  const [selectedPaymentStatus, setSelectedPaymentStatus] = useState<'All' | BillPaymentStatus>('All');
  const [dateFilter, setDateFilter] = useState<
    'all' | 'today' | 'yesterday' | 'week' | 'month' | 'single' | 'custom'
  >('all');

  const todayStr = useMemo(() => getStoreTodayDateStr(), []);

  // Safe YYYY-MM-DD day offset using noon UTC to avoid DST/timezone shifts
  const shiftDateStr = (baseYmd: string, deltaDays: number): string => {
    const dt = new Date(`${baseYmd}T12:00:00Z`);
    if (Number.isNaN(dt.getTime())) return baseYmd;
    dt.setUTCDate(dt.getUTCDate() + deltaDays);
    return dt.toISOString().slice(0, 10);
  };

  const yesterdayStr = useMemo(() => shiftDateStr(todayStr, -1), [todayStr]);
  const weekStartStr = useMemo(() => shiftDateStr(todayStr, -6), [todayStr]);

  const [specificDate, setSpecificDate] = useState<string>(() => todayStr);
  const [customStartDate, setCustomStartDate] = useState<string>(() => `${todayStr.substring(0, 7)}-01`);
  const [customEndDate, setCustomEndDate] = useState<string>(() => todayStr);
  const [showDateAnalysis, setShowDateAnalysis] = useState<boolean>(true);

  const [selectedSaleForView, setSelectedSaleForView] = useState<Sale | null>(null);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [confirmDeleteSale, setConfirmDeleteSale] = useState<Sale | null>(null);

  const mySalesCount = useMemo(
    () => (sales || []).filter(s => s && s.staffId === currentUser?.id).length,
    [sales, currentUser?.id]
  );

  // Show all store sales by default; allow switching to "My Invoices"
  const effectiveStaffSales = useMemo(() => {
    if (scopeFilter === 'mine' && currentUser?.id) {
      return (sales || []).filter(s => s.staffId === currentUser.id);
    }
    return sales || [];
  }, [sales, scopeFilter, currentUser?.id]);

  const matchesDateMode = (rawDate?: string): boolean => {
    const d = String(rawDate || '').slice(0, 10);
    if (dateFilter === 'all') return true;
    if (!d) return false;
    if (dateFilter === 'today') return d === todayStr;
    if (dateFilter === 'yesterday') return d === yesterdayStr;
    if (dateFilter === 'week') return d >= weekStartStr && d <= todayStr;
    if (dateFilter === 'month') return d.startsWith(todayStr.substring(0, 7));
    if (dateFilter === 'single') return d === specificDate;
    if (dateFilter === 'custom') {
      const start = customStartDate || '0000-01-01';
      const end = customEndDate || '9999-12-31';
      return start <= end ? d >= start && d <= end : d >= end && d <= start;
    }
    return true;
  };

  // Filter sales
  const filteredSales = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();

    return effectiveStaffSales.filter(sale => {
      if (!matchesDateMode(sale?.date)) return false;

      // Staff filter
      if (selectedStaff !== 'All' && sale.staffId !== selectedStaff) return false;

      // Payment filter (supports single & split payments)
      if (selectedPayment !== 'All') {
        const matchPrimary = sale.paymentMethod === selectedPayment;
        const matchSplit =
          Array.isArray(sale.paymentSplits) &&
          sale.paymentSplits.some(sp => sp.method === selectedPayment);
        if (!matchPrimary && !matchSplit) return false;
      }

      // Payment status filter (Paid / Partial Paid / Unpaid)
      if (selectedPaymentStatus !== 'All' && getSalePaymentStatus(sale) !== selectedPaymentStatus) {
        return false;
      }

      // Search match
      if (q) {
        const matchInv = String(sale.invoiceNumber || '').toLowerCase().includes(q);
        const matchCust = String(sale.customerName || '').toLowerCase().includes(q);
        const matchStaff = String(sale.staffName || '').toLowerCase().includes(q);
        const matchItem = (sale.items || []).some(i => String(i?.medicineName || '').toLowerCase().includes(q));
        const matchCharge = getSaleAdditionalCharges(sale).some(c =>
          String(c.chargeName || '').toLowerCase().includes(q)
        );
        if (!matchInv && !matchCust && !matchStaff && !matchItem && !matchCharge) return false;
      }

      return true;
    });
  }, [
    effectiveStaffSales,
    searchQuery,
    selectedStaff,
    selectedPayment,
    selectedPaymentStatus,
    dateFilter,
    todayStr,
    yesterdayStr,
    weekStartStr,
    specificDate,
    customStartDate,
    customEndDate,
  ]);

  // Effective returns computed safely (prevents double-deduction & handles cross-day returns)
  const effectiveReturns = useMemo(
    () => getEffectiveSaleReturns(sales || [], saleReturns || []),
    [sales, saleReturns]
  );

  const filteredEffectiveReturns = useMemo(() => {
    return effectiveReturns.filter(er => {
      if (er.effectiveRefund <= 0) return false;
      if (!matchesDateMode(er.returnDate)) return false;
      if (scopeFilter === 'mine' && currentUser?.id && er.returnRecord.staffId !== currentUser.id) return false;
      if (selectedStaff !== 'All' && er.returnRecord.staffId !== selectedStaff) return false;
      if (selectedPayment !== 'All' && er.sale.paymentMethod !== selectedPayment) return false;
      return true;
    });
  }, [
    effectiveReturns,
    dateFilter,
    todayStr,
    yesterdayStr,
    weekStartStr,
    specificDate,
    customStartDate,
    customEndDate,
    scopeFilter,
    currentUser?.id,
    selectedStaff,
    selectedPayment,
  ]);

  const filteredReturnsTotal = filteredEffectiveReturns.reduce((sum, er) => sum + er.effectiveRefund, 0);
  const filteredCashReturnsTotal = filteredEffectiveReturns.reduce((sum, er) => sum + er.effectiveCashRefunded, 0);
  const totalEffectiveRefundedAll = effectiveReturns.reduce((sum, er) => sum + er.effectiveRefund, 0);

  const saleIdSet = useMemo(
    () => new Set((sales || []).filter(Boolean).map(s => s.id)),
    [sales]
  );

  // Subsequent Udhaar recovery payments matching current filters (included in Today's Sale & Date-Wise Collections)
  const filteredRecoveryPayments = useMemo(() => {
    if (selectedPaymentStatus === 'Unpaid' || selectedPaymentStatus === 'Partial Paid') {
      return [];
    }
    const q = searchQuery.toLowerCase().trim();
    return (payments || []).filter(p => {
      if (
        !p ||
        p.type !== 'customer_payment' ||
        p.isInitialSalePayment ||
        saleIdSet.has(p.referenceId)
      ) {
        return false;
      }
      if (!matchesDateMode(p.date)) return false;
      if (scopeFilter === 'mine' && currentUser?.id && p.createdBy !== currentUser.id) return false;
      if (selectedStaff !== 'All' && p.createdBy !== selectedStaff) return false;
      if (selectedPayment !== 'All' && p.paymentMethod !== selectedPayment) return false;
      if (q) {
        const matchParty = String(p.partyName || '').toLowerCase().includes(q);
        const matchRec = String(p.receiptNumber || '').toLowerCase().includes(q);
        const matchStaff = String(p.createdByName || '').toLowerCase().includes(q);
        if (!matchParty && !matchRec && !matchStaff) return false;
      }
      return true;
    });
  }, [
    payments,
    saleIdSet,
    selectedPaymentStatus,
    searchQuery,
    scopeFilter,
    currentUser?.id,
    selectedStaff,
    selectedPayment,
    dateFilter,
    todayStr,
    yesterdayStr,
    weekStartStr,
    specificDate,
    customStartDate,
    customEndDate,
  ]);

  // Aggregate totals: actual collected cash/digital revenue (POS Paid + Udhaar Recoveries - Cash Refunds)
  const billedVolume = filteredSales.reduce((sum, s) => sum + Number(s.grandTotal || 0), 0);
  const posCollectedVolume = filteredSales.reduce((sum, s) => sum + getSaleAppliedPaid(s), 0);
  const udhaarRecoveredVolume = filteredRecoveryPayments.reduce(
    (sum, p) => sum + Math.max(0, Number(p.amount || 0)),
    0
  );
  const unpaidDueVolume = filteredSales
    .filter(s => s.status !== 'returned')
    .reduce((sum, s) => sum + getSaleOutstandingBalance(s), 0);
  const totalVolume = Number(
    (
      posCollectedVolume +
      udhaarRecoveredVolume -
      (searchQuery.trim() ? 0 : filteredCashReturnsTotal)
    ).toFixed(2)
  );
  const totalDiscounts = filteredSales.reduce((sum, s) => sum + Number(s.discountTotal || 0), 0);
  const totalAdditionalCharges = filteredSales.reduce(
    (sum, s) => sum + getSaleAdditionalChargesTotal(s),
    0
  );

  // Date-Wise Summary Breakdown for professional daily analysis (POS + Udhaar Recoveries - Cash Refunds)
  const dateWiseBreakdown = useMemo(() => {
    interface DailySummary {
      date: string;
      dayLabel: string;
      invoiceCount: number;
      completedCount: number;
      returnedCount: number;
      grossTotal: number;
      medicineGross: number;
      servicesTotal: number;
      discountsTotal: number;
      posCollected: number;
      udhaarCollected: number;
      unpaidDue: number;
      returnsDeducted: number;
      cashReturnsDeducted: number;
      netTotal: number;
      cashTotal: number;
      digitalTotal: number;
    }

    const dayMap = new Map<string, DailySummary>();
    const ensureDay = (dateKey: string): DailySummary => {
      let row = dayMap.get(dateKey);
      if (!row) {
        let dayLabel = '';
        try {
          dayLabel = new Intl.DateTimeFormat('en-US', {
            weekday: 'short',
            timeZone: 'UTC',
          }).format(new Date(`${dateKey}T12:00:00Z`));
        } catch {
          dayLabel = '';
        }
        row = {
          date: dateKey,
          dayLabel,
          invoiceCount: 0,
          completedCount: 0,
          returnedCount: 0,
          grossTotal: 0,
          medicineGross: 0,
          servicesTotal: 0,
          discountsTotal: 0,
          posCollected: 0,
          udhaarCollected: 0,
          unpaidDue: 0,
          returnsDeducted: 0,
          cashReturnsDeducted: 0,
          netTotal: 0,
          cashTotal: 0,
          digitalTotal: 0,
        };
        dayMap.set(dateKey, row);
      }
      return row;
    };

    filteredSales.forEach(s => {
      const d = String(s.date || '').slice(0, 10);
      if (!d) return;
      const row = ensureDay(d);
      const grand = Number(s.grandTotal || 0);
      const svc = getSaleAdditionalChargesTotal(s);
      const medRev = Math.max(0, grand - svc);
      const applied = getSaleAppliedPaid(s);
      const due = s.status === 'returned' ? 0 : getSaleOutstandingBalance(s);
      row.invoiceCount += 1;
      if (s.status === 'returned') row.returnedCount += 1;
      else row.completedCount += 1;
      row.grossTotal += grand;
      row.medicineGross += medRev;
      row.servicesTotal += svc;
      row.discountsTotal += Number(s.discountTotal || 0);
      row.posCollected += applied;
      row.unpaidDue += due;
      if (applied > 0) {
        if ((s.paymentMethod || 'Cash') === 'Cash' || s.paymentMethod === 'Credit') row.cashTotal += applied;
        else row.digitalTotal += applied;
      }
    });

    filteredRecoveryPayments.forEach(p => {
      const d = String(p.date || '').slice(0, 10);
      if (!d) return;
      const amt = Math.max(0, Number(p.amount || 0));
      if (amt <= 0) return;
      const row = ensureDay(d);
      row.udhaarCollected += amt;
      if ((p.paymentMethod || 'Cash') === 'Cash') row.cashTotal += amt;
      else row.digitalTotal += amt;
    });

    if (!searchQuery.trim()) {
      filteredEffectiveReturns.forEach(er => {
        const d = er.returnDate;
        if (!d) return;
        const row = ensureDay(d);
        row.returnsDeducted += er.effectiveRefund;
        row.cashReturnsDeducted += er.effectiveCashRefunded;
      });
    }

    return Array.from(dayMap.values())
      .map(r => ({
        ...r,
        grossTotal: Number(r.grossTotal.toFixed(2)),
        medicineGross: Number(r.medicineGross.toFixed(2)),
        servicesTotal: Number(r.servicesTotal.toFixed(2)),
        discountsTotal: Number(r.discountsTotal.toFixed(2)),
        posCollected: Number(r.posCollected.toFixed(2)),
        udhaarCollected: Number(r.udhaarCollected.toFixed(2)),
        unpaidDue: Number(r.unpaidDue.toFixed(2)),
        returnsDeducted: Number(r.returnsDeducted.toFixed(2)),
        cashReturnsDeducted: Number(r.cashReturnsDeducted.toFixed(2)),
        netTotal: Number((r.posCollected + r.udhaarCollected - r.cashReturnsDeducted).toFixed(2)),
        cashTotal: Number(r.cashTotal.toFixed(2)),
        digitalTotal: Number(r.digitalTotal.toFixed(2)),
      }))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [filteredSales, filteredRecoveryPayments, filteredEffectiveReturns, searchQuery]);

  const activePeriodLabel = useMemo(() => {
    if (dateFilter === 'today') return `Today (${todayStr})`;
    if (dateFilter === 'yesterday') return `Yesterday (${yesterdayStr})`;
    if (dateFilter === 'week') return `Last 7 Days (${weekStartStr} to ${todayStr})`;
    if (dateFilter === 'month') return `Current Month (${todayStr.substring(0, 7)})`;
    if (dateFilter === 'single') return `Date: ${specificDate}`;
    if (dateFilter === 'custom') return `${customStartDate || '...'} to ${customEndDate || '...'}`;
    return 'All Dates';
  }, [dateFilter, todayStr, yesterdayStr, weekStartStr, specificDate, customStartDate, customEndDate]);

  const handleExportDateSummaryCSV = () => {
    const rows = dateWiseBreakdown.map(d => ({
      Date: d.date,
      Day: d.dayLabel,
      TotalInvoices: d.invoiceCount,
      BilledTotalPKR: d.grossTotal,
      MedicineBilledPKR: d.medicineGross,
      AdditionalServicesPKR: d.servicesTotal,
      DiscountsPKR: d.discountsTotal,
      POSCollectedPKR: d.posCollected,
      UdhaarRecoveredPKR: d.udhaarCollected,
      ReturnsDeductedPKR: d.returnsDeducted,
      CashRefundsPKR: d.cashReturnsDeducted,
      UnpaidDuePKR: d.unpaidDue,
      NetCollectedDailySalesPKR: d.netTotal,
      CashCollectedPKR: d.cashTotal,
      DigitalCollectedPKR: d.digitalTotal,
    }));
    exportToCSV(`Date_Wise_Sales_Analysis_${getStoreTodayDateStr()}`, rows);
  };

  const handleExportCSV = () => {
    const rows = filteredSales.map(s => {
      const charges = getSaleAdditionalCharges(s);
      return {
        InvoiceNumber: s.invoiceNumber,
        Date: s.date,
        Time: s.time,
        StaffName: s.staffName,
        CustomerName: s.customerName,
        CustomerPhone: s.customerPhone || 'N/A',
        ItemsCount: (s.items || []).length,
        Subtotal: s.subtotal,
        Discount: s.discountTotal,
        Tax: s.taxTotal,
        AdditionalChargesTotal: getSaleAdditionalChargesTotal(s),
        AdditionalCharges: charges.map(c => `${c.chargeName}: Rs.${c.amount}`).join(' | '),
        GrandTotal: s.grandTotal,
        PaymentMethod: getSalePaymentMethodDisplay(s),
        PaymentStatus: getSalePaymentStatus(s),
        AmountReceived: Number((getSaleAppliedPaid(s) + getSaleRecoveredPaid(s)).toFixed(2)),
        OutstandingBalance: getSaleOutstandingBalance(s),
        Status: s.status,
      };
    });
    exportToCSV(`Sales_History_${getStoreTodayDateStr()}`, rows);
  };

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pro-card p-4">
        <div>
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <Receipt className="w-5 h-5 text-[#0F766E]" />
            Store Sales Transactions &amp; Customer Invoices
          </h3>
          <p className="text-xs text-slate-500">
            Audit history of completed cash memos, payment types, and returns
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {!isAdmin && (
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setScopeFilter('all')}
                className={`px-3 py-1.5 rounded-lg transition-colors ${
                  scopeFilter === 'all'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Store ({sales.length})
              </button>
              <button
                type="button"
                onClick={() => setScopeFilter('mine')}
                className={`px-3 py-1.5 rounded-lg transition-colors ${
                  scopeFilter === 'mine'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                My Shift ({mySalesCount})
              </button>
            </div>
          )}

          <button
            onClick={() => setShowReturnModal(true)}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-xs border border-amber-200 transition-colors min-h-[42px]"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-600" /> Sale Return / Refund
          </button>

          <button
            onClick={handleExportCSV}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition-colors min-h-[42px]"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" /> Export CSV
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 pro-card">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Filtered Total Collected
          </span>
          <h4 className="text-xl font-black text-slate-900 mt-1 tabular-nums">
            {formatPKR(totalVolume)}
          </h4>
          <span className="text-[11px] text-slate-500 block mt-0.5 tabular-nums">
            {dateFilter !== 'all' ? `${activePeriodLabel} · ` : ''}
            {filteredSales.length} inv · Billed: {formatPKR(billedVolume, false)}
            {udhaarRecoveredVolume > 0 ? ` · +Udhaar: ${formatPKR(udhaarRecoveredVolume, false)}` : ''}
            {unpaidDueVolume > 0.01 ? ` · Due: ${formatPKR(unpaidDueVolume, false)}` : ''}
            {totalAdditionalCharges > 0 ? ` · Svc: ${formatPKR(totalAdditionalCharges, false)}` : ''}
          </span>
        </div>

        <div className="p-4 pro-card">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Total Discounts Granted
          </span>
          <h4 className="text-xl font-black text-emerald-700 mt-1 tabular-nums">
            {formatPKR(totalDiscounts)}
          </h4>
          <span className="text-[11px] text-slate-400">Authorized promo &amp; patient concessions</span>
        </div>

        <div className="p-4 pro-card">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Returns Processed
          </span>
          <h4 className="text-xl font-black text-amber-700 mt-1 tabular-nums">
            {filteredEffectiveReturns.length} memo{filteredEffectiveReturns.length !== 1 ? 's' : ''}
          </h4>
          <span className="text-[11px] text-slate-400 tabular-nums">
            Total refunded: {formatPKR(dateFilter === 'all' ? totalEffectiveRefundedAll : filteredReturnsTotal)}
          </span>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="p-4 pro-card space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search invoice #, customer..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500 min-h-[40px]"
            />
          </div>

          <div className="relative">
            <Calendar className="w-4 h-4 text-[#0F766E] absolute left-3 top-3 pointer-events-none" />
            <select
              value={dateFilter}
              onChange={e => setDateFilter(e.target.value as any)}
              aria-label="Date Filter Mode"
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[40px]"
            >
              <option value="all">All Dates</option>
              <option value="today">Today Only</option>
              <option value="yesterday">Yesterday</option>
              <option value="week">Last 7 Days (This Week)</option>
              <option value="month">Current Month</option>
              <option value="single">Specific Date (Pick Day)</option>
              <option value="custom">Custom Date Range</option>
            </select>
          </div>

          <div>
            <select
              value={selectedPayment}
              onChange={e => setSelectedPayment(e.target.value)}
              className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 focus:bg-white min-h-[40px]"
            >
              <option value="All">All Payment Modes</option>
              <option value="Cash">Cash</option>
              <option value="Card">Card</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="EasyPaisa">EasyPaisa</option>
              <option value="JazzCash">JazzCash</option>
              <option value="Credit">Credit</option>
            </select>
          </div>

          <div>
            <select
              value={selectedPaymentStatus}
              onChange={e => setSelectedPaymentStatus(e.target.value as any)}
              aria-label="Payment Status Filter"
              className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white min-h-[40px]"
            >
              <option value="All">All Payment Statuses</option>
              <option value="Paid">Paid</option>
              <option value="Partial Paid">Partial Paid</option>
              <option value="Unpaid">Unpaid</option>
            </select>
          </div>

          <div>
            <select
              value={selectedStaff}
              onChange={e => setSelectedStaff(e.target.value)}
              className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 focus:bg-white min-h-[40px]"
            >
              <option value="All">All Staff / Sellers</option>
              {staffMembers.map(u => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Professional Quick Date Preset Bar & Custom / Specific Date Pickers */}
        <div className="pt-2.5 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All Dates' },
                { id: 'today', label: 'Today' },
                { id: 'yesterday', label: 'Yesterday' },
                { id: 'week', label: 'Last 7 Days' },
                { id: 'month', label: 'This Month' },
                { id: 'single', label: 'Specific Date' },
                { id: 'custom', label: 'Date Range' },
              ] as const
            ).map(preset => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setDateFilter(preset.id)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                  dateFilter === preset.id
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {dateFilter === 'single' && (
              <div className="inline-flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-xl px-2 py-1 text-xs">
                <button
                  type="button"
                  onClick={() => setSpecificDate(shiftDateStr(specificDate || todayStr, -1))}
                  title="Previous Day"
                  className="p-1 rounded-lg hover:bg-slate-200 text-slate-600 transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <input
                  type="date"
                  value={specificDate}
                  onChange={e => setSpecificDate(e.target.value || todayStr)}
                  aria-label="Select specific date"
                  className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-mono font-bold text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                />
                <button
                  type="button"
                  onClick={() => setSpecificDate(shiftDateStr(specificDate || todayStr, 1))}
                  title="Next Day"
                  className="p-1 rounded-lg hover:bg-slate-200 text-slate-600 transition-colors"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {dateFilter === 'custom' && (
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 text-xs">
                <span className="text-[10px] font-bold uppercase text-slate-500">From</span>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={e => setCustomStartDate(e.target.value)}
                  aria-label="Start date"
                  className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-mono font-semibold text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                />
                <span className="text-[10px] font-bold uppercase text-slate-500">To</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={e => setCustomEndDate(e.target.value)}
                  aria-label="End date"
                  className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-mono font-semibold text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowDateAnalysis(v => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                showDateAnalysis
                  ? 'bg-teal-50 border-teal-200 text-[#0F766E]'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              {showDateAnalysis ? 'Hide Date-Wise Analysis' : 'Show Date-Wise Analysis'}
            </button>
          </div>
        </div>
      </div>

      {/* Professional Date-Wise Sales Analysis Table */}
      {showDateAnalysis && (
        <div className="pro-card overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/50">
            <div>
              <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#0F766E]" />
                Date-Wise Sales &amp; Collection Analysis
                <span className="px-2 py-0.5 rounded-md bg-teal-50 text-[#0F766E] border border-teal-200/80 text-[10px] font-mono font-bold">
                  {activePeriodLabel}
                </span>
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Daily breakdown of invoices, medicine revenue, additional services, returns deducted &amp; net sales ({dateWiseBreakdown.length} active day{dateWiseBreakdown.length !== 1 ? 's' : ''})
              </p>
            </div>
            <div className="flex items-center gap-2">
              {dateFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setDateFilter('all')}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 font-semibold text-[11px] transition-colors"
                >
                  Reset Date Filter
                </button>
              )}
              <button
                type="button"
                onClick={handleExportDateSummaryCSV}
                disabled={dateWiseBreakdown.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-50 text-slate-700 font-semibold text-[11px] transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" /> Export Daily CSV
              </button>
            </div>
          </div>

          {dateWiseBreakdown.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              No daily transactions recorded for {activePeriodLabel}.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[320px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3 text-center">Invoices</th>
                    <th className="py-2.5 px-3 text-right">Billed Total</th>
                    <th className="py-2.5 px-3 text-right">POS Paid</th>
                    <th className="py-2.5 px-3 text-right">Udhaar Rec.</th>
                    <th className="py-2.5 px-3 text-right">Returns</th>
                    <th className="py-2.5 px-3 text-right">Unpaid Due</th>
                    <th className="py-2.5 px-3 text-right">Net Daily Sale</th>
                    <th className="py-2.5 px-3 text-right">Drill-Down</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dateWiseBreakdown.map(day => {
                    const isSelectedSingle = dateFilter === 'single' && specificDate === day.date;
                    return (
                      <tr
                        key={day.date}
                        className={`transition-colors ${
                          isSelectedSingle ? 'bg-teal-50/70' : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-900">{day.date}</span>
                            {day.dayLabel && (
                              <span className="text-[10px] text-slate-500 font-medium">{day.dayLabel}</span>
                            )}
                            {day.date === todayStr && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold">
                                Today
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[11px]">
                            {day.invoiceCount}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatPKR(day.grossTotal)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 font-semibold">
                          {formatPKR(day.posCollected)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#0F766E] font-semibold">
                          {day.udhaarCollected > 0 ? `+${formatPKR(day.udhaarCollected)}` : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700 font-semibold">
                          {day.returnsDeducted > 0 ? `-${formatPKR(day.returnsDeducted)}` : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700 font-semibold">
                          {day.unpaidDue > 0.01 ? formatPKR(day.unpaidDue) : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-extrabold text-slate-900">
                          {formatPKR(day.netTotal)}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {isSelectedSingle ? (
                            <button
                              type="button"
                              onClick={() => setDateFilter('all')}
                              className="px-2.5 py-1 rounded-lg bg-[#0F766E] text-white font-bold text-[10px]"
                            >
                              Showing All &times;
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setSpecificDate(day.date);
                                setDateFilter('single');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#0F766E] font-bold text-[10px] transition-colors"
                            >
                              View Invoices
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MOBILE CARDS VIEW (<768px) */}
      <div className="md:hidden space-y-3">
        {filteredSales.length === 0 ? (
          <div className="py-12 text-center text-slate-400 pro-card">
            <Receipt className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="text-xs">No sales invoices found matching your filters.</p>
          </div>
        ) : (
          filteredSales.map(sale => {
            const payStatus = getSalePaymentStatus(sale);
            const appliedPaid = getSaleAppliedPaid(sale);
            const outstanding = getSaleOutstandingBalance(sale);
            return (
            <div key={sale.id} className="pro-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono font-bold text-xs text-[#0F766E] block">
                    {sale.invoiceNumber}
                  </span>
                  <h4 className="font-bold text-sm text-slate-900 truncate mt-0.5">
                    {sale.customerName}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    {sale.date} · {sale.time} · {sale.staffName}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-mono font-black text-base text-slate-900 tabular-nums block">
                    {formatPKR(sale.grandTotal)}
                  </span>
                  <div className="flex items-center justify-end gap-1 mt-1">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        payStatus === 'Paid'
                          ? 'bg-emerald-100 text-emerald-800'
                          : payStatus === 'Partial Paid'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {payStatus}
                    </span>
                    {sale.status === 'returned' && (
                      <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">
                        returned
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                <div className="text-slate-600">
                  <span className="font-semibold text-slate-800">{(sale.items || []).length}</span> items ·{' '}
                  <span className="font-semibold text-slate-800">{getSalePaymentMethodDisplay(sale)}</span>
                </div>
                <div className="flex items-center gap-2">
                  {outstanding > 0.01 && (
                    <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 font-mono font-bold text-[10px] tabular-nums">
                      Paid: {formatPKR(appliedPaid + getSaleRecoveredPaid(sale), false)} · Due: {formatPKR(outstanding)}
                    </span>
                  )}
                  {getSaleAdditionalChargesTotal(sale) > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-teal-50 text-[#0F766E] border border-teal-200 font-mono font-bold text-[10px] tabular-nums">
                      +{getSaleAdditionalCharges(sale).length} svc ({formatPKR(getSaleAdditionalChargesTotal(sale))})
                    </span>
                  )}
                  {sale.discountTotal > 0 && (
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      Disc: -{formatPKR(sale.discountTotal)}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setSelectedSaleForView(sale)}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#0F766E] font-bold text-xs flex items-center justify-center gap-1.5 min-h-[42px] transition-colors"
                >
                  <Eye className="w-4 h-4" />
                  <span>View Cash Memo / Print</span>
                </button>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSale(sale)}
                    title="Delete Invoice (Owner Only)"
                    className="px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 font-bold text-xs flex items-center justify-center gap-1 min-h-[42px] transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            </div>
            );
          })
        )}
      </div>

      {/* DESKTOP TABLE (>=768px) */}
      <div className="hidden md:block pro-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold uppercase text-[10px] tracking-wider">
                <th className="py-3 px-3">Invoice #</th>
                <th className="py-3 px-3">Date &amp; Time</th>
                <th className="py-3 px-3">Staff Dispenser</th>
                <th className="py-3 px-3">Customer / Patient</th>
                <th className="py-3 px-3 text-center">Formulations</th>
                <th className="py-3 px-3">Payment</th>
                <th className="py-3 px-3 text-right">Discount</th>
                <th className="py-3 px-3 text-right">Grand Total (PKR)</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSales.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-400">
                    No sales invoices found matching your filters.
                  </td>
                </tr>
              ) : (
                filteredSales.map(sale => {
                  const payStatus = getSalePaymentStatus(sale);
                  const appliedPaid = getSaleAppliedPaid(sale);
                  const outstanding = getSaleOutstandingBalance(sale);
                  return (
                  <tr key={sale.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-3 font-mono font-bold text-[#0F766E]">
                      {sale.invoiceNumber}
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-600">
                      {sale.date} <span className="text-slate-400">{sale.time}</span>
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-800">
                      {sale.staffName}
                    </td>
                    <td className="py-3 px-3">
                      <span className="font-semibold text-slate-800 block">{sale.customerName}</span>
                      {sale.customerPhone && (
                        <span className="text-[10px] text-slate-400 font-mono">{sale.customerPhone}</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
                        {(sale.items || []).length} item{(sale.items || []).length !== 1 ? 's' : ''}
                      </span>
                      {getSaleAdditionalCharges(sale).length > 0 && (
                        <span
                          title={getSaleAdditionalCharges(sale)
                            .map(c => `${c.chargeName}: ${formatPKR(c.amount)}`)
                            .join(', ')}
                          className="block mt-1 px-1.5 py-0.5 rounded bg-teal-50 text-[#0F766E] border border-teal-200/80 text-[10px] font-mono font-bold tabular-nums"
                        >
                          +{getSaleAdditionalCharges(sale).length} svc ({formatPKR(getSaleAdditionalChargesTotal(sale))})
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700">
                        {getSalePaymentMethodDisplay(sale)}
                      </span>
                      {outstanding > 0.01 && (
                        <span className="block mt-1 text-[10px] font-mono text-slate-500">
                          Paid: {formatPKR(appliedPaid + getSaleRecoveredPaid(sale), false)}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700">
                      {sale.discountTotal > 0 ? `-${formatPKR(sale.discountTotal)}` : '-'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-slate-900 text-sm">
                      {formatPKR(sale.grandTotal)}
                      {outstanding > 0.01 && (
                        <span className="block text-[10px] font-semibold text-rose-600">
                          Due: {formatPKR(outstanding)}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <div className="flex flex-col items-center gap-1">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            payStatus === 'Paid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : payStatus === 'Partial Paid'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {payStatus}
                        </span>
                        {sale.status === 'returned' && (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-slate-200 text-slate-700">
                            returned
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => setSelectedSaleForView(sale)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#0F766E] font-semibold text-xs inline-flex items-center gap-1 transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View Memo</span>
                        </button>
                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSale(sale)}
                            title="Delete Invoice (Owner Only)"
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Invoice Modal for reprint / view */}
      <InvoiceModal
        sale={selectedSaleForView}
        settings={settings}
        isOpen={!!selectedSaleForView}
        onClose={() => setSelectedSaleForView(null)}
      />

      {/* Return Modal */}
      <SaleReturnModal
        isOpen={showReturnModal}
        onClose={() => setShowReturnModal(false)}
      />

      {/* Owner-Only Confirm Delete Invoice Modal */}
      {isOwner && confirmDeleteSale && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 border border-slate-200 shadow-2xl space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-slate-900">
                  Delete Invoice Permanently?
                </h4>
                <p className="text-slate-600 mt-1 leading-relaxed">
                  Are you sure you want to delete invoice{' '}
                  <strong className="font-mono text-slate-900">{confirmDeleteSale.invoiceNumber}</strong>{' '}
                  for <strong>{confirmDeleteSale.customerName}</strong> ({formatPKR(confirmDeleteSale.grandTotal)})?
                  {confirmDeleteSale.status !== 'returned'
                    ? ' Sold medicine stock will be restored back to inventory.'
                    : ''}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmDeleteSale(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetId = confirmDeleteSale.id;
                  deleteSale(targetId);
                  if (selectedSaleForView?.id === targetId) {
                    setSelectedSaleForView(null);
                  }
                  setConfirmDeleteSale(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
              >
                Yes, Delete Invoice
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
