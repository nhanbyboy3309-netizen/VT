import React, { useState } from 'react';
import { Document, DestructionCouncilMember } from '../types';
import { apiService } from '../services/apiService';
import { X, Archive, Plus, Trash2, FileText } from 'lucide-react';
import { motion } from 'motion/react';

interface Props {
  documents: Document[];
  onClose: () => void;
  onSuccess: () => void;
}

export default function DestructionRecordModal({ documents, onClose, onSuccess }: Props) {
  const [recordNumber, setRecordNumber] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [reason, setReason] = useState('Hết thời hạn bảo quản theo quy định lưu trữ hiện hành');
  const [councilMembers, setCouncilMembers] = useState<DestructionCouncilMember[]>([{ name: '', title: '' }]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const updateMember = (i: number, field: keyof DestructionCouncilMember, value: string) => {
    setCouncilMembers(prev => prev.map((m, idx) => idx === i ? { ...m, [field]: value } : m));
  };

  const addMember = () => setCouncilMembers(prev => [...prev, { name: '', title: '' }]);
  const removeMember = (i: number) => setCouncilMembers(prev => prev.filter((_, idx) => idx !== i));

  const handleSubmit = async () => {
    setError('');
    if (!recordNumber.trim()) { setError('Vui lòng nhập số biên bản'); return; }
    const validMembers = councilMembers.filter(m => m.name.trim());
    if (validMembers.length === 0) { setError('Cần ít nhất một thành viên hội đồng'); return; }

    setSubmitting(true);
    try {
      await apiService.createDestructionRecord({
        recordNumber: recordNumber.trim(),
        date: new Date(date).toISOString(),
        reason: reason.trim(),
        councilMembers: validMembers,
        documentIds: documents.map(d => d.id!)
      });
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Lỗi khi lập biên bản hủy');
    } finally {
      setSubmitting(false);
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
        className="relative bg-white rounded-[32px] w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
      >
        <div className="p-8 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-red-50 rounded-2xl flex items-center justify-center">
              <Archive className="w-6 h-6 text-red-600" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-slate-900">Lập biên bản hủy tài liệu</h3>
              <p className="text-xs text-slate-400 font-medium">{documents.length} tài liệu hết thời hạn bảo quản</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-50 rounded-xl transition-colors">
            <X className="w-5 h-5 text-slate-400" />
          </button>
        </div>

        <div className="p-8 space-y-5 overflow-y-auto">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Số biên bản</label>
              <input value={recordNumber} onChange={e => setRecordNumber(e.target.value)} placeholder="Ví dụ: 01/BB-HTL/2026"
                className="w-full bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10" />
            </div>
            <div>
              <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Ngày lập biên bản</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)}
                className="w-full bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10" />
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Lý do hủy</label>
            <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2}
              className="w-full bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10 resize-none" />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-[10px] uppercase font-bold text-slate-400">Hội đồng hủy tài liệu</label>
              <button onClick={addMember} className="text-[10px] font-bold text-blue-600 hover:underline flex items-center gap-1">
                <Plus className="w-3 h-3" /> Thêm thành viên
              </button>
            </div>
            <div className="space-y-2">
              {councilMembers.map((m, i) => (
                <div key={i} className="flex gap-2">
                  <input
                    value={m.name}
                    onChange={e => updateMember(i, 'name', e.target.value)}
                    placeholder="Họ tên"
                    className="flex-1 bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10"
                  />
                  <input
                    value={m.title}
                    onChange={e => updateMember(i, 'title', e.target.value)}
                    placeholder="Chức vụ / vai trò (ví dụ: Chủ tịch hội đồng)"
                    className="flex-1 bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10"
                  />
                  {councilMembers.length > 1 && (
                    <button onClick={() => removeMember(i)} className="w-9 h-9 shrink-0 rounded-xl bg-red-50 text-red-500 flex items-center justify-center hover:bg-red-100 transition-all">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase font-bold text-slate-400 mb-2">Danh sách tài liệu bị hủy</label>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {documents.map(d => (
                <div key={d.id} className="flex items-center gap-2 text-xs bg-slate-50 rounded-xl px-3 py-2">
                  <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="font-mono font-bold text-slate-500 shrink-0">{d.number}</span>
                  <span className="truncate text-slate-600">{d.title}</span>
                </div>
              ))}
            </div>
          </div>

          {error && <p className="text-xs text-red-500 font-medium">{error}</p>}

          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="w-full py-3.5 bg-red-600 hover:bg-red-700 text-white rounded-2xl text-sm font-bold uppercase tracking-wide transition-all disabled:opacity-50"
          >
            {submitting ? 'Đang xử lý...' : `Xác nhận hủy ${documents.length} tài liệu`}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
