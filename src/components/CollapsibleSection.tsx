import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';

export default function CollapsibleSection({
  icon: Icon,
  title,
  defaultOpen = false,
  headerActions,
  children
}: {
  icon: any;
  title: string;
  defaultOpen?: boolean;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-2 text-blue-600 flex-1 min-w-0 text-left py-1"
        >
          <ChevronDown className={cn("w-3.5 h-3.5 text-slate-400 transition-transform shrink-0", open && "rotate-180")} />
          <Icon className="w-4 h-4 shrink-0" />
          <h3 className="text-xs font-bold uppercase tracking-wider truncate">{title}</h3>
        </button>
        {headerActions}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
            className="overflow-hidden"
          >
            <div className="pt-6 space-y-6">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
