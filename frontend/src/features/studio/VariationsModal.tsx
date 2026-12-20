'use client';

import { useState } from 'react';
import { motion } from 'motion/react';
import { Lock, Shuffle } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { resolveRefs, type Garment } from '@/lib/garments';
import type { Slot } from '@/lib/taxonomy';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/ui';
import { Button, Chip, Modal, Notice, Spinner, Switch } from '@/components/ui';
import { OutfitCollage, ScoreRing } from '@/components/fashion';
import type { ItemRef, Recommendation } from '@/types/api';
import { SLOT_ROWS } from './FittingRoom';

/**
 * Variations of the current look: the user chooses which slots may change; every other
 * slot is locked and kept exactly. Applying a variation never triggers a paid try-on.
 */
export function VariationsModal({ open, onClose, items, occasion, index, onApply }: {
  open: boolean; onClose: () => void; items: ItemRef[]; occasion: string; index: Map<string, Garment>; onApply: (items: ItemRef[]) => void;
}) {
  const [vary, setVary] = useState<Slot[]>(['shoes']);
  const [includeShopping, setIncludeShopping] = useState(false);
  const [results, setResults] = useState<Recommendation[] | null>(null);
  const [loading, setLoading] = useState(false);
  const toggle = (slot: Slot) => { setVary((v) => (v.includes(slot) ? v.filter((x) => x !== slot) : [...v, slot])); setResults(null); };
  const run = async () => {
    if (!vary.length) return;
    setLoading(true);
    try {
      const r = await api.post<{ variations: Recommendation[] }>('/api/stylist/variations', { items, vary, occasion, includeShopping, limit: 6 });
      setResults(r.variations);
    } catch (err) { toast.error('Could not create variations', errorMessage(err)); }
    setLoading(false);
  };
  const current = new Set(items.map((i) => `${i.kind}:${i.id}`));
  return (
    <Modal open={open} onClose={onClose} size="xl" title="Create variations" description="Pick the parts to change. Everything else stays exactly as it is.">
      <div className="space-y-4 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          {SLOT_ROWS.map(({ slot, label }) => {
            const on = vary.includes(slot);
            const filled = items.some((i) => index.get(`${i.kind}:${i.id}`)?.slot === slot);
            return (
              <Chip key={slot} active={on} onClick={() => toggle(slot)}>
                {!on && filled && <Lock className="h-3 w-3" />}{on ? `Change ${label.toLowerCase()}` : label}
              </Chip>
            );
          })}
          <div className="ml-auto"><Button leftIcon={<Shuffle className="h-4 w-4" />} disabled={!vary.length} loading={loading} onClick={run}>Show variations</Button></div>
        </div>
        <Switch checked={includeShopping} onChange={(v) => { setIncludeShopping(v); setResults(null); }} label="Include pieces I don’t own yet" description="Wishlist and planned purchases are marked clearly." />
        {loading ? <Spinner className="py-12" label="Styling…" /> : results && !results.length ? (
          <Notice>No other combinations for those slots. Add more pieces to your wardrobe, or choose other slots to change.</Notice>
        ) : results && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {results.map((r, i) => {
              const gs = resolveRefs(r.items, index);
              const changed = gs.filter((g) => !current.has(g.key));
              return (
                <motion.div key={r.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className="flex flex-col rounded-lg border border-line p-3">
                  <OutfitCollage garments={gs} className="aspect-square rounded-md" />
                  <div className="mt-3 flex items-center gap-3">
                    <ScoreRing score={r.score} size={40} />
                    <p className="min-w-0 text-sm font-medium leading-tight">{r.title}</p>
                  </div>
                  <p className="mt-2 text-xs text-muted">New: {changed.map((g) => g.name).join(', ') || '—'}</p>
                  {r.usesShopping && <p className={cn('mt-1 text-xs text-accent-ink')}>Includes a piece you don’t own yet</p>}
                  <Button size="sm" variant="outline" className="mt-3 w-full" onClick={() => { onApply(r.items); onClose(); toast.success('Variation applied', 'Generate a try-on when you’re ready.'); }}>Use this look</Button>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
