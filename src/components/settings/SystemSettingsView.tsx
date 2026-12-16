/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Settings,
  Building,
  Save,
  RotateCcw,
  Download,
  Upload,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Percent,
  FileText,
  DollarSign,
  KeyRound,
  Database,
  RefreshCw,
  HardDrive,
  Users,
  Lock,
  AlertTriangle,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { getStoreTodayDateStr } from '../../utils/helpers';
import { StoreSettings, User, BackupSnapshot } from '../../types/pharmacy';

export const SystemSettingsView: React.FC = () => {
  const {
    settings,
    updateSettings,
    resetToDemoData,
    medicines,
    sales,
    saleReturns,
    purchases,
    suppliers,
    customers,
    expenses,
    payments,
    adjustments,
    stockTransactions,
    auditLogs,
    backupSnapshots,
    fetchBackupSnapshots,
    createInstantSnapshot,
    restoreSnapshot,
  } = useStore();

  const { availableUsers, syncStaffList, isAdmin } = useAuth();

  const [form, setForm] = useState<StoreSettings>({ ...settings });
  const [hasUnsavedFormEdits, setHasUnsavedFormEdits] = useState(false);
  const [hasUnsavedStaffEdits, setHasUnsavedStaffEdits] = useState(false);
  const [successSaved, setSuccessSaved] = useState(false);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [snapshotToast, setSnapshotToast] = useState('');
  const [snapshotError, setSnapshotError] = useState('');
  const [confirmRestoreFilename, setConfirmRestoreFilename] = useState<string | null>(null);
  const [dbStatus, setDbStatus] = useState<{
    storageEngine: string;
    sqliteConnected?: boolean;
    mongoConfigured?: boolean;
    mongoConnected?: boolean;
    mongoDbName?: string;
    lastMongoSyncAt?: string | null;
    localFilePath?: string;
    lastUpdated: string;
    counts?: {
      staffAccounts: number;
      medicines: number;
      sales: number;
      purchases: number;
      suppliers: number;
      customers: number;
      expenses: number;
    };
  } | null>(null);
  const [syncingDb, setSyncingDb] = useState(false);

  // Staff PINs editable state
  const [staffUsers, setStaffUsers] = useState<User[]>(availableUsers);

  const fetchDbStatus = async () => {
    try {
      const res = await fetch('/api/db-status');
      if (res.ok) {
        const data = await res.json();
        setDbStatus(data);
      }
    } catch {}
  };

  useEffect(() => {
    fetchBackupSnapshots();
    fetchDbStatus();
  }, []);

  useEffect(() => {
    if (!hasUnsavedFormEdits) {
      setForm({ ...settings });
    }
  }, [settings, hasUnsavedFormEdits]);

  useEffect(() => {
    if (!hasUnsavedStaffEdits) {
      setStaffUsers(availableUsers);
    }
  }, [availableUsers, hasUnsavedStaffEdits]);

  const handleForceDatabaseSync = async () => {
    setSyncingDb(true);
    try {
      const res = await fetch('/api/db-sync-now', { method: 'POST' });
      if (res.ok) {
        await fetchDbStatus();
        setSnapshotToast('All store & staff data synced to database!');
        setTimeout(() => setSnapshotToast(''), 4000);
      }
    } catch {}
    setSyncingDb(false);
  };

  const handleChange = (field: keyof StoreSettings, value: any) => {
    setHasUnsavedFormEdits(true);
    setForm(prev => ({ ...prev, [field]: value }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings(form);
    syncStaffList(staffUsers);
    setHasUnsavedFormEdits(false);
    setHasUnsavedStaffEdits(false);
    setSuccessSaved(true);
    setTimeout(() => setSuccessSaved(false), 3000);
  };

  const handleStaffPinChange = (userId: string, newPin: string) => {
    setHasUnsavedStaffEdits(true);
    setStaffUsers(prev =>
      prev.map(u => (u.id === userId ? { ...u, pin: newPin.slice(0, 4) } : u))
    );
  };

  const handleStaffPricePermChange = (userId: string, canModify: boolean) => {
    setHasUnsavedStaffEdits(true);
    setStaffUsers(prev =>
      prev.map(u =>
        u.id === userId
          ? {
              ...u,
              permissions: {
                ...u.permissions,
                canModifyPrices: canModify,
              },
            }
          : u
      )
    );
  };

  const handleCreateSnapshot = async () => {
    setSnapshotLoading(true);
    setSnapshotError('');
    try {
      const success = await createInstantSnapshot();
      if (success) {
        setSnapshotToast('New snapshot created successfully on server disk!');
        await fetchBackupSnapshots();
      } else {
        setSnapshotError('Failed to create snapshot');
      }
    } catch {
      setSnapshotError('Error creating snapshot');
    } finally {
      setSnapshotLoading(false);
      setTimeout(() => setSnapshotToast(''), 4000);
    }
  };

  const handleRestore = (filename: string) => {
    setSnapshotError('');
    setConfirmRestoreFilename(filename);
  };

  const executeRestore = async () => {
    if (!confirmRestoreFilename) return;
    const filename = confirmRestoreFilename;
    setConfirmRestoreFilename(null);
    setSnapshotLoading(true);
    setSnapshotError('');
    try {
      const success = await restoreSnapshot(filename);
      if (success) {
        setSnapshotToast(`Snapshot restored successfully! Reloading data...`);
        setTimeout(() => window.location.reload(), 1500);
      } else {
        setSnapshotError('Failed to restore snapshot');
      }
    } catch {
      setSnapshotError('Error during restoration');
    } finally {
      setSnapshotLoading(false);
    }
  };

  // Export full JSON database backup
  const handleExportBackup = () => {
    const backupData = {
      version: '2.1',
      exportedAt: new Date().toISOString(),
      settings: form,
      staff: staffUsers,
      medicines,
      sales,
      saleReturns,
      purchases,
      suppliers,
      customers,
      expenses,
      payments,
      adjustments,
      stockTransactions,
      auditLogs,
    };

    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `PharmaCare_Backup_${getStoreTodayDateStr()}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pro-card p-4">
        <div>
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <Settings className="w-5 h-5 text-[#0F766E]" />
            Pharmacy Profile, Security &amp; Disaster Recovery
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            DRAP Drug Licensing, NTN tax registrations, staff PIN security, and Hostinger / Server database sync
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleForceDatabaseSync}
            disabled={syncingDb}
            className="min-h-[40px] flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-xs transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingDb ? 'animate-spin' : ''}`} />
            Sync Database Now
          </button>

          <button
            onClick={handleExportBackup}
            className="min-h-[40px] flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" /> Export JSON
          </button>
        </div>
      </div>

      {/* Live Database Storage Architecture Status Card */}
      <div className="bg-[#0B191E] text-white rounded-2xl border border-emerald-500/25 p-4 sm:p-5 shadow-md space-y-3 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-emerald-400 shrink-0" />
            <div>
              <h4 className="font-black text-sm text-white">
                Where Your Pharmacy Database Is Stored (Dual-Layer Persistence)
              </h4>
              <p className="text-[11px] text-slate-300">
                Every staff account, medicine, invoice, and supplier is automatically saved in real time
              </p>
            </div>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0 w-fit ${
              dbStatus?.sqliteConnected || dbStatus?.storageEngine === 'hostinger_sqlite' || dbStatus?.mongoConnected
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'bg-teal-500/20 text-teal-300 border border-teal-500/40'
            }`}
          >
            {dbStatus?.sqliteConnected || dbStatus?.storageEngine === 'hostinger_sqlite'
              ? 'Connected: Hostinger SQLite SQL Database (18 Tables)'
              : dbStatus?.mongoConnected
              ? 'Connected: MongoDB Atlas + Server Disk'
              : 'Active: Live Server Database'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 block">
              1. Primary Relational SQL Database
            </span>
            <p className="text-xs font-bold text-white">
              Engine:{' '}
              <code className="text-emerald-300">
                {dbStatus?.sqliteConnected || dbStatus?.storageEngine === 'hostinger_sqlite'
                  ? 'SQLite 3 (WAL Mode • 18 Relational Tables)'
                  : dbStatus?.mongoConnected
                  ? dbStatus?.mongoDbName || 'pharmacare_erp'
                  : 'Express Server JSON + Cloud SQL'}
              </code>
            </p>
            <p className="text-[11px] text-slate-300">
              {dbStatus?.sqliteConnected || dbStatus?.storageEngine === 'hostinger_sqlite'
                ? `Live automatic sync active on Hostinger (${dbStatus.lastUpdated ? new Date(dbStatus.lastUpdated).toLocaleTimeString() : 'Active'}). All staff & owner actions persist immediately.`
                : dbStatus?.mongoConnected
                ? `Live synced with MongoDB cluster (${dbStatus.lastMongoSyncAt ? new Date(dbStatus.lastMongoSyncAt).toLocaleTimeString() : 'Active'}).`
                : 'All medicines, batches, staff accounts, sales, and ledgers automatically sync to the backend database.'}
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-teal-300 block">
              2. Database Location &amp; Live Record Counts
            </span>
            <p className="text-xs font-bold text-white">
              Storage:{' '}
              <code className="text-emerald-300">
                {dbStatus?.sqliteConnected || dbStatus?.storageEngine === 'hostinger_sqlite'
                  ? 'api/data/pharmacy.sqlite'
                  : dbStatus?.localFilePath || 'data/pharmacy_database.json'}
              </code>
            </p>
            <p className="text-[11px] text-slate-300 tabular-nums">
              Saved records: <strong>{dbStatus?.counts?.staffAccounts ?? availableUsers.length}</strong> Staff Accounts •{' '}
              <strong>{dbStatus?.counts?.medicines ?? medicines.length}</strong> Medicines •{' '}
              <strong>{dbStatus?.counts?.sales ?? sales.length}</strong> Sales
            </p>
          </div>
        </div>
      </div>

      {successSaved && (
        <div className="p-3 bg-emerald-600 text-white text-xs font-bold rounded-xl shadow-md flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-200" />
          <span>System configuration and staff security settings saved successfully!</span>
        </div>
      )}

      {snapshotToast && (
        <div className="p-3 bg-teal-600 text-white text-xs font-bold rounded-xl shadow-md flex items-center gap-2 animate-in fade-in">
          <Database className="w-4 h-4 text-teal-200" />
          <span>{snapshotToast}</span>
        </div>
      )}

      {/* Main Settings Form */}
      <form onSubmit={handleSave} className="space-y-4 text-xs">
        {/* Pharmacy Identity Card */}
        <div className="pro-card p-4 sm:p-5 space-y-4">
          <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2 border-b border-slate-100 pb-2">
            <Building className="w-4 h-4 text-[#0F766E]" /> 1. Store Legal Profile &amp; Contact Details
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Medical Store Name *</label>
              <input
                type="text"
                required
                value={form.storeName}
                onChange={e => handleChange('storeName', e.target.value)}
                className="w-full min-h-[40px] p-2.5 border border-slate-200 rounded-xl font-bold text-sm"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Tagline / Motto</label>
              <input
                type="text"
                value={form.storeTagline}
                onChange={e => handleChange('storeTagline', e.target.value)}
                className="w-full min-h-[40px] p-2.5 border border-slate-200 rounded-xl"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Drug License # (DRAP Registered) *</label>
              <input
                type="text"
                required
                value={form.drugLicenseNumber}
                onChange={e => handleChange('drugLicenseNumber', e.target.value)}
                className="w-full min-h-[40px] p-2.5 border border-slate-200 rounded-xl font-mono font-bold text-teal-800"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Tax Registration (NTN / STRN) *</label>
              <input
                type="text"
                required
                value={form.taxRegistrationNumber}
                onChange={e => handleChange('taxRegistrationNumber', e.target.value)}
                className="w-full min-h-[40px] p-2.5 border border-slate-200 rounded-xl font-mono"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Official Contact Phones *</label>
              <input
                type="text"
                required
                value={form.phone}
                onChange={e => handleChange('phone', e.target.value)}
                className="w-full min-h-[40px] p-2.5 border border-slate-200 rounded-xl"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Official Email Address</label>
              <input
                type="email"
                value={form.email}
                onChange={e => handleChange('email', e.target.value)}
                className="w-full min-h-[40px] p-2.5 border border-slate-200 rounded-xl"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="font-semibold text-slate-700 block mb-1">Physical Store Address *</label>
              <input
                type="text"
                required
                value={form.storeAddress}
                onChange={e => handleChange('storeAddress', e.target.value)}
                className="w-full min-h-[40px] p-2.5 border border-slate-200 rounded-xl"
              />
            </div>
          </div>
        </div>

        {/* Currency & Operating Regional Parameters */}
        <div className="pro-card p-4 sm:p-5 space-y-4">
          <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2 border-b border-slate-100 pb-2">
            <DollarSign className="w-4 h-4 text-emerald-600" /> 2. Currency, Timezone &amp; Sales Tax (Pakistan Standard)
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Operating Currency</label>
              <input
                type="text"
                disabled
                value={`${form.currency} (${form.currencySymbol})`}
                className="w-full min-h-[40px] p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-slate-600"
              />
              <span className="text-[10px] text-slate-400 mt-1 block">Default: Pakistani Rupee (PKR / Rs.)</span>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Regional Timezone</label>
              <input
                type="text"
                disabled
                value={form.timezone}
                className="w-full min-h-[40px] p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-slate-600"
              />
              <span className="text-[10px] text-slate-400 mt-1 block">Default: Asia/Karachi (PKT GMT+5)</span>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Retail Sales Tax Rate (%)</label>
              <div className="relative">
                <Percent className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
                <input
                  type="number"
                  min="0"
                  max="25"
                  step="0.5"
                  value={form.taxRatePercentage}
                  onChange={e => handleChange('taxRatePercentage', parseFloat(e.target.value) || 0)}
                  className="w-full min-h-[40px] p-2.5 border border-slate-200 rounded-xl font-mono font-bold text-slate-900"
                />
              </div>
              <span className="text-[10px] text-slate-400 mt-1 block">Essential medicines in Pakistan are zero-rated (0%).</span>
            </div>
          </div>
        </div>

        {/* Staff PIN & Role Access Control */}
        <div className="pro-card p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#0F766E]" /> 3. Employee 4-Digit Security PINs &amp; Price Permissions
            </h4>
            <span className="text-[11px] text-slate-500">
              Used for touch keypad login and cashier price alteration locks
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {staffUsers.map(user => (
              <div key={user.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      user.role === 'admin'
                        ? 'bg-[#0B191E] text-emerald-300 border border-emerald-500/30'
                        : user.role === 'pharmacist'
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-amber-600 text-white'
                    }`}
                  >
                    {(user.fullName || user.username || 'U').charAt(0)}
                  </div>
                  <div>
                    <span className="font-bold text-slate-900 block text-xs">{user.fullName || user.username}</span>
                    <span className="text-[11px] text-slate-500 block">
                      Username: <code className="text-teal-700 font-mono font-semibold">{user.username}</code> • Role: <strong className="capitalize">{user.role}</strong>
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  {/* PIN Input */}
                  <div>
                    <label className="text-[10px] text-slate-400 block font-semibold">4-Digit Security PIN</label>
                    <input
                      type="text"
                      maxLength={4}
                      value={user.pin || '1234'}
                      onChange={e => handleStaffPinChange(user.id, e.target.value)}
                      className="w-20 p-1.5 border border-slate-200 rounded-lg font-mono font-bold text-center text-xs tracking-widest bg-slate-50 focus:bg-white"
                    />
                  </div>

                  {/* Can Modify Prices Checkbox */}
                  <label className="flex items-center gap-1.5 cursor-pointer text-xs text-slate-700 pt-3">
                    <input
                      type="checkbox"
                      checked={user.role === 'admin' || !!user.permissions?.canModifyPrices}
                      disabled={user.role === 'admin'}
                      onChange={e => handleStaffPricePermChange(user.id, e.target.checked)}
                      className="rounded text-teal-600"
                    />
                    <span>Modify Official Prices</span>
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Rolling Backups & Disaster Recovery */}
        <div className="pro-card p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-[#0F766E]" /> 4. Local Disk Rolling Snapshots &amp; Disaster Recovery
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Server snapshots stored in <code className="font-mono text-teal-700">data/backups/</code> with 1-click restore
              </p>
            </div>

            <button
              type="button"
              disabled={snapshotLoading}
              onClick={handleCreateSnapshot}
              className="min-h-[40px] w-full sm:w-auto flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-xs shadow-xs transition-colors shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${snapshotLoading ? 'animate-spin' : ''}`} />
              <span>Create Snapshot Now</span>
            </button>
          </div>

          {snapshotError && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{snapshotError}</span>
            </div>
          )}

          {snapshotToast && (
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{snapshotToast}</span>
            </div>
          )}

          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {backupSnapshots.length === 0 ? (
              <div className="p-6 text-center text-slate-400">
                <Database className="w-8 h-8 mx-auto mb-1 opacity-30" />
                <p className="text-xs">No snapshot backups found. Click &quot;Create Snapshot Now&quot; to generate a fresh snapshot.</p>
              </div>
            ) : (
              backupSnapshots.map(snap => (
                <div key={snap.filename} className="p-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-xs text-slate-900 font-mono truncate">{snap.filename}</p>
                    <p className="text-[10px] text-slate-500 tabular-nums">
                      {new Date(snap.timestamp).toLocaleString()} • Size: {(snap.sizeBytes / 1024).toFixed(1)} KB
                      {snap.recordsCount && (
                        <span> • {snap.recordsCount.medicines} meds, {snap.recordsCount.sales} sales</span>
                      )}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={snapshotLoading}
                    onClick={() => handleRestore(snap.filename)}
                    className="min-h-[36px] px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-xs font-bold transition-colors shrink-0"
                  >
                    Restore
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Submit */}
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            className="w-full sm:w-auto min-h-[44px] flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-sm shadow-md shadow-teal-900/15 transition-all"
          >
            <Save className="w-4 h-4" /> Save System Settings &amp; Security
          </button>
        </div>
      </form>

      {/* Confirm Snapshot Restore Modal */}
      {confirmRestoreFilename && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full max-h-[90dvh] overflow-y-auto p-5 border border-slate-200 shadow-2xl space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-slate-900">Restore Server Snapshot?</h4>
                <p className="text-slate-600 mt-1 leading-relaxed">
                  CAUTION: Restoring snapshot <strong className="font-mono break-all">{confirmRestoreFilename}</strong> will overwrite active database records. Continue?
                </p>
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setConfirmRestoreFilename(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeRestore}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 font-bold text-white"
              >
                Restore Snapshot
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
