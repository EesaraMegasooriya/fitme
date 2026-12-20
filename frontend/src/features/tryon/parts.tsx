'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { AlertCircle, Check, Coins, Loader2, ShieldCheck } from 'lucide-react';
import { api, ApiError, errorMessage } from '@/lib/api';
import { keys, useInvalidate, useUpdateProfile } from '@/hooks/queries';
import { cn } from '@/lib/utils';
import { confirmDialog, toast } from '@/stores/ui';
import { Button, Img, Modal, Notice } from '@/components/ui';
import type { TryOnConfig, TryOnGeneration } from '@/types/api';

export const PHASES: { id: TryOnGeneration['phase']; label: string }[] = [
  { id: 'preparing', label: 'Preparing outfit' },
  { id: 'uploading', label: 'Uploading images' },
  { id: 'generating', label: 'Generating your look' },
  { id: 'processing', label: 'Processing result' },
  { id: 'completed', label: 'Completed' },
];

export const isActive = (g?: TryOnGeneration | null) => g?.status === 'PENDING' || g?.status === 'PROCESSING';

/** Real status from the server, step by step. No invented percentages. */
export function PhaseSteps({ generation, className }: { generation: TryOnGeneration; className?: string }) {
  const failed = generation.status === 'FAILED';
  const current = PHASES.findIndex((p) => p.id === generation.phase);
  return (
    <ol className={cn('space-y-1.5 text-sm', className)} aria-live="polite">
      {PHASES.map((p, i) => {
        const done = generation.status === 'COMPLETED' || (!failed && i < current);
        const now = !failed && i === current && generation.status !== 'COMPLETED';
        return (
          <li key={p.id} className={cn('flex items-center gap-2.5', done ? 'text-ink' : now ? 'text-ink font-medium' : 'text-faint')}>
            <span className={cn('flex h-5 w-5 items-center justify-center rounded-full border', done ? 'border-ink bg-ink text-canvas' : now ? 'border-ink' : 'border-line-strong')}>
              {done ? <Check className="h-3 w-3" /> : now ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
            </span>
            {p.label}
          </li>
        );
      })}
      {failed && (
        <li className="flex items-start gap-2.5 pt-1 text-danger">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{generation.error ?? 'Try-on failed'}</span>
        </li>
      )}
    </ol>
  );
}

/**
 * Every paid run goes through this dialog: it states the exact credit cost and the
 * server-side limits, and records consent before any photo is sent to the provider.
 */
export function CreditConfirmModal({ open, onClose, onConfirm, config, title, children, busy }: {
  open: boolean; onClose: () => void; onConfirm: () => void; config: TryOnConfig | undefined; title: string; children?: React.ReactNode; busy?: boolean;
}) {
  const updateProfile = useUpdateProfile();
  const qc = useQueryClient();
  const [agree, setAgree] = useState(false);
  if (!config) return null;
  const b = config.budget;
  const cost = b.perGeneration;
  const dailyLeft = Math.max(0, b.dailyLimit - b.usedToday);
  const totalLeft = b.totalBudget === null ? null : Math.max(0, b.totalBudget - b.totalUsed);
  const blocked = dailyLeft < cost || (totalLeft !== null && totalLeft < cost);
  const needsConsent = !config.consent;
  const confirm = async () => {
    if (needsConsent) {
      if (!agree) return;
      try {
        await updateProfile.mutateAsync({ settings: { tryOnConsent: true } });
        await qc.invalidateQueries({ queryKey: keys.tryonConfig });
      } catch (err) { toast.error('Could not save consent', errorMessage(err)); return; }
    }
    onConfirm();
  };
  return (
    <Modal open={open} onClose={onClose} size="sm" title={title}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy || updateProfile.isPending} disabled={blocked || (needsConsent && !agree)} leftIcon={<Coins className="h-4 w-4" />} onClick={confirm}>Use {cost} credit{cost === 1 ? '' : 's'}</Button></>}>
      <div className="space-y-4 pb-2 text-sm">
        {children}
        <dl className="grid grid-cols-2 gap-2 rounded-lg border border-line p-3 text-xs">
          <dt className="text-muted">This run</dt><dd className="text-right font-medium tabular-nums">{cost} credit{cost === 1 ? '' : 's'}</dd>
          <dt className="text-muted">Left today</dt><dd className="text-right tabular-nums">{dailyLeft} of {b.dailyLimit}</dd>
          {totalLeft !== null && <><dt className="text-muted">Server budget left</dt><dd className="text-right tabular-nums">{totalLeft} of {b.totalBudget}</dd></>}
          <dt className="text-muted">Model</dt><dd className="text-right">{config.providerLabel} {config.model}</dd>
        </dl>
        {blocked && <Notice tone="warning">There aren’t enough credits left {dailyLeft < cost ? 'today' : 'in the server budget'} for this run.</Notice>}
        <p className="text-xs text-muted">Nothing is generated until you confirm. A run that fails at the provider is not charged. Results reflect garment size and fit only approximately; this is an AI image, not a measurement.</p>
        {needsConsent && (
          <label className="flex items-start gap-2.5 rounded-lg bg-surface p-3 text-xs leading-relaxed">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--ink)]" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span><ShieldCheck className="mr-1 inline h-3.5 w-3.5" />I agree that my selected photo and the garment images are sent to {config.providerLabel} to create this image. You can withdraw consent in <Link href="/profile?tab=privacy" className="underline underline-offset-2">Profile</Link>.</span>
          </label>
        )}
      </div>
    </Modal>
  );
}

