'use client';

import { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { CheckSquare, DoorOpen, Heart, LayoutGrid, List, Plus, Search, Shirt, SlidersHorizontal, Sparkles, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useWardrobe } from '@/hooks/queries';
import { CATEGORIES, COLORS, OCCASIONS, SEASONS, STYLES, SUBCATEGORIES } from '@/lib/taxonomy';
import { fromItem, subLabel } from '@/lib/garments';
import { cn, pluralize, titleCase } from '@/lib/utils';
import { stagger, spring } from '@/lib/motion';
import { useUI } from '@/stores/ui';
import { Badge, Button, Chip, Drawer, EmptyState, ErrorState, GridSkeleton, Input, PageHeader, Select, Tooltip } from '@/components/ui';
import { BgStatusBadge, ColorDot, GarmentVisual } from '@/components/fashion';
import type { WardrobeItem } from '@/types/api';
import { GarmentCard } from './GarmentCard';
import { ClosetView } from './ClosetView';
import { useItemActions } from './useItemActions';

type Sort = 'newest' | 'oldest' | 'name' | 'most-worn' | 'least-worn' | 'recently-worn';
const SORTS: { value: Sort; label: string }[] = [
  { value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }, { value: 'name', label: 'Name A–Z' },
  { value: 'most-worn', label: 'Most worn' }, { value: 'least-worn', label: 'Least worn' }, { value: 'recently-worn', label: 'Recently worn' },
];

interface Filters { subcategory: string; color: string; size: string; brand: string; style: string; season: string; occasion: string; favorites: boolean; status: string }
const NO_FILTERS: Filters = { subcategory: '', color: '', size: '', brand: '', style: '', season: '', occasion: '', favorites: false, status: '' };

export function WardrobeView() {
  const { data: items, isLoading, error, refetch } = useWardrobe();
  const params = useSearchParams();
  const router = useRouter();
  const category = params.get('category') ?? 'all';
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('newest');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const view = (['list', 'closet'].includes(params.get('view') ?? '') ? params.get('view') : 'grid') as 'grid' | 'list' | 'closet';
  const setView = (v: 'grid' | 'list' | 'closet') => {
    const sp = new URLSearchParams(params);
    if (v === 'grid') sp.delete('view'); else sp.set('view', v);
    router.replace(`/wardrobe${sp.size ? `?${sp}` : ''}`, { scroll: false });
  };
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const setUploadOpen = useUI((s) => s.setUploadOpen);
  const actions = useItemActions();

  const setCategory = (c: string) => {
    const sp = new URLSearchParams(params);
    if (c === 'all') sp.delete('category'); else sp.set('category', c);
    setFilters((f) => ({ ...f, subcategory: '' }));
    router.replace(`/wardrobe${sp.size ? `?${sp}` : ''}`, { scroll: false });
  };

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items?.length ?? 0 };
    items?.forEach((i) => { c[i.category] = (c[i.category] ?? 0) + 1; });
    return c;
  }, [items]);

  const visible = useMemo(() => {
    if (!items) return [];
    const term = q.trim().toLowerCase();
    const list = items.filter((i) =>
      (category === 'all' || i.category === category) &&
      (!filters.subcategory || i.subcategory === filters.subcategory) &&
      (!filters.color || i.primaryColor === filters.color || i.secondaryColors.includes(filters.color)) &&
      (!filters.size || i.size.toLowerCase() === filters.size.toLowerCase()) &&
      (!filters.brand || i.brand.toLowerCase() === filters.brand.toLowerCase()) &&
      (!filters.style || i.style === filters.style) &&
      (!filters.season || i.seasons.includes(filters.season)) &&
      (!filters.occasion || i.occasions.includes(filters.occasion)) &&
      (!filters.favorites || i.favorite) &&
      (!filters.status || (filters.status === 'cutout' ? !!i.images.cutout : filters.status === 'failed' ? i.backgroundRemoval.status === 'FAILED' : !i.images.cutout)) &&
      (!term || [i.name, i.brand, i.material, i.notes, i.subcategory, i.primaryColor].some((s) => s.toLowerCase().includes(term))),
    );
    const t = (s: string | null) => (s ? new Date(s).getTime() : 0);
    const by: Record<Sort, (a: WardrobeItem, b: WardrobeItem) => number> = {
      newest: (a, b) => t(b.createdAt) - t(a.createdAt),
      oldest: (a, b) => t(a.createdAt) - t(b.createdAt),
      name: (a, b) => a.name.localeCompare(b.name),
      'most-worn': (a, b) => b.wearCount - a.wearCount,
      'least-worn': (a, b) => a.wearCount - b.wearCount,
      'recently-worn': (a, b) => t(b.lastWornAt) - t(a.lastWornAt),
    };
    return [...list].sort(by[sort]);
  }, [items, q, category, filters, sort]);

  const facets = useMemo(() => {
    const uniq = (xs: string[]) => [...new Map(xs.filter(Boolean).map((x) => [x.toLowerCase(), x])).values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return { sizes: uniq((items ?? []).map((i) => i.size)), brands: uniq((items ?? []).map((i) => i.brand)) };
  }, [items]);
  const activeFilters = Object.entries(filters).filter(([, v]) => v).length;
  const selectedItems = visible.filter((i) => selected.has(i.id));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const exitSelect = () => { setSelecting(false); setSelected(new Set()); };

  return (
    <div>
      <PageHeader
        eyebrow="Digital wardrobe"
        title="My Wardrobe"
        description={items ? `${pluralize(items.length, 'piece')} · ${items.filter((i) => i.images.cutout).length} with clean cutouts` : 'Everything you own, photographed and organised.'}
        actions={
          <>
            {!!items?.length && <Button variant={selecting ? 'secondary' : 'outline'} leftIcon={<CheckSquare className="h-4 w-4" />} onClick={() => (selecting ? exitSelect() : setSelecting(true))}>{selecting ? 'Cancel' : 'Select'}</Button>}
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setUploadOpen(true)}>Add garments</Button>
          </>
        }
      />

      <div className="sticky top-14 z-20 -mx-4 mb-6 space-y-3 bg-canvas/90 px-4 pt-1 pb-3 backdrop-blur md:top-0 md:-mx-10 md:px-10">
        <div className="scrollbar-none flex gap-2 overflow-x-auto">
          {['all', ...CATEGORIES].map((c) => (
            <Chip key={c} active={category === c} onClick={() => setCategory(c)} count={counts[c] ?? 0}>{c === 'all' ? 'All' : titleCase(c)}</Chip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-[200px] flex-1"><Input leading={<Search className="h-4 w-4" />} placeholder="Search name, brand, material…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search wardrobe" /></div>
          <Button variant="outline" leftIcon={<SlidersHorizontal className="h-4 w-4" />} onClick={() => setFiltersOpen(true)}>
            Filters {activeFilters > 0 && <Badge tone="dark" className="ml-1">{activeFilters}</Badge>}
          </Button>
          <div className="w-44"><Select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)} options={SORTS} /></div>
          <div className="flex rounded-md border border-line-strong bg-card p-0.5" role="group" aria-label="View">
            <Tooltip content="Grid"><Button size="icon-sm" variant={view === 'grid' ? 'secondary' : 'ghost'} aria-label="Grid view" aria-pressed={view === 'grid'} onClick={() => setView('grid')}><LayoutGrid className="h-4 w-4" /></Button></Tooltip>
            <Tooltip content="List"><Button size="icon-sm" variant={view === 'list' ? 'secondary' : 'ghost'} aria-label="List view" aria-pressed={view === 'list'} onClick={() => setView('list')}><List className="h-4 w-4" /></Button></Tooltip>
            <Tooltip content="Closet"><Button size="icon-sm" variant={view === 'closet' ? 'secondary' : 'ghost'} aria-label="Closet view" aria-pressed={view === 'closet'} onClick={() => setView('closet')}><DoorOpen className="h-4 w-4" /></Button></Tooltip>
          </div>
        </div>
        <AnimatePresence>
          {activeFilters > 0 && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="flex flex-wrap items-center gap-2 overflow-hidden">
              {Object.entries(filters).filter(([, v]) => v).map(([k, v]) => (
                <button key={k} onClick={() => setFilters((f) => ({ ...f, [k]: k === 'favorites' ? false : '' }))} className="inline-flex h-7 items-center gap-1 rounded-md bg-accent-soft px-3 text-xs text-accent-ink">
                  {k === 'favorites' ? 'Favourites' : k === 'size' ? `Size ${v}` : k === 'brand' ? String(v) : titleCase(String(v))} <X className="h-3 w-3" />
                </button>
              ))}
              <button onClick={() => setFilters(NO_FILTERS)} className="text-xs text-muted underline underline-offset-4">Clear all</button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {isLoading ? <GridSkeleton count={8} /> : error ? <ErrorState description={(error as Error).message} onRetry={() => refetch()} /> : !items?.length ? (
        <EmptyState icon={<Shirt className="h-6 w-6" />} title="Your wardrobe is empty" description="Photograph your clothes and FitMe will remove the backgrounds so every piece is ready to style."
          action={<Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setUploadOpen(true)}>Add your first garment</Button>} />
      ) : !visible.length ? (
        <EmptyState icon={<Search className="h-6 w-6" />} title="No matches" description="Try a different search or clear some filters." action={<Button variant="outline" onClick={() => { setQ(''); setFilters(NO_FILTERS); setCategory('all'); }}>Reset</Button>} />
      ) : view === 'closet' ? (
        <ClosetView items={visible} />
      ) : view === 'list' ? (
        <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-surface/60 text-xs text-muted">
              <tr>
                {selecting && <th className="w-10 px-3 py-2"><span className="sr-only">Select</span></th>}
                <th className="px-3 py-2 font-medium">Item</th>
                <th className="hidden px-3 py-2 font-medium sm:table-cell">Type</th>
                <th className="hidden px-3 py-2 font-medium md:table-cell">Colour</th>
                <th className="px-3 py-2 font-medium">Size</th>
                <th className="hidden px-3 py-2 font-medium lg:table-cell">Brand</th>
                <th className="hidden px-3 py-2 font-medium lg:table-cell">Worn</th>
                <th className="hidden px-3 py-2 font-medium md:table-cell">Photo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visible.map((item) => (
                <tr key={item.id} className={cn('hover:bg-surface/50', selected.has(item.id) && 'bg-accent-soft/60')}>
                  {selecting && <td className="px-3"><input type="checkbox" aria-label={`Select ${item.name}`} className="h-4 w-4 accent-[var(--ink)]" checked={selected.has(item.id)} onChange={() => toggle(item.id)} /></td>}
                  <td className="px-3 py-2">
                    <Link href={`/wardrobe/${item.id}`} className="flex items-center gap-3">
                      <GarmentVisual garment={fromItem(item)} className="h-12 w-12 shrink-0 rounded-md" padded={false} />
                      <span className="min-w-0"><span className="block truncate font-medium">{item.name}</span>{item.favorite && <Heart className="mt-0.5 inline h-3 w-3 fill-danger text-danger" />}</span>
                    </Link>
                  </td>
                  <td className="hidden px-3 py-2 text-muted sm:table-cell">{subLabel(item.subcategory)}</td>
                  <td className="hidden px-3 py-2 md:table-cell"><span className="flex items-center gap-1.5"><ColorDot color={item.primaryColor} />{item.secondaryColors.slice(0, 2).map((c) => <ColorDot key={c} color={c} className="h-2.5 w-2.5" />)}</span></td>
                  <td className="px-3 py-2 tabular-nums">{item.size || '—'}</td>
                  <td className="hidden px-3 py-2 text-muted lg:table-cell">{item.brand || '—'}</td>
                  <td className="hidden px-3 py-2 tabular-nums text-muted lg:table-cell">{item.wearCount}×</td>
                  <td className="hidden px-3 py-2 md:table-cell"><BgStatusBadge status={item.backgroundRemoval.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <motion.div variants={stagger(0.035)} initial="hidden" animate="show" className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
          <AnimatePresence mode="popLayout">
            {visible.map((item) => (
              <GarmentCard key={item.id} item={item} selecting={selecting} selected={selected.has(item.id)} onToggleSelect={() => toggle(item.id)} />
            ))}
          </AnimatePresence>
        </motion.div>
      )}

      {/* Multi-select action bar */}
      <AnimatePresence>
        {selecting && (
          <motion.div initial={{ y: 100, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 100, opacity: 0 }} transition={spring.panel}
            className="fixed inset-x-4 bottom-20 z-50 mx-auto flex max-w-xl items-center gap-2 rounded-2xl border border-line bg-card p-2 pl-4 shadow-[var(--shadow-pop)] md:bottom-6">
            <span className="mr-auto text-sm font-medium">{selectedItems.length} selected</span>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set(visible.map((i) => i.id)))}>All</Button>
            <Button size="sm" variant="outline" leftIcon={<Heart className="h-3.5 w-3.5" />} disabled={!selectedItems.length} onClick={() => selectedItems.filter((i) => !i.favorite).forEach((i) => actions.toggleFavorite(i))}>Favourite</Button>
            <Button size="sm" variant="outline" leftIcon={<Trash2 className="h-3.5 w-3.5" />} disabled={!selectedItems.length} onClick={async () => { if (await actions.remove(selectedItems)) exitSelect(); }}>Delete</Button>
            <Button size="sm" leftIcon={<Sparkles className="h-3.5 w-3.5" />} disabled={!selectedItems.length} onClick={() => actions.addToStudio(selectedItems)}>Style</Button>
          </motion.div>
        )}
      </AnimatePresence>

      <Drawer open={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filters"
        footer={<div className="flex gap-2"><Button variant="ghost" className="flex-1" onClick={() => setFilters(NO_FILTERS)}>Clear</Button><Button className="flex-1" onClick={() => setFiltersOpen(false)}>Show {visible.length}</Button></div>}>
        <div className="space-y-6">
          <FilterGroup label="Type">
            {SUBCATEGORIES.filter((s) => category === 'all' || s.category === category).map((s) => (
              <Chip key={s.id} active={filters.subcategory === s.id} onClick={() => setFilters((f) => ({ ...f, subcategory: f.subcategory === s.id ? '' : s.id }))} className="h-8 px-3 text-xs">{s.label}</Chip>
            ))}
          </FilterGroup>
          <FilterGroup label="Colour">
            {COLORS.map((c) => (
              <button key={c.id} title={c.label} aria-label={c.label} aria-pressed={filters.color === c.id} onClick={() => setFilters((f) => ({ ...f, color: f.color === c.id ? '' : c.id }))}
                className={cn('h-8 w-8 rounded-full ring-1 ring-black/10', filters.color === c.id && 'ring-2 ring-ink ring-offset-2 ring-offset-card')} style={{ background: c.hex }} />
            ))}
          </FilterGroup>
          {facets.sizes.length > 0 && <FilterGroup label="Size">{facets.sizes.map((z) => <Chip key={z} active={filters.size === z} onClick={() => setFilters((f) => ({ ...f, size: f.size === z ? '' : z }))} className="h-8 px-3 text-xs">{z}</Chip>)}</FilterGroup>}
          {facets.brands.length > 0 && <FilterGroup label="Brand">{facets.brands.map((b) => <Chip key={b} active={filters.brand === b} onClick={() => setFilters((f) => ({ ...f, brand: f.brand === b ? '' : b }))} className="h-8 px-3 text-xs">{b}</Chip>)}</FilterGroup>}
          <FilterGroup label="Style">{STYLES.map((st) => <Chip key={st} active={filters.style === st} onClick={() => setFilters((f) => ({ ...f, style: f.style === st ? '' : st }))} className="h-8 px-3 text-xs">{titleCase(st)}</Chip>)}</FilterGroup>
          <FilterGroup label="Season">{SEASONS.map((s) => <Chip key={s} active={filters.season === s} onClick={() => setFilters((f) => ({ ...f, season: f.season === s ? '' : s }))} className="h-8 px-3 text-xs capitalize">{s}</Chip>)}</FilterGroup>
          <FilterGroup label="Occasion">{OCCASIONS.map((s) => <Chip key={s} active={filters.occasion === s} onClick={() => setFilters((f) => ({ ...f, occasion: f.occasion === s ? '' : s }))} className="h-8 px-3 text-xs capitalize">{s}</Chip>)}</FilterGroup>
          <FilterGroup label="Photo">
            {[['cutout', 'Has cutout'], ['original', 'Original only'], ['failed', 'Removal failed']].map(([v, l]) => (
              <Chip key={v} active={filters.status === v} onClick={() => setFilters((f) => ({ ...f, status: f.status === v ? '' : v }))} className="h-8 px-3 text-xs">{l}</Chip>
            ))}
          </FilterGroup>
          <FilterGroup label="Other"><Chip active={filters.favorites} onClick={() => setFilters((f) => ({ ...f, favorites: !f.favorites }))} className="h-8 px-3 text-xs"><Heart className="h-3 w-3" /> Favourites only</Chip></FilterGroup>
        </div>
      </Drawer>
    </div>
  );
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><p className="eyebrow mb-2.5">{label}</p><div className="flex flex-wrap gap-2">{children}</div></div>;
}
