'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '@/lib/utils';
import { dropdown } from '@/lib/motion';

export interface MenuItem { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean }

interface DropdownProps {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  items?: (MenuItem | 'divider')[];
  children?: ReactNode;
  align?: 'left' | 'right';
  className?: string;
  panelClassName?: string;
}

/** Popover menu with outside-click and Escape handling. */
export function Dropdown({ trigger, items, children, align = 'right', className, panelClassName }: DropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div ref={ref} className={cn('relative', className)}>
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            variants={dropdown}
            initial="hidden"
            animate="show"
            exit="exit"
            className={cn(
              'absolute top-full z-50 mt-2 min-w-[200px] overflow-hidden rounded-2xl border border-line bg-card p-1.5 shadow-[var(--shadow-lift)]',
              align === 'right' ? 'right-0' : 'left-0',
              panelClassName,
            )}
            onClick={(e) => { if ((e.target as HTMLElement).closest('[data-menu-close]')) setOpen(false); }}
          >
            {children}
            {items?.map((item, i) =>
              item === 'divider' ? (
                <div key={i} className="my-1 h-px bg-line" />
              ) : (
                <button
                  key={item.label}
                  role="menuitem"
                  data-menu-close
                  disabled={item.disabled}
                  onClick={item.onSelect}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-colors hover:bg-surface disabled:opacity-40',
                    item.danger ? 'text-danger' : 'text-ink',
                  )}
                >
                  {item.icon && <span className="text-muted [&>svg]:h-4 [&>svg]:w-4">{item.icon}</span>}
                  {item.label}
                </button>
              ),
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
