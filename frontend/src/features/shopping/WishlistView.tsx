'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Heart, Layers, Sparkles, Trash2 } from 'lucide-react';
import { useProducts } from '@/hooks/queries';
import { subLabel } from '@/lib/garments';
import { cn, formatPrice, pluralize } from '@/lib/utils';
import { fadeUp, stagger } from '@/lib/motion';
import { api } from '@/lib/api';
import { Button, Card, EmptyState, GridSkeleton, Img, PageHeader, Select, Tabs, Textarea } from '@/components/ui';
import { ColorDot, OwnershipBadge } from '@/components/fashion';
import type { Product } from '@/types/api';
import { CompareModal, PurchaseModal } from './ShoppingParts';
import { useProductActions } from './useProductActions';

const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

export function WishlistView() {
  const { data: products, isLoading } = useProducts();
  const actions = useProductActions();
  const [priority, setPriority] = useState<'all' | 'high' | 'medium' | 'low'>('all');
  const [sort, setSort] = useState<'priority' | 'price-asc' | 'price-desc' | 'newest'>('priority');
  const [purchaseFor, setPurchaseFor] = useState<Product | null>(null);
  const [compareFor, setCompareFor] = useState<Product | null>(null);

  const wish = useMemo(() => (products ?? []).filter((p) => p.wishlisted && p.status !== 'PURCHASED'), [products]);
  const list = useMemo(() => [...wish.filter((p) => priority === 'all' || p.priority === priority)].sort((a, b) =>
    sort === 'priority' ? PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] : sort === 'price-asc' ? (a.price ?? 0) - (b.price ?? 0) : sort === 'price-desc' ? (b.price ?? 0) - (a.price ?? 0) : b.createdAt.localeCompare(a.createdAt)), [wish, priority, sort]);
  const total = wish.reduce((s, p) => s + (p.price ?? 0), 0);

  const update = async (p: Product, patch: Partial<Pick<Product, 'priority' | 'notes'>>) => {
    actions.upsert({ ...p, ...patch });
    await api.patch(`/api/products/${p.id}`, patch).catch(() => actions.upsert(p));
  };

  return (
    <div>
      <PageHeader eyebrow="Wishlist" title="Pieces you’re considering" description={wish.length ? `${pluralize(wish.length, 'piece')} · ${formatPrice(total)} total` : undefined}
        actions={<Link href="/shopping"><Button variant="outline">Browse shopping</Button></Link>} />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Tabs value={priority} onChange={setPriority} tabs={[{ id: 'all', label: 'All' }, { id: 'high', label: 'High' }, { id: 'medium', label: 'Medium' }, { id: 'low', label: 'Low' }]} ariaLabel="Priority" />
        <div className="ml-auto w-44"><Select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} options={[{ value: 'priority', label: 'Priority' }, { value: 'newest', label: 'Newest' }, { value: 'price-asc', label: 'Price: low to high' }, { value: 'price-desc', label: 'Price: high to low' }]} /></div>
      </div>
      {isLoading ? <GridSkeleton count={4} /> : !wish.length ? (
        <EmptyState icon={<Heart className="h-6 w-6" />} title="Your wishlist is empty" description="Tap the heart on any product to save it here, then try it with your wardrobe." action={<Link href="/shopping"><Button>Find pieces</Button></Link>} />
      ) : (
        <motion.div variants={stagger(0.04)} initial="hidden" animate="show" className="space-y-3">
          <AnimatePresence mode="popLayout">
            {list.map((p) => (
              <motion.div key={p.id} layout variants={fadeUp} exit={{ opacity: 0, x: 40 }}>
                <Card className="flex flex-col gap-4 p-3 sm:flex-row sm:items-center">
                  <Img src={p.thumbnailUrl ?? p.imageUrl} alt={p.name} fit="cover" className="aspect-[4/5] w-full shrink-0 rounded-xl bg-surface sm:w-28" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-display text-2xl leading-tight">{p.name}</p>
                      <OwnershipBadge ownership={p.ownership} />
                    </div>
                    <p className="flex items-center gap-1.5 text-xs text-muted"><ColorDot color={p.color} className="h-2.5 w-2.5" />{p.brand} · {subLabel(p.subcategory)} · {p.store} · <span className="font-medium text-ink">{formatPrice(p.price)}</span></p>
                    <Textarea defaultValue={p.notes} placeholder="Notes — fit, alternatives, sale dates…" className="min-h-[40px] text-xs" onBlur={(e) => { if (e.target.value !== p.notes) update(p, { notes: e.target.value }); }} />
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2 sm:w-56 sm:flex-col">
                    <div className="flex gap-1">{(['high', 'medium', 'low'] as const).map((pr) => (
                      <button key={pr} onClick={() => update(p, { priority: pr })} className={cn('flex-1 rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition-colors', p.priority === pr ? 'bg-ink text-canvas' : 'bg-surface text-muted hover:text-ink')}>{pr}</button>
                    ))}</div>
                    <Button size="sm" variant="outline" leftIcon={<Sparkles className="h-3.5 w-3.5" />} onClick={() => actions.tryInStudio(p)}>Try in studio</Button>
                    <Button size="sm" variant="outline" leftIcon={<Layers className="h-3.5 w-3.5" />} onClick={() => setCompareFor(p)}>Compare looks</Button>
                    <div className="flex gap-2">
                      <Button size="sm" className="flex-1" leftIcon={<Check className="h-3.5 w-3.5" />} onClick={() => setPurchaseFor(p)}>Mark purchased</Button>
                      <Button size="icon-sm" variant="ghost" aria-label="Remove from wishlist" onClick={() => actions.setWishlisted(p, false)}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  </div>
                </Card>
              </motion.div>
            ))}
          </AnimatePresence>
        </motion.div>
      )}
      <PurchaseModal product={purchaseFor} onClose={() => setPurchaseFor(null)} />
      <CompareModal product={compareFor} onClose={() => setCompareFor(null)} />
    </div>
  );
}
