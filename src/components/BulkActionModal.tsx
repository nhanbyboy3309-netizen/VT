import React, { useEffect, useState } from 'react';
import { Document, Department, StorageFolder } from '../types';
import { apiService } from '../services/apiService';
import { toLocationArray } from '../lib/utils';
import { X, Folder, UserCheck, Loader2, CheckCircle2, AlertCircle, Lock } from 'lucide-react';
import { motion } from 'motion/react';

interface Props {
  kind: 'department' | 'assign' | 'folder' | 'viewers';
  documents: Document[];
  departments: Department[];
  storageFolders?: StorageFolder[];
  onClose: () => void;
  onSuccess: () => void;
}

export default function BulkActionModal({ kind, documents, departments, storageFolders = [], onClose, onSuccess }: Props) {
  const [departmentId, setDepartmentId] = useState('');
  const [assignableUsers, setAssignableUsers] = useState<any[]>([]);
  const [assignedToUserId, setAssignedToUserId] = useState('');
  const [processingDeadline, setProcessingDeadline] = useState('');
  const [directive, setDirective] = useState('');
  const [folderId, setFolderId] = useState('');
  const [viewerUserIds, setViewerUserIds] = useState<Set<number>>(new Set());
  const [viewerDepartmentIds, setViewerDepartmentIds] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ success: number; failed: { number: string; message: string }[] } | null>(null);

  const eligibleDocs = kind === 'assign' ? documents.filter(d => d.type === 'VAN_BAN_DEN') : documents;
  const skippedCount = documents.length - eligibleDocs.length;

  useEffect(() => {
    if (kind === 'assign' || kind === 'viewers') {
      apiService.getAssignableUsers().then(setAssignableUsers).catch(() => {});
    }
  }, [kind]);

  const handleSubmit = async () => {
    setSubmitting(true);
    const failed: { number: string; message: string }[] = [];
    let success = 0;
    for (const doc of eligibleDocs) {
      try {
        if (kind === 'department') {
          await apiService.updateDocument(doc.id!, { departmentId: departmentId || null }, 'Đổi phòng ban hàng loạt');
        } else if (kind === 'folder') {
          const current = toLocationArray(doc.digitalLocation);
          const next = current.includes(folderId) ? current : [...current, folderId];
          await apiService.updateDocument(doc.id!, { digitalLocation: next }, 'Gắn hồ sơ công việc hàng loạt');
        } else if (kind === 'viewers') {
          // Grant — never replace — so running this again for a different
          // person doesn't revoke whoever was already added earlier.
          const mergedUsers = Array.from(new Set([...(doc.viewerUserIds || []), ...viewerUserIds]));
          const mergedDepts = Array.from(new Set([...(doc.viewerDepartmentIds || []), ...viewerDepartmentIds]));
          await apiService.updateDocument(doc.id!, { viewerUserIds: mergedUsers, viewerDepartmentIds: mergedDepts }, 'Gán quyền xem hàng loạt');
        } else {
          await apiService.assignDocument(doc.id!, {
            assignedToUserId: assignedToUserId ? Number(assignedToUserId) : null,
            processingDeadline: processingDeadline || null,
            directive
          });
        }
        success++;
      } catch (err: any) {
        failed.push({ number: doc.number, message: err?.message || 'Lỗi không xác định' });
      }
    }
    setResult({ success, failed });
    setSubmitting(false);
    if (failed.length === 0) {
      setTimeout(onSuccess, 900);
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
        className="relative bg-white rounded-[32px] w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[85vh]"
      >
        <div className="p-8 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-blue-50 rounded-2xl flex items-center justify-center">
              {kind === 'department' || kind === 'folder' ? <Folder className="w-6 h-6 text-blue-600" /> : <UserCheck className="w-6 h-6 text-blue-600" />}
            </div>
            <div>
              <h3 className="text-xl font-bold text-slate-900">
                {kind === 'department' ? 'Đổi phòng ban hàng loạt'
                  : kind === 'folder' ? 'Gắn hồ sơ công việc hàng loạt'
                  : kind === 'viewers' ? 'Gán quyền xem hàng loạt'
                  : 'Gán người xử lý hàng loạt'}
              </h3>
              <p className="text-xs text-slate-400 font-medium">{documents.length} tài liệu đã chọn</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-50 rounded-xl transition-colors">
            <X className="w-5 h-5 text-slate-400" />
          </button>
        </div>

        <div className="p-8 space-y-5 overflow-y-auto">
          {kind === 'assign' && skippedCount > 0 && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl p-3">
              Chỉ áp dụng cho văn bản đến — {skippedCount} tài liệu khác trong lựa chọn sẽ được bỏ qua.
            </p>
          )}

          {kind === 'department' ? (
            <div>
              <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Phòng ban mới</label>
              <select
                value={departmentId}
                onChange={e => setDepartmentId(e.target.value)}
                className="w-full bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10"
              >
                <option value="">Chung công ty</option>
                {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          ) : kind === 'folder' ? (
            <div>
              <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Hồ sơ công việc</label>
              <select
                value={folderId}
                onChange={e => setFolderId(e.target.value)}
                className="w-full bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10"
              >
                <option value="">— Chọn hồ sơ —</option>
                {storageFolders.map(f => (
                  <option key={f.id} value={f.id} disabled={!!f.closedAt}>
                    {f.code ? `${f.code} — ${f.name}` : f.name}{f.closedAt ? ' (Đã đóng)' : ''}
                  </option>
                ))}
              </select>
              {folderId && storageFolders.find(f => f.id === folderId)?.closedAt && (
                <p className="text-[11px] text-amber-700 flex items-center gap-1.5 mt-2">
                  <Lock className="w-3.5 h-3.5 shrink-0" /> Hồ sơ này đã đóng — cần mở lại trước khi gắn thêm văn bản.
                </p>
              )}
              <p className="text-[10px] text-slate-400 mt-2">
                Văn bản đã thuộc hồ sơ khác vẫn giữ nguyên — hồ sơ này chỉ được gắn thêm, không thay thế.
              </p>
            </div>
          ) : kind === 'viewers' ? (
            <>
              <p className="text-[10px] text-slate-400">
                Chỉ áp dụng cho văn bản dùng chung (Chung công ty) — mặc định chỉ Admin và người tạo xem được; tick thêm người/phòng ban dưới đây để cấp quyền xem. Đã cấp trước đó vẫn được giữ nguyên.
              </p>
              <div>
                <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1.5">Người được xem</label>
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {assignableUsers.map((u: any) => (
                    <label key={u.id} className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 rounded-lg text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={viewerUserIds.has(u.id)}
                        onChange={(e) => {
                          const next = new Set(viewerUserIds);
                          if (e.target.checked) next.add(u.id); else next.delete(u.id);
                          setViewerUserIds(next);
                        }}
                      />
                      {u.full_name || u.username}
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1.5">Phòng ban được xem</label>
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {departments.map(d => (
                    <label key={d.id} className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 rounded-lg text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={viewerDepartmentIds.has(d.id)}
                        onChange={(e) => {
                          const next = new Set(viewerDepartmentIds);
                          if (e.target.checked) next.add(d.id); else next.delete(d.id);
                          setViewerDepartmentIds(next);
                        }}
                      />
                      {d.name}
                    </label>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Người xử lý</label>
                <select
                  value={assignedToUserId}
                  onChange={e => setAssignedToUserId(e.target.value)}
                  className="w-full bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10"
                >
                  <option value="">Chưa phân công</option>
                  {assignableUsers.map((u: any) => <option key={u.id} value={u.id}>{u.full_name || u.username}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Hạn xử lý</label>
                <input
                  type="date"
                  value={processingDeadline}
                  onChange={e => setProcessingDeadline(e.target.value)}
                  className="w-full bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Ý kiến chỉ đạo (tùy chọn)</label>
                <textarea
                  value={directive}
                  onChange={e => setDirective(e.target.value)}
                  rows={2}
                  className="w-full bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10 resize-none"
                />
              </div>
            </>
          )}

          {result && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-emerald-600 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" /> Thành công {result.success}/{eligibleDocs.length}
              </p>
              {result.failed.map((f, i) => (
                <p key={i} className="text-[11px] text-red-500 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {f.number}: {f.message}
                </p>
              ))}
            </div>
          )}

          <button
            onClick={handleSubmit}
            disabled={submitting || eligibleDocs.length === 0 || (kind === 'folder' && !folderId) || (kind === 'viewers' && viewerUserIds.size === 0 && viewerDepartmentIds.size === 0)}
            className="w-full py-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-sm font-bold uppercase tracking-wide transition-all disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {result ? 'Hoàn tất' : `Áp dụng cho ${eligibleDocs.length} tài liệu`}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
