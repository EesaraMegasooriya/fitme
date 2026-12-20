'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { formatDistanceToNow, format } from 'date-fns';
import { ArrowLeft, CalendarCheck, Camera, Crop, Eraser, Heart, ImageUp, Pencil, RefreshCw, Save, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useInvalidate, useMatches, useOutfits, useProducts, useProfile, useWardrobe, useWardrobeItem } from '@/hooks/queries';
import { garmentIndex, resolveRefs, subLabel } from '@/lib/garments';
import { COLOR_MAP, DEFAULT_SLEEVE, hasSleeves, SLEEVE_LABEL } from '@/lib/taxonomy';
import { cn, formatPrice, titleCase } from '@/lib/utils';
import { fadeUp, stagger } from '@/lib/motion';
import { confirmDialog, toast } from '@/stores/ui';
import { Badge, Button, CameraCapture, Card, cameraSupported, ErrorState, Img, Notice, Skeleton, Tabs } from '@/components/ui';
import { BeforeAfter, BgStatusBadge, ColorDot, GarmentVisual, OutfitCollage, ProcessingOverlay } from '@/components/fashion';
import type { WardrobeItem } from '@/types/api';
import { ItemFormFields } from './ItemFormFields';
import { itemSchema, measurementsToForm, toPayload, type ItemValues } from './itemSchema';
import { useItemActions } from './useItemActions';
import { ImageEditor, type ImageEdit } from '@/components/fashion/ImageEditor';
import { CutoutEraser } from '@/components/fashion/CutoutEraser';

type View = 'cutout' | 'original' | 'compare';

