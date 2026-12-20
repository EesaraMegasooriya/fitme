'use client';

import type { ReactNode } from 'react';
import { Portal } from './Portal';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useOverlay } from './useOverlay';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
  side?: 'right' | 'left' | 'bottom';
  className?: string;
}

export function Drawer({ open, onClose, title, children, footer, side = 'right', className }: DrawerProps) {
  const ref = useOverlay(open, onClose);
  const from = side === 'right' ? { x: '100%' } : side === 'left' ? { x: '-100%' } : { y: '100%' };
  const pos =
    side === 'right' ? 'right-0 top-0 h-full w-full max-w-md' :
    side === 'left' ? 'left-0 top-0 h-full w-[86%] max-w-xs' :
    'bottom-0 left-0 max-h-[88dvh] w-full rounded-t-2xl';
  return (
    <Portal>
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[65]">
          <motion.div className="absolute inset-0 bg-[var(--overlay)]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            tabIndex={-1}
            initial={from}
            animate={{ x: 0, y: 0 }}
            exit={from}
            transition={{ type: 'spring', damping: 34, stiffness: 340 }}
            className={cn('absolute flex flex-col bg-card shadow-[var(--shadow-pop)] outline-none', pos, className)}
          >
            {side === 'bottom' && <div className="mx-auto mt-3 h-1 w-10 rounded-full bg-line-strong" aria-hidden />}
            {title && (
              <div className="flex items-center justify-between px-6 pt-5 pb-3">
                <h2 className="font-display text-2xl">{title}</h2>
                <button data-close onClick={onClose} className="-mr-2 rounded-full p-2 text-muted hover:bg-surface hover:text-ink" aria-label="Close">
                  <X className="h-5 w-5" />
                </button>
              </div>
            )}
            <div className="thin-scroll flex-1 overflow-y-auto px-6 pb-6">{children}</div>
            {footer && <div className="border-t border-line px-6 py-4 safe-bottom">{footer}</div>}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
    </Portal>
  );
}
