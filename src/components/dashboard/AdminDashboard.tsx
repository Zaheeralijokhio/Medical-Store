/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  Pill,
  TrendingUp,
  DollarSign,
  AlertTriangle,
  AlertOctagon,
  Clock,
  Package,
  ShoppingCart,
  Users,
  Building2,
  Calendar,
  ArrowUpRight,
  ArrowDownRight,
  BarChart3,
  PieChart as PieIcon,
  CheckCircle2,
  Layers,
  ChevronRight,
  ShieldAlert,
  Stethoscope,
  Wallet,
  CreditCard,
  Banknote,
  Receipt,
  Search,
  Download,
  X,
  ChevronDown,
  ChevronUp,
  ArrowUpDown,
  RotateCcw,
  FileText,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import {
  aggregateAdditionalChargesByCategory,
  computeRealizedSaleCogsAndCollections,
  exportToCSV,
  formatPKR,
  getDashboardCreditAndCollectionStats,
  getEffectiveSaleReturns,
  getSaleAdditionalCharges,
  getSaleCollectedBreakdown,
  getSaleOutstandingBalance,
  getSalePaymentStatus,
  getStoreTodayDateStr,
  isExpired,
  isNearExpiry,
} from '../../utils/helpers';
import { NavTab } from '../layout/Sidebar';

