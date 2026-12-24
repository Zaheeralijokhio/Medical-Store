/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  SlidersHorizontal,
  Plus,
  AlertTriangle,
  History,
  CheckCircle2,
  Edit2,
  Trash2,
  ShieldCheck,
  Search,
  X,
  FileText,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { OWNER_ACCOUNT } from '../../data/initialData';
import { AdjustmentType, StockAdjustment } from '../../types/pharmacy';

export const StockAdjustmentView: React.FC = () => {
  const {
    medicines,
    adjustments,
    recordStockAdjustment,
    updateStockAdjustment,
    deleteStockAdjustment,
  } = useStore();
  const { currentUser } = useAuth();
  const isAdmin = currentUser?.role === 'admin' || currentUser?.id === OWNER_ACCOUNT.id;

  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [selectedMedId, setSelectedMedId] = useState(medicines[0]?.id || '');
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [adjustedQty, setAdjustedQty] = useState<number>(-1);
  const [adjustmentType, setAdjustmentType] = useState<AdjustmentType>('damage');
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState('');
  const [searchLog, setSearchLog] = useState('');
  const [editingLog, setEditingLog] = useState<StockAdjustment | null>(null);
  const [editQty, setEditQty] = useState<number>(0);
  const [editType, setEditType] = useState<AdjustmentType>('damage');
  const [editReason, setEditReason] = useState('');
  const [editError, setEditError] = useState('');
  const [confirmDeleteLog, setConfirmDeleteLog] = useState<StockAdjustment | null>(null);

  const selectedMed = medicines.find(m => m.id === selectedMedId);
  const activeBatches = selectedMed?.batches || [];
  const selectedBatch = activeBatches.find(b => b.id === selectedBatchId) || activeBatches[0];

  const handleOpenModal = () => {
    if (medicines.length > 0) {
      setSelectedMedId(medicines[0].id);
      if ((medicines[0].batches || []).length > 0) {
        setSelectedBatchId(medicines[0].batches[0].id);
      }
    }
    setAdjustedQty(-1);
    setAdjustmentType('damage');
    setReason('');
    setFormError('');
    setShowAdjustModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!selectedMed || !selectedBatch) {
      setFormError('Please select a valid medicine and batch.');
      return;
    }

    if (!reason.trim()) {
      setFormError('A clinical or inventory reason must be specified for the non-editable audit record.');
      return;
    }

    const res = recordStockAdjustment({
      medicineId: selectedMed.id,
      batchId: selectedBatch.id,
      adjustedQuantity: Number(adjustedQty),
      adjustmentType,
      reason: reason.trim(),
    });

    if (res.success) {
      setShowAdjustModal(false);
    } else {
      setFormError(res.error || 'Adjustment failed');
    }
  };

  const handleOpenEditModal = (log: StockAdjustment) => {
    setEditingLog(log);
    setEditQty(Number(log.adjustedQuantity || 0));
    setEditType(log.adjustmentType);
    setEditReason(log.reason || '');
    setEditError('');
  };

  const handleUpdateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLog) return;
    setEditError('');
    if (!editReason.trim()) {
      setEditError('A valid audit reason is required.');
      return;
    }
    const res = updateStockAdjustment(editingLog.id, {
      adjustedQuantity: Number(editQty),
      adjustmentType: editType,
      reason: editReason.trim(),
    });
    if (res.success) {
      setEditingLog(null);
    } else {
      setEditError(res.error || 'Update failed');
    }
  };

  const filteredLogs = adjustments.filter(adj => {
    if (!searchLog) return true;
    const q = searchLog.toLowerCase();
    return (
      String(adj.medicineName || '').toLowerCase().includes(q) ||
      String(adj.batchNumber || '').toLowerCase().includes(q) ||
      String(adj.reason || '').toLowerCase().includes(q) ||
      String(adj.performedByName || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pro-card p-4">
        <div>
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-[#0F766E]" />
            Stock Audit, Reconciliation &amp; Damage Records
          </h3>
          <p className="text-xs text-slate-500">
            Immutable audit trail for physical inventory counts, broken glass, leaked syrups, and expired disposals
          </p>
        </div>

        <button
          onClick={handleOpenModal}
          className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-xs shadow-xs transition-colors min-h-[42px]"
        >
          <Plus className="w-4 h-4" /> Perform Stock Adjustment
        </button>
      </div>

      {/* Audit Log Overview */}
      <div className="p-3.5 pro-card">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
          <input
            type="text"
            value={searchLog}
            onChange={e => setSearchLog(e.target.value)}
            placeholder="Search audit trail by medicine, batch number, reason, pharmacist..."
            className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base sm:text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500 min-h-[44px]"
          />
        </div>
      </div>

      {/* MOBILE AUDIT CARDS (<768px) */}
      <div className="md:hidden space-y-3">
        {filteredLogs.length === 0 ? (
          <div className="py-12 text-center text-slate-400 pro-card">
            <SlidersHorizontal className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="text-xs">No stock adjustments recorded. Inventory matches physical shelf counts.</p>
          </div>
        ) : (
          filteredLogs.map(log => (
            <div key={log.id} className="pro-card p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="font-bold text-sm text-slate-900 truncate">{log.medicineName}</h4>
                  <p className="text-[11px] font-mono text-[#0F766E] font-semibold">Batch: {log.batchNumber}</p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-lg text-xs font-mono font-bold tabular-nums shrink-0 ${
                    log.adjustedQuantity > 0
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {log.adjustedQuantity > 0 ? `+${log.adjustedQuantity}` : log.adjustedQuantity}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100 tabular-nums">
                <div className="min-w-0">
                  <span className="text-[10px] text-slate-400 block">Previous</span>
                  <strong className="font-mono text-slate-700">{log.previousQuantity}</strong>
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] text-slate-400 block">New Stock</span>
                  <strong className="font-mono text-slate-900">{log.newQuantity}</strong>
                </div>
                <div className="text-right min-w-0">
                  <span className="text-[10px] text-slate-400 block">Type</span>
                  <strong className="uppercase text-[10px] text-slate-700 break-words leading-tight block">{(log.adjustmentType || 'correction').replace(/_/g, ' ')}</strong>
                </div>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed break-words">{log.reason}</p>
              <div className="space-y-2 pt-1.5 border-t border-slate-100">
                <p className="text-[11px] text-slate-500 font-mono leading-snug break-words">
                  {log.timestamp} · By {log.performedByName}
                </p>
                {isAdmin && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(log)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-[#0F766E] border border-teal-200 font-bold text-xs transition-colors"
                    >
                      <Edit2 className="w-3.5 h-3.5" /> Update
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteLog(log)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* DESKTOP ADJUSTMENTS TABLE (>=768px) */}
      <div className="hidden md:block pro-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold uppercase text-[10px] tracking-wider">
                <th className="py-3 px-3">Date &amp; Timestamp</th>
                <th className="py-3 px-3">Medicine Formulation</th>
                <th className="py-3 px-3">Batch Number</th>
                <th className="py-3 px-3 text-center">Previous Qty</th>
                <th className="py-3 px-3 text-center">Change</th>
                <th className="py-3 px-3 text-center">New Qty</th>
                <th className="py-3 px-3">Adjustment Type</th>
                <th className="py-3 px-3">Audit Reason</th>
                <th className="py-3 px-3">Performed By</th>
                {isAdmin && <th className="py-3 px-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 10 : 9} className="py-12 text-center text-slate-400">
                    No stock adjustments recorded. Inventory matches physical shelf counts.
                  </td>
                </tr>
              ) : (
                filteredLogs.map(log => (
                  <tr key={log.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {log.timestamp}
                    </td>
                    <td className="py-3 px-3 font-bold text-slate-900">
                      {log.medicineName}
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-[#0F766E]">
                      {log.batchNumber}
                    </td>
                    <td className="py-3 px-3 text-center font-mono tabular-nums text-slate-600">
                      {log.previousQuantity}
                    </td>
                    <td className="py-3 px-3 text-center font-mono tabular-nums font-bold">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] ${
                          log.adjustedQuantity > 0
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {log.adjustedQuantity > 0 ? `+${log.adjustedQuantity}` : log.adjustedQuantity}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center font-mono tabular-nums font-bold text-slate-900">
                      {log.newQuantity}
                    </td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 uppercase">
                        {(log.adjustmentType || 'correction').replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-slate-700 max-w-xs">
                      {log.reason}
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-800">
                      {log.performedByName}
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(log)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#0F766E] border border-teal-200 font-bold text-[11px]"
                            title="Update adjustment"
                          >
                            <Edit2 className="w-3 h-3" /> Update
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteLog(log)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-[11px]"
                            title="Delete adjustment"
                          >
                            <Trash2 className="w-3 h-3" /> Delete
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Perform Adjustment Modal */}
      {showAdjustModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-4 sm:p-5 border border-slate-200 shadow-2xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-teal-600 shrink-0" /> Stock Adjustment Protocol
              </h4>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowAdjustModal(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Select Medicine Formulation *</label>
                <select
                  value={selectedMedId}
                  onChange={e => {
                    setSelectedMedId(e.target.value);
                    const m = medicines.find(med => med.id === e.target.value);
                    if (m && (m.batches || []).length > 0) {
                      setSelectedBatchId(m.batches[0].id);
                    }
                  }}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl text-base sm:text-xs font-semibold"
                >
                  {medicines.map(m => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.strength}) - Available: {m.totalQuantity}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Select Specific Batch *</label>
                <select
                  value={selectedBatchId || selectedBatch?.id}
                  onChange={e => setSelectedBatchId(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl text-base sm:text-xs font-mono font-bold"
                >
                  {activeBatches.map(b => (
                    <option key={b.id} value={b.id}>
                      Batch: {b.batchNumber} (Current Qty: {b.quantity} | Exp: {b.expiryDate})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Adjustment Reason Category *</label>
                <select
                  value={adjustmentType}
                  onChange={e => setAdjustmentType(e.target.value as AdjustmentType)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl text-base sm:text-xs font-bold"
                >
                  <option value="damage">Damaged Medicine / Broken Packaging</option>
                  <option value="expired">Expired Stock Removal (Safe Disposal)</option>
                  <option value="missing">Missing / Pilferage Shortage</option>
                  <option value="physical_verification">Physical Stock Count Reconciliation</option>
                  <option value="increase">Stock Inward / Unrecorded Inventory</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Quantity Change (+ to increase, - to decrease) *
                </label>
                <input
                  type="number"
                  required
                  value={adjustedQty}
                  onChange={e => setAdjustedQty(parseInt(e.target.value) || 0)}
                  placeholder="-5"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl font-mono font-bold text-base sm:text-sm"
                />
                <span className="text-[11px] text-slate-400 mt-1 block leading-snug">
                  Current batch stock: <strong>{selectedBatch?.quantity || 0}</strong>. Resulting stock will be:{' '}
                  <strong className="text-slate-900">
                    {Math.max(0, (selectedBatch?.quantity || 0) + Number(adjustedQty))}
                  </strong>
                </span>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Audit Justification & Memo *</label>
                <textarea
                  rows={2}
                  required
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  placeholder="e.g. Amber bottle broke during shelf restocking; physical audit verified."
                  className="w-full p-3 border border-slate-200 rounded-xl text-base sm:text-xs"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAdjustModal(false)}
                  className="w-full sm:flex-1 min-h-[44px] py-2.5 bg-slate-100 rounded-xl font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="w-full sm:flex-1 min-h-[44px] py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-bold"
                >
                  Commit Adjustment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin-Only Update Stock Adjustment Modal */}
      {isAdmin && editingLog && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-4 sm:p-5 border border-slate-200 shadow-2xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-[#0F766E] shrink-0" /> Update Stock Audit Record
              </h4>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setEditingLog(null)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{editError}</span>
              </div>
            )}

            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-bold text-slate-900 text-xs break-words">{editingLog.medicineName}</div>
              <div className="text-[11px] font-mono text-[#0F766E]">
                Batch: {editingLog.batchNumber} · Original Prev Stock: {editingLog.previousQuantity}
              </div>
            </div>

            <form onSubmit={handleUpdateSubmit} className="space-y-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Adjustment Reason Category *</label>
                <select
                  value={editType}
                  onChange={e => setEditType(e.target.value as AdjustmentType)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl text-base sm:text-xs font-bold"
                >
                  <option value="damage">Damaged Medicine / Broken Packaging</option>
                  <option value="expired">Expired Stock Removal (Safe Disposal)</option>
                  <option value="missing">Missing / Pilferage Shortage</option>
                  <option value="physical_verification">Physical Stock Count Reconciliation</option>
                  <option value="increase">Stock Inward / Unrecorded Inventory</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Quantity Change (+ to increase, - to decrease) *
                </label>
                <input
                  type="number"
                  required
                  value={editQty}
                  onChange={e => setEditQty(parseInt(e.target.value, 10) || 0)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl font-mono font-bold text-base sm:text-sm"
                />
                <span className="text-[11px] text-slate-500 mt-1 block leading-snug">
                  Record New Stock will be:{' '}
                  <strong className="text-slate-900">
                    {Math.max(0, Number(editingLog.previousQuantity || 0) + Number(editQty || 0))}
                  </strong>
                  {' '}(inventory batch quantity adjusts automatically by{' '}
                  <strong>
                    {(() => {
                      const oldD = Number(editingLog.newQuantity) - Number(editingLog.previousQuantity);
                      const diff = Number(editQty || 0) - oldD;
                      return diff > 0 ? `+${diff}` : diff;
                    })()}
                  </strong>
                  )
                </span>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Audit Justification &amp; Memo *</label>
                <textarea
                  rows={2}
                  required
                  value={editReason}
                  onChange={e => setEditReason(e.target.value)}
                  className="w-full p-3 border border-slate-200 rounded-xl text-base sm:text-xs"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingLog(null)}
                  className="w-full sm:flex-1 min-h-[44px] py-2.5 bg-slate-100 rounded-xl font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="w-full sm:flex-1 min-h-[44px] py-2.5 bg-[#0F766E] hover:bg-[#0D655E] text-white rounded-xl font-bold"
                >
                  Save Update
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin-Only Confirm Delete Modal */}
      {isAdmin && confirmDeleteLog && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-4 sm:p-5 border border-slate-200 shadow-2xl space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h4 className="font-bold text-sm text-slate-900">Delete Stock Audit Record?</h4>
                <p className="text-slate-600 mt-1 leading-relaxed break-words">
                  Are you sure you want to delete the adjustment for{' '}
                  <strong>{confirmDeleteLog.medicineName}</strong> (Batch{' '}
                  <strong className="font-mono">{confirmDeleteLog.batchNumber}</strong>,{' '}
                  <strong className="font-mono">
                    {confirmDeleteLog.adjustedQuantity > 0
                      ? `+${confirmDeleteLog.adjustedQuantity}`
                      : confirmDeleteLog.adjustedQuantity}
                  </strong>
                  )? Deleting this record will reverse its stock change back on the batch.
                </p>
              </div>
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmDeleteLog(null)}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteStockAdjustment(confirmDeleteLog.id);
                  setConfirmDeleteLog(null);
                }}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
              >
                Yes, Delete Record
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
