'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { format } from 'date-fns';
import { CalendarPlus, Copy, Heart, Layers, MoreHorizontal, Pencil, Plus, Repeat, ScanFace, Search, Shuffle, Trash2 } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { keys, useInvalidate, useOutfits, useProducts, useWardrobe } from '@/hooks/queries';
import { garmentIndex, resolveRefs } from '@/lib/garments';
import { OCCASIONS, SEASONS } from '@/lib/taxonomy';
import { cn, isoDate, pluralize, titleCase } from '@/lib/utils';
import { cardHover, fadeUp, stagger } from '@/lib/motion';
import { useStudio } from '@/stores/studio';
import { confirmDialog, toast } from '@/stores/ui';
import { Badge, Button, Chip, Dropdown, EmptyState, ErrorState, GridSkeleton, Img, Input, PageHeader, Select } from '@/components/ui';
import { OutfitCollage } from '@/components/fashion';
import type { Outfit } from '@/types/api';
import { ScheduleModal } from './ScheduleModal';

export function SavedOutfitsView() {
  const { data: outfits, isLoading, error, refetch } = useOutfits();
  const { data: items } = useWardrobe();
  const { data: products } = useProducts();
  const index = useMemo(() => garmentIndex(items, products), [items, products]);
  const [q, setQ] = useState('');
  const [occasion, setOccasion] = useState('');
  const [season, setSeason] = useState('');
  const [favOnly, setFavOnly] = useState(false);
  const [sort, setSort] = useState<'updated' | 'created' | 'name'>('updated');
  const [scheduleFor, setScheduleFor] = useState<Outfit | null>(null);
  const [flat, setFlat] = useState<Record<string, boolean>>({});
  const router = useRouter();
  const actions = useOutfitActions();

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = (outfits ?? []).filter((o) =>
      (!occasion || o.occasion === occasion) && (!season || o.season === season) && (!favOnly || o.favorite) &&
      (!term || `${o.name} ${o.tags.join(' ')} ${o.notes}`.toLowerCase().includes(term)));
    return [...list].sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'created' ? b.createdAt.localeCompare(a.createdAt) : b.updatedAt.localeCompare(a.updatedAt));
  }, [outfits, q, occasion, season, favOnly, sort]);

  return (
    <div>
      <PageHeader eyebrow="Lookbook" title="Saved Outfits" description={outfits ? `${pluralize(outfits.length, 'outfit')} · reopen any look to edit its exact composition.` : undefined}
        actions={<Link href="/outfit-studio?new=1"><Button leftIcon={<Plus className="h-4 w-4" />}>New outfit</Button></Link>} />

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <div className="min-w-[200px] flex-1"><Input leading={<Search className="h-4 w-4" />} placeholder="Search names, tags, notes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search outfits" /></div>
        <div className="w-36"><Select aria-label="Occasion" value={occasion} placeholder="All occasions" onChange={(e) => setOccasion(e.target.value)} options={OCCASIONS.map((o) => ({ value: o, label: titleCase(o) }))} /></div>
        <div className="w-32"><Select aria-label="Season" value={season} placeholder="All seasons" onChange={(e) => setSeason(e.target.value)} options={SEASONS.map((o) => ({ value: o, label: titleCase(o) }))} /></div>
        <div className="w-40"><Select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} options={[{ value: 'updated', label: 'Recently edited' }, { value: 'created', label: 'Newest' }, { value: 'name', label: 'Name A–Z' }]} /></div>
        <Chip active={favOnly} onClick={() => setFavOnly((f) => !f)}><Heart className="h-3.5 w-3.5" /> Favourites</Chip>
      </div>

      {isLoading ? <GridSkeleton count={6} /> : error ? <ErrorState description={(error as Error).message} onRetry={() => refetch()} /> : !outfits?.length ? (
        <EmptyState icon={<Layers className="h-6 w-6" />} title="No saved outfits yet" description="Compose a look in the Outfit Studio and save it — it will live here, ready to reopen, duplicate or schedule."
          action={<Link href="/outfit-studio?new=1"><Button>Open the studio</Button></Link>} />
      ) : !visible.length ? (
        <EmptyState icon={<Search className="h-6 w-6" />} title="No outfits match" action={<Button variant="outline" onClick={() => { setQ(''); setOccasion(''); setSeason(''); setFavOnly(false); }}>Clear filters</Button>} />
      ) : (
        <motion.div variants={stagger(0.04)} initial="hidden" animate="show" className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          <AnimatePresence mode="popLayout">
            {visible.map((o) => {
              const gs = resolveRefs(o.items, index);
              const notOwned = gs.filter((g) => g.ownership !== 'OWNED').length;
              return (
                <motion.article key={o.id} layout="position" variants={fadeUp} exit={{ opacity: 0, scale: 0.95 }} className="group">
                  <motion.div variants={cardHover} initial="rest" whileHover="hover" className="relative">
                    <Link href={`/outfit-studio?outfit=${o.id}`} className="block overflow-hidden rounded-[var(--radius-card)] border border-line transition-colors group-hover:border-line-strong">
                      {o.tryOnUrl && !flat[o.id]
                        ? <Img src={o.tryOnUrl} alt={`${o.name} try-on`} fit="cover" className="aspect-[5/6] w-full bg-studio transition-transform duration-500 group-hover:scale-[1.02]" />
                        : <OutfitCollage garments={gs} previewUrl={o.previewUrl} className="aspect-[5/6] w-full transition-transform duration-500 group-hover:scale-[1.02]" />}
                    </Link>
                    {o.tryOnUrl && (
                      <button onClick={() => setFlat((f) => ({ ...f, [o.id]: !f[o.id] }))} className="absolute bottom-3 left-3 rounded-md bg-card/95 px-2 py-1 text-[11px] font-medium shadow-[var(--shadow-soft)]">
                        {flat[o.id] ? 'Show try-on' : 'Show flat lay'}
                      </button>
                    )}
                    <div className="absolute top-3 right-3 flex gap-1.5">
                      <motion.button whileTap={{ scale: 0.85 }} onClick={() => actions.toggleFavorite(o)} aria-label="Toggle favourite" aria-pressed={o.favorite}
                        className={cn('flex h-8 w-8 items-center justify-center rounded-full bg-card/90 shadow-[var(--shadow-soft)] backdrop-blur transition-opacity', o.favorite ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 max-md:opacity-100')}>
                        <motion.span key={String(o.favorite)} initial={{ scale: 0.5 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 15 }}><Heart className={cn('h-4 w-4', o.favorite && 'fill-danger text-danger')} /></motion.span>
                      </motion.button>
                      <Dropdown
                        trigger={({ toggle }) => <button onClick={toggle} aria-label="Outfit actions" className="flex h-8 w-8 items-center justify-center rounded-full bg-card/90 shadow-[var(--shadow-soft)] backdrop-blur"><MoreHorizontal className="h-4 w-4" /></button>}
                        items={[
                          { label: 'Open & edit', icon: <Pencil />, onSelect: () => actions.open(o) },
                          { label: o.tryOnUrl ? 'Regenerate try-on' : 'Try on', icon: <ScanFace />, onSelect: () => actions.open(o) },
                          { label: 'Create variations', icon: <Shuffle />, onSelect: () => router.push(`/outfit-studio?outfit=${o.id}&variations=1`) },
                          { label: 'Duplicate', icon: <Copy />, onSelect: () => actions.duplicate(o) },
                          { label: 'Schedule', icon: <CalendarPlus />, onSelect: () => setScheduleFor(o) },
                          { label: 'Wear today', icon: <Repeat />, onSelect: () => actions.reuse(o) },
                          'divider',
                          { label: 'Delete', icon: <Trash2 />, onSelect: () => actions.remove(o), danger: true },
                        ]}
                      />
                    </div>
                  </motion.div>
                  <div className="mt-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/outfit-studio?outfit=${o.id}`} className="block truncate font-display text-2xl leading-tight hover:underline">{o.name}</Link>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <Badge>{titleCase(o.occasion)}</Badge>
                        {o.season && <Badge tone="outline">{titleCase(o.season)}</Badge>}
                        {notOwned > 0 && <Badge tone="accent">{notOwned} not owned</Badge>}
                        {o.tryOnUrl && <Badge tone="dark"><ScanFace className="h-3 w-3" /> Try-on</Badge>}
                        {Object.keys(o.fitSettings ?? {}).length > 0 && <Badge tone="outline">Sizes set</Badge>}
                        <span className="text-[11px] text-faint">{format(new Date(o.createdAt), 'd MMM yyyy')}</span>
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex -space-x-2">
                    {gs.slice(0, 6).map((g) => (
                      <span key={g.key} title={g.name} className={cn('h-9 w-9 overflow-hidden rounded-full border-2 border-canvas', g.transparent ? 'studio-backdrop' : 'bg-surface')}>
                        <Img src={g.thumb} alt={g.name} className="h-full w-full" fit={g.transparent ? 'contain' : 'cover'} />
                      </span>
                    ))}
                    {gs.length > 6 && <span className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-canvas bg-surface text-[11px]">+{gs.length - 6}</span>}
                  </div>
                  <div className="mt-4 flex gap-2">
                    <Button size="sm" variant="outline" className="flex-1" leftIcon={<ScanFace className="h-3.5 w-3.5" />} onClick={() => actions.open(o)}>{o.tryOnUrl ? 'Regenerate' : 'Try on'}</Button>
                    <Button size="sm" variant="outline" className="flex-1" leftIcon={<Repeat className="h-3.5 w-3.5" />} onClick={() => actions.reuse(o)}>Wear today</Button>
                    <Button size="sm" variant="ghost" aria-label="Schedule" onClick={() => setScheduleFor(o)}><CalendarPlus className="h-4 w-4" /></Button>
                  </div>
                </motion.article>
              );
            })}
          </AnimatePresence>
        </motion.div>
      )}
      <ScheduleModal outfit={scheduleFor} onClose={() => setScheduleFor(null)} />
    </div>
  );
}

export function useOutfitActions() {
  const router = useRouter();
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  const patch = (id: string, p: Partial<Outfit>) => qc.setQueryData<Outfit[]>(keys.outfits, (list) => list?.map((o) => (o.id === id ? { ...o, ...p } : o)));

  return {
    open: (o: Outfit) => { useStudio.getState().load(o); router.push(`/outfit-studio?outfit=${o.id}`); },
    toggleFavorite: async (o: Outfit) => {
      patch(o.id, { favorite: !o.favorite });
      try { await api.patch(`/api/outfits/${o.id}`, { favorite: !o.favorite }); invalidate('outfits'); toast.success(o.favorite ? 'Removed from favourites' : 'Added to favourites'); }
      catch (err) { patch(o.id, { favorite: o.favorite }); toast.error('Could not update', errorMessage(err)); }
    },
    duplicate: async (o: Outfit) => {
      try {
        const { outfit } = await api.post<{ outfit: Outfit }>(`/api/outfits/${o.id}/duplicate`);
        invalidate('outfits');
        toast.success('Outfit duplicated', outfit.name, { label: 'Edit copy', onClick: () => { useStudio.getState().load(outfit); router.push(`/outfit-studio?outfit=${outfit.id}`); } });
      } catch (err) { toast.error('Could not duplicate', errorMessage(err)); }
    },
    remove: async (o: Outfit) => {
      if (!(await confirmDialog({ title: `Delete “${o.name}”?`, description: 'The outfit and its schedule entries are removed. Your garments stay in your wardrobe.', confirmLabel: 'Delete', tone: 'danger' }))) return;
      try {
        await api.delete(`/api/outfits/${o.id}`);
        qc.setQueryData<Outfit[]>(keys.outfits, (list) => list?.filter((x) => x.id !== o.id));
        if (useStudio.getState().outfitId === o.id) useStudio.getState().clear();
        invalidate('outfits', 'calendar');
        toast.success('Outfit deleted');
      } catch (err) { toast.error('Could not delete', errorMessage(err)); }
    },
    /** Reuse a combination: log a wear for every owned garment and put it on today's calendar. */
    reuse: async (o: Outfit) => {
      try {
        const owned = o.items.filter((i) => i.kind === 'wardrobe');
        await Promise.all(owned.map((i) => api.post(`/api/wardrobe/${i.id}/wear`)));
        await api.post('/api/calendar', { date: isoDate(), outfitId: o.id, type: o.occasion === 'work' ? 'work' : 'casual', note: 'Worn' });
        invalidate('wardrobe', 'calendar');
        toast.success(`Wearing “${o.name}” today`, `${pluralize(owned.length, 'garment')} logged as worn and added to your calendar.`);
      } catch (err) { toast.error('Could not log outfit', errorMessage(err)); }
    },
  };
}
