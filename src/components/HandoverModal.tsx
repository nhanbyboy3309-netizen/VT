import React, { useState, useEffect } from 'react';
import { Document, HandoverEntry } from '../types';
import { apiService } from '../services/apiService';
import { formatDate } from '../lib/utils';
import { X, Send, Plus, CheckCircle2, Clock, UserCheck } from 'lucide-react';
import { motion } from 'motion/react';

interface Props {
  document: Document;
  onClose: () => void;
}

const CUSTOM_RECIPIENT = '__custom__';

export default function HandoverModal({ document: doc, onClose }: Props) {
  const [handovers, setHandovers] = useState<HandoverEntry[]>(doc.handovers || []);
  const [assignableUsers, setAssignableUsers] = useState<any[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [customRecipient, setCustomRecipient] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [receivingId, setReceivingId] = useState<string | null>(null);
  const [receivingEntryId, setReceivingEntryId] = useState<string | null>(null);
  const [receivedByInput, setReceivedByInput] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    apiService.getAssignableUsers().then((users: any[]) => {
      setAssignableUsers(users);
      // Pre-select the staff member who originally created/submitted the
      // document — in practice they're almost always who the stamped hard
      // copy gets handed back to.
      const creator = users.find((u: any) => u.id === doc.createdBy);
      setSelectedUserId(creator ? String(creator.id) : '');
    }).catch(() => {});
  }, []);

  const recipientName = selectedUserId === CUSTOM_RECIPIENT
    ? customRecipient.trim()
    : (assignableUsers.find(u => String(u.id) === selectedUserId)?.full_name
        || assignableUsers.find(u => String(u.id) === selectedUserId)?.username
        || '');

  const handleAdd = async () => {
    if (!recipientName) { setError('Vui lòng chọn hoặc nhập tên nơi nhận'); return; }
    setSubmitting(true);
    setError('');
    try {
      const entry = await apiService.addHandover(doc.id!, { recipientName, note: note.trim() });
      setHandovers(prev => [...prev, entry]);
      setCustomRecipient('');
      setNote('');
    } catch (err: any) {
      setError(err.message || 'Lỗi khi ghi sổ chuyển giao');
    } finally {
      setSubmitting(false);
    }
  };

  const startMarkReceived = (h: HandoverEntry) => {
    setReceivingEntryId(h.id);
    setReceivedByInput(h.recipientName);
  };

  const confirmMarkReceived = async (h: HandoverEntry) => {
    setReceivingId(h.id);
    try {
      const updated = await apiService.markHandoverReceived(doc.id!, h.id, { receivedBy: receivedByInput.trim() || h.recipientName });
      setHandovers(prev => prev.map(x => x.id === h.id ? updated : x));
      setReceivingEntryId(null);
    } catch (err: any) {
      alert(err.message || 'Lỗi khi cập nhật ký nhận');
    } finally {
      setReceivingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="relative bg-white rounded-[32px] w-full max-w-xl overflow-hidden shadow-2xl flex flex-col max-h-[85vh]"
      >
        <div className="p-8 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-indigo-50 rounded-2xl flex items-center justify-center">
              <Send className="w-6 h-6 text-indigo-600" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-slate-900">Sổ chuyển giao / ký nhận</h3>
              <p className="text-xs text-slate-400 font-medium">{doc.number} — {doc.title}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-50 rounded-xl transition-colors">
            <X className="w-5 h-5 text-slate-400" />
          </button>
        </div>

        <div className="p-8 space-y-5 overflow-y-auto">
          <div className="flex gap-2">
            <select
              value={selectedUserId}
              onChange={e => setSelectedUserId(e.target.value)}
              className="flex-1 bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10"
            >
              <option value="">-- Chọn người nhận --</option>
              {assignableUsers.map((u: any) => (
                <option key={u.id} value={String(u.id)}>
                  {u.full_name || u.username}{u.id === doc.createdBy ? ' (người tạo văn bản)' : ''}
                </option>
              ))}
              <option value={CUSTOM_RECIPIENT}>Khác (nhập tay)...</option>
            </select>
            {selectedUserId === CUSTOM_RECIPIENT && (
              <input
                value={customRecipient}
                onChange={e => setCustomRecipient(e.target.value)}
                placeholder="Tên nơi nhận"
                className="flex-1 bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10"
              />
            )}
            <input
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="Ghi chú (tùy chọn)"
              className="flex-1 bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10"
            />
            <button
              onClick={handleAdd}
              disabled={submitting}
              className="px-4 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 transition-all flex items-center gap-1.5 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" /> Giao
            </button>
          </div>
          {error && <p className="text-xs text-red-500 font-medium">{error}</p>}

          <div className="space-y-3">
            {handovers.length === 0 && (
              <p className="text-xs text-slate-400 italic text-center py-6">Chưa có lượt chuyển giao nào được ghi nhận.</p>
            )}
            {[...handovers].reverse().map(h => (
              <div key={h.id} className="p-4 bg-slate-50 rounded-2xl space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">{h.recipientName}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      Giao bởi {h.sentByName || 'Hệ thống'} · {formatDate(h.sentAt)}
                      {h.note && <> · {h.note}</>}
                    </p>
                  </div>
                  {h.receivedAt ? (
                    <span className="text-[10px] font-bold px-2.5 py-1.5 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center gap-1.5 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {h.receivedBy} · {formatDate(h.receivedAt)}
                    </span>
                  ) : receivingEntryId !== h.id ? (
                    <button
                      onClick={() => startMarkReceived(h)}
                      className="text-[10px] font-bold px-2.5 py-1.5 rounded-full bg-amber-50 text-amber-700 border border-amber-100 hover:bg-amber-100 transition-all flex items-center gap-1.5 shrink-0"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      Chưa ký nhận — bấm để xác nhận
                    </button>
                  ) : null}
                </div>
                {receivingEntryId === h.id && (
                  <div className="flex gap-2">
                    <input
                      value={receivedByInput}
                      onChange={e => setReceivedByInput(e.target.value)}
                      placeholder="Tên người ký nhận"
                      className="flex-1 bg-white border border-slate-200 py-2 px-3 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10"
                    />
                    <button
                      onClick={() => confirmMarkReceived(h)}
                      disabled={receivingId === h.id}
                      className="px-3 bg-emerald-600 text-white rounded-xl text-[10px] font-bold uppercase hover:bg-emerald-700 transition-all disabled:opacity-50 flex items-center gap-1.5"
                    >
                      <UserCheck className="w-3.5 h-3.5" /> Xác nhận
                    </button>
                    <button
                      onClick={() => setReceivingEntryId(null)}
                      className="px-3 text-slate-400 text-[10px] font-bold uppercase hover:text-slate-600 transition-all"
                    >
                      Hủy
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
