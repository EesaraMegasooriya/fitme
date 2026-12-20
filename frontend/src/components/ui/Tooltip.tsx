'use client';

import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '@/lib/utils';

export function Tooltip({ content, children, side = 'top', className }: { content: ReactNode; children: ReactNode; side?: 'top' | 'bottom' | 'right'; className?: string }) {
  const [open, setOpen] = useState(false);
  const pos = side === 'top' ? 'bottom-full mb-2 left-1/2 -translate-x-1/2' : side === 'bottom' ? 'top-full mt-2 left-1/2 -translate-x-1/2' : 'left-full ml-3 top-1/2 -translate-y-1/2';
  return (
    <span
      className={cn('relative inline-flex', className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      <AnimatePresence>
        {open && (
          <motion.span
            role="tooltip"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className={cn('pointer-events-none absolute z-50 rounded-lg bg-ink px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap text-canvas shadow-lg', pos)}
          >
            {content}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
