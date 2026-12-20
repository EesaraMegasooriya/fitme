'use client';

import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { useId } from 'react';
import { cn } from '@/lib/utils';

export interface TabItem<T extends string> { id: T; label: ReactNode; count?: number }

interface TabsProps<T extends string> {
  tabs: TabItem<T>[];
  value: T;
  onChange: (v: T) => void;
  variant?: 'segmented' | 'underline';
  className?: string;
  ariaLabel?: string;
}

export function Tabs<T extends string>({ tabs, value, onChange, variant = 'segmented', className, ariaLabel }: TabsProps<T>) {
  const layoutId = useId();
  const onKey = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const next = tabs[(idx + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    onChange(next.id);
  };
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'scrollbar-none flex max-w-full overflow-x-auto',
        variant === 'segmented' ? 'gap-1 rounded-lg bg-surface p-1' : 'gap-6 border-b border-line',
        className,
      )}
    >
      {tabs.map((t, i) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onKeyDown={(e) => onKey(e, i)}
            onClick={() => onChange(t.id)}
            className={cn(
              'relative shrink-0 whitespace-nowrap text-sm transition-colors',
              variant === 'segmented' ? 'h-9 rounded-md px-4' : 'pb-3',
              active ? 'text-ink' : 'text-muted hover:text-ink',
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                className={cn('absolute', variant === 'segmented' ? 'inset-0 rounded-md bg-card shadow-[var(--shadow-soft)]' : 'inset-x-0 -bottom-px h-[2px] bg-ink')}
                transition={{ type: 'spring', damping: 30, stiffness: 400 }}
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5 font-medium">
              {t.label}
              {t.count !== undefined && <span className="text-[11px] tabular-nums text-faint">{t.count}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
