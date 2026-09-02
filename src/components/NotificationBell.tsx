import React, { useEffect, useMemo, useState } from 'react';
import { subscribeToDocuments } from '../services/documentService';
import { Document } from '../types';
import { Bell, Sparkles, Send, ClipboardList } from 'lucide-react';

interface Props {
  onOpenDocument: (doc: Document) => void;
}

interface NotificationItem {
  key: string;
  icon: React.ReactNode;
  label: string;
  sub: string;
  doc: Document;
}

export default function NotificationBell({ onOpenDocument }: Props) {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [open, setOpen] = useState(false);
  const currentUser = JSON.parse(localStorage.getItem('user') || '{}');
  const isAdmin = currentUser.role === 'Admin';

  useEffect(() => subscribeToDocuments(setDocuments), []);

  const items = useMemo((): NotificationItem[] => {
    const list: NotificationItem[] = [];

    documents.forEach(doc => {
      if (doc.type === 'VAN_BAN_DEN' && doc.assignedToUserId === currentUser.id && !doc.contentResolved) {
        const overdue = doc.processingDeadline && new Date(doc.processingDeadline) < new Date();
        list.push({
          key: `assigned-${doc.id}`,
          icon: <ClipboardList className="w-4 h-4 text-orange-500" />,
          label: `Được phân công xử lý: ${doc.number}`,
          sub: overdue ? 'Đã quá hạn xử lý' : doc.title,
          doc
        });
      }

      (doc.handovers || []).forEach(h => {
        if (!h.receivedAt && h.sentByName && (h.sentByName === currentUser.full_name || h.sentByName === currentUser.username)) {
          list.push({
            key: `handover-${doc.id}-${h.id}`,
            icon: <Send className="w-4 h-4 text-indigo-500" />,
            label: `Chờ ký nhận: ${doc.number}`,
            sub: `Đã giao cho ${h.recipientName}, chưa xác nhận`,
            doc
          });
        }
      });

      if (isAdmin && doc.digitizedByAI && !doc.aiVerified) {
        list.push({
          key: `ai-${doc.id}`,
          icon: <Sparkles className="w-4 h-4 text-amber-500" />,
          label: `Chờ xác minh dữ liệu AI: ${doc.number}`,
          sub: doc.title,
          doc
        });
      }
    });

    return list;
  }, [documents, currentUser.id, currentUser.full_name, currentUser.username, isAdmin]);

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(prev => !prev)}
        className="relative p-2 text-slate-400 hover:text-slate-600 transition-colors"
      >
        <Bell className="w-5 h-5" />
        {items.length > 0 && (
          <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full border-2 border-white" />
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-12 w-80 bg-white rounded-2xl shadow-2xl border border-slate-100 z-50 overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-100">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Thông báo ({items.length})</p>
            </div>
            <div className="max-h-96 overflow-y-auto">
              {items.length === 0 ? (
                <p className="text-xs text-slate-400 italic text-center py-8">Không có thông báo nào.</p>
              ) : (
                items.map(item => (
                  <button
                    key={item.key}
                    onClick={() => { onOpenDocument(item.doc); setOpen(false); }}
                    className="w-full text-left px-5 py-3 hover:bg-slate-50 transition-colors flex items-start gap-3 border-b border-slate-50 last:border-0"
                  >
                    <div className="mt-0.5 shrink-0">{item.icon}</div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-800 truncate">{item.label}</p>
                      <p className="text-[11px] text-slate-400 truncate">{item.sub}</p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
