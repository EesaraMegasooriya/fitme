'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import {
  CalendarPlus, Copy, Download, Grid3x3, Heart, LayoutGrid, Loader2, Minus, Plus, RotateCcw, Save, Shirt, Sparkles, Trash2, Undo2, Wand2, ZoomIn,
} from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { keys, useInvalidate, useOutfit, useProducts, useWardrobe } from '@/hooks/queries';
import { garmentIndex, type Garment } from '@/lib/garments';
import { OCCASIONS, SEASONS } from '@/lib/taxonomy';
import { cn, downloadBlob, refKey, titleCase } from '@/lib/utils';
import { fade } from '@/lib/motion';
import { useStudio } from '@/stores/studio';
import { confirmDialog, toast } from '@/stores/ui';
import { Badge, Button, Card, Drawer, Field, Input, Select, Tabs, Textarea, Tooltip } from '@/components/ui';
import { GarmentVisual, OwnershipBadge, ScoreRing } from '@/components/fashion';
import type { Outfit } from '@/types/api';
import { ScheduleModal } from '@/features/outfits/ScheduleModal';
import { FlatLayCanvas, type CanvasPiece } from './FlatLayCanvas';
import { StudioPicker } from './StudioPicker';
import { FittingRoom } from './FittingRoom';
import { VariationsModal } from './VariationsModal';
import type { Slot } from '@/lib/taxonomy';
import { renderFlatLay } from './flatlay';

