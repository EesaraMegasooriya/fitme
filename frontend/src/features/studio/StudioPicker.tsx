'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Plus, Search, X } from 'lucide-react';
import type { Garment } from '@/lib/garments';
import type { Slot } from '@/lib/taxonomy';
import { cn } from '@/lib/utils';
import { fadeUp, stagger } from '@/lib/motion';
import { Input, Tabs } from '@/components/ui';
import { GarmentVisual, OwnershipBadge } from '@/components/fashion';

export const PICKER_TABS: { id: 'tops' | 'bottoms' | 'shoes' | 'accessories'; label: string; slots: Slot[] }[] = [
  { id: 'tops', label: 'Tops', slots: ['top', 'outerwear'] },
  { id: 'bottoms', label: 'Bottoms', slots: ['bottom'] },
  { id: 'shoes', label: 'Shoes', slots: ['shoes'] },
  { id: 'accessories', label: 'Accessories', slots: ['accessory'] },
];
export const tabForSlot = (slot: Slot) => PICKER_TABS.find((t) => t.slots.includes(slot))!.id;

interface Props {
  garments: Garment[];
  selectedKeys: Set<string>;
  onPick: (g: Garment) => void;
  replacing: Garment | null;
  onCancelReplace: () => void;
  /** Bumps to a slot's tab when the user chooses an empty slot. */
  focus?: { slot: Slot; n: number } | null;
}

export function StudioPicker({ garments, selectedKeys, onPick, replacing, onCancelReplace, focus }: Props) {
  const [tab, setTab] = useState<(typeof PICKER_TABS)[number]['id']>('tops');
  const [source, setSource] = useState<'all' | 'owned' | 'shopping'>('all');
  const [q, setQ] = useState('');
  const [lastReplacing, setLastReplacing] = useState<string | null>(null);
  if ((replacing?.key ?? null) !== lastReplacing) {
    setLastReplacing(replacing?.key ?? null);
    if (replacing) setTab(tabForSlot(replacing.slot));
  }
  const [lastFocus, setLastFocus] = useState(0);
  if (focus && focus.n !== lastFocus) { setLastFocus(focus.n); setTab(tabForSlot(focus.slot)); }

  const slots = PICKER_TABS.find((t) => t.id === tab)!.slots;
  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return garments.filter((g) =>
      slots.includes(g.slot) &&
      (source === 'all' || (source === 'owned' ? g.ownership === 'OWNED' : g.ownership !== 'OWNED')) &&
      (!term || `${g.name} ${g.brand} ${g.color}`.toLowerCase().includes(term)),
    );
  }, [garments, slots, source, q]);
  const counts = useMemo(() => Object.fromEntries(PICKER_TABS.map((t) => [t.id, garments.filter((g) => t.slots.includes(g.slot)).length])), [garments]);

  return (
    <div className="flex h-full flex-col">
      <AnimatePresence>
        {replacing && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <div className="mb-3 flex items-center gap-2 rounded-xl bg-accent-soft px-3 py-2 text-xs text-accent-ink">
              <span className="flex-1">Replacing <strong>{replacing.name}</strong> — pick another piece</span>
              <button onClick={onCancelReplace} aria-label="Cancel replace"><X className="h-4 w-4" /></button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <Tabs value={tab} onChange={setTab} tabs={PICKER_TABS.map((t) => ({ id: t.id, label: t.label, count: counts[t.id] }))} className="w-full" ariaLabel="Garment type" />
      <div className="mt-3 flex gap-2">
        <div className="flex-1"><Input leading={<Search className="h-4 w-4" />} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search garments" /></div>
      </div>
      <div className="mt-2 flex gap-1 text-xs">
        {(['all', 'owned', 'shopping'] as const).map((s) => (
          <button key={s} onClick={() => setSource(s)} className={cn('rounded-md px-3 py-1.5 font-medium transition-colors', source === s ? 'bg-ink text-canvas' : 'text-muted hover:bg-surface')}>
            {s === 'all' ? 'All' : s === 'owned' ? 'Owned' : 'Not owned'}
          </button>
        ))}
      </div>
      <div className="thin-scroll -mx-1 mt-3 flex-1 overflow-y-auto px-1 pb-2">
        {list.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-muted">
            Nothing here yet.{' '}
            <Link href={source === 'shopping' ? '/shopping' : '/wardrobe'} className="font-medium text-ink underline underline-offset-4">{source === 'shopping' ? 'Browse shopping' : 'Add garments'}</Link>
          </div>
        ) : (
          <motion.div key={tab + source} variants={stagger(0.025)} initial="hidden" animate="show" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-2">
            {list.map((g) => {
              const on = selectedKeys.has(g.key);
              return (
                <motion.button
                  key={g.key} variants={fadeUp} whileHover={{ y: -2 }} whileTap={{ scale: 0.96 }} type="button" onClick={() => onPick(g)}
                  disabled={!!replacing && on}
                  className={cn('group relative overflow-hidden rounded-2xl border bg-card text-left transition-colors disabled:opacity-40', on ? 'border-ink' : 'border-line hover:border-line-strong')}
                  aria-pressed={on} aria-label={`${on ? 'Remove' : 'Add'} ${g.name}`}
                >
                  <GarmentVisual garment={g} className="aspect-square" />
                  <div className="px-2.5 py-2">
                    <p className="truncate text-xs font-medium">{g.name}</p>
                    {g.ownership !== 'OWNED' && <OwnershipBadge ownership={g.ownership} className="mt-1 !px-1.5 !text-[10px]" />}
                  </div>
                  <span className={cn('absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full shadow transition-all', on ? 'bg-ink text-canvas' : 'bg-card/90 text-ink opacity-0 group-hover:opacity-100 max-lg:opacity-100')}>
                    {on ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  </span>
                </motion.button>
              );
            })}
          </motion.div>
        )}
      </div>
    </div>
  );
}
