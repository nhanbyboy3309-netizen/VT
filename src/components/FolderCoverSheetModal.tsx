import React from 'react';
import { Document, StorageFolder } from '../types';
import { formatDate } from '../lib/utils';
import { X, Printer } from 'lucide-react';
import { motion } from 'motion/react';
import QRCodeDisplay from './QRCodeDisplay';

interface Props {
  folder: StorageFolder;
  documents: Document[];
  orgName?: string;
  appName?: string;
  logoUrl?: string;
  qrPayload: string;
  onClose: () => void;
}

export default function FolderCoverSheetModal({ folder, documents, orgName, appName, logoUrl, qrPayload, onClose }: Props) {
  const sortedDocs = [...documents].sort((a, b) => (a.number || '').localeCompare(b.number || ''));

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
      <style>{`
        @media print {
          body * { visibility: hidden; background: none !important; }
          .print-area, .print-area * { visibility: visible !important; }
          .print-area {
            position: fixed !important; left: 0 !important; top: 0 !important;
            width: 100vw !important; margin: 0 !important; padding: 2.5rem !important;
            background: white !important; box-shadow: none !important; border: none !important;
          }
          .no-print { display: none !important; }
        }
      `}</style>

      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-white rounded-[32px] max-w-2xl w-full overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
      >
        <div className="no-print p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <Printer className="w-5 h-5 text-emerald-600" />
            <h3 className="font-extrabold text-slate-800 text-sm">Bìa hồ sơ thư mục</h3>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-slate-200 rounded-lg text-slate-400 hover:text-slate-600 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto">
          <div className="print-area p-10 space-y-6">
            <div className="flex items-center justify-between border-b-2 border-slate-900 pb-4">
              <div className="flex items-center gap-3">
                {logoUrl && <img src={logoUrl} alt="Logo" className="w-12 h-12 object-contain" />}
                <div>
                  <p className="text-sm font-black uppercase tracking-tight text-slate-900">{orgName || 'Cơ quan / Tổ chức'}</p>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{appName || 'Hệ thống quản lý văn bản'}</p>
                </div>
              </div>
              <div className="w-24 h-24 shrink-0">
                <QRCodeDisplay data={qrPayload} size={96} />
              </div>
            </div>

            <div className="text-center space-y-1">
              <h2 className="text-lg font-black uppercase tracking-wide text-slate-900">Bìa hồ sơ</h2>
              <p className="text-base font-extrabold text-slate-800">{folder.name}</p>
              {folder.code && <p className="text-sm font-mono font-bold text-slate-600">Mã hồ sơ: {folder.code}</p>}
              <p className="text-xs text-slate-400 font-semibold">Vị trí lưu trữ: {folder.physicalLocation}</p>
              {folder.closedAt && (
                <p className="text-xs text-amber-700 font-bold">Hồ sơ đã đóng ngày {formatDate(folder.closedAt)}</p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Mục lục văn bản</p>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Tổng số: {sortedDocs.length} văn bản</p>
              </div>
              <table className="w-full text-xs border-collapse border border-slate-200">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="border border-slate-200 py-2 px-2 font-bold text-slate-500 uppercase text-[9px] w-10">STT</th>
                    <th className="border border-slate-200 py-2 px-2 font-bold text-slate-500 uppercase text-[9px]">Số hiệu</th>
                    <th className="border border-slate-200 py-2 px-2 font-bold text-slate-500 uppercase text-[9px]">Trích yếu</th>
                    <th className="border border-slate-200 py-2 px-2 font-bold text-slate-500 uppercase text-[9px] w-24">Ngày ban hành</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedDocs.map((d, idx) => (
                    <tr key={d.id}>
                      <td className="border border-slate-200 py-1.5 px-2 text-center text-slate-500">{idx + 1}</td>
                      <td className="border border-slate-200 py-1.5 px-2 font-mono font-bold text-slate-800">{d.number}</td>
                      <td className="border border-slate-200 py-1.5 px-2 text-slate-700">{d.title}</td>
                      <td className="border border-slate-200 py-1.5 px-2 text-slate-500">{formatDate(d.dateIssued)}</td>
                    </tr>
                  ))}
                  {sortedDocs.length === 0 && (
                    <tr>
                      <td colSpan={4} className="border border-slate-200 py-6 text-center text-slate-400">
                        Thư mục này chưa có văn bản nào.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="no-print p-5 border-t border-slate-100 bg-slate-50">
          <button
            onClick={() => window.print()}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl text-xs font-bold uppercase tracking-wide flex items-center justify-center gap-2 transition-all"
          >
            <Printer className="w-4 h-4" /> In bìa hồ sơ
          </button>
        </div>
      </motion.div>
    </div>
  );
}
