import React, { useEffect, useMemo, useState } from 'react';
import { subscribeToDocuments, subscribeToDocumentTypes } from '../services/documentService';
import { subscribeToDepartments } from '../services/departmentService';
import { apiService } from '../services/apiService';
import { Document, DocumentTypeConfig, Department, DestructionRecord } from '../types';
import { formatDate, cn } from '../lib/utils';
import { BarChart3, Download, Archive, Users, FileText, ChevronDown, ChevronUp, History, Search } from 'lucide-react';
import { utils, writeFile } from 'xlsx';

function startOfMonthISO(): string {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().split('T')[0];
}

export default function ReportsView() {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [docTypes, setDocTypes] = useState<DocumentTypeConfig[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [destructionRecords, setDestructionRecords] = useState<DestructionRecord[]>([]);
  const [dateFrom, setDateFrom] = useState(startOfMonthISO());
  const [dateTo, setDateTo] = useState(new Date().toISOString().split('T')[0]);
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [expandedRecordId, setExpandedRecordId] = useState<number | null>(null);
  const [workflowLog, setWorkflowLog] = useState<any[]>([]);
  const [logSearch, setLogSearch] = useState('');
  const currentUser = JSON.parse(localStorage.getItem('user') || '{}');
  const isAdmin = currentUser.role === 'Admin';

  useEffect(() => {
    const unsubDocs = subscribeToDocuments(setDocuments);
    const unsubTypes = subscribeToDocumentTypes(setDocTypes);
    const unsubDepartments = subscribeToDepartments(setDepartments);
    apiService.getDestructionRecords().then(setDestructionRecords).catch(() => {});
    if (isAdmin) {
      apiService.getWorkflowLog(500).then(setWorkflowLog).catch(() => {});
    }
    return () => {
      unsubDocs();
      unsubTypes();
      unsubDepartments();
    };
  }, []);

  const filteredLog = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return workflowLog;
    return workflowLog.filter((e: any) =>
      (e.action || '').toLowerCase().includes(q) ||
      (e.user_name || '').toLowerCase().includes(q) ||
      (e.doc_number || '').toLowerCase().includes(q) ||
      (e.doc_title || '').toLowerCase().includes(q)
    );
  }, [workflowLog, logSearch]);

  const getTypeLabel = (typeId: string) => docTypes.find(t => t.id === typeId)?.label || typeId;

  const periodDocs = useMemo(() => {
    return documents.filter(d => {
      const relevantDate = d.type === 'VAN_BAN_DEN' && d.receivedDate ? d.receivedDate : d.dateIssued;
      if (!relevantDate) return false;
      if (dateFrom && relevantDate < dateFrom) return false;
      if (dateTo && relevantDate > dateTo) return false;
      if (departmentFilter && departmentFilter !== (d.departmentId || 'SHARED')) return false;
      return true;
    });
  }, [documents, dateFrom, dateTo, departmentFilter]);

  const stats = useMemo(() => {
    const outgoing = periodDocs.filter(d => {
      const dt = docTypes.find(t => t.id === d.type);
      return d.type !== 'VAN_BAN_DEN' && dt?.requiresNumber !== false;
    }).length;
    const incoming = periodDocs.filter(d => d.type === 'VAN_BAN_DEN').length;
    const other = periodDocs.filter(d => docTypes.find(t => t.id === d.type)?.requiresNumber === false).length;
    const processed = periodDocs.filter(d => d.status === 'đã xử lý').length;
    const pending = periodDocs.length - processed;
    const overdue = periodDocs.filter(d => d.type === 'VAN_BAN_DEN' && !d.contentResolved && d.processingDeadline && new Date(d.processingDeadline) < new Date()).length;
    const missingScan = periodDocs.filter(d => !d.fileUrl).length;

    const byDept: Record<string, number> = {};
    periodDocs.forEach(d => {
      const key = d.departmentId || 'SHARED';
      byDept[key] = (byDept[key] || 0) + 1;
    });

    const byType: Record<string, number> = {};
    periodDocs.forEach(d => { byType[d.type] = (byType[d.type] || 0) + 1; });

    return { total: periodDocs.length, outgoing, incoming, other, processed, pending, overdue, missingScan, byDept, byType };
  }, [periodDocs, docTypes]);

  const getDeptName = (key: string) => key === 'SHARED' ? 'Chung công ty' : (departments.find(d => d.id === key)?.name || key);

  const exportReport = () => {
    const data = periodDocs.map(d => ({
      'Mã số': d.number,
      'Tiêu đề': d.title,
      'Loại': getTypeLabel(d.type),
      'Ngày': formatDate(d.type === 'VAN_BAN_DEN' && d.receivedDate ? d.receivedDate : d.dateIssued),
      'Phòng ban': getDeptName(d.departmentId || 'SHARED'),
      'Trạng thái': d.status || 'chưa xử lý',
      'Có file scan': d.fileUrl ? 'Có' : 'Thiếu'
    }));
    const worksheet = utils.json_to_sheet(data);
    const workbook = utils.book_new();
    utils.book_append_sheet(workbook, worksheet, 'Báo cáo');
    writeFile(workbook, `bao_cao_van_thu_${dateFrom}_${dateTo}.xlsx`);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm">
        <h1 className="text-xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
          <BarChart3 className="w-6 h-6 text-blue-600" />
          Báo cáo thống kê
        </h1>
        <p className="text-xs text-slate-500 font-semibold tracking-wide mt-1">
          Thống kê văn bản theo kỳ, phục vụ báo cáo công tác văn thư lưu trữ định kỳ.
        </p>

        <div className="flex flex-wrap items-end gap-3 mt-5">
          <div>
            <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Từ ngày</label>
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
              className="bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10" />
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Đến ngày</label>
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
              className="bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10" />
          </div>
          {isAdmin && (
            <div>
              <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Phòng ban</label>
              <select value={departmentFilter} onChange={e => setDepartmentFilter(e.target.value)}
                className="bg-slate-50 border-none py-2.5 px-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10">
                <option value="">Tất cả</option>
                <option value="SHARED">Chung công ty</option>
                {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          )}
          <button onClick={exportReport} className="flex items-center gap-2 bg-slate-900 text-white px-4 py-2.5 rounded-xl text-xs font-bold hover:bg-slate-800 transition-all ml-auto">
            <Download className="w-4 h-4" /> Xuất Excel
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Tổng văn bản', value: stats.total, color: 'text-slate-900' },
          { label: 'Văn bản đi', value: stats.outgoing, color: 'text-blue-600' },
          { label: 'Văn bản đến', value: stats.incoming, color: 'text-emerald-600' },
          { label: 'Tài liệu khác', value: stats.other, color: 'text-slate-600' },
          { label: 'Đã xử lý', value: stats.processed, color: 'text-emerald-600' },
          { label: 'Chưa xử lý', value: stats.pending, color: 'text-orange-600' },
          { label: 'Quá hạn xử lý', value: stats.overdue, color: 'text-red-600' },
          { label: 'Thiếu file scan', value: stats.missingScan, color: 'text-red-600' }
        ].map(s => (
          <div key={s.label} className="bg-white rounded-3xl p-5 border border-slate-100 shadow-sm">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{s.label}</p>
            <p className={cn("text-2xl font-extrabold mt-1", s.color)}>{s.value}</p>
          </div>
        ))}
      </div>

      {isAdmin && (
        <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm">
          <h3 className="text-xs font-bold uppercase tracking-wider text-blue-600 flex items-center gap-2 mb-4">
            <Users className="w-4 h-4" /> Theo phòng ban
          </h3>
          <div className="space-y-2">
            {Object.entries(stats.byDept).sort((a: [string, number], b: [string, number]) => b[1] - a[1]).map(([key, count]) => (
              <div key={key} className="flex items-center justify-between text-xs bg-slate-50 rounded-xl px-4 py-2.5">
                <span className="font-bold text-slate-700">{getDeptName(key)}</span>
                <span className="font-extrabold text-slate-900">{count}</span>
              </div>
            ))}
            {Object.keys(stats.byDept).length === 0 && (
              <p className="text-xs text-slate-400 italic">Không có văn bản nào trong kỳ này.</p>
            )}
          </div>
        </div>
      )}

      <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm">
        <h3 className="text-xs font-bold uppercase tracking-wider text-blue-600 flex items-center gap-2 mb-4">
          <FileText className="w-4 h-4" /> Theo loại văn bản
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          {Object.entries(stats.byType).sort((a: [string, number], b: [string, number]) => b[1] - a[1]).map(([typeId, count]) => (
            <div key={typeId} className="flex items-center justify-between text-xs bg-slate-50 rounded-xl px-4 py-2.5">
              <span className="font-bold text-slate-700 truncate">{getTypeLabel(typeId)}</span>
              <span className="font-extrabold text-slate-900 shrink-0 ml-2">{count}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm">
        <h3 className="text-xs font-bold uppercase tracking-wider text-red-600 flex items-center gap-2 mb-4">
          <Archive className="w-4 h-4" /> Biên bản hủy tài liệu
        </h3>
        <div className="space-y-2">
          {destructionRecords.map(r => (
            <div key={r.id} className="bg-slate-50 rounded-2xl overflow-hidden">
              <button
                onClick={() => setExpandedRecordId(expandedRecordId === r.id ? null : r.id)}
                className="w-full flex items-center justify-between px-4 py-3 text-left"
              >
                <div>
                  <p className="text-xs font-bold text-slate-800">Biên bản số {r.recordNumber}</p>
                  <p className="text-[10px] text-slate-400 mt-0.5">{formatDate(r.date)} · {r.documentIds.length} tài liệu · {r.councilMembers.length} thành viên hội đồng</p>
                </div>
                {expandedRecordId === r.id ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
              </button>
              {expandedRecordId === r.id && (
                <div className="px-4 pb-4 space-y-3 border-t border-slate-100 pt-3">
                  {r.reason && <p className="text-xs text-slate-600"><b>Lý do:</b> {r.reason}</p>}
                  <div>
                    <p className="text-[10px] uppercase font-bold text-slate-400 mb-1">Hội đồng</p>
                    <ul className="text-xs text-slate-600 space-y-0.5">
                      {r.councilMembers.map((m, i) => <li key={i}>{m.name}{m.title ? ` — ${m.title}` : ''}</li>)}
                    </ul>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase font-bold text-slate-400 mb-1">Tài liệu đã hủy</p>
                    <ul className="text-xs text-slate-600 space-y-0.5">
                      {r.documentIds.map(id => {
                        const d = documents.find(doc => String(doc.id) === String(id));
                        return <li key={id}>{d ? `${d.number} — ${d.title}` : `#${id}`}</li>;
                      })}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          ))}
          {destructionRecords.length === 0 && (
            <p className="text-xs text-slate-400 italic">Chưa có biên bản hủy tài liệu nào.</p>
          )}
        </div>
      </div>

      {isAdmin && (
        <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm">
          <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-blue-600 flex items-center gap-2">
              <History className="w-4 h-4" /> Nhật ký hệ thống
            </h3>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
              <input
                value={logSearch}
                onChange={e => setLogSearch(e.target.value)}
                placeholder="Tìm theo người dùng, hành động, số hiệu..."
                className="bg-slate-50 border-none py-2 pl-9 pr-4 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500/10 w-72"
              />
            </div>
          </div>
          <div className="max-h-96 overflow-y-auto space-y-1.5">
            {filteredLog.map((e: any) => (
              <div key={e.id} className="flex items-start justify-between gap-3 text-xs bg-slate-50 rounded-xl px-4 py-2.5">
                <div className="min-w-0">
                  <p className="font-bold text-slate-700">
                    {e.action}{e.doc_number ? ` — ${e.doc_number}` : ''}
                  </p>
                  {e.doc_title && <p className="text-slate-500 truncate">{e.doc_title}</p>}
                  {e.comment && <p className="text-slate-400 italic truncate">{e.comment}</p>}
                </div>
                <div className="text-right shrink-0">
                  <p className="font-semibold text-slate-600">{e.user_name || 'Hệ thống'}</p>
                  <p className="text-[10px] text-slate-400">{new Date(e.timestamp).toLocaleString('vi-VN')}</p>
                </div>
              </div>
            ))}
            {filteredLog.length === 0 && (
              <p className="text-xs text-slate-400 italic">Không có hoạt động nào phù hợp.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