export interface GeneratePayload { photoId: string | null; items: { kind: 'wardrobe' | 'product'; id: string; size?: string }[]; outfitId?: string | null; useFitHints: boolean }

export function useTryOnActions() {
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  const refresh = (g?: TryOnGeneration) => {
    if (g) qc.setQueryData(keys.generation(g.id), g);
    qc.invalidateQueries({ queryKey: keys.tryon });
    qc.invalidateQueries({ queryKey: keys.tryonConfig });
    qc.invalidateQueries({ queryKey: keys.dashboard });
  };
  const handle = (err: unknown, what: string) => {
    const code = err instanceof ApiError ? err.code : '';
    toast.error(what, errorMessage(err));
    if (code === 'confirm_required' || code === 'daily_limit' || code === 'budget_exhausted') qc.invalidateQueries({ queryKey: keys.tryonConfig });
  };

  const generate = async (p: GeneratePayload, confirmCredits: number) => {
    try {
      const r = await api.post<{ generation: TryOnGeneration; duplicate?: boolean }>('/api/tryon/generations', { ...p, photoId: p.photoId ?? undefined, outfitId: p.outfitId ?? undefined, confirmCredits });
      refresh(r.generation);
      if (r.duplicate) toast.info('Already generating this look', 'No extra credit was used.');
      return r.generation;
    } catch (err) { handle(err, 'Could not start the try-on'); return null; }
  };
  const retry = async (g: TryOnGeneration, confirmCredits: number) => {
    try {
      const r = await api.post<{ generation: TryOnGeneration }>(`/api/tryon/generations/${g.id}/retry`, { confirmCredits });
      refresh(r.generation);
      return r.generation;
    } catch (err) { handle(err, 'Could not retry'); return null; }
  };
  /** Free: re-polls a job the provider already accepted. */
  const check = async (g: TryOnGeneration) => {
    try {
      const r = await api.post<{ generation: TryOnGeneration }>(`/api/tryon/generations/${g.id}/check`);
      refresh(r.generation);
      return r.generation;
    } catch (err) { handle(err, 'Could not check'); return null; }
  };
  const toggleFavorite = async (g: TryOnGeneration) => {
    try { refresh((await api.patch<{ generation: TryOnGeneration }>(`/api/tryon/generations/${g.id}`, { favorite: !g.favorite })).generation); }
    catch (err) { handle(err, 'Could not update'); }
  };
  const remove = async (g: TryOnGeneration) => {
    if (!(await confirmDialog({ title: 'Delete this try-on?', description: 'The generated image is deleted permanently. Your photo and garments are not affected.', confirmLabel: 'Delete', tone: 'danger' }))) return false;
    try {
      await api.delete(`/api/tryon/generations/${g.id}`);
      qc.removeQueries({ queryKey: keys.generation(g.id) });
      refresh();
      invalidate('outfits');
      toast.success('Try-on deleted');
      return true;
    } catch (err) { handle(err, 'Could not delete'); return false; }
  };
  return { generate, retry, check, toggleFavorite, remove };
}

/** Original photo vs generated result. */
export function BeforeAfter({ before, after, className }: { before: string | null; after: string | null; className?: string }) {
  return (
    <div className={cn('grid grid-cols-2 gap-2', className)}>
      {[{ src: before, label: 'Your photo' }, { src: after, label: 'Try-on' }].map((x) => (
        <motion.figure key={x.label} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="relative overflow-hidden rounded-lg bg-surface">
          {x.src ? <Img src={x.src} alt={x.label} fit="cover" className="aspect-[2/3] w-full" /> : <div className="flex aspect-[2/3] items-center justify-center p-4 text-center text-xs text-muted">{x.label === 'Your photo' ? 'Photo was deleted' : 'No result yet'}</div>}
          <figcaption className="absolute top-2 left-2 rounded-sm bg-card/90 px-2 py-0.5 text-[11px] font-medium">{x.label}</figcaption>
        </motion.figure>
      ))}
    </div>
  );
}
