/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  Users,
  Plus,
  Search,
  Download,
  Edit2,
  Trash2,
  X,
  Banknote,
  BookOpen,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import { BillPaymentStatus, Customer, PaymentRecord } from '../../types/pharmacy';
import {
  formatPKR,
  exportToCSV,
  getCustomerAccountSummary,
} from '../../utils/helpers';
import { ReceivePaymentModal } from './ReceivePaymentModal';
import { PaymentReceiptModal } from './PaymentReceiptModal';
import { CustomerLedgerModal } from './CustomerLedgerModal';

export const CustomerList: React.FC = () => {
  const { isAdmin } = useAuth();
  const {
    customers,
    sales,
    payments,
    addCustomer,
    updateCustomer,
    deleteCustomer,
    settings,
  } = useStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [showAddEditModal, setShowAddEditModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);

  // Form State
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [formError, setFormError] = useState('');

  // Shared Modals & Delete Confirmation
  const [ledgerCustomer, setLedgerCustomer] = useState<Customer | null>(null);
  const [receiveCustomer, setReceiveCustomer] = useState<Customer | null>(null);
  const [receiptData, setReceiptData] = useState<{
    payment: PaymentRecord;
    customer: Customer;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [deleteError, setDeleteError] = useState('');

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return customers
      .filter(c => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q) ||
          (c.phone && c.phone.toLowerCase().includes(q)) ||
          (c.email && c.email.toLowerCase().includes(q)) ||
          (c.address && c.address.toLowerCase().includes(q))
        );
      })
      .map(c => ({
        customer: c,
        summary: getCustomerAccountSummary(c, sales, payments),
      }));
  }, [customers, sales, payments, searchQuery]);

  const totalPatients = customers.length;
  const totalCustomerVolume = customers.reduce((sum, c) => sum + Number(c.totalPurchases || 0), 0);

  const handleOpenAdd = () => {
    setEditingCustomer(null);
    setName('');
    setPhone('');
    setEmail('');
    setAddress('');
    setFormError('');
    setShowAddEditModal(true);
  };

  const handleOpenEdit = (c: Customer) => {
    setEditingCustomer(c);
    setName(c.name);
    setPhone(c.phone || '');
    setEmail(c.email || '');
    setAddress(c.address || '');
    setFormError('');
    setShowAddEditModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!name.trim()) {
      setFormError('Customer full name is required.');
      return;
    }

    if (editingCustomer) {
      const res = updateCustomer(editingCustomer.id, {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
      });
      if (!res.success) {
        setFormError(res.error || 'Could not update customer profile.');
        return;
      }
    } else {
      const res = addCustomer({
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
      });
      if (!res.success) {
        setFormError(res.error || 'Could not create customer profile.');
        return;
      }
    }

    setShowAddEditModal(false);
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    setDeleteError('');
    const res = deleteCustomer(deleteTarget.id, { force: isAdmin });
    if (!res.success) {
      setDeleteError(res.error || 'Cannot delete customer.');
      return;
    }
    setDeleteTarget(null);
  };

  const handleExportCSV = () => {
    const rows = filteredCustomers.map(({ customer: c, summary }) => ({
      CustomerID: c.id,
      Name: c.name,
      Phone: c.phone?.trim() || 'N/A',
      Email: c.email || 'N/A',
      Address: c.address?.trim() || 'N/A',
      TotalPurchases: summary.totalPurchases,
      TotalPaymentsReceived: summary.totalPaymentsReceived,
      OutstandingBalance: summary.outstandingBalance,
      AccountStatus: summary.accountStatus,
      LastTransactionDate: summary.lastTransactionDate || 'N/A',
    }));
    exportToCSV(`Customer_Directory_${new Date().toISOString().split('T')[0]}`, rows);
  };

  const statusBadge = (status: BillPaymentStatus) => {
    if (status === 'Paid') return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    if (status === 'Partial Paid') return 'bg-amber-100 text-amber-800 border-amber-200';
    return 'bg-rose-100 text-rose-800 border-rose-200';
  };

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pro-card p-4">
        <div>
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <Users className="w-5 h-5 text-[#0F766E]" />
            Customer &amp; Patient Directory
          </h3>
          <p className="text-xs text-slate-500">
            Registered pharmacy customers, credit accounts, and payment histories (Mobile &amp; Address optional)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleExportCSV}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition-colors min-h-[42px]"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" /> Export CSV
          </button>

          <button
            type="button"
            onClick={handleOpenAdd}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-xs shadow-xs transition-colors min-h-[42px]"
          >
            <Plus className="w-4 h-4" /> Register Customer
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="p-4 pro-card">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Registered Patient Profiles
          </span>
          <h4 className="text-xl font-black text-slate-900 mt-1 tabular-nums">
            {totalPatients} Profiles
          </h4>
          <span className="text-[11px] text-slate-400">Regular clinic &amp; Udhaar customers</span>
        </div>

        <div className="p-4 pro-card">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Cumulative Dispensed Value
          </span>
          <h4 className="text-xl font-black text-[#0F766E] mt-1 tabular-nums">
            {formatPKR(totalCustomerVolume)}
          </h4>
          <span className="text-[11px] text-slate-400">Lifetime purchases by registered customers</span>
        </div>
      </div>

      {/* Search Bar */}
      <div className="p-3.5 pro-card">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search customer name, mobile number, address, or ID..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500 min-h-[40px]"
          />
        </div>
      </div>

      {/* MOBILE CUSTOMER CARDS (<768px) */}
      <div className="md:hidden space-y-3">
        {filteredCustomers.length === 0 ? (
          <div className="py-12 text-center text-slate-400 pro-card">
            <Users className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="text-xs">No customers found matching your search.</p>
          </div>
        ) : (
          filteredCustomers.map(({ customer: cust, summary }) => (
            <div key={cust.id} className="pro-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-emerald-100 text-[#0F766E] font-bold flex items-center justify-center text-xs shrink-0">
                    {(cust.name || 'C').charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h4 className="font-bold text-sm text-slate-900 truncate">{cust.name}</h4>
                      <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${statusBadge(summary.accountStatus)}`}>
                        {summary.accountStatus}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 font-mono">
                      {cust.phone?.trim() || 'No mobile number'}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {cust.address?.trim() || 'No address provided'}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-[10px] text-slate-400 uppercase block">Outstanding</span>
                  <span
                    className={`font-mono font-black text-sm tabular-nums ${
                      summary.outstandingBalance > 0.01 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatPKR(summary.outstandingBalance)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100 tabular-nums">
                <div>
                  <span className="text-[10px] text-slate-400 block">Purchases</span>
                  <strong className="font-mono text-slate-900">{formatPKR(summary.totalPurchases)}</strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">Received</span>
                  <strong className="font-mono text-emerald-700">{formatPKR(summary.totalPaymentsReceived)}</strong>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 block">Last Activity</span>
                  <strong className="font-mono text-slate-700">{summary.lastTransactionDate || 'No tx yet'}</strong>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {summary.outstandingBalance > 0.01 && (
                  <button
                    type="button"
                    onClick={() => setReceiveCustomer(cust)}
                    className="flex-1 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-xs flex items-center justify-center gap-1 min-h-[42px]"
                  >
                    <Banknote className="w-3.5 h-3.5" /> Pay
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLedgerCustomer(cust)}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#0F766E] font-bold text-xs flex items-center justify-center gap-1.5 min-h-[42px]"
                >
                  <BookOpen className="w-4 h-4" /> Ledger
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenEdit(cust)}
                  className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 min-h-[42px] min-w-[42px] flex items-center justify-center"
                  title="Edit"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError('');
                    setDeleteTarget(cust);
                  }}
                  className="p-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 min-h-[42px] min-w-[42px] flex items-center justify-center"
                  title="Delete"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* DESKTOP CUSTOMERS TABLE (>=768px) */}
      <div className="hidden md:block pro-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold uppercase text-[10px] tracking-wider">
                <th className="py-3 px-3">Customer Name</th>
                <th className="py-3 px-3">Mobile Number</th>
                <th className="py-3 px-3">Address</th>
                <th className="py-3 px-3 text-right">Total Purchases</th>
                <th className="py-3 px-3 text-right">Payments Recv</th>
                <th className="py-3 px-3 text-right">Outstanding</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    No customers found matching your search.
                  </td>
                </tr>
              ) : (
                filteredCustomers.map(({ customer: cust, summary }) => (
                  <tr key={cust.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-full bg-emerald-100 text-[#0F766E] font-bold flex items-center justify-center text-xs">
                          {(cust.name || 'C').charAt(0)}
                        </div>
                        <div>
                          <span className="font-bold text-slate-900 block">{cust.name || 'Customer'}</span>
                          <span className="text-[10px] text-slate-400 font-mono">ID: {cust.id}</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono font-semibold text-slate-700">
                      {cust.phone?.trim() || <span className="text-slate-400 italic font-sans font-normal">Optional</span>}
                    </td>
                    <td className="py-3 px-3 text-slate-600 max-w-[180px] truncate" title={cust.address || ''}>
                      {cust.address?.trim() || <span className="text-slate-400 italic">—</span>}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                      {formatPKR(summary.totalPurchases)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-700">
                      {formatPKR(summary.totalPaymentsReceived)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold">
                      {summary.outstandingBalance > 0.01 ? (
                        <span className="text-rose-700">{formatPKR(summary.outstandingBalance)}</span>
                      ) : (
                        <span className="text-emerald-700">Rs. 0.00</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold ${statusBadge(summary.accountStatus)}`}>
                        {summary.accountStatus}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {summary.outstandingBalance > 0.01 && (
                          <button
                            type="button"
                            onClick={() => setReceiveCustomer(cust)}
                            className="px-2 py-1 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-[11px] inline-flex items-center gap-1"
                          >
                            <Banknote className="w-3 h-3" /> Receive
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setLedgerCustomer(cust)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#0F766E] font-semibold text-[11px] inline-flex items-center gap-1"
                        >
                          <BookOpen className="w-3.5 h-3.5" /> Ledger
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(cust)}
                          className="p-1.5 text-slate-400 hover:text-[#0F766E] rounded-lg"
                          title="Edit"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError('');
                            setDeleteTarget(cust);
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                          title="Delete"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete Customer Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full max-h-[90dvh] overflow-y-auto p-5 border border-slate-200 shadow-2xl space-y-3 text-xs">
            <h4 className="font-bold text-sm text-slate-900">Delete Customer Account?</h4>
            <p className="text-slate-600">
              Remove <strong>{deleteTarget.name}</strong> from the customer directory?{' '}
              {Number(deleteTarget.outstandingBalance || 0) > 0.01
                ? isAdmin
                  ? `Warning: This customer has ${formatPKR(deleteTarget.outstandingBalance)} outstanding Udhaar balance, which will also be cleared.`
                  : 'Customers with an active Udhaar balance cannot be deleted by non-admin staff.'
                : 'Any orphan Udhaar recovery records for this customer will also be cleaned up.'}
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
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="flex-1 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold"
              >
                Delete Customer
              </button>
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
                {editingCustomer ? 'Edit Customer Information' : 'Register New Patient / Customer'}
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

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="e.g. Muhammad Usman / Haji Akram"
                  className="w-full p-2.5 border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Mobile Phone Number <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  placeholder="03XX-XXXXXXX (not compulsory)"
                  className="w-full p-2.5 border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Email Address <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="patient@gmail.com"
                  className="w-full p-2.5 border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Address / Clinic Location <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={e => setAddress(e.target.value)}
                  placeholder="House #, Street, Block, Mohalla"
                  className="w-full p-2.5 border border-slate-200 rounded-xl"
                />
              </div>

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
                  className="flex-1 py-2.5 bg-[#0F766E] hover:bg-[#0D655E] text-white rounded-xl font-bold"
                >
                  {editingCustomer ? 'Save Updates' : 'Save Customer Profile'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Shared Modals */}
      <ReceivePaymentModal
        isOpen={Boolean(receiveCustomer)}
        onClose={() => setReceiveCustomer(null)}
        customer={receiveCustomer}
        onSuccess={(payment, updatedCustomer) => setReceiptData({ payment, customer: updatedCustomer })}
      />

      <PaymentReceiptModal
        isOpen={Boolean(receiptData)}
        onClose={() => setReceiptData(null)}
        payment={receiptData?.payment || null}
        customer={receiptData?.customer || null}
        settings={settings}
      />

      <CustomerLedgerModal
        isOpen={Boolean(ledgerCustomer)}
        onClose={() => setLedgerCustomer(null)}
        customer={ledgerCustomer}
        settings={settings}
        onReceivePayment={cust => {
          setLedgerCustomer(null);
          setReceiveCustomer(cust);
        }}
      />
    </div>
  );
};
