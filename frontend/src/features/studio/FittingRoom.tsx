'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { Camera, Columns2, ImageIcon, Info, Plus, RefreshCw, Repeat2, RotateCcw, Ruler, Sparkles, Trash2, UserRound, Wand2, X } from 'lucide-react';
import { useFitEstimates, useGeneration, useGenerations, useInvalidate, usePhotos, useTryOnConfig } from '@/hooks/queries';
import type { Garment } from '@/lib/garments';
import { DEFAULT_SLEEVE, hasSleeves, SIZES, SLEEVE_LABEL, SLEEVES, type Slot } from '@/lib/taxonomy';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useStudio } from '@/stores/studio';
import { toast } from '@/stores/ui';
import { Badge, Button, Card, Img, Notice, Select, Switch, Tabs, Tooltip } from '@/components/ui';
import { GarmentVisual, OwnershipBadge } from '@/components/fashion';
import type { FitEstimate, FitLevel, TryOnGeneration } from '@/types/api';
import { BeforeAfter, CreditConfirmModal, isActive, PhaseSteps, useTryOnActions } from '@/features/tryon/parts';

export const SLOT_ROWS: { slot: Slot; label: string }[] = [
  { slot: 'top', label: 'Top' },
  { slot: 'outerwear', label: 'Layer' },
  { slot: 'bottom', label: 'Bottom' },
  { slot: 'shoes', label: 'Shoes' },
  { slot: 'accessory', label: 'Accessories' },
];

const SHOE_SIZES = ['36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46', '47'];

const LEVEL_TONE: Record<FitLevel, string> = {
  tight: 'bg-danger/12 text-danger',
  close: 'bg-warning/15 text-warning',
  regular: 'bg-success/12 text-success',
  relaxed: 'bg-accent-soft text-accent-ink',
  oversized: 'bg-accent-soft text-accent-ink',
};

/** Signature of a look, to tell whether a result shows the current selection. */
export const lookSignature = (photoId: string | null, items: { kind: string; id: string; size?: string }[]) =>
  `${photoId ?? ''}|${items.map((i) => `${i.kind}:${i.id}:${i.size ?? ''}`).sort().join(',')}`;
const generationSignature = (g: TryOnGeneration) => lookSignature(g.photoId, g.items.map((i) => ({ kind: i.kind, id: i.id, size: i.size })));

export function FitBadge({ estimate }: { estimate?: FitEstimate }) {
  if (!estimate?.level) return null;
  return <span className={cn('inline-flex items-center rounded-sm px-1.5 py-0.5 text-[11px] font-medium', LEVEL_TONE[estimate.level])}>{estimate.label}</span>;
}

interface Props {
  pieces: Garment[];
  index: Map<string, Garment>;
  onChooseSlot: (slot: Slot, replaceKey?: string) => void;
  onVariations: () => void;
}