export function ItemDetailView({ id }: { id: string }) {
  const { data: item, isLoading, error, refetch } = useWardrobeItem(id);
  const params = useSearchParams();
  const [editing, setEditing] = useState(params.get('edit') === '1');
  const router = useRouter();
  const actions = useItemActions();

  if (isLoading) return <div className="grid gap-8 lg:grid-cols-2"><Skeleton className="aspect-[4/5] rounded-2xl" /><div className="space-y-4"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-40" /></div></div>;
  if (error || !item) return <ErrorState title="Garment not found" description={(error as Error)?.message} onRetry={() => refetch()} />;

  return (
    <div>
      <Link href="/wardrobe" className="mb-6 inline-flex items-center gap-2 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> Wardrobe</Link>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] xl:gap-12">
        <ImagePanel item={item} />
        <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
          <motion.div variants={fadeUp}>
            <p className="eyebrow">{titleCase(item.category)} · {subLabel(item.subcategory)}</p>
            <div className="mt-2 flex items-start justify-between gap-4">
              <h1 className="font-display text-4xl leading-tight md:text-[44px]">{item.name}</h1>
              <motion.button whileTap={{ scale: 0.85 }} onClick={() => actions.toggleFavorite(item)} aria-label="Toggle favourite" aria-pressed={item.favorite} className="mt-2 rounded-full border border-line p-2.5 hover:bg-surface">
                <Heart className={cn('h-5 w-5', item.favorite && 'fill-danger text-danger')} />
              </motion.button>
            </div>
            {item.brand && <p className="mt-1 text-muted">{item.brand}</p>}
          </motion.div>

          <motion.div variants={fadeUp} className="flex flex-wrap gap-2">
            <Button leftIcon={<Sparkles className="h-4 w-4" />} onClick={() => actions.addToStudio([item])}>Style in studio</Button>
            <Button variant="outline" leftIcon={<CalendarCheck className="h-4 w-4" />} onClick={() => actions.wear(item)}>Wore it today</Button>
            <Button variant="outline" leftIcon={<Pencil className="h-4 w-4" />} onClick={() => setEditing((e) => !e)}>{editing ? 'Close editor' : 'Edit'}</Button>
            <Button variant="ghost" className="text-danger" leftIcon={<Trash2 className="h-4 w-4" />} onClick={async () => { if (await actions.remove([item])) router.push('/wardrobe'); }}>Delete</Button>
          </motion.div>

          <AnimatePresence mode="wait" initial={false}>
            {editing ? (
              <motion.div key="edit" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
                <EditForm item={item} onDone={() => setEditing(false)} />
              </motion.div>
            ) : (
              <motion.div key="view" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="space-y-6">
                <Stats item={item} />
                <Details item={item} />
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
      <Matches item={item} />
    </div>
  );
}

function ImagePanel({ item }: { item: WardrobeItem }) {
  const hasCutout = !!item.images.cutout;
  const [view, setView] = useState<View>(hasCutout ? 'cutout' : 'original');
  const status = item.backgroundRemoval.status;
  const busy = status === 'PENDING' || status === 'PROCESSING';
  const actions = useItemActions();
  const invalidate = useInvalidate();
  const { data: profile } = useProfile();
  const fileRef = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState(false);
  const [prevStatus, setPrevStatus] = useState(status);
  if (status !== prevStatus) {
    setPrevStatus(status);
    if (status === 'COMPLETED' && prevStatus !== 'COMPLETED') { setView('compare'); toast.success('Background removed', `${item.name} is ready for the studio.`); }
  }
  const effective: View = !hasCutout ? 'original' : view;

  const replace = async (file: File) => {
    setReplacing(true);
    try {
      const r = await api.upload<{ item: WardrobeItem }>(`/api/wardrobe/${item.id}/image`, file, { removeBackground: !!profile?.settings.externalProcessingConsent });
      actions.patchCache(item.id, r.item);
      invalidate('wardrobe');
      setView('original');
      toast.success('Photo replaced', profile?.settings.externalProcessingConsent ? 'Removing the new background…' : undefined);
    } catch (err) { toast.error('Could not replace photo', errorMessage(err)); }
    setReplacing(false);
  };

  const [editingPhoto, setEditingPhoto] = useState(false);
  const [shooting, setShooting] = useState(false);
  const [erasing, setErasing] = useState(false);
  const saveTouchUp = async (png: Blob) => {
    try {
      const r = await api.upload<{ item: WardrobeItem }>(`/api/wardrobe/${item.id}/cutout`, new File([png], 'cutout.png', { type: 'image/png' }), {});
      actions.patchCache(item.id, r.item);
      invalidate('wardrobe');
      setView('cutout');
      toast.success('Cutout updated');
    } catch (err) { toast.error('Could not save cutout', errorMessage(err)); throw err; }
  };
  const redoCutout = async () => {
    const ok = await confirmDialog({ title: 'Remove the background again?', description: 'Your current photo is sent to Photoroom again and the cutout is replaced. This uses one Photoroom credit. Crop the photo first if it shows other clothes, hands or the floor.', confirmLabel: 'Redo cutout' });
    if (ok) actions.retryBackground(item);
  };
  // The editor works on the image being shown: the cutout when there is one, else the original.
  const editTarget: 'cutout' | 'original' = hasCutout && effective !== 'original' ? 'cutout' : 'original';
  const saveEdit = async (edit: ImageEdit) => {
    try {
      const r = await api.post<{ item: WardrobeItem }>(`/api/wardrobe/${item.id}/edit`, { ...edit, cropTarget: editTarget });
      actions.patchCache(item.id, r.item);
      invalidate('wardrobe');
      toast.success('Photo updated');
    } catch (err) { toast.error('Could not edit photo', errorMessage(err)); throw err; }
  };

  return (
    <div className="space-y-4">
      <div className="relative aspect-[4/5] overflow-hidden rounded-2xl border border-line">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={effective + (item.images.cutout ?? '') + (item.images.original ?? '')} className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
            {effective === 'compare' && item.images.original && item.images.cutout ? (
              <BeforeAfter before={item.images.original} after={item.images.cutout} alt={item.name} className="h-full w-full" />
            ) : effective === 'cutout' ? (
              <div className="checkerboard h-full w-full"><Img src={item.images.cutout} alt={`${item.name} cutout`} className="h-full w-full p-8" imgClassName="garment-shadow" /></div>
            ) : (
              <Img src={item.images.original} alt={item.name} className="h-full w-full bg-surface" />
            )}
          </motion.div>
        </AnimatePresence>
        {busy && <ProcessingOverlay label={status === 'PENDING' ? 'Queued for background removal' : 'Removing background with Photoroom'} />}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {hasCutout && <Tabs value={effective} onChange={setView} tabs={[{ id: 'cutout', label: 'Cutout' }, { id: 'original', label: 'Original' }, { id: 'compare', label: 'Compare' }]} ariaLabel="Image view" />}
        <BgStatusBadge status={status} />
        <div className="ml-auto flex gap-2">
          {!busy && !hasCutout && (
            <Button size="sm" variant={status === 'FAILED' ? 'primary' : 'outline'} leftIcon={status === 'FAILED' ? <RefreshCw className="h-3.5 w-3.5" /> : <Wand2 className="h-3.5 w-3.5" />}
              disabled={!profile?.settings.externalProcessingConsent} title={!profile?.settings.externalProcessingConsent ? 'Allow external processing in Profile → Privacy first' : undefined}
              onClick={() => actions.retryBackground(item)}>{status === 'FAILED' ? 'Retry' : 'Remove background'}</Button>
          )}
          <Button size="sm" variant="outline" leftIcon={<Crop className="h-3.5 w-3.5" />} disabled={busy} onClick={() => setEditingPhoto(true)}>Crop & rotate</Button>
          {hasCutout && <Button size="sm" variant="outline" leftIcon={<Eraser className="h-3.5 w-3.5" />} disabled={busy} onClick={() => setErasing(true)}>Touch up</Button>}
          {hasCutout && !busy && profile?.settings.externalProcessingConsent && <Button size="sm" variant="ghost" leftIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={redoCutout}>Redo cutout</Button>}
          <Button size="sm" variant="outline" leftIcon={<ImageUp className="h-3.5 w-3.5" />} loading={replacing} disabled={busy} onClick={() => fileRef.current?.click()}>Replace photo</Button>
          {cameraSupported() && <Button size="sm" variant="outline" aria-label="Retake with camera" title="Retake with camera" disabled={busy || replacing} onClick={() => setShooting(true)}><Camera className="h-3.5 w-3.5" /></Button>}
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) replace(f); e.target.value = ''; }} />
        </div>
      </div>
      <CutoutEraser open={erasing} onClose={() => setErasing(false)} src={item.images.cutout} onSave={saveTouchUp} />
      <CameraCapture open={shooting} onClose={() => setShooting(false)} guide="garment" onCapture={replace} />
      <ImageEditor open={editingPhoto} onClose={() => setEditingPhoto(false)} src={editTarget === 'cutout' ? item.images.cutout : item.images.original}
        title={editTarget === 'cutout' ? 'Edit cutout' : 'Edit photo'} checkerboard={editTarget === 'cutout'}
        description={hasCutout ? `Rotate and flip apply to both the photo and the cutout. The crop applies to the ${editTarget === 'cutout' ? 'cutout' : 'original photo'}.` : 'Turn the garment upright (collar at the top) and crop out the background clutter.'}
        onSave={saveEdit} />
      {status === 'FAILED' && item.backgroundRemoval.error && <Notice tone="warning">{item.backgroundRemoval.error} Your original photo is safe.</Notice>}
      {!profile?.settings.externalProcessingConsent && !hasCutout && (
        <Notice>Background removal is off. <Link href="/profile?tab=privacy" className="font-medium underline underline-offset-4">Allow Photoroom processing</Link> to create a cutout.</Notice>
      )}
    </div>
  );
}

