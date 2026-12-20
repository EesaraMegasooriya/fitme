'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { Camera, Check, Crop, LogOut, Ruler, Save, ShieldCheck, Star, Trash2 } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { keys, useInvalidate, useMe, usePhotos, useProfile, useUpdateProfile } from '@/hooks/queries';
import { COLORS, FIT_PREFERENCES, GENDER_PRESENTATIONS, OCCASIONS, SIZES } from '@/lib/taxonomy';
import { cn } from '@/lib/utils';
import { useStudio } from '@/stores/studio';
import { confirmDialog, toast } from '@/stores/ui';
import { ImageEditor, type ImageEdit } from '@/components/fashion/ImageEditor';
import { Badge, Button, Card, Chip, Dropzone, Field, Img, Input, Modal, Notice, Skeleton, Spinner, Switch, Tabs } from '@/components/ui';
import type { BodyProfile, PersonalPhoto, Profile, StyleProfile, User } from '@/types/api';
import { ChipMulti } from '@/features/wardrobe/ItemFormFields';

type Tab = 'photos' | 'body' | 'style' | 'privacy' | 'account';
const STYLE_TAGS = ['Minimal', 'Smart casual', 'Classic', 'Streetwear', 'Quiet luxury', 'Scandinavian', 'Preppy', 'Workwear', 'Athleisure', 'Mediterranean'];
const BUILDS = ['slim', 'average', 'athletic', 'muscular', 'broad', 'curvy'] as const;

export function ProfileView() {
  const params = useSearchParams();
  const router = useRouter();
  const tab = (params.get('tab') as Tab) || 'photos';
  const { data: profile, isLoading } = useProfile();
  const { data: user } = useMe();
  return (
    <div className="max-w-4xl">
      <header className="mb-8">
        <p className="eyebrow mb-2">Profile</p>
        <h1 className="font-display text-4xl md:text-[44px]">{user ? `${user.firstName} ${user.lastName}`.trim() : 'Your profile'}</h1>
        <p className="mt-2 text-sm text-muted">Private to your account. Used for your try-ons, fit estimates and recommendations — never shared.</p>
      </header>
      <Tabs value={tab} onChange={(t) => router.replace(`/profile?tab=${t}`, { scroll: false })} className="mb-6"
        tabs={[{ id: 'photos', label: 'Photos' }, { id: 'body', label: 'Body & fit' }, { id: 'style', label: 'Style' }, { id: 'privacy', label: 'Privacy & settings' }, { id: 'account', label: 'Account' }]} />
      {isLoading || !profile ? <Skeleton className="h-96 rounded-[var(--radius-card)]" /> : (
        <AnimatePresence mode="wait">
          <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}>
            {tab === 'photos' && <PhotosTab />}
            {tab === 'body' && <BodyTab profile={profile} />}
            {tab === 'style' && <StyleTab profile={profile} />}
            {tab === 'privacy' && <PrivacyTab profile={profile} />}
            {tab === 'account' && user && <AccountTab user={user} />}
          </motion.div>
        </AnimatePresence>
      )}
    </div>
  );
}

const PHOTO_TIPS = [
  'Full body visible, head to feet',
  'Standing upright, facing the camera',
  'Good, even lighting',
  'Simple, uncluttered background',
  'Fitted clothing works best',
  'Arms slightly away from the body',
  'No heavy filters or edits',
];

