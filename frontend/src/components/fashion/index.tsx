'use client';

import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, CalendarClock, Check, Heart, Loader2, Scissors } from 'lucide-react';
import type { BgStatus, Ownership } from '@/types/api';
import type { Garment } from '@/lib/garments';
import { colorHex, OWNERSHIP_LABEL } from '@/lib/garments';
import { COLOR_MAP } from '@/lib/taxonomy';
import { cn } from '@/lib/utils';
import { Badge, Img } from '@/components/ui';

export function ColorDot({ color, className, title }: { color: string; className?: string; title?: string }) {
  return <span title={title ?? COLOR_MAP[color]?.label ?? color} className={cn('inline-block h-3 w-3 shrink-0 rounded-full ring-1 ring-black/10', className)} style={{ background: colorHex(color) }} />;
}

/** Garment image: transparent cutouts float on the studio backdrop; photos are shown as product cards. */
export function GarmentVisual({ garment, className, padded = true }: { garment: Pick<Garment, 'thumb' | 'name' | 'transparent' | 'processing'>; className?: string; padded?: boolean }) {
  return (
    <div className={cn('relative overflow-hidden', garment.transparent ? 'studio-backdrop' : 'bg-surface', className)}>
      <Img src={garment.thumb} alt={garment.name} className={cn('h-full w-full', garment.transparent && padded && 'p-[9%]')} imgClassName={garment.transparent ? 'garment-shadow' : undefined} fit={garment.transparent ? 'contain' : 'cover'} />
      {garment.processing && <ProcessingOverlay />}
    </div>
  );
}

/** Animated scan line shown while Photoroom is removing the background. */
export function ProcessingOverlay({ label = 'Removing background' }: { label?: string }) {
  return (
    <div className="absolute inset-0 flex items-end justify-center overflow-hidden bg-card/30 backdrop-blur-[1px]">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-full">
        <div className="h-1/3 w-full animate-scan bg-gradient-to-b from-transparent via-accent/25 to-transparent" />
      </div>
      <span className="relative mb-3 inline-flex items-center gap-1.5 rounded-md bg-card/95 px-2.5 py-1 text-[11px] font-medium text-ink shadow-[var(--shadow-soft)]">
        <Loader2 className="h-3 w-3 animate-spin" /> {label}
      </span>
    </div>
  );
}

export function BgStatusBadge({ status }: { status: BgStatus }) {
  if (status === 'COMPLETED') return <Badge tone="success"><Scissors className="h-3 w-3" /> Cutout</Badge>;
  if (status === 'FAILED') return <Badge tone="danger"><AlertCircle className="h-3 w-3" /> Removal failed</Badge>;
  if (status === 'PENDING') return <Badge tone="accent"><Loader2 className="h-3 w-3 animate-spin" /> Queued</Badge>;
  if (status === 'PROCESSING') return <Badge tone="accent"><Loader2 className="h-3 w-3 animate-spin" /> Processing</Badge>;
  return <Badge tone="outline">Original photo</Badge>;
}

export function OwnershipBadge({ ownership, className }: { ownership: Ownership; className?: string }) {
  const tone = ownership === 'OWNED' ? 'dark' : ownership === 'WISHLIST' || ownership === 'PLANNING' ? 'accent' : 'outline';
  const icon = ownership === 'OWNED' ? <Check className="h-3 w-3" /> : ownership === 'PLANNING' ? <CalendarClock className="h-3 w-3" /> : ownership === 'WISHLIST' ? <Heart className="h-3 w-3" /> : null;
  return <Badge tone={tone} className={cn(tone === 'outline' && 'bg-card/95 text-ink-soft', className)}>{icon}{OWNERSHIP_LABEL[ownership]}</Badge>;
}

/** Outfit thumbnail: saved preview render if present, otherwise a garment collage. */
export function OutfitCollage({ garments, previewUrl, className }: { garments: Garment[]; previewUrl?: string | null; className?: string }) {
  if (previewUrl) return <Img src={previewUrl} alt="Outfit preview" className={cn('studio-backdrop', className)} fit="cover" />;
  const shown = garments.slice(0, 4);
  return (
    <div className={cn('studio-backdrop grid gap-1 p-3', shown.length > 1 ? 'grid-cols-2' : 'grid-cols-1', className)}>
      {shown.length === 0 && <div className="flex items-center justify-center text-xs text-faint">Empty outfit</div>}
      {shown.map((g) => (
        <div key={g.key} className={cn('relative overflow-hidden rounded-xl', !g.transparent && 'bg-surface')}>
          <Img src={g.thumb} alt={g.name} className="h-full w-full" imgClassName={g.transparent ? 'garment-shadow p-1' : undefined} fit={g.transparent ? 'contain' : 'cover'} />
        </div>
      ))}
    </div>
  );
}

export function ScoreRing({ score, size = 52, label = 'Match' }: { score: number; size?: number; label?: string }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} title={`${label} score ${score} / 100`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth="3" />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - score / 100) }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-xs font-semibold tabular-nums">{score}</span>
    </div>
  );
}

/** Draggable before/after comparison: original photo vs transparent cutout on a checkerboard. */
export function BeforeAfter({ before, after, alt, className }: { before: string; after: string; alt: string; className?: string }) {
  const [pos, setPos] = useState(50);
  const ref = useRef<HTMLDivElement>(null);
  const update = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  };
  return (
    <div
      ref={ref}
      className={cn('relative touch-none select-none overflow-hidden', className)}
      onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); update(e.clientX); }}
      onPointerMove={(e) => { if (e.buttons) update(e.clientX); }}
      role="slider" aria-label="Compare original and cutout" aria-valuenow={Math.round(pos)} aria-valuemin={0} aria-valuemax={100} tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'ArrowLeft') setPos((p) => Math.max(0, p - 5)); if (e.key === 'ArrowRight') setPos((p) => Math.min(100, p + 5)); }}
    >
      <div className="checkerboard absolute inset-0" />
      <img src={after} alt={`${alt} — background removed`} className="absolute inset-0 h-full w-full object-contain p-6" draggable={false} />
      <div className="absolute inset-0 bg-surface" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
        <img src={before} alt={`${alt} — original`} className="h-full w-full object-contain" draggable={false} />
      </div>
      <div className="pointer-events-none absolute inset-y-0" style={{ left: `${pos}%` }}>
        <div className="absolute inset-y-0 -left-px w-0.5 bg-card shadow" />
        <div className="absolute top-1/2 -left-4 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-card text-[10px] font-semibold shadow-[var(--shadow-lift)]">⇆</div>
      </div>
      <span className="absolute top-3 left-3 rounded-md bg-card/90 px-2.5 py-1 text-[11px] font-medium">Original</span>
      <span className="absolute top-3 right-3 rounded-md bg-card/90 px-2.5 py-1 text-[11px] font-medium">Cutout</span>
    </div>
  );
}
