import { cn } from '@/lib/utils';

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 text-ink', className)}>
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ink font-display text-lg italic text-canvas">F</span>
      {!compact && <span className="font-display text-[26px] leading-none tracking-tight">FitMe</span>}
    </span>
  );
}