function PhotosTab() {
  const { data: photos, isLoading } = usePhotos();
  const invalidate = useInvalidate();
  const qc = useQueryClient();
  const [uploading, setUploading] = useState(0);
  const [hints, setHints] = useState<string[]>([]);
  const setList = (list: PersonalPhoto[]) => { qc.setQueryData(keys.photos, list); invalidate('photos'); };
  const upload = async (files: File[]) => {
    setUploading(files.length);
    const notes: string[] = [];
    for (const f of files) {
      try {
        const r = await api.upload<{ photo: PersonalPhoto; hints: string[] }>('/api/photos', f, {});
        notes.push(...r.hints);
      } catch (err) { toast.error(`Could not add ${f.name}`, errorMessage(err)); }
      setUploading((n) => n - 1);
    }
    setHints([...new Set(notes)]);
    invalidate('photos');
  };
  const primary = async (p: PersonalPhoto) => {
    try { setList((await api.post<{ photos: PersonalPhoto[] }>(`/api/photos/${p.id}/primary`)).photos); toast.success('Preferred photo updated'); }
    catch (err) { toast.error('Could not update', errorMessage(err)); }
  };
  const [editing, setEditing] = useState<PersonalPhoto | null>(null);
  const saveEdit = async (edit: ImageEdit) => {
    if (!editing) return;
    try {
      const r = await api.post<{ photo: PersonalPhoto; hints?: string[] }>(`/api/photos/${editing.id}/edit`, edit);
      setHints(r.hints ?? []);
      invalidate('photos');
      toast.success('Photo updated');
    } catch (err) { toast.error('Could not edit photo', errorMessage(err)); throw err; }
  };
  const remove = async (p: PersonalPhoto) => {
    if (!(await confirmDialog({ title: 'Delete this photo?', description: 'It is removed from your account permanently. Try-on results made with it are kept.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    try { setList((await api.delete<{ photos: PersonalPhoto[] }>(`/api/photos/${p.id}`)).photos); toast.success('Photo deleted'); }
    catch (err) { toast.error('Could not delete', errorMessage(err)); }
  };
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_260px]">
      <Card className="space-y-5 p-6">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium"><Camera className="h-4 w-4 text-accent" /> Your try-on photos</p>
          <p className="mt-1 text-xs text-muted">Private to you. Used only when you press Generate in the fitting room.</p>
        </div>
        <Dropzone onFiles={upload} camera="person" title="Add full-body photos" hint="JPEG, PNG or WebP · at least 256 × 384 px · up to 12 photos" />
        {uploading > 0 && <Spinner label={`Uploading ${uploading}…`} />}
        {hints.length > 0 && <Notice tone="warning">{hints.join(' ')}</Notice>}
        {isLoading ? <Skeleton className="h-48" /> : !photos?.length ? (
          <p className="text-sm text-muted">No photos yet.</p>
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {photos.map((p) => (
              <motion.figure key={p.id} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="group relative">
                <Img src={p.thumbnailUrl} alt="Your photo" fit="cover" className={cn('aspect-[2/3] w-full rounded-md border-2', p.isPrimary ? 'border-ink' : 'border-transparent')} />
                {p.isPrimary && <Badge tone="dark" className="absolute top-2 left-2"><Check className="h-3 w-3" /> Preferred</Badge>}
                <div className="mt-1.5 flex gap-1">
                  {!p.isPrimary && <Button size="sm" variant="ghost" className="flex-1 !px-1.5" leftIcon={<Star className="h-3.5 w-3.5" />} onClick={() => primary(p)}>Prefer</Button>}
                  <Button size="icon-sm" variant="ghost" aria-label="Crop or rotate photo" title="Crop & rotate" className={p.isPrimary ? 'ml-auto' : ''} onClick={() => setEditing(p)}><Crop className="h-3.5 w-3.5" /></Button>
                  <Button size="icon-sm" variant="ghost" aria-label="Delete photo" onClick={() => remove(p)}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              </motion.figure>
            ))}
          </div>
        )}
      </Card>
      <ImageEditor open={!!editing} onClose={() => setEditing(null)} src={editing?.imageUrl ?? null} title="Edit try-on photo"
        description="Crop so your whole body fills the frame (head to feet), and turn the photo upright. Your uploaded original is kept."
        aspects={['2:3', '3:4', 'free']} onSave={saveEdit} />
      <Card className="h-fit p-5">
        <p className="eyebrow mb-3">For best results</p>
        <ul className="space-y-2 text-sm">{PHOTO_TIPS.map((t) => <li key={t} className="flex gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />{t}</li>)}</ul>
        <p className="mt-4 text-xs text-muted">Photos are stored on the FitMe server, never public. When you generate a try-on, the chosen photo is sent to FASHN for that one image.</p>
      </Card>
    </div>
  );
}

const MEASURES: { key: keyof BodyProfile; label: string; kind: 'length' | 'weight' }[] = [
  { key: 'heightCm', label: 'Height', kind: 'length' }, { key: 'weightKg', label: 'Weight', kind: 'weight' },
  { key: 'chestCm', label: 'Chest', kind: 'length' }, { key: 'waistCm', label: 'Waist', kind: 'length' }, { key: 'hipCm', label: 'Hip', kind: 'length' },
  { key: 'shoulderCm', label: 'Shoulder width', kind: 'length' }, { key: 'inseamCm', label: 'Inseam', kind: 'length' },
  { key: 'neckCm', label: 'Neck', kind: 'length' }, { key: 'sleeveCm', label: 'Sleeve length', kind: 'length' },
];
const toDisplay = (v: number | null | undefined, kind: 'length' | 'weight', imperial: boolean) => v == null ? '' : String(+(imperial ? (kind === 'length' ? v / 2.54 : v * 2.20462) : v).toFixed(1));
const fromDisplay = (s: string, kind: 'length' | 'weight', imperial: boolean) => { if (s.trim() === '') return null; const n = Number(s); if (Number.isNaN(n)) return undefined; return +(imperial ? (kind === 'length' ? n * 2.54 : n / 2.20462) : n).toFixed(1); };

function BodyTab({ profile }: { profile: Profile }) {
  const update = useUpdateProfile();
  const [units, setUnits] = useState<'metric' | 'imperial'>(profile.body.units ?? 'metric');
  const [build, setBuild] = useState(profile.body.build ?? '');
  const [presentation, setPresentation] = useState(profile.body.genderPresentation ?? '');
  const [fit, setFit] = useState(profile.body.preferredFit ?? '');
  const [sizes, setSizes] = useState<{ top?: string; bottom?: string; shoe?: string }>(profile.body.preferredSizes ?? {});
  const imperial = units === 'imperial';
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(MEASURES.map((m) => [m.key, toDisplay(profile.body[m.key] as number | null, m.kind, imperial)])));
  const switchUnits = (u: 'metric' | 'imperial') => {
    setVals((v) => Object.fromEntries(MEASURES.map((m) => { const cm = fromDisplay(v[m.key], m.kind, imperial); return [m.key, cm == null ? '' : toDisplay(cm, m.kind, u === 'imperial')]; })));
    setUnits(u);
  };
  const save = async () => {
    const body: Partial<BodyProfile> = {
      units, build: build || null,
      genderPresentation: (presentation || null) as BodyProfile['genderPresentation'],
      preferredFit: (fit || null) as BodyProfile['preferredFit'],
      preferredSizes: Object.fromEntries(Object.entries(sizes).map(([k, v]) => [k, (v ?? '').trim()]).filter(([, v]) => v)),
    };
    for (const m of MEASURES) {
      const v = fromDisplay(vals[m.key], m.kind, imperial);
      if (v === undefined) { toast.error(`${m.label} must be a number`); return; }
      (body as Record<string, unknown>)[m.key] = v;
    }
    try { await update.mutateAsync({ body }); toast.success('Body profile saved'); } catch (err) { toast.error('Could not save', errorMessage(err)); }
  };
  return (
    <Card className="space-y-6 p-6">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Clothing presentation" hint="Optional. Helps size and style suggestions.">{() => (
          <div className="flex flex-wrap gap-2">{GENDER_PRESENTATIONS.map((g) => <Chip key={g} active={presentation === g} onClick={() => setPresentation(presentation === g ? '' : g)} className="capitalize">{g}</Chip>)}</div>
        )}</Field>
        <Field label="Preferred fit">{() => (
          <div className="flex flex-wrap gap-2">{FIT_PREFERENCES.map((f) => <Chip key={f} active={fit === f} onClick={() => setFit(fit === f ? '' : f)} className="capitalize">{f}</Chip>)}</div>
        )}</Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {(['top', 'bottom', 'shoe'] as const).map((k) => (
          <Field key={k} label={`Usual ${k} size`} hint={k === 'shoe' ? 'e.g. 42 or UK 8' : k === 'bottom' ? 'e.g. M or 32' : 'XS–XXL or a brand size'}>
            {(id) => (
              <>
                <Input id={id} list={k === 'shoe' ? undefined : 'fitme-sizes'} value={sizes[k] ?? ''} maxLength={12} placeholder="—" onChange={(e) => setSizes((x) => ({ ...x, [k]: e.target.value }))} />
              </>
            )}
          </Field>
        ))}
        <datalist id="fitme-sizes">{SIZES.map((z) => <option key={z} value={z} />)}<option value="custom" /></datalist>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
        <p className="flex items-center gap-2 text-sm font-medium"><Ruler className="h-4 w-4 text-accent" /> Measurements</p>
        <Tabs value={units} onChange={switchUnits} tabs={[{ id: 'metric', label: 'cm / kg' }, { id: 'imperial', label: 'in / lb' }]} ariaLabel="Units" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {MEASURES.map((m) => (
          <Field key={m.key} label={`${m.label} (${m.kind === 'weight' ? (imperial ? 'lb' : 'kg') : imperial ? 'in' : 'cm'})`}>
            {(id) => <Input id={id} inputMode="decimal" placeholder="—" value={vals[m.key]} onChange={(e) => setVals((v) => ({ ...v, [m.key]: e.target.value }))} />}
          </Field>
        ))}
      </div>
      <Field label="Body build">{() => (
        <div className="flex flex-wrap gap-2">{BUILDS.map((b) => <Chip key={b} active={build === b} onClick={() => setBuild(build === b ? '' : b)} className="capitalize">{b}</Chip>)}</div>
      )}</Field>
      <Notice>Everything here is optional — enter only what you know. Measurements make fit estimates more precise; without them FitMe compares sizes and labels the result approximate. Sizes differ between brands, so estimates are never guaranteed. FitMe does not guess your measurements from photos.</Notice>
      <div className="flex justify-end"><Button loading={update.isPending} leftIcon={<Save className="h-4 w-4" />} onClick={save}>Save body profile</Button></div>
    </Card>
  );
}

function StyleTab({ profile }: { profile: Profile }) {
  const update = useUpdateProfile();
  const [s, setS] = useState<StyleProfile>({ preferredStyles: [], preferredColors: [], avoidedColors: [], preferredBrands: [], preferredFit: null, preferredOccasions: [], sizes: {}, ...profile.style });
  const [brand, setBrand] = useState('');
  const toggle = (k: 'preferredColors' | 'avoidedColors', c: string) => setS((x) => {
    const other = k === 'preferredColors' ? 'avoidedColors' : 'preferredColors';
    const on = x[k]!.includes(c);
    return { ...x, [k]: on ? x[k]!.filter((y) => y !== c) : [...x[k]!, c], [other]: x[other]!.filter((y) => y !== c) };
  });
  const save = async () => { try { await update.mutateAsync({ style: s }); toast.success('Style preferences saved', 'Recommendations now reflect them.'); } catch (err) { toast.error('Could not save', errorMessage(err)); } };
  return (
    <Card className="space-y-7 p-6">
      <Field label="Styles you like">{() => <div className="flex flex-wrap gap-2">{STYLE_TAGS.map((t) => <Chip key={t} active={s.preferredStyles!.includes(t)} onClick={() => setS((x) => ({ ...x, preferredStyles: x.preferredStyles!.includes(t) ? x.preferredStyles!.filter((y) => y !== t) : [...x.preferredStyles!, t] }))}>{t}</Chip>)}</div>}</Field>
      {(['preferredColors', 'avoidedColors'] as const).map((k) => (
        <Field key={k} label={k === 'preferredColors' ? 'Colours you love' : 'Colours you avoid'}>{() => (
          <div className="flex flex-wrap gap-2">{COLORS.map((c) => {
            const on = s[k]!.includes(c.id);
            return <motion.button key={c.id} whileTap={{ scale: 0.9 }} type="button" title={c.label} aria-label={c.label} aria-pressed={on} onClick={() => toggle(k, c.id)}
              className={cn('relative h-8 w-8 rounded-full ring-1 ring-black/10', on && 'ring-2 ring-ink ring-offset-2 ring-offset-card')} style={{ background: c.hex }}>
              {on && k === 'avoidedColors' && <span className="absolute inset-0 flex items-center justify-center text-sm font-bold text-danger">×</span>}
            </motion.button>;
          })}</div>
        )}</Field>
      ))}
      <Field label="Favourite brands">{(id) => (
        <div>
          <Input id={id} placeholder="Type a brand and press Enter" value={brand} onChange={(e) => setBrand(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && brand.trim()) { e.preventDefault(); setS((x) => ({ ...x, preferredBrands: [...new Set([...x.preferredBrands!, brand.trim()])] })); setBrand(''); } }} />
          <div className="mt-2 flex flex-wrap gap-1.5">{s.preferredBrands!.map((b) => <button key={b} onClick={() => setS((x) => ({ ...x, preferredBrands: x.preferredBrands!.filter((y) => y !== b) }))} className="rounded-md bg-surface px-3 py-1 text-xs">{b} ×</button>)}</div>
        </div>
      )}</Field>
      <Field label="Occasions you dress for most">{() => <ChipMulti options={OCCASIONS} value={(s.preferredOccasions ?? []) as (typeof OCCASIONS)[number][]} onChange={(v) => setS((x) => ({ ...x, preferredOccasions: v }))} />}</Field>
      <div className="flex justify-end"><Button loading={update.isPending} leftIcon={<Save className="h-4 w-4" />} onClick={save}>Save preferences</Button></div>
    </Card>
  );
}

