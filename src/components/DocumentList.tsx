import React, { useState, useEffect } from 'react';
import { apiService } from '../services/apiService';
import { utils, writeFile } from 'xlsx';
import { subscribeToDocuments, deleteDocument, subscribeToDocumentTypes } from '../services/documentService';
import { subscribeToSettings } from '../services/settingsService';
import { subscribeToDepartments } from '../services/departmentService';
import { Document, DocumentTypeConfig, SystemSettings, Department } from '../types';
import { formatDate, cn, normalizeVN, toLocationArray } from '../lib/utils';
import {
  Trash2,
  Edit,
  ExternalLink,
  FileText,
  Clock,
  MapPin,
  HardDrive,
  Filter,
  MoreVertical,
  ChevronDown,
  Download,
  Eye,
  History,
  Folder,
  QrCode,
  Upload,
  CheckCircle2,
  RotateCcw,
  Archive,
  AlertTriangle,
  Sparkles,
  Send,
  SlidersHorizontal,
  ClipboardCheck,
  UserCheck,
  Lock
} from 'lucide-react';
import { differenceInDays, parseISO } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';
import QRCodeModal from './QRCodeModal';
import ImportModal from './ImportModal';
import HandoverModal from './HandoverModal';
import FilePreviewModal from './FilePreviewModal';
import BulkActionModal from './BulkActionModal';
import DestructionRecordModal from './DestructionRecordModal';
import { getRetentionStatus, formatRetentionDays } from '../lib/retention';
import { canCompleteDocument } from '../../backend/authz';

interface Props {
  searchQuery: string;
  onEdit: (doc: Document) => void;
  typeFilter?: string;
}