function Stats({ item }: { item: WardrobeItem }) {
  const cpw = item.purchasePrice != null && item.wearCount > 0 ? item.purchasePrice / item.wearCount : null;
  const stats = [
    { label: 'Times worn', value: String(item.wearCount) },
    { label: 'Last worn', value: item.lastWornAt ? formatDistanceToNow(new Date(item.lastWornAt), { addSuffix: true }) : 'Not yet' },
    { label: 'Cost per wear', value: cpw != null ? formatPrice(cpw) : '—' },
    { label: 'Added', value: format(new Date(item.createdAt), 'd MMM yyyy') },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {stats.map((s) => (
        <Card key={s.label} className="p-4"><p className="text-[11px] text-muted">{s.label}</p><p className="mt-1 font-display text-2xl">{s.value}</p></Card>
      ))}
    </div>
  );
}

function Details({ item }: { item: WardrobeItem }) {
  const rows: [string, React.ReactNode][] = [
    ['Colour', <span key="c" className="inline-flex items-center gap-2"><ColorDot color={item.primaryColor} />{COLOR_MAP[item.primaryColor]?.label}{item.secondaryColors.length > 0 && <span className="text-muted">+ {item.secondaryColors.map((c) => COLOR_MAP[c]?.label).join(', ')}</span>}</span>],
    ['Pattern', titleCase(item.pattern)], ['Fit', titleCase(item.fit)], ['Size', item.size || '—'], ['Style', item.style ? titleCase(item.style) : '—'], ...(hasSleeves(item.subcategory) ? [['Sleeves', item.sleeve ? SLEEVE_LABEL[item.sleeve] : DEFAULT_SLEEVE[item.subcategory] ? `${SLEEVE_LABEL[DEFAULT_SLEEVE[item.subcategory]]} (usual)` : 'Not set'] as [string, string]] : []), ['Material', item.material || '—'],
    ['Measurements', Object.keys(item.measurements ?? {}).length ? Object.entries(item.measurements).map(([k, v]) => `${titleCase(k)} ${v} cm`).join(' · ') : '—'],
    ['Seasons', item.seasons.length ? item.seasons.map(titleCase).join(', ') : 'Any'],
    ['Occasions', item.occasions.length ? <span key="o" className="flex flex-wrap gap-1">{item.occasions.map((o) => <Badge key={o}>{titleCase(o)}</Badge>)}</span> : '—'],
    ['Purchased', item.purchaseDate ? `${format(new Date(item.purchaseDate), 'd MMM yyyy')}${item.purchasePrice != null ? ` · ${formatPrice(item.purchasePrice)}` : ''}` : item.purchasePrice != null ? formatPrice(item.purchasePrice) : '—'],
  ];
  return (
    <Card className="divide-y divide-line">
      {rows.map(([k, v]) => <div key={k} className="flex items-center justify-between gap-4 px-5 py-3 text-sm"><span className="text-muted">{k}</span><span className="text-right">{v}</span></div>)}
      {item.notes && <p className="px-5 py-4 text-sm leading-relaxed text-ink-soft">{item.notes}</p>}
    </Card>
  );
}