function PrivacyTab({ profile }: { profile: Profile }) {
  const update = useUpdateProfile();
  const set = async (patch: Partial<Profile['settings']>, msg: string) => { try { await update.mutateAsync({ settings: patch }); toast.success(msg); } catch (err) { toast.error('Could not update', errorMessage(err)); } };
  const st = profile.settings;
  return (
    <div className="space-y-5">
      <Card className="divide-y divide-line px-6">
        <div className="py-4"><p className="flex items-center gap-2 text-sm font-medium"><ShieldCheck className="h-4 w-4 text-accent" /> External processing</p></div>
        <Switch checked={st.externalProcessingConsent} onChange={(v) => set({ externalProcessingConsent: v }, v ? 'Background removal enabled' : 'Background removal disabled')}
          label="Background removal with Photoroom" description="When on, garment photos you upload are sent to Photoroom (photoroom.com) to remove the background. Originals are always kept in your private storage." />
        <Switch checked={st.tryOnConsent} onChange={(v) => set({ tryOnConsent: v }, v ? 'Try-on processing allowed' : 'Try-on processing disabled')}
          label="Virtual try-on with FASHN" description="When you press Generate, your selected photo and the chosen garment images are sent to FASHN (fashn.ai) to create the try-on image. Nothing is sent otherwise. Off by default." />
      </Card>
      <Card className="divide-y divide-line px-6">
        <div className="py-4"><p className="text-sm font-medium">Appearance</p></div>
        <div className="flex items-center justify-between gap-4 py-3">
          <span className="text-sm">Theme</span>
          <Tabs value={st.theme} onChange={(v) => set({ theme: v }, 'Theme updated')} tabs={[{ id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }, { id: 'system', label: 'System' }]} ariaLabel="Theme" />
        </div>
        <Switch checked={st.reducedMotion} onChange={(v) => set({ reducedMotion: v }, v ? 'Reduced motion on' : 'Animations on')} label="Reduce motion" description="Turns off movement animations everywhere in FitMe (your system setting is respected automatically)." />
      </Card>
    </div>
  );
}

