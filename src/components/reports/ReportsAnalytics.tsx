/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  BarChart3,
  Download,
  Printer,
  Filter,
  Search,
  RotateCcw,
  Stethoscope,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Layers,
  Package,
  TrendingUp,
  Boxes,
  Truck,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import {
  aggregateAdditionalChargesByCategory,
  aggregatePaymentCollections,
  computeRealizedSaleCogsAndCollections,
  formatPKR,
  exportToCSV,
  getEffectiveSaleReturns,
  getMedicineStockStatus,
  getSaleAdditionalCharges,
  getSaleAdditionalChargesTotal,
  getSaleCollectedBreakdown,
  getSaleOutstandingBalance,
  getSalePaymentStatus,
  getStoreTodayDateStr,
} from '../../utils/helpers';

type RankingSortKey =
  | 'revenue_desc'
  | 'revenue_asc'
  | 'qty_desc'
  | 'qty_asc'
  | 'profit_desc'
  | 'profit_asc'
  | 'margin_desc'
  | 'margin_asc'
  | 'price_desc'
  | 'price_asc'
  | 'name_asc'
  | 'generic_asc';

type InventorySortKey =
  | 'retail_desc'
  | 'cost_desc'
  | 'profit_desc'
  | 'qty_desc'
  | 'qty_asc'
  | 'price_desc'
  | 'price_asc'
  | 'name_asc'
  | 'generic_asc';

