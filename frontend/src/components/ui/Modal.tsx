'use client';

import type { ReactNode } from 'react';
import { Portal } from './Portal';
import { AnimatePresence, motion } from 'motion/react';
import { modal, overlay } from '@/lib/motion';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useOverlay } from './useOverlay';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const widths = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' };

export function Modal({ open, onClose, title, description, children, footer, size = 'md', className }: ModalProps) {
  const ref = useOverlay(open, onClose);
  return (
    <Portal>
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6">
          <motion.div className="absolute inset-0 bg-[var(--overlay)] backdrop-blur-[2px]" variants={overlay} initial="hidden" animate="show" exit="exit" onClick={onClose} />
          <motion.div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            tabIndex={-1}
            variants={modal}
            initial="hidden"
            animate="show"
            exit="exit"
            className={cn('relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-card shadow-[var(--shadow-pop)] outline-none sm:rounded-2xl', widths[size], className)}
          >
            {title && (
              <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-2 sm:px-7">
                <div>
                  <h2 className="font-display text-[28px] leading-tight">{title}</h2>
                  {description && <p className="mt-1 text-sm text-muted">{description}</p>}
                </div>
                <button data-close onClick={onClose} className="-mr-2 rounded-full p-2 text-muted hover:bg-surface hover:text-ink" aria-label="Close">
                  <X className="h-5 w-5" />
                </button>
              </div>
            )}
            <div className="thin-scroll flex-1 overflow-y-auto px-6 py-4 sm:px-7">{children}</div>
            {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-4 sm:px-7 safe-bottom">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
    </Portal>
  );
}
