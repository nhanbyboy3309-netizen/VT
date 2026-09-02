import React, { useEffect, useState } from 'react';
import { subscribeToDocuments, subscribeToDocumentTypes } from '../services/documentService';
import { subscribeToDepartments } from '../services/departmentService';
import { subscribeToSettings } from '../services/settingsService';
import { Document, DocumentTypeConfig, Department, StorageFolder, SystemSettings } from '../types';
import { formatDate, cn, toLocationArray } from '../lib/utils';
import {
  Folder,
  FolderOpen,
  Building2,
  ShieldCheck,
  Paperclip,
  ArrowLeft,
  ChevronRight,
  FileText,
  Eye,
  Edit,
  AlertTriangle,
  Lock
} from 'lucide-react';
import { motion } from 'motion/react';
import { apiService } from '../services/apiService';

interface Props {
  onEdit: (doc: Document) => void;
}

// A "shelf" is either a department's own filing area, or the Admin's
// company-wide area (which — per how numbering pools work, see
// authz.canViewDocument — already contains every department's documents, not
// just the shared/no-department ones). Shared/company-wide document TYPES
// (departmentId null on the type) show up inside every department's shelf
// too, since any department can register against that shared numbering pool.
const ADMIN_SHELF = '__ADMIN__';

type Group = { key: string; label: string; kind: 'type' | 'folder'; docs: Document[]; closedAt?: string | null; code?: string };

// A document belongs to a "Thư mục lưu trữ số" (StorageFolder) dossier either
// because it was explicitly tagged into it (digitalLocation, which can list
// several dossiers at once — e.g. a Công văn đến that is also a PCCC matter)
// or because its physical paper sits in that dossier's physical location.
const inStorageFolder = (doc: Document, folder: StorageFolder) =>
  toLocationArray(doc.digitalLocation).includes(folder.id) || doc.physicalLocation === folder.physicalLocation;