interface AdminDashboardProps {
  onNavigate: (tab: NavTab) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ onNavigate }) => {
  const {
    medicines,
    sales,
    saleReturns,
    purchases,
    suppliers,
    customers,
    payments,
    staffMembers,
    expenses,
    auditLogs,
    settings,
  } = useStore();

  const [timeframe, setTimeframe] = useState<'today' | 'month' | 'all'>('month');
  const [gpPeriod, setGpPeriod] = useState<'today' | 'yesterday' | '7d' | 'month' | 'all' | 'custom'>('today');
  const [gpFromDate, setGpFromDate] = useState<string>('');
  const [gpToDate, setGpToDate] = useState<string>('');
  const [gpDateSort, setGpDateSort] = useState<'date_desc' | 'date_asc' | 'profit_desc' | 'sales_desc' | 'margin_desc'>('date_desc');
  const [showGpModal, setShowGpModal] = useState(false);
  const [gpModalTab, setGpModalTab] = useState<'dates' | 'invoices' | 'items'>('dates');
  const [gpSearch, setGpSearch] = useState('');
  const [expandedGpSaleId, setExpandedGpSaleId] = useState<string | null>(null);

  // Today string YYYY-MM-DD (Asia/Karachi)
  const todayStr = useMemo(() => getStoreTodayDateStr(), []);
  const currentMonthStr = useMemo(() => todayStr.substring(0, 7), [todayStr]);
  const yesterdayStr = useMemo(() => {
    const [y, m, d] = todayStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
  }, [todayStr]);
  const sevenDaysAgoStr = useMemo(() => {
    const [y, m, d] = todayStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d - 6)).toISOString().slice(0, 10);
  }, [todayStr]);

  const selectGpPreset = (preset: 'today' | 'yesterday' | '7d' | 'month' | 'all') => {
    setGpPeriod(preset);
    if (preset === 'today') {
      setGpFromDate(todayStr);
      setGpToDate(todayStr);
    } else if (preset === 'yesterday') {
      setGpFromDate(yesterdayStr);
      setGpToDate(yesterdayStr);
    } else if (preset === '7d') {
      setGpFromDate(sevenDaysAgoStr);
      setGpToDate(todayStr);
    } else if (preset === 'month') {
      setGpFromDate(`${currentMonthStr}-01`);
      setGpToDate(todayStr);
    } else {
      setGpFromDate('');
      setGpToDate('');
    }
  };

  const creditCollectionStats = useMemo(
    () => getDashboardCreditAndCollectionStats(sales || [], customers || [], payments || [], todayStr),
    [sales, customers, payments, todayStr]
  );

  // Standalone Supplier Invoices (strictly manual invoiceOnly bills — never pulls from stock, medicines, or supplier balances)
  const supplierInvoiceStats = useMemo(() => {
    const manualBills = (purchases || []).filter(p => p && Boolean(p.invoiceOnly));
    let totalAmount = 0;
    let totalPaid = 0;
    let totalBalance = 0;
    let todayAmount = 0;
    let monthAmount = 0;
    let paidCount = 0;
    let partialCount = 0;
    let pendingCount = 0;

    manualBills.forEach(bill => {
      const total = Number(bill.totalAmount || 0);
      const paid = Number(bill.paidAmount || 0);
      const balance = Number(bill.balanceAmount || 0);
      const bDate = String(bill.purchaseDate || '').slice(0, 10);

      totalAmount += total;
      totalPaid += paid;
      totalBalance += balance;
      if (bDate === todayStr) todayAmount += total;
      if (bDate.startsWith(currentMonthStr)) monthAmount += total;

      if (bill.paymentStatus === 'Paid' || balance <= 0.01) paidCount += 1;
      else if (bill.paymentStatus === 'Partial' || paid > 0) partialCount += 1;
      else pendingCount += 1;
    });

    const recentBills = [...manualBills]
      .sort((a, b) => String(b.purchaseDate || '').localeCompare(String(a.purchaseDate || '')))
      .slice(0, 4);

    const paidPct = totalAmount > 0 ? Math.min(100, Math.round((totalPaid / totalAmount) * 100)) : 0;

    return {
      count: manualBills.length,
      totalAmount: Number(totalAmount.toFixed(2)),
      totalPaid: Number(totalPaid.toFixed(2)),
      totalBalance: Number(totalBalance.toFixed(2)),
      todayAmount: Number(todayAmount.toFixed(2)),
      monthAmount: Number(monthAmount.toFixed(2)),
      paidCount,
      partialCount,
      pendingCount,
      paidPct,
      recentBills,
    };
  }, [purchases, todayStr, currentMonthStr]);

  // Inventory Aggregations
  const inventoryStats = useMemo(() => {
    let totalStockQty = 0;
    let purchaseVal = 0;
    let saleVal = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let nearExpiryCount = 0;
    let expiredCount = 0;

    (medicines || []).forEach(med => {
      if (!med) return;
      const qty = Number(med.totalQuantity || 0);
      const minStock = Number(med.minStockLevel ?? 15);
      totalStockQty += qty;

      if (qty === 0) {
        outOfStockCount++;
      } else if (qty <= minStock) {
        lowStockCount++;
      }

      (med.batches || []).forEach(b => {
        if (!b) return;
        const bQty = Number(b.quantity || 0);
        purchaseVal += bQty * Number(b.purchasePrice || 0);
        saleVal += bQty * Number(b.salePrice || 0);

        if (bQty > 0) {
          if (isExpired(b.expiryDate)) {
            expiredCount++;
          } else if (isNearExpiry(b.expiryDate, settings?.expiryAlertDays ?? 90)) {
            nearExpiryCount++;
          }
        }
      });
    });

    return {
      totalMedicines: (medicines || []).length,
      totalStockQty,
      purchaseVal,
      saleVal,
      lowStockCount,
      outOfStockCount,
      nearExpiryCount,
      expiredCount,
    };
  }, [medicines, settings?.expiryAlertDays]);

  // Effective returns computed safely (deducted on returnDate, supports cross-day & partial returns without double-deduction)
  const effectiveReturns = useMemo(
    () => getEffectiveSaleReturns(sales || [], saleReturns || []),
    [sales, saleReturns]
  );

  // Cash-basis Realized COGS & Udhaar recovery collections mapped by YYYY-MM-DD
  // Ensures COGS + Gross Profit === Collected Revenue and Gross Profit never inflates from unpaid Udhaar
  const realizedReconciliation = useMemo(
    () => computeRealizedSaleCogsAndCollections(sales || [], payments || [], effectiveReturns),
    [sales, payments, effectiveReturns]
  );

  // Financial & Sales Aggregations (Collected Revenue + Udhaar Recoveries - Cash Refunds)
  const salesStats = useMemo(() => {
    let todayPosCollected = 0;
    let todayMedicineSales = 0;
    let todayAdditionalChargesTotal = 0;
    let todayUnpaidUdhaar = 0;
    let todayCost = 0;
    let monthPosCollected = 0;
    let monthAdditionalChargesTotal = 0;
    let monthCost = 0;
    let totalCollectedRevenue = 0;
    let totalAdditionalCharges = 0;
    let totalCOGS = 0;

    const allSales = (sales || []).filter(Boolean);
    const todayAllSales = allSales.filter(s => String(s.date || '').slice(0, 10) === todayStr);

    allSales.forEach(sale => {
      const saleDate = String(sale.date || '').slice(0, 10);
      const isToday = saleDate === todayStr;
      const isThisMonth = saleDate.startsWith(currentMonthStr);

      const collected = getSaleCollectedBreakdown(sale);
      const posRealizedCogs = realizedReconciliation.salePosRealizedCogsMap.get(sale.id) || 0;

      totalCollectedRevenue += collected.totalCollected;
      totalAdditionalCharges += collected.chargesCollected;
      totalCOGS += posRealizedCogs;

      if (isToday) {
        todayPosCollected += collected.totalCollected;
        todayMedicineSales += collected.medicineCollected;
        todayAdditionalChargesTotal += collected.chargesCollected;
        if (sale.status !== 'returned') {
          todayUnpaidUdhaar += getSaleOutstandingBalance(sale);
        }
        todayCost += posRealizedCogs;
      }
      if (isThisMonth) {
        monthPosCollected += collected.totalCollected;
        monthAdditionalChargesTotal += collected.chargesCollected;
        monthCost += posRealizedCogs;
      }
    });

    // Deduct cash refunds from collected sales and proportional realized COGS
    let todayReturnsAmount = 0;
    let todayCashReturns = 0;
    let todayReturnsCogs = 0;
    let monthCashReturns = 0;
    let monthReturnsCogs = 0;
    let totalCashReturns = 0;
    let totalReturnsCogs = 0;

    effectiveReturns.forEach(er => {
      if (er.effectiveRefund <= 0) return;
      const retRealizedCogs = realizedReconciliation.getReturnRealizedCogs(er);
      totalCashReturns += er.effectiveCashRefunded;
      totalReturnsCogs += retRealizedCogs;
      if (er.returnDate === todayStr) {
        todayReturnsAmount += er.effectiveRefund;
        todayCashReturns += er.effectiveCashRefunded;
        todayReturnsCogs += retRealizedCogs;
      }
      if (er.returnDate.startsWith(currentMonthStr)) {
        monthCashReturns += er.effectiveCashRefunded;
        monthReturnsCogs += retRealizedCogs;
      }
    });

    const todayRecovery = realizedReconciliation.recoveryByDate.get(todayStr);
    const todayUdhaarCollected = todayRecovery?.amount || 0;
    const todayRecoveryCogs = todayRecovery?.realizedCogs || 0;

    let monthUdhaarCollected = 0;
    let monthRecoveryCogs = 0;
    realizedReconciliation.recoveryByDate.forEach((rec, dt) => {
      if (dt.startsWith(currentMonthStr)) {
        monthUdhaarCollected += rec.amount;
        monthRecoveryCogs += rec.realizedCogs;
      }
    });

    const totalUdhaarCollected = realizedReconciliation.totalRecoveryAmount;
    const totalRecoveryCogs = realizedReconciliation.totalRecoveryRealizedCogs;

    const todaySales = todayPosCollected - todayCashReturns + todayUdhaarCollected;
    todayMedicineSales -= todayCashReturns;
    todayCost = Math.max(0, todayCost + todayRecoveryCogs - todayReturnsCogs);

    const monthSales = monthPosCollected - monthCashReturns + monthUdhaarCollected;
    monthCost = Math.max(0, monthCost + monthRecoveryCogs - monthReturnsCogs);

    const totalRevenue = totalCollectedRevenue - totalCashReturns + totalUdhaarCollected;
    totalCOGS = Math.max(0, totalCOGS + totalRecoveryCogs - totalReturnsCogs);

    const todayAdditionalBreakdown = aggregateAdditionalChargesByCategory(todayAllSales, true, true);

    // Today & Month Purchases
    let todayPurchases = 0;
    let monthPurchases = 0;
    purchases.forEach(p => {
      if (!p || p.invoiceOnly) return;
      const pDate = String(p.purchaseDate || '').slice(0, 10);
      if (pDate === todayStr) todayPurchases += Number(p.totalAmount || 0);
      if (pDate.startsWith(currentMonthStr)) monthPurchases += Number(p.totalAmount || 0);
    });

    // Month & Total Expenses
    let monthExpenses = 0;
    let totalExpenses = 0;
    expenses.forEach(e => {
      if (!e) return;
      const eDate = String(e.date || '').slice(0, 10);
      const amt = Number(e.amount || 0);
      totalExpenses += amt;
      if (eDate.startsWith(currentMonthStr)) monthExpenses += amt;
    });

    const todayGrossProfit = todaySales - todayCost;
    const monthlyGrossProfit = monthSales - monthCost;
    const monthlyNetProfit = monthlyGrossProfit - monthExpenses;
    const totalGrossProfit = totalRevenue - totalCOGS;
    const totalNetProfit = totalGrossProfit - totalExpenses;

    return {
      todaySales: Number(todaySales.toFixed(2)),
      todayMedicineSales: Number(todayMedicineSales.toFixed(2)),
      todayReturnsAmount: Number(todayReturnsAmount.toFixed(2)),
      todayCashReturns: Number(todayCashReturns.toFixed(2)),
      todayAdditionalChargesTotal: Number(todayAdditionalChargesTotal.toFixed(2)),
      todayUdhaarCollected: Number(todayUdhaarCollected.toFixed(2)),
      todayUnpaidUdhaar: Number(todayUnpaidUdhaar.toFixed(2)),
      todayAdditionalBreakdown,
      todayBillsCount: todayAllSales.filter(s => s.status !== 'returned').length,
      todayPurchases,
      todayGrossProfit: Number(todayGrossProfit.toFixed(2)),
      monthSales: Number(monthSales.toFixed(2)),
      monthAdditionalChargesTotal: Number(monthAdditionalChargesTotal.toFixed(2)),
      monthPurchases,
      monthlyGrossProfit: Number(monthlyGrossProfit.toFixed(2)),
      monthlyNetProfit: Number(monthlyNetProfit.toFixed(2)),
      totalRevenue: Number(totalRevenue.toFixed(2)),
      totalAdditionalCharges: Number(totalAdditionalCharges.toFixed(2)),
      totalCOGS: Number(totalCOGS.toFixed(2)),
      totalExpenses,
      totalGrossProfit: Number(totalGrossProfit.toFixed(2)),
      totalNetProfit: Number(totalNetProfit.toFixed(2)),
    };
  }, [sales, effectiveReturns, realizedReconciliation, purchases, expenses, todayStr, currentMonthStr]);

  // Medicine lookup for generic name enrichment in Gross Profit details
  const medicineGenericMap = useMemo(() => {
    const map = new Map<string, { genericName: string; category: string }>();
    (medicines || []).forEach(m => {
      if (m?.id) {
        map.set(m.id, {
          genericName: String(m.genericName || '').trim(),
          category: String(m.category || '').trim(),
        });
      }
    });
    return map;
  }, [medicines]);

  // Detailed Gross Profit from Sales Breakdown (Today / Yesterday / 7D / This Month / All Time / Custom Date Range)
  // Reconciles Medicine Profit + Service Charges Profit + Udhaar Recovery Profit === Period Gross Profit
  const gpBreakdown = useMemo(() => {
    const matchesPeriod = (dateStr?: string) => {
      const d = String(dateStr || '').slice(0, 10);
      if (gpPeriod === 'all') return true;
      if (!d) return false;
      if (gpPeriod === 'today') return d === todayStr;
      if (gpPeriod === 'yesterday') return d === yesterdayStr;
      if (gpPeriod === '7d') return d >= sevenDaysAgoStr && d <= todayStr;
      if (gpPeriod === 'month') return d.startsWith(currentMonthStr);
      if (gpFromDate && d < gpFromDate) return false;
      if (gpToDate && d > gpToDate) return false;
      return true;
    };

    const allSales = (sales || []).filter(Boolean);
    const periodSales = allSales.filter(s => matchesPeriod(s.date));

    // Per-sale effective return lookup so returned/partially returned bills display accurate badges & return notes
    const returnStatsBySaleId = new Map<
      string,
      { refundedAmount: number; cashRefunded: number; returnCogs: number }
    >();
    effectiveReturns.forEach(er => {
      if (!er || !er.sale || er.effectiveRefund <= 0) return;
      const prev = returnStatsBySaleId.get(er.sale.id) || {
        refundedAmount: 0,
        cashRefunded: 0,
        returnCogs: 0,
      };
      prev.refundedAmount += er.effectiveRefund;
      prev.cashRefunded += er.effectiveCashRefunded;
      prev.returnCogs += realizedReconciliation.getReturnRealizedCogs(er);
      returnStatsBySaleId.set(er.sale.id, prev);
    });

    interface DailyGpAccumulator {
      date: string;
      billsCount: number;
      returnedBillsCount: number;
      posMedicineCollected: number;
      serviceCharges: number;
      posTotalCollected: number;
      posCogs: number;
      cashRefunds: number;
      returnCogs: number;
      udhaarCollected: number;
      udhaarRecoveryCogs: number;
      serviceEntriesCount: number;
    }

    const dailyMap = new Map<string, DailyGpAccumulator>();
    const ensureDaily = (dt: string): DailyGpAccumulator => {
      const key = dt || 'Unknown';
      let row = dailyMap.get(key);
      if (!row) {
        row = {
          date: key,
          billsCount: 0,
          returnedBillsCount: 0,
          posMedicineCollected: 0,
          serviceCharges: 0,
          posTotalCollected: 0,
          posCogs: 0,
          cashRefunds: 0,
          returnCogs: 0,
          udhaarCollected: 0,
          udhaarRecoveryCogs: 0,
          serviceEntriesCount: 0,
        };
        dailyMap.set(key, row);
      }
      return row;
    };

    let posMedicineCollected = 0;
    let posChargesCollected = 0;
    let posTotalCollected = 0;
    let posRealizedCogs = 0;
    let serviceEntriesCount = 0;

    interface GpInvoiceRow {
      id: string;
      invoiceNumber: string;
      date: string;
      time: string;
      customerName: string;
      paymentStatus: string;
      status: string;
      grandTotal: number;
      collectedTotal: number;
      medicineCollected: number;
      chargesCollected: number;
      realizedCogs: number;
      grossProfit: number;
      marginPct: number;
      refundedAmount: number;
      cashRefunded: number;
      itemsCount: number;
      items: {
        medicineName: string;
        genericName: string;
        quantity: number;
        unitPrice: number;
        unitCost: number;
        lineRevenue: number;
        lineCost: number;
        lineProfit: number;
        marginPct: number;
      }[];
      charges: { chargeName: string; category: string; amount: number }[];
    }

    const invoiceRows: GpInvoiceRow[] = [];
    const itemAggMap = new Map<
      string,
      {
        key: string;
        medicineName: string;
        genericName: string;
        category: string;
        unitsSold: number;
        billedRevenue: number;
        collectedRevenue: number;
        realizedCost: number;
        grossProfit: number;
      }
    >();

    periodSales.forEach(sale => {
      const saleDate = String(sale.date || '').slice(0, 10);
      const collected = getSaleCollectedBreakdown(sale);
      const saleCogs = realizedReconciliation.salePosRealizedCogsMap.get(sale.id) || 0;
      const grandTotal = Math.max(0, Number(sale.grandTotal || 0));
      const settledRatio =
        grandTotal <= 0.005 ? 1 : Math.min(1, collected.totalCollected / grandTotal);

      posMedicineCollected += collected.medicineCollected;
      posChargesCollected += collected.chargesCollected;
      posTotalCollected += collected.totalCollected;
      posRealizedCogs += saleCogs;

      const charges = getSaleAdditionalCharges(sale);
      serviceEntriesCount += charges.length;

      const dayRow = ensureDaily(saleDate);
      if (sale.status === 'returned') {
        dayRow.returnedBillsCount += 1;
      } else {
        dayRow.billsCount += 1;
      }
      dayRow.posMedicineCollected += collected.medicineCollected;
      dayRow.serviceCharges += collected.chargesCollected;
      dayRow.posTotalCollected += collected.totalCollected;
      dayRow.posCogs += saleCogs;
      dayRow.serviceEntriesCount += charges.length;

      const retStats = returnStatsBySaleId.get(sale.id);
      const grossProfit = Number((collected.totalCollected - saleCogs).toFixed(2));
      const marginPct =
        collected.totalCollected > 0 ? (grossProfit / collected.totalCollected) * 100 : 0;

      const rawItems = Array.isArray(sale.items) ? sale.items : [];
      const sumLineTotals = rawItems.reduce(
        (sum, it) => sum + Math.max(0, Number(it?.totalAmount || 0)),
        0
      );

      const mappedItems = rawItems.map(it => {
        const qty = Number(it?.quantity || 0);
        const unitCost = Number(it?.purchaseCost || 0);
        const rawLineRev = Number(it?.totalAmount || 0);
        const shareOfMedicine =
          sumLineTotals > 0.005
            ? rawLineRev / sumLineTotals
            : rawItems.length > 0
            ? 1 / rawItems.length
            : 0;
        const realizedLineRev = collected.medicineCollected * shareOfMedicine;
        const realizedLineCost = qty * unitCost * settledRatio;
        const lineProfit = realizedLineRev - realizedLineCost;
        const lineMarginPct = realizedLineRev > 0 ? (lineProfit / realizedLineRev) * 100 : 0;

        const lookup = it?.medicineId ? medicineGenericMap.get(it.medicineId) : undefined;
        const medName = String(it?.medicineName || 'Medicine');
        const genName = String(it?.genericName || lookup?.genericName || '').trim();
        const catName = lookup?.category || 'General';

        // Aggregate item-wise across period
        if (sale.status !== 'returned') {
          const itemKey = `${it?.medicineId || medName.toLowerCase()}`;
          const prev = itemAggMap.get(itemKey) || {
            key: itemKey,
            medicineName: medName,
            genericName: genName,
            category: catName,
            unitsSold: 0,
            billedRevenue: 0,
            collectedRevenue: 0,
            realizedCost: 0,
            grossProfit: 0,
          };
          prev.unitsSold += qty;
          prev.billedRevenue += rawLineRev;
          prev.collectedRevenue += realizedLineRev;
          prev.realizedCost += realizedLineCost;
          prev.grossProfit += lineProfit;
          if (!prev.genericName && genName) prev.genericName = genName;
          itemAggMap.set(itemKey, prev);
        }

        return {
          medicineName: medName,
          genericName: genName,
          quantity: qty,
          unitPrice: Number(it?.unitPrice || 0),
          unitCost,
          lineRevenue: Number(realizedLineRev.toFixed(2)),
          lineCost: Number(realizedLineCost.toFixed(2)),
          lineProfit: Number(lineProfit.toFixed(2)),
          marginPct: Number(lineMarginPct.toFixed(1)),
        };
      });

      invoiceRows.push({
        id: sale.id,
        invoiceNumber: sale.invoiceNumber,
        date: String(sale.date || '').slice(0, 10),
        time: String(sale.time || ''),
        customerName: sale.customerName || 'Walk-in Customer',
        paymentStatus: getSalePaymentStatus(sale),
        status: sale.status || 'completed',
        grandTotal,
        collectedTotal: collected.totalCollected,
        medicineCollected: collected.medicineCollected,
        chargesCollected: collected.chargesCollected,
        realizedCogs: Number(saleCogs.toFixed(2)),
        grossProfit,
        marginPct: Number(marginPct.toFixed(1)),
        refundedAmount: Number((retStats?.refundedAmount || 0).toFixed(2)),
        cashRefunded: Number((retStats?.cashRefunded || 0).toFixed(2)),
        itemsCount: rawItems.reduce((s, i) => s + Number(i?.quantity || 0), 0),
        items: mappedItems,
        charges: charges.map(c => ({
          chargeName: c.chargeName,
          category: c.category,
          amount: Number(c.amount || 0),
        })),
      });
    });

    // Returns inside the period
    let cashRefunds = 0;
    let returnCogs = 0;
    effectiveReturns.forEach(er => {
      if (er.effectiveRefund <= 0 || !matchesPeriod(er.returnDate)) return;
      const rCogs = realizedReconciliation.getReturnRealizedCogs(er);
      cashRefunds += er.effectiveCashRefunded;
      returnCogs += rCogs;
      const dayRow = ensureDaily(String(er.returnDate || '').slice(0, 10));
      dayRow.cashRefunds += er.effectiveCashRefunded;
      dayRow.returnCogs += rCogs;
    });

    // Udhaar recovery collections inside the period
    let udhaarCollected = 0;
    let udhaarRecoveryCogs = 0;
    realizedReconciliation.recoveryByDate.forEach((rec, dt) => {
      if (matchesPeriod(dt)) {
        udhaarCollected += rec.amount;
        udhaarRecoveryCogs += rec.realizedCogs;
        const dayRow = ensureDaily(String(dt || '').slice(0, 10));
        dayRow.udhaarCollected += rec.amount;
        dayRow.udhaarRecoveryCogs += rec.realizedCogs;
      }
    });

    const netMedicineCollected = Number((posMedicineCollected - cashRefunds).toFixed(2));
    const netMedicineCogs = Number(Math.max(0, posRealizedCogs - returnCogs).toFixed(2));
    const medicineGrossProfit = Number((netMedicineCollected - netMedicineCogs).toFixed(2));
    const medicineMarginPct =
      netMedicineCollected > 0 ? Number(((medicineGrossProfit / netMedicineCollected) * 100).toFixed(1)) : 0;

    const serviceChargesProfit = Number(posChargesCollected.toFixed(2));
    const udhaarRecoveryProfit = Number((udhaarCollected - udhaarRecoveryCogs).toFixed(2));

    const totalSales = Number((posTotalCollected - cashRefunds + udhaarCollected).toFixed(2));
    const totalCogs = Number(Math.max(0, posRealizedCogs - returnCogs + udhaarRecoveryCogs).toFixed(2));
    const totalGrossProfit = Number((totalSales - totalCogs).toFixed(2));
    const overallMarginPct =
      totalSales > 0 ? Number(((totalGrossProfit / totalSales) * 100).toFixed(1)) : 0;

    invoiceRows.sort((a, b) => {
      const dc = b.date.localeCompare(a.date);
      if (dc !== 0) return dc;
      return String(b.time || '').localeCompare(String(a.time || ''));
    });

    const dateRows = Array.from(dailyMap.values())
      .map(d => {
        const netMedRev = Number((d.posMedicineCollected - d.cashRefunds).toFixed(2));
        const svc = Number(d.serviceCharges.toFixed(2));
        const udhCol = Number(d.udhaarCollected.toFixed(2));
        const udhProf = Number((d.udhaarCollected - d.udhaarRecoveryCogs).toFixed(2));
        const netSales = Number((d.posTotalCollected - d.cashRefunds + d.udhaarCollected).toFixed(2));
        const cogs = Number((d.posCogs - d.returnCogs + d.udhaarRecoveryCogs).toFixed(2));
        const grossProfit = Number((netSales - cogs).toFixed(2));
        const marginPct = netSales > 0 ? Number(((grossProfit / netSales) * 100).toFixed(1)) : 0;
        const medProfit = Number((netMedRev - (d.posCogs - d.returnCogs)).toFixed(2));
        return {
          date: d.date,
          billsCount: d.billsCount,
          returnedBillsCount: d.returnedBillsCount,
          posTotalCollected: Number(d.posTotalCollected.toFixed(2)),
          netMedicineRevenue: netMedRev,
          medicineProfit: medProfit,
          serviceCharges: svc,
          serviceEntriesCount: d.serviceEntriesCount,
          udhaarCollected: udhCol,
          udhaarRecoveryProfit: udhProf,
          cashRefunds: Number(d.cashRefunds.toFixed(2)),
          netSales,
          cogs,
          grossProfit,
          marginPct,
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    const itemRows = Array.from(itemAggMap.values())
      .map(it => ({
        ...it,
        billedRevenue: Number(it.billedRevenue.toFixed(2)),
        collectedRevenue: Number(it.collectedRevenue.toFixed(2)),
        realizedCost: Number(it.realizedCost.toFixed(2)),
        grossProfit: Number(it.grossProfit.toFixed(2)),
        marginPct:
          it.collectedRevenue > 0
            ? Number(((it.grossProfit / it.collectedRevenue) * 100).toFixed(1))
            : 0,
      }))
      .sort((a, b) => b.grossProfit - a.grossProfit);

    const periodLabel =
      gpPeriod === 'today'
        ? `Today (${todayStr})`
        : gpPeriod === 'yesterday'
        ? `Yesterday (${yesterdayStr})`
        : gpPeriod === '7d'
        ? `Last 7 Days (${sevenDaysAgoStr} to ${todayStr})`
        : gpPeriod === 'month'
        ? `This Month (${currentMonthStr})`
        : gpPeriod === 'custom'
        ? gpFromDate && gpToDate
          ? gpFromDate === gpToDate
            ? `Date: ${gpFromDate}`
            : `${gpFromDate} to ${gpToDate}`
          : gpFromDate
          ? `From ${gpFromDate}`
          : gpToDate
          ? `Up to ${gpToDate}`
          : 'Custom Range'
        : 'All Time';

    return {
      periodLabel,
      billsCount: invoiceRows.filter(r => r.status !== 'returned').length,
      totalSales,
      totalCogs,
      totalGrossProfit,
      overallMarginPct,
      netMedicineCollected,
      netMedicineCogs,
      medicineGrossProfit,
      medicineMarginPct,
      serviceChargesProfit,
      serviceEntriesCount,
      udhaarCollected: Number(udhaarCollected.toFixed(2)),
      udhaarRecoveryCogs: Number(udhaarRecoveryCogs.toFixed(2)),
      udhaarRecoveryProfit,
      cashRefunds: Number(cashRefunds.toFixed(2)),
      dateRows,
      invoiceRows,
      itemRows,
    };
  }, [
    sales,
    effectiveReturns,
    realizedReconciliation,
    medicineGenericMap,
    gpPeriod,
    gpFromDate,
    gpToDate,
    todayStr,
    yesterdayStr,
    sevenDaysAgoStr,
    currentMonthStr,
  ]);

  // Top Best-Selling Medicines (excluding returned sales)
  const topSellingMedicines = useMemo(() => {
    const medSalesMap: Record<string, { name: string; quantity: number; revenue: number }> = {};

    (sales || [])
      .filter(s => s && s.status !== 'returned')
      .forEach(s => {
        (s.items || []).forEach(item => {
          if (!item || !item.medicineId) return;
          if (!medSalesMap[item.medicineId]) {
            medSalesMap[item.medicineId] = {
              name: String(item.medicineName || 'Medicine'),
              quantity: 0,
              revenue: 0,
            };
          }
          medSalesMap[item.medicineId].quantity += Number(item.quantity || 0);
          medSalesMap[item.medicineId].revenue += Number(item.totalAmount || 0);
        });
      });

    return Object.values(medSalesMap)
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 7);
  }, [sales]);

  // Category-Wise Stock Distribution
  const categoryDistribution = useMemo(() => {
    const catMap: Record<string, { count: number; value: number }> = {};
    (medicines || []).forEach(m => {
      if (!m) return;
      const cat = m.category || 'General';
      if (!catMap[cat]) catMap[cat] = { count: 0, value: 0 };
      catMap[cat].count += Number(m.totalQuantity || 0);
      const catVal = (m.batches || []).reduce(
        (sum, b) => sum + Number(b?.quantity || 0) * Number(b?.purchasePrice || 0),
        0
      );
      catMap[cat].value += catVal;
    });

    return Object.entries(catMap)
      .map(([name, data]) => ({ name, ...data }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5);
  }, [medicines]);

  // Staff-Wise Performance
  const staffPerformance = useMemo(() => {
    const staffMap: Record<string, { name: string; totalSales: number; count: number }> = {};
    (staffMembers || []).forEach(sm => {
      if (!sm || !sm.id) return;
      staffMap[sm.id] = {
        name: String(sm.fullName || sm.username || 'Staff'),
        totalSales: 0,
        count: 0,
      };
    });

    (sales || []).forEach(s => {
      if (s && s.staffId && staffMap[s.staffId]) {
        staffMap[s.staffId].totalSales += Number(s.grandTotal || 0);
        if (s.status !== 'returned') staffMap[s.staffId].count += 1;
      }
    });

    effectiveReturns.forEach(er => {
      const sid = er.sale?.staffId;
      if (sid && staffMap[sid] && er.effectiveRefund > 0) {
        staffMap[sid].totalSales = Number((staffMap[sid].totalSales - er.effectiveRefund).toFixed(2));
      }
    });

    return Object.values(staffMap).sort((a, b) => b.totalSales - a.totalSales);
  }, [staffMembers, sales, effectiveReturns]);

  // 7-day Sales Trend Data for visual SVG chart
  const last7DaysTrend = useMemo(() => {
    const days: { date: string; label: string; sales: number; purchases: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Karachi',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(d);
      const label = d.toLocaleDateString('en-PK', { weekday: 'short', day: 'numeric' });

      const collectedDaySales = (sales || [])
        .filter(s => s && String(s.date || '').slice(0, 10) === dateStr)
        .reduce((sum, s) => sum + getSaleCollectedBreakdown(s).totalCollected, 0);
      const dayCashReturns = effectiveReturns
        .filter(er => er.returnDate === dateStr)
        .reduce((sum, er) => sum + er.effectiveCashRefunded, 0);
      const dayUdhaarRecovery = realizedReconciliation.recoveryByDate.get(dateStr)?.amount || 0;
      const daySales = Number(Math.max(0, collectedDaySales - dayCashReturns + dayUdhaarRecovery).toFixed(2));

      const dayPurchases = (purchases || [])
        .filter(p => p && !p.invoiceOnly && String(p.purchaseDate || '').slice(0, 10) === dateStr)
        .reduce((sum, p) => sum + Number(p.totalAmount || 0), 0);

      days.push({ date: dateStr, label, sales: daySales, purchases: dayPurchases });
    }
    return days;
  }, [sales, effectiveReturns, realizedReconciliation, purchases]);

  const maxTrendVal = Math.max(
    ...last7DaysTrend.map(d => Math.max(Number(d.sales || 0), Number(d.purchases || 0))),
    1000
  );

  const otherStaffCount = useMemo(
    () => (staffMembers || []).filter(s => s && s.id !== 'usr-owner-1').length,
    [staffMembers]
  );

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Quick Setup Guide Banner when no staff account or no medicines exist yet */}
      {(otherStaffCount === 0 || inventoryStats.totalMedicines === 0) && (
        <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-[#0B191E] via-[#0F2A2E] to-[#11423E] text-white border border-emerald-500/25 shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3.5">
          <div>
            <h4 className="text-sm sm:text-base font-extrabold text-white">
              Store Quick Setup — Start Your Operations
            </h4>
            <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
              {otherStaffCount === 0
                ? 'Step 1: Create a Staff / Seller account so your team can sign in and record medicines & sales.'
                : 'Step 2: Add medicines to your inventory catalog and start counter billing.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('staff')}
              className="flex-1 sm:flex-initial min-h-[42px] px-4 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap"
            >
              {otherStaffCount === 0 ? '+ Create Staff Account' : 'Manage Staff'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="flex-1 sm:flex-initial min-h-[42px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              + Add Medicine
            </button>
          </div>
        </div>
      )}

      {/* Top Banner Alert for Expired or Low Stock if any */}
      {(inventoryStats.expiredCount > 0 || inventoryStats.nearExpiryCount > 0) && (
        <div className="p-4 rounded-2xl bg-amber-50/90 border border-amber-200/90 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-amber-950">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500 text-white shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-amber-950">
                Action Required: Medicine Expiry Attention
              </h4>
              <p className="text-xs text-amber-800 mt-0.5">
                {inventoryStats.expiredCount > 0 && (
                  <span className="font-semibold text-rose-700 mr-2">
                    {inventoryStats.expiredCount} batch(es) expired (Locked from POS)
                  </span>
                )}
                {inventoryStats.expiredCount > 0 && inventoryStats.nearExpiryCount > 0 && '· '}
                {inventoryStats.nearExpiryCount > 0 && (
                  <span>
                    {inventoryStats.nearExpiryCount} batch(es) expiring within {settings.expiryAlertDays} days
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors shrink-0 shadow-xs"
          >
            Review Batches
          </button>
        </div>
      )}

      {/* Row 1: Primary Financial & Inventory KPI Cards (8 Cards) */}
      <div className="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {/* 1. Today's Sales */}
        <div
          onClick={() => onNavigate('sales')}
          className="group cursor-pointer p-4 sm:p-5 rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-white via-emerald-50/30 to-teal-50/40 hover:from-emerald-600 hover:via-teal-600 hover:to-teal-700 hover:border-emerald-500 shadow-xs hover:shadow-xl hover:shadow-emerald-600/20 hover:-translate-y-1 transition-all duration-200"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 group-hover:text-emerald-100 uppercase tracking-wider transition-colors">
              Today&apos;s Sales
            </span>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 group-hover:from-white/20 group-hover:to-white/10 text-white flex items-center justify-center shadow-xs shadow-emerald-600/25 transition-all">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3.5">
            <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 group-hover:text-white tracking-tight tabular-nums transition-colors">
              {formatPKR(salesStats.todaySales)}
            </h3>
            <p className="mt-1.5 text-xs text-slate-500 group-hover:text-emerald-100 tabular-nums transition-colors">
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  setGpPeriod('today');
                  setShowGpModal(true);
                }}
                className="inline-flex items-center gap-1 hover:underline decoration-dotted cursor-pointer text-left"
              >
                <span>Gross Profit ·</span>
                <span className="font-bold text-emerald-700 group-hover:text-white">
                  {formatPKR(salesStats.todayGrossProfit)}
                </span>
              </button>
              {salesStats.todayUdhaarCollected > 0.01 && (
                <span className="ml-1.5 text-teal-700 group-hover:text-teal-100 font-semibold">
                  · +Udhaar {formatPKR(salesStats.todayUdhaarCollected, false)}
                </span>
              )}
              {salesStats.todayUnpaidUdhaar > 0.01 && (
                <span className="ml-1.5 text-amber-700 group-hover:text-amber-200 font-semibold">
                  · Due {formatPKR(salesStats.todayUnpaidUdhaar, false)}
                </span>
              )}
            </p>
          </div>
        </div>

        {/* 2. Monthly Sales */}
        <div
          onClick={() => onNavigate('sales')}
          className="group cursor-pointer p-4 sm:p-5 rounded-2xl border border-teal-200/80 bg-gradient-to-br from-white via-teal-50/30 to-cyan-50/40 hover:from-teal-600 hover:via-teal-700 hover:to-cyan-700 hover:border-teal-500 shadow-xs hover:shadow-xl hover:shadow-teal-600/20 hover:-translate-y-1 transition-all duration-200"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 group-hover:text-teal-100 uppercase tracking-wider transition-colors">
              Monthly Sales
            </span>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-500 to-cyan-600 group-hover:from-white/20 group-hover:to-white/10 text-white flex items-center justify-center shadow-xs shadow-teal-600/25 transition-all">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3.5">
            <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 group-hover:text-white tracking-tight tabular-nums transition-colors">
              {formatPKR(salesStats.monthSales)}
            </h3>
            <p className="mt-1.5 text-xs text-slate-500 group-hover:text-teal-100 tabular-nums transition-colors">
              Monthly Net ·{' '}
              <span className="font-bold text-teal-700 group-hover:text-white">
                {formatPKR(salesStats.monthlyNetProfit)}
              </span>
            </p>
          </div>
        </div>

        {/* 3. Today's Purchases */}
        <div
          onClick={() => onNavigate('purchases')}
          className="group cursor-pointer p-4 sm:p-5 rounded-2xl border border-sky-200/80 bg-gradient-to-br from-white via-sky-50/30 to-blue-50/40 hover:from-sky-600 hover:via-blue-600 hover:to-indigo-700 hover:border-sky-500 shadow-xs hover:shadow-xl hover:shadow-sky-600/20 hover:-translate-y-1 transition-all duration-200"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 group-hover:text-sky-100 uppercase tracking-wider transition-colors">
              Today&apos;s Purchases
            </span>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 group-hover:from-white/20 group-hover:to-white/10 text-white flex items-center justify-center shadow-xs shadow-sky-600/25 transition-all">
              <ShoppingCart className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3.5">
            <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 group-hover:text-white tracking-tight tabular-nums transition-colors">
              {formatPKR(salesStats.todayPurchases)}
            </h3>
            <p className="mt-1.5 text-xs text-slate-500 group-hover:text-sky-100 tabular-nums transition-colors">
              Monthly POs ·{' '}
              <span className="font-bold text-sky-800 group-hover:text-white">
                {formatPKR(salesStats.monthPurchases)}
              </span>
            </p>
          </div>
        </div>

        {/* 4. Total Revenue */}
        <div
          onClick={() => onNavigate('reports')}
          className="group cursor-pointer p-4 sm:p-5 rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-white via-indigo-50/30 to-violet-50/40 hover:from-indigo-600 hover:via-violet-600 hover:to-purple-700 hover:border-indigo-500 shadow-xs hover:shadow-xl hover:shadow-indigo-600/20 hover:-translate-y-1 transition-all duration-200"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 group-hover:text-indigo-100 uppercase tracking-wider transition-colors">
              Total Revenue
            </span>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 group-hover:from-white/20 group-hover:to-white/10 text-white flex items-center justify-center shadow-xs shadow-indigo-600/25 transition-all">
              <BarChart3 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3.5">
            <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 group-hover:text-white tracking-tight tabular-nums transition-colors">
              {formatPKR(salesStats.totalRevenue)}
            </h3>
            <p className="mt-1.5 text-xs text-slate-500 group-hover:text-indigo-100 tabular-nums transition-colors">
              {(sales || []).filter(s => s && s.status !== 'returned').length} completed invoices
            </p>
          </div>
        </div>

        {/* 5. Gross Profit (opens Gross Profit from Sales breakdown modal) */}
        <div
          onClick={() => {
            selectGpPreset('all');
            setGpModalTab('dates');
            setShowGpModal(true);
          }}
          className="group cursor-pointer p-4 sm:p-5 rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-white via-emerald-50/35 to-green-50/40 hover:from-[#0F766E] hover:via-emerald-600 hover:to-teal-700 hover:border-emerald-500 shadow-xs hover:shadow-xl hover:shadow-emerald-600/20 hover:-translate-y-1 transition-all duration-200"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 group-hover:text-emerald-100 uppercase tracking-wider transition-colors">
              Gross Profit
            </span>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-green-600 group-hover:from-white/20 group-hover:to-white/10 text-white flex items-center justify-center shadow-xs shadow-emerald-600/25 transition-all">
              <ArrowUpRight className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3.5">
            <h3 className="text-xl sm:text-2xl font-extrabold text-emerald-700 group-hover:text-white tracking-tight tabular-nums transition-colors">
              {formatPKR(salesStats.totalGrossProfit)}
            </h3>
            <p className="mt-1.5 text-xs text-slate-500 group-hover:text-emerald-100 tabular-nums transition-colors">
              COGS · <span className="font-semibold group-hover:text-white">{formatPKR(salesStats.totalCOGS)}</span>
              <span className="ml-1.5 underline decoration-dotted">· Details</span>
            </p>
          </div>
        </div>

        {/* 6. Net Profit */}
        <div
          onClick={() => onNavigate('reports')}
          className="group cursor-pointer p-4 sm:p-5 rounded-2xl border border-teal-200/80 bg-gradient-to-br from-white via-teal-50/35 to-emerald-50/40 hover:from-[#0B191E] hover:via-[#0F383C] hover:to-[#0F766E] hover:border-teal-500 shadow-xs hover:shadow-xl hover:shadow-teal-900/20 hover:-translate-y-1 transition-all duration-200"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 group-hover:text-teal-200 uppercase tracking-wider transition-colors">
              Net Profit
            </span>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#0F766E] to-teal-500 group-hover:from-white/20 group-hover:to-white/10 text-white flex items-center justify-center shadow-xs shadow-teal-600/25 transition-all">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3.5">
            <h3
              className={`text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums transition-colors group-hover:text-white ${
                salesStats.totalNetProfit >= 0 ? 'text-teal-700' : 'text-rose-600'
              }`}
            >
              {formatPKR(salesStats.totalNetProfit)}
            </h3>
            <p className="mt-1.5 text-xs text-slate-500 group-hover:text-teal-100 transition-colors">
              Gross Profit minus Expenses
            </p>
          </div>
        </div>

        {/* 7. Total Expenses */}
        <div
          onClick={() => onNavigate('expenses')}
          className="group cursor-pointer p-4 sm:p-5 rounded-2xl border border-rose-200/80 bg-gradient-to-br from-white via-rose-50/30 to-pink-50/35 hover:from-rose-600 hover:via-rose-700 hover:to-pink-700 hover:border-rose-500 shadow-xs hover:shadow-xl hover:shadow-rose-600/20 hover:-translate-y-1 transition-all duration-200"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 group-hover:text-rose-100 uppercase tracking-wider transition-colors">
              Total Expenses
            </span>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 group-hover:from-white/20 group-hover:to-white/10 text-white flex items-center justify-center shadow-xs shadow-rose-600/25 transition-all">
              <ArrowDownRight className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3.5">
            <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 group-hover:text-white tracking-tight tabular-nums transition-colors">
              {formatPKR(salesStats.totalExpenses)}
            </h3>
            <p className="mt-1.5 text-xs text-slate-500 group-hover:text-rose-100 tabular-nums transition-colors">
              {expenses.length} store expense(s)
            </p>
          </div>
        </div>

        {/* 8. Total Stock Value */}
        <div
          onClick={() => onNavigate('inventory')}
          className="group cursor-pointer p-4 sm:p-5 rounded-2xl border border-amber-200/80 bg-gradient-to-br from-white via-amber-50/30 to-orange-50/40 hover:from-amber-500 hover:via-orange-600 hover:to-amber-700 hover:border-amber-500 shadow-xs hover:shadow-xl hover:shadow-amber-600/20 hover:-translate-y-1 transition-all duration-200"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 group-hover:text-amber-100 uppercase tracking-wider transition-colors">
              Total Stock Value
            </span>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 group-hover:from-white/20 group-hover:to-white/10 text-white flex items-center justify-center shadow-xs shadow-amber-600/25 transition-all">
              <Package className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3.5">
            <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 group-hover:text-white tracking-tight tabular-nums transition-colors">
              {formatPKR(inventoryStats.purchaseVal)}
            </h3>
            <p className="mt-1.5 text-xs text-slate-500 group-hover:text-amber-100 tabular-nums transition-colors">
              Retail ·{' '}
              <span className="font-bold text-amber-800 group-hover:text-white">
                {formatPKR(inventoryStats.saleVal)}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Today's Earnings Breakdown: Medicine Sales vs Additional Charges by Category */}
      <div className="pro-card p-4 sm:p-5 rounded-2xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-slate-900 text-sm sm:text-base flex items-center gap-2">
              <Stethoscope className="w-4 h-4 sm:w-5 sm:h-5 text-[#0F766E]" />
              Today&apos;s Earnings &amp; Additional Charges Breakdown
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Separate reconciliation of medicine revenue and service charges for {todayStr} ({salesStats.todayBillsCount} completed bill{salesStats.todayBillsCount !== 1 ? 's' : ''})
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="text-xs font-bold text-[#0F766E] hover:text-teal-800 flex items-center gap-1 self-start sm:self-auto shrink-0"
          >
            Additional Charges Report <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* 4 Reconciled Totals */}
        <div className="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 min-w-0">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
              Today&apos;s Medicine Sales
            </span>
            <p className="text-base sm:text-xl font-black font-mono text-slate-900 mt-1 tabular-nums break-words">
              {formatPKR(salesStats.todayMedicineSales)}
            </p>
            <span className="text-[10px] text-slate-500 block mt-0.5 leading-snug">
              {salesStats.todayCashReturns > 0
                ? `Collected net after ${formatPKR(salesStats.todayCashReturns)} refund`
                : 'Collected POS medicines (excl. services)'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-teal-50/70 border border-teal-200/80 min-w-0">
            <span className="text-[10px] font-bold text-[#0F766E] uppercase tracking-wider block">
              Today&apos;s Additional Charges Total
            </span>
            <p className="text-base sm:text-xl font-black font-mono text-[#0F766E] mt-1 tabular-nums break-words">
              {formatPKR(salesStats.todayAdditionalChargesTotal)}
            </p>
            <span className="text-[10px] text-teal-700 block mt-0.5 leading-snug">
              {salesStats.todayAdditionalBreakdown.totalEntries} service charge{salesStats.todayAdditionalBreakdown.totalEntries !== 1 ? 's' : ''} collected today
              {salesStats.todayAdditionalBreakdown.totalUnpaidAdditionalCharges > 0.005 && (
                <span className="block text-amber-700 font-semibold">
                  +{formatPKR(salesStats.todayAdditionalBreakdown.totalUnpaidAdditionalCharges)} on unpaid credit
                </span>
              )}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 min-w-0">
            <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block">
              Today&apos;s Udhaar Collections
            </span>
            <p className="text-base sm:text-xl font-black font-mono text-emerald-700 mt-1 tabular-nums break-words">
              {formatPKR(salesStats.todayUdhaarCollected)}
            </p>
            <span className="text-[10px] text-emerald-700 block mt-0.5 leading-snug">
              {salesStats.todayUnpaidUdhaar > 0.01
                ? `Today unpaid due: ${formatPKR(salesStats.todayUnpaidUdhaar, false)}`
                : 'Customer Udhaar recovered today'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-gradient-to-r from-[#0B191E] to-[#114842] text-white border border-emerald-500/20 min-w-0">
            <span className="text-[10px] font-bold text-emerald-300 uppercase tracking-wider block">
              Today&apos;s Grand Total Earnings
            </span>
            <p className="text-base sm:text-xl font-black font-mono text-white mt-1 tabular-nums break-words">
              {formatPKR(salesStats.todaySales)}
            </p>
            <span className="text-[10px] text-emerald-200 block mt-0.5 leading-snug">Medicines + Services + Udhaar Collections</span>
          </div>
        </div>

        {/* Category-Wise Additional Charges Breakdown */}
        <div>
          <p className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-2">
            Today&apos;s Additional Charges by Category
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {salesStats.todayAdditionalBreakdown.categories.map(cat => (
              <div
                key={cat.name}
                className={`p-3 rounded-xl border transition-colors ${
                  cat.total > 0
                    ? 'bg-emerald-50/50 border-emerald-200/90'
                    : 'bg-slate-50/70 border-slate-200/70'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold text-slate-800 truncate" title={cat.name}>
                    {cat.name}
                  </span>
                  {!cat.isDefault && (
                    <span className="px-1.5 py-0.5 rounded bg-teal-100 text-[#0F766E] text-[9px] font-bold shrink-0">
                      Custom
                    </span>
                  )}
                </div>
                <p
                  className={`font-mono font-extrabold text-sm mt-1 tabular-nums ${
                    cat.total > 0 ? 'text-[#0F766E]' : 'text-slate-400'
                  }`}
                >
                  {formatPKR(cat.total)}
                </p>
                <span className="text-[10px] text-slate-500 block">
                  {cat.count} {cat.count === 1 ? 'bill' : 'bills'}
                </span>
                {cat.unpaid > 0.005 && (
                  <span className="block text-[10px] font-semibold text-amber-700 mt-0.5 tabular-nums">
                    +{formatPKR(cat.unpaid)} credit due
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Gross Profit from Sales Breakdown (Today / This Month / All Time) */}
      <div className="pro-card p-4 sm:p-5 rounded-2xl space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-slate-900 text-sm sm:text-base flex items-center gap-2">
              <Receipt className="w-4 h-4 sm:w-5 sm:h-5 text-[#0F766E]" />
              Gross Profit from Sales Breakdown
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              Medicine margin vs service charges &amp; cost reconciliation for {gpBreakdown.periodLabel} ({gpBreakdown.billsCount} completed bill{gpBreakdown.billsCount !== 1 ? 's' : ''})
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full md:w-auto">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200 w-full sm:w-auto">
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: 'yesterday', label: 'Yesterday' },
                  { id: '7d', label: '7 Days' },
                  { id: 'month', label: 'This Month' },
                  { id: 'all', label: 'All Time' },
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => selectGpPreset(opt.id)}
                  className={`flex-1 sm:flex-initial min-h-[34px] px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer text-center ${
                    gpPeriod === opt.id
                      ? 'bg-[#0F766E] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setGpModalTab('dates');
                setShowGpModal(true);
              }}
              className="w-full sm:w-auto min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold text-[#0F766E] flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              Date-Wise &amp; Item Breakdown <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 4 Reconciled Profit Blocks */}
        <div className="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 min-w-0">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
              Medicine Gross Profit ({gpBreakdown.medicineMarginPct}%)
            </span>
            <p
              className={`text-base sm:text-xl font-black font-mono mt-1 tabular-nums break-words ${
                gpBreakdown.medicineGrossProfit >= 0 ? 'text-slate-900' : 'text-rose-600'
              }`}
            >
              {formatPKR(gpBreakdown.medicineGrossProfit)}
            </p>
            <span className="text-[10px] text-slate-500 tabular-nums block mt-0.5 leading-snug">
              Rev {formatPKR(gpBreakdown.netMedicineCollected, false)} &minus; Cost {formatPKR(gpBreakdown.netMedicineCogs, false)}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-teal-50/70 border border-teal-200/80 min-w-0">
            <span className="text-[10px] font-bold text-[#0F766E] uppercase tracking-wider block">
              Service Charges Profit (100%)
            </span>
            <p className="text-base sm:text-xl font-black font-mono text-[#0F766E] mt-1 tabular-nums break-words">
              {formatPKR(gpBreakdown.serviceChargesProfit)}
            </p>
            <span className="text-[10px] text-teal-700 tabular-nums block mt-0.5 leading-snug">
              {gpBreakdown.serviceEntriesCount} clinical / service charge{gpBreakdown.serviceEntriesCount !== 1 ? 's' : ''} (Rs. 0 COGS)
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 min-w-0">
            <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block">
              Udhaar Recovery Profit
            </span>
            <p className="text-base sm:text-xl font-black font-mono text-emerald-700 mt-1 tabular-nums break-words">
              {formatPKR(gpBreakdown.udhaarRecoveryProfit)}
            </p>
            <span className="text-[10px] text-emerald-700 tabular-nums block mt-0.5 leading-snug">
              {gpBreakdown.udhaarCollected > 0
                ? `Collected ${formatPKR(gpBreakdown.udhaarCollected, false)} - COGS ${formatPKR(gpBreakdown.udhaarRecoveryCogs, false)}`
                : 'Realized margin on credit collections'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-gradient-to-r from-[#0B191E] to-[#114842] text-white border border-emerald-500/20 min-w-0">
            <span className="text-[10px] font-bold text-emerald-300 uppercase tracking-wider block">
              Total Gross Profit ({gpBreakdown.overallMarginPct}%)
            </span>
            <p className="text-base sm:text-xl font-black font-mono text-white mt-1 tabular-nums break-words">
              {formatPKR(gpBreakdown.totalGrossProfit)}
            </p>
            <span className="text-[10px] text-emerald-200 tabular-nums block mt-0.5 leading-snug">
              Sales {formatPKR(gpBreakdown.totalSales, false)} &minus; COGS {formatPKR(gpBreakdown.totalCogs, false)}
            </span>
          </div>
        </div>

        {/* Quick Invoice-Wise Profit Preview */}
        {gpBreakdown.invoiceRows.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70 text-center text-xs text-slate-500">
            No bills recorded for {gpBreakdown.periodLabel}.
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
              <p className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                Bills Contributing to {gpBreakdown.periodLabel} Gross Profit
              </p>
              <button
                type="button"
                onClick={() => {
                  setGpModalTab('dates');
                  setShowGpModal(true);
                }}
                className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer text-left sm:text-right"
              >
                Show date-wise summary, {gpBreakdown.invoiceRows.length} bill{gpBreakdown.invoiceRows.length !== 1 ? 's' : ''} &amp; medicines &rarr;
              </button>
            </div>

            {/* Mobile preview cards (<768px) */}
            <div className="md:hidden space-y-2">
              {gpBreakdown.invoiceRows.slice(0, 5).map(inv => (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => {
                    setExpandedGpSaleId(inv.id);
                    setGpModalTab('invoices');
                    setShowGpModal(true);
                  }}
                  className="w-full text-left p-3 rounded-xl bg-slate-50/90 border border-slate-200/80 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 font-mono truncate">
                      {inv.invoiceNumber} · <span className="font-sans font-semibold text-slate-700">{inv.customerName}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                      Paid {formatPKR(inv.collectedTotal, false)} &minus; Cost {formatPKR(inv.realizedCogs, false)}
                      {inv.chargesCollected > 0 ? ` · Svc ${formatPKR(inv.chargesCollected, false)}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-xs font-extrabold font-mono text-emerald-700">
                      +{formatPKR(inv.grossProfit)}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500">
                      {inv.marginPct}% margin
                    </div>
                  </div>
                </button>
              ))}
            </div>

            {/* Desktop preview table (>=768px) */}
            <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200/80">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[10px] font-bold uppercase tracking-wider">
                    <th className="py-2 px-3">Invoice #</th>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Customer</th>
                    <th className="py-2 px-3 text-right">Collected</th>
                    <th className="py-2 px-3 text-right">Medicine Rev</th>
                    <th className="py-2 px-3 text-right">Services</th>
                    <th className="py-2 px-3 text-right">Cost (COGS)</th>
                    <th className="py-2 px-3 text-right">Gross Profit</th>
                    <th className="py-2 px-3 text-right">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {gpBreakdown.invoiceRows.slice(0, 6).map(inv => (
                    <tr
                      key={inv.id}
                      onClick={() => {
                        setExpandedGpSaleId(inv.id);
                        setGpModalTab('invoices');
                        setShowGpModal(true);
                      }}
                      className="hover:bg-emerald-50/40 cursor-pointer transition-colors"
                    >
                      <td className="py-2 px-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">
                        {inv.date}
                      </td>
                      <td className="py-2 px-3 font-medium text-slate-800 max-w-[160px] truncate">
                        {inv.customerName}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatPKR(inv.collectedTotal)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {formatPKR(inv.medicineCollected)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-[#0F766E] tabular-nums whitespace-nowrap">
                        {inv.chargesCollected > 0 ? formatPKR(inv.chargesCollected) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {formatPKR(inv.realizedCogs)}
                      </td>
                      <td
                        className={`py-2 px-3 text-right font-mono font-extrabold tabular-nums whitespace-nowrap ${
                          inv.grossProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {formatPKR(inv.grossProfit)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-slate-700 tabular-nums whitespace-nowrap">
                        {inv.marginPct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Customer Credit, Partial Payment & Udhaar Summary (6 KPI Cards) */}
      <div className="pro-card p-4 sm:p-5 rounded-2xl space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-slate-900 text-sm sm:text-base flex items-center gap-2">
              <Wallet className="w-4 h-4 sm:w-5 sm:h-5 text-[#0F766E]" />
              Customer Udhaar, Credit &amp; Payment Collections
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Real-time outstanding receivables, cash/digital collections today &amp; credit bill status
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('customer-udhaar')}
            className="text-xs font-bold text-[#0F766E] hover:text-teal-800 flex items-center gap-1 self-start sm:self-auto shrink-0 cursor-pointer"
          >
            Open Customer Udhaar Management <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          {/* 1. Total Outstanding Amount */}
          <button
            type="button"
            onClick={() => onNavigate('customer-udhaar')}
            className="text-left p-3.5 rounded-xl bg-rose-50/70 hover:bg-rose-100/70 border border-rose-200/80 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-bold text-rose-700 uppercase tracking-wider">
                Total Outstanding Amount
              </span>
              <Wallet className="w-3.5 h-3.5 text-rose-600 shrink-0" />
            </div>
            <p className="text-base sm:text-lg font-black font-mono text-rose-700 mt-1.5 tabular-nums">
              {formatPKR(creditCollectionStats.totalOutstandingAmount)}
            </p>
            <span className="text-[10px] text-rose-600 block mt-0.5">
              Total customer udhaar due
            </span>
          </button>

          {/* 2. Total Customers with Outstanding Balance */}
          <button
            type="button"
            onClick={() => onNavigate('customer-udhaar')}
            className="text-left p-3.5 rounded-xl bg-amber-50/70 hover:bg-amber-100/70 border border-amber-200/80 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider">
                Customers with Due
              </span>
              <Users className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            </div>
            <p className="text-base sm:text-lg font-black font-mono text-amber-800 mt-1.5 tabular-nums">
              {creditCollectionStats.customersWithOutstandingCount}
            </p>
            <span className="text-[10px] text-amber-700 block mt-0.5">
              Accounts with outstanding balance
            </span>
          </button>

          {/* 3. Payments Received Today */}
          <button
            type="button"
            onClick={() => onNavigate('customer-udhaar')}
            className="text-left p-3.5 rounded-xl bg-emerald-50/70 hover:bg-emerald-100/70 border border-emerald-200/80 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">
                Payments Received Today
              </span>
              <Banknote className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            </div>
            <p className="text-base sm:text-lg font-black font-mono text-emerald-700 mt-1.5 tabular-nums">
              {formatPKR(creditCollectionStats.paymentsReceivedToday)}
            </p>
            <span className="text-[10px] text-emerald-700 block mt-0.5 tabular-nums">
              POS: {formatPKR(creditCollectionStats.posPaymentsToday, false)} · Udhaar: {formatPKR(creditCollectionStats.recoveryPaymentsToday, false)}
            </span>
          </button>

          {/* 4. Partial Paid Bills */}
          <button
            type="button"
            onClick={() => onNavigate('sales')}
            className="text-left p-3.5 rounded-xl bg-orange-50/70 hover:bg-orange-100/70 border border-orange-200/80 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-bold text-orange-800 uppercase tracking-wider">
                Partial Paid Bills
              </span>
              <Clock className="w-3.5 h-3.5 text-orange-600 shrink-0" />
            </div>
            <p className="text-base sm:text-lg font-black font-mono text-orange-700 mt-1.5 tabular-nums">
              {creditCollectionStats.partialPaidBillsCount}
            </p>
            <span className="text-[10px] text-orange-700 block mt-0.5">
              Bills with remaining balance
            </span>
          </button>

          {/* 5. Unpaid Bills */}
          <button
            type="button"
            onClick={() => onNavigate('sales')}
            className="text-left p-3.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/90 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">
                Unpaid Bills
              </span>
              <AlertOctagon className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            </div>
            <p className="text-base sm:text-lg font-black font-mono text-slate-900 mt-1.5 tabular-nums">
              {creditCollectionStats.unpaidBillsCount}
            </p>
            <span className="text-[10px] text-slate-500 block mt-0.5">
              Full credit invoices
            </span>
          </button>

          {/* 6. Total Credit Sales */}
          <button
            type="button"
            onClick={() => onNavigate('customer-udhaar')}
            className="text-left p-3.5 rounded-xl bg-teal-50/70 hover:bg-teal-100/70 border border-teal-200/80 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-bold text-[#0F766E] uppercase tracking-wider">
                Total Credit Sales
              </span>
              <CreditCard className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
            </div>
            <p className="text-base sm:text-lg font-black font-mono text-[#0F766E] mt-1.5 tabular-nums">
              {formatPKR(creditCollectionStats.totalCreditSalesAmount)}
            </p>
            <span className="text-[10px] text-teal-700 block mt-0.5">
              {creditCollectionStats.totalCreditSalesCount} credit/partial bill(s)
            </span>
          </button>
        </div>
      </div>

      {/* Standalone Supplier Invoices Analysis Card (Manual Bills Only) */}
      <div className="pro-card p-3.5 sm:p-5 rounded-2xl space-y-3.5 sm:space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-bold text-slate-900 text-sm sm:text-base flex items-center gap-2">
              <FileText className="w-4 h-4 sm:w-5 sm:h-5 text-sky-700 shrink-0" />
              <span className="leading-snug">Supplier Invoices Analysis (Manual Bills)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 leading-snug">
              Only bills you add manually — kept separate from medicines, stock, supplier balances &amp; P&amp;L
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('purchases')}
            className="text-xs font-bold text-[#0F766E] hover:text-teal-800 flex items-center gap-1 self-start sm:self-auto shrink-0 min-h-[36px] cursor-pointer"
          >
            Open Supplier Invoices <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
          <div className="p-3 sm:p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 min-w-0">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
              Total Invoice Bills
            </span>
            <p className="text-sm sm:text-xl font-black font-mono text-slate-900 mt-1 tabular-nums break-words">
              {formatPKR(supplierInvoiceStats.totalAmount)}
            </p>
            <span className="text-[10px] text-slate-500 block mt-0.5 tabular-nums">
              {supplierInvoiceStats.count} manual bill{supplierInvoiceStats.count !== 1 ? 's' : ''} added
            </span>
          </div>

          <div className="p-3 sm:p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 min-w-0">
            <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block">
              Total Paid
            </span>
            <p className="text-sm sm:text-xl font-black font-mono text-emerald-700 mt-1 tabular-nums break-words">
              {formatPKR(supplierInvoiceStats.totalPaid)}
            </p>
            <span className="text-[10px] text-emerald-700 block mt-0.5 tabular-nums">
              {supplierInvoiceStats.paidPct}% cleared · {supplierInvoiceStats.paidCount} paid
            </span>
          </div>

          <div className="p-3 sm:p-3.5 rounded-xl bg-rose-50/70 border border-rose-200/80 min-w-0">
            <span className="text-[10px] font-bold text-rose-700 uppercase tracking-wider block">
              Remaining Balance
            </span>
            <p className="text-sm sm:text-xl font-black font-mono text-rose-700 mt-1 tabular-nums break-words">
              {formatPKR(supplierInvoiceStats.totalBalance)}
            </p>
            <span className="text-[10px] text-rose-600 block mt-0.5 tabular-nums">
              {supplierInvoiceStats.partialCount} partial · {supplierInvoiceStats.pendingCount} pending
            </span>
          </div>

          <div className="p-3 sm:p-3.5 rounded-xl bg-sky-50/70 border border-sky-200/80 min-w-0">
            <span className="text-[10px] font-bold text-sky-800 uppercase tracking-wider block">
              This Month Bills
            </span>
            <p className="text-sm sm:text-xl font-black font-mono text-sky-800 mt-1 tabular-nums break-words">
              {formatPKR(supplierInvoiceStats.monthAmount)}
            </p>
            <span className="text-[10px] text-sky-700 block mt-0.5 tabular-nums break-words">
              Today · {formatPKR(supplierInvoiceStats.todayAmount)}
            </span>
          </div>
        </div>

        {supplierInvoiceStats.count > 0 ? (
          <div className="space-y-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">
                <span>Payment Progress</span>
                <span>
                  Paid {supplierInvoiceStats.paidPct}% · Due {100 - supplierInvoiceStats.paidPct}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-rose-100 overflow-hidden">
                <div
                  style={{ width: `${supplierInvoiceStats.paidPct}%` }}
                  className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {supplierInvoiceStats.recentBills.map(bill => {
                const bal = Number(bill.balanceAmount || 0);
                return (
                  <button
                    key={bill.id}
                    type="button"
                    onClick={() => onNavigate('purchases')}
                    className="w-full text-left p-3 rounded-xl bg-slate-50/90 hover:bg-slate-100/90 border border-slate-200/80 flex flex-col min-[380px]:flex-row min-[380px]:items-center justify-between gap-1.5 sm:gap-2 min-h-[56px] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">
                        {bill.supplierName || 'Vendor'}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono truncate mt-0.5">
                        {bill.invoiceNumber || bill.purchaseNumber} · {String(bill.purchaseDate || '').slice(0, 10)}
                      </div>
                    </div>
                    <div className="text-left min-[380px]:text-right shrink-0 tabular-nums">
                      <div className="text-xs font-extrabold font-mono text-slate-900">
                        {formatPKR(Number(bill.totalAmount || 0))}
                      </div>
                      <div
                        className={`text-[10px] font-semibold ${
                          bal <= 0.01 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {bal <= 0.01 ? 'Paid' : `Due ${formatPKR(bal, false)}`}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-slate-500">
            <span className="leading-snug">No manual supplier invoices recorded yet. Click to add your first cumulative bill.</span>
            <button
              type="button"
              onClick={() => onNavigate('purchases')}
              className="w-full sm:w-auto min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-teal-800 text-white font-bold text-xs shrink-0 cursor-pointer transition-colors"
            >
              Add Invoice Bill
            </button>
          </div>
        )}
      </div>

      {/* Row 2: Operational Quick-Access Tiles (8 Tiles) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="group p-3.5 rounded-2xl text-left min-h-[88px] border border-teal-200/80 bg-gradient-to-br from-white to-teal-50/50 hover:from-[#0F766E] hover:to-teal-600 hover:border-teal-500 shadow-2xs hover:shadow-lg hover:shadow-teal-600/20 hover:-translate-y-1 transition-all duration-200 cursor-pointer"
        >
          <div className="flex items-center justify-between text-teal-700 group-hover:text-white mb-2 transition-colors">
            <span className="text-xs font-bold">Medicines</span>
            <div className="w-7 h-7 rounded-lg bg-teal-100/80 group-hover:bg-white/20 text-teal-700 group-hover:text-white flex items-center justify-center transition-colors">
              <Pill className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-extrabold text-slate-900 group-hover:text-white tabular-nums transition-colors">
            {inventoryStats.totalMedicines}
          </div>
          <p className="text-[10px] text-slate-500 group-hover:text-teal-100 mt-0.5 transition-colors">
            Formulations
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="group p-3.5 rounded-2xl text-left min-h-[88px] border border-emerald-200/80 bg-gradient-to-br from-white to-emerald-50/50 hover:from-emerald-600 hover:to-teal-600 hover:border-emerald-500 shadow-2xs hover:shadow-lg hover:shadow-emerald-600/20 hover:-translate-y-1 transition-all duration-200 cursor-pointer"
        >
          <div className="flex items-center justify-between text-emerald-700 group-hover:text-white mb-2 transition-colors">
            <span className="text-xs font-bold">Stock Qty</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-100/80 group-hover:bg-white/20 text-emerald-700 group-hover:text-white flex items-center justify-center transition-colors">
              <Layers className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-extrabold text-slate-900 group-hover:text-white tabular-nums transition-colors">
            {inventoryStats.totalStockQty.toLocaleString()}
          </div>
          <p className="text-[10px] text-slate-500 group-hover:text-emerald-100 mt-0.5 transition-colors">
            Available units
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="group p-3.5 rounded-2xl text-left min-h-[88px] border border-amber-200/80 bg-gradient-to-br from-white to-amber-50/50 hover:from-amber-500 hover:to-orange-600 hover:border-amber-500 shadow-2xs hover:shadow-lg hover:shadow-amber-600/20 hover:-translate-y-1 transition-all duration-200 cursor-pointer"
        >
          <div className="flex items-center justify-between text-amber-600 group-hover:text-white mb-2 transition-colors">
            <span className="text-xs font-bold">Low Stock</span>
            <div className="w-7 h-7 rounded-lg bg-amber-100/80 group-hover:bg-white/20 text-amber-600 group-hover:text-white flex items-center justify-center transition-colors">
              <AlertTriangle className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-extrabold text-slate-900 group-hover:text-white tabular-nums transition-colors">
            {inventoryStats.lowStockCount}
          </div>
          <p className="text-[10px] text-slate-500 group-hover:text-amber-100 mt-0.5 transition-colors">
            Below alert level
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="group p-3.5 rounded-2xl text-left min-h-[88px] border border-orange-200/80 bg-gradient-to-br from-white to-orange-50/50 hover:from-orange-500 hover:to-red-600 hover:border-orange-500 shadow-2xs hover:shadow-lg hover:shadow-orange-600/20 hover:-translate-y-1 transition-all duration-200 cursor-pointer"
        >
          <div className="flex items-center justify-between text-orange-600 group-hover:text-white mb-2 transition-colors">
            <span className="text-xs font-bold">Near Expiry</span>
            <div className="w-7 h-7 rounded-lg bg-orange-100/80 group-hover:bg-white/20 text-orange-600 group-hover:text-white flex items-center justify-center transition-colors">
              <Clock className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-extrabold text-slate-900 group-hover:text-white tabular-nums transition-colors">
            {inventoryStats.nearExpiryCount}
          </div>
          <p className="text-[10px] text-slate-500 group-hover:text-orange-100 mt-0.5 transition-colors">
            Within {settings.expiryAlertDays}d
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="group p-3.5 rounded-2xl text-left min-h-[88px] border border-rose-200/80 bg-gradient-to-br from-white to-rose-50/50 hover:from-rose-600 hover:to-pink-700 hover:border-rose-500 shadow-2xs hover:shadow-lg hover:shadow-rose-600/20 hover:-translate-y-1 transition-all duration-200 cursor-pointer"
        >
          <div className="flex items-center justify-between text-rose-700 group-hover:text-white mb-2 transition-colors">
            <span className="text-xs font-bold">Expired</span>
            <div className="w-7 h-7 rounded-lg bg-rose-100/80 group-hover:bg-white/20 text-rose-700 group-hover:text-white flex items-center justify-center transition-colors">
              <AlertOctagon className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-extrabold text-rose-700 group-hover:text-white tabular-nums transition-colors">
            {inventoryStats.expiredCount}
          </div>
          <p className="text-[10px] text-slate-500 group-hover:text-rose-100 mt-0.5 transition-colors">
            Locked batches
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('customers')}
          className="group p-3.5 rounded-2xl text-left min-h-[88px] border border-cyan-200/80 bg-gradient-to-br from-white to-cyan-50/50 hover:from-cyan-600 hover:to-teal-700 hover:border-cyan-500 shadow-2xs hover:shadow-lg hover:shadow-cyan-600/20 hover:-translate-y-1 transition-all duration-200 cursor-pointer"
        >
          <div className="flex items-center justify-between text-teal-700 group-hover:text-white mb-2 transition-colors">
            <span className="text-xs font-bold">Customers</span>
            <div className="w-7 h-7 rounded-lg bg-cyan-100/80 group-hover:bg-white/20 text-teal-700 group-hover:text-white flex items-center justify-center transition-colors">
              <Users className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-extrabold text-slate-900 group-hover:text-white tabular-nums transition-colors">
            {customers.length}
          </div>
          <p className="text-[10px] text-slate-500 group-hover:text-cyan-100 mt-0.5 transition-colors">
            Registered
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('suppliers')}
          className="group p-3.5 rounded-2xl text-left min-h-[88px] border border-sky-200/80 bg-gradient-to-br from-white to-sky-50/50 hover:from-sky-600 hover:to-blue-700 hover:border-sky-500 shadow-2xs hover:shadow-lg hover:shadow-sky-600/20 hover:-translate-y-1 transition-all duration-200 cursor-pointer"
        >
          <div className="flex items-center justify-between text-sky-700 group-hover:text-white mb-2 transition-colors">
            <span className="text-xs font-bold">Suppliers</span>
            <div className="w-7 h-7 rounded-lg bg-sky-100/80 group-hover:bg-white/20 text-sky-700 group-hover:text-white flex items-center justify-center transition-colors">
              <Building2 className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-extrabold text-slate-900 group-hover:text-white tabular-nums transition-colors">
            {suppliers.length}
          </div>
          <p className="text-[10px] text-slate-500 group-hover:text-sky-100 mt-0.5 transition-colors">
            Pharma vendors
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('staff')}
          className="group p-3.5 rounded-2xl text-left min-h-[88px] border border-indigo-200/80 bg-gradient-to-br from-white to-indigo-50/50 hover:from-indigo-600 hover:to-violet-700 hover:border-indigo-500 shadow-2xs hover:shadow-lg hover:shadow-indigo-600/20 hover:-translate-y-1 transition-all duration-200 cursor-pointer"
        >
          <div className="flex items-center justify-between text-indigo-700 group-hover:text-white mb-2 transition-colors">
            <span className="text-xs font-bold">Staff</span>
            <div className="w-7 h-7 rounded-lg bg-indigo-100/80 group-hover:bg-white/20 text-indigo-700 group-hover:text-white flex items-center justify-center transition-colors">
              <Users className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-xl font-extrabold text-slate-900 group-hover:text-white tabular-nums transition-colors">
            {staffMembers.length}
          </div>
          <p className="text-[10px] text-slate-500 group-hover:text-indigo-100 mt-0.5 transition-colors">
            Store accounts
          </p>
        </button>
      </div>

      {/* Row 3: Interactive Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
        {/* Sales & Purchases Weekly Trend Chart */}
        <div className="lg:col-span-2 pro-card p-4 sm:p-5 rounded-2xl flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="font-bold text-slate-900 text-sm sm:text-base flex items-center gap-2">
                <BarChart3 className="w-4 h-4 sm:w-5 sm:h-5 text-teal-700" />
                Sales &amp; Purchases Trend (Last 7 Days)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Daily turnover vs vendor stock purchases ({settings.currency})
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5 text-slate-700 font-medium">
                <span className="w-2.5 h-2.5 rounded-xs bg-teal-600" /> Sales
              </span>
              <span className="flex items-center gap-1.5 text-slate-700 font-medium">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-300" /> Purchases
              </span>
            </div>
          </div>

          <div className="h-56 sm:h-64 flex items-end gap-1.5 sm:gap-4 pt-6 pb-2 px-1 sm:px-2 border-b border-slate-100">
            {last7DaysTrend.map((d, index) => {
              const salesHeight = maxTrendVal > 0 ? (d.sales / maxTrendVal) * 165 : 0;
              const purchHeight = maxTrendVal > 0 ? (d.purchases / maxTrendVal) * 165 : 0;

              return (
                <div key={index} className="flex-1 flex flex-col items-center gap-1 h-full justify-end group min-w-0">
                  <div className="flex items-end gap-1 w-full justify-center">
                    <div
                      style={{ height: `${Math.max(salesHeight, 6)}px` }}
                      className="w-1/2 max-w-[18px] rounded-t-md bg-teal-600 group-hover:bg-emerald-500 transition-all relative flex justify-center"
                      title={`Sales: Rs. ${d.sales.toLocaleString()}`}
                    >
                      {d.sales > 0 && (
                        <div className="opacity-0 group-hover:opacity-100 absolute -top-8 px-1.5 py-0.5 rounded bg-[#0B191E] text-white text-[10px] whitespace-nowrap z-10 transition-opacity font-mono">
                          Rs. {d.sales.toLocaleString()}
                        </div>
                      )}
                    </div>

                    <div
                      style={{ height: `${Math.max(purchHeight, 6)}px` }}
                      className="w-1/2 max-w-[18px] rounded-t-md bg-slate-300 group-hover:bg-slate-400 transition-all relative flex justify-center"
                      title={`Purchases: Rs. ${d.purchases.toLocaleString()}`}
                    >
                      {d.purchases > 0 && (
                        <div className="opacity-0 group-hover:opacity-100 absolute -top-8 px-1.5 py-0.5 rounded bg-[#0B191E] text-white text-[10px] whitespace-nowrap z-10 transition-opacity font-mono">
                          Rs. {d.purchases.toLocaleString()}
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 mt-1.5 truncate max-w-full">
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="mt-3.5 pt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="tabular-nums">Peak Volume · {formatPKR(maxTrendVal)}</span>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-teal-700 hover:text-teal-800 font-bold flex items-center gap-1"
            >
              Detailed Report <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Best-Selling Medicines */}
        <div className="pro-card p-4 sm:p-5 rounded-2xl flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-bold text-slate-900 text-sm sm:text-base flex items-center gap-2">
                <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-600" />
                Best-Selling Items
              </h3>
              <span className="text-[11px] text-slate-400 font-semibold">Volume</span>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Highest turnover formulations at counter
            </p>

            <div className="space-y-3">
              {topSellingMedicines.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-8">No sales recorded yet</p>
              ) : (
                topSellingMedicines.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 h-6 rounded-lg bg-slate-100 text-slate-700 font-bold text-[11px] flex items-center justify-center shrink-0 tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="font-semibold text-slate-800 truncate">
                        {item.name}
                      </span>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="font-bold text-slate-900 block">
                        {item.quantity} sold
                      </span>
                      <span className="text-[10px] text-emerald-700 font-mono">
                        {formatPKR(item.revenue)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="w-full py-1.5 text-center text-xs font-bold text-teal-700 hover:text-teal-800"
            >
              Analyze All Formulations &rarr;
            </button>
          </div>
        </div>
      </div>

      {/* Row 4: Category Distribution & Staff Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        <div className="pro-card p-4 sm:p-5 rounded-2xl">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-bold text-slate-900 text-sm sm:text-base flex items-center gap-2">
                <PieIcon className="w-4 h-4 sm:w-5 sm:h-5 text-teal-700" />
                Category Stock Distribution
              </h3>
              <p className="text-xs text-slate-500">Inventory valuation by category</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs text-teal-700 font-bold hover:underline shrink-0"
            >
              Catalog
            </button>
          </div>

          <div className="space-y-3">
            {categoryDistribution.map((cat, idx) => {
              const totalVal = inventoryStats.saleVal || 1;
              const percent = Math.min(100, Math.round((cat.value / totalVal) * 100));

              return (
                <div key={idx} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800 truncate">{cat.name}</span>
                    <span className="text-slate-500 shrink-0 tabular-nums font-mono text-[11px]">
                      {cat.count} units · {formatPKR(cat.value)}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden flex">
                    <div
                      style={{ width: `${percent}%` }}
                      className={`h-full rounded-full ${
                        idx === 0
                          ? 'bg-emerald-500'
                          : idx === 1
                          ? 'bg-teal-600'
                          : idx === 2
                          ? 'bg-sky-500'
                          : idx === 3
                          ? 'bg-amber-500'
                          : 'bg-slate-500'
                      }`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="pro-card p-4 sm:p-5 rounded-2xl">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-bold text-slate-900 text-sm sm:text-base flex items-center gap-2">
                <Users className="w-4 h-4 sm:w-5 sm:h-5 text-teal-700" />
                Staff Sales Performance
              </h3>
              <p className="text-xs text-slate-500">Revenue by dispensers &amp; cashiers</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('staff')}
              className="text-xs text-teal-700 font-bold hover:underline shrink-0"
            >
              Staff Portal
            </button>
          </div>

          <div className="space-y-2.5">
            {staffPerformance.map((staff, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/70 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#0B191E] text-emerald-300 font-bold text-xs flex items-center justify-center shrink-0">
                    {(staff.name || 'S').charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs font-bold text-slate-900 truncate">{staff.name || 'Staff'}</h4>
                    <p className="text-[11px] text-slate-500">{staff.count} transactions</p>
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div className="text-sm font-extrabold text-slate-900 font-mono">
                    {formatPKR(staff.totalSales)}
                  </div>
                  <span className="text-[10px] text-emerald-700 font-semibold">Recorded</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Row 5: Live Activity & Audit Trail */}
      <div className="pro-card p-4 sm:p-5 rounded-2xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="font-bold text-slate-900 text-sm sm:text-base flex items-center gap-2">
              <Layers className="w-4 h-4 sm:w-5 sm:h-5 text-slate-700" />
              Live Activity &amp; Audit Log
            </h3>
            <p className="text-xs text-slate-500">
              Traceable record of sales, purchases, adjustments &amp; logins
            </p>
          </div>
          <span className="text-xs font-semibold text-emerald-700">Real-time Database Sync</span>
        </div>

        {/* Mobile Audit Cards (<768px) */}
        <div className="md:hidden space-y-2.5">
          {(auditLogs || []).slice(0, 6).map(log => {
            const actionStr = String(log?.action || 'ACTIVITY');
            return (
              <div
                key={log.id}
                className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/70 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                      actionStr.includes('SALE')
                        ? 'bg-emerald-100 text-emerald-800'
                        : actionStr.includes('PURCHASE')
                        ? 'bg-sky-100 text-sky-800'
                        : actionStr.includes('ADJUST')
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-200 text-slate-800'
                    }`}
                  >
                    {actionStr}
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">{log.timestamp || ''}</span>
                </div>
                <p className="text-slate-700 leading-snug">{log.description || ''}</p>
                <p className="text-[11px] font-semibold text-slate-500">
                  By {log.userName || 'System'}
                </p>
              </div>
            );
          })}
        </div>

        {/* Desktop Table (>=768px) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold uppercase text-[10px] tracking-wider">
                <th className="py-2.5 px-3">Timestamp</th>
                <th className="py-2.5 px-3">Action Type</th>
                <th className="py-2.5 px-3">User</th>
                <th className="py-2.5 px-3">Description &amp; Impact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(auditLogs || []).slice(0, 6).map(log => {
                const actionStr = String(log?.action || 'ACTIVITY');
                return (
                  <tr key={log.id} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-3 whitespace-nowrap text-slate-500 font-mono text-[11px]">
                      {log.timestamp || ''}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          actionStr.includes('SALE')
                            ? 'bg-emerald-100 text-emerald-800'
                            : actionStr.includes('PURCHASE')
                            ? 'bg-sky-100 text-sky-800'
                            : actionStr.includes('ADJUST')
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-800'
                        }`}
                      >
                        {actionStr}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-semibold text-slate-800">
                      {log.userName || 'System'}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">
                      {log.description || ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Gross Profit from Sales Details Modal */}
      {showGpModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowGpModal(false)}
        >
          <div
            className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[94dvh] sm:max-h-[92vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-3.5 py-3 sm:px-6 sm:py-4 border-b border-slate-200 bg-slate-50/80 flex items-start justify-between gap-2.5 shrink-0">
              <div className="min-w-0 flex-1">
                <h3 className="text-sm sm:text-lg font-extrabold text-slate-900 flex items-center gap-2 leading-snug">
                  <Receipt className="w-4 h-4 sm:w-5 sm:h-5 text-[#0F766E] shrink-0" />
                  <span>Gross Profit from Sales — Detailed Breakdown</span>
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 tabular-nums leading-relaxed">
                  {gpBreakdown.periodLabel} · {gpBreakdown.dateRows.length} active day{gpBreakdown.dateRows.length !== 1 ? 's' : ''} · Sales {formatPKR(gpBreakdown.totalSales)} &minus; COGS {formatPKR(gpBreakdown.totalCogs)} ={' '}
                  <span className="font-bold text-emerald-700">{formatPKR(gpBreakdown.totalGrossProfit)}</span> ({gpBreakdown.overallMarginPct}% margin)
                </p>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const fileTag = gpPeriod === 'custom' ? `${gpFromDate || 'start'}_to_${gpToDate || 'end'}` : `${gpPeriod}-${todayStr}`;
                    if (gpModalTab === 'dates') {
                      exportToCSV(
                        `gross-profit-by-date-${fileTag}`,
                        gpBreakdown.dateRows.map(d => ({
                          Date: d.date,
                          Bills: d.billsCount,
                          ReturnedBills: d.returnedBillsCount,
                          MedicineNet: d.netMedicineRevenue,
                          MedicineProfit: d.medicineProfit,
                          ServiceCharges: d.serviceCharges,
                          UdhaarCollected: d.udhaarCollected,
                          UdhaarRecoveryProfit: d.udhaarRecoveryProfit,
                          CashRefunds: d.cashRefunds,
                          NetSales: d.netSales,
                          CostCOGS: d.cogs,
                          GrossProfit: d.grossProfit,
                          MarginPercent: `${d.marginPct}%`,
                        }))
                      );
                    } else if (gpModalTab === 'invoices') {
                      exportToCSV(
                        `gross-profit-invoices-${fileTag}`,
                        gpBreakdown.invoiceRows.map(r => ({
                          Invoice: r.invoiceNumber,
                          Date: r.date,
                          Customer: r.customerName,
                          PaymentStatus: r.paymentStatus,
                          Status: r.status,
                          CollectedTotal: r.collectedTotal,
                          MedicineRevenue: r.medicineCollected,
                          ServiceCharges: r.chargesCollected,
                          RefundedAmount: r.refundedAmount,
                          CostCOGS: r.realizedCogs,
                          GrossProfit: r.grossProfit,
                          MarginPercent: `${r.marginPct}%`,
                        }))
                      );
                    } else {
                      exportToCSV(
                        `gross-profit-items-${fileTag}`,
                        gpBreakdown.itemRows.map(it => ({
                          MedicineName: it.medicineName,
                          GenericName: it.genericName || '—',
                          Category: it.category,
                          UnitsSold: it.unitsSold,
                          CollectedRevenue: it.collectedRevenue,
                          RealizedCostCOGS: it.realizedCost,
                          GrossProfit: it.grossProfit,
                          MarginPercent: `${it.marginPct}%`,
                        }))
                      );
                    }
                  }}
                  className="min-h-[38px] px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                  title="Export CSV"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden xs:inline">Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowGpModal(false)}
                  aria-label="Close Gross Profit Details"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-slate-200/70 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Period + Date Range + View Switcher + Search */}
            <div className="px-3.5 sm:px-6 py-2.5 sm:py-3 border-b border-slate-100 space-y-2.5 bg-white shrink-0">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200 w-full lg:w-auto">
                  {(
                    [
                      { id: 'today', label: 'Today' },
                      { id: 'yesterday', label: 'Yesterday' },
                      { id: '7d', label: 'Last 7 Days' },
                      { id: 'month', label: 'This Month' },
                      { id: 'all', label: 'All Time' },
                    ] as const
                  ).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => selectGpPreset(opt.id)}
                      className={`flex-1 sm:flex-initial min-h-[34px] px-2.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap cursor-pointer text-center ${
                        gpPeriod === opt.id
                          ? 'bg-[#0F766E] text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* Custom Date / Range Pickers */}
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 min-w-0 min-h-[38px]">
                    <Calendar className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                    <span className="text-[11px] font-bold text-slate-500 shrink-0">From</span>
                    <input
                      type="date"
                      aria-label="From Date"
                      value={gpFromDate}
                      max={gpToDate || undefined}
                      onChange={e => {
                        const val = e.target.value;
                        setGpFromDate(val);
                        setGpPeriod('custom');
                      }}
                      className="w-full min-w-0 text-[11px] sm:text-xs font-mono font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 min-w-0 min-h-[38px]">
                    <Calendar className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                    <span className="text-[11px] font-bold text-slate-500 shrink-0">To</span>
                    <input
                      type="date"
                      aria-label="To Date"
                      value={gpToDate}
                      min={gpFromDate || undefined}
                      onChange={e => {
                        const val = e.target.value;
                        setGpToDate(val);
                        setGpPeriod('custom');
                      }}
                      className="w-full min-w-0 text-[11px] sm:text-xs font-mono font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
                    />
                  </div>

                  {gpPeriod !== 'all' && (
                    <button
                      type="button"
                      onClick={() => selectGpPreset('all')}
                      title="Show all dates"
                      className="col-span-2 sm:col-span-1 min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-600 flex items-center justify-center gap-1 cursor-pointer transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" />
                      All Dates
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setGpModalTab('dates')}
                    className={`min-h-[36px] px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap cursor-pointer text-center truncate ${
                      gpModalTab === 'dates'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    By Date ({gpBreakdown.dateRows.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGpModalTab('invoices')}
                    className={`min-h-[36px] px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap cursor-pointer text-center truncate ${
                      gpModalTab === 'invoices'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    By Invoice ({gpBreakdown.invoiceRows.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGpModalTab('items')}
                    className={`min-h-[36px] px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap cursor-pointer text-center truncate ${
                      gpModalTab === 'items'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    By Medicine ({gpBreakdown.itemRows.length})
                  </button>
                </div>

                <div className="flex flex-col xs:flex-row sm:items-center gap-2 w-full sm:w-auto">
                  {gpModalTab === 'dates' && (
                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 min-h-[38px]">
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <select
                        aria-label="Sort daily summary"
                        value={gpDateSort}
                        onChange={e => setGpDateSort(e.target.value as typeof gpDateSort)}
                        className="w-full xs:w-auto text-xs font-bold text-slate-700 bg-transparent focus:outline-none cursor-pointer"
                      >
                        <option value="date_desc">Newest Date</option>
                        <option value="date_asc">Oldest Date</option>
                        <option value="profit_desc">Highest Profit</option>
                        <option value="sales_desc">Highest Sales</option>
                        <option value="margin_desc">Highest Margin %</option>
                      </select>
                    </div>
                  )}

                  <div className="relative flex-1 sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={gpSearch}
                      onChange={e => setGpSearch(e.target.value)}
                      placeholder={
                        gpModalTab === 'dates'
                          ? 'Search date (e.g. 2026-12-13)...'
                          : gpModalTab === 'invoices'
                          ? 'Search invoice, customer, date, item...'
                          : 'Search medicine or generic...'
                      }
                      className="w-full min-h-[38px] pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Summary Strip */}
            <div className="px-3.5 sm:px-6 py-2.5 bg-slate-50/70 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums shrink-0">
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-slate-500 uppercase block">Medicine Profit</span>
                <span className="font-mono font-extrabold text-slate-900 break-words">{formatPKR(gpBreakdown.medicineGrossProfit)}</span>
                <span className="text-[10px] text-slate-500 ml-1">({gpBreakdown.medicineMarginPct}%)</span>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-[#0F766E] uppercase block">Service Charges</span>
                <span className="font-mono font-extrabold text-[#0F766E] break-words">{formatPKR(gpBreakdown.serviceChargesProfit)}</span>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-emerald-700 uppercase block">Udhaar Recovery Profit</span>
                <span className="font-mono font-extrabold text-emerald-700 break-words">{formatPKR(gpBreakdown.udhaarRecoveryProfit)}</span>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-slate-600 uppercase block">Total Gross Profit</span>
                <span className="font-mono font-extrabold text-emerald-700 break-words">{formatPKR(gpBreakdown.totalGrossProfit)}</span>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-3.5 sm:p-6">
              {gpModalTab === 'dates' ? (
                (() => {
                  const q = gpSearch.trim().toLowerCase();
                  const formatWeekday = (dt: string) => {
                    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) return '';
                    const [yy, mm, dd] = dt.split('-').map(Number);
                    return new Date(Date.UTC(yy, mm - 1, dd)).toLocaleDateString('en-US', {
                      weekday: 'short',
                      timeZone: 'UTC',
                    });
                  };

                  const filteredDates = gpBreakdown.dateRows
                    .filter(d => {
                      if (!q) return true;
                      const wd = formatWeekday(d.date).toLowerCase();
                      return d.date.toLowerCase().includes(q) || wd.includes(q);
                    })
                    .sort((a, b) => {
                      if (gpDateSort === 'date_asc') return a.date.localeCompare(b.date);
                      if (gpDateSort === 'profit_desc') return b.grossProfit - a.grossProfit || b.date.localeCompare(a.date);
                      if (gpDateSort === 'sales_desc') return b.netSales - a.netSales || b.date.localeCompare(a.date);
                      if (gpDateSort === 'margin_desc') return b.marginPct - a.marginPct || b.grossProfit - a.grossProfit;
                      return b.date.localeCompare(a.date);
                    });

                  if (filteredDates.length === 0) {
                    return (
                      <div className="py-10 text-center space-y-2">
                        <p className="text-xs font-semibold text-slate-500">
                          No sales, returns, or Udhaar collections recorded for {gpBreakdown.periodLabel}.
                        </p>
                        {gpPeriod !== 'all' && (
                          <button
                            type="button"
                            onClick={() => selectGpPreset('all')}
                            className="px-3.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold text-[#0F766E] cursor-pointer"
                          >
                            View All Active Dates
                          </button>
                        )}
                      </div>
                    );
                  }

                  const bestDay = gpBreakdown.dateRows.reduce(
                    (best, cur) => (cur.grossProfit > best.grossProfit ? cur : best),
                    gpBreakdown.dateRows[0]
                  );
                  const avgDailyProfit =
                    gpBreakdown.dateRows.length > 0
                      ? gpBreakdown.totalGrossProfit / gpBreakdown.dateRows.length
                      : 0;

                  const drillIntoDate = (dt: string) => {
                    setGpFromDate(dt);
                    setGpToDate(dt);
                    setGpPeriod('custom');
                    setGpSearch('');
                    setGpModalTab('invoices');
                  };

                  return (
                    <div className="space-y-4">
                      {/* Daily Insights Highlights */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
                          <div>
                            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                              Active Business Days
                            </span>
                            <span className="text-sm font-black font-mono text-slate-900 tabular-nums">
                              {gpBreakdown.dateRows.length} Day{gpBreakdown.dateRows.length !== 1 ? 's' : ''}
                            </span>
                          </div>
                          <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                            {gpBreakdown.billsCount} bill{gpBreakdown.billsCount !== 1 ? 's' : ''}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => drillIntoDate(bestDay.date)}
                          className="p-3 rounded-xl bg-emerald-50/70 hover:bg-emerald-100/70 border border-emerald-200/80 text-left flex items-center justify-between cursor-pointer transition-colors"
                        >
                          <div>
                            <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block">
                              Best Profit Day
                            </span>
                            <span className="text-sm font-black font-mono text-emerald-700 tabular-nums">
                              {formatPKR(bestDay.grossProfit)}
                            </span>
                          </div>
                          <span className="text-[11px] font-mono font-bold text-emerald-800">
                            {bestDay.date} &rarr;
                          </span>
                        </button>

                        <div className="p-3 rounded-xl bg-teal-50/60 border border-teal-200/80 flex items-center justify-between">
                          <div>
                            <span className="text-[10px] font-bold text-[#0F766E] uppercase tracking-wider block">
                              Avg Daily Gross Profit
                            </span>
                            <span className="text-sm font-black font-mono text-[#0F766E] tabular-nums">
                              {formatPKR(avgDailyProfit)}
                            </span>
                          </div>
                          <span className="text-[11px] font-bold text-teal-700 tabular-nums">
                            {gpBreakdown.overallMarginPct}% avg margin
                          </span>
                        </div>
                      </div>

                      {/* Mobile Date Cards (<768px) */}
                      <div className="md:hidden space-y-2.5">
                        {filteredDates.map(row => {
                          const wd = formatWeekday(row.date);
                          const isTodayRow = row.date === todayStr;
                          const isYesterdayRow = row.date === yesterdayStr;
                          return (
                            <button
                              key={row.date}
                              type="button"
                              onClick={() => drillIntoDate(row.date)}
                              className="w-full text-left p-3.5 rounded-xl border border-slate-200 bg-white hover:bg-emerald-50/30 space-y-2 cursor-pointer transition-colors"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-extrabold text-sm text-slate-900">
                                    {row.date}
                                  </span>
                                  {wd && (
                                    <span className="text-[11px] font-semibold text-slate-500">
                                      {wd}
                                    </span>
                                  )}
                                  {isTodayRow && (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                      Today
                                    </span>
                                  )}
                                  {isYesterdayRow && (
                                    <span className="px-1.5 py-0.5 rounded bg-teal-100 text-[#0F766E] text-[10px] font-bold">
                                      Yesterday
                                    </span>
                                  )}
                                </div>
                                <span className="text-xs font-bold text-[#0F766E]">
                                  {row.billsCount} bill{row.billsCount !== 1 ? 's' : ''} &rarr;
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs tabular-nums">
                                <span className="text-slate-600">
                                  Sales <strong className="font-mono text-slate-900">{formatPKR(row.netSales, false)}</strong> &minus; COGS{' '}
                                  <strong className="font-mono text-slate-700">{formatPKR(row.cogs, false)}</strong>
                                </span>
                                <span
                                  className={`font-mono font-extrabold ${
                                    row.grossProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                                  }`}
                                >
                                  {row.grossProfit >= 0 ? '+' : ''}
                                  {formatPKR(row.grossProfit)} ({row.marginPct}%)
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500 tabular-nums">
                                <span>Med Net: {formatPKR(row.netMedicineRevenue, false)}</span>
                                {row.serviceCharges > 0 && (
                                  <span className="text-[#0F766E] font-semibold">
                                    Services: {formatPKR(row.serviceCharges, false)}
                                  </span>
                                )}
                                {row.udhaarCollected > 0 && (
                                  <span className="text-emerald-700 font-semibold">
                                    Udhaar: {formatPKR(row.udhaarCollected, false)}
                                  </span>
                                )}
                                {row.cashRefunds > 0 && (
                                  <span className="text-rose-600 font-semibold">
                                    Refunds: -{formatPKR(row.cashRefunds, false)}
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {/* Desktop Date-Wise Summary Table (>=768px) */}
                      <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[10px] font-bold uppercase tracking-wider">
                              <th className="py-2.5 px-3">Date</th>
                              <th className="py-2.5 px-2.5 text-center">Bills</th>
                              <th className="py-2.5 px-3 text-right">Medicine Net</th>
                              <th className="py-2.5 px-3 text-right">Services</th>
                              <th className="py-2.5 px-3 text-right">Udhaar Rec.</th>
                              <th className="py-2.5 px-3 text-right">Net Sales</th>
                              <th className="py-2.5 px-3 text-right">Cost (COGS)</th>
                              <th className="py-2.5 px-3 text-right">Gross Profit</th>
                              <th className="py-2.5 px-2.5 text-right">Margin</th>
                              <th className="py-2.5 px-3 text-right">Drill-Down</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredDates.map(row => {
                              const wd = formatWeekday(row.date);
                              const isTodayRow = row.date === todayStr;
                              const isYesterdayRow = row.date === yesterdayStr;
                              return (
                                <tr
                                  key={row.date}
                                  onClick={() => drillIntoDate(row.date)}
                                  className="hover:bg-emerald-50/40 cursor-pointer transition-colors"
                                >
                                  <td className="py-2.5 px-3 whitespace-nowrap">
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono font-bold text-slate-900">
                                        {row.date}
                                      </span>
                                      {wd && (
                                        <span className="text-[11px] text-slate-500">{wd}</span>
                                      )}
                                      {isTodayRow && (
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold">
                                          Today
                                        </span>
                                      )}
                                      {isYesterdayRow && (
                                        <span className="px-1.5 py-0.5 rounded bg-teal-100 text-[#0F766E] text-[9px] font-bold">
                                          Yesterday
                                        </span>
                                      )}
                                    </div>
                                    {row.cashRefunds > 0 && (
                                      <div className="text-[10px] text-rose-600 font-semibold tabular-nums mt-0.5">
                                        Cash refund: -{formatPKR(row.cashRefunds, false)}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                    <span className="font-bold">{row.billsCount}</span>
                                    {row.returnedBillsCount > 0 && (
                                      <span className="ml-1 text-[10px] text-rose-600 font-semibold">
                                        ({row.returnedBillsCount} ret)
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                    {formatPKR(row.netMedicineRevenue)}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#0F766E] whitespace-nowrap">
                                    {row.serviceCharges > 0 ? formatPKR(row.serviceCharges) : '—'}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                                    {row.udhaarCollected > 0 ? formatPKR(row.udhaarCollected) : '—'}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                                    {formatPKR(row.netSales)}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                    {formatPKR(row.cogs)}
                                  </td>
                                  <td
                                    className={`py-2.5 px-3 text-right font-mono font-extrabold tabular-nums whitespace-nowrap ${
                                      row.grossProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                                    }`}
                                  >
                                    {formatPKR(row.grossProfit)}
                                  </td>
                                  <td className="py-2.5 px-2.5 text-right font-mono font-bold tabular-nums text-slate-700 whitespace-nowrap">
                                    {row.marginPct}%
                                  </td>
                                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                    <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#0F766E]">
                                      Bills <ChevronRight className="w-3.5 h-3.5" />
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr className="bg-slate-900 text-white font-mono text-xs font-extrabold tabular-nums">
                              <td className="py-2.5 px-3 font-sans">
                                TOTAL ({filteredDates.length} day{filteredDates.length !== 1 ? 's' : ''})
                              </td>
                              <td className="py-2.5 px-2.5 text-center">
                                {filteredDates.reduce((s, r) => s + r.billsCount, 0)}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                {formatPKR(filteredDates.reduce((s, r) => s + r.netMedicineRevenue, 0))}
                              </td>
                              <td className="py-2.5 px-3 text-right text-teal-300 whitespace-nowrap">
                                {formatPKR(filteredDates.reduce((s, r) => s + r.serviceCharges, 0))}
                              </td>
                              <td className="py-2.5 px-3 text-right text-emerald-300 whitespace-nowrap">
                                {formatPKR(filteredDates.reduce((s, r) => s + r.udhaarCollected, 0))}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                {formatPKR(filteredDates.reduce((s, r) => s + r.netSales, 0))}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-300 whitespace-nowrap">
                                {formatPKR(filteredDates.reduce((s, r) => s + r.cogs, 0))}
                              </td>
                              <td className="py-2.5 px-3 text-right text-emerald-300 whitespace-nowrap">
                                {formatPKR(filteredDates.reduce((s, r) => s + r.grossProfit, 0))}
                              </td>
                              <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                                {(() => {
                                  const totS = filteredDates.reduce((s, r) => s + r.netSales, 0);
                                  const totP = filteredDates.reduce((s, r) => s + r.grossProfit, 0);
                                  return totS > 0 ? `${((totP / totS) * 100).toFixed(1)}%` : '0%';
                                })()}
                              </td>
                              <td className="py-2.5 px-3" />
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                  );
                })()
              ) : gpModalTab === 'invoices' ? (
                (() => {
                  const q = gpSearch.trim().toLowerCase();
                  const filteredInvoices = gpBreakdown.invoiceRows.filter(inv => {
                    if (!q) return true;
                    return (
                      inv.invoiceNumber.toLowerCase().includes(q) ||
                      inv.customerName.toLowerCase().includes(q) ||
                      inv.date.toLowerCase().includes(q) ||
                      inv.items.some(
                        it =>
                          it.medicineName.toLowerCase().includes(q) ||
                          it.genericName.toLowerCase().includes(q)
                      )
                    );
                  });

                  if (filteredInvoices.length === 0) {
                    return (
                      <div className="py-10 text-center space-y-2">
                        <p className="text-xs text-slate-500">
                          No matching invoices found for {gpBreakdown.periodLabel}.
                        </p>
                        {gpPeriod !== 'all' && (
                          <button
                            type="button"
                            onClick={() => selectGpPreset('all')}
                            className="px-3.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold text-[#0F766E] cursor-pointer"
                          >
                            Show All Dates
                          </button>
                        )}
                      </div>
                    );
                  }

                  return (
                    <div className="space-y-2.5">
                      {filteredInvoices.map(inv => {
                        const isExpanded = expandedGpSaleId === inv.id;
                        return (
                          <div
                            key={inv.id}
                            className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => setExpandedGpSaleId(isExpanded ? null : inv.id)}
                              className="w-full text-left p-3 sm:px-4 sm:py-3 hover:bg-slate-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer transition-colors"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                  <span className="font-mono font-extrabold text-slate-900">
                                    {inv.invoiceNumber}
                                  </span>
                                  <span className="text-slate-400">&middot;</span>
                                  <span className="font-semibold text-slate-700">{inv.customerName}</span>
                                  <span className="text-slate-400">&middot;</span>
                                  <span className="font-mono text-[11px] text-slate-500">{inv.date}</span>
                                  <span className="text-slate-400">&middot;</span>
                                  <span className="text-[11px] font-semibold text-slate-600">{inv.paymentStatus}</span>
                                  {(inv.status === 'returned' || inv.refundedAmount > 0) && (
                                    <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                                      {inv.status === 'returned' ? 'Returned' : 'Partial Return'}
                                      {inv.refundedAmount > 0 ? ` (-${formatPKR(inv.refundedAmount, false)})` : ''}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                                  Collected {formatPKR(inv.collectedTotal)} (Med {formatPKR(inv.medicineCollected, false)}
                                  {inv.chargesCollected > 0 ? ` + Services ${formatPKR(inv.chargesCollected, false)}` : ''}) &minus; Cost {formatPKR(inv.realizedCogs)}
                                </div>
                              </div>

                              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 tabular-nums">
                                <div className="text-left sm:text-right">
                                  <div
                                    className={`text-sm font-black font-mono ${
                                      inv.grossProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                                    }`}
                                  >
                                    {inv.grossProfit >= 0 ? '+' : ''}
                                    {formatPKR(inv.grossProfit)}
                                  </div>
                                  <div className="text-[10px] font-bold text-slate-500">
                                    {inv.marginPct}% profit margin
                                  </div>
                                </div>
                                {isExpanded ? (
                                  <ChevronUp className="w-4 h-4 text-slate-400" />
                                ) : (
                                  <ChevronDown className="w-4 h-4 text-slate-400" />
                                )}
                              </div>
                            </button>

                            {isExpanded && (
                              <div className="border-t border-slate-200 bg-slate-50/70 p-3 sm:px-4 space-y-3">
                                {inv.items.length > 0 && (
                                  <>
                                    {/* Mobile Invoice Line Items (<640px) */}
                                    <div className="sm:hidden space-y-2">
                                      {inv.items.map((it, iIdx) => (
                                        <div
                                          key={iIdx}
                                          className="p-2.5 rounded-lg bg-white border border-slate-200/80 space-y-1.5 text-[11px]"
                                        >
                                          <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                              <div className="font-bold text-slate-900 break-words">{it.medicineName}</div>
                                              {it.genericName && (
                                                <div className="text-[10px] text-slate-500 break-words">{it.genericName}</div>
                                              )}
                                            </div>
                                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono font-bold text-[10px] shrink-0 tabular-nums">
                                              Qty: {it.quantity}
                                            </span>
                                          </div>
                                          <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-slate-100 tabular-nums">
                                            <div>
                                              <span className="text-[9.5px] text-slate-400 block">Rev</span>
                                              <strong className="font-mono text-slate-800">{formatPKR(it.lineRevenue)}</strong>
                                            </div>
                                            <div>
                                              <span className="text-[9.5px] text-slate-400 block">Cost</span>
                                              <strong className="font-mono text-slate-600">{formatPKR(it.lineCost)}</strong>
                                            </div>
                                            <div className="text-right">
                                              <span className="text-[9.5px] text-slate-400 block">Profit ({it.marginPct}%)</span>
                                              <strong
                                                className={`font-mono font-bold ${
                                                  it.lineProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                                                }`}
                                              >
                                                {formatPKR(it.lineProfit)}
                                              </strong>
                                            </div>
                                          </div>
                                        </div>
                                      ))}
                                    </div>

                                    {/* Desktop Invoice Line Items (>=640px) */}
                                    <div className="hidden sm:block overflow-x-auto">
                                      <table className="w-full text-left text-[11px]">
                                        <thead>
                                          <tr className="text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200">
                                            <th className="py-1.5 pr-3">Medicine &amp; Generic</th>
                                            <th className="py-1.5 px-2 text-right">Qty</th>
                                            <th className="py-1.5 px-2 text-right">Collected Rev</th>
                                            <th className="py-1.5 px-2 text-right">Cost (COGS)</th>
                                            <th className="py-1.5 px-2 text-right">Profit</th>
                                            <th className="py-1.5 pl-2 text-right">Margin</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-200/70">
                                          {inv.items.map((it, iIdx) => (
                                            <tr key={iIdx}>
                                              <td className="py-1.5 pr-3">
                                                <div className="font-bold text-slate-800">{it.medicineName}</div>
                                                {it.genericName && (
                                                  <div className="text-[10px] text-slate-500">{it.genericName}</div>
                                                )}
                                              </td>
                                              <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                                                {it.quantity}
                                              </td>
                                              <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-800">
                                                {formatPKR(it.lineRevenue)}
                                              </td>
                                              <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-600">
                                                {formatPKR(it.lineCost)}
                                              </td>
                                              <td
                                                className={`py-1.5 px-2 text-right font-mono font-bold tabular-nums ${
                                                  it.lineProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                                                }`}
                                              >
                                                {formatPKR(it.lineProfit)}
                                              </td>
                                              <td className="py-1.5 pl-2 text-right font-mono tabular-nums text-slate-600">
                                                {it.marginPct}%
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  </>
                                )}

                                {inv.charges.length > 0 && (
                                  <div className="pt-1 border-t border-slate-200/80 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
                                    <span className="font-bold text-[#0F766E]">Service Charges (100% Profit):</span>
                                    {inv.charges.map((ch, cIdx) => (
                                      <span key={cIdx} className="text-slate-700 font-mono tabular-nums">
                                        {ch.chargeName}: <strong className="text-[#0F766E]">{formatPKR(ch.amount)}</strong>
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()
              ) : (
                (() => {
                  const q = gpSearch.trim().toLowerCase();
                  const filteredItems = gpBreakdown.itemRows.filter(it => {
                    if (!q) return true;
                    return (
                      it.medicineName.toLowerCase().includes(q) ||
                      it.genericName.toLowerCase().includes(q) ||
                      it.category.toLowerCase().includes(q)
                    );
                  });

                  if (filteredItems.length === 0) {
                    return (
                      <div className="py-10 text-center space-y-2">
                        <p className="text-xs text-slate-500">
                          No matching medicines sold for {gpBreakdown.periodLabel}.
                        </p>
                        {gpPeriod !== 'all' && (
                          <button
                            type="button"
                            onClick={() => selectGpPreset('all')}
                            className="px-3.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold text-[#0F766E] cursor-pointer"
                          >
                            Show All Dates
                          </button>
                        )}
                      </div>
                    );
                  }

                  return (
                    <>
                      {/* Mobile Medicine Profit Cards (<768px) */}
                      <div className="md:hidden space-y-2.5">
                        {filteredItems.map(it => (
                          <div
                            key={it.key}
                            className="p-3 rounded-xl border border-slate-200 bg-white space-y-2 text-xs"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 break-words">{it.medicineName}</div>
                                <div className="text-[11px] text-slate-500 break-words mt-0.5">
                                  {it.genericName ? `${it.genericName} · ` : ''}
                                  {it.category}
                                </div>
                              </div>
                              <span className="px-2 py-0.5 rounded-full bg-teal-50 text-[#0F766E] border border-teal-200 font-mono font-bold text-[10px] shrink-0 tabular-nums">
                                {it.marginPct}% Margin
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 tabular-nums">
                              <div>
                                <span className="text-[10px] text-slate-400 block">Units Sold</span>
                                <strong className="font-mono text-slate-900">{it.unitsSold}</strong>
                              </div>
                              <div className="text-right">
                                <span className="text-[10px] text-slate-400 block">Collected Rev</span>
                                <strong className="font-mono text-slate-800">{formatPKR(it.collectedRevenue)}</strong>
                              </div>
                              <div>
                                <span className="text-[10px] text-slate-400 block">Cost (COGS)</span>
                                <strong className="font-mono text-slate-600">{formatPKR(it.realizedCost)}</strong>
                              </div>
                              <div className="text-right">
                                <span className="text-[10px] text-slate-400 block">Gross Profit</span>
                                <strong
                                  className={`font-mono font-extrabold ${
                                    it.grossProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                                  }`}
                                >
                                  {formatPKR(it.grossProfit)}
                                </strong>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Desktop Medicine Profit Table (>=768px) */}
                      <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[10px] font-bold uppercase tracking-wider">
                              <th className="py-2.5 px-3">Medicine &amp; Generic Name</th>
                              <th className="py-2.5 px-3 text-right">Units Sold</th>
                              <th className="py-2.5 px-3 text-right">Collected Rev</th>
                              <th className="py-2.5 px-3 text-right">Cost (COGS)</th>
                              <th className="py-2.5 px-3 text-right">Gross Profit</th>
                              <th className="py-2.5 px-3 text-right">Margin %</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredItems.map(it => (
                              <tr key={it.key} className="hover:bg-slate-50/70">
                                <td className="py-2.5 px-3">
                                  <div className="font-bold text-slate-900">{it.medicineName}</div>
                                  <div className="text-[11px] text-slate-500">
                                    {it.genericName ? `${it.genericName} · ` : ''}
                                    {it.category}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-800">
                                  {it.unitsSold}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                                  {formatPKR(it.collectedRevenue)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                                  {formatPKR(it.realizedCost)}
                                </td>
                                <td
                                  className={`py-2.5 px-3 text-right font-mono font-extrabold tabular-nums ${
                                    it.grossProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                                  }`}
                                >
                                  {formatPKR(it.grossProfit)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-700">
                                  {it.marginPct}%
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