export default function DocumentList({ searchQuery, onEdit, typeFilter = 'ALL' }: Props) {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [docTypes, setDocTypes] = useState<DocumentTypeConfig[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [internalFilter, setInternalFilter] = useState<string>(typeFilter);
  const [qrDoc, setQrDoc] = useState<Document | null>(null);
  const [previewDoc, setPreviewDoc] = useState<Document | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [togglingStatusId, setTogglingStatusId] = useState<string | number | null>(null);
  const [verifyingAIId, setVerifyingAIId] = useState<string | number | null>(null);
  const [assignableUsers, setAssignableUsers] = useState<any[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string | number>>(new Set());
  const [bulkAction, setBulkAction] = useState<'department' | 'assign' | 'folder' | 'viewers' | null>(null);
  const [showDestructionModal, setShowDestructionModal] = useState(false);
  const [handoverDoc, setHandoverDoc] = useState<Document | null>(null);
  const [showAdvancedFilter, setShowAdvancedFilter] = useState(false);
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [filterConfidentiality, setFilterConfidentiality] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterContentResolved, setFilterContentResolved] = useState('');
  const [filterDepartmentId, setFilterDepartmentId] = useState('');
  const currentUser = JSON.parse(localStorage.getItem('user') || '{}');

  useEffect(() => {
    setInternalFilter(typeFilter);
  }, [typeFilter]);

  useEffect(() => {
    const unsubDocs = subscribeToDocuments(setDocuments);
    const unsubTypes = subscribeToDocumentTypes(setDocTypes);
    const unsubSettings = subscribeToSettings(setSettings);
    const unsubDepartments = subscribeToDepartments(setDepartments);
    apiService.getAssignableUsers().then(setAssignableUsers).catch(() => {});
    return () => {
      unsubDocs();
      unsubTypes();
      unsubSettings();
      unsubDepartments();
    };
  }, []);

  const getAssignedUserName = (userId?: number | null) => {
    if (!userId) return '';
    return assignableUsers.find(u => u.id === userId)?.full_name || '';
  };

  const getFolderName = (folderId: string) => {
    const folder = settings?.storageFolders?.find(f => f.id === folderId || f.name === folderId);
    return folder ? folder.name : folderId;
  };

  const isFolderClosed = (folderId: string) => {
    const folder = settings?.storageFolders?.find(f => f.id === folderId || f.name === folderId);
    return !!folder?.closedAt;
  };

  const getDepartmentBadge = (doc: Document) => {
    if (!doc.departmentId) return 'Chung công ty';
    return departments.find(d => d.id === doc.departmentId)?.name || doc.departmentId;
  };

  const getTypeLabel = (typeId: string) => {
    const type = docTypes.find(t => t.id === typeId);
    return type ? type.label : typeId.replace(/_/g, ' ');
  };

  // "đã xử lý" is only ever reached by attaching the scanned hard copy
  // (see DocumentForm) — this button can only revert it back to "chưa xử
  // lý" (e.g. the wrong file was attached), never set it forward by hand.
  const handleToggleStatus = async (doc: Document) => {
    if (doc.status !== 'đã xử lý') {
      alert('Văn bản chỉ tự động chuyển sang "Đã xử lý" khi có bản scan tài liệu (bản cứng đã đóng dấu) được đính kèm. Vui lòng bấm Sửa để đính kèm.');
      return;
    }
    if (!canCompleteDocument(currentUser, doc)) {
      alert('Bạn không có quyền cập nhật trạng thái văn bản này.');
      return;
    }
    if (!window.confirm(`Đưa văn bản "${doc.number}" trở lại trạng thái "Chưa xử lý"?`)) return;
    setTogglingStatusId(doc.id!);
    try {
      await apiService.updateStatus(doc.id, 'chưa xử lý', '');
    } catch (err: any) {
      alert(err?.message || 'Lỗi khi cập nhật trạng thái văn bản.');
    } finally {
      setTogglingStatusId(null);
    }
  };

  const canMarkDestroyed = (doc: Document) => {
    if (doc.physicalDestroyed) return false;
    if (getRetentionStatus(doc) !== 'expired') return false;
    if (currentUser.role === 'Admin') return true;
    if (doc.departmentId) return currentUser.departmentId === doc.departmentId;
    return false;
  };

  const toggleSelect = (doc: Document) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(doc.id!)) next.delete(doc.id!);
      else next.add(doc.id!);
      return next;
    });
  };

  const handleVerifyAI = async (doc: Document) => {
    if (!window.confirm(`Xác nhận thông tin văn bản "${doc.number}" (do AI số hóa) đã được kiểm tra và chính xác?`)) return;
    setVerifyingAIId(doc.id!);
    try {
      await apiService.verifyAI(doc.id!);
    } catch (err: any) {
      alert(err?.message || 'Lỗi khi xác nhận văn bản.');
    } finally {
      setVerifyingAIId(null);
    }
  };

  const filteredDocs = documents.filter(doc => {
    const normalizedQuery = normalizeVN(searchQuery);
    const matchesSearch = normalizeVN(doc.title).includes(normalizedQuery) ||
                         normalizeVN(doc.number).includes(normalizedQuery) ||
                         normalizeVN(doc.partnerAbbreviation).includes(normalizedQuery) ||
                         normalizeVN(doc.ocrText).includes(normalizedQuery);
    
    const docTypeConfig = docTypes.find(t => t.id === doc.type);
    const isOtherType = docTypeConfig?.requiresNumber === false;

    let matchesType = true;
    if (internalFilter === 'ALL') {
      matchesType = true;
    } else if (internalFilter === 'OUTGOING') {
      matchesType = doc.type !== 'VAN_BAN_DEN' && !isOtherType;
    } else if (internalFilter === 'OTHER') {
      matchesType = isOtherType;
    } else if (internalFilter === 'AI_PENDING') {
      matchesType = !!doc.digitizedByAI && !doc.aiVerified;
    } else {
      matchesType = doc.type === internalFilter;
    }

    const relevantDate = doc.type === 'VAN_BAN_DEN' && doc.receivedDate ? doc.receivedDate : doc.dateIssued;
    const matchesDateFrom = !filterDateFrom || (relevantDate && relevantDate >= filterDateFrom);
    const matchesDateTo = !filterDateTo || (relevantDate && relevantDate <= filterDateTo);
    const matchesConfidentiality = !filterConfidentiality || (doc.confidentiality || 'Thường') === filterConfidentiality;
    const matchesStatus = !filterStatus || (doc.status || 'chưa xử lý') === filterStatus;
    const matchesContentResolved = !filterContentResolved
      || (filterContentResolved === 'resolved' ? !!doc.contentResolved : !doc.contentResolved);
    const matchesDepartment = !filterDepartmentId
      || (filterDepartmentId === 'SHARED' ? !doc.departmentId : doc.departmentId === filterDepartmentId);

    return matchesSearch && matchesType && matchesDateFrom && matchesDateTo && matchesConfidentiality
      && matchesStatus && matchesContentResolved && matchesDepartment;
  });

  const getExpiryStatus = (date?: string) => {
    if (!date) return null;
    try {
      const days = differenceInDays(parseISO(date), new Date());
      if (days < 0) return { label: 'Hết hạn', color: 'bg-red-50 text-red-600 border-red-100' };
      if (days < 30) return { label: `Còn ${days} ngày`, color: 'bg-orange-50 text-orange-600 border-orange-100' };
      return { label: `Còn ${days} ngày`, color: 'bg-green-50 text-green-600 border-green-100' };
    } catch (e) {
      return null;
    }
  };

  const getBadgeColor = (type: string) => {
    switch (type) {
      case 'CONG_VAN': return 'bg-blue-50 text-blue-600 border-blue-100';
      case 'HOP_DONG': return 'bg-purple-50 text-purple-600 border-purple-100';
      case 'QUYET_DINH': return 'bg-amber-50 text-amber-600 border-amber-100';
      case 'VAN_BAN_DEN': return 'bg-emerald-50 text-emerald-600 border-emerald-100';
      default: return 'bg-slate-50 text-slate-600 border-slate-100';
    }
  };

  const exportToExcel = (docsOverride?: Document[]) => {
    const data = (docsOverride || filteredDocs).map(doc => ({
      'Phân loại': docTypes.find(t => t.id === doc.type)?.requiresNumber === false
        ? 'Tài liệu khác'
        : (doc.type === 'VAN_BAN_DEN' ? 'Văn bản đến' : 'Văn bản đi'),
      'Loại văn bản': getTypeLabel(doc.type),
      'Mã số': doc.number,
      'Tiêu đề': doc.title,
      'Ngày ban hành': formatDate(doc.dateIssued),
      'Ngày nhận': doc.receivedDate ? formatDate(doc.receivedDate) : '',
      'Nơi gửi': doc.sender || '',
      'Vị trí lưu trữ vật lý': doc.physicalLocation || '',
      'Vị trí lưu trữ số': toLocationArray(doc.digitalLocation).map(getFolderName).join(', '),
      'Link file scan': doc.fileUrl ? apiService.getFileUrl(doc.fileUrl) : '',
      'Độ mật': doc.confidentiality || 'Thường',
      'Thời hạn bảo quản': doc.retentionPeriod || 'Vĩnh viễn',
      'Phiên bản': doc.version || '1.0',
      'Trạng thái ISO': doc.isoStatus || 'Đang hiệu lực',
      'Đã hủy bản cứng': doc.physicalDestroyed ? `Có (${doc.physicalDestroyedAt ? formatDate(doc.physicalDestroyedAt) : ''})` : 'Không'
    }));

    const worksheet = utils.json_to_sheet(data);
    const workbook = utils.book_new();
    utils.book_append_sheet(workbook, worksheet, 'Danh sách văn bản');
    
    // Set column widths
    const widths = [15, 20, 15, 40, 15, 15, 20, 20, 30, 40];
    worksheet['!cols'] = widths.map(w => ({ wch: w }));

    writeFile(workbook, `danh_sach_van_ban_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const exportSelectedExcel = (docs: Document[]) => exportToExcel(docs);

  // Mẫu Sổ đăng ký công văn đến — cột theo Phụ lục IV, Nghị định 30/2020/NĐ-CP.
  // "Số đến" là số thứ tự vào sổ (khác với số/ký hiệu văn bản của nơi gửi),
  // đánh lại theo thứ tự ngày nhận tăng dần trong danh sách xuất ra.
  const exportIncomingRegister = () => {
    const incoming = [...documents]
      .filter(d => d.type === 'VAN_BAN_DEN')
      .sort((a, b) => new Date(a.receivedDate || a.dateIssued).getTime() - new Date(b.receivedDate || b.dateIssued).getTime());

    const data = incoming.map((doc, index) => ({
      'Ngày đến': doc.receivedDate ? formatDate(doc.receivedDate) : '',
      'Số đến': index + 1,
      'Số, ký hiệu văn bản': doc.number,
      'Ngày tháng văn bản': formatDate(doc.dateIssued),
      'Tác giả (Nơi ban hành)': doc.sender || '',
      'Tên loại và trích yếu nội dung': `${getTypeLabel(doc.type)} — ${doc.title}`,
      'Đơn vị/người nhận': getAssignedUserName(doc.assignedToUserId) || getDepartmentBadge(doc),
      'Ký nhận': '',
      'Ghi chú': [
        doc.directive,
        doc.processingDeadline ? `Hạn xử lý: ${formatDate(doc.processingDeadline)}` : null,
        doc.contentResolved ? 'Đã giải quyết nội dung' : 'Chưa giải quyết nội dung'
      ].filter(Boolean).join(' | ')
    }));

    const worksheet = utils.json_to_sheet(data);
    const workbook = utils.book_new();
    utils.book_append_sheet(workbook, worksheet, 'Sổ đăng ký văn bản đến');
    worksheet['!cols'] = [12, 10, 20, 15, 25, 40, 20, 12, 35].map(w => ({ wch: w }));

    writeFile(workbook, `so_dang_ky_van_ban_den_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  // Mẫu Sổ đăng ký công văn đi — cột theo Phụ lục IV, Nghị định 30/2020/NĐ-CP.
  const exportOutgoingRegister = () => {
    const outgoing = documents
      .filter(d => {
        const dt = docTypes.find(t => t.id === d.type);
        return d.type !== 'VAN_BAN_DEN' && dt?.requiresNumber !== false;
      })
      .sort((a, b) => new Date(a.dateIssued).getTime() - new Date(b.dateIssued).getTime());

    const data = outgoing.map(doc => ({
      'Số, ký hiệu văn bản': doc.number,
      'Ngày tháng văn bản': formatDate(doc.dateIssued),
      'Tên loại và trích yếu nội dung': `${getTypeLabel(doc.type)} — ${doc.title}`,
      'Người ký': [doc.signerName, doc.signerTitle].filter(Boolean).join(' — '),
      'Nơi nhận': doc.receiver || '',
      'Đơn vị lưu': getDepartmentBadge(doc),
      'Số lượng bản': '',
      'Số tờ': '',
      'Ghi chú': ''
    }));

    const worksheet = utils.json_to_sheet(data);
    const workbook = utils.book_new();
    utils.book_append_sheet(workbook, worksheet, 'Sổ đăng ký văn bản đi');
    worksheet['!cols'] = [20, 15, 40, 25, 30, 20, 12, 10, 25].map(w => ({ wch: w }));

    writeFile(workbook, `so_dang_ky_van_ban_di_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  return (
    <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden flex flex-col h-full">
      <div className="p-6 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-slate-50 rounded-xl flex items-center justify-center">
            <FileText className="w-5 h-5 text-slate-400" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Danh sách văn bản</h2>
            <p className="text-xs text-slate-400 font-medium tracking-wide">Tổng cộng {filteredDocs.length} tài liệu</p>
          </div>
        </div>
        
        <div className="flex items-center gap-3">
          <button 
            onClick={() => setIsImportModalOpen(true)}
            className="flex items-center gap-2 px-6 py-2.5 bg-green-50 text-green-600 rounded-2xl text-xs font-bold uppercase hover:bg-green-100 transition-all border border-green-100/50"
          >
            <Upload className="w-4 h-4" />
            Nhập Excel
          </button>
          {internalFilter === 'VAN_BAN_DEN' ? (
            <button
              onClick={exportIncomingRegister}
              title="Xuất theo mẫu Sổ đăng ký văn bản đến (Phụ lục IV, NĐ 30/2020/NĐ-CP)"
              className="flex items-center gap-2 bg-slate-900 text-white px-4 py-2.5 rounded-xl text-xs font-bold hover:bg-slate-800 transition-all shadow-lg shadow-slate-200"
            >
              <Download className="w-4 h-4" />
              Xuất Sổ đăng ký đến
            </button>
          ) : internalFilter === 'OUTGOING' ? (
            <button
              onClick={exportOutgoingRegister}
              title="Xuất theo mẫu Sổ đăng ký văn bản đi (Phụ lục IV, NĐ 30/2020/NĐ-CP)"
              className="flex items-center gap-2 bg-slate-900 text-white px-4 py-2.5 rounded-xl text-xs font-bold hover:bg-slate-800 transition-all shadow-lg shadow-slate-200"
            >
              <Download className="w-4 h-4" />
              Xuất Sổ đăng ký đi
            </button>
          ) : (
            <button
              onClick={() => exportToExcel()}
              className="flex items-center gap-2 bg-slate-900 text-white px-4 py-2.5 rounded-xl text-xs font-bold hover:bg-slate-800 transition-all shadow-lg shadow-slate-200"
            >
              <Download className="w-4 h-4" />
              Xuất Excel
            </button>
          )}

          <div className="relative">
            <select 
              className="appearance-none bg-slate-50 border-none py-2.5 pl-4 pr-10 rounded-xl text-xs font-bold text-slate-600 focus:ring-2 focus:ring-blue-500/10 outline-none cursor-pointer transition-all"
              value={internalFilter}
              onChange={(e) => setInternalFilter(e.target.value)}
            >
              <option value="ALL">Tất cả loại</option>
              <option value="OUTGOING">Văn bản đi</option>
              <option value="VAN_BAN_DEN">Văn bản đến</option>
              <option value="OTHER">Tài liệu khác</option>
              <option value="AI_PENDING">⚠ Chờ xác minh AI</option>
              {docTypes.map(type => (
                <option key={type.id} value={type.id}>{type.label}</option>
              ))}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
          </div>

          <button
            onClick={() => setShowAdvancedFilter(v => !v)}
            className={cn(
              "flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold uppercase transition-all border",
              showAdvancedFilter ? "bg-blue-600 text-white border-blue-600" : "bg-slate-50 text-slate-600 border-transparent hover:bg-slate-100"
            )}
          >
            <SlidersHorizontal className="w-4 h-4" />
            Lọc nâng cao
          </button>
        </div>
      </div>

      {showAdvancedFilter && (
        <div className="p-6 border-b border-slate-100 bg-slate-50/50 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <div>
            <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Từ ngày</label>
            <input type="date" value={filterDateFrom} onChange={e => setFilterDateFrom(e.target.value)}
              className="w-full bg-white border border-slate-150 rounded-xl py-2 px-3 text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10" />
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Đến ngày</label>
            <input type="date" value={filterDateTo} onChange={e => setFilterDateTo(e.target.value)}
              className="w-full bg-white border border-slate-150 rounded-xl py-2 px-3 text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10" />
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Độ mật</label>
            <select value={filterConfidentiality} onChange={e => setFilterConfidentiality(e.target.value)}
              className="w-full bg-white border border-slate-150 rounded-xl py-2 px-3 text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10">
              <option value="">Tất cả</option>
              <option value="Thường">Thường</option>
              <option value="Mật">Mật</option>
              <option value="Tối mật">Tối mật</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Trạng thái</label>
            <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}
              className="w-full bg-white border border-slate-150 rounded-xl py-2 px-3 text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10">
              <option value="">Tất cả</option>
              <option value="đã xử lý">Đã xử lý</option>
              <option value="chưa xử lý">Chưa xử lý</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Giải quyết nội dung</label>
            <select value={filterContentResolved} onChange={e => setFilterContentResolved(e.target.value)}
              className="w-full bg-white border border-slate-150 rounded-xl py-2 px-3 text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10">
              <option value="">Tất cả</option>
              <option value="resolved">Đã giải quyết</option>
              <option value="unresolved">Chưa giải quyết</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Phòng ban</label>
            <select value={filterDepartmentId} onChange={e => setFilterDepartmentId(e.target.value)}
              className="w-full bg-white border border-slate-150 rounded-xl py-2 px-3 text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10">
              <option value="">Tất cả</option>
              <option value="SHARED">Chung công ty</option>
              {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/50">
              <th className="p-6 w-10">
                <input
                  type="checkbox"
                  checked={filteredDocs.length > 0 && filteredDocs.every(d => selectedIds.has(d.id!))}
                  onChange={(e) => {
                    if (e.target.checked) setSelectedIds(new Set(filteredDocs.map(d => d.id!)));
                    else setSelectedIds(new Set());
                  }}
                  className="w-4 h-4 accent-blue-600"
                  title="Chọn tất cả"
                />
              </th>
              <th className="p-6 text-[11px] uppercase font-bold text-slate-400 tracking-wider">Thông tin văn bản</th>
              <th className="p-6 text-[11px] uppercase font-bold text-slate-400 tracking-wider">Ngày ban hành</th>
              <th className="p-6 text-[11px] uppercase font-bold text-slate-400 tracking-wider">Lưu trữ</th>
              <th className="p-6 text-[11px] uppercase font-bold text-slate-400 tracking-wider">Trạng thái</th>
              <th className="p-6 text-[11px] uppercase font-bold text-slate-400 tracking-wider text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            <AnimatePresence>
              {filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-12 text-center text-sm text-slate-400 italic">
                    Không tìm thấy văn bản nào phù hợp.
                  </td>
                </tr>
              ) : (
                filteredDocs.map((doc, index) => {
                  const expiry = getExpiryStatus(doc.expiryDate);
                  return (
                    <motion.tr
                      key={doc.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: index * 0.05 }}
                      className="hover:bg-slate-50/50 transition-colors group"
                    >
                      <td className="p-6">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(doc.id!)}
                          onChange={() => toggleSelect(doc)}
                          className="w-4 h-4 accent-blue-600"
                        />
                      </td>
                      <td className="p-6">
                        <div className="flex items-center gap-4">
                          <div className={cn("w-10 h-10 rounded-xl border flex items-center justify-center shrink-0", getBadgeColor(doc.type))}>
                            <FileText className="w-5 h-5" />
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span className="text-sm font-bold text-slate-900 truncate max-w-[240px]">{doc.title}</span>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-[10px] font-mono font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded uppercase">{doc.number}</span>
                              <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded border uppercase", getBadgeColor(doc.type))}>
                                {getTypeLabel(doc.type)}
                              </span>
                              <span className={cn(
                                "text-[9px] font-bold px-1.5 py-0.5 rounded uppercase",
                                doc.departmentId ? "text-emerald-700 bg-emerald-50" : "text-slate-500 bg-slate-100"
                              )}>
                                {getDepartmentBadge(doc)}
                              </span>
                              {doc.sender && (
                                <span className="text-[10px] text-slate-400 font-medium italic">Từ: {doc.sender}</span>
                              )}
                            </div>

                            {/* ISO Compliance tags */}
                            <div className="flex flex-wrap items-center gap-1.5 mt-2">
                              <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50/50 border border-emerald-100 px-1.5 py-0.5 rounded uppercase" title="Phiên bản">
                                v{doc.version || '1.0'}
                              </span>
                              <span className={cn(
                                "text-[9px] font-bold px-1.5 py-0.5 rounded uppercase border",
                                doc.confidentiality === 'Tối mật' 
                                  ? "bg-red-50 text-red-600 border-red-100" 
                                  : doc.confidentiality === 'Mật' 
                                    ? "bg-amber-50 text-amber-600 border-amber-100" 
                                    : "bg-slate-50 text-slate-500 border-slate-100"
                              )} title="Độ bảo mật">
                                {doc.confidentiality || 'Thường'}
                              </span>
                              <span className="text-[9px] font-bold text-blue-700 bg-blue-50/50 border border-blue-100/50 px-1.5 py-0.5 rounded uppercase" title="Thời hạn lưu trữ">
                                ISO: {doc.retentionPeriod || 'Vĩnh viễn'}
                              </span>
                              <span className={cn(
                                "text-[9px] font-black px-1.5 py-0.5 rounded uppercase",
                                doc.isoStatus === 'Hết hiệu lực'
                                  ? "bg-red-100 text-red-800"
                                  : doc.isoStatus === 'Đang soạn thảo'
                                    ? "bg-yellow-100 text-yellow-800"
                                    : doc.isoStatus === 'Đã phê duyệt'
                                      ? "bg-blue-100 text-blue-800"
                                      : "bg-emerald-100 text-emerald-800"
                              )} title="Trạng thái hiệu lực">
                                {doc.isoStatus || 'Đang hiệu lực'}
                              </span>
                              {(() => {
                                const rStatus = getRetentionStatus(doc);
                                if (rStatus === 'ok' || rStatus === 'permanent') return null;
                                const label = rStatus === 'destroyed'
                                  ? 'Đã hủy bản cứng'
                                  : rStatus === 'expired'
                                    ? `Hết hạn lưu trữ · ${formatRetentionDays(doc)}`
                                    : `Sắp hết hạn lưu trữ · ${formatRetentionDays(doc)}`;
                                const color = rStatus === 'destroyed'
                                  ? 'bg-slate-800 text-white'
                                  : rStatus === 'expired'
                                    ? 'bg-red-100 text-red-700'
                                    : 'bg-amber-100 text-amber-700';
                                return (
                                  <span className={cn("text-[9px] font-black px-1.5 py-0.5 rounded uppercase", color)} title="Cảnh báo hết hạn lưu trữ (ISO 15489)">
                                    {label}
                                  </span>
                                );
                              })()}
                              {!doc.fileUrl && (
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded uppercase bg-red-100 text-red-700 flex items-center gap-1" title="Văn bản chưa có file scan (bản cứng đã đóng dấu) đính kèm">
                                  <AlertTriangle className="w-2.5 h-2.5" />
                                  Thiếu file scan
                                </span>
                              )}
                              {doc.digitizedByAI && !doc.aiVerified && (
                                <button
                                  onClick={() => handleVerifyAI(doc)}
                                  disabled={verifyingAIId === doc.id}
                                  className="text-[9px] font-black px-1.5 py-0.5 rounded uppercase bg-amber-100 text-amber-800 flex items-center gap-1 hover:bg-amber-200 transition-all disabled:opacity-50"
                                  title="Dữ liệu do AI số hóa tạo ra tự động — bấm để xác nhận đã kiểm tra chính xác"
                                >
                                  <Sparkles className="w-2.5 h-2.5" />
                                  AI — chờ xác minh
                                </button>
                              )}
                              {doc.type === 'VAN_BAN_DEN' && (() => {
                                const isOverdue = !doc.contentResolved && doc.processingDeadline && new Date(doc.processingDeadline) < new Date();
                                return (
                                  <span
                                    className={cn(
                                      "text-[9px] font-black px-1.5 py-0.5 rounded uppercase",
                                      doc.contentResolved ? "bg-emerald-100 text-emerald-800" : isOverdue ? "bg-red-100 text-red-700" : "bg-orange-100 text-orange-700"
                                    )}
                                    title="Trạng thái giải quyết nội dung — độc lập với việc đính kèm bản scan"
                                  >
                                    {doc.contentResolved
                                      ? 'Đã giải quyết nội dung'
                                      : isOverdue
                                        ? `Quá hạn xử lý · ${formatDate(doc.processingDeadline!)}`
                                        : doc.processingDeadline
                                          ? `Chưa giải quyết · hạn ${formatDate(doc.processingDeadline)}`
                                          : 'Chưa giải quyết nội dung'}
                                  </span>
                                );
                              })()}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-6">
                        <div className="flex flex-col">
                          <span className="text-sm font-medium text-slate-600">
                            {doc.type === 'VAN_BAN_DEN' && doc.receivedDate 
                              ? formatDate(doc.receivedDate) 
                              : formatDate(doc.dateIssued)}
                          </span>
                          <span className="text-[10px] text-slate-400 mt-1">
                            {doc.type === 'VAN_BAN_DEN' ? 'Ngày nhận' : 'Ban hành'}
                          </span>
                        </div>
                      </td>
                      <td className="p-6">
                        <div className="flex flex-col gap-1.5">
                          {doc.physicalLocation && (
                            <span className="text-[11px] flex items-center gap-2 text-slate-500">
                              <Folder className="w-3.5 h-3.5 text-slate-300" />
                              {doc.physicalLocation}
                            </span>
                          )}
                          {toLocationArray(doc.digitalLocation).map((loc, i) => (
                            <span key={i} className="text-[11px] flex items-center gap-2 text-slate-500">
                              <HardDrive className="w-3.5 h-3.5 text-slate-300" />
                              {loc.startsWith('http') ? (
                                <a href={loc} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline font-medium">
                                  Mở link tài liệu số
                                </a>
                              ) : (
                                <span className="flex items-center gap-1">
                                  {getFolderName(loc)}
                                  {isFolderClosed(loc) && <Lock className="w-2.5 h-2.5 text-amber-600" />}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="p-6">
                        <div className="flex flex-col gap-1.5 items-start">
                          <button
                            onClick={() => handleToggleStatus(doc)}
                            disabled={togglingStatusId === doc.id}
                            title={doc.status === 'đã xử lý' ? 'Bấm để đưa về chưa xử lý' : 'Tự động chuyển khi đính kèm bản scan'}
                            className={cn(
                              "text-[10px] font-bold px-2 py-1 rounded-full border flex items-center gap-1.5 w-fit transition-all disabled:opacity-50",
                              doc.status === 'đã xử lý'
                                ? "bg-emerald-50 text-emerald-600 border-emerald-100 hover:bg-emerald-100"
                                : "bg-orange-50 text-orange-600 border-orange-100 hover:bg-orange-100"
                            )}
                          >
                            {doc.status === 'đã xử lý' ? <RotateCcw className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                            {doc.status === 'đã xử lý' ? 'Đã xử lý' : 'Chưa xử lý'}
                          </button>
                          {doc.type === 'HOP_DONG' && expiry && (
                            <span className={cn("text-[10px] font-bold px-2 py-1 rounded-full border flex items-center gap-1.5 w-fit", expiry.color)}>
                              <Clock className="w-3 h-3" />
                              {expiry.label}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-6">
                        <div className="flex items-center justify-end gap-2">
                          {doc.fileUrl && (
                            <button
                              onClick={() => setPreviewDoc(doc)}
                              className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center hover:bg-blue-600 hover:text-white transition-all shadow-sm shadow-blue-100"
                              title="Xem file"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            onClick={() => setQrDoc(doc)}
                            className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-blue-600 hover:text-white transition-all"
                            title="Mã QR"
                          >
                            <QrCode className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => onEdit(doc)}
                            className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-900 hover:text-white transition-all"
                            title="Sửa"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          {canCompleteDocument(currentUser, doc) && (
                            <button
                              onClick={() => doc.status === 'đã xử lý' && setHandoverDoc(doc)}
                              disabled={doc.status !== 'đã xử lý'}
                              className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-indigo-600 hover:text-white transition-all relative disabled:opacity-40 disabled:hover:bg-slate-100 disabled:hover:text-slate-500 disabled:cursor-not-allowed"
                              title={doc.status === 'đã xử lý' ? 'Sổ chuyển giao / ký nhận văn bản' : 'Chỉ trả bản cứng được sau khi đã đính kèm bản scan (đóng dấu)'}
                            >
                              <Send className="w-4 h-4" />
                              {(doc.handovers || []).some(h => !h.receivedAt) && (
                                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-amber-500 rounded-full border-2 border-white" title="Có chuyển giao chưa ký nhận" />
                              )}
                            </button>
                          )}
                          <button
                            onClick={async () => {
                              if (!window.confirm('Bạn có chắc chắn muốn xóa văn bản này?')) return;
                              try {
                                await deleteDocument(doc.id!);
                              } catch (err: any) {
                                alert(err?.message || 'Lỗi khi xóa văn bản.');
                              }
                            }}
                            className="w-9 h-9 rounded-xl bg-red-50 text-red-500 flex items-center justify-center hover:bg-red-600 hover:text-white transition-all shadow-sm shadow-red-100"
                            title="Xóa"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </motion.tr>
                  );
                })
              )}
            </AnimatePresence>
          </tbody>
        </table>
      </div>
      <QRCodeModal document={qrDoc} onClose={() => setQrDoc(null)} />
      {previewDoc && <FilePreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />}
      <ImportModal isOpen={isImportModalOpen} onClose={() => setIsImportModalOpen(false)} onSuccess={() => {}} />

      {selectedIds.size > 0 && (() => {
        const selectedDocs = documents.filter(d => selectedIds.has(d.id!));
        const allDestroyEligible = selectedDocs.length > 0 && selectedDocs.every(canMarkDestroyed);
        return (
          <div className="sticky bottom-0 left-0 right-0 bg-slate-900 text-white px-6 py-4 flex items-center justify-between shadow-2xl z-20 flex-wrap gap-3">
            <span className="text-xs font-bold">
              Đã chọn {selectedIds.size} tài liệu
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => setSelectedIds(new Set())}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-300 hover:text-white transition-all"
              >
                Bỏ chọn tất cả
              </button>
              <button
                onClick={() => exportSelectedExcel(selectedDocs)}
                className="px-4 py-2.5 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold uppercase flex items-center gap-2 transition-all"
              >
                <Download className="w-4 h-4" />
                Xuất Excel
              </button>
              {currentUser.role === 'Admin' && (
                <button
                  onClick={() => setBulkAction('department')}
                  className="px-4 py-2.5 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold uppercase flex items-center gap-2 transition-all"
                >
                  <Folder className="w-4 h-4" />
                  Đổi phòng ban
                </button>
              )}
              {currentUser.role === 'Admin' && (
                <button
                  onClick={() => setBulkAction('assign')}
                  className="px-4 py-2.5 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold uppercase flex items-center gap-2 transition-all"
                >
                  <UserCheck className="w-4 h-4" />
                  Gán người xử lý
                </button>
              )}
              <button
                onClick={() => setBulkAction('folder')}
                className="px-4 py-2.5 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold uppercase flex items-center gap-2 transition-all"
              >
                <Folder className="w-4 h-4" />
                Gắn hồ sơ công việc
              </button>
              {currentUser.role === 'Admin' && (
                <button
                  onClick={() => setBulkAction('viewers')}
                  className="px-4 py-2.5 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold uppercase flex items-center gap-2 transition-all"
                >
                  <Eye className="w-4 h-4" />
                  Gán quyền xem
                </button>
              )}
              <button
                onClick={() => allDestroyEligible && setShowDestructionModal(true)}
                disabled={!allDestroyEligible}
                title={allDestroyEligible ? '' : 'Chỉ áp dụng khi tất cả tài liệu đã chọn đều hết hạn lưu trữ và đủ quyền hủy'}
                className="px-5 py-2.5 bg-red-600 hover:bg-red-700 rounded-xl text-xs font-bold uppercase flex items-center gap-2 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ClipboardCheck className="w-4 h-4" />
                Lập biên bản hủy
              </button>
            </div>
          </div>
        );
      })()}

      {handoverDoc && (
        <HandoverModal
          document={handoverDoc}
          onClose={() => setHandoverDoc(null)}
        />
      )}

      {showDestructionModal && (
        <DestructionRecordModal
          documents={documents.filter(d => selectedIds.has(d.id!))}
          onClose={() => setShowDestructionModal(false)}
          onSuccess={() => {
            setShowDestructionModal(false);
            setSelectedIds(new Set());
          }}
        />
      )}

      {bulkAction && (
        <BulkActionModal
          kind={bulkAction}
          documents={documents.filter(d => selectedIds.has(d.id!))}
          departments={departments}
          storageFolders={settings?.storageFolders || []}
          onClose={() => setBulkAction(null)}
          onSuccess={() => {
            setBulkAction(null);
            setSelectedIds(new Set());
          }}
        />
      )}
    </div>
  );
}