export default function ShelfView({ onEdit }: Props) {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [docTypes, setDocTypes] = useState<DocumentTypeConfig[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [shelfKey, setShelfKey] = useState<string | null>(null);
  const [groupKey, setGroupKey] = useState<string | null>(null);
  const currentUser = JSON.parse(localStorage.getItem('user') || '{}');
  const isAdmin = currentUser.role === 'Admin';
  const storageFolders = settings?.storageFolders || [];

  useEffect(() => {
    const unsubDocs = subscribeToDocuments(setDocuments);
    const unsubTypes = subscribeToDocumentTypes(setDocTypes);
    const unsubDepartments = subscribeToDepartments(setDepartments);
    const unsubSettings = subscribeToSettings(setSettings);
    return () => {
      unsubDocs();
      unsubTypes();
      unsubDepartments();
      unsubSettings();
    };
  }, []);

  const getTypeLabel = (typeId: string) => {
    const type = docTypes.find(t => t.id === typeId);
    return type ? type.label : typeId.replace(/_/g, ' ');
  };

  // Shelves visible at the top level: every department, plus the Admin
  // aggregate shelf (Admin only — a Nhân viên only ever has their own
  // department's shelf to open, matching what canViewDocument already lets
  // them see).
  const shelves: { key: string; name: string; docs: Document[] }[] = [
    ...departments.map(d => ({ key: d.id, name: d.name, docs: documents.filter(doc => doc.departmentId === d.id) })),
    ...(isAdmin ? [{ key: ADMIN_SHELF, name: 'Toàn công ty (Admin)', docs: documents }] : [])
  ].filter(s => isAdmin || s.key === currentUser.departmentId);

  const selectedShelf = shelves.find(s => s.key === shelfKey) || null;

  // One folder per document TYPE the shelf can see (its own types + the
  // shared/company-wide pool; the Admin shelf sees every type), PLUS one
  // folder per "Thư mục lưu trữ số" (StorageFolder) dossier — a dossier like
  // "PCCC" cuts across types, so a Quyết định and a Công văn can both land
  // in it. A document can show up in several folders at once (both its type
  // folder and any dossier it's tagged into) — that overlap is intentional,
  // it mirrors how the same paper can be referenced from more than one
  // physical hồ sơ. Lumping every unnumbered type into one vague "Tài liệu
  // khác" bucket (the old behavior) hid what was actually in there, so each
  // type always gets its own named folder now.
  const groups: Group[] = (() => {
    if (!selectedShelf) return [];
    const isAdminShelf = selectedShelf.key === ADMIN_SHELF;
    const applicableTypes = isAdminShelf
      ? docTypes
      : docTypes.filter(t => !t.departmentId || t.departmentId === selectedShelf.key);
    const typeGroups: Group[] = applicableTypes.map(t => ({
      key: `TYPE_${t.id}`,
      label: t.label,
      kind: 'type',
      docs: selectedShelf.docs.filter(d => d.type === t.id)
    }));
    const applicableFolders = isAdminShelf
      ? storageFolders
      : storageFolders.filter(f => !f.departmentId || f.departmentId === selectedShelf.key);
    const folderGroups: Group[] = applicableFolders.map(f => ({
      key: `FOLDER_${f.id}`,
      label: f.name,
      kind: 'folder',
      docs: selectedShelf.docs.filter(d => inStorageFolder(d, f)),
      closedAt: f.closedAt,
      code: f.code
    }));
    return [...typeGroups, ...folderGroups];
  })();

  const selectedGroup = groups.find(g => g.key === groupKey) || null;

  const resetToShelves = () => { setShelfKey(null); setGroupKey(null); };
  const resetToGroups = () => setGroupKey(null);

  const countMissingScan = (docs: Document[]) => docs.filter(d => !d.fileUrl).length;

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm">
        <h1 className="text-xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
          <FolderOpen className="w-6 h-6 text-blue-600" />
          Kệ hồ sơ
        </h1>
        <p className="text-xs text-slate-500 font-semibold tracking-wide mt-1">
          Hồ sơ lưu trữ theo từng phòng ban. Văn bản thuộc kho số chung do một phòng ban lấy số sẽ hiện ở cả kệ của phòng ban đó và kệ Admin.
        </p>
      </div>

      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500">
        <button onClick={resetToShelves} className={!shelfKey ? 'text-blue-600' : 'hover:text-blue-600 transition-colors'}>
          Tất cả kệ
        </button>
        {selectedShelf && (
          <>
            <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
            <button onClick={resetToGroups} className={!groupKey ? 'text-blue-600' : 'hover:text-blue-600 transition-colors'}>
              {selectedShelf.name}
            </button>
          </>
        )}
        {selectedGroup && (
          <>
            <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
            <span className="text-blue-600">{selectedGroup.label}</span>
          </>
        )}
      </div>

      {/* Level 0: shelves */}
      {!selectedShelf && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {shelves.map(s => {
            const missing = countMissingScan(s.docs);
            const isAdminShelf = s.key === ADMIN_SHELF;
            return (
              <button
                key={s.key}
                onClick={() => setShelfKey(s.key)}
                className="text-left bg-white rounded-3xl border border-slate-100 p-5 hover:border-blue-200/80 hover:shadow-md hover:shadow-slate-100/50 transition-all flex flex-col gap-4 group"
              >
                <div className={cn(
                  "w-10 h-10 rounded-xl flex items-center justify-center transition-colors",
                  isAdminShelf ? "bg-amber-50 text-amber-600 group-hover:bg-amber-600 group-hover:text-white" : "bg-blue-50 text-blue-600 group-hover:bg-blue-600 group-hover:text-white"
                )}>
                  {isAdminShelf ? <ShieldCheck className="w-5 h-5" /> : <Building2 className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 group-hover:text-blue-600 transition-colors text-sm">{s.name}</h3>
                  <p className="text-[10px] text-slate-400 font-semibold tracking-wide uppercase mt-1">
                    {isAdminShelf ? 'Kệ tổng hợp toàn công ty' : 'Kệ hồ sơ phòng ban'}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-50">
                  <div className="bg-slate-50 rounded-xl p-2.5 text-center">
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Văn bản</span>
                    <span className="text-xs font-extrabold text-slate-700">{s.docs.length}</span>
                  </div>
                  <div className={cn("rounded-xl p-2.5 text-center", missing > 0 ? "bg-red-50" : "bg-slate-50")}>
                    <span className={cn("text-[9px] font-bold uppercase tracking-wider block", missing > 0 ? "text-red-500" : "text-slate-400")}>Thiếu scan</span>
                    <span className={cn("text-xs font-extrabold", missing > 0 ? "text-red-600" : "text-slate-700")}>{missing}</span>
                  </div>
                </div>
              </button>
            );
          })}
          {shelves.length === 0 && (
            <div className="col-span-full py-16 text-center space-y-3 bg-white rounded-3xl border border-dashed border-slate-150">
              <Building2 className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-400">Chưa có kệ hồ sơ nào để hiển thị.</p>
            </div>
          )}
        </motion.div>
      )}

      {/* Level 1: groups (document types, or Đi/Đến/Khác for Admin shelf) */}
      {selectedShelf && !selectedGroup && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <button onClick={resetToShelves} className="flex items-center justify-center gap-2 bg-slate-50 hover:bg-slate-100 rounded-3xl border border-dashed border-slate-200 p-5 text-xs font-bold text-slate-500 transition-all">
            <ArrowLeft className="w-4 h-4" /> Quay lại danh sách kệ
          </button>
          {groups.map(g => {
            const missing = countMissingScan(g.docs);
            const Icon = g.kind === 'folder' ? Paperclip : Folder;
            return (
              <button
                key={g.key}
                onClick={() => setGroupKey(g.key)}
                className={cn(
                  "text-left bg-white rounded-3xl border border-slate-100 p-5 hover:shadow-md hover:shadow-slate-100/50 transition-all flex flex-col gap-4 group",
                  g.kind === 'folder' ? "hover:border-amber-200/80" : "hover:border-emerald-200/80"
                )}
              >
                <div className={cn(
                  "w-10 h-10 rounded-xl flex items-center justify-center transition-colors",
                  g.kind === 'folder' ? "bg-amber-50 text-amber-600 group-hover:bg-amber-600 group-hover:text-white" : "bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white"
                )}>
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <h3 className={cn("font-bold text-slate-800 transition-colors text-sm", g.kind === 'folder' ? "group-hover:text-amber-600" : "group-hover:text-emerald-600")}>{g.label}</h3>
                    {g.code && (
                      <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-700 shrink-0">
                        {g.code}
                      </span>
                    )}
                    {g.closedAt && (
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-700 flex items-center gap-1 shrink-0">
                        <Lock className="w-2.5 h-2.5" /> Đã đóng
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-400 font-semibold tracking-wide uppercase mt-1">
                    {g.kind === 'folder' ? 'Hồ sơ công việc' : 'Thư mục theo loại văn bản'}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-50">
                  <div className="bg-slate-50 rounded-xl p-2.5 text-center">
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Văn bản</span>
                    <span className="text-xs font-extrabold text-slate-700">{g.docs.length}</span>
                  </div>
                  <div className={cn("rounded-xl p-2.5 text-center", missing > 0 ? "bg-red-50" : "bg-slate-50")}>
                    <span className={cn("text-[9px] font-bold uppercase tracking-wider block", missing > 0 ? "text-red-500" : "text-slate-400")}>Thiếu scan</span>
                    <span className={cn("text-xs font-extrabold", missing > 0 ? "text-red-600" : "text-slate-700")}>{missing}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </motion.div>
      )}

      {/* Level 2: documents inside the selected folder */}
      {selectedGroup && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100">
            <button onClick={resetToGroups} className="flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-blue-600 transition-colors">
              <ArrowLeft className="w-4 h-4" /> Quay lại thư mục
            </button>
          </div>
          {selectedGroup.docs.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-400 italic">Thư mục này chưa có văn bản nào.</div>
          ) : (
            <div className="divide-y divide-slate-50">
              {selectedGroup.docs.map(doc => (
                <div key={doc.id} className="p-5 flex items-center justify-between gap-4 hover:bg-slate-50/50 transition-colors">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-10 h-10 rounded-xl border border-slate-100 bg-slate-50 flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5 text-slate-400" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 truncate max-w-[320px]">{doc.title}</span>
                        <span className="text-[10px] font-mono font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded uppercase shrink-0">{doc.number}</span>
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-[10px] text-slate-400">{formatDate(doc.dateIssued)}</span>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase text-emerald-700 bg-emerald-50">
                          {departments.find(d => d.id === doc.departmentId)?.name || 'Chung công ty'}
                        </span>
                        {!doc.fileUrl && (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded uppercase bg-red-100 text-red-700 flex items-center gap-1">
                            <AlertTriangle className="w-2.5 h-2.5" />
                            Thiếu file scan
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {doc.fileUrl && (
                      <a
                        href={apiService.getFileUrl(doc.fileUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center hover:bg-blue-600 hover:text-white transition-all"
                        title="Xem file"
                      >
                        <Eye className="w-4 h-4" />
                      </a>
                    )}
                    <button
                      onClick={() => onEdit(doc)}
                      className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-900 hover:text-white transition-all"
                      title="Sửa"
                    >
                      <Edit className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </motion.div>
      )}
    </div>
  );
}