function AccountTab({ user }: { user: User }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [first, setFirst] = useState(user.firstName);
  const [last, setLast] = useState(user.lastName);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const saveName = async () => {
    setSaving(true);
    try { const r = await api.patch<{ user: User }>('/api/auth/me', { firstName: first, lastName: last }); qc.setQueryData(keys.me, r.user); toast.success('Name updated'); } catch (err) { toast.error('Could not update', errorMessage(err)); }
    setSaving(false);
  };
  const signOut = async () => { await api.post('/api/auth/logout'); useStudio.getState().clear(); qc.clear(); router.replace('/sign-in'); router.refresh(); };
  const deleteAccount = async () => {
    if (!(await confirmDialog({ title: 'Delete your account permanently?', description: 'All garments, photos, outfits, schedules and preferences are deleted. This cannot be undone.', confirmLabel: 'Delete everything', tone: 'danger' }))) return;
    try { await api.delete('/api/auth/account', { password }); useStudio.getState().clear(); qc.clear(); router.replace('/sign-up'); router.refresh(); } catch (err) { toast.error('Could not delete account', errorMessage(err)); }
  };
  return (
    <div className="space-y-5">
      <Card className="space-y-4 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name">{(id) => <Input id={id} value={first} onChange={(e) => setFirst(e.target.value)} />}</Field>
          <Field label="Last name">{(id) => <Input id={id} value={last} onChange={(e) => setLast(e.target.value)} />}</Field>
        </div>
        <Field label="Email">{(id) => <Input id={id} value={user.email} disabled />}</Field>
        <div className="flex justify-between gap-2">
          <Button variant="outline" leftIcon={<LogOut className="h-4 w-4" />} onClick={signOut}>Sign out</Button>
          <Button loading={saving} disabled={!first.trim()} onClick={saveName}>Save</Button>
        </div>
      </Card>
      <Card className="border-danger/30 p-6">
        <p className="text-sm font-medium text-danger">Delete account</p>
        <p className="mt-1 text-xs text-muted">Permanently removes your account and every photo stored for it.</p>
        <Button className="mt-4" variant="outline" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleting(true)}>Delete account…</Button>
      </Card>
      <Modal open={deleting} onClose={() => setDeleting(false)} size="sm" title="Confirm with your password"
        footer={<><Button variant="ghost" onClick={() => setDeleting(false)}>Cancel</Button><Button variant="danger" disabled={!password} onClick={deleteAccount}>Continue</Button></>}>
        <Field label="Password">{(id) => <Input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
      </Modal>
    </div>
  );
}
