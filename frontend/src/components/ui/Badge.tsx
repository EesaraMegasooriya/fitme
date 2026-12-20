'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Tone = 'neutral' | 'accent' | 'dark' | 'success' | 'warning' | 'danger' | 'outline';
const tones: Record<Tone, string> = {
  neutral: 'bg-surface text-ink-soft',
  accent: 'bg-accent-soft text-accent-ink',
  dark: 'bg-ink text-canvas',
  success: 'bg-success/12 text-success',
  warning: 'bg-warning/15 text-warning',
  danger: 'bg-danger/12 text-danger',
  outline: 'border border-line-strong text-muted',
};

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: Tone; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-[11px] font-medium tracking-wide whitespace-nowrap', tones[tone], className)}>
      {children}
    </span>
  );
}

interface ChipProps { active?: boolean; onClick?: () => void; children: ReactNode; count?: number; className?: string }
export function Chip({ active, onClick, children, count, className }: ChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex h-9 shrink-0 items-center gap-2 rounded-md border px-3.5 text-[13px] whitespace-nowrap transition-all',
        active ? 'border-ink bg-ink text-canvas' : 'border-line bg-card text-ink-soft hover:border-line-strong hover:text-ink',
        className,
      )}
    >
      {children}
      {count !== undefined && <span className={cn('text-[11px] tabular-nums', active ? 'text-canvas/60' : 'text-faint')}>{count}</span>}
    </button>
  );
}
