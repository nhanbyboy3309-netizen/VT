import React from 'react';
import { Document } from '../types';
import { apiService } from '../services/apiService';
import { X, ExternalLink, Download } from 'lucide-react';
import { motion } from 'motion/react';

interface Props {
  document: Document;
  onClose: () => void;
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp)$/i;

export default function FilePreviewModal({ document: doc, onClose }: Props) {
  const url = apiService.getFileUrl(doc.fileUrl);
  const isImage = IMAGE_EXT.test(doc.fileUrl || '');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm"
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="relative bg-white rounded-[32px] w-full max-w-4xl h-[88vh] overflow-hidden shadow-2xl flex flex-col"
      >
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 truncate">{doc.number} — {doc.title}</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 ml-4">
            <a
              href={url}
              download
              className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-900 hover:text-white transition-all"
              title="Tải xuống"
            >
              <Download className="w-4 h-4" />
            </a>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-900 hover:text-white transition-all"
              title="Mở trong tab mới"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
            <button onClick={onClose} className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-red-600 hover:text-white transition-all" title="Đóng">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 bg-slate-100">
          {isImage ? (
            <div className="w-full h-full overflow-auto flex items-center justify-center p-4">
              <img src={url} alt={doc.title} className="max-w-full max-h-full object-contain rounded-xl shadow-md" />
            </div>
          ) : (
            <iframe src={url} title={doc.title} className="w-full h-full border-none" />
          )}
        </div>
      </motion.div>
    </div>
  );
}