type AdditionalSortKey = 'date_desc' | 'amount_desc' | 'amount_asc' | 'service_asc';
type PurchaseSortKey = 'date_desc' | 'amount_desc' | 'amount_asc' | 'balance_desc';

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
    staffMembers,
    settings,
  } = useStore();

  const [reportTab, setReportTab] = useState<'financial' | 'additional' | 'sales' | 'inventory' | 'purchases'>('financial');
  const [dateRange, setDateRange] = useState<'today' | '7days' | 'month' | 'year' | 'all' | 'custom'>('month');

  const todayStr = useMemo(() => getStoreTodayDateStr(), []);
  const currentMonthStr = useMemo(() => todayStr.substring(0, 7), [todayStr]);
  const currentYearStr = useMemo(() => todayStr.substring(0, 4), [todayStr]);

  const [customStartDate, setCustomStartDate] = useState<string>(() => `${todayStr.substring(0, 7)}-01`);
  const [customEndDate, setCustomEndDate] = useState<string>(() => todayStr);

  // Tab 1 (Financial P&L & Category Breakdown) filters
  const [finPaymentFilter, setFinPaymentFilter] = useState<string>('All');
  const [finStaffFilter, setFinStaffFilter] = useState<string>('All');
  const [finPayStatusFilter, setFinPayStatusFilter] = useState<string>('All');
  const [finCategorySearch, setFinCategorySearch] = useState<string>('');
  const [finCategorySort, setFinCategorySort] = useState<'revenue_desc' | 'profit_desc' | 'qty_desc' | 'margin_desc' | 'name_asc'>('revenue_desc');
  const [finBreakdownMode, setFinBreakdownMode] = useState<'category' | 'item'>('category');
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});

  // Tab 2 (Additional Charges & Services) filters
  const [svcSearch, setSvcSearch] = useState<string>('');
  const [svcCategoryFilter, setSvcCategoryFilter] = useState<string>('All');
  const [svcStaffFilter, setSvcStaffFilter] = useState<string>('All');
  const [svcMinPrice, setSvcMinPrice] = useState<string>('');
  const [svcMaxPrice, setSvcMaxPrice] = useState<string>('');
  const [svcSort, setSvcSort] = useState<AdditionalSortKey>('date_desc');

  // Tab 3 (Formulation Sales & Margin Ranking) filters
  const [rankSearch, setRankSearch] = useState<string>('');
  const [rankCategoryFilter, setRankCategoryFilter] = useState<string>('All');
  const [rankTypeFilter, setRankTypeFilter] = useState<string>('All');
  const [rankMinPrice, setRankMinPrice] = useState<string>('');
  const [rankMaxPrice, setRankMaxPrice] = useState<string>('');
  const [rankMinUnits, setRankMinUnits] = useState<string>('');
  const [rankMarginTier, setRankMarginTier] = useState<'all' | 'high' | 'medium' | 'low' | 'loss'>('all');
  const [rankSort, setRankSort] = useState<RankingSortKey>('revenue_desc');

  // Tab 4 (Stock Valuation & Working Capital) filters
  const [invSearch, setInvSearch] = useState<string>('');
  const [invCategoryFilter, setInvCategoryFilter] = useState<string>('All');
  const [invTypeFilter, setInvTypeFilter] = useState<string>('All');
  const [invStatusFilter, setInvStatusFilter] = useState<string>('All');
  const [invMinPrice, setInvMinPrice] = useState<string>('');
  const [invMaxPrice, setInvMaxPrice] = useState<string>('');
  const [invSort, setInvSort] = useState<InventorySortKey>('retail_desc');

  // Tab 5 (Procurement & Vendor Ledger) filters
  const [poSearch, setPoSearch] = useState<string>('');
  const [poSupplierFilter, setPoSupplierFilter] = useState<string>('All');
  const [poStatusFilter, setPoStatusFilter] = useState<string>('All');
  const [poMinAmount, setPoMinAmount] = useState<string>('');
  const [poMaxAmount, setPoMaxAmount] = useState<string>('');
  const [poSort, setPoSort] = useState<PurchaseSortKey>('date_desc');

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
      return start <= end ? safeDate >= start && safeDate <= end : safeDate >= end && safeDate <= start;
    }
    return true;
  };

  // Index medicines by ID for generic name, category, dosage type & strength enrichment
  const medicineLookup = useMemo(() => {
    const map = new Map<
      string,
      { genericName: string; category: string; medicineType: string; strength: string }
    >();
    (medicines || []).forEach(m => {
      if (!m || !m.id) return;
      map.set(m.id, {
        genericName: String(m.genericName || '').trim(),
        category: String(m.category || 'General Medicine').trim(),
        medicineType: String(m.medicineType || '').trim(),
        strength: String(m.strength || '').trim(),
      });
    });
    return map;
  }, [medicines]);

  // Distinct sorted medicine categories & dosage types for dropdowns
  const allCategories = useMemo(() => {
    const set = new Set<string>();
    (medicines || []).forEach(m => {
      if (m?.category) set.add(String(m.category).trim());
    });
    return Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b));
  }, [medicines]);

  const allMedicineTypes = useMemo(() => {
    const set = new Set<string>();
    (medicines || []).forEach(m => {
      if (m?.medicineType) set.add(String(m.medicineType).trim());
    });
    return Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b));
  }, [medicines]);

  // Effective returns computed safely (prevents double deduction & handles cross-day / partial returns)
  const effectiveReturns = useMemo(
    () => getEffectiveSaleReturns(sales || [], saleReturns || []),
    [sales, saleReturns]
  );

  // Date-filtered datasets
  const dateFilteredSales = useMemo(
    () => (sales || []).filter(s => s && filterByDate(s.date)),
    [sales, dateRange, customStartDate, customEndDate, todayStr, weekStartStr]
  );
  const dateFilteredPurchases = useMemo(
    () => (purchases || []).filter(p => p && !p.invoiceOnly && filterByDate(p.purchaseDate)),
    [purchases, dateRange, customStartDate, customEndDate, todayStr, weekStartStr]
  );
  const dateFilteredExpenses = useMemo(
    () => (expenses || []).filter(e => e && filterByDate(e.date)),
    [expenses, dateRange, customStartDate, customEndDate, todayStr, weekStartStr]
  );
  const dateFilteredEffectiveReturns = useMemo(
    () => effectiveReturns.filter(er => filterByDate(er.returnDate)),
    [effectiveReturns, dateRange, customStartDate, customEndDate, todayStr, weekStartStr]
  );
  const dateFilteredPayments = useMemo(
    () => (payments || []).filter(p => p && filterByDate(p.date)),
    [payments, dateRange, customStartDate, customEndDate, todayStr, weekStartStr]
  );

  // Financial P&L filtered sales (when Tab 1 Payment Method / Staff / Payment Status filters are set)
  const hasFinancialFilters =
    finPaymentFilter !== 'All' || finStaffFilter !== 'All' || finPayStatusFilter !== 'All';

  const filteredSalesForFinancial = useMemo(() => {
    if (!hasFinancialFilters) return dateFilteredSales;
    return dateFilteredSales.filter(sale => {
      if (finPaymentFilter !== 'All') {
        const matchPrimary = sale.paymentMethod === finPaymentFilter;
        const matchSplit =
          Array.isArray(sale.paymentSplits) &&
          sale.paymentSplits.some(sp => sp.method === finPaymentFilter && Number(sp.amount || 0) > 0);
        if (!matchPrimary && !matchSplit) return false;
      }
      if (finStaffFilter !== 'All' && sale.staffId !== finStaffFilter) return false;
      if (finPayStatusFilter !== 'All' && getSalePaymentStatus(sale) !== finPayStatusFilter) return false;
      return true;
    });
  }, [dateFilteredSales, hasFinancialFilters, finPaymentFilter, finStaffFilter, finPayStatusFilter]);

  const filteredReturnsForFinancial = useMemo(() => {
    if (!hasFinancialFilters) return dateFilteredEffectiveReturns;
    return dateFilteredEffectiveReturns.filter(er => {
      const s = er.sale;
      if (!s) return false;
      if (finPaymentFilter !== 'All') {
        const matchPrimary = s.paymentMethod === finPaymentFilter;
        const matchSplit =
          Array.isArray(s.paymentSplits) &&
          s.paymentSplits.some(sp => sp.method === finPaymentFilter && Number(sp.amount || 0) > 0);
        if (!matchPrimary && !matchSplit) return false;
      }
      if (finStaffFilter !== 'All' && s.staffId !== finStaffFilter) return false;
      if (finPayStatusFilter !== 'All' && getSalePaymentStatus(s) !== finPayStatusFilter) return false;
      return true;
    });
  }, [dateFilteredEffectiveReturns, hasFinancialFilters, finPaymentFilter, finStaffFilter, finPayStatusFilter]);

  const filteredPaymentsForFinancial = useMemo(() => {
    if (!hasFinancialFilters) return dateFilteredPayments;
    if (finPayStatusFilter === 'Unpaid' || finPayStatusFilter === 'Partial Paid') return [];
    const saleIds = new Set((sales || []).map(s => s.id));
    return dateFilteredPayments.filter(p => {
      if (!p || p.type !== 'customer_payment' || p.isInitialSalePayment || saleIds.has(p.referenceId)) {
        return false;
      }
      if (finPaymentFilter !== 'All') {
        const matchPrimary = p.paymentMethod === finPaymentFilter;
        const matchSplit =
          Array.isArray(p.paymentSplits) &&
          p.paymentSplits.some(sp => sp.method === finPaymentFilter && Number(sp.amount || 0) > 0);
        if (!matchPrimary && !matchSplit) return false;
      }
      if (finStaffFilter !== 'All' && p.createdBy !== finStaffFilter) return false;
      return true;
    });
  }, [dateFilteredPayments, hasFinancialFilters, finPaymentFilter, finStaffFilter, finPayStatusFilter, sales]);

  // Cash-basis Realized COGS & Udhaar recovery reconciliation across full store history
  const realizedReconciliation = useMemo(
    () => computeRealizedSaleCogsAndCollections(sales || [], payments || [], effectiveReturns),
    [sales, payments, effectiveReturns]
  );

  // Scoped realized reconciliation when Payment Method / Staff / Status filters are active on Tab 1
  const scopedReconciliation = useMemo(() => {
    if (!hasFinancialFilters) return realizedReconciliation;
    const allSaleIds = new Set((sales || []).map(s => s.id));
    const filteredAllPayments = (payments || []).filter(p => {
      if (!p || p.type !== 'customer_payment' || p.isInitialSalePayment || allSaleIds.has(p.referenceId)) {
        return false;
      }
      if (finPayStatusFilter === 'Unpaid' || finPayStatusFilter === 'Partial Paid') return false;
      if (finPaymentFilter !== 'All') {
        const matchPrimary = p.paymentMethod === finPaymentFilter;
        const matchSplit =
          Array.isArray(p.paymentSplits) &&
          p.paymentSplits.some(sp => sp.method === finPaymentFilter && Number(sp.amount || 0) > 0);
        if (!matchPrimary && !matchSplit) return false;
      }
      if (finStaffFilter !== 'All' && p.createdBy !== finStaffFilter) return false;
      return true;
    });
    return computeRealizedSaleCogsAndCollections(sales || [], filteredAllPayments, effectiveReturns);
  }, [hasFinancialFilters, realizedReconciliation, sales, payments, effectiveReturns, finPaymentFilter, finStaffFilter, finPayStatusFilter]);

  // Accurate Cash-Basis Revenue, Realized COGS & Profit Calculations
  const financialMetrics = useMemo(() => {
    let grossSales = 0;
    let totalDiscount = 0;
    let billedAdditionalCharges = 0;
    let posCollectedMedicine = 0;
    let posCollectedCharges = 0;
    let posCollectedTotal = 0;
    let unpaidCreditDue = 0;
    let totalCOGS = 0;

    filteredSalesForFinancial.forEach(sale => {
      const sub = Math.max(0, Number(sale.subtotal || 0));
      const add = getSaleAdditionalChargesTotal(sale);
      const effectiveBillDisc = Math.min(sub, Math.max(0, Number(sale.discountTotal || 0)));
      const collected = getSaleCollectedBreakdown(sale);

      grossSales += sub;
      totalDiscount += effectiveBillDisc;
      billedAdditionalCharges += add;
      posCollectedMedicine += collected.medicineCollected;
      posCollectedCharges += collected.chargesCollected;
      posCollectedTotal += collected.totalCollected;
      if (sale.status !== 'returned') {
        unpaidCreditDue += getSaleOutstandingBalance(sale);
      }

      totalCOGS += scopedReconciliation.salePosRealizedCogsMap.get(sale.id) || 0;
    });

    let udhaarRecovered = 0;
    let recoveryRealizedCogs = 0;
    if (finPayStatusFilter !== 'Unpaid' && finPayStatusFilter !== 'Partial Paid') {
      scopedReconciliation.recoveryByDate.forEach((rec, dt) => {
        if (filterByDate(dt)) {
          udhaarRecovered += rec.amount;
          recoveryRealizedCogs += rec.realizedCogs;
        }
      });
    }

    const totalExpenseAmount = dateFilteredExpenses.reduce((acc, e) => acc + Number(e.amount || 0), 0);
    const totalReturnsAmount = filteredReturnsForFinancial.reduce((acc, er) => acc + er.effectiveRefund, 0);
    const totalCashReturns = filteredReturnsForFinancial.reduce((acc, er) => acc + er.effectiveCashRefunded, 0);
    const totalReturnsRealizedCogs = filteredReturnsForFinancial.reduce(
      (acc, er) => acc + scopedReconciliation.getReturnRealizedCogs(er),
      0
    );

    const medicineNetSales = Number((posCollectedMedicine - totalCashReturns).toFixed(2));
    const additionalChargesRevenue = Number(posCollectedCharges.toFixed(2));
    const netSales = Number((posCollectedTotal + udhaarRecovered - totalCashReturns).toFixed(2));
    totalCOGS = Number(Math.max(0, totalCOGS + recoveryRealizedCogs - totalReturnsRealizedCogs).toFixed(2));

    const grossProfit = Number((netSales - totalCOGS).toFixed(2));
    const netProfit = Number((grossProfit - totalExpenseAmount).toFixed(2));
    const grossMarginPercent = netSales > 0 ? ((grossProfit / netSales) * 100).toFixed(1) : '0';
    const netMarginPercent = netSales > 0 ? ((netProfit / netSales) * 100).toFixed(1) : '0';

    const supplierPayable = suppliers.reduce((sum, s) => sum + Number(s.outstandingBalance || 0), 0);
    const customerReceivable = customers.reduce((sum, c) => sum + Number(c.outstandingBalance || 0), 0);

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
      billedAdditionalCharges: Number(billedAdditionalCharges.toFixed(2)),
      unpaidCreditDue: Number(unpaidCreditDue.toFixed(2)),
      udhaarRecovered: Number(udhaarRecovered.toFixed(2)),
      medicineNetSales,
      additionalChargesRevenue,
      netSales,
      totalCOGS,
      grossProfit,
      totalExpenseAmount: Number(totalExpenseAmount.toFixed(2)),
      totalReturnsAmount: Number(totalReturnsAmount.toFixed(2)),
      totalCashReturns: Number(totalCashReturns.toFixed(2)),
      netProfit,
      grossMarginPercent,
      netMarginPercent,
      supplierPayable,
      customerReceivable,
      inventoryCost,
      inventoryRetail,
      potentialProfitInStock: Math.max(0, inventoryRetail - inventoryCost),
    };
  }, [
    filteredSalesForFinancial,
    dateFilteredExpenses,
    filteredReturnsForFinancial,
    scopedReconciliation,
    finPayStatusFilter,
    suppliers,
    customers,
    medicines,
    dateRange,
    customStartDate,
    customEndDate,
    todayStr,
    weekStartStr,
  ]);

  // Category-Wise & Item-Wise Sales & Profit Breakdown inside Tab 1 (supports search + sorting + expandable rows)
  const { categorySalesBreakdown, itemSalesBreakdown, breakdownSummary } = useMemo(() => {
    type ItemAgg = {
      key: string;
      medicineId: string;
      name: string;
      genericName: string;
      category: string;
      medicineType: string;
      units: number;
      revenue: number;
      cogs: number;
      profit: number;
    };

    const catMap = new Map<
      string,
      { category: string; units: number; revenue: number; cogs: number; profit: number }
    >();
    const catItemMap = new Map<string, Map<string, ItemAgg>>();
    const allItemMap = new Map<string, ItemAgg>();

    filteredSalesForFinancial
      .filter(s => s.status !== 'returned')
      .forEach(sale => {
        (sale.items || []).forEach(item => {
          if (!item || !item.medicineId) return;
          const info = medicineLookup.get(item.medicineId);
          const cat = info?.category || 'General Medicine';
          const medName = String(item.medicineName || 'Medicine').trim();
          const itemKey = String(item.medicineId);
          const qty = Number(item.quantity || 0);
          const rev = Number(item.totalAmount || 0);
          const cost = qty * Number(item.purchaseCost || 0);

          if (!catMap.has(cat)) {
            catMap.set(cat, { category: cat, units: 0, revenue: 0, cogs: 0, profit: 0 });
            catItemMap.set(cat, new Map());
          }
          const cEntry = catMap.get(cat)!;
          cEntry.units += qty;
          cEntry.revenue += rev;
          cEntry.cogs += cost;
          cEntry.profit += rev - cost;

          const cItems = catItemMap.get(cat)!;
          if (!cItems.has(itemKey)) {
            cItems.set(itemKey, {
              key: itemKey,
              medicineId: itemKey,
              name: medName,
              genericName: info?.genericName || '',
              category: cat,
              medicineType: info?.medicineType || '',
              units: 0,
              revenue: 0,
              cogs: 0,
              profit: 0,
            });
          }
          const ci = cItems.get(itemKey)!;
          ci.units += qty;
          ci.revenue += rev;
          ci.cogs += cost;
          ci.profit += rev - cost;

          if (!allItemMap.has(itemKey)) {
            allItemMap.set(itemKey, {
              key: itemKey,
              medicineId: itemKey,
              name: medName,
              genericName: info?.genericName || '',
              category: cat,
              medicineType: info?.medicineType || '',
              units: 0,
              revenue: 0,
              cogs: 0,
              profit: 0,
            });
          }
          const ai = allItemMap.get(itemKey)!;
          ai.units += qty;
          ai.revenue += rev;
          ai.cogs += cost;
          ai.profit += rev - cost;
        });
      });

    const totalAllRev = Array.from(catMap.values()).reduce((s, r) => s + r.revenue, 0);
    const totalAllUnits = Array.from(catMap.values()).reduce((s, r) => s + r.units, 0);
    const totalAllCogs = Array.from(catMap.values()).reduce((s, r) => s + r.cogs, 0);
    const totalAllProfit = Array.from(catMap.values()).reduce((s, r) => s + r.profit, 0);
    const q = finCategorySearch.trim().toLowerCase();

    const sortByKey = <T extends { revenue: number; profit: number; units: number; marginPct: number }>(
      arr: T[],
      getName: (x: T) => string
    ) => {
      arr.sort((a, b) => {
        if (finCategorySort === 'profit_desc') return b.profit - a.profit;
        if (finCategorySort === 'qty_desc') return b.units - a.units;
        if (finCategorySort === 'margin_desc') return b.marginPct - a.marginPct;
        if (finCategorySort === 'name_asc') return getName(a).localeCompare(getName(b));
        return b.revenue - a.revenue;
      });
      return arr;
    };

    const categories = Array.from(catMap.values())
      .map(r => {
        const marginPct = r.revenue > 0 ? (r.profit / r.revenue) * 100 : 0;
        const sharePct = totalAllRev > 0 ? (r.revenue / totalAllRev) * 100 : 0;
        const nestedItems = sortByKey(
          Array.from(catItemMap.get(r.category)?.values() || []).map(it => ({
            ...it,
            revenue: Number(it.revenue.toFixed(2)),
            cogs: Number(it.cogs.toFixed(2)),
            profit: Number(it.profit.toFixed(2)),
            avgPrice: it.units > 0 ? Number((it.revenue / it.units).toFixed(2)) : 0,
            marginPct: it.revenue > 0 ? (it.profit / it.revenue) * 100 : 0,
            shareInCatPct: r.revenue > 0 ? (it.revenue / r.revenue) * 100 : 0,
          })),
          x => x.name
        );
        return {
          ...r,
          itemsCount: nestedItems.length,
          items: nestedItems,
          revenue: Number(r.revenue.toFixed(2)),
          cogs: Number(r.cogs.toFixed(2)),
          profit: Number(r.profit.toFixed(2)),
          marginPct,
          sharePct,
        };
      })
      .filter(r => !q || r.category.toLowerCase().includes(q) || r.items.some(i => i.name.toLowerCase().includes(q) || i.genericName.toLowerCase().includes(q)));

    sortByKey(categories, x => x.category);

    const items = Array.from(allItemMap.values())
      .map(it => ({
        ...it,
        revenue: Number(it.revenue.toFixed(2)),
        cogs: Number(it.cogs.toFixed(2)),
        profit: Number(it.profit.toFixed(2)),
        avgPrice: it.units > 0 ? Number((it.revenue / it.units).toFixed(2)) : 0,
        marginPct: it.revenue > 0 ? (it.profit / it.revenue) * 100 : 0,
        sharePct: totalAllRev > 0 ? (it.revenue / totalAllRev) * 100 : 0,
      }))
      .filter(
        it =>
          !q ||
          it.name.toLowerCase().includes(q) ||
          it.genericName.toLowerCase().includes(q) ||
          it.category.toLowerCase().includes(q)
      );

    sortByKey(items, x => x.name);

    return {
      categorySalesBreakdown: categories,
      itemSalesBreakdown: items,
      breakdownSummary: {
        totalCategories: catMap.size,
        totalItems: allItemMap.size,
        totalUnits: totalAllUnits,
        totalRevenue: Number(totalAllRev.toFixed(2)),
        totalCogs: Number(totalAllCogs.toFixed(2)),
        totalProfit: Number(totalAllProfit.toFixed(2)),
        avgMarginPct: totalAllRev > 0 ? (totalAllProfit / totalAllRev) * 100 : 0,
        topCategory: categories[0] || null,
        topItem: items[0] || null,
      },
    };
  }, [filteredSalesForFinancial, medicineLookup, finCategorySearch, finCategorySort]);

  // Additional Charges Category Breakdown & Detailed Entries for the Selected Period (Collected + Filterable)
  const additionalChargesReport = useMemo(() => {
    const summary = aggregateAdditionalChargesByCategory(dateFilteredSales, true, true);
    const rawEntries: {
      id: string;
      invoiceNumber: string;
      date: string;
      time: string;
      customerName: string;
      staffId: string;
      staffName: string;
      chargeName: string;
      isCustom: boolean;
      amount: number;
    }[] = [];

    dateFilteredSales.forEach(sale => {
      if (!sale) return;
      const billedTotal = getSaleAdditionalChargesTotal(sale);
      const collectedTotal = getSaleCollectedBreakdown(sale).chargesCollected;
      if (billedTotal <= 0.005 || collectedTotal <= 0.005) return;
      const validCharges = getSaleAdditionalCharges(sale).filter(c => Number(c.amount || 0) > 0);
      if (validCharges.length === 0) return;
      const rawSum = validCharges.reduce((s, c) => s + Number(c.amount || 0), 0);
      const ratio = rawSum > 0.005 ? Math.min(1, collectedTotal / rawSum) : 1;
      let running = 0;

      validCharges.forEach((chg, idx) => {
        const rawAmt = Number(chg.amount || 0);
        const collectedAmt =
          ratio >= 0.999999
            ? Number(rawAmt.toFixed(2))
            : idx === validCharges.length - 1
            ? Number(Math.max(0, collectedTotal - running).toFixed(2))
            : Number((rawAmt * ratio).toFixed(2));
        running = Number((running + collectedAmt).toFixed(2));
        if (collectedAmt <= 0) return;
        rawEntries.push({
          id: chg.id,
          invoiceNumber: sale.invoiceNumber,
          date: sale.date,
          time: sale.time,
          customerName: sale.customerName,
          staffId: chg.staffId || sale.staffId,
          staffName: chg.staffName || sale.staffName,
          chargeName: chg.chargeName,
          isCustom: Boolean(chg.isCustom),
          amount: collectedAmt,
        });
      });
    });

    const minAmt = svcMinPrice !== '' ? Number(svcMinPrice) : null;
    const maxAmt = svcMaxPrice !== '' ? Number(svcMaxPrice) : null;
    const q = svcSearch.trim().toLowerCase();

    const filteredEntries = rawEntries.filter(entry => {
      if (svcCategoryFilter !== 'All' && entry.chargeName.toLowerCase() !== svcCategoryFilter.toLowerCase()) {
        return false;
      }
      if (svcStaffFilter !== 'All' && entry.staffId !== svcStaffFilter) {
        return false;
      }
      if (minAmt !== null && !Number.isNaN(minAmt) && entry.amount < minAmt) return false;
      if (maxAmt !== null && !Number.isNaN(maxAmt) && entry.amount > maxAmt) return false;
      if (q) {
        const hay = `${entry.invoiceNumber} ${entry.chargeName} ${entry.customerName} ${entry.staffName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filteredEntries.sort((a, b) => {
      if (svcSort === 'amount_desc') return b.amount - a.amount;
      if (svcSort === 'amount_asc') return a.amount - b.amount;
      if (svcSort === 'service_asc') return a.chargeName.localeCompare(b.chargeName);
      const dc = String(b.date || '').localeCompare(String(a.date || ''));
      return dc !== 0 ? dc : String(b.time || '').localeCompare(String(a.time || ''));
    });

    const filteredCategories = summary.categories.filter(cat => {
      if (svcCategoryFilter !== 'All' && cat.name.toLowerCase() !== svcCategoryFilter.toLowerCase()) {
        return false;
      }
      if (q && !cat.name.toLowerCase().includes(q)) return false;
      return true;
    });

    const filteredTotalCharges = Number(
      filteredEntries.reduce((sum, e) => sum + e.amount, 0).toFixed(2)
    );

    return {
      ...summary,
      categories: filteredCategories,
      entries: filteredEntries,
      filteredTotalCharges,
      serviceOptions: summary.categories.map(c => c.name),
    };
  }, [dateFilteredSales, svcCategoryFilter, svcStaffFilter, svcMinPrice, svcMaxPrice, svcSearch, svcSort]);

  // Actual Cash/Digital Collections vs Unpaid Credit Receivable (net of cash refunds)
  const paymentCollections = useMemo(
    () =>
      aggregatePaymentCollections(
        filteredSalesForFinancial,
        filteredPaymentsForFinancial,
        new Set((sales || []).map(s => s.id)),
        filteredReturnsForFinancial
      ),
    [filteredSalesForFinancial, filteredPaymentsForFinancial, filteredReturnsForFinancial, sales]
  );

  // Medicine Formulation Sales & Margin Ranking (Enriched with Generic Name, Category, Type, Unit Price + Full Filtering & Sorting)
  const medicineSalesAnalysis = useMemo(() => {
    const map: Record<
      string,
      {
        medicineId: string;
        name: string;
        genericName: string;
        category: string;
        medicineType: string;
        strength: string;
        quantity: number;
        revenue: number;
        cogs: number;
        profit: number;
        avgUnitPrice: number;
        avgUnitCost: number;
        marginPct: number;
      }
    > = {};

    dateFilteredSales
      .filter(s => s.status !== 'returned')
      .forEach(sale => {
        (sale.items || []).forEach(item => {
          if (!item || !item.medicineId) return;
          const info = medicineLookup.get(item.medicineId);
          const resolvedGeneric = String(item.genericName || info?.genericName || '').trim();
          const resolvedCategory = info?.category || 'General Medicine';
          const resolvedType = info?.medicineType || '';
          const resolvedStrength = info?.strength || '';

          if (!map[item.medicineId]) {
            map[item.medicineId] = {
              medicineId: item.medicineId,
              name: String(item.medicineName || 'Medicine'),
              genericName: resolvedGeneric,
              category: resolvedCategory,
              medicineType: resolvedType,
              strength: resolvedStrength,
              quantity: 0,
              revenue: 0,
              cogs: 0,
              profit: 0,
              avgUnitPrice: 0,
              avgUnitCost: 0,
              marginPct: 0,
            };
          } else if (!map[item.medicineId].genericName && resolvedGeneric) {
            map[item.medicineId].genericName = resolvedGeneric;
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

    const allItems = Object.values(map).map(item => {
      const avgUnitPrice = item.quantity > 0 ? item.revenue / item.quantity : 0;
      const avgUnitCost = item.quantity > 0 ? item.cogs / item.quantity : 0;
      const marginPct = item.revenue > 0 ? (item.profit / item.revenue) * 100 : 0;
      return {
        ...item,
        revenue: Number(item.revenue.toFixed(2)),
        cogs: Number(item.cogs.toFixed(2)),
        profit: Number(item.profit.toFixed(2)),
        avgUnitPrice: Number(avgUnitPrice.toFixed(2)),
        avgUnitCost: Number(avgUnitCost.toFixed(2)),
        marginPct,
      };
    });

    const q = rankSearch.trim().toLowerCase();
    const minP = rankMinPrice !== '' ? Number(rankMinPrice) : null;
    const maxP = rankMaxPrice !== '' ? Number(rankMaxPrice) : null;
    const minU = rankMinUnits !== '' ? Number(rankMinUnits) : null;

    const filtered = allItems.filter(item => {
      if (rankCategoryFilter !== 'All' && item.category !== rankCategoryFilter) return false;
      if (rankTypeFilter !== 'All' && item.medicineType !== rankTypeFilter) return false;
      if (minP !== null && !Number.isNaN(minP) && item.avgUnitPrice < minP) return false;
      if (maxP !== null && !Number.isNaN(maxP) && item.avgUnitPrice > maxP) return false;
      if (minU !== null && !Number.isNaN(minU) && item.quantity < minU) return false;
      if (rankMarginTier === 'high' && item.marginPct < 40) return false;
      if (rankMarginTier === 'medium' && (item.marginPct < 15 || item.marginPct >= 40)) return false;
      if (rankMarginTier === 'low' && (item.marginPct < 0 || item.marginPct >= 15)) return false;
      if (rankMarginTier === 'loss' && item.marginPct >= 0) return false;
      if (q) {
        const hay = `${item.name} ${item.genericName} ${item.category} ${item.medicineType} ${item.strength}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      switch (rankSort) {
        case 'revenue_asc':
          return a.revenue - b.revenue;
        case 'qty_desc':
          return b.quantity - a.quantity;
        case 'qty_asc':
          return a.quantity - b.quantity;
        case 'profit_desc':
          return b.profit - a.profit;
        case 'profit_asc':
          return a.profit - b.profit;
        case 'margin_desc':
          return b.marginPct - a.marginPct;
        case 'margin_asc':
          return a.marginPct - b.marginPct;
        case 'price_desc':
          return b.avgUnitPrice - a.avgUnitPrice;
        case 'price_asc':
          return a.avgUnitPrice - b.avgUnitPrice;
        case 'name_asc':
          return a.name.localeCompare(b.name);
        case 'generic_asc':
          return (a.genericName || a.name).localeCompare(b.genericName || b.name);
        case 'revenue_desc':
        default:
          return b.revenue - a.revenue;
      }
    });

    const totals = filtered.reduce(
      (acc, m) => {
        acc.units += m.quantity;
        acc.revenue += m.revenue;
        acc.cogs += m.cogs;
        acc.profit += m.profit;
        return acc;
      },
      { units: 0, revenue: 0, cogs: 0, profit: 0 }
    );

    return {
      totalUniqueCount: allItems.length,
      items: filtered,
      totals: {
        units: totals.units,
        revenue: Number(totals.revenue.toFixed(2)),
        cogs: Number(totals.cogs.toFixed(2)),
        profit: Number(totals.profit.toFixed(2)),
        marginPct: totals.revenue > 0 ? ((totals.profit / totals.revenue) * 100).toFixed(1) : '0.0',
      },
    };
  }, [
    dateFilteredSales,
    medicineLookup,
    rankSearch,
    rankCategoryFilter,
    rankTypeFilter,
    rankMinPrice,
    rankMaxPrice,
    rankMinUnits,
    rankMarginTier,
    rankSort,
  ]);

  // Tab 4: Filtered Stock Valuation & Working Capital Item Breakdown
  const inventoryValuationAnalysis = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    const minP = invMinPrice !== '' ? Number(invMinPrice) : null;
    const maxP = invMaxPrice !== '' ? Number(invMaxPrice) : null;
    const expiryDays = settings?.expiryAlertDays ?? 90;

    const rows = (medicines || [])
      .filter(Boolean)
      .map(med => {
        const batches = med.batches || [];
        let qty = 0;
        let costVal = 0;
        let retailVal = 0;
        batches.forEach(b => {
          const bq = Number(b?.quantity || 0);
          qty += bq;
          costVal += bq * Number(b?.purchasePrice || 0);
          retailVal += bq * Number(b?.salePrice || 0);
        });
        const unitSalePrice =
          qty > 0
            ? retailVal / qty
            : Number(med.fixedSalePrice || batches[0]?.salePrice || 0);
        const unitCostPrice =
          qty > 0
            ? costVal / qty
            : Number(med.fixedPurchasePrice || batches[0]?.purchasePrice || 0);
        const stockInfo = getMedicineStockStatus(med, expiryDays);

        return {
          id: med.id,
          name: med.name,
          genericName: String(med.genericName || '').trim(),
          category: String(med.category || 'General Medicine').trim(),
          medicineType: String(med.medicineType || '').trim(),
          strength: String(med.strength || '').trim(),
          status: stockInfo.status,
          statusLabel: stockInfo.label,
          badgeBg: stockInfo.badgeBg,
          qty,
          unitCostPrice: Number(unitCostPrice.toFixed(2)),
          unitSalePrice: Number(unitSalePrice.toFixed(2)),
          costVal: Number(costVal.toFixed(2)),
          retailVal: Number(retailVal.toFixed(2)),
          potentialProfit: Number(Math.max(0, retailVal - costVal).toFixed(2)),
        };
      })
      .filter(row => {
        if (invCategoryFilter !== 'All' && row.category !== invCategoryFilter) return false;
        if (invTypeFilter !== 'All' && row.medicineType !== invTypeFilter) return false;
        if (invStatusFilter !== 'All' && row.status !== invStatusFilter) return false;
        if (minP !== null && !Number.isNaN(minP) && row.unitSalePrice < minP) return false;
        if (maxP !== null && !Number.isNaN(maxP) && row.unitSalePrice > maxP) return false;
        if (q) {
          const hay = `${row.name} ${row.genericName} ${row.category} ${row.medicineType} ${row.strength}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    rows.sort((a, b) => {
      switch (invSort) {
        case 'cost_desc':
          return b.costVal - a.costVal;
        case 'profit_desc':
          return b.potentialProfit - a.potentialProfit;
        case 'qty_desc':
          return b.qty - a.qty;
        case 'qty_asc':
          return a.qty - b.qty;
        case 'price_desc':
          return b.unitSalePrice - a.unitSalePrice;
        case 'price_asc':
          return a.unitSalePrice - b.unitSalePrice;
        case 'name_asc':
          return a.name.localeCompare(b.name);
        case 'generic_asc':
          return (a.genericName || a.name).localeCompare(b.genericName || b.name);
        case 'retail_desc':
        default:
          return b.retailVal - a.retailVal;
      }
    });

    const totals = rows.reduce(
      (acc, r) => {
        acc.qty += r.qty;
        acc.costVal += r.costVal;
        acc.retailVal += r.retailVal;
        acc.potentialProfit += r.potentialProfit;
        return acc;
      },
      { qty: 0, costVal: 0, retailVal: 0, potentialProfit: 0 }
    );

    return {
      totalCatalogCount: (medicines || []).length,
      items: rows,
      totals: {
        qty: totals.qty,
        costVal: Number(totals.costVal.toFixed(2)),
        retailVal: Number(totals.retailVal.toFixed(2)),
        potentialProfit: Number(totals.potentialProfit.toFixed(2)),
      },
    };
  }, [
    medicines,
    settings?.expiryAlertDays,
    invSearch,
    invCategoryFilter,
    invTypeFilter,
    invStatusFilter,
    invMinPrice,
    invMaxPrice,
    invSort,
  ]);

  // Tab 5: Filtered Purchases & Vendor Balances
  const procurementAnalysis = useMemo(() => {
    const q = poSearch.trim().toLowerCase();
    const minA = poMinAmount !== '' ? Number(poMinAmount) : null;
    const maxA = poMaxAmount !== '' ? Number(poMaxAmount) : null;

    const filteredPOs = dateFilteredPurchases
      .filter(po => {
        if (poSupplierFilter !== 'All' && po.supplierId !== poSupplierFilter) return false;
        if (poStatusFilter !== 'All' && po.paymentStatus !== poStatusFilter) return false;
        const amt = Number(po.totalAmount || 0);
        if (minA !== null && !Number.isNaN(minA) && amt < minA) return false;
        if (maxA !== null && !Number.isNaN(maxA) && amt > maxA) return false;
        if (q) {
          const itemNames = (po.items || [])
            .map(i => {
              const info = medicineLookup.get(i.medicineId);
              return `${i.medicineName} ${info?.genericName || ''}`;
            })
            .join(' ');
          const hay = `${po.purchaseNumber} ${po.invoiceNumber} ${po.supplierName} ${itemNames}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (poSort === 'amount_desc') return Number(b.totalAmount || 0) - Number(a.totalAmount || 0);
        if (poSort === 'amount_asc') return Number(a.totalAmount || 0) - Number(b.totalAmount || 0);
        if (poSort === 'balance_desc') return Number(b.balanceAmount || 0) - Number(a.balanceAmount || 0);
        return String(b.purchaseDate || '').localeCompare(String(a.purchaseDate || ''));
      });

    const filteredSuppliers = (suppliers || []).filter(s => {
      if (!s) return false;
      if (poSupplierFilter !== 'All' && s.id !== poSupplierFilter) return false;
      if (q && !`${s.companyName} ${s.contactPerson} ${s.phone}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const poTotalAmount = Number(
      filteredPOs.reduce((sum, p) => sum + Number(p.totalAmount || 0), 0).toFixed(2)
    );
    const poTotalPaid = Number(
      filteredPOs.reduce((sum, p) => sum + Number(p.paidAmount || 0), 0).toFixed(2)
    );
    const poTotalBalance = Number(
      filteredPOs.reduce((sum, p) => sum + Number(p.balanceAmount || 0), 0).toFixed(2)
    );

    return {
      filteredPOs,
      filteredSuppliers,
      poTotalAmount,
      poTotalPaid,
      poTotalBalance,
    };
  }, [
    dateFilteredPurchases,
    suppliers,
    medicineLookup,
    poSearch,
    poSupplierFilter,
    poStatusFilter,
    poMinAmount,
    poMaxAmount,
    poSort,
  ]);

  const rankSortLabelMap: Record<RankingSortKey, string> = {
    revenue_desc: 'Gross Sales Revenue (High to Low)',
    revenue_asc: 'Gross Sales Revenue (Low to High)',
    qty_desc: 'Units Dispensed (High to Low)',
    qty_asc: 'Units Dispensed (Low to High)',
    profit_desc: 'Gross Profit (High to Low)',
    profit_asc: 'Gross Profit (Low to High)',
    margin_desc: 'Margin % (High to Low)',
    margin_asc: 'Margin % (Low to High)',
    price_desc: 'Avg Unit Price (High to Low)',
    price_asc: 'Avg Unit Price (Low to High)',
    name_asc: 'Medicine Name (A–Z)',
    generic_asc: 'Generic Name (A–Z)',
  };

  const handleExportFinancialsCSV = () => {
    const rows = [
      { Metric: 'Medicine Gross Sales (Subtotal)', ValuePKR: financialMetrics.grossSales },
      { Metric: 'Total Customer Discounts', ValuePKR: financialMetrics.totalDiscount },
      { Metric: 'Billed Additional Service Charges', ValuePKR: financialMetrics.billedAdditionalCharges },
      { Metric: 'Less: Unpaid Credit / Udhaar Due', ValuePKR: financialMetrics.unpaidCreditDue },
      { Metric: 'Plus: Udhaar Recovery Collections', ValuePKR: financialMetrics.udhaarRecovered },
      { Metric: 'Less: Cash Refunds on Sale Returns', ValuePKR: financialMetrics.totalCashReturns },
      { Metric: 'Net Collected Revenue (Medicines + Services + Recoveries)', ValuePKR: financialMetrics.netSales },
      { Metric: 'Cost of Goods Sold (Realized Batch COGS)', ValuePKR: financialMetrics.totalCOGS },
      { Metric: 'Gross Profit', ValuePKR: financialMetrics.grossProfit },
      { Metric: 'Operating Expenses', ValuePKR: financialMetrics.totalExpenseAmount },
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

  const handleExportRankingCSV = () => {
    const rows = medicineSalesAnalysis.items.map((m, idx) => ({
      Rank: idx + 1,
      MedicineName: m.name,
      GenericName: m.genericName || '-',
      Category: m.category,
      Type: m.medicineType || '-',
      UnitsDispensed: m.quantity,
      AvgUnitPricePKR: m.avgUnitPrice,
      RevenuePKR: m.revenue,
      CostCOGSPKR: m.cogs,
      GrossProfitPKR: m.profit,
      MarginPercent: Number(m.marginPct.toFixed(1)),
    }));
    exportToCSV(`Formulation_Sales_Ranking_${getStoreTodayDateStr()}`, rows);
  };

  const handleExportInventoryCSV = () => {
    const rows = inventoryValuationAnalysis.items.map(r => ({
      MedicineName: r.name,
      GenericName: r.genericName || '-',
      Category: r.category,
      Type: r.medicineType || '-',
      Status: r.statusLabel,
      StockQty: r.qty,
      UnitCostPKR: r.unitCostPrice,
      UnitSalePricePKR: r.unitSalePrice,
      TotalCostValuePKR: r.costVal,
      TotalRetailValuePKR: r.retailVal,
      PotentialProfitPKR: r.potentialProfit,
    }));
    exportToCSV(`Stock_Valuation_${getStoreTodayDateStr()}`, rows);
  };

  const handleExportPurchasesCSV = () => {
    const rows = procurementAnalysis.filteredPOs.map(po => ({
      PurchaseNumber: po.purchaseNumber,
      Date: po.purchaseDate,
      Supplier: po.supplierName,
      SupplierInvoice: po.invoiceNumber,
      PaymentStatus: po.paymentStatus,
      TotalAmountPKR: po.totalAmount,
      PaidAmountPKR: po.paidAmount,
      BalanceDuePKR: po.balanceAmount,
    }));
    exportToCSV(`Procurement_Ledger_${getStoreTodayDateStr()}`, rows);
  };

  const handlePrimaryExport = () => {
    if (reportTab === 'additional') handleExportAdditionalChargesCSV();
    else if (reportTab === 'sales') handleExportRankingCSV();
    else if (reportTab === 'inventory') handleExportInventoryCSV();
    else if (reportTab === 'purchases') handleExportPurchasesCSV();
    else handleExportFinancialsCSV();
  };

  const hasRankFilters =
    rankSearch.trim() !== '' ||
    rankCategoryFilter !== 'All' ||
    rankTypeFilter !== 'All' ||
    rankMinPrice !== '' ||
    rankMaxPrice !== '' ||
    rankMinUnits !== '' ||
    rankMarginTier !== 'all' ||
    rankSort !== 'revenue_desc';

  const hasInvFilters =
    invSearch.trim() !== '' ||
    invCategoryFilter !== 'All' ||
    invTypeFilter !== 'All' ||
    invStatusFilter !== 'All' ||
    invMinPrice !== '' ||
    invMaxPrice !== '' ||
    invSort !== 'retail_desc';

  const hasSvcFilters =
    svcSearch.trim() !== '' ||
    svcCategoryFilter !== 'All' ||
    svcStaffFilter !== 'All' ||
    svcMinPrice !== '' ||
    svcMaxPrice !== '' ||
    svcSort !== 'date_desc';

  const hasPoFilters =
    poSearch.trim() !== '' ||
    poSupplierFilter !== 'All' ||
    poStatusFilter !== 'All' ||
    poMinAmount !== '' ||
    poMaxAmount !== '' ||
    poSort !== 'date_desc';

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pro-card p-4">
        <div>
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#0F766E]" />
            Financial Analytics &amp; Executive Management Reports
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Certified profit calculations using actual batch purchase costs, COGS, and expense ledgers
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {/* Date Range Selector */}
          <select
            value={dateRange}
            onChange={e => setDateRange(e.target.value as any)}
            aria-label="Report date range"
            className="w-full sm:w-auto min-h-[44px] sm:min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-xs font-bold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
          >
            <option value="today">Today</option>
            <option value="7days">This Week (Last 7 Days)</option>
            <option value="month">This Month (MTD)</option>
            <option value="year">Current Year (YTD)</option>
            <option value="custom">Custom Date Range</option>
            <option value="all">Lifetime History</option>
          </select>

          {dateRange === 'custom' && (
            <div className="w-full sm:w-auto grid grid-cols-[1fr_auto_1fr] sm:flex sm:flex-wrap items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs min-h-[44px]">
              <input
                type="date"
                value={customStartDate}
                onChange={e => setCustomStartDate(e.target.value)}
                aria-label="Start date"
                className="w-full min-w-0 bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-base sm:text-xs font-mono text-slate-700"
              />
              <span className="text-slate-400 font-bold text-center">to</span>
              <input
                type="date"
                value={customEndDate}
                onChange={e => setCustomEndDate(e.target.value)}
                aria-label="End date"
                className="w-full min-w-0 bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-base sm:text-xs font-mono text-slate-700"
              />
            </div>
          )}

          <button
            type="button"
            onClick={handlePrimaryExport}
            className="flex-1 sm:flex-initial min-h-[42px] flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" /> Export Statement
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 sm:flex-initial min-h-[42px] flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-xs shadow-xs transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" /> Print P&amp;L
          </button>
        </div>
      </div>

      {/* Tabs Bar: Clean 2-col card grid on Mobile (<sm), horizontal bar on Tablet/Desktop (>=sm) */}
      <div className="sm:hidden grid grid-cols-2 gap-2" role="tablist" aria-label="Report sections">
        {[
          { id: 'financial', label: 'Profit & Loss', sub: 'COGS & Margin', icon: TrendingUp, full: false },
          { id: 'additional', label: 'Extra Services', sub: 'Doctor & Charges', icon: Stethoscope, full: false },
          { id: 'sales', label: 'Sales Ranking', sub: 'Item Margins', icon: BarChart3, full: false },
          { id: 'inventory', label: 'Stock Valuation', sub: 'Working Capital', icon: Boxes, full: false },
          { id: 'purchases', label: 'Procurement & Vendors', sub: 'Purchases & Supplier Ledger', icon: Truck, full: true },
        ].map(tab => {
          const Icon = tab.icon;
          const active = reportTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setReportTab(tab.id as any)}
              className={`${
                tab.full ? 'col-span-2' : ''
              } flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all min-h-[54px] cursor-pointer ${
                active
                  ? 'bg-[#0F766E] border-[#0F766E] text-white shadow-sm'
                  : 'bg-white border-slate-200/90 text-slate-700 hover:bg-slate-50 shadow-2xs'
              }`}
            >
              <span
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                  active ? 'bg-white/18 text-white' : 'bg-teal-50 text-[#0F766E]'
                }`}
              >
                <Icon className="w-4 h-4" />
              </span>
              <span className="min-w-0 leading-tight">
                <span className="block text-[12px] font-bold truncate">{tab.label}</span>
                <span
                  className={`block text-[10px] font-medium truncate mt-0.5 ${
                    active ? 'text-teal-100' : 'text-slate-400'
                  }`}
                >
                  {tab.sub}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="hidden sm:flex items-center gap-2 overflow-x-auto no-scrollbar border-b border-slate-200 pb-2" role="tablist" aria-label="Report sections">
        {[
          { id: 'financial', label: 'Profit & Loss Statement (COGS)' },
          { id: 'additional', label: 'Additional Charges & Services' },
          { id: 'sales', label: 'Formulation Sales & Margin Ranking' },
          { id: 'inventory', label: 'Stock Valuation & Working Capital' },
          { id: 'purchases', label: 'Procurement & Vendor Ledger' },
        ].map(tab => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={reportTab === tab.id}
            onClick={() => setReportTab(tab.id as any)}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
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
          {/* P&L Filters Bar */}
          <div className="pro-card p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <Filter className="w-4 h-4 text-[#0F766E] shrink-0" />
              <span>Filter P&amp;L Analysis:</span>
            </div>
            <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto lg:justify-end">
              <select
                value={finPaymentFilter}
                onChange={e => setFinPaymentFilter(e.target.value)}
                aria-label="Filter by payment method"
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-xs font-semibold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="All">All Payment Modes</option>
                <option value="Cash">Cash</option>
                <option value="Card">Card</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="EasyPaisa">EasyPaisa</option>
                <option value="JazzCash">JazzCash</option>
                <option value="Credit">Credit / Udhaar</option>
              </select>

              <select
                value={finPayStatusFilter}
                onChange={e => setFinPayStatusFilter(e.target.value)}
                aria-label="Filter by bill payment status"
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-xs font-semibold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="All">All Payment Statuses</option>
                <option value="Paid">Paid Bills</option>
                <option value="Partial Paid">Partial Paid Bills</option>
                <option value="Unpaid">Unpaid Bills</option>
              </select>

              <select
                value={finStaffFilter}
                onChange={e => setFinStaffFilter(e.target.value)}
                aria-label="Filter by staff dispenser"
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-xs font-semibold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="All">All Staff / Sellers</option>
                {(staffMembers || []).map(u => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>

              {hasFinancialFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setFinPaymentFilter('All');
                    setFinPayStatusFilter('All');
                    setFinStaffFilter('All');
                  }}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center justify-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset
                </button>
              )}
            </div>
          </div>

          {/* Main Profit Grid */}
          <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <div className="p-3 sm:p-4 pro-card min-w-0">
              <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase tracking-wider block leading-snug">
                Net Sales Revenue
              </span>
              <h4 className="text-lg sm:text-2xl font-black text-slate-900 mt-1 tabular-nums break-words">
                {formatPKR(financialMetrics.netSales)}
              </h4>
              <p className="text-[10px] text-slate-400 mt-1 tabular-nums break-words leading-snug">
                Gross: {formatPKR(financialMetrics.grossSales)} (Disc: -{formatPKR(financialMetrics.totalDiscount)})
              </p>
            </div>

            <div className="p-3 sm:p-4 pro-card min-w-0">
              <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase tracking-wider block leading-snug">
                Cost of Goods Sold (COGS)
              </span>
              <h4 className="text-lg sm:text-2xl font-black text-slate-700 mt-1 tabular-nums break-words">
                {formatPKR(financialMetrics.totalCOGS)}
              </h4>
              <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                Based on exact batch unit cost
              </p>
            </div>

            <div className="p-3 sm:p-4 pro-card min-w-0">
              <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase tracking-wider block leading-snug">
                Gross Profit
              </span>
              <h4 className="text-lg sm:text-2xl font-black text-[#0F766E] mt-1 tabular-nums break-words">
                {formatPKR(financialMetrics.grossProfit)}
              </h4>
              <p className="text-[10px] text-teal-600 font-semibold mt-1 tabular-nums leading-snug">
                Gross Margin: {financialMetrics.grossMarginPercent}%
              </p>
            </div>

            <div className="p-3 sm:p-4 pro-card min-w-0">
              <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase tracking-wider block leading-snug">
                Net Clean Store Profit
              </span>
              <h4 className="text-lg sm:text-2xl font-black text-emerald-700 mt-1 tabular-nums break-words">
                {formatPKR(financialMetrics.netProfit)}
              </h4>
              <p className="text-[10px] text-emerald-600 font-semibold mt-1 tabular-nums leading-snug">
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
              <div className="flex justify-between items-start gap-2.5 py-2 border-b border-slate-100">
                <span className="text-slate-600 font-medium min-w-0 leading-snug">1. Gross Counter Sales (Subtotal)</span>
                <span className="font-mono font-bold text-slate-900 shrink-0">{formatPKR(financialMetrics.grossSales)}</span>
              </div>
              <div className="flex justify-between items-start gap-2.5 py-2 border-b border-slate-100 text-emerald-700">
                <span className="font-medium min-w-0 leading-snug">2. Less: Authorized Customer Discounts</span>
                <span className="font-mono font-bold shrink-0">-{formatPKR(financialMetrics.totalDiscount)}</span>
              </div>
              <div className="flex justify-between items-start gap-2.5 py-2 border-b border-slate-100 text-[#0F766E]">
                <span className="font-medium min-w-0 leading-snug">3. Plus: Additional Service Charges (Doctor Fees, Nebulization, etc.)</span>
                <span className="font-mono font-bold shrink-0">+{formatPKR(financialMetrics.billedAdditionalCharges)}</span>
              </div>
              {financialMetrics.unpaidCreditDue > 0.01 && (
                <div className="flex justify-between items-start gap-2.5 py-2 border-b border-slate-100 text-amber-700">
                  <span className="font-medium min-w-0 leading-snug">4. Less: Unpaid Credit / Udhaar Due (Pending Collection)</span>
                  <span className="font-mono font-bold shrink-0">-{formatPKR(financialMetrics.unpaidCreditDue)}</span>
                </div>
              )}
              {financialMetrics.udhaarRecovered > 0.01 && (
                <div className="flex justify-between items-start gap-2.5 py-2 border-b border-slate-100 text-teal-700">
                  <span className="font-medium min-w-0 leading-snug">Plus: Customer Udhaar Recovery Payments</span>
                  <span className="font-mono font-bold shrink-0">+{formatPKR(financialMetrics.udhaarRecovered)}</span>
                </div>
              )}
              <div className="flex justify-between items-start gap-2.5 py-2 border-b border-slate-100 text-slate-600">
                <span className="font-medium min-w-0 leading-snug">Less: Cash Refunds on Sale Returns</span>
                <span className="font-mono font-bold text-rose-700 shrink-0">-{formatPKR(financialMetrics.totalCashReturns)}</span>
              </div>
              <div className="flex justify-between items-start gap-2.5 py-2 border-b border-slate-200 font-bold bg-slate-50 px-2.5 rounded-lg">
                <span className="text-slate-800 min-w-0 leading-snug">Net Collected Revenue (Medicines + Services + Recoveries)</span>
                <span className="font-mono text-slate-900 shrink-0">{formatPKR(financialMetrics.netSales)}</span>
              </div>
              <div className="flex justify-between items-start gap-2.5 py-2 border-b border-slate-100 text-slate-600">
                <span className="font-medium min-w-0 leading-snug">Less: Realized Cost of Goods Sold (Exact Batch Purchase Cost)</span>
                <span className="font-mono font-bold text-rose-700 shrink-0">-{formatPKR(financialMetrics.totalCOGS)}</span>
              </div>
              <div className="flex justify-between items-center gap-2.5 py-2 border-b border-slate-200 font-bold bg-teal-50 px-2.5 rounded-lg text-teal-900">
                <span className="min-w-0 leading-snug">Gross Margin Profit</span>
                <span className="font-mono text-sm sm:text-base shrink-0">{formatPKR(financialMetrics.grossProfit)}</span>
              </div>
              <div className="flex justify-between items-start gap-2.5 py-2 border-b border-slate-100 text-slate-600">
                <span className="font-medium min-w-0 leading-snug">Less: Operational Overhead (Rent, Electric, Salaries, Internet)</span>
                <span className="font-mono font-bold text-rose-700 shrink-0">-{formatPKR(financialMetrics.totalExpenseAmount)}</span>
              </div>
              <div className="flex justify-between items-center gap-2.5 py-3 border-t-2 border-[#0B191E] font-black text-xs sm:text-sm bg-emerald-50 px-3 rounded-xl text-emerald-950">
                <span className="min-w-0 leading-snug">NET STORE PROFIT (FINAL)</span>
                <span className="font-mono text-base sm:text-lg text-emerald-800 shrink-0">{formatPKR(financialMetrics.netProfit)}</span>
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
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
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
                <div key={method} className="p-3 bg-slate-50 rounded-xl border border-slate-100 min-w-0">
                  <span className="text-[10px] text-slate-500 uppercase font-semibold block truncate">{method}</span>
                  <span className="text-sm sm:text-base font-black font-mono text-slate-900 mt-0.5 block tabular-nums break-words">{formatPKR(amt)}</span>
                </div>
              ))}
              <div className="p-3 bg-rose-50/70 rounded-xl border border-rose-200/80 min-w-0">
                <span className="text-[10px] text-rose-700 uppercase font-bold block truncate">Credit Receivable</span>
                <span className="text-sm sm:text-base font-black font-mono text-rose-700 mt-0.5 block tabular-nums break-words">
                  {formatPKR(paymentCollections.unpaidCreditReceivable)}
                </span>
              </div>
            </div>
          </div>

          {/* Category-Wise & Item-Wise Medicine Sales & Margin Analysis */}
          {(() => {
            const getMarginBadgeClass = (m: number) =>
              m >= 30
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : m >= 15
                ? 'bg-teal-50 text-[#0F766E] border-teal-200'
                : m >= 5
                ? 'bg-amber-50 text-amber-700 border-amber-200'
                : 'bg-rose-50 text-rose-700 border-rose-200';

            const RANK_BADGE_CLASSES = [
              'bg-amber-100 text-amber-800 border border-amber-300 shadow-2xs',
              'bg-slate-200 text-slate-800 border border-slate-300 shadow-2xs',
              'bg-orange-100 text-orange-800 border border-orange-300 shadow-2xs',
              'bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-2xs',
              'bg-teal-100 text-teal-800 border border-teal-300 shadow-2xs',
              'bg-cyan-100 text-cyan-800 border border-cyan-300 shadow-2xs',
              'bg-sky-100 text-sky-800 border border-sky-300 shadow-2xs',
              'bg-indigo-100 text-indigo-800 border border-indigo-300 shadow-2xs',
              'bg-violet-100 text-violet-800 border border-violet-300 shadow-2xs',
              'bg-rose-100 text-rose-800 border border-rose-300 shadow-2xs',
            ];

            const RANK_BAR_CLASSES = [
              'bg-gradient-to-r from-amber-400 to-amber-600',
              'bg-gradient-to-r from-slate-400 to-slate-600',
              'bg-gradient-to-r from-orange-400 to-orange-600',
              'bg-gradient-to-r from-emerald-400 to-emerald-600',
              'bg-gradient-to-r from-teal-400 to-teal-600',
              'bg-gradient-to-r from-cyan-400 to-cyan-600',
              'bg-gradient-to-r from-sky-400 to-sky-600',
              'bg-gradient-to-r from-indigo-400 to-indigo-600',
              'bg-gradient-to-r from-violet-400 to-violet-600',
              'bg-gradient-to-r from-rose-400 to-rose-600',
            ];

            const getRankBadgeClass = (idx: number) =>
              RANK_BADGE_CLASSES[idx] || 'bg-slate-100 text-slate-700 border border-slate-300/90';

            const getRankBarClass = (idx: number) =>
              RANK_BAR_CLASSES[idx] || 'bg-gradient-to-r from-[#0F766E] to-emerald-500';

            const toggleCategoryExpand = (catName: string) => {
              setExpandedCategories(prev => (prev[catName] ? {} : { [catName]: true }));
            };

            const activeListCount =
              finBreakdownMode === 'category' ? categorySalesBreakdown.length : itemSalesBreakdown.length;
            const filteredTotals =
              finBreakdownMode === 'category'
                ? categorySalesBreakdown.reduce(
                    (acc, r) => ({
                      items: acc.items + r.itemsCount,
                      units: acc.units + r.units,
                      revenue: acc.revenue + r.revenue,
                      cogs: acc.cogs + r.cogs,
                      profit: acc.profit + r.profit,
                      share: acc.share + r.sharePct,
                    }),
                    { items: 0, units: 0, revenue: 0, cogs: 0, profit: 0, share: 0 }
                  )
                : itemSalesBreakdown.reduce(
                    (acc, r) => ({
                      items: acc.items + 1,
                      units: acc.units + r.units,
                      revenue: acc.revenue + r.revenue,
                      cogs: acc.cogs + r.cogs,
                      profit: acc.profit + r.profit,
                      share: acc.share + r.sharePct,
                    }),
                    { items: 0, units: 0, revenue: 0, cogs: 0, profit: 0, share: 0 }
                  );
            const filteredMarginPct =
              filteredTotals.revenue > 0 ? (filteredTotals.profit / filteredTotals.revenue) * 100 : 0;

            return (
              <div className="pro-card overflow-hidden border border-slate-200/90 shadow-xs">
                {/* Header & Controls */}
                <div className="p-3.5 sm:p-4 bg-gradient-to-r from-slate-50 via-white to-teal-50/40 border-b border-slate-200 space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-slate-900 text-sm sm:text-[15px] flex items-center gap-2">
                          {finBreakdownMode === 'category' ? (
                            <Layers className="w-4 h-4 text-[#0F766E] shrink-0" />
                          ) : (
                            <Package className="w-4 h-4 text-[#0F766E] shrink-0" />
                          )}
                          <span>
                            {finBreakdownMode === 'category'
                              ? 'Category-Wise Medicine Sales & Margin Breakdown'
                              : 'Item-Wise Medicine Sales & Margin Breakdown'}
                          </span>
                        </h4>
                        <span className="px-2 py-0.5 rounded-full bg-[#0F766E]/10 text-[#0F766E] text-[11px] font-bold tabular-nums">
                          {activeListCount}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                        {finBreakdownMode === 'category'
                          ? 'Click any category row to expand its medicine-wise sales, COGS, and profit contribution'
                          : 'Ranked medicine-by-medicine view showing exact units sold, revenue share, and net margin'}
                      </p>
                    </div>

                    {/* Category-Wise / Item-Wise Switcher */}
                    <div
                      className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200/90 self-start lg:self-auto w-full sm:w-auto shrink-0"
                      role="tablist"
                      aria-label="Breakdown view mode"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={finBreakdownMode === 'category'}
                        onClick={() => setFinBreakdownMode('category')}
                        className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-all min-h-[38px] cursor-pointer whitespace-nowrap ${
                          finBreakdownMode === 'category'
                            ? 'bg-white text-[#0F766E] shadow-xs border border-teal-200/80'
                            : 'text-slate-600 hover:text-slate-900 border border-transparent'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5 shrink-0" />
                        <span>Category-Wise</span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={finBreakdownMode === 'item'}
                        onClick={() => setFinBreakdownMode('item')}
                        className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-all min-h-[38px] cursor-pointer whitespace-nowrap ${
                          finBreakdownMode === 'item'
                            ? 'bg-white text-[#0F766E] shadow-xs border border-teal-200/80'
                            : 'text-slate-600 hover:text-slate-900 border border-transparent'
                        }`}
                      >
                        <Package className="w-3.5 h-3.5 shrink-0" />
                        <span>Item-Wise</span>
                      </button>
                    </div>
                  </div>

                  {/* Highlight Summary Strip + Search & Sort */}
                  <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 flex-1">
                      <div className="col-span-2 sm:col-span-1 px-3 py-2 rounded-xl bg-white border border-slate-200/80 min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                          <TrendingUp className="w-3 h-3 text-emerald-600 shrink-0" />
                          {finBreakdownMode === 'category' ? 'Top Category' : 'Top Selling Item'}
                        </span>
                        <p className="text-xs font-bold text-slate-900 truncate mt-0.5">
                          {finBreakdownMode === 'category'
                            ? breakdownSummary.topCategory?.category || '—'
                            : breakdownSummary.topItem?.name || '—'}
                        </p>
                      </div>
                      <div className="px-2.5 sm:px-3 py-2 rounded-xl bg-white border border-slate-200/80 min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block leading-snug">
                          Total Units Sold
                        </span>
                        <p className="text-[11.5px] sm:text-xs font-extrabold font-mono text-slate-900 mt-0.5 tabular-nums break-words leading-snug">
                          {breakdownSummary.totalUnits.toLocaleString()} units
                          <span className="text-[10px] font-sans font-medium text-slate-400 block sm:inline sm:ml-1">
                            ({breakdownSummary.totalItems} items)
                          </span>
                        </p>
                      </div>
                      <div className="px-2.5 sm:px-3 py-2 rounded-xl bg-white border border-slate-200/80 min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block leading-snug">
                          Gross Profit &amp; Margin
                        </span>
                        <p className="text-[11.5px] sm:text-xs font-extrabold font-mono text-emerald-700 mt-0.5 tabular-nums break-words leading-snug">
                          {formatPKR(breakdownSummary.totalProfit)}{' '}
                          <span className="text-[10px] font-bold text-teal-700 block sm:inline">
                            ({breakdownSummary.avgMarginPct.toFixed(1)}%)
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0 w-full xl:w-auto">
                      <div className="relative flex-1 sm:flex-initial">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={finCategorySearch}
                          onChange={e => setFinCategorySearch(e.target.value)}
                          placeholder={
                            finBreakdownMode === 'category'
                              ? 'Filter category or item...'
                              : 'Filter medicine or category...'
                          }
                          className="w-full sm:w-52 pl-8 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-base sm:text-xs focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[44px] sm:min-h-[38px]"
                        />
                      </div>
                      <select
                        value={finCategorySort}
                        onChange={e => setFinCategorySort(e.target.value as any)}
                        aria-label={finBreakdownMode === 'category' ? 'Sort categories' : 'Sort items'}
                        className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-base sm:text-xs font-semibold text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                      >
                        <option value="revenue_desc">Sort: Revenue High</option>
                        <option value="profit_desc">Sort: Profit High</option>
                        <option value="qty_desc">Sort: Units Sold High</option>
                        <option value="margin_desc">Sort: Margin % High</option>
                        <option value="name_asc">
                          {finBreakdownMode === 'category' ? 'Sort: Category (A–Z)' : 'Sort: Item Name (A–Z)'}
                        </option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* BODY */}
                {activeListCount === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-400">
                    No {finBreakdownMode === 'category' ? 'category' : 'medicine item'} sales found matching the selected filters.
                  </div>
                ) : finBreakdownMode === 'category' ? (
                  <>
                    {/* Mobile Category Cards (<768px) with tap-to-expand items */}
                    <div className="md:hidden divide-y divide-slate-100">
                      {categorySalesBreakdown.map((cat, idx) => {
                        const isOpen = Boolean(expandedCategories[cat.category]);
                        return (
                          <div key={cat.category} className="p-3.5 space-y-2.5 text-xs bg-white">
                            <button
                              type="button"
                              onClick={() => toggleCategoryExpand(cat.category)}
                              className="w-full text-left flex items-start justify-between gap-2 cursor-pointer"
                            >
                              <div className="flex items-start gap-2 min-w-0">
                                <span
                                  className={`w-7 h-7 rounded-lg text-[11px] font-black font-mono flex items-center justify-center shrink-0 mt-0.5 tabular-nums ${getRankBadgeClass(idx)}`}
                                >
                                  {idx + 1}
                                </span>
                                <div className="min-w-0">
                                  <p className="font-bold text-slate-900 text-sm break-words leading-snug flex items-center gap-1 flex-wrap">
                                    <span className="break-words">{cat.category}</span>
                                    {isOpen ? (
                                      <ChevronDown className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    )}
                                  </p>
                                  <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                    {cat.itemsCount} item{cat.itemsCount !== 1 ? 's' : ''} · {cat.units} units · {cat.sharePct.toFixed(1)}% share
                                  </p>
                                </div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-md border font-mono font-bold text-[10px] shrink-0 tabular-nums ${getMarginBadgeClass(cat.marginPct)}`}
                              >
                                {cat.marginPct.toFixed(1)}%
                              </span>
                            </button>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 tabular-nums">
                                <span>Share Bar</span>
                                <span className="font-mono text-slate-800">{cat.sharePct.toFixed(1)}%</span>
                              </div>
                              <div className="w-full h-2.5 rounded-full bg-slate-200/90 border border-slate-300/60 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${getRankBarClass(idx)}`}
                                  style={{
                                    width: cat.sharePct > 0 ? `${Math.min(100, Math.max(6, cat.sharePct))}%` : '0%',
                                  }}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 min-[340px]:grid-cols-3 gap-1.5 min-[340px]:gap-2 bg-slate-50 p-2 min-[390px]:p-2.5 rounded-xl border border-slate-100 tabular-nums">
                              <div className="flex items-center justify-between min-[340px]:block min-w-0">
                                <span className="text-[10px] text-slate-400 block">Revenue</span>
                                <strong className="font-mono text-slate-900 text-[10.5px] min-[390px]:text-[11px] break-words">{formatPKR(cat.revenue)}</strong>
                              </div>
                              <div className="flex items-center justify-between min-[340px]:block min-w-0">
                                <span className="text-[10px] text-slate-400 block">Cost</span>
                                <strong className="font-mono text-slate-600 text-[10.5px] min-[390px]:text-[11px] break-words">{formatPKR(cat.cogs)}</strong>
                              </div>
                              <div className="flex items-center justify-between min-[340px]:block min-[340px]:text-right min-w-0">
                                <span className="text-[10px] text-slate-400 block">Profit</span>
                                <strong className="font-mono text-emerald-700 text-[10.5px] min-[390px]:text-[11px] break-words">{formatPKR(cat.profit)}</strong>
                              </div>
                            </div>

                            {isOpen && (
                              <div className="rounded-xl border border-teal-200/80 bg-teal-50/40 divide-y divide-teal-100 overflow-hidden">
                                <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#0F766E] bg-teal-50">
                                  Items in {cat.category} ({cat.items.length})
                                </div>
                                {cat.items.map((it, iIdx) => (
                                  <div key={it.key} className="px-3 py-2 space-y-1">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <p className="font-semibold text-slate-900 text-[11.5px] break-words">
                                          <span className="text-slate-400 font-mono mr-1">{iIdx + 1}.</span>
                                          {it.name}
                                        </p>
                                        {it.genericName && (
                                          <p className="text-[10px] text-slate-500 truncate">{it.genericName}</p>
                                        )}
                                      </div>
                                      <span className="font-mono text-[10px] font-bold text-slate-700 bg-white px-1.5 py-0.5 rounded border border-slate-200 shrink-0 tabular-nums">
                                        {it.units} qty
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10.5px] font-mono tabular-nums text-slate-600">
                                      <span>Rev {formatPKR(it.revenue)}</span>
                                      <span className="font-bold text-emerald-700">
                                        +{formatPKR(it.profit)} ({it.marginPct.toFixed(1)}%)
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {/* Mobile Totals Footer */}
                      <div className="p-3.5 bg-slate-900 text-white text-xs space-y-2 tabular-nums">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold uppercase tracking-wider text-[10px] text-slate-300">
                            Total ({categorySalesBreakdown.length} categories · {filteredTotals.items} items)
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-mono font-bold text-[10px] shrink-0">
                            {filteredMarginPct.toFixed(1)}% Margin
                          </span>
                        </div>
                        <div className="grid grid-cols-1 min-[340px]:grid-cols-3 gap-1.5 min-[340px]:gap-2">
                          <div className="flex items-center justify-between min-[340px]:block min-w-0">
                            <span className="text-[10px] text-slate-400 block">Revenue</span>
                            <strong className="font-mono text-[10.5px] min-[390px]:text-[11px] break-words">{formatPKR(filteredTotals.revenue)}</strong>
                          </div>
                          <div className="flex items-center justify-between min-[340px]:block min-w-0">
                            <span className="text-[10px] text-slate-400 block">COGS</span>
                            <strong className="font-mono text-[10.5px] min-[390px]:text-[11px] text-slate-200 break-words">{formatPKR(filteredTotals.cogs)}</strong>
                          </div>
                          <div className="flex items-center justify-between min-[340px]:block min-[340px]:text-right min-w-0">
                            <span className="text-[10px] text-slate-400 block">Gross Profit</span>
                            <strong className="font-mono text-[10.5px] min-[390px]:text-[11px] text-emerald-400 break-words">{formatPKR(filteredTotals.profit)}</strong>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Desktop Category Table (>=768px) */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full min-w-[820px] text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-100/90 text-slate-600 font-bold uppercase text-[10px] tracking-wider">
                            <th className="py-3 px-2.5 w-11 text-center">#</th>
                            <th className="py-3 px-2.5">Category</th>
                            <th className="py-3 px-2 text-center">Items</th>
                            <th className="py-3 px-2 text-center">Units Sold</th>
                            <th className="py-3 px-2.5 text-center w-28 whitespace-nowrap">Share Bar</th>
                            <th className="py-3 px-2 text-right whitespace-nowrap">Share %</th>
                            <th className="py-3 px-2.5 text-right whitespace-nowrap">Billed Revenue</th>
                            <th className="py-3 px-2.5 text-right whitespace-nowrap">Cost (COGS)</th>
                            <th className="py-3 px-2.5 text-right whitespace-nowrap">Gross Profit</th>
                            <th className="py-3 px-2.5 text-right whitespace-nowrap">Margin %</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {categorySalesBreakdown.map((cat, idx) => {
                            const isOpen = Boolean(expandedCategories[cat.category]);
                            return (
                              <React.Fragment key={cat.category}>
                                <tr
                                  onClick={() => toggleCategoryExpand(cat.category)}
                                  className={`cursor-pointer transition-colors ${
                                    isOpen
                                      ? 'bg-teal-50/50'
                                      : idx % 2 === 1
                                      ? 'bg-slate-50/40 hover:bg-teal-50/30'
                                      : 'bg-white hover:bg-teal-50/30'
                                  }`}
                                >
                                  <td className="py-2.5 px-2.5 text-center">
                                    <span
                                      className={`inline-flex w-6 h-6 rounded-lg items-center justify-center text-[10.5px] font-black font-mono ${getRankBadgeClass(idx)}`}
                                    >
                                      {idx + 1}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-2.5">
                                    <div className="flex items-center gap-2">
                                      <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
                                        {isOpen ? (
                                          <ChevronDown className="w-3.5 h-3.5 text-[#0F766E]" />
                                        ) : (
                                          <ChevronRight className="w-3.5 h-3.5" />
                                        )}
                                      </span>
                                      <span className="font-bold text-slate-900 text-[12px]">{cat.category}</span>
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-2 text-center">
                                    <span className="inline-flex px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[11px] border border-slate-200/70">
                                      {cat.itemsCount}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-2 text-center">
                                    <span className="font-mono font-extrabold text-slate-900">
                                      {cat.units.toLocaleString()}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-2.5">
                                    <div
                                      className="w-24 h-2.5 rounded-full bg-slate-200/90 border border-slate-300/60 overflow-hidden mx-auto"
                                      title={`${cat.sharePct.toFixed(1)}% of total revenue`}
                                    >
                                      <div
                                        className={`h-full rounded-full transition-all duration-300 ${getRankBarClass(idx)}`}
                                        style={{
                                          width: cat.sharePct > 0 ? `${Math.min(100, Math.max(5, cat.sharePct))}%` : '0%',
                                        }}
                                      />
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-2 text-right font-mono font-bold text-slate-700 text-[11.5px] whitespace-nowrap">
                                    {cat.sharePct.toFixed(1)}%
                                  </td>
                                  <td className="py-2.5 px-2.5 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                                    {formatPKR(cat.revenue)}
                                  </td>
                                  <td className="py-2.5 px-2.5 text-right font-mono text-slate-500 whitespace-nowrap">
                                    {formatPKR(cat.cogs)}
                                  </td>
                                  <td className="py-2.5 px-2.5 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                                    {formatPKR(cat.profit)}
                                  </td>
                                  <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                    <span
                                      className={`inline-flex px-2 py-0.5 rounded-md border font-mono font-bold text-[11px] ${getMarginBadgeClass(cat.marginPct)}`}
                                    >
                                      {cat.marginPct.toFixed(1)}%
                                    </span>
                                  </td>
                                </tr>
                                {isOpen && (
                                  <tr className="bg-slate-50/70">
                                    <td colSpan={10} className="px-5 py-3">
                                      <div className="rounded-xl border border-teal-200/80 bg-white overflow-hidden shadow-xs">
                                        <div className="px-3.5 py-2 bg-teal-50/80 border-b border-teal-100 flex items-center justify-between">
                                          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#0F766E]">
                                            Item-Wise Breakdown — {cat.category} ({cat.items.length} medicine{cat.items.length !== 1 ? 's' : ''})
                                          </span>
                                          <span className="text-[10px] text-slate-500">
                                            Share shown relative to this category
                                          </span>
                                        </div>
                                        <table className="w-full text-left text-[11.5px]">
                                          <thead>
                                            <tr className="border-b border-slate-100 text-slate-500 uppercase text-[9.5px] font-semibold">
                                              <th className="py-2 px-3 w-10 text-center">#</th>
                                              <th className="py-2 px-3">Medicine Item</th>
                                              <th className="py-2 px-3 text-center">Units</th>
                                              <th className="py-2 px-3 text-right">Cat. Share</th>
                                              <th className="py-2 px-3 text-right">Revenue</th>
                                              <th className="py-2 px-3 text-right">COGS</th>
                                              <th className="py-2 px-3 text-right">Profit</th>
                                              <th className="py-2 px-3 text-right">Margin</th>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-slate-100 tabular-nums">
                                            {cat.items.map((it, iIdx) => (
                                              <tr key={it.key} className="hover:bg-slate-50/80">
                                                <td className="py-2 px-3 text-center font-mono text-slate-400">
                                                  {iIdx + 1}
                                                </td>
                                                <td className="py-2 px-3">
                                                  <div className="font-semibold text-slate-900">{it.name}</div>
                                                  {it.genericName && (
                                                    <div className="text-[10px] text-slate-500">{it.genericName}</div>
                                                  )}
                                                </td>
                                                <td className="py-2 px-3 text-center font-mono font-bold text-slate-800">
                                                  {it.units}
                                                </td>
                                                <td className="py-2 px-3 text-right font-mono text-slate-500">
                                                  {it.shareInCatPct.toFixed(1)}%
                                                </td>
                                                <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                                                  {formatPKR(it.revenue)}
                                                </td>
                                                <td className="py-2 px-3 text-right font-mono text-slate-500 whitespace-nowrap">
                                                  {formatPKR(it.cogs)}
                                                </td>
                                                <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                                                  {formatPKR(it.profit)}
                                                </td>
                                                <td className="py-2 px-3 text-right whitespace-nowrap">
                                                  <span
                                                    className={`inline-flex px-1.5 py-0.5 rounded border font-mono font-bold text-[10px] ${getMarginBadgeClass(it.marginPct)}`}
                                                  >
                                                    {it.marginPct.toFixed(1)}%
                                                  </span>
                                                </td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="bg-slate-900 text-white font-bold text-xs tabular-nums">
                            <td className="py-3 px-2.5 text-center text-slate-400">—</td>
                            <td className="py-3 px-2.5 uppercase tracking-wider text-[10.5px]">
                              Total ({categorySalesBreakdown.length} categor{categorySalesBreakdown.length !== 1 ? 'ies' : 'y'})
                            </td>
                            <td className="py-3 px-2 text-center font-mono">{filteredTotals.items}</td>
                            <td className="py-3 px-2 text-center font-mono">{filteredTotals.units.toLocaleString()}</td>
                            <td className="py-3 px-2.5">
                              <div className="w-24 h-2.5 rounded-full bg-white/15 overflow-hidden mx-auto">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-300"
                                  style={{ width: `${Math.min(100, filteredTotals.share)}%` }}
                                />
                              </div>
                            </td>
                            <td className="py-3 px-2 text-right font-mono text-slate-200 whitespace-nowrap">{filteredTotals.share.toFixed(1)}%</td>
                            <td className="py-3 px-2.5 text-right font-mono whitespace-nowrap">{formatPKR(filteredTotals.revenue)}</td>
                            <td className="py-3 px-2.5 text-right font-mono text-slate-300 whitespace-nowrap">{formatPKR(filteredTotals.cogs)}</td>
                            <td className="py-3 px-2.5 text-right font-mono text-emerald-400 whitespace-nowrap">{formatPKR(filteredTotals.profit)}</td>
                            <td className="py-3 px-2.5 text-right font-mono text-emerald-300 whitespace-nowrap">{filteredMarginPct.toFixed(1)}%</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </>
                ) : (
                  <>
                    {/* Mobile Item-Wise Cards (<768px) */}
                    <div className="md:hidden divide-y divide-slate-100">
                      {itemSalesBreakdown.map((it, idx) => (
                        <div key={it.key} className="p-3.5 space-y-2 text-xs bg-white">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <span
                                className={`w-7 h-7 rounded-lg text-[11px] font-black font-mono flex items-center justify-center shrink-0 mt-0.5 tabular-nums ${getRankBadgeClass(idx)}`}
                              >
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900 text-sm break-words leading-snug">{it.name}</p>
                                <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                                  {it.category}
                                  {it.genericName ? ` · ${it.genericName}` : ''}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                  <strong className="text-slate-800">{it.units}</strong> unit{it.units !== 1 ? 's' : ''} · {it.sharePct.toFixed(1)}% share · Avg {formatPKR(it.avgPrice)}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-md border font-mono font-bold text-[10px] shrink-0 tabular-nums ${getMarginBadgeClass(it.marginPct)}`}
                            >
                              {it.marginPct.toFixed(1)}%
                            </span>
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 tabular-nums">
                              <span>Share Bar</span>
                              <span className="font-mono text-slate-800">{it.sharePct.toFixed(1)}%</span>
                            </div>
                            <div className="w-full h-2.5 rounded-full bg-slate-200/90 border border-slate-300/60 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${getRankBarClass(idx)}`}
                                style={{
                                  width: it.sharePct > 0 ? `${Math.min(100, Math.max(6, it.sharePct))}%` : '0%',
                                }}
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-1 min-[340px]:grid-cols-3 gap-1.5 min-[340px]:gap-2 bg-slate-50 p-2 min-[390px]:p-2.5 rounded-xl border border-slate-100 tabular-nums">
                            <div className="flex items-center justify-between min-[340px]:block min-w-0">
                              <span className="text-[10px] text-slate-400 block">Revenue</span>
                              <strong className="font-mono text-slate-900 text-[10.5px] min-[390px]:text-[11px] break-words">{formatPKR(it.revenue)}</strong>
                            </div>
                            <div className="flex items-center justify-between min-[340px]:block min-w-0">
                              <span className="text-[10px] text-slate-400 block">Cost</span>
                              <strong className="font-mono text-slate-600 text-[10.5px] min-[390px]:text-[11px] break-words">{formatPKR(it.cogs)}</strong>
                            </div>
                            <div className="flex items-center justify-between min-[340px]:block min-[340px]:text-right min-w-0">
                              <span className="text-[10px] text-slate-400 block">Profit</span>
                              <strong className="font-mono text-emerald-700 text-[10.5px] min-[390px]:text-[11px] break-words">{formatPKR(it.profit)}</strong>
                            </div>
                          </div>
                        </div>
                      ))}
                      {/* Mobile Item-Wise Totals Footer */}
                      <div className="p-3.5 bg-slate-900 text-white text-xs space-y-2 tabular-nums">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold uppercase tracking-wider text-[10px] text-slate-300">
                            Total ({itemSalesBreakdown.length} items · {filteredTotals.units.toLocaleString()} units)
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-mono font-bold text-[10px] shrink-0">
                            {filteredMarginPct.toFixed(1)}% Margin
                          </span>
                        </div>
                        <div className="grid grid-cols-1 min-[340px]:grid-cols-3 gap-1.5 min-[340px]:gap-2">
                          <div className="flex items-center justify-between min-[340px]:block min-w-0">
                            <span className="text-[10px] text-slate-400 block">Revenue</span>
                            <strong className="font-mono text-[10.5px] min-[390px]:text-[11px] break-words">{formatPKR(filteredTotals.revenue)}</strong>
                          </div>
                          <div className="flex items-center justify-between min-[340px]:block min-w-0">
                            <span className="text-[10px] text-slate-400 block">COGS</span>
                            <strong className="font-mono text-[10.5px] min-[390px]:text-[11px] text-slate-200 break-words">{formatPKR(filteredTotals.cogs)}</strong>
                          </div>
                          <div className="flex items-center justify-between min-[340px]:block min-[340px]:text-right min-w-0">
                            <span className="text-[10px] text-slate-400 block">Gross Profit</span>
                            <strong className="font-mono text-[10.5px] min-[390px]:text-[11px] text-emerald-400 break-words">{formatPKR(filteredTotals.profit)}</strong>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Desktop Item-Wise Table (>=768px) */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full min-w-[920px] text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-100/90 text-slate-600 font-bold uppercase text-[10px] tracking-wider">
                            <th className="py-3 px-2.5 w-11 text-center">#</th>
                            <th className="py-3 px-2.5">Medicine Item</th>
                            <th className="py-3 px-2.5">Category</th>
                            <th className="py-3 px-2 text-center whitespace-nowrap">Units Sold</th>
                            <th className="py-3 px-2.5 text-center w-28 whitespace-nowrap">Share Bar</th>
                            <th className="py-3 px-2 text-right whitespace-nowrap">Share %</th>
                            <th className="py-3 px-2.5 text-right whitespace-nowrap">Avg Rate</th>
                            <th className="py-3 px-2.5 text-right whitespace-nowrap">Billed Revenue</th>
                            <th className="py-3 px-2.5 text-right whitespace-nowrap">Cost (COGS)</th>
                            <th className="py-3 px-2.5 text-right whitespace-nowrap">Gross Profit</th>
                            <th className="py-3 px-2.5 text-right whitespace-nowrap">Margin %</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {itemSalesBreakdown.map((it, idx) => (
                            <tr
                              key={it.key}
                              className={
                                idx % 2 === 1
                                  ? 'bg-slate-50/40 hover:bg-teal-50/30 transition-colors'
                                  : 'bg-white hover:bg-teal-50/30 transition-colors'
                              }
                            >
                              <td className="py-2.5 px-2.5 text-center">
                                <span
                                  className={`inline-flex w-6 h-6 rounded-lg items-center justify-center text-[10.5px] font-black font-mono ${getRankBadgeClass(idx)}`}
                                >
                                  {idx + 1}
                                </span>
                              </td>
                              <td className="py-2.5 px-2.5">
                                <div className="font-bold text-slate-900 text-[12px]">{it.name}</div>
                                {it.genericName && (
                                  <div className="text-[10.5px] text-slate-500">{it.genericName}</div>
                                )}
                              </td>
                              <td className="py-2.5 px-2.5">
                                <span className="inline-flex px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[10.5px] border border-slate-200/70">
                                  {it.category}
                                </span>
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono font-extrabold text-slate-900">
                                {it.units.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-2.5">
                                <div
                                  className="w-24 h-2.5 rounded-full bg-slate-200/90 border border-slate-300/60 overflow-hidden mx-auto"
                                  title={`${it.sharePct.toFixed(1)}% of total revenue`}
                                >
                                  <div
                                    className={`h-full rounded-full transition-all duration-300 ${getRankBarClass(idx)}`}
                                    style={{
                                      width: it.sharePct > 0 ? `${Math.min(100, Math.max(5, it.sharePct))}%` : '0%',
                                    }}
                                  />
                                </div>
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono font-bold text-slate-700 text-[11.5px] whitespace-nowrap">
                                {it.sharePct.toFixed(1)}%
                              </td>
                              <td className="py-2.5 px-2.5 text-right font-mono text-slate-600 whitespace-nowrap">
                                {formatPKR(it.avgPrice)}
                              </td>
                              <td className="py-2.5 px-2.5 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                                {formatPKR(it.revenue)}
                              </td>
                              <td className="py-2.5 px-2.5 text-right font-mono text-slate-500 whitespace-nowrap">
                                {formatPKR(it.cogs)}
                              </td>
                              <td className="py-2.5 px-2.5 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                                {formatPKR(it.profit)}
                              </td>
                              <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                <span
                                  className={`inline-flex px-2 py-0.5 rounded-md border font-mono font-bold text-[11px] ${getMarginBadgeClass(it.marginPct)}`}
                                >
                                  {it.marginPct.toFixed(1)}%
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-slate-900 text-white font-bold text-xs tabular-nums">
                            <td className="py-3 px-2.5 text-center text-slate-400">—</td>
                            <td className="py-3 px-2.5 uppercase tracking-wider text-[10.5px]" colSpan={2}>
                              Total ({itemSalesBreakdown.length} medicine item{itemSalesBreakdown.length !== 1 ? 's' : ''})
                            </td>
                            <td className="py-3 px-2 text-center font-mono">{filteredTotals.units.toLocaleString()}</td>
                            <td className="py-3 px-2.5">
                              <div className="w-24 h-2.5 rounded-full bg-white/15 overflow-hidden mx-auto">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-300"
                                  style={{ width: `${Math.min(100, filteredTotals.share)}%` }}
                                />
                              </div>
                            </td>
                            <td className="py-3 px-2 text-right font-mono text-slate-200 whitespace-nowrap">{filteredTotals.share.toFixed(1)}%</td>
                            <td className="py-3 px-2.5 text-right text-slate-400">—</td>
                            <td className="py-3 px-2.5 text-right font-mono whitespace-nowrap">{formatPKR(filteredTotals.revenue)}</td>
                            <td className="py-3 px-2.5 text-right font-mono text-slate-300 whitespace-nowrap">{formatPKR(filteredTotals.cogs)}</td>
                            <td className="py-3 px-2.5 text-right font-mono text-emerald-400 whitespace-nowrap">{formatPKR(filteredTotals.profit)}</td>
                            <td className="py-3 px-2.5 text-right font-mono text-emerald-300 whitespace-nowrap">{filteredMarginPct.toFixed(1)}%</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* Tab 2: Additional Charges & Services Earnings Report */}
      {reportTab === 'additional' && (
        <div className="space-y-4">
          {/* Quick Period Filter Bar */}
          <div className="pro-card p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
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

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 pt-2.5 border-t border-slate-100">
              <div className="relative lg:col-span-2">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={svcSearch}
                  onChange={e => setSvcSearch(e.target.value)}
                  placeholder="Search invoice #, patient, service..."
                  className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[36px]"
                />
              </div>

              <select
                value={svcCategoryFilter}
                onChange={e => setSvcCategoryFilter(e.target.value)}
                aria-label="Filter by service category"
                className="min-h-[36px] px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="All">All Service Categories</option>
                {additionalChargesReport.serviceOptions.map(name => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>

              <select
                value={svcStaffFilter}
                onChange={e => setSvcStaffFilter(e.target.value)}
                aria-label="Filter by staff"
                className="min-h-[36px] px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="All">All Staff</option>
                {(staffMembers || []).map(u => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min="0"
                  value={svcMinPrice}
                  onChange={e => setSvcMinPrice(e.target.value)}
                  placeholder="Min Rs."
                  aria-label="Minimum charge amount"
                  className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[36px]"
                />
                <input
                  type="number"
                  min="0"
                  value={svcMaxPrice}
                  onChange={e => setSvcMaxPrice(e.target.value)}
                  placeholder="Max Rs."
                  aria-label="Maximum charge amount"
                  className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[36px]"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <select
                  value={svcSort}
                  onChange={e => setSvcSort(e.target.value as AdditionalSortKey)}
                  aria-label="Sort service charges"
                  className="w-full min-h-[36px] px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                >
                  <option value="date_desc">Sort: Latest</option>
                  <option value="amount_desc">Price: High → Low</option>
                  <option value="amount_asc">Price: Low → High</option>
                  <option value="service_asc">Service (A–Z)</option>
                </select>
                {hasSvcFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setSvcSearch('');
                      setSvcCategoryFilter('All');
                      setSvcStaffFilter('All');
                      setSvcMinPrice('');
                      setSvcMaxPrice('');
                      setSvcSort('date_desc');
                    }}
                    title="Reset filters"
                    className="min-h-[36px] px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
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
                {formatPKR(hasSvcFilters ? additionalChargesReport.filteredTotalCharges : additionalChargesReport.totalAdditionalCharges)}
              </h4>
              <p className="text-[10px] text-teal-700 font-semibold mt-1 tabular-nums">
                {additionalChargesReport.entries.length} matching service charge{additionalChargesReport.entries.length !== 1 ? 's' : ''}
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
                Collected across {dateFilteredSales.length} bill{dateFilteredSales.length !== 1 ? 's' : ''}
                {financialMetrics.udhaarRecovered > 0.01 ? ` + ${formatPKR(financialMetrics.udhaarRecovered, false)} Udhaar` : ''}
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

            <div className="md:hidden divide-y divide-slate-100">
              {additionalChargesReport.categories.map(cat => {
                const share =
                  additionalChargesReport.totalAdditionalCharges > 0
                    ? ((cat.total / additionalChargesReport.totalAdditionalCharges) * 100).toFixed(1)
                    : '0.0';
                return (
                  <div key={cat.name} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-900 break-words">{cat.name}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold shrink-0 ${
                            cat.isDefault
                              ? 'bg-slate-100 text-slate-700'
                              : 'bg-teal-50 text-[#0F766E] border border-teal-200'
                          }`}
                        >
                          {cat.isDefault ? 'Default' : 'Custom'}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500 tabular-nums block mt-0.5">
                        {cat.count} bill{cat.count !== 1 ? 's' : ''} · {share}% share
                      </span>
                    </div>
                    <span className="font-mono font-extrabold text-sm text-[#0F766E] tabular-nums shrink-0">
                      {formatPKR(cat.total)}
                    </span>
                  </div>
                );
              })}
              <div className="p-3.5 bg-emerald-50/70 border-t-2 border-slate-200 flex items-center justify-between gap-2 text-xs font-black text-slate-900">
                <span>TOTAL ({additionalChargesReport.totalEntries} entries)</span>
                <span className="font-mono text-sm text-[#0F766E] tabular-nums">
                  {formatPKR(additionalChargesReport.totalAdditionalCharges)}
                </span>
              </div>
            </div>

            <div className="hidden md:block overflow-x-auto">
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
                No additional service charges matching your filters.
              </div>
            ) : (
              <>
                {/* Mobile Service Entries (<768px) */}
                <div className="md:hidden divide-y divide-slate-100">
                  {additionalChargesReport.entries.map(entry => (
                    <div key={entry.id} className="p-3.5 space-y-1.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-slate-900 break-words">{entry.chargeName}</span>
                            {entry.isCustom && (
                              <span className="px-1.5 py-0.5 rounded bg-teal-50 text-[#0F766E] text-[9.5px] font-bold">
                                Custom
                              </span>
                            )}
                          </div>
                          <span className="font-mono font-bold text-[#0F766E] text-[11px] block mt-0.5">
                            {entry.invoiceNumber}
                          </span>
                        </div>
                        <span className="font-mono font-extrabold text-sm text-slate-900 tabular-nums shrink-0">
                          {formatPKR(entry.amount)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                        <span>{entry.customerName} · Staff: {entry.staffName}</span>
                        <span className="font-mono">{entry.date} {entry.time}</span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Service Entries Table (>=768px) */}
                <div className="hidden md:block overflow-x-auto">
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
              </>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Medicine-Wise Sales & Profit Margins (With Generic Name + Multi-Criteria Filters) */}
      {reportTab === 'sales' && (
        <div className="pro-card overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <h4 className="font-bold text-slate-900 text-sm">
                Formulation Performance &amp; Margin Contribution Ranking
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Showing {medicineSalesAnalysis.items.length} of {medicineSalesAnalysis.totalUniqueCount} item{medicineSalesAnalysis.totalUniqueCount !== 1 ? 's' : ''} · {rankSortLabelMap[rankSort]}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {hasRankFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setRankSearch('');
                    setRankCategoryFilter('All');
                    setRankTypeFilter('All');
                    setRankMinPrice('');
                    setRankMaxPrice('');
                    setRankMinUnits('');
                    setRankMarginTier('all');
                    setRankSort('revenue_desc');
                  }}
                  className="flex-1 sm:flex-initial min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center justify-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset Filters
                </button>
              )}
              <button
                type="button"
                onClick={handleExportRankingCSV}
                disabled={medicineSalesAnalysis.items.length === 0}
                className="flex-1 sm:flex-initial min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> Export Ranking CSV
              </button>
            </div>
          </div>

          {/* Comprehensive Filter & Sort Controls (Items, Generic, Category, Type, Price, Units, Margin, Sort) */}
          <div className="p-3.5 bg-slate-50/70 border-b border-slate-200 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={rankSearch}
                  onChange={e => setRankSearch(e.target.value)}
                  placeholder="Search medicine, generic, category..."
                  aria-label="Search medicine or generic name"
                  className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[40px]"
                />
              </div>

              <select
                value={rankCategoryFilter}
                onChange={e => setRankCategoryFilter(e.target.value)}
                aria-label="Filter by medicine category"
                className="min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="All">All Categories</option>
                {allCategories.map(cat => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                value={rankTypeFilter}
                onChange={e => setRankTypeFilter(e.target.value)}
                aria-label="Filter by dosage type"
                className="min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="All">All Dosage Types</option>
                {allMedicineTypes.map(t => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <div className="relative">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#0F766E] absolute left-2.5 top-3 pointer-events-none" />
                <select
                  value={rankSort}
                  onChange={e => setRankSort(e.target.value as RankingSortKey)}
                  aria-label="Sort formulations"
                  className="w-full min-h-[40px] pl-8 pr-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                >
                  <option value="revenue_desc">Sort: Revenue (High → Low)</option>
                  <option value="revenue_asc">Sort: Revenue (Low → High)</option>
                  <option value="qty_desc">Sort: Units Sold (High → Low)</option>
                  <option value="qty_asc">Sort: Units Sold (Low → High)</option>
                  <option value="profit_desc">Sort: Gross Profit (High → Low)</option>
                  <option value="profit_asc">Sort: Gross Profit (Low → High)</option>
                  <option value="margin_desc">Sort: Margin % (High → Low)</option>
                  <option value="margin_asc">Sort: Margin % (Low → High)</option>
                  <option value="price_desc">Sort: Unit Price (High → Low)</option>
                  <option value="price_asc">Sort: Unit Price (Low → High)</option>
                  <option value="name_asc">Sort: Medicine Name (A–Z)</option>
                  <option value="generic_asc">Sort: Generic Name (A–Z)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <input
                type="number"
                min="0"
                value={rankMinPrice}
                onChange={e => setRankMinPrice(e.target.value)}
                placeholder="Min Price (Rs.)"
                aria-label="Minimum unit price"
                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-mono focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[40px]"
              />
              <input
                type="number"
                min="0"
                value={rankMaxPrice}
                onChange={e => setRankMaxPrice(e.target.value)}
                placeholder="Max Price (Rs.)"
                aria-label="Maximum unit price"
                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-mono focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[40px]"
              />
              <input
                type="number"
                min="0"
                value={rankMinUnits}
                onChange={e => setRankMinUnits(e.target.value)}
                placeholder="Min Units Sold"
                aria-label="Minimum units sold"
                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-mono focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[40px]"
              />
              <select
                value={rankMarginTier}
                onChange={e => setRankMarginTier(e.target.value as any)}
                aria-label="Filter by margin percentage tier"
                className="min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="all">All Margin Tiers</option>
                <option value="high">High Margin (≥ 40%)</option>
                <option value="medium">Standard Margin (15% – 40%)</option>
                <option value="low">Low Margin (0% – 15%)</option>
                <option value="loss">Negative / Loss (&lt; 0%)</option>
              </select>
            </div>
          </div>

          {/* Mobile Ranking Cards */}
          <div className="md:hidden divide-y divide-slate-100">
            {medicineSalesAnalysis.items.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No formulations matched your filters for the selected date range.
              </div>
            ) : (
              <>
                {medicineSalesAnalysis.items.map((m, idx) => {
                  const marginPct = m.marginPct.toFixed(1);
                  return (
                    <div key={m.medicineId} className="p-3.5 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[10px] font-bold text-[#0F766E] uppercase">Rank #{idx + 1}</span>
                          <p className="font-bold text-slate-900 text-sm break-words">{m.name}</p>
                          <p className="text-[11px] text-teal-700 font-medium break-words">
                            Generic: {m.genericName || '—'}
                            {m.category ? ` · ${m.category}` : ''}
                          </p>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-teal-50 text-[#0F766E] border border-teal-200 font-mono font-bold text-[10px] shrink-0 tabular-nums">
                          {marginPct}% Margin
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-100 tabular-nums">
                        <div className="min-w-0">
                          <span className="text-[10px] text-slate-400 block">Unit Price</span>
                          <span className="font-mono font-bold text-slate-800 break-words">{formatPKR(m.avgUnitPrice)}</span>
                        </div>
                        <div className="min-w-0 text-right sm:text-left">
                          <span className="text-[10px] text-slate-400 block">Units Sold</span>
                          <span className="font-bold text-slate-800">{m.quantity}</span>
                        </div>
                        <div className="min-w-0">
                          <span className="text-[10px] text-slate-400 block">Revenue</span>
                          <span className="font-mono font-bold text-slate-900 break-words">{formatPKR(m.revenue)}</span>
                        </div>
                        <div className="text-right min-w-0">
                          <span className="text-[10px] text-slate-400 block">Gross Profit</span>
                          <span className="font-mono font-bold text-emerald-700 break-words">{formatPKR(m.profit)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {/* Mobile Filtered Total Bar */}
                <div className="p-3.5 bg-emerald-50/70 border-t-2 border-slate-200 grid grid-cols-2 gap-2 text-xs font-black text-slate-900 tabular-nums">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-slate-500 block">
                      Total ({medicineSalesAnalysis.items.length} items · {medicineSalesAnalysis.totals.units} units)
                    </span>
                    <span className="font-mono text-slate-900">{formatPKR(medicineSalesAnalysis.totals.revenue)}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase tracking-wider text-emerald-800 block">
                      Total Profit ({medicineSalesAnalysis.totals.marginPct}%)
                    </span>
                    <span className="font-mono text-emerald-800">{formatPKR(medicineSalesAnalysis.totals.profit)}</span>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            {medicineSalesAnalysis.items.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                No formulations matched your filters for the selected date range.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold uppercase text-[10px] tracking-wider">
                    <th className="p-3">Rank</th>
                    <th className="p-3">Medicine &amp; Generic Name</th>
                    <th className="p-3">Category</th>
                    <th className="p-3 text-right">Avg Price</th>
                    <th className="p-3 text-center">Units Dispensed</th>
                    <th className="p-3 text-right">Revenue (PKR)</th>
                    <th className="p-3 text-right">Cost (COGS)</th>
                    <th className="p-3 text-right">Gross Profit (PKR)</th>
                    <th className="p-3 text-right">Margin %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {medicineSalesAnalysis.items.map((m, idx) => {
                    const marginPct = m.marginPct.toFixed(1);
                    return (
                      <tr key={m.medicineId} className="hover:bg-slate-50">
                        <td className="p-3 font-bold text-slate-400">#{idx + 1}</td>
                        <td className="p-3">
                          <span className="font-bold text-slate-900 block">{m.name}</span>
                          <span className="text-[11px] text-teal-700 font-medium block">
                            Generic: {m.genericName || '—'}
                            {m.medicineType ? ` · ${m.medicineType}` : ''}
                          </span>
                        </td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-semibold whitespace-nowrap">
                            {m.category}
                          </span>
                        </td>
                        <td className="p-3 text-right font-mono text-slate-700">{formatPKR(m.avgUnitPrice)}</td>
                        <td className="p-3 text-center font-bold text-slate-800">{m.quantity}</td>
                        <td className="p-3 text-right font-mono font-bold text-slate-900">{formatPKR(m.revenue)}</td>
                        <td className="p-3 text-right font-mono text-slate-500">{formatPKR(m.cogs)}</td>
                        <td className="p-3 text-right font-mono font-bold text-emerald-700">{formatPKR(m.profit)}</td>
                        <td className="p-3 text-right font-mono font-semibold text-teal-800">{marginPct}%</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-emerald-50/70 border-t-2 border-slate-200 font-black text-slate-900 tabular-nums">
                    <td className="p-3" colSpan={4}>
                      FILTERED TOTAL ({medicineSalesAnalysis.items.length} FORMULATIONS)
                    </td>
                    <td className="p-3 text-center">{medicineSalesAnalysis.totals.units}</td>
                    <td className="p-3 text-right font-mono">{formatPKR(medicineSalesAnalysis.totals.revenue)}</td>
                    <td className="p-3 text-right font-mono text-slate-600">{formatPKR(medicineSalesAnalysis.totals.cogs)}</td>
                    <td className="p-3 text-right font-mono text-emerald-800">{formatPKR(medicineSalesAnalysis.totals.profit)}</td>
                    <td className="p-3 text-right font-mono text-teal-900">{medicineSalesAnalysis.totals.marginPct}%</td>
                  </tr>
                </tfoot>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Tab 4: Inventory Valuation */}
      {reportTab === 'inventory' && (
        <div className="space-y-4">
          {/* Inventory Valuation Filters */}
          <div className="pro-card p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                <Filter className="w-4 h-4 text-[#0F766E]" />
                <span>Filter Stock Valuation ({inventoryValuationAnalysis.items.length} of {inventoryValuationAnalysis.totalCatalogCount} medicines):</span>
              </div>
              <div className="flex items-center gap-2">
                {hasInvFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setInvSearch('');
                      setInvCategoryFilter('All');
                      setInvTypeFilter('All');
                      setInvStatusFilter('All');
                      setInvMinPrice('');
                      setInvMaxPrice('');
                      setInvSort('retail_desc');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportInventoryCSV}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Export Stock CSV
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
              <div className="relative lg:col-span-2">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={invSearch}
                  onChange={e => setInvSearch(e.target.value)}
                  placeholder="Search medicine, generic, category..."
                  className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[36px]"
                />
              </div>

              <select
                value={invCategoryFilter}
                onChange={e => setInvCategoryFilter(e.target.value)}
                aria-label="Filter inventory by category"
                className="min-h-[36px] px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="All">All Categories</option>
                {allCategories.map(cat => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                value={invTypeFilter}
                onChange={e => setInvTypeFilter(e.target.value)}
                aria-label="Filter inventory by dosage type"
                className="min-h-[36px] px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="All">All Dosage Types</option>
                {allMedicineTypes.map(t => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <select
                value={invStatusFilter}
                onChange={e => setInvStatusFilter(e.target.value)}
                aria-label="Filter inventory by stock status"
                className="min-h-[36px] px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="All">All Stock Statuses</option>
                <option value="available">In Stock</option>
                <option value="low">Low Stock</option>
                <option value="near_expiry">Near Expiry</option>
                <option value="expired">Expired</option>
                <option value="out_of_stock">Out of Stock</option>
              </select>

              <select
                value={invSort}
                onChange={e => setInvSort(e.target.value as InventorySortKey)}
                aria-label="Sort inventory valuation"
                className="min-h-[36px] px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="retail_desc">Sort: Retail Value High</option>
                <option value="cost_desc">Sort: Cost Value High</option>
                <option value="profit_desc">Sort: Profit Value High</option>
                <option value="qty_desc">Sort: Qty High → Low</option>
                <option value="qty_asc">Sort: Qty Low → High</option>
                <option value="price_desc">Sort: Sale Price High</option>
                <option value="price_asc">Sort: Sale Price Low</option>
                <option value="name_asc">Sort: Medicine (A–Z)</option>
                <option value="generic_asc">Sort: Generic (A–Z)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <input
                type="number"
                min="0"
                value={invMinPrice}
                onChange={e => setInvMinPrice(e.target.value)}
                placeholder="Min Sale Price (Rs.)"
                aria-label="Minimum stock sale price"
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[36px]"
              />
              <input
                type="number"
                min="0"
                value={invMaxPrice}
                onChange={e => setInvMaxPrice(e.target.value)}
                placeholder="Max Sale Price (Rs.)"
                aria-label="Maximum stock sale price"
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[36px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 pro-card">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Current Inventory Cost Valuation
              </span>
              <h4 className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
                {formatPKR(inventoryValuationAnalysis.totals.costVal)}
              </h4>
              <span className="text-[10px] text-slate-400">
                Working capital locked across {inventoryValuationAnalysis.totals.qty.toLocaleString()} units
              </span>
            </div>

            <div className="p-4 pro-card">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Current Inventory Retail Valuation
              </span>
              <h4 className="text-2xl font-black text-[#0F766E] mt-1 tabular-nums">
                {formatPKR(inventoryValuationAnalysis.totals.retailVal)}
              </h4>
              <span className="text-[10px] text-slate-400">Expected revenue when fully dispensed</span>
            </div>

            <div className="p-4 pro-card">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Unrealized Stock Profit
              </span>
              <h4 className="text-2xl font-black text-emerald-700 mt-1 tabular-nums">
                {formatPKR(inventoryValuationAnalysis.totals.potentialProfit)}
              </h4>
              <span className="text-[10px] text-slate-400">Projected inventory margin</span>
            </div>
          </div>

          {/* Item-Wise Stock Valuation Table */}
          <div className="pro-card overflow-hidden">
            <div className="p-4 border-b border-slate-200">
              <h4 className="font-bold text-slate-900 text-sm">
                Medicine &amp; Generic Stock Valuation Breakdown ({inventoryValuationAnalysis.items.length})
              </h4>
            </div>
            {inventoryValuationAnalysis.items.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No medicines matched your stock valuation filters.
              </div>
            ) : (
              <>
                {/* Mobile Stock Valuation Cards (<768px) */}
                <div className="md:hidden divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                  {inventoryValuationAnalysis.items.map(r => (
                    <div key={r.id} className="p-3.5 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 text-sm break-words">{r.name}</p>
                          <p className="text-[11px] text-teal-700 font-medium break-words">
                            Generic: {r.genericName || '—'}
                            {r.medicineType ? ` · ${r.medicineType}` : ''}
                          </p>
                          <span className="inline-block mt-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-semibold">
                            {r.category}
                          </span>
                        </div>
                        <span className={`px-2 py-0.5 rounded-md text-[10px] whitespace-nowrap shrink-0 ${r.badgeBg}`}>
                          {r.statusLabel}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-100 tabular-nums">
                        <div>
                          <span className="text-[10px] text-slate-400 block">Qty / Unit Cost</span>
                          <strong className="font-mono text-slate-800">
                            {r.qty} · {formatPKR(r.unitCostPrice)}
                          </strong>
                        </div>
                        <div className="text-right sm:text-left">
                          <span className="text-[10px] text-slate-400 block">Sale / Unit</span>
                          <strong className="font-mono text-slate-900">{formatPKR(r.unitSalePrice)}</strong>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Total Cost</span>
                          <strong className="font-mono text-slate-700">{formatPKR(r.costVal)}</strong>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-400 block">Total Retail</span>
                          <strong className="font-mono text-[#0F766E]">{formatPKR(r.retailVal)}</strong>
                        </div>
                        <div className="col-span-2 pt-1 border-t border-slate-200/70 flex items-center justify-between">
                          <span className="text-[10px] font-bold text-slate-500 uppercase">Unrealized Profit</span>
                          <strong className="font-mono text-emerald-700">{formatPKR(r.potentialProfit)}</strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Stock Valuation Table (>=768px) */}
                <div className="hidden md:block overflow-x-auto max-h-[480px] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase text-[10px] tracking-wider">
                      <tr>
                        <th className="p-3">Medicine &amp; Generic Name</th>
                        <th className="p-3">Category</th>
                        <th className="p-3 text-center">Status</th>
                        <th className="p-3 text-center">Qty</th>
                        <th className="p-3 text-right">Cost / Unit</th>
                        <th className="p-3 text-right">Sale / Unit</th>
                        <th className="p-3 text-right">Total Cost</th>
                        <th className="p-3 text-right">Total Retail</th>
                        <th className="p-3 text-right">Unrealized Profit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {inventoryValuationAnalysis.items.map(r => (
                        <tr key={r.id} className="hover:bg-slate-50">
                          <td className="p-3">
                            <span className="font-bold text-slate-900 block">{r.name}</span>
                            <span className="text-[11px] text-teal-700 font-medium block">
                              Generic: {r.genericName || '—'}
                              {r.medicineType ? ` · ${r.medicineType}` : ''}
                            </span>
                          </td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-semibold whitespace-nowrap">
                              {r.category}
                            </span>
                          </td>
                          <td className="p-3 text-center">
                            <span className={`px-2 py-0.5 rounded-md text-[10px] whitespace-nowrap ${r.badgeBg}`}>
                              {r.statusLabel}
                            </span>
                          </td>
                          <td className="p-3 text-center font-bold text-slate-800">{r.qty}</td>
                          <td className="p-3 text-right font-mono text-slate-500">{formatPKR(r.unitCostPrice)}</td>
                          <td className="p-3 text-right font-mono font-semibold text-slate-800">{formatPKR(r.unitSalePrice)}</td>
                          <td className="p-3 text-right font-mono text-slate-700">{formatPKR(r.costVal)}</td>
                          <td className="p-3 text-right font-mono font-bold text-[#0F766E]">{formatPKR(r.retailVal)}</td>
                          <td className="p-3 text-right font-mono font-bold text-emerald-700">{formatPKR(r.potentialProfit)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Tab 5: Procurement & Vendor Balances */}
      {reportTab === 'purchases' && (
        <div className="space-y-4">
          {/* Procurement Filters */}
          <div className="pro-card p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                <Filter className="w-4 h-4 text-[#0F766E]" />
                <span>Filter Procurement &amp; Vendor Ledger:</span>
              </div>
              <div className="flex items-center gap-2">
                {hasPoFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setPoSearch('');
                      setPoSupplierFilter('All');
                      setPoStatusFilter('All');
                      setPoMinAmount('');
                      setPoMaxAmount('');
                      setPoSort('date_desc');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportPurchasesCSV}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Export CSV
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
              <div className="relative lg:col-span-2">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={poSearch}
                  onChange={e => setPoSearch(e.target.value)}
                  placeholder="Search supplier, PO #, invoice, medicine, generic..."
                  className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[36px]"
                />
              </div>

              <select
                value={poSupplierFilter}
                onChange={e => setPoSupplierFilter(e.target.value)}
                aria-label="Filter by supplier"
                className="min-h-[36px] px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="All">All Suppliers</option>
                {(suppliers || []).map(s => (
                  <option key={s.id} value={s.id}>
                    {s.companyName}
                  </option>
                ))}
              </select>

              <select
                value={poStatusFilter}
                onChange={e => setPoStatusFilter(e.target.value)}
                aria-label="Filter by purchase payment status"
                className="min-h-[36px] px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="All">All PO Statuses</option>
                <option value="Paid">Paid</option>
                <option value="Partial">Partial</option>
                <option value="Pending">Pending</option>
              </select>

              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min="0"
                  value={poMinAmount}
                  onChange={e => setPoMinAmount(e.target.value)}
                  placeholder="Min Rs."
                  aria-label="Minimum purchase amount"
                  className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[36px]"
                />
                <input
                  type="number"
                  min="0"
                  value={poMaxAmount}
                  onChange={e => setPoMaxAmount(e.target.value)}
                  placeholder="Max Rs."
                  aria-label="Maximum purchase amount"
                  className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600 min-h-[36px]"
                />
              </div>

              <select
                value={poSort}
                onChange={e => setPoSort(e.target.value as PurchaseSortKey)}
                aria-label="Sort purchase orders"
                className="min-h-[36px] px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
              >
                <option value="date_desc">Sort: Latest PO</option>
                <option value="amount_desc">Amount: High → Low</option>
                <option value="amount_asc">Amount: Low → High</option>
                <option value="balance_desc">Balance Due High</option>
              </select>
            </div>
          </div>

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

          {/* Filtered Purchase Orders Table */}
          <div className="pro-card overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
              <h4 className="font-bold text-slate-900 text-sm">
                Filtered Purchase Orders ({procurementAnalysis.filteredPOs.length})
              </h4>
              <span className="text-[11px] sm:text-xs font-mono font-semibold text-slate-600 tabular-nums leading-relaxed">
                Total: {formatPKR(procurementAnalysis.poTotalAmount)} · Paid: {formatPKR(procurementAnalysis.poTotalPaid)} · Due: {formatPKR(procurementAnalysis.poTotalBalance)}
              </span>
            </div>
            {procurementAnalysis.filteredPOs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No purchase orders recorded matching the selected filters.
              </div>
            ) : (
              <>
                {/* Mobile Purchase Order Cards (<768px) */}
                <div className="md:hidden divide-y divide-slate-100">
                  {procurementAnalysis.filteredPOs.map(po => (
                    <div key={po.id} className="p-3.5 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-[#0F766E]">{po.purchaseNumber}</span>
                          <p className="font-bold text-slate-900 text-sm break-words mt-0.5">{po.supplierName}</p>
                          <p className="text-[11px] text-slate-500 font-mono">
                            {po.purchaseDate} · Inv: {po.invoiceNumber} · {(po.items || []).length} item{(po.items || []).length !== 1 ? 's' : ''}
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                            po.paymentStatus === 'Paid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : po.paymentStatus === 'Partial'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {po.paymentStatus}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-100 tabular-nums">
                        <div className="min-w-0">
                          <span className="text-[10px] text-slate-400 block">Total</span>
                          <strong className="font-mono text-slate-900 text-[11.5px] break-words">{formatPKR(po.totalAmount)}</strong>
                        </div>
                        <div className="min-w-0">
                          <span className="text-[10px] text-slate-400 block">Paid</span>
                          <strong className="font-mono text-emerald-700 text-[11.5px] break-words">{formatPKR(po.paidAmount)}</strong>
                        </div>
                        <div className="text-right min-w-0">
                          <span className="text-[10px] text-slate-400 block">Balance</span>
                          <strong className="font-mono text-rose-700 text-[11.5px] break-words">{formatPKR(po.balanceAmount)}</strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Purchase Orders Table (>=768px) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold uppercase text-[10px] tracking-wider">
                        <th className="p-3">PO #</th>
                        <th className="p-3">Date</th>
                        <th className="p-3">Supplier</th>
                        <th className="p-3">Invoice #</th>
                        <th className="p-3 text-center">Items</th>
                        <th className="p-3 text-center">Status</th>
                        <th className="p-3 text-right">Total</th>
                        <th className="p-3 text-right">Paid</th>
                        <th className="p-3 text-right">Balance Due</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {procurementAnalysis.filteredPOs.map(po => (
                        <tr key={po.id} className="hover:bg-slate-50">
                          <td className="p-3 font-mono font-bold text-[#0F766E]">{po.purchaseNumber}</td>
                          <td className="p-3 font-mono text-[11px] text-slate-600">{po.purchaseDate}</td>
                          <td className="p-3 font-bold text-slate-900">{po.supplierName}</td>
                          <td className="p-3 font-mono text-slate-600">{po.invoiceNumber}</td>
                          <td className="p-3 text-center font-semibold text-slate-700">{(po.items || []).length}</td>
                          <td className="p-3 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                po.paymentStatus === 'Paid'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : po.paymentStatus === 'Partial'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {po.paymentStatus}
                            </span>
                          </td>
                          <td className="p-3 text-right font-mono font-bold text-slate-900">{formatPKR(po.totalAmount)}</td>
                          <td className="p-3 text-right font-mono text-emerald-700">{formatPKR(po.paidAmount)}</td>
                          <td className="p-3 text-right font-mono font-bold text-rose-700">{formatPKR(po.balanceAmount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