function EditForm({ item, onDone }: { item: WardrobeItem; onDone: () => void }) {
  const actions = useItemActions();
  const invalidate = useInvalidate();
  const form = useForm<ItemValues>({
    resolver: zodResolver(itemSchema),
    defaultValues: {
      name: item.name, subcategory: item.subcategory, brand: item.brand, primaryColor: item.primaryColor, secondaryColors: item.secondaryColors,
      pattern: item.pattern as ItemValues['pattern'], material: item.material, size: item.size, fit: item.fit as ItemValues['fit'],
      style: (item.style || '') as ItemValues['style'], sleeve: (item.sleeve || '') as ItemValues['sleeve'], measurements: measurementsToForm(item.measurements),
      seasons: item.seasons as ItemValues['seasons'], occasions: item.occasions as ItemValues['occasions'], purchaseDate: item.purchaseDate ?? '',
      purchasePrice: item.purchasePrice != null ? String(item.purchasePrice) : '', notes: item.notes,
    },
  });
  const submit = form.handleSubmit(async (v) => {
    try {
      const r = await api.patch<{ item: WardrobeItem }>(`/api/wardrobe/${item.id}`, toPayload(v));
      actions.patchCache(item.id, r.item);
      invalidate('wardrobe');
      toast.success('Changes saved');
      onDone();
    } catch (err) { toast.error('Could not save', errorMessage(err)); }
  });
  return (
    <form onSubmit={submit}>
      <Card className="p-5"><ItemFormFields form={form} /></Card>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
        <Button type="submit" loading={form.formState.isSubmitting} leftIcon={<Save className="h-4 w-4" />}>Save changes</Button>
      </div>
    </form>
  );
}

function Matches({ item }: { item: WardrobeItem }) {
  const { data: matches } = useMatches(item.id);
  const { data: items } = useWardrobe();
  const { data: products } = useProducts();
  const { data: outfits } = useOutfits();
  const index = garmentIndex(items, products);
  const containing = outfits?.filter((o) => o.items.some((r) => r.kind === 'wardrobe' && r.id === item.id)) ?? [];
  const groups = Object.entries(matches ?? {}).filter(([, v]) => v.length);
  if (!groups.length && !containing.length) return null;
  return (
    <div className="mt-14 space-y-10">
      {groups.length > 0 && (
        <section>
          <p className="eyebrow mb-1.5">Stylist</p>
          <h2 className="mb-5 font-display text-3xl">Pairs well with</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {groups.flatMap(([, list]) => list.slice(0, 2)).map((m) => {
              const g = index.get(`${m.kind}:${m.id}`);
              if (!g) return null;
              return (
                <Link key={g.key} href={`/wardrobe/${g.id}`} className="group">
                  <GarmentVisual garment={g} className="aspect-square rounded-2xl border border-line transition group-hover:border-line-strong" />
                  <p className="mt-2 truncate text-sm font-medium">{g.name}</p>
                  <p className="text-xs text-muted">{m.reason} · {m.score}</p>
                </Link>
              );
            })}
          </div>
        </section>
      )}
      {containing.length > 0 && (
        <section>
          <h2 className="mb-5 font-display text-3xl">In your outfits</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {containing.map((o) => (
              <Link key={o.id} href={`/outfit-studio?outfit=${o.id}`} className="group">
                <OutfitCollage garments={resolveRefs(o.items, index)} previewUrl={o.previewUrl} className="aspect-[5/6] rounded-2xl border border-line" />
                <p className="mt-2 truncate text-sm font-medium">{o.name}</p>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
