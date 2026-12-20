'use client';

import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, CheckCircle2, Crop, Loader2, ShieldCheck, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { cn, fileBaseName, pluralize } from '@/lib/utils';
import { garmentPop, stagger, fadeUp } from '@/lib/motion';
import { useInvalidate, useProfile, useUpdateProfile } from '@/hooks/queries';
import { toast, useUI } from '@/stores/ui';
import { Button, Dropzone, Modal, Notice, Switch } from '@/components/ui';
import type { WardrobeItem } from '@/types/api';
import { emptyItem, itemSchema, toPayload, type ItemValues } from './itemSchema';
import { ItemFormFields } from './ItemFormFields';
import { ImageEditor, type ImageEdit } from '@/components/fashion/ImageEditor';
import { editImageFile } from '@/lib/imageEdit';

interface Draft { id: string; file: File; url: string; values: ItemValues; status: 'draft' | 'uploading' | 'done' | 'error'; error?: string }
let seq = 0;

/**
 * Upload flow: choose photos → describe each → upload. With consent, the
 * server sends each photo to Photoroom for background removal; the original
 * is always kept.
 */
export function UploadModal() {
  const open = useUI((s) => s.uploadOpen);
  const setOpen = useUI((s) => s.setUploadOpen);
  const { data: profile } = useProfile();
  const updateProfile = useUpdateProfile();
  const invalidate = useInvalidate();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [active, setActive] = useState(0);
  const [removeBg, setRemoveBg] = useState(true);
  const [phase, setPhase] = useState<'select' | 'details' | 'uploading' | 'done'>('select');
  const consent = profile?.settings.externalProcessingConsent ?? false;

  useEffect(() => () => drafts.forEach((d) => URL.revokeObjectURL(d.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => {
    drafts.forEach((d) => URL.revokeObjectURL(d.url));
    setDrafts([]); setActive(0); setPhase('select');
  };
  const close = () => { if (phase === 'uploading') return; setOpen(false); setTimeout(reset, 300); };

  const addFiles = (files: File[]) => {
    const next = files.map((file) => ({ id: `d${++seq}`, file, url: URL.createObjectURL(file), values: emptyItem(fileBaseName(file.name)), status: 'draft' as const }));
    setDrafts((d) => [...d, ...next].slice(0, 12));
    setPhase('details');
  };
  const [cropping, setCropping] = useState(false);
  const replaceDraftFile = async (id: string, edit: ImageEdit) => {
    const d = drafts.find((x) => x.id === id);
    if (!d) return;
    try {
      const file = await editImageFile(d.file, edit);
      URL.revokeObjectURL(d.url);
      setDrafts((ds) => ds.map((x) => (x.id === id ? { ...x, file, url: URL.createObjectURL(file) } : x)));
    } catch (err) { toast.error('Could not edit photo', errorMessage(err)); throw err; }
  };
  const updateValues = (id: string, values: ItemValues) => setDrafts((ds) => ds.map((d) => (d.id === id ? { ...d, values } : d)));
  const removeDraft = (id: string) => {
    setDrafts((ds) => {
      const d = ds.find((x) => x.id === id);
      if (d) URL.revokeObjectURL(d.url);
      const rest = ds.filter((x) => x.id !== id);
      if (!rest.length) setPhase('select');
      return rest;
    });
    setActive(0);
  };

  const invalid = useMemo(() => drafts.map((d) => !itemSchema.safeParse(d.values).success), [drafts]);
  const wantsBg = removeBg && consent;

  const uploadAll = async () => {
    const firstInvalid = invalid.indexOf(true);
    if (firstInvalid >= 0) { setActive(firstInvalid); toast.error('Some details are missing', 'Each garment needs a name, category and main colour.'); return; }
    setPhase('uploading');
    let ok = 0;
    for (const d of drafts) {
      setDrafts((ds) => ds.map((x) => (x.id === d.id ? { ...x, status: 'uploading' } : x)));
      try {
        await api.upload<{ item: WardrobeItem }>('/api/wardrobe', d.file, { ...toPayload(d.values), removeBackground: wantsBg });
        ok++;
        setDrafts((ds) => ds.map((x) => (x.id === d.id ? { ...x, status: 'done' } : x)));
      } catch (err) {
        setDrafts((ds) => ds.map((x) => (x.id === d.id ? { ...x, status: 'error', error: errorMessage(err) } : x)));
      }
    }
    invalidate('wardrobe');
    setPhase('done');
    if (ok) toast.success(`${pluralize(ok, 'garment')} added`, wantsBg ? 'Backgrounds are being removed — cutouts appear automatically.' : undefined);
  };

  const current = drafts[active];
  const title = phase === 'select' ? 'Add to your wardrobe' : phase === 'details' ? 'Describe your garments' : phase === 'uploading' ? 'Uploading…' : 'All set';

  return (
    <Modal open={open} onClose={close} title={title} size={phase === 'details' ? 'xl' : 'lg'}
      description={phase === 'select' ? 'Photograph each item flat or on a hanger, in good light, against a plain background.' : undefined}
      footer={
        phase === 'details' ? (
          <>
            <span className="mr-auto text-xs text-muted">{pluralize(drafts.length, 'photo')} · {invalid.filter(Boolean).length ? `${invalid.filter(Boolean).length} need details` : 'ready'}</span>
            <Button variant="ghost" onClick={close}>Cancel</Button>
            <Button onClick={uploadAll} leftIcon={wantsBg ? <Wand2 className="h-4 w-4" /> : undefined}>{wantsBg ? 'Upload & remove backgrounds' : 'Upload'}</Button>
          </>
        ) : phase === 'done' ? (
          <>
            <Button variant="ghost" onClick={reset}>Add more</Button>
            <Button onClick={close}>Done</Button>
          </>
        ) : undefined
      }
    >
      <AnimatePresence mode="wait">
        {phase === 'select' && (
          <motion.div key="select" variants={stagger(0.06)} initial="hidden" animate="show" exit={{ opacity: 0 }} className="space-y-4 pb-2">
            <motion.div variants={fadeUp}><Dropzone onFiles={addFiles} /></motion.div>
            <motion.div variants={fadeUp}><ConsentPanel consent={consent} saving={updateProfile.isPending} onConsent={(v) => updateProfile.mutate({ settings: { externalProcessingConsent: v } })} removeBg={removeBg} setRemoveBg={setRemoveBg} /></motion.div>
          </motion.div>
        )}

        {phase === 'details' && current && (
          <motion.div key="details" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="grid gap-6 pb-2 md:grid-cols-[220px_minmax(0,1fr)]">
            <div className="space-y-3">
              <div className="scrollbar-none flex gap-2 overflow-x-auto md:grid md:grid-cols-2 md:overflow-visible">
                <AnimatePresence>
                  {drafts.map((d, i) => (
                    <motion.button key={d.id} layout variants={garmentPop} initial="hidden" animate="show" exit="exit" type="button" onClick={() => setActive(i)}
                      className={cn('relative aspect-square w-20 shrink-0 overflow-hidden rounded-xl bg-surface ring-offset-2 ring-offset-card md:w-auto', i === active ? 'ring-2 ring-ink' : 'ring-1 ring-line')}>
                      <img src={d.url} alt="" className="h-full w-full object-cover" />
                      {invalid[i] && <span className="absolute top-1 right-1 h-2.5 w-2.5 rounded-full bg-warning ring-2 ring-card" title="Needs details" />}
                    </motion.button>
                  ))}
                </AnimatePresence>
              </div>
              <Dropzone compact onFiles={addFiles} title="Add more" hint="Up to 12 at once" className="hidden md:flex" />
              <ConsentPanel compact consent={consent} saving={updateProfile.isPending} onConsent={(v) => updateProfile.mutate({ settings: { externalProcessingConsent: v } })} removeBg={removeBg} setRemoveBg={setRemoveBg} />
            </div>
            <div className="grid gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
              <div className="relative">
                <div className="aspect-[4/5] overflow-hidden rounded-2xl bg-surface"><img src={current.url} alt="Selected garment" className="h-full w-full object-contain" /></div>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <Button size="sm" variant="outline" leftIcon={<Crop className="h-3.5 w-3.5" />} onClick={() => setCropping(true)}>Crop</Button>
                  <Button size="sm" variant="ghost" className="text-danger" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => removeDraft(current.id)}>Remove</Button>
                </div>
                <p className="mt-2 text-[11px] leading-snug text-muted">Shop or rack photo? Crop to just this garment — other clothes, hangers, hands and floor confuse background removal.</p>
                <ImageEditor open={cropping} onClose={() => setCropping(false)} src={current.url} title="Crop garment photo"
                  description="Frame only this garment: cut out other clothes on the rack, your hand and the floor. Turn it upright (collar at the top)."
                  aspects={['free', '4:5', '3:4', '1:1']} onSave={(e) => replaceDraftFile(current.id, e)} />
              </div>
              <DraftForm key={current.id} draft={current} onChange={(v) => updateValues(current.id, v)} />
            </div>
          </motion.div>
        )}

        {(phase === 'uploading' || phase === 'done') && (
          <motion.ul key="progress" variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-2 pb-2">
            {drafts.map((d) => (
              <motion.li key={d.id} variants={fadeUp} className="flex items-center gap-3 rounded-2xl border border-line p-2.5">
                <img src={d.url} alt="" className="h-12 w-12 rounded-lg object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{d.values.name}</p>
                  <p className={cn('text-xs', d.status === 'error' ? 'text-danger' : 'text-muted')}>
                    {d.status === 'uploading' ? 'Uploading securely…' : d.status === 'done' ? (wantsBg ? 'Saved · background removal queued' : 'Saved') : d.status === 'error' ? d.error : 'Waiting…'}
                  </p>
                </div>
                <AnimatePresence mode="wait">
                  <motion.span key={d.status} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
                    {d.status === 'uploading' && <Loader2 className="h-5 w-5 animate-spin text-accent" />}
                    {d.status === 'done' && <CheckCircle2 className="h-5 w-5 text-success" />}
                    {d.status === 'error' && <AlertCircle className="h-5 w-5 text-danger" />}
                  </motion.span>
                </AnimatePresence>
              </motion.li>
            ))}
            {phase === 'done' && wantsBg && (
              <motion.div variants={fadeUp}><Notice tone="accent" icon={<Sparkles className="h-4 w-4" />}>Photoroom is lifting your garments off their backgrounds. You can keep browsing — cutouts appear in your wardrobe within a few seconds.</Notice></motion.div>
            )}
          </motion.ul>
        )}
      </AnimatePresence>
    </Modal>
  );
}

function DraftForm({ draft, onChange }: { draft: Draft; onChange: (v: ItemValues) => void }) {
  const form = useForm<ItemValues>({ defaultValues: draft.values, resolver: zodResolver(itemSchema), mode: 'onTouched' });
  useEffect(() => {
    const sub = form.watch((v) => onChange(v as ItemValues));
    return () => sub.unsubscribe();
  }, [form, onChange]);
  return <ItemFormFields form={form} compact />;
}

function ConsentPanel({ consent, onConsent, saving, removeBg, setRemoveBg, compact }: { consent: boolean; onConsent: (v: boolean) => void; saving: boolean; removeBg: boolean; setRemoveBg: (v: boolean) => void; compact?: boolean }) {
  if (!consent)
    return (
      <div className={cn('rounded-2xl border border-line bg-surface/60', compact ? 'p-3' : 'p-4')}>
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
          <div className="space-y-2">
            <p className={cn('font-medium', compact ? 'text-xs' : 'text-sm')}>Automatic background removal</p>
            <p className="text-xs leading-relaxed text-muted">
              FitMe uses <strong>Photoroom</strong>, an external service, to cut garments out of their backgrounds. With your permission, each garment photo is sent to Photoroom for processing. Your original photo is always kept privately in your account.
            </p>
            <Button size="sm" variant="outline" loading={saving} onClick={() => onConsent(true)}>Allow background removal</Button>
            {!compact && <p className="text-[11px] text-faint">You can upload without it — photos are then used as-is. Change this anytime in Profile → Privacy.</p>}
          </div>
        </div>
      </div>
    );
  return (
    <div className={cn('rounded-2xl border border-line', compact ? 'px-3' : 'px-4')}>
      <Switch checked={removeBg} onChange={setRemoveBg} label="Remove backgrounds" description={compact ? 'Via Photoroom' : 'Photos are sent to Photoroom; originals are always kept.'} />
    </div>
  );
}