export function StudioView() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  const { data: items } = useWardrobe();
  const { data: products } = useProducts();
  const index = useMemo(() => garmentIndex(items, products), [items, products]);
  const garments = useMemo(() => [...index.values()], [index]);
  const s = useStudio();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [replacingKey, setReplacingKey] = useState<string | null>(null);
  const [showGrid, setShowGrid] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [mode, setMode] = useState<'fitting' | 'flatlay' | 'lookbook'>(params.get('mode') === 'flatlay' ? 'flatlay' : 'fitting');
  const [focus, setFocus] = useState<{ slot: Slot; n: number } | null>(null);
  const [variationsOpen, setVariationsOpen] = useState(() => !!params.get('variations'));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState<null | 'save' | 'new' | 'duplicate'>(null);
  const [scheduleFor, setScheduleFor] = useState<Outfit | null>(null);
  const [tagInput, setTagInput] = useState('');
  /** The picker is always visible beside the canvas on large screens; smaller screens use a sheet. */
  const openPicker = () => { if (window.matchMedia('(max-width: 1023px)').matches) setPickerOpen(true); };
  const slotOf = useCallback((key: string) => index.get(key)?.slot, [index]);

  // Open a saved outfit (?outfit=id) — restores its exact editable composition.
  const openId = params.get('outfit');
  const { data: opened } = useOutfit(openId);
  useEffect(() => {
    if (opened && useStudio.getState().outfitId !== opened.id) {
      useStudio.getState().load(opened);
      toast.info(`Editing “${opened.name}”`);
    }
    if (opened && params.get('variations')) router.replace(`/outfit-studio?outfit=${opened.id}`);
  }, [opened, params, router]);

  // Deep links: ?new=1 starts fresh; ?add=kind:id adds a garment.
  useEffect(() => {
    if (params.get('new')) { useStudio.getState().clear(); router.replace('/outfit-studio'); return; }
    const add = params.get('add');
    if (add && index.size) {
      const g = index.get(add);
      if (g) useStudio.getState().add({ kind: g.kind, id: g.id }, g.slot, slotOf);
      router.replace(openId ? `/outfit-studio?outfit=${openId}` : '/outfit-studio');
    }
  }, [params, index, router, slotOf, openId]);

  const pieces: CanvasPiece[] = s.items
    .map((r) => ({ garment: index.get(refKey(r)), placement: s.layout[refKey(r)] }))
    .filter((p): p is CanvasPiece => !!p.garment && !!p.placement);
  const missing = items && products ? s.items.filter((r) => !index.get(refKey(r))).length : 0;
  const selectedKeys = useMemo(() => new Set(s.items.map(refKey)), [s.items]);
  const replacing = replacingKey ? index.get(replacingKey) ?? null : null;

  const scoreKey = s.items.map(refKey).sort().join(',');
  const { data: score, isFetching: scoring } = useQuery({
    queryKey: ['score', scoreKey, s.meta.occasion],
    queryFn: () => api.post<{ score: number; reasons: string[]; warnings: string[] }>('/api/stylist/score', { items: s.items, occasion: s.meta.occasion }),
    enabled: s.items.length >= 2,
    placeholderData: (prev) => prev,
  });

  const pick = (g: Garment) => {
    if (replacingKey) {
      s.replace(replacingKey, { kind: g.kind, id: g.id });
      toast.success('Garment replaced', `${replacing?.name} → ${g.name}`);
      setReplacingKey(null);
      setSelectedKey(g.key);
      setPickerOpen(false);
      return;
    }
    if (selectedKeys.has(g.key)) { s.remove(g.key); if (selectedKey === g.key) setSelectedKey(null); return; }
    // Mix and match: a new top replaces the current top; the other slots are left alone.
    const prev = g.slot === 'accessory' ? undefined : s.items.find((r) => slotOf(refKey(r)) === g.slot);
    s.setSlot({ kind: g.kind, id: g.id }, g.slot, slotOf);
    if (prev) toast.info(`${index.get(refKey(prev))?.name ?? 'Previous piece'} → ${g.name}`);
    setSelectedKey(g.key);
    setPickerOpen(false);
  };

  const uploadPreview = async (o: Outfit) => {
    try {
      const blob = await renderFlatLay(pieces.map((p) => ({ src: p.garment.image!, placement: p.placement, transparent: p.garment.transparent })), { title: o.name, width: 900 });
      const r = await api.put<{ outfit: Outfit }>(`/api/outfits/${o.id}/preview`, blob);
      return r.outfit;
    } catch { return o; }
  };

  const body = () => ({
    ...s.meta, name: s.meta.name.trim(), items: s.items, layout: s.layout,
    photoId: s.photoId, fitSettings: Object.fromEntries(Object.entries(s.sizes).map(([k, size]) => [k, { size }])), generationId: s.generationId,
  });

  const save = async (asNew = false) => {
    if (!s.items.length) { toast.error('Add at least one garment first'); return; }
    if (!s.meta.name.trim()) { toast.error('Name your outfit', 'Give it a name in the details panel.'); document.getElementById('outfit-name')?.focus(); return; }
    setSaving(asNew ? 'new' : 'save');
    try {
      const payload = body();
      if (asNew && s.outfitId) payload.name = payload.name.endsWith('(variation)') ? payload.name : `${payload.name} (variation)`;
      let { outfit } = asNew || !s.outfitId
        ? await api.post<{ outfit: Outfit }>('/api/outfits', payload)
        : await api.patch<{ outfit: Outfit }>(`/api/outfits/${s.outfitId}`, payload);
      outfit = await uploadPreview(outfit);
      useStudio.getState().markSaved(outfit);
      qc.setQueryData(keys.outfit(outfit.id), outfit);
      invalidate('outfits');
      router.replace(`/outfit-studio?outfit=${outfit.id}`);
      toast.success(asNew ? 'Saved as a new outfit' : s.outfitId ? 'Outfit updated' : 'Outfit saved', outfit.name, { label: 'Schedule it', onClick: () => setScheduleFor(outfit) });
    } catch (err) {
      toast.error('Could not save outfit', errorMessage(err));
    }
    setSaving(null);
  };

  const duplicate = async () => {
    if (!s.outfitId) return;
    if (s.dirty && !(await confirmDialog({ title: 'Duplicate saved version?', description: 'Duplicating copies the last saved version. Unsaved changes stay in the original’s editor until you save.', confirmLabel: 'Duplicate' }))) return;
    setSaving('duplicate');
    try {
      const { outfit } = await api.post<{ outfit: Outfit }>(`/api/outfits/${s.outfitId}/duplicate`);
      useStudio.getState().load(outfit);
      invalidate('outfits');
      router.replace(`/outfit-studio?outfit=${outfit.id}`);
      toast.success('Outfit duplicated', 'You are now editing the copy — the original is unchanged.');
    } catch (err) { toast.error('Could not duplicate', errorMessage(err)); }
    setSaving(null);
  };

  const exportPng = async () => {
    if (!pieces.length) return;
    try {
      const blob = await renderFlatLay(pieces.map((p) => ({ src: p.garment.image!, placement: p.placement, transparent: p.garment.transparent })), { title: s.meta.name || 'My outfit' });
      downloadBlob(blob, `${(s.meta.name || 'fitme-outfit').replace(/[^\w-]+/g, '-').toLowerCase()}.png`);
      toast.success('Preview exported');
    } catch (err) { toast.error('Export failed', errorMessage(err)); }
  };

  const startNew = async () => {
    if (s.dirty && s.items.length && !(await confirmDialog({ title: 'Start a new outfit?', description: 'Unsaved changes to the current composition will be discarded.', confirmLabel: 'Start new', tone: 'danger' }))) return;
    s.clear();
    setSelectedKey(null);
    router.replace('/outfit-studio');
  };

  const addTag = () => {
    const t = tagInput.trim();
    if (t && !s.meta.tags.includes(t)) s.setMeta({ tags: [...s.meta.tags, t].slice(0, 12) });
    setTagInput('');
  };

  const picker = (
    <StudioPicker garments={garments} selectedKeys={selectedKeys} onPick={pick} replacing={replacing} onCancelReplace={() => setReplacingKey(null)} focus={focus} />
  );

  const emptyState = (
    <motion.div variants={fade} initial="hidden" animate="show" exit="exit" className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-card text-accent shadow-[var(--shadow-soft)]"><Shirt className="h-6 w-6" /></div>
      <p className="font-display text-3xl">Compose a look</p>
      <p className="mt-2 max-w-xs text-sm text-muted">Pick pieces from your wardrobe — or wishlist finds — and arrange them on the canvas.</p>
      <Button className="mt-5 lg:hidden" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setPickerOpen(true)}>Add garments</Button>
    </motion.div>
  );

  return (
    <div>
      <header className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="eyebrow mb-2">Outfit studio {s.outfitId && <Badge tone="accent" className="ml-2 normal-case tracking-normal">Editing saved outfit</Badge>}</p>
          <h1 className="font-display text-4xl leading-[1.05] md:text-[44px]">{s.meta.name || 'Untitled outfit'}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Tooltip content="Undo (layout & garments)"><Button size="icon" variant="outline" aria-label="Undo" disabled={!s.history.length} onClick={s.undo}><Undo2 className="h-4 w-4" /></Button></Tooltip>
          <Button variant="outline" leftIcon={<Plus className="h-4 w-4" />} onClick={startNew}>New</Button>
          {s.outfitId && <Button variant="outline" leftIcon={<Copy className="h-4 w-4" />} loading={saving === 'duplicate'} onClick={duplicate}>Duplicate</Button>}
          {s.outfitId && <Button variant="outline" loading={saving === 'new'} onClick={() => save(true)}>Save as new</Button>}
          <Button leftIcon={<Save className="h-4 w-4" />} loading={saving === 'save'} onClick={() => save(false)} disabled={!s.items.length}>
            {s.outfitId ? (s.dirty ? 'Save changes' : 'Saved') : 'Save outfit'}
          </Button>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)_320px] xl:grid-cols-[340px_minmax(0,1fr)_340px]">
        <aside className="hidden lg:block">
          <Card className="sticky top-6 h-[calc(100dvh-8rem)] p-4">{picker}</Card>
        </aside>

        <section className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Tabs value={mode} onChange={setMode} tabs={[{ id: 'fitting', label: 'Fitting room' }, { id: 'flatlay', label: 'Flat lay' }, { id: 'lookbook', label: 'Lookbook' }]} ariaLabel="Preview mode" />
            <div className="ml-auto flex items-center gap-1">
              {mode === 'flatlay' && (
                <>
                  <Tooltip content="Zoom out"><Button size="icon-sm" variant="ghost" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.1).toFixed(2)))}><Minus className="h-4 w-4" /></Button></Tooltip>
                  <button onClick={() => setZoom(1)} className="w-12 text-center text-xs tabular-nums text-muted" title="Reset zoom"><ZoomIn className="mr-0.5 inline h-3 w-3" />{Math.round(zoom * 100)}%</button>
                  <Tooltip content="Zoom in"><Button size="icon-sm" variant="ghost" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))}><Plus className="h-4 w-4" /></Button></Tooltip>
                  <Tooltip content="Grid"><Button size="icon-sm" variant={showGrid ? 'secondary' : 'ghost'} aria-label="Toggle grid" aria-pressed={showGrid} onClick={() => setShowGrid((g) => !g)}><Grid3x3 className="h-4 w-4" /></Button></Tooltip>
                  <Tooltip content="Reset layout"><Button size="icon-sm" variant="ghost" aria-label="Reset layout" disabled={!pieces.length} onClick={() => { s.resetLayout(slotOf); toast.info('Layout reset'); }}><RotateCcw className="h-4 w-4" /></Button></Tooltip>
                </>
              )}
              {mode !== 'fitting' && <Tooltip content="Export PNG"><Button size="icon-sm" variant="ghost" aria-label="Export PNG" disabled={!pieces.length} onClick={exportPng}><Download className="h-4 w-4" /></Button></Tooltip>}
            </div>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            {mode === 'fitting' ? (
              <motion.div key="fitting" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="mx-auto max-w-[640px]">
                <FittingRoom pieces={pieces.map((p) => p.garment)} index={index} onVariations={() => setVariationsOpen(true)}
                  onChooseSlot={(slot, key) => { if (key) setReplacingKey(key); else { setReplacingKey(null); setFocus((f) => ({ slot, n: (f?.n ?? 0) + 1 })); } openPicker(); }} />
              </motion.div>
            ) : mode === 'flatlay' ? (
              <motion.div key="flatlay" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ duration: 0.2 }} className="mx-auto max-w-[640px]">
                <FlatLayCanvas
                  pieces={pieces} selectedKey={selectedKey} showGrid={showGrid} zoom={zoom} emptyState={emptyState}
                  onSelect={setSelectedKey} onMove={s.move} onCommit={s.commitMove} onForward={s.bringForward} onBackward={s.sendBackward}
                  onRemove={(k) => { s.remove(k); setSelectedKey(null); }}
                  onReplace={(k) => { setReplacingKey(k); openPicker(); }}
                />
                <p className="mt-3 hidden text-center text-xs text-faint md:block">Drag to move · corner handle resizes · top handle rotates · arrows nudge · [ ] change layer</p>
              </motion.div>
            ) : (
              <motion.div key="lookbook" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ duration: 0.2 }}
                className="grid grid-cols-2 gap-3 rounded-2xl border border-line bg-card p-4 sm:grid-cols-3">
                {pieces.length === 0 && <p className="col-span-full py-16 text-center text-sm text-muted">Add garments to see them here.</p>}
                {[...pieces].sort((a, b) => ['outerwear', 'top', 'bottom', 'shoes', 'accessory'].indexOf(a.garment.slot) - ['outerwear', 'top', 'bottom', 'shoes', 'accessory'].indexOf(b.garment.slot)).map((p) => (
                  <motion.div layout key={p.garment.key}>
                    <GarmentVisual garment={p.garment} className="aspect-[4/5] rounded-2xl" />
                    <p className="mt-2 truncate text-sm font-medium">{p.garment.name}</p>
                    <OwnershipBadge ownership={p.garment.ownership} className="mt-1" />
                  </motion.div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
          {missing > 0 && <p className="mt-3 text-center text-xs text-warning">{missing} garment{missing > 1 ? 's' : ''} in this outfit no longer exist and will be dropped on save.</p>}
          <Button className="mt-4 w-full lg:hidden" variant="outline" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setPickerOpen(true)}>Add or replace garments</Button>
        </section>

        <aside className="space-y-4">
          <Card className="p-5">
            <div className="flex items-center gap-4">
              {s.items.length >= 2 && score ? <ScoreRing score={score.score} /> : <div className="flex h-[52px] w-[52px] items-center justify-center rounded-full border border-dashed border-line-strong text-faint"><Sparkles className="h-5 w-5" /></div>}
              <div className="min-w-0">
                <p className="text-sm font-medium">Stylist check {scoring && <Loader2 className="ml-1 inline h-3 w-3 animate-spin text-faint" />}</p>
                <p className="text-xs text-muted">{s.items.length >= 2 ? `For ${s.meta.occasion} · rules-based` : 'Add a top and a bottom to get feedback'}</p>
              </div>
            </div>
            <AnimatePresence initial={false}>
              {s.items.length >= 2 && score && (
                <motion.ul initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="mt-4 space-y-1.5 overflow-hidden text-xs">
                  {score.reasons.map((r) => <li key={r} className="flex gap-2 text-ink-soft"><span className="text-success">✓</span>{r}</li>)}
                  {score.warnings.map((w) => <li key={w} className="flex gap-2 text-ink-soft"><span className="text-warning">!</span>{w}</li>)}
                </motion.ul>
              )}
            </AnimatePresence>
          </Card>

          <Card className="space-y-4 p-5">
            <div className="flex items-center justify-between">
              <p className="eyebrow">Details</p>
              <motion.button whileTap={{ scale: 0.85 }} onClick={() => s.setMeta({ favorite: !s.meta.favorite })} aria-label="Favourite outfit" aria-pressed={s.meta.favorite}>
                <Heart className={cn('h-5 w-5', s.meta.favorite ? 'fill-danger text-danger' : 'text-muted')} />
              </motion.button>
            </div>
            <Field label="Name">{() => <Input id="outfit-name" placeholder="e.g. Friday office" value={s.meta.name} onChange={(e) => s.setMeta({ name: e.target.value })} maxLength={120} />}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Occasion">{(id) => <Select id={id} value={s.meta.occasion} onChange={(e) => s.setMeta({ occasion: e.target.value })} options={OCCASIONS.map((o) => ({ value: o, label: titleCase(o) }))} />}</Field>
              <Field label="Season">{(id) => <Select id={id} value={s.meta.season ?? ''} placeholder="Any" onChange={(e) => s.setMeta({ season: e.target.value || null })} options={SEASONS.map((o) => ({ value: o, label: titleCase(o) }))} />}</Field>
            </div>
            <Field label="Tags">
              {(id) => (
                <div>
                  <Input id={id} placeholder="Add a tag and press Enter" value={tagInput} onChange={(e) => setTagInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} />
                  {s.meta.tags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <AnimatePresence>
                        {s.meta.tags.map((t) => (
                          <motion.button key={t} layout initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.8, opacity: 0 }} onClick={() => s.setMeta({ tags: s.meta.tags.filter((x) => x !== t) })}
                            className="rounded-md bg-surface px-2.5 py-1 text-xs hover:bg-surface-2">#{t} ×</motion.button>
                        ))}
                      </AnimatePresence>
                    </div>
                  )}
                </div>
              )}
            </Field>
            <Field label="Notes">{(id) => <Textarea id={id} className="min-h-[70px]" placeholder="Styling notes…" value={s.meta.notes} onChange={(e) => s.setMeta({ notes: e.target.value })} />}</Field>
          </Card>

          <Card className="p-5">
            <p className="eyebrow mb-3">In this outfit · {pieces.length}</p>
            {pieces.length === 0 ? <p className="text-sm text-muted">No garments yet.</p> : (
              <ul className="space-y-2">
                <AnimatePresence initial={false}>
                  {[...pieces].sort((a, b) => b.placement.z - a.placement.z).map((p) => (
                    <motion.li key={p.garment.key} layout initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 8 }}
                      className={cn('flex items-center gap-3 rounded-xl p-1.5 transition-colors', selectedKey === p.garment.key ? 'bg-surface' : 'hover:bg-surface/60')}>
                      <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setSelectedKey(p.garment.key)}>
                        <GarmentVisual garment={p.garment} className="h-11 w-11 shrink-0 rounded-lg" padded={false} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm">{p.garment.name}</span>
                          <OwnershipBadge ownership={p.garment.ownership} className="mt-0.5 !px-1.5 !py-0 !text-[10px]" />
                        </span>
                      </button>
                      <button onClick={() => { s.remove(p.garment.key); setSelectedKey(null); }} className="rounded-lg p-1.5 text-faint hover:bg-card hover:text-danger" aria-label={`Remove ${p.garment.name}`}><Trash2 className="h-3.5 w-3.5" /></button>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            )}
            {pieces.some((p) => p.garment.ownership !== 'OWNED') && (
              <p className="mt-3 text-xs text-muted">Includes pieces you don’t own yet. <Link href="/wishlist" className="underline underline-offset-4">Manage wishlist</Link></p>
            )}
          </Card>

          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" leftIcon={<CalendarPlus className="h-4 w-4" />} disabled={!s.outfitId || s.dirty} title={s.dirty ? 'Save first' : undefined}
              onClick={async () => { const id = s.outfitId!; const o = qc.getQueryData<Outfit>(keys.outfit(id)) ?? (await api.get<{ outfit: Outfit }>(`/api/outfits/${id}`)).outfit; setScheduleFor(o); }}>Schedule</Button>
            <Button variant="outline" leftIcon={<Wand2 className="h-4 w-4" />} onClick={() => router.push('/ai-stylist')}>Get ideas</Button>
            <Button variant="ghost" className="col-span-2" leftIcon={<LayoutGrid className="h-4 w-4" />} onClick={() => router.push('/saved-outfits')}>Saved outfits</Button>
          </div>
        </aside>
      </div>

      <Drawer open={pickerOpen} onClose={() => { setPickerOpen(false); setReplacingKey(null); }} side="bottom" title={replacing ? 'Replace garment' : 'Add garments'} className="h-[80dvh]">
        <div className="h-full pb-4">{picker}</div>
      </Drawer>
      <ScheduleModal outfit={scheduleFor} onClose={() => setScheduleFor(null)} />
      <VariationsModal open={variationsOpen} onClose={() => setVariationsOpen(false)} items={s.items} occasion={s.meta.occasion} index={index}
        onApply={(refs) => s.applyItems(refs, slotOf)} />
    </div>
  );
}
