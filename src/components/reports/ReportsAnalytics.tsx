/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  BarChart3,
  TrendingUp,
  DollarSign,
  Download,
  Printer,
  Calendar,
  Filter,
  Package,
  Layers,
  PieChart,
  FileSpreadsheet,
  ArrowUpRight,
  ArrowDownRight,
  Stethoscope,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import {
  aggregateAdditionalChargesByCategory,
  aggregatePaymentCollections,
  formatPKR,
  exportToCSV,
  getEffectiveSaleReturns,
  getSaleAdditionalCharges,
  getSaleAdditionalChargesTotal,
  getSaleMedicineRevenue,
  getStoreTodayDateStr,
} from '../../utils/helpers';

export const ReportsAnalytics: React.FC = () => {
  const {
    sales,
    saleReturns,
    purchases,
    medicines,
    suppliers,
    customers,
    payments,
    expenses,
    settings,
  } = useStore();

  const [reportTab, setReportTab] = useState<'financial' | 'additional' | 'sales' | 'inventory' | 'purchases'>('financial');
  const [dateRange, setDateRange] = useState<'today' | '7days' | 'month' | 'year' | 'all' | 'custom'>('month');

  const todayStr = useMemo(() => getStoreTodayDateStr(), []);
  const currentMonthStr = useMemo(() => todayStr.substring(0, 7), [todayStr]);
  const currentYearStr = useMemo(() => todayStr.substring(0, 4), [todayStr]);

  const [customStartDate, setCustomStartDate] = useState<string>(() => `${todayStr.substring(0, 7)}-01`);
  const [customEndDate, setCustomEndDate] = useState<string>(() => todayStr);

  // Compute start of current week (last 7 days inclusive in store timezone)
  const weekStartStr = useMemo(() => {
    const base = new Date(`${todayStr}T00:00:00`);
    base.setDate(base.getDate() - 6);
    const y = base.getFullYear();
    const m = String(base.getMonth() + 1).padStart(2, '0');
    const d = String(base.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, [todayStr]);

  // Date filtering helper
  const filterByDate = (dateString?: string) => {
    const safeDate = String(dateString || '').slice(0, 10);
    if (dateRange === 'all') return true;
    if (!safeDate) return false;
    if (dateRange === 'today') return safeDate === todayStr;
    if (dateRange === 'month') return safeDate.startsWith(currentMonthStr);
    if (dateRange === 'year') return safeDate.startsWith(currentYearStr);
    if (dateRange === '7days') return safeDate >= weekStartStr && safeDate <= todayStr;
    if (dateRange === 'custom') {
      const start = customStartDate || '0000-01-01';
      const end = customEndDate || '9999-12-31';
      return safeDate >= start && safeDate <= end;
    }
    return true;
  };

  // Effective returns computed safely (prevents double deduction & handles cross-day / partial returns)
  const effectiveReturns = useMemo(
    () => getEffectiveSaleReturns(sales || [], saleReturns || []),
    [sales, saleReturns]
  );

  // Filtered datasets for the selected date range
  const filteredSales = useMemo(
    () => (sales || []).filter(s => s && filterByDate(s.date)),
    [sales, dateRange, customStartDate, customEndDate, todayStr, weekStartStr]
  );
  const filteredPurchases = useMemo(
    () => (purchases || []).filter(p => p && filterByDate(p.purchaseDate)),
    [purchases, dateRange, customStartDate, customEndDate, todayStr, weekStartStr]
  );
  const filteredExpenses = useMemo(
    () => (expenses || []).filter(e => e && filterByDate(e.date)),
    [expenses, dateRange, customStartDate, customEndDate, todayStr, weekStartStr]
  );
  const filteredEffectiveReturns = useMemo(
    () => effectiveReturns.filter(er => filterByDate(er.returnDate)),
    [effectiveReturns, dateRange, customStartDate, customEndDate, todayStr, weekStartStr]
  );
  const filteredPayments = useMemo(
    () => (payments || []).filter(p => p && filterByDate(p.date)),
    [payments, dateRange, customStartDate, customEndDate, todayStr, weekStartStr]
  );

  // Accurate COGS & Profit Calculations using exact batch purchase prices + Additional Service Charges - Returns
  const financialMetrics = useMemo(() => {
    let grossSales = 0;
    let totalDiscount = 0;
    let medicineNetSales = 0;
    let additionalChargesRevenue = 0;
    let netSales = 0;
    let totalCOGS = 0;

    filteredSales.forEach(sale => {
      grossSales += Number(sale.subtotal || 0);
      totalDiscount += Number(sale.discountTotal || 0);
      medicineNetSales += getSaleMedicineRevenue(sale);
      additionalChargesRevenue += getSaleAdditionalChargesTotal(sale);
      netSales += Number(sale.grandTotal || 0);

      // Exact COGS = sum of (quantity * item.purchaseCost) from the specific sold batch (medicines only)
      const saleCOGS = (sale.items || []).reduce(
        (acc, item) => acc + Number(item?.quantity || 0) * Number(item?.purchaseCost || 0),
        0
      );
      totalCOGS += saleCOGS;
    });

    const totalExpenseAmount = filteredExpenses.reduce((acc, e) => acc + Number(e.amount || 0), 0);
    const totalReturnsAmount = filteredEffectiveReturns.reduce((acc, er) => acc + er.effectiveRefund, 0);
    const totalReturnsCogs = filteredEffectiveReturns.reduce((acc, er) => acc + er.effectiveCogs, 0);

    // Automatically deduct returned medicine amounts from medicine sales, net sales, and COGS
    medicineNetSales = Number((medicineNetSales - totalReturnsAmount).toFixed(2));
    netSales = Number((netSales - totalReturnsAmount).toFixed(2));
    totalCOGS = Number(Math.max(0, totalCOGS - totalReturnsCogs).toFixed(2));

    const grossProfit = Number((netSales - totalCOGS).toFixed(2));
    const netProfit = Number((grossProfit - totalExpenseAmount).toFixed(2));
    const grossMarginPercent = netSales > 0 ? ((grossProfit / netSales) * 100).toFixed(1) : '0';
    const netMarginPercent = netSales > 0 ? ((netProfit / netSales) * 100).toFixed(1) : '0';

    // Balance Sheet snapshots
    const supplierPayable = suppliers.reduce((sum, s) => sum + Number(s.outstandingBalance || 0), 0);
    const customerReceivable = customers.reduce((sum, c) => sum + Number(c.outstandingBalance || 0), 0);

    // Current Inventory Valuation
    let inventoryCost = 0;
    let inventoryRetail = 0;
    medicines.forEach(m => {
      (m.batches || []).forEach(b => {
        inventoryCost += Number(b?.quantity || 0) * Number(b?.purchasePrice || 0);
        inventoryRetail += Number(b?.quantity || 0) * Number(b?.salePrice || 0);
      });
    });

    return {
      grossSales: Number(grossSales.toFixed(2)),
      totalDiscount: Number(totalDiscount.toFixed(2)),
      medicineNetSales,
      additionalChargesRevenue: Number(additionalChargesRevenue.toFixed(2)),
      netSales,
      totalCOGS,
      grossProfit,
      totalExpenseAmount: Number(totalExpenseAmount.toFixed(2)),
      totalReturnsAmount: Number(totalReturnsAmount.toFixed(2)),
      netProfit,
      grossMarginPercent,
      netMarginPercent,
      supplierPayable,
      customerReceivable,
      inventoryCost,
      inventoryRetail,
      potentialProfitInStock: Math.max(0, inventoryRetail - inventoryCost),
    };
  }, [filteredSales, filteredExpenses, filteredEffectiveReturns, suppliers, customers, medicines]);

  // Additional Charges Category Breakdown & Detailed Entries for the Selected Period
  const additionalChargesReport = useMemo(() => {
    const summary = aggregateAdditionalChargesByCategory(filteredSales, true);
    const entries: {
      id: string;
      invoiceNumber: string;
      date: string;
      time: string;
      customerName: string;
      staffName: string;
      chargeName: string;
      isCustom: boolean;
      amount: number;
    }[] = [];

    filteredSales.forEach(sale => {
      getSaleAdditionalCharges(sale).forEach(chg => {
        entries.push({
          id: chg.id,
          invoiceNumber: sale.invoiceNumber,
          date: sale.date,
          time: sale.time,
          customerName: sale.customerName,
          staffName: chg.staffName || sale.staffName,
          chargeName: chg.chargeName,
          isCustom: Boolean(chg.isCustom),
          amount: Number(chg.amount || 0),
        });
      });
    });

    return {
      ...summary,
      entries,
    };
  }, [filteredSales]);

  // Actual Cash/Digital Collections vs Unpaid Credit Receivable (prevents unpaid Credit from inflating collected methods)
  const paymentCollections = useMemo(
    () =>
      aggregatePaymentCollections(
        filteredSales,
        filteredPayments,
        new Set((sales || []).map(s => s.id))
      ),
    [filteredSales, filteredPayments, sales]
  );

  // Medicine Formulation Sales Ranking
  const medicineSalesRanking = useMemo(() => {
    const map: Record<string, { name: string; quantity: number; revenue: number; cogs: number; profit: number }> = {};

    filteredSales.forEach(sale => {
      (sale.items || []).forEach(item => {
        if (!item || !item.medicineId) return;
        if (!map[item.medicineId]) {
          map[item.medicineId] = {
            name: String(item.medicineName || 'Medicine'),
            quantity: 0,
            revenue: 0,
            cogs: 0,
            profit: 0,
          };
        }
        const qty = Number(item.quantity || 0);
        const rev = Number(item.totalAmount || 0);
        const cost = qty * Number(item.purchaseCost || 0);
        map[item.medicineId].quantity += qty;
        map[item.medicineId].revenue += rev;
        map[item.medicineId].cogs += cost;
        map[item.medicineId].profit += rev - cost;
      });
    });

    return Object.values(map).sort((a, b) => b.revenue - a.revenue);
  }, [filteredSales]);

  const handleExportFinancialsCSV = () => {
    const rows = [
      { Metric: 'Medicine Gross Sales (Subtotal)', ValuePKR: financialMetrics.grossSales },
      { Metric: 'Total Customer Discounts', ValuePKR: financialMetrics.totalDiscount },
      { Metric: 'Net Medicine Revenue', ValuePKR: financialMetrics.medicineNetSales },
      { Metric: 'Additional Service Charges Revenue', ValuePKR: financialMetrics.additionalChargesRevenue },
      { Metric: 'Grand Total Net Revenue', ValuePKR: financialMetrics.netSales },
      { Metric: 'Cost of Goods Sold (Exact Batch COGS)', ValuePKR: financialMetrics.totalCOGS },
      { Metric: 'Gross Profit', ValuePKR: financialMetrics.grossProfit },
      { Metric: 'Operating Expenses', ValuePKR: financialMetrics.totalExpenseAmount },
      { Metric: 'Sale Returns & Refunds', ValuePKR: financialMetrics.totalReturnsAmount },
      { Metric: 'Net Clean Profit', ValuePKR: financialMetrics.netProfit },
      { Metric: 'Current Stock Valuation (Cost)', ValuePKR: financialMetrics.inventoryCost },
      { Metric: 'Current Stock Valuation (Retail)', ValuePKR: financialMetrics.inventoryRetail },
      { Metric: 'Outstanding Accounts Payable (Suppliers)', ValuePKR: financialMetrics.supplierPayable },
      { Metric: 'Outstanding Accounts Receivable (Patients)', ValuePKR: financialMetrics.customerReceivable },
    ];
    exportToCSV(`Financial_PnL_Statement_${getStoreTodayDateStr()}`, rows);
  };

  const handleExportAdditionalChargesCSV = () => {
    const rows = additionalChargesReport.categories.map(cat => ({
      CategoryOrService: cat.name,
      Type: cat.isDefault ? 'Default' : 'Custom',
      BillsCount: cat.count,
      TotalEarningsPKR: cat.total,
    }));
    exportToCSV(`Additional_Charges_Report_${getStoreTodayDateStr()}`, rows);
  };

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pro-card p-4">
        <div>
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#0F766E]" />
            Financial Analytics & Executive Management Reports
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Certified profit calculations using actual batch purchase costs, COGS, and expense ledgers
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Date Range Selector */}
          <select
            value={dateRange}
            onChange={e => setDateRange(e.target.value as any)}
            className="min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
          >
            <option value="today">Today</option>
            <option value="7days">This Week (Last 7 Days)</option>
            <option value="month">This Month (MTD)</option>
            <option value="year">Current Year (YTD)</option>
            <option value="custom">Custom Date Range</option>
            <option value="all">Lifetime History</option>
          </select>

          {dateRange === 'custom' && (
            <div className="flex flex-wrap items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs">
              <input
                type="date"
                value={customStartDate}
                onChange={e => setCustomStartDate(e.target.value)}
                aria-label="Start date"
                className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-mono text-slate-700"
              />
              <span className="text-slate-400 font-bold">to</span>
              <input
                type="date"
                value={customEndDate}
                onChange={e => setCustomEndDate(e.target.value)}
                aria-label="End date"
                className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-mono text-slate-700"
              />
            </div>
          )}

          <button
            onClick={reportTab === 'additional' ? handleExportAdditionalChargesCSV : handleExportFinancialsCSV}
            className="min-h-[40px] flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" /> Export Statement
          </button>

          <button
            onClick={() => window.print()}
            className="min-h-[40px] flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-xs shadow-xs transition-colors"
          >
            <Printer className="w-3.5 h-3.5" /> Print P&amp;L
          </button>
        </div>
      </div>

      {/* Tabs Bar (Horizontally Scrollable on Mobile) */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar border-b border-slate-200 pb-2">
        {[
          { id: 'financial', label: 'Profit & Loss Statement (COGS)' },
          { id: 'additional', label: 'Additional Charges & Services' },
          { id: 'sales', label: 'Formulation Sales & Margin Ranking' },
          { id: 'inventory', label: 'Stock Valuation & Working Capital' },
          { id: 'purchases', label: 'Procurement & Vendor Ledger' },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setReportTab(tab.id as any)}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all ${
              reportTab === tab.id
                ? 'bg-[#0F766E] text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Financial Profit & Loss Statement */}
      {reportTab === 'financial' && (
        <div className="space-y-4">
          {/* Main Profit Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 pro-card">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Net Sales Revenue
              </span>
              <h4 className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
                {formatPKR(financialMetrics.netSales)}
              </h4>
              <p className="text-[10px] text-slate-400 mt-1 tabular-nums">
                Gross: {formatPKR(financialMetrics.grossSales)} (Disc: -{formatPKR(financialMetrics.totalDiscount)})
              </p>
            </div>

            <div className="p-4 pro-card">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Cost of Goods Sold (COGS)
              </span>
              <h4 className="text-2xl font-black text-slate-700 mt-1 tabular-nums">
                {formatPKR(financialMetrics.totalCOGS)}
              </h4>
              <p className="text-[10px] text-slate-400 mt-1">
                Based on exact batch unit cost
              </p>
            </div>

            <div className="p-4 pro-card">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Gross Profit
              </span>
              <h4 className="text-2xl font-black text-[#0F766E] mt-1 tabular-nums">
                {formatPKR(financialMetrics.grossProfit)}
              </h4>
              <p className="text-[10px] text-teal-600 font-semibold mt-1 tabular-nums">
                Gross Margin: {financialMetrics.grossMarginPercent}%
              </p>
            </div>

            <div className="p-4 pro-card">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Net Clean Store Profit
              </span>
              <h4 className="text-2xl font-black text-emerald-700 mt-1 tabular-nums">
                {formatPKR(financialMetrics.netProfit)}
              </h4>
              <p className="text-[10px] text-emerald-600 font-semibold mt-1 tabular-nums">
                Net Margin: {financialMetrics.netMarginPercent}% (after expenses &amp; returns)
              </p>
            </div>
          </div>

          {/* Detailed Financial Breakdown Table */}
          <div className="pro-card p-4 sm:p-5">
            <h4 className="font-bold text-slate-900 text-sm mb-3">
              Comprehensive Income &amp; Expense Statement ({dateRange.toUpperCase()})
            </h4>

            <div className="space-y-2 text-xs tabular-nums">
              <div className="flex justify-between gap-3 py-2 border-b border-slate-100">
                <span className="text-slate-600 font-medium">1. Gross Counter Sales (Subtotal)</span>
                <span className="font-mono font-bold text-slate-900 shrink-0">{formatPKR(financialMetrics.grossSales)}</span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-100 text-emerald-700">
                <span className="font-medium">2. Less: Authorized Customer Discounts</span>
                <span className="font-mono font-bold shrink-0">-{formatPKR(financialMetrics.totalDiscount)}</span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-100 text-[#0F766E]">
                <span className="font-medium">3. Plus: Additional Service Charges (Doctor Fees, Nebulization, etc.)</span>
                <span className="font-mono font-bold shrink-0">+{formatPKR(financialMetrics.additionalChargesRevenue)}</span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-200 font-bold bg-slate-50 px-2.5 rounded-lg">
                <span className="text-slate-800">4. Net Total Revenue (Medicines + Services)</span>
                <span className="font-mono text-slate-900 shrink-0">{formatPKR(financialMetrics.netSales)}</span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-100 text-slate-600">
                <span className="font-medium">5. Less: Cost of Goods Sold (Exact Batch Purchase Cost)</span>
                <span className="font-mono font-bold text-rose-700 shrink-0">-{formatPKR(financialMetrics.totalCOGS)}</span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-200 font-bold bg-teal-50 px-2.5 rounded-lg text-teal-900">
                <span>6. Gross Margin Profit</span>
                <span className="font-mono text-base shrink-0">{formatPKR(financialMetrics.grossProfit)}</span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-100 text-slate-600">
                <span className="font-medium">7. Less: Operational Overhead (Rent, Electric, Salaries, Internet)</span>
                <span className="font-mono font-bold text-rose-700 shrink-0">-{formatPKR(financialMetrics.totalExpenseAmount)}</span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-100 text-slate-600">
                <span className="font-medium">8. Less: Sale Returns &amp; Customer Refunds</span>
                <span className="font-mono font-bold text-rose-700 shrink-0">-{formatPKR(financialMetrics.totalReturnsAmount)}</span>
              </div>
              <div className="flex justify-between items-center gap-3 py-3 border-t-2 border-[#0B191E] font-black text-sm bg-emerald-50 px-3 rounded-xl text-emerald-950">
                <span>NET STORE PROFIT (FINAL)</span>
                <span className="font-mono text-lg text-emerald-800 shrink-0">{formatPKR(financialMetrics.netProfit)}</span>
              </div>
            </div>
          </div>

          {/* Payment Method Collections & Credit Receivable Breakdown */}
          <div className="pro-card p-4 sm:p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-slate-900 text-sm">
                  Payment Collections &amp; Credit Breakdown
                </h4>
                <p className="text-xs text-slate-500">
                  Actual money collected (POS + Udhaar recoveries) vs unpaid credit receivable
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs font-mono">
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                  Collected: {formatPKR(paymentCollections.totalCollected)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold">
                  Credit Receivable: {formatPKR(paymentCollections.unpaidCreditReceivable)}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {Object.entries(paymentCollections.byMethod).map(([method, amt]) => (
                <div key={method} className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                  <span className="text-[10px] text-slate-500 uppercase font-semibold block">{method}</span>
                  <span className="text-base font-black font-mono text-slate-900 mt-0.5 block tabular-nums">{formatPKR(amt)}</span>
                </div>
              ))}
              <div className="p-3 bg-rose-50/70 rounded-xl border border-rose-200/80">
                <span className="text-[10px] text-rose-700 uppercase font-bold block">Credit Receivable</span>
                <span className="text-base font-black font-mono text-rose-700 mt-0.5 block tabular-nums">
                  {formatPKR(paymentCollections.unpaidCreditReceivable)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Additional Charges & Services Earnings Report */}
      {reportTab === 'additional' && (
        <div className="space-y-4">
          {/* Quick Period Filter Bar */}
          <div className="pro-card p-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <Stethoscope className="w-4 h-4 text-[#0F766E]" />
              <span>Filter Service Earnings:</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: '7days', label: 'This Week' },
                  { id: 'month', label: 'This Month' },
                  { id: 'custom', label: 'Custom Range' },
                  { id: 'all', label: 'All Time' },
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDateRange(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    dateRange === opt.id
                      ? 'bg-[#0F766E] text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Reconciled Revenue Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 pro-card">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Medicine Sales Revenue
              </span>
              <h4 className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
                {formatPKR(financialMetrics.medicineNetSales)}
              </h4>
              <p className="text-[10px] text-slate-400 mt-1">Excludes additional service charges</p>
            </div>

            <div className="p-4 pro-card border-teal-200/90 bg-teal-50/30">
              <span className="text-[11px] font-semibold text-[#0F766E] uppercase tracking-wider">
                Additional Charges Total
              </span>
              <h4 className="text-2xl font-black text-[#0F766E] mt-1 tabular-nums">
                {formatPKR(additionalChargesReport.totalAdditionalCharges)}
              </h4>
              <p className="text-[10px] text-teal-700 font-semibold mt-1 tabular-nums">
                {additionalChargesReport.totalEntries} service charge{additionalChargesReport.totalEntries !== 1 ? 's' : ''} recorded
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-gradient-to-r from-[#0B191E] to-[#114842] text-white shadow-sm">
              <span className="text-[11px] font-bold text-emerald-300 uppercase tracking-wider">
                Grand Total Earnings
              </span>
              <h4 className="text-2xl font-black text-white mt-1 font-mono tabular-nums">
                {formatPKR(financialMetrics.netSales)}
              </h4>
              <p className="text-[10px] text-emerald-200 mt-1">
                Reconciled across {filteredSales.length} finalized bill{filteredSales.length !== 1 ? 's' : ''}
              </p>
            </div>
          </div>

          {/* Category-Wise Additional Charges Table */}
          <div className="pro-card overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-slate-900 text-sm">
                  Category-Wise Additional Charges Earnings
                </h4>
                <p className="text-xs text-slate-500">
                  Default clinical services and custom charge names grouped automatically
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportAdditionalChargesCSV}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold uppercase text-[10px] tracking-wider">
                    <th className="p-3">Service / Category</th>
                    <th className="p-3 text-center">Type</th>
                    <th className="p-3 text-center">Bills / Count</th>
                    <th className="p-3 text-right">Share %</th>
                    <th className="p-3 text-right">Total Earnings (PKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {additionalChargesReport.categories.map(cat => {
                    const share =
                      additionalChargesReport.totalAdditionalCharges > 0
                        ? ((cat.total / additionalChargesReport.totalAdditionalCharges) * 100).toFixed(1)
                        : '0.0';
                    return (
                      <tr key={cat.name} className="hover:bg-slate-50">
                        <td className="p-3 font-bold text-slate-900">{cat.name}</td>
                        <td className="p-3 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              cat.isDefault
                                ? 'bg-slate-100 text-slate-700'
                                : 'bg-teal-50 text-[#0F766E] border border-teal-200'
                            }`}
                          >
                            {cat.isDefault ? 'Default' : 'Custom'}
                          </span>
                        </td>
                        <td className="p-3 text-center font-semibold text-slate-700">{cat.count}</td>
                        <td className="p-3 text-right font-mono text-slate-500">{share}%</td>
                        <td className="p-3 text-right font-mono font-bold text-[#0F766E]">
                          {formatPKR(cat.total)}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-emerald-50/70 font-black text-slate-900 border-t-2 border-slate-200">
                    <td className="p-3" colSpan={2}>
                      TOTAL ADDITIONAL CHARGES
                    </td>
                    <td className="p-3 text-center">{additionalChargesReport.totalEntries}</td>
                    <td className="p-3 text-right font-mono">100%</td>
                    <td className="p-3 text-right font-mono text-[#0F766E]">
                      {formatPKR(additionalChargesReport.totalAdditionalCharges)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent Additional Charge Entries Table */}
          <div className="pro-card overflow-hidden">
            <div className="p-4 border-b border-slate-200">
              <h4 className="font-bold text-slate-900 text-sm">
                Billed Service Charge Transactions ({additionalChargesReport.entries.length})
              </h4>
            </div>
            {additionalChargesReport.entries.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No additional service charges recorded in the selected period.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold uppercase text-[10px] tracking-wider">
                      <th className="p-3">Invoice #</th>
                      <th className="p-3">Date &amp; Time</th>
                      <th className="p-3">Service Name</th>
                      <th className="p-3">Customer / Patient</th>
                      <th className="p-3">Staff</th>
                      <th className="p-3 text-right">Amount (PKR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {additionalChargesReport.entries.map(entry => (
                      <tr key={entry.id} className="hover:bg-slate-50">
                        <td className="p-3 font-mono font-bold text-[#0F766E]">{entry.invoiceNumber}</td>
                        <td className="p-3 font-mono text-[11px] text-slate-600">
                          {entry.date} <span className="text-slate-400">{entry.time}</span>
                        </td>
                        <td className="p-3 font-bold text-slate-900">
                          {entry.chargeName}
                          {entry.isCustom && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-teal-50 text-[#0F766E] text-[9px] font-bold">
                              Custom
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-slate-700">{entry.customerName}</td>
                        <td className="p-3 text-slate-600">{entry.staffName}</td>
                        <td className="p-3 text-right font-mono font-bold text-slate-900">
                          {formatPKR(entry.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Medicine-Wise Sales & Profit Margins */}
      {reportTab === 'sales' && (
        <div className="pro-card overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-slate-900 text-sm">
              Formulation Performance &amp; Margin Contribution Ranking
            </h4>
            <span className="text-xs text-slate-500">
              Sorted by Gross Sales Revenue
            </span>
          </div>

          {/* Mobile Ranking Cards */}
          <div className="md:hidden divide-y divide-slate-100">
            {medicineSalesRanking.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No sales found for the selected date range.
              </div>
            ) : (
              medicineSalesRanking.map((m, idx) => {
                const marginPct = m.revenue > 0 ? ((m.profit / m.revenue) * 100).toFixed(1) : '0';
                return (
                  <div key={idx} className="p-3.5 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-[#0F766E] uppercase">Rank #{idx + 1}</span>
                        <p className="font-bold text-slate-900 text-sm truncate">{m.name}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-teal-50 text-[#0F766E] border border-teal-200 font-mono font-bold text-[10px] shrink-0 tabular-nums">
                        {marginPct}% Margin
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 bg-slate-50 p-2 rounded-xl border border-slate-100 tabular-nums">
                      <div>
                        <span className="text-[10px] text-slate-400 block">Units Sold</span>
                        <span className="font-bold text-slate-800">{m.quantity}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 block">Revenue</span>
                        <span className="font-mono font-bold text-slate-900">{formatPKR(m.revenue)}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-slate-400 block">Gross Profit</span>
                        <span className="font-mono font-bold text-emerald-700">{formatPKR(m.profit)}</span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold uppercase text-[10px] tracking-wider">
                  <th className="p-3">Rank</th>
                  <th className="p-3">Medicine Name</th>
                  <th className="p-3 text-center">Units Dispensed</th>
                  <th className="p-3 text-right">Revenue (PKR)</th>
                  <th className="p-3 text-right">Cost (COGS)</th>
                  <th className="p-3 text-right">Gross Profit (PKR)</th>
                  <th className="p-3 text-right">Margin %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {medicineSalesRanking.map((m, idx) => {
                  const marginPct = m.revenue > 0 ? ((m.profit / m.revenue) * 100).toFixed(1) : '0';
                  return (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="p-3 font-bold text-slate-400">#{idx + 1}</td>
                      <td className="p-3 font-bold text-slate-900">{m.name}</td>
                      <td className="p-3 text-center font-bold text-slate-800">{m.quantity}</td>
                      <td className="p-3 text-right font-mono font-bold text-slate-900">{formatPKR(m.revenue)}</td>
                      <td className="p-3 text-right font-mono text-slate-500">{formatPKR(m.cogs)}</td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-700">{formatPKR(m.profit)}</td>
                      <td className="p-3 text-right font-mono font-semibold text-teal-800">{marginPct}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Inventory Valuation */}
      {reportTab === 'inventory' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 pro-card">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Current Inventory Cost Valuation
              </span>
              <h4 className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
                {formatPKR(financialMetrics.inventoryCost)}
              </h4>
              <span className="text-[10px] text-slate-400">Working capital locked in active batches</span>
            </div>

            <div className="p-4 pro-card">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Current Inventory Retail Valuation
              </span>
              <h4 className="text-2xl font-black text-[#0F766E] mt-1 tabular-nums">
                {formatPKR(financialMetrics.inventoryRetail)}
              </h4>
              <span className="text-[10px] text-slate-400">Expected revenue when fully dispensed</span>
            </div>

            <div className="p-4 pro-card">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Unrealized Stock Profit
              </span>
              <h4 className="text-2xl font-black text-emerald-700 mt-1 tabular-nums">
                {formatPKR(financialMetrics.potentialProfitInStock)}
              </h4>
              <span className="text-[10px] text-slate-400">Projected inventory margin</span>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Procurement & Vendor Balances */}
      {reportTab === 'purchases' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 pro-card">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Total Outstanding Vendor Payables
              </span>
              <h4 className="text-2xl font-black text-rose-700 mt-1 tabular-nums">
                {formatPKR(financialMetrics.supplierPayable)}
              </h4>
              <span className="text-[10px] text-slate-400">Due to GSK, Getz, Abbott, Searle, etc.</span>
            </div>

            <div className="p-4 pro-card">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Total Customer Receivables (Credit)
              </span>
              <h4 className="text-2xl font-black text-amber-700 mt-1 tabular-nums">
                {formatPKR(financialMetrics.customerReceivable)}
              </h4>
              <span className="text-[10px] text-slate-400">Due from regular patient clinic accounts</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
