/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Banknote,
  BookOpen,
  Eye,
  Edit2,
  Trash2,
  X,
  ArrowUpDown,
  Wallet,
  Users,
  CheckCircle2,
  AlertCircle,
  Download,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import { BillPaymentStatus, Customer, PaymentRecord } from '../../types/pharmacy';
import {
  exportToCSV,
  formatPKR,
  getCustomerAccountSummary,
  getDashboardCreditAndCollectionStats,
  getSaleAppliedPaid,
  getSaleOutstandingBalance,
  getSalePaymentStatus,
  getSaleRecoveredPaid,
  getStoreTodayDateStr,
} from '../../utils/helpers';
import { ReceivePaymentModal } from './ReceivePaymentModal';
import { PaymentReceiptModal } from './PaymentReceiptModal';
import { CustomerLedgerModal } from './CustomerLedgerModal';

type FilterStatus = 'All' | BillPaymentStatus;
type SortOption = 'highest_outstanding' | 'lowest_outstanding' | 'recent' | 'name';

export const CustomerUdhaarView: React.FC = () => {
  const { isAdmin } = useAuth();
  const {
    customers,
    sales,
    payments,
    settings,
    addCustomer,
    updateCustomer,
    deleteCustomer,
    deleteCustomerPayment,
  } = useStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('All');
  const [sortBy, setSortBy] = useState<SortOption>('highest_outstanding');

  // Modals state
  const [receivePaymentCustomer, setReceivePaymentCustomer] = useState<Customer | null>(null);
  const [receiptData, setReceiptData] = useState<{
    payment: PaymentRecord;
    customer: Customer;
  } | null>(null);
  const [ledgerCustomer, setLedgerCustomer] = useState<Customer | null>(null);
  const [detailCustomer, setDetailCustomer] = useState<Customer | null>(null);

  // Add/Edit Customer Modal
  const [showAddEditModal, setShowAddEditModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formOpeningBalance, setFormOpeningBalance] = useState('');
  const [formError, setFormError] = useState('');

  // Admin Delete Confirmation Modals
  const [deleteTarget, setDeleteTarget] = useState<{
    customer: Customer;
    outstandingBalance: number;
    recoveryCount: number;
    recoveryAmount: number;
  } | null>(null);
  const [deletePaymentTarget, setDeletePaymentTarget] = useState<PaymentRecord | null>(null);
  const [deleteError, setDeleteError] = useState('');

  const todayStr = getStoreTodayDateStr();

  const dashboardStats = useMemo(
    () => getDashboardCreditAndCollectionStats(sales, customers, payments, todayStr),
    [sales, customers, payments, todayStr]
  );

  const enrichedAccounts = useMemo(() => {
    return customers.map(c => ({
      customer: c,
      summary: getCustomerAccountSummary(c, sales, payments),
    }));
  }, [customers, sales, payments]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const list = enrichedAccounts.filter(({ customer, summary }) => {
      if (statusFilter !== 'All' && summary.accountStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        customer.name.toLowerCase().includes(q) ||
        customer.id.toLowerCase().includes(q) ||
        (customer.phone || '').toLowerCase().includes(q) ||
        (customer.address || '').toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortBy === 'highest_outstanding') {
        return (
          b.summary.outstandingBalance - a.summary.outstandingBalance ||
          a.customer.name.localeCompare(b.customer.name)
        );
      }
      if (sortBy === 'lowest_outstanding') {
        return (
          a.summary.outstandingBalance - b.summary.outstandingBalance ||
          a.customer.name.localeCompare(b.customer.name)
        );
      }
      if (sortBy === 'recent') {
        return b.summary.lastTransactionDate.localeCompare(a.summary.lastTransactionDate);
      }
      return a.customer.name.localeCompare(b.customer.name);
    });

    return list;
  }, [enrichedAccounts, searchQuery, statusFilter, sortBy]);

  const paidAccountsCount = enrichedAccounts.filter(a => a.summary.accountStatus === 'Paid').length;

  const openAddModal = () => {
    setEditingCustomer(null);
    setFormName('');
    setFormPhone('');
    setFormAddress('');
    setFormOpeningBalance('');
    setFormError('');
    setShowAddEditModal(true);
  };

  const openEditModal = (cust: Customer) => {
    setEditingCustomer(cust);
    setFormName(cust.name);
    setFormPhone(cust.phone || '');
    setFormAddress(cust.address || '');
    setFormOpeningBalance('');
    setFormError('');
    setShowAddEditModal(true);
  };

  const handleSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!formName.trim()) {
      setFormError('Customer name is required.');
      return;
    }

    if (editingCustomer) {
      const res = updateCustomer(editingCustomer.id, {
        name: formName.trim(),
        phone: formPhone.trim(),
        address: formAddress.trim(),
      });
      if (!res.success) {
        setFormError(res.error || 'Could not update customer.');
        return;
      }
    } else {
      const opening = formOpeningBalance ? Math.max(0, Number(formOpeningBalance)) : 0;
      const res = addCustomer({
        name: formName.trim(),
        phone: formPhone.trim(),
        address: formAddress.trim(),
        openingBalance: Number.isFinite(opening) ? opening : 0,
      });
      if (!res.success) {
        setFormError(res.error || 'Could not create customer.');
        return;
      }
    }

    setShowAddEditModal(false);
  };

  const openDeleteModal = (cust: Customer, outstandingBalance: number) => {
    const knownSaleIds = new Set(sales.map(s => s.id));
    const orphanRecoveries = payments.filter(
      p =>
        p.type === 'customer_payment' &&
        p.partyId === cust.id &&
        !p.isInitialSalePayment &&
        (p.referenceId === cust.id || !knownSaleIds.has(p.referenceId))
    );
    const recoveryAmount = Number(
      orphanRecoveries.reduce((sum, p) => sum + Number(p.amount || 0), 0).toFixed(2)
    );
    setDeleteError('');
    setDeleteTarget({
      customer: cust,
      outstandingBalance,
      recoveryCount: orphanRecoveries.length,
      recoveryAmount,
    });
  };

  const handleConfirmDeleteCustomer = () => {
    if (!deleteTarget) return;
    setDeleteError('');
    const res = deleteCustomer(deleteTarget.customer.id, { force: isAdmin });
    if (!res.success) {
      setDeleteError(res.error || 'Could not delete customer entry.');
      return;
    }
    if (detailCustomer?.id === deleteTarget.customer.id) {
      setDetailCustomer(null);
    }
    if (ledgerCustomer?.id === deleteTarget.customer.id) {
      setLedgerCustomer(null);
    }
    setDeleteTarget(null);
  };

  const handleConfirmDeletePayment = () => {
    if (!deletePaymentTarget) return;
    setDeleteError('');
    const res = deleteCustomerPayment(deletePaymentTarget.id);
    if (!res.success) {
      setDeleteError(res.error || 'Could not delete payment entry.');
      return;
    }
    if (receiptData?.payment.id === deletePaymentTarget.id) {
      setReceiptData(null);
    }
    setDeletePaymentTarget(null);
  };

  const handleExportCSV = () => {
    const rows = filteredAndSorted.map(({ customer, summary }) => ({
      CustomerID: customer.id,
      CustomerName: customer.name,
      MobileNumber: customer.phone?.trim() || 'N/A',
      Address: customer.address?.trim() || 'N/A',
      TotalPurchases_PKR: summary.totalPurchases,
      TotalPaymentsReceived_PKR: summary.totalPaymentsReceived,
      OutstandingBalance_PKR: summary.outstandingBalance,
      LastTransactionDate: summary.lastTransactionDate || 'N/A',
      AccountStatus: summary.accountStatus,
    }));
    exportToCSV(`Customer_Udhaar_Accounts_${todayStr}`, rows);
  };

  const statusBadge = (status: BillPaymentStatus) => {
    if (status === 'Paid') {
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    }
    if (status === 'Partial Paid') {
      return 'bg-amber-100 text-amber-800 border-amber-200';
    }
    return 'bg-rose-100 text-rose-800 border-rose-200';
  };

  const detailLiveCustomer = detailCustomer
    ? customers.find(c => c.id === detailCustomer.id) || detailCustomer
    : null;
  const detailSummary = detailLiveCustomer
    ? getCustomerAccountSummary(detailLiveCustomer, sales, payments)
    : null;
  const detailSales = detailLiveCustomer
    ? sales.filter(s => s.customerId === detailLiveCustomer.id)
    : [];
  const detailRecoveryPayments = detailLiveCustomer
    ? payments.filter(
        p =>
          p.type === 'customer_payment' &&
          p.partyId === detailLiveCustomer.id &&
          !p.isInitialSalePayment &&
          !detailSales.some(s => s.id === p.referenceId)
      )
    : [];

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Header */}
      <div className="pro-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <Wallet className="w-5 h-5 text-[#0F766E]" />
            Customer Udhaar / Outstanding Management
          </h3>
          <p className="text-xs text-slate-500">
            Track credit sales, partial payments, recovery receipts, and customer-wise ledgers
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs min-h-[40px]"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-xs shadow-xs min-h-[40px]"
          >
            <Plus className="w-4 h-4" /> Add Customer
          </button>
        </div>
      </div>

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 tabular-nums">
        <div className="pro-card p-4 border-l-4 border-l-rose-500">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Total Outstanding Udhaar
          </span>
          <h4 className="text-xl font-black text-rose-700 font-mono mt-1">
            {formatPKR(dashboardStats.totalOutstandingAmount)}
          </h4>
          <span className="text-[11px] text-slate-400">Net receivable across all customers</span>
        </div>

        <div className="pro-card p-4 border-l-4 border-l-amber-500">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Accounts with Due Balance
          </span>
          <h4 className="text-xl font-black text-slate-900 font-mono mt-1">
            {dashboardStats.customersWithOutstandingCount} Customers
          </h4>
          <span className="text-[11px] text-slate-400">
            {dashboardStats.partialPaidBillsCount} partial · {dashboardStats.unpaidBillsCount} unpaid bills
          </span>
        </div>

        <div className="pro-card p-4 border-l-4 border-l-[#0F766E]">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Udhaar Recoveries Today
          </span>
          <h4 className="text-xl font-black text-[#0F766E] font-mono mt-1">
            {formatPKR(dashboardStats.recoveryPaymentsToday)}
          </h4>
          <span className="text-[11px] text-slate-400">
            Total collections today: {formatPKR(dashboardStats.paymentsReceivedToday)}
          </span>
        </div>

        <div className="pro-card p-4 border-l-4 border-l-emerald-500">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Cleared / Paid Accounts
          </span>
          <h4 className="text-xl font-black text-emerald-700 font-mono mt-1">
            {paidAccountsCount} Accounts
          </h4>
          <span className="text-[11px] text-slate-400">Zero outstanding balance due</span>
        </div>
      </div>

      {/* Search, Filter & Sort Controls */}
      <div className="pro-card p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search by customer name, mobile number, address, or ID..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500 min-h-[40px]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex flex-wrap items-center bg-slate-100 p-1 rounded-xl gap-1">
            {(['All', 'Unpaid', 'Partial Paid', 'Paid'] as FilterStatus[]).map(tab => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap ${
                  statusFilter === tab
                    ? 'bg-white text-[#0F766E] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 min-h-[38px] max-w-full">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as SortOption)}
              className="text-xs font-semibold text-slate-700 bg-transparent focus:outline-hidden max-w-full"
            >
              <option value="highest_outstanding">Highest Outstanding First</option>
              <option value="lowest_outstanding">Lowest Outstanding First</option>
              <option value="recent">Recent Transaction</option>
              <option value="name">Customer Name (A-Z)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Responsive Cards (<1280px: Mobile 1-col, Tablet & Compact Laptop 2-col) */}
      <div className="xl:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
        {filteredAndSorted.length === 0 ? (
          <div className="md:col-span-2 pro-card py-12 text-center text-slate-400">
            <Users className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="text-xs">No customer accounts match the selected filter.</p>
          </div>
        ) : (
          filteredAndSorted.map(({ customer, summary }) => (
            <div key={customer.id} className="pro-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-bold text-sm text-slate-900">{customer.name}</h4>
                    <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${statusBadge(summary.accountStatus)}`}>
                      {summary.accountStatus}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 font-mono">ID: {customer.id}</p>
                  <p className="text-[11px] text-slate-600 font-mono">
                    {customer.phone?.trim() || 'No mobile number'}
                  </p>
                  {customer.address?.trim() && (
                    <p className="text-[11px] text-slate-500 truncate">{customer.address}</p>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <span className="text-[10px] uppercase text-slate-400 block">Outstanding</span>
                  <span
                    className={`font-mono font-black text-sm tabular-nums ${
                      summary.outstandingBalance > 0.01 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatPKR(summary.outstandingBalance)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-[11px] tabular-nums">
                <div>
                  <span className="text-[10px] text-slate-400 block">Purchases</span>
                  <strong className="font-mono text-slate-800 whitespace-nowrap">
                    {formatPKR(
                      summary.totalPurchases,
                      !Number.isInteger(Number(summary.totalPurchases.toFixed(2)))
                    )}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">Received</span>
                  <strong className="font-mono text-emerald-700 whitespace-nowrap">
                    {formatPKR(
                      summary.totalPaymentsReceived,
                      !Number.isInteger(Number(summary.totalPaymentsReceived.toFixed(2)))
                    )}
                  </strong>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 block">Last Tx</span>
                  <strong className="font-mono text-slate-700 whitespace-nowrap">
                    {summary.lastTransactionDate || 'No tx yet'}
                  </strong>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {summary.outstandingBalance > 0.01 && (
                  <button
                    type="button"
                    onClick={() => setReceivePaymentCustomer(customer)}
                    className="flex-1 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-xs flex items-center justify-center gap-1 min-h-[38px]"
                  >
                    <Banknote className="w-3.5 h-3.5 shrink-0" /> Receive
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLedgerCustomer(customer)}
                  className="flex-1 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#0F766E] font-bold text-xs flex items-center justify-center gap-1 min-h-[38px]"
                >
                  <BookOpen className="w-3.5 h-3.5 shrink-0" /> Ledger
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(customer)}
                  className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 min-h-[38px] min-w-[36px] flex items-center justify-center shrink-0"
                  title="Edit Customer"
                  aria-label="Edit Customer"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDetailCustomer(customer)}
                  className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 min-h-[38px] min-w-[36px] flex items-center justify-center shrink-0"
                  title="Details"
                  aria-label="Customer Details"
                >
                  <Eye className="w-4 h-4" />
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => openDeleteModal(customer, summary.outstandingBalance)}
                    className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 min-h-[38px] min-w-[36px] flex items-center justify-center shrink-0"
                    title="Delete Entry"
                    aria-label="Delete Entry"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Table (>=1280px, fits cleanly within sidebar layout without wrapping amounts or clipping actions) */}
      <div className="hidden xl:block pro-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-slate-600 font-bold uppercase text-[10px] tracking-wider">
                <th className="py-3 px-2.5">Customer &amp; ID</th>
                <th className="py-3 px-2.5 whitespace-nowrap">Mobile</th>
                <th className="py-3 px-2.5">Address</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap">Total Purchases</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap">Received</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap">Outstanding</th>
                <th className="py-3 px-2.5 whitespace-nowrap">Last Tx</th>
                <th className="py-3 px-2.5 text-center whitespace-nowrap">Status</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {filteredAndSorted.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    No customer accounts match your search or status filter.
                  </td>
                </tr>
              ) : (
                filteredAndSorted.map(({ customer, summary }) => (
                  <tr
                    key={customer.id}
                    className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                    onClick={() => setDetailCustomer(customer)}
                  >
                    <td className="py-3 px-2.5 min-w-[140px]">
                      <span className="font-bold text-slate-900 block leading-snug">{customer.name}</span>
                      <span className="font-mono text-[10px] text-slate-400 block whitespace-nowrap">
                        {customer.id}
                      </span>
                    </td>
                    <td className="py-3 px-2.5 font-mono text-slate-700 whitespace-nowrap">
                      {customer.phone?.trim() || <span className="text-slate-400 italic font-sans">Optional</span>}
                    </td>
                    <td className="py-3 px-2.5 text-slate-600 max-w-[130px] truncate" title={customer.address || ''}>
                      {customer.address?.trim() || <span className="text-slate-400 italic">—</span>}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono font-semibold text-slate-800 whitespace-nowrap">
                      {formatPKR(summary.totalPurchases)}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono font-semibold text-emerald-700 whitespace-nowrap">
                      {formatPKR(summary.totalPaymentsReceived)}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono font-black whitespace-nowrap">
                      <span className={summary.outstandingBalance > 0.01 ? 'text-rose-700' : 'text-emerald-700'}>
                        {formatPKR(summary.outstandingBalance)}
                      </span>
                    </td>
                    <td className="py-3 px-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {summary.lastTransactionDate || 'No tx yet'}
                    </td>
                    <td className="py-3 px-2.5 text-center whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap ${statusBadge(
                          summary.accountStatus
                        )}`}
                      >
                        {summary.accountStatus}
                      </span>
                    </td>
                    <td
                      className="py-3 px-2.5 text-right whitespace-nowrap"
                      onClick={e => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-end gap-1">
                        {summary.outstandingBalance > 0.01 && (
                          <button
                            type="button"
                            onClick={() => setReceivePaymentCustomer(customer)}
                            className="px-2 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Banknote className="w-3.5 h-3.5" /> Receive
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setLedgerCustomer(customer)}
                          className="px-2 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#0F766E] font-bold text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <BookOpen className="w-3.5 h-3.5" /> Ledger
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(customer)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-[#0F766E] hover:bg-slate-100"
                          title="Edit Customer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => openDeleteModal(customer, summary.outstandingBalance)}
                            className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                            title="Delete Entry"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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

      {/* Individual Customer Details & Transaction History Modal */}
      {detailLiveCustomer && detailSummary && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh] text-xs">
            <div className="px-4 sm:px-5 py-3.5 bg-[#0B191E] text-white flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h4 className="font-bold text-sm flex items-center gap-2 flex-wrap">
                  <span className="truncate">{detailLiveCustomer.name}</span>
                  <span className={`px-2 py-0.5 rounded text-[10px] border shrink-0 ${statusBadge(detailSummary.accountStatus)}`}>
                    {detailSummary.accountStatus}
                  </span>
                </h4>
                <div className="text-[11px] text-slate-400 font-mono mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="truncate max-w-full">{detailLiveCustomer.id}</span>
                  <span className="text-slate-600">·</span>
                  <span className="whitespace-nowrap">{detailLiveCustomer.phone?.trim() || 'No mobile'}</span>
                  <span className="text-slate-600">·</span>
                  <span className="whitespace-nowrap">{detailLiveCustomer.address?.trim() || 'No address'}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailCustomer(null)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg shrink-0"
                aria-label="Close customer details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 sm:p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-3 gap-2 sm:gap-3 tabular-nums">
                <div className="p-2.5 sm:p-3 rounded-xl bg-slate-50 border border-slate-200 min-w-0">
                  <span className="text-[9px] sm:text-[10px] text-slate-500 uppercase block leading-tight">
                    Total Purchases
                  </span>
                  <strong className="text-[11px] sm:text-base font-black font-mono text-slate-900 whitespace-nowrap block mt-1">
                    {formatPKR(detailSummary.totalPurchases)}
                  </strong>
                </div>
                <div className="p-2.5 sm:p-3 rounded-xl bg-emerald-50 border border-emerald-200 min-w-0">
                  <span className="text-[9px] sm:text-[10px] text-emerald-700 uppercase block leading-tight">
                    Payments Received
                  </span>
                  <strong className="text-[11px] sm:text-base font-black font-mono text-[#0F766E] whitespace-nowrap block mt-1">
                    {formatPKR(detailSummary.totalPaymentsReceived)}
                  </strong>
                </div>
                <div className="p-2.5 sm:p-3 rounded-xl bg-rose-50 border border-rose-200 min-w-0">
                  <span className="text-[9px] sm:text-[10px] text-rose-700 uppercase block leading-tight">
                    Outstanding Balance
                  </span>
                  <strong className="text-[11px] sm:text-base font-black font-mono text-rose-700 whitespace-nowrap block mt-1">
                    {formatPKR(detailSummary.outstandingBalance)}
                  </strong>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {detailSummary.outstandingBalance > 0.01 && (
                  <button
                    type="button"
                    onClick={() => setReceivePaymentCustomer(detailLiveCustomer)}
                    className="px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold flex items-center gap-1.5"
                  >
                    <Banknote className="w-4 h-4" /> Receive Payment
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLedgerCustomer(detailLiveCustomer)}
                  className="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#0F766E] font-bold flex items-center gap-1.5"
                >
                  <BookOpen className="w-4 h-4" /> Open Printable Ledger
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(detailLiveCustomer)}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center gap-1.5"
                >
                  <Edit2 className="w-4 h-4" /> Edit Customer Info
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => openDeleteModal(detailLiveCustomer, detailSummary.outstandingBalance)}
                    className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold flex items-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4" /> Delete Entry
                  </button>
                )}
              </div>

              {/* Invoices History */}
              <div>
                <h5 className="font-bold text-slate-800 mb-2">Bills &amp; Credit Purchases ({detailSales.length})</h5>
                {detailSales.length === 0 ? (
                  <div className="border border-slate-200 rounded-xl px-4 py-6 text-center text-slate-400 bg-slate-50/50">
                    No bills recorded yet.
                  </div>
                ) : (
                  <>
                    <div className="sm:hidden border border-slate-200 rounded-xl divide-y divide-slate-100 tabular-nums overflow-hidden">
                      {detailSales.map(s => {
                        const bStatus = getSalePaymentStatus(s);
                        const posPaid = getSaleAppliedPaid(s);
                        const recPaid = getSaleRecoveredPaid(s);
                        const totalBillPaid = Number((posPaid + recPaid).toFixed(2));
                        return (
                          <div key={s.id} className="p-3 bg-white space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <span className="font-mono font-bold text-[#0F766E] block">{s.invoiceNumber}</span>
                                <span className="font-mono text-[10px] text-slate-500">{s.date}</span>
                              </div>
                              <span className={`px-2 py-0.5 rounded border text-[9px] font-bold ${statusBadge(bStatus)}`}>
                                {bStatus}
                              </span>
                            </div>
                            <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-slate-100 text-[11px]">
                              <div>
                                <span className="text-[9px] text-slate-400 uppercase block">Total</span>
                                <span className="font-mono font-semibold text-slate-800 whitespace-nowrap">
                                  {formatPKR(s.grandTotal)}
                                </span>
                              </div>
                              <div>
                                <span className="text-[9px] text-slate-400 uppercase block">Paid</span>
                                <span className="font-mono text-emerald-700 whitespace-nowrap block">
                                  {formatPKR(totalBillPaid)}
                                </span>
                                {recPaid > 0.01 && (
                                  <span className="block text-[9px] text-emerald-600">
                                    +{formatPKR(recPaid, false)} rec
                                  </span>
                                )}
                              </div>
                              <div className="text-right">
                                <span className="text-[9px] text-slate-400 uppercase block">Due</span>
                                <span className="font-mono font-bold text-rose-700 whitespace-nowrap">
                                  {formatPKR(getSaleOutstandingBalance(s))}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="hidden sm:block border border-slate-200 rounded-xl overflow-x-auto">
                      <table className="w-full text-[11px] text-left">
                        <thead className="bg-slate-100 text-slate-600 font-bold uppercase text-[10px]">
                          <tr>
                            <th className="p-2.5">Invoice #</th>
                            <th className="p-2.5">Date</th>
                            <th className="p-2.5 text-right">Bill Total</th>
                            <th className="p-2.5 text-right">Paid (POS + Rec)</th>
                            <th className="p-2.5 text-right">Bill Due</th>
                            <th className="p-2.5 text-center">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {detailSales.map(s => {
                            const bStatus = getSalePaymentStatus(s);
                            const posPaid = getSaleAppliedPaid(s);
                            const recPaid = getSaleRecoveredPaid(s);
                            const totalBillPaid = Number((posPaid + recPaid).toFixed(2));
                            return (
                              <tr key={s.id}>
                                <td className="p-2.5 font-mono font-bold text-[#0F766E] whitespace-nowrap">{s.invoiceNumber}</td>
                                <td className="p-2.5 font-mono whitespace-nowrap">{s.date}</td>
                                <td className="p-2.5 text-right font-mono font-semibold whitespace-nowrap">{formatPKR(s.grandTotal)}</td>
                                <td className="p-2.5 text-right font-mono text-emerald-700 whitespace-nowrap">
                                  {formatPKR(totalBillPaid)}
                                  {recPaid > 0.01 && (
                                    <span className="block text-[9px] text-emerald-600">
                                      +{formatPKR(recPaid, false)} rec
                                    </span>
                                  )}
                                </td>
                                <td className="p-2.5 text-right font-mono font-bold text-rose-700 whitespace-nowrap">
                                  {formatPKR(getSaleOutstandingBalance(s))}
                                </td>
                                <td className="p-2.5 text-center">
                                  <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold whitespace-nowrap ${statusBadge(bStatus)}`}>
                                    {bStatus}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>

              {/* Recovery Payments History */}
              <div>
                <h5 className="font-bold text-slate-800 mb-2">
                  Udhaar Recovery Payments ({detailRecoveryPayments.length})
                </h5>
                {detailRecoveryPayments.length === 0 ? (
                  <div className="border border-slate-200 rounded-xl px-4 py-6 text-center text-slate-400 bg-slate-50/50">
                    No subsequent Udhaar recovery payments recorded yet.
                  </div>
                ) : (
                  <>
                    <div className="sm:hidden border border-slate-200 rounded-xl divide-y divide-slate-100 tabular-nums overflow-hidden">
                      {detailRecoveryPayments.map(p => (
                        <div key={p.id} className="p-3 bg-white space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <span className="font-mono font-bold text-slate-800 block truncate">
                                {p.receiptNumber || `RCP-${p.id.slice(-6).toUpperCase()}`}
                              </span>
                              <span className="font-mono text-[10px] text-slate-500">
                                {p.date} · {p.paymentMethod}
                              </span>
                            </div>
                            <span className="font-mono font-bold text-emerald-700 whitespace-nowrap">
                              {formatPKR(p.amount)}
                            </span>
                          </div>
                          {(p.remarks || p.notes) && (
                            <p className="text-[11px] text-slate-600">{p.remarks || p.notes}</p>
                          )}
                          <div className="flex items-center justify-end gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => setReceiptData({ payment: p, customer: detailLiveCustomer })}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px]"
                            >
                              View Receipt
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteError('');
                                  setDeletePaymentTarget(p);
                                }}
                                className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600"
                                title="Delete Payment Entry"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="hidden sm:block border border-slate-200 rounded-xl overflow-x-auto">
                      <table className="w-full text-[11px] text-left">
                        <thead className="bg-slate-100 text-slate-600 font-bold uppercase text-[10px]">
                          <tr>
                            <th className="p-2.5">Receipt #</th>
                            <th className="p-2.5">Date</th>
                            <th className="p-2.5">Method</th>
                            <th className="p-2.5 text-right">Amount Received</th>
                            <th className="p-2.5">Remarks</th>
                            <th className="p-2.5 text-right">Receipt</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {detailRecoveryPayments.map(p => (
                            <tr key={p.id}>
                              <td className="p-2.5 font-mono font-bold text-slate-800 whitespace-nowrap">
                                {p.receiptNumber || `RCP-${p.id.slice(-6).toUpperCase()}`}
                              </td>
                              <td className="p-2.5 font-mono whitespace-nowrap">{p.date}</td>
                              <td className="p-2.5 font-semibold whitespace-nowrap">{p.paymentMethod}</td>
                              <td className="p-2.5 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                                {formatPKR(p.amount)}
                              </td>
                              <td className="p-2.5 text-slate-600">{p.remarks || p.notes || '—'}</td>
                              <td className="p-2.5 text-right">
                                <div className="inline-flex items-center gap-1.5 justify-end">
                                  <button
                                    type="button"
                                    onClick={() => setReceiptData({ payment: p, customer: detailLiveCustomer })}
                                    className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[10px] whitespace-nowrap"
                                  >
                                    View Receipt
                                  </button>
                                  {isAdmin && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDeleteError('');
                                        setDeletePaymentTarget(p);
                                      }}
                                      className="p-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-600"
                                      title="Delete Payment Entry"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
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
          </div>
        </div>
      )}

      {/* Add / Edit Customer Modal */}
      {showAddEditModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 border border-slate-200 shadow-2xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h4 className="font-bold text-sm text-slate-900">
                {editingCustomer ? 'Edit Customer Details' : 'Add New Customer'}
              </h4>
              <button
                type="button"
                onClick={() => setShowAddEditModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveCustomer} className="space-y-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Customer Name *</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={e => setFormName(e.target.value)}
                  placeholder="Enter customer full name"
                  className="w-full p-2.5 border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Mobile Number <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={formPhone}
                  onChange={e => setFormPhone(e.target.value)}
                  placeholder="03XX-XXXXXXX (not compulsory)"
                  className="w-full p-2.5 border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Address <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={formAddress}
                  onChange={e => setFormAddress(e.target.value)}
                  placeholder="Street, Mohalla, Village or City"
                  className="w-full p-2.5 border border-slate-300 rounded-xl"
                />
              </div>

              {!editingCustomer && (
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Opening Udhaar Balance <span className="text-slate-400 font-normal">(Optional, PKR)</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formOpeningBalance}
                    onChange={e => setFormOpeningBalance(e.target.value)}
                    placeholder="0.00"
                    className="w-full p-2.5 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddEditModal(false)}
                  className="flex-1 py-2.5 bg-slate-100 rounded-xl font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-[#0F766E] hover:bg-[#0D655E] text-white rounded-xl font-bold flex items-center justify-center gap-1"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {editingCustomer ? 'Save Changes' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receive Payment Modal */}
      <ReceivePaymentModal
        isOpen={Boolean(receivePaymentCustomer)}
        onClose={() => setReceivePaymentCustomer(null)}
        customer={receivePaymentCustomer}
        onSuccess={(payment, updatedCustomer) => {
          setReceiptData({ payment, customer: updatedCustomer });
        }}
      />

      {/* Payment Receipt Modal */}
      <PaymentReceiptModal
        isOpen={Boolean(receiptData)}
        onClose={() => setReceiptData(null)}
        payment={receiptData?.payment || null}
        customer={receiptData?.customer || null}
        settings={settings}
      />

      {/* Customer Ledger Modal */}
      <CustomerLedgerModal
        isOpen={Boolean(ledgerCustomer)}
        onClose={() => setLedgerCustomer(null)}
        customer={ledgerCustomer}
        settings={settings}
        onReceivePayment={cust => {
          setLedgerCustomer(null);
          setReceivePaymentCustomer(cust);
        }}
      />

      {/* Admin Delete Customer Entry Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 border border-slate-200 shadow-2xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-600" /> Delete Customer Entry?
              </h4>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-slate-600 leading-relaxed">
              Permanently remove <strong>{deleteTarget.customer.name}</strong>{' '}
              <span className="font-mono text-[11px] text-slate-500">({deleteTarget.customer.id})</span> from
              Customer Udhaar Management?
            </p>

            {(deleteTarget.outstandingBalance > 0.01 || deleteTarget.recoveryCount > 0) && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
                {deleteTarget.outstandingBalance > 0.01 && (
                  <p className="font-semibold">
                    Outstanding Udhaar Balance: {formatPKR(deleteTarget.outstandingBalance)}
                  </p>
                )}
                {deleteTarget.recoveryCount > 0 && (
                  <p>
                    Linked Udhaar recovery payment{deleteTarget.recoveryCount === 1 ? '' : 's'} ({deleteTarget.recoveryCount}, totaling{' '}
                    <strong>{formatPKR(deleteTarget.recoveryAmount)}</strong>) will also be removed so dashboard totals stay accurate.
                  </p>
                )}
              </div>
            )}

            {deleteError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{deleteError}</span>
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 rounded-xl font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteCustomer}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold"
              >
                Delete Entry
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Delete Individual Recovery Payment Modal */}
      {deletePaymentTarget && (
        <div className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 border border-slate-200 shadow-2xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-600" /> Delete Payment Entry?
              </h4>
              <button
                type="button"
                onClick={() => setDeletePaymentTarget(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-slate-600 leading-relaxed">
              Delete payment receipt{' '}
              <strong className="font-mono">
                {deletePaymentTarget.receiptNumber || deletePaymentTarget.id}
              </strong>{' '}
              of <strong>{formatPKR(deletePaymentTarget.amount)}</strong> ({deletePaymentTarget.paymentMethod},{' '}
              {deletePaymentTarget.date})? Customer payment totals and balances will be recalculated automatically.
            </p>

            {deleteError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{deleteError}</span>
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletePaymentTarget(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 rounded-xl font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeletePayment}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold"
              >
                Delete Payment
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