export function FittingRoom({ pieces, index, onChooseSlot, onVariations }: Props) {
  const s = useStudio();
  const { data: config } = useTryOnConfig();
  const { data: photos, isLoading: photosLoading } = usePhotos();
  const { data: history } = useGenerations();
  const actions = useTryOnActions();
  const [viewId, setViewId] = useState<string | null>(s.generationId);
  const { data: viewed } = useGeneration(viewId);
  // When a saved outfit (or a history item) brings its own result, show it.
  const [lastGen, setLastGen] = useState(s.generationId);
  if (s.generationId !== lastGen) { setLastGen(s.generationId); if (s.generationId) setViewId(s.generationId); }
  const [view, setView] = useState<'result' | 'photo' | 'compare'>('result');
  const [useFitHints, setUseFitHints] = useState(true);
  const [confirm, setConfirm] = useState<null | { mode: 'generate' } | { mode: 'retry'; g: TryOnGeneration }>(null);
  const [busy, setBusy] = useState(false);

  // Photo: the look's photo, else the preferred one.
  const photo = photos?.find((p) => p.id === s.photoId) ?? photos?.find((p) => p.isPrimary) ?? photos?.[0] ?? null;
  useEffect(() => { if (photo && s.photoId !== photo.id) useStudio.setState({ photoId: photo.id }); }, [photo, s.photoId]);

  const items = pieces.map((g) => ({ kind: g.kind, id: g.id, size: s.sizes[g.key] || g.size || undefined }));
  const fitQuery = useFitEstimates(pieces.map((g) => ({ kind: g.kind, id: g.id, ...(s.sizes[g.key] ? { size: s.sizes[g.key] } : {}) })));
  const estimates = fitQuery.data?.estimates ?? {};
  const signature = lookSignature(photo?.id ?? null, items);

  const caps = config?.capabilities;
  const unsupported = caps ? pieces.filter((g) => !caps.slots.includes(g.slot)) : [];
  const tooMany = caps ? pieces.length > caps.maxGarments : false;
  const inFlight = isActive(viewed) || (history ?? []).some(isActive);
  const blocker = !config ? 'Loading…'
    : !config.configured ? 'Virtual try-on isn’t configured on the server yet.'
    : !photo ? 'Add a full-body photo to try outfits on.'
    : !pieces.length ? 'Choose at least one garment.'
    : unsupported.length ? `${config.model} can’t dress ${unsupported.map((g) => g.name).join(', ')}. Remove ${unsupported.length > 1 ? 'them' : 'it'} to continue.`
    : tooMany ? (caps!.maxGarments === 1 ? 'This model dresses one garment at a time.' : `Select at most ${caps!.maxGarments} garments.`)
    : null;

  const resultMatches = viewed ? generationSignature(viewed) === signature : false;
  const displayResult = viewed?.status === 'COMPLETED' ? viewed.resultUrl : null;

  const runGenerate = async () => {
    if (!config) return;
    setBusy(true);
    const g = await actions.generate({ photoId: photo?.id ?? null, items, outfitId: s.outfitId, useFitHints }, config.budget.perGeneration);
    setBusy(false);
    setConfirm(null);
    if (g) { setViewId(g.id); s.setGeneration(g.id); setView('result'); }
  };
  const runRetry = async (g: TryOnGeneration) => {
    if (!config) return;
    setBusy(true);
    const r = await actions.retry(g, config.budget.perGeneration);
    setBusy(false);
    setConfirm(null);
    if (r) setViewId(r.id);
  };

  // Completed results for the current look are linked to the outfit when saved.
  useEffect(() => {
    if (viewed?.status === 'COMPLETED' && resultMatches && s.generationId !== viewed.id) s.setGeneration(viewed.id);
  }, [viewed, resultMatches, s]);

  const loadSelection = (g: TryOnGeneration) => {
    const refs = g.items.filter((i) => index.has(`${i.kind}:${i.id}`)).map((i) => ({ kind: i.kind, id: i.id }));
    if (refs.length < g.items.length) toast.info('Some garments from that try-on no longer exist');
    s.applyItems(refs, (k) => index.get(k)?.slot);
    g.items.forEach((i) => s.setSize(`${i.kind}:${i.id}`, i.size || null));
    if (g.photoId) s.setPhoto(g.photoId);
    s.setGeneration(g.id);
  };

  const recent = (history ?? []).slice(0, 10);
  const slotGarments = (slot: Slot) => pieces.filter((g) => g.slot === slot);

  return (
    <div className="space-y-4">
      {/* Preview */}
      <Card className="overflow-hidden p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
          <Tabs value={view} onChange={setView} ariaLabel="Preview" tabs={[{ id: 'result', label: 'Try-on' }, { id: 'photo', label: 'My photo' }, { id: 'compare', label: 'Compare' }]} />
          {viewed && !resultMatches && viewed.status === 'COMPLETED' && view !== 'photo' && (
            <button onClick={() => loadSelection(viewed)} className="ml-auto inline-flex items-center gap-1 text-xs text-muted underline-offset-4 hover:text-ink hover:underline"><RotateCcw className="h-3 w-3" /> Showing an earlier selection — load it</button>
          )}
        </div>
        <div className="relative bg-studio">
          {photosLoading ? <div className="skeleton aspect-[2/3] w-full" /> : !photo ? (
            <div className="flex aspect-[2/3] max-h-[640px] w-full flex-col items-center justify-center gap-3 p-8 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-card text-ink shadow-[var(--shadow-soft)]"><UserRound className="h-5 w-5" /></span>
              <p className="font-display text-2xl">Add your photo</p>
              <p className="max-w-xs text-sm text-muted">Use a clear, well-lit, front-facing full-body photo. Your photos stay private to your account.</p>
              <Link href="/profile?tab=photos"><Button leftIcon={<Camera className="h-4 w-4" />}>Add a photo</Button></Link>
            </div>
          ) : view === 'compare' ? (
            <div className="p-3"><BeforeAfter before={photo.imageUrl} after={displayResult} /></div>
          ) : (
            <div className="relative mx-auto aspect-[2/3] max-h-[680px] w-full">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={view === 'result' && displayResult ? displayResult : photo.imageUrl} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} className="absolute inset-0">
                  <Img src={view === 'result' && displayResult ? displayResult : photo.imageUrl} alt={view === 'result' && displayResult ? 'Virtual try-on result' : 'Your photo'} fit="contain" className="h-full w-full" />
                </motion.div>
              </AnimatePresence>
              {view === 'result' && !displayResult && !isActive(viewed) && viewed?.status !== 'FAILED' && (
                <div className="absolute inset-x-3 bottom-3 rounded-md bg-card/95 px-3 py-2 text-xs text-ink-soft shadow-[var(--shadow-soft)]">
                  Showing your photo. Choose garments, then press <strong>Generate try-on</strong> — nothing is generated automatically.
                </div>
              )}
              {viewed && (isActive(viewed) || viewed.status === 'FAILED') && view === 'result' && (
                <div className="absolute inset-x-3 bottom-3 rounded-md bg-card/95 p-4 shadow-[var(--shadow-lift)] backdrop-blur">
                  <PhaseSteps generation={viewed} />
                  {viewed.status === 'FAILED' && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {viewed.canCheckAgain && <Button size="sm" leftIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => actions.check(viewed)}>Check again (free)</Button>}
                      {!viewed.canCheckAgain && viewed.personUrl && <Button size="sm" variant="outline" leftIcon={<Repeat2 className="h-3.5 w-3.5" />} onClick={() => setConfirm({ mode: 'retry', g: viewed })}>Retry</Button>}
                      <Button size="sm" variant="ghost" onClick={() => setViewId(null)}>Dismiss</Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        {photos && photos.length > 1 && (
          <div className="flex items-center gap-2 overflow-x-auto border-t border-line px-3 py-2 scrollbar-none">
            <span className="shrink-0 text-xs text-muted">Photo</span>
            {photos.map((p) => (
              <button key={p.id} onClick={() => s.setPhoto(p.id)} aria-label="Use this photo" aria-pressed={photo?.id === p.id}
                className={cn('h-14 w-10 shrink-0 overflow-hidden rounded-md border-2 transition', photo?.id === p.id ? 'border-ink' : 'border-transparent opacity-70 hover:opacity-100')}>
                <Img src={p.thumbnailUrl} alt="" fit="cover" className="h-full w-full" />
              </button>
            ))}
            <Link href="/profile?tab=photos" className="ml-1 shrink-0 text-xs text-muted underline-offset-4 hover:underline">Manage</Link>
          </div>
        )}
      </Card>

      {/* Slots: each one changes independently. */}
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <p className="eyebrow">Your look</p>
          <Button size="sm" variant="ghost" leftIcon={<Wand2 className="h-3.5 w-3.5" />} disabled={!pieces.length} onClick={onVariations}>Variations</Button>
        </div>
        <ul className="divide-y divide-line">
          {SLOT_ROWS.map(({ slot, label }) => {
            const gs = slotGarments(slot);
            return (
              <li key={slot} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-start gap-3">
                  <span className="w-20 shrink-0 pt-1 text-xs font-medium text-muted">{label}</span>
                  <div className="min-w-0 flex-1 space-y-2">
                    {gs.length === 0 && (
                      <button onClick={() => onChooseSlot(slot)} className="flex h-9 w-full items-center gap-2 rounded-md border border-dashed border-line-strong px-3 text-xs text-muted hover:border-ink/40 hover:text-ink">
                        <Plus className="h-3.5 w-3.5" /> Choose {label.toLowerCase()}
                      </button>
                    )}
                    {gs.map((g) => {
                      const est = estimates[g.key];
                      const chosen = s.sizes[g.key] ?? '';
                      const sizeOptions = [...new Set([g.size, ...(slot === 'shoes' ? SHOE_SIZES : SIZES)].filter(Boolean))];
                      const unsupportedSlot = caps && !caps.slots.includes(g.slot);
                      return (
                        <motion.div key={g.key} layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="flex items-start gap-3">
                          <GarmentVisual garment={g} className="h-12 w-12 shrink-0 rounded-md" padded={false} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm">{g.name}</p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              {g.ownership !== 'OWNED' && <OwnershipBadge ownership={g.ownership} className="!text-[10px]" />}
                              <FitBadge estimate={est} />
                              {est?.level && <span className="text-[11px] text-faint">{est.basis === 'measurements' ? 'from measurements' : 'size-based'} · approximate</span>}
                              {unsupportedSlot && <Badge tone="warning">Not supported by {config?.model}</Badge>}
                            </div>
                            {est?.level && <p className="mt-1 text-xs text-muted">{est.notes[0] ?? est.summary}</p>}
                          </div>
                          {slot !== 'accessory' && (
                            <Select aria-label={`Size for ${g.name}`} className="!h-8 w-[84px] shrink-0 !text-xs" value={chosen} onChange={(e) => s.setSize(g.key, e.target.value || null)}
                              placeholder={g.size ? `${g.size}` : 'Size'} options={sizeOptions.map((z) => ({ value: z, label: z === g.size ? `${z} (label)` : z }))} />
                          )}
                          <div className="flex shrink-0">
                            <Tooltip content="Change"><Button size="icon-sm" variant="ghost" aria-label={`Change ${g.name}`} onClick={() => onChooseSlot(slot, g.key)}><Repeat2 className="h-3.5 w-3.5" /></Button></Tooltip>
                            <Tooltip content="Remove"><Button size="icon-sm" variant="ghost" aria-label={`Remove ${g.name}`} onClick={() => s.remove(g.key)}><X className="h-3.5 w-3.5" /></Button></Tooltip>
                          </div>
                        </motion.div>
                      );
                    })}
                    {slot === 'accessory' && gs.length > 0 && (
                      <button onClick={() => onChooseSlot(slot)} className="text-xs text-muted underline-offset-4 hover:text-ink hover:underline">+ Add accessory</button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        {pieces.length > 0 && fitQuery.data && !fitQuery.data.profileComplete.sizes && !fitQuery.data.profileComplete.measurements && (
          <Notice className="mt-3" icon={<Ruler className="h-4 w-4" />}>Add your usual sizes or measurements in <Link href="/profile?tab=body" className="underline underline-offset-2">Profile</Link> to get fit estimates.</Notice>
        )}
      </Card>

      {/* Generate: explicit, costed, never automatic. */}
      <Card className="space-y-3 p-4">
        {caps?.acceptsPrompt && (
          <Switch checked={useFitHints} onChange={setUseFitHints} label="Show the chosen fit" description="Describes the fit (e.g. oversized, cropped) to the AI. A visual approximation, not a size simulation." />
        )}
        {blocker && config && <p className="flex items-start gap-2 text-xs text-muted"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{blocker}</p>}
        <Button className="w-full" size="lg" leftIcon={<Sparkles className="h-4 w-4" />} disabled={!!blocker || inFlight} loading={busy}
          onClick={() => setConfirm({ mode: 'generate' })}>
          {inFlight ? 'Generating…' : 'Generate try-on'}
        </Button>
        {config?.configured && (
          <p className="text-center text-[11px] text-faint">
            {config.budget.perGeneration} credit per try-on · {Math.max(0, config.budget.dailyLimit - config.budget.usedToday)} left today
            {config.budget.totalBudget !== null && ` · ${Math.max(0, config.budget.totalBudget - config.budget.totalUsed)} left in budget`}
          </p>
        )}
      </Card>

      {/* History */}
      {recent.length > 0 && (
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <p className="eyebrow">Recent try-ons</p>
            <Link href="/try-on" className="text-xs text-muted underline-offset-4 hover:underline">All history</Link>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1 thin-scroll">
            {recent.map((g) => (
              <button key={g.id} onClick={() => { setViewId(g.id); setView('result'); }} aria-label={`Open try-on from ${new Date(g.createdAt).toLocaleString()}`}
                className={cn('relative h-24 w-16 shrink-0 overflow-hidden rounded-md border-2 bg-surface', viewId === g.id ? 'border-ink' : 'border-transparent')}>
                {g.resultUrl ? <Img src={g.resultUrl} alt="" fit="cover" className="h-full w-full" />
                  : <span className="flex h-full w-full items-center justify-center text-faint">{isActive(g) ? <RefreshCw className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}</span>}
                {g.status === 'FAILED' && <span className="absolute inset-x-0 bottom-0 bg-danger/90 py-0.5 text-center text-[9px] text-white">Failed</span>}
              </button>
            ))}
          </div>
          {viewed && viewed.status === 'COMPLETED' && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" leftIcon={<Columns2 className="h-3.5 w-3.5" />} onClick={() => setView('compare')}>Compare</Button>
              {!resultMatches && <Button size="sm" variant="ghost" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => loadSelection(viewed)}>Use this selection</Button>}
              <Button size="sm" variant="ghost" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={async () => { if (await actions.remove(viewed)) { setViewId(null); if (s.generationId === viewed.id) s.setGeneration(null); } }}>Delete</Button>
            </div>
          )}
        </Card>
      )}

      <CreditConfirmModal open={!!confirm} onClose={() => setConfirm(null)} config={config} busy={busy}
        title={confirm?.mode === 'retry' ? 'Retry this try-on?' : 'Generate try-on?'}
        onConfirm={() => (confirm?.mode === 'retry' ? runRetry(confirm.g) : runGenerate())}>
        {confirm?.mode !== 'retry' && (
          <div className="space-y-2">
            <div className="flex items-start gap-3">
              {photo && <Img src={photo.thumbnailUrl} alt="" fit="cover" className="h-20 w-14 shrink-0 rounded-md" />}
              <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
                {pieces.map((g) => (
                  <li key={g.key} className="flex items-center gap-2">
                    <Img src={g.thumb} alt="" className="h-10 w-10 shrink-0 rounded-sm border border-line bg-surface" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{g.name}{s.sizes[g.key] || g.size ? ` · ${s.sizes[g.key] || g.size}` : ''}</span>
                      {hasSleeves(g.subcategory) && <SleevePick garment={g} />}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <p className="text-xs text-muted">The sleeve length is told to the model, so it doesn’t have to guess from a photo where the cuffs are hidden. The model copies garments from these photos. Each should be upright (collar at the top) and its category correct — rotate or edit an item in your wardrobe first if not.</p>
          </div>
        )}
      </CreditConfirmModal>
    </div>
  );
}

/** Sleeve length for a top, editable right where the credit is spent. Saved to the item. */
function SleevePick({ garment }: { garment: Garment }) {
  const invalidate = useInvalidate();
  const [value, setValue] = useState(garment.sleeve);
  const [saving, setSaving] = useState(false);
  const usual = DEFAULT_SLEEVE[garment.subcategory];
  const change = async (v: string) => {
    const prev = value;
    setValue(v);
    setSaving(true);
    try {
      await api.patch(garment.kind === 'wardrobe' ? `/api/wardrobe/${garment.id}` : `/api/products/${garment.id}`, { sleeve: v });
      invalidate(garment.kind === 'wardrobe' ? 'wardrobe' : 'products');
    } catch (err) { setValue(prev); toast.error('Could not save sleeve length', errorMessage(err)); }
    setSaving(false);
  };
  return (
    <span className="mt-1 flex items-center gap-1.5">
      <select aria-label={`Sleeves for ${garment.name}`} value={value} disabled={saving} onChange={(e) => change(e.target.value)}
        className={cn('h-7 rounded-[var(--radius-control)] border bg-card px-1.5 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
          !value && !usual ? 'border-warning text-warning' : 'border-line-strong')}>
        <option value="">{usual ? `Usual (${SLEEVE_LABEL[usual].toLowerCase()})` : 'Sleeves not set'}</option>
        {SLEEVES.map((v) => <option key={v} value={v}>{SLEEVE_LABEL[v]}</option>)}
      </select>
      {!value && !usual && <span className="text-[11px] text-warning">the model will guess</span>}
    </span>
  );
}
