'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { Info, MessageSquareText, RefreshCw, Save, Send, Sparkles, Wand2, X } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useInsights, useInvalidate, useProducts, useRecommendations, useWardrobe } from '@/hooks/queries';
import { garmentIndex, resolveRefs, subLabel } from '@/lib/garments';
import { COLOR_MAP, OCCASIONS, SEASONS } from '@/lib/taxonomy';
import { cn, titleCase } from '@/lib/utils';
import { fadeUp, stagger } from '@/lib/motion';
import { useStudio } from '@/stores/studio';
import { toast } from '@/stores/ui';
import { Badge, Button, Card, Chip, EmptyState, Input, Notice, PageHeader, SectionHeader, Select, Skeleton, Switch } from '@/components/ui';
import { ColorDot, GarmentVisual, OutfitCollage, OwnershipBadge, ScoreRing } from '@/components/fashion';
import type { Outfit, Recommendation } from '@/types/api';

export function StylistView() {
  const router = useRouter();
  const invalidate = useInvalidate();
  const [occasion, setOccasion] = useState('casual');
  const [season, setSeason] = useState('current');
  const [includeShopping, setIncludeShopping] = useState(false);
  const { data: items } = useWardrobe();
  const { data: products } = useProducts();
  const index = useMemo(() => garmentIndex(items, products), [items, products]);
  const { data, isLoading, isFetching, refetch } = useRecommendations({ occasion, season: season === 'current' ? '' : season, includeShopping, limit: 6 });
  const { data: insights } = useInsights();
  const [text, setText] = useState('');
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState<null | { text: string; understood: string[]; notes: string[]; recommendations: Recommendation[] }>(null);
  const recs = asked?.recommendations ?? data?.recommendations ?? [];
  const [saving, setSaving] = useState<string | null>(null);

  const ask = async (q = text) => {
    const t = q.trim();
    if (t.length < 3) return;
    setAsking(true);
    try {
      const r = await api.post<{ understood: string[]; notes: string[]; recommendations: Recommendation[] }>('/api/stylist/request', { text: t });
      setAsked({ text: t, ...r });
    } catch (err) { toast.error('The stylist couldn’t answer', errorMessage(err)); }
    setAsking(false);
  };
  const EXAMPLES = ['Three office outfits with my jeans', 'What matches my white sneakers?', 'A smart casual dinner look', 'Weekend outfits for summer'];

  const openInStudio = (r: Recommendation) => {
    useStudio.getState().loadDraft(r.items, { name: r.title, occasion: r.occasion, season: r.season }, (k) => index.get(k)?.slot);
    router.push('/outfit-studio');
  };
  const save = async (r: Recommendation) => {
    setSaving(r.id);
    try {
      const draft = useStudio.getState();
      draft.loadDraft(r.items, { name: r.title, occasion: r.occasion, season: r.season }, (k) => index.get(k)?.slot);
      const { layout } = useStudio.getState();
      const { outfit } = await api.post<{ outfit: Outfit }>('/api/outfits', { name: r.title, occasion: r.occasion, season: r.season, items: r.items, layout, tags: ['stylist'] });
      useStudio.getState().clear();
      invalidate('outfits');
      toast.success('Saved to your outfits', outfit.name, { label: 'Open', onClick: () => router.push(`/outfit-studio?outfit=${outfit.id}`) });
    } catch (err) { toast.error('Could not save', errorMessage(err)); }
    setSaving(null);
  };

  return (
    <div>
      <PageHeader eyebrow="AI Stylist" title="Outfit ideas from your wardrobe"
        description="Ask in your own words or pick an occasion. Ideas combine colour harmony, formality, season, your preferences and what you’ve worn recently — using only garments you actually have. Pieces you don’t own are always marked." />

      <Card className="mb-4 p-4 sm:p-5">
        <form onSubmit={(e) => { e.preventDefault(); ask(); }} className="flex gap-2">
          <div className="flex-1"><Input leading={<MessageSquareText className="h-4 w-4" />} placeholder="Ask the stylist, e.g. “Create two office outfits using my blue jeans”" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} aria-label="Ask the stylist" /></div>
          <Button type="submit" loading={asking} disabled={text.trim().length < 3} leftIcon={<Send className="h-4 w-4" />}>Ask</Button>
        </form>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {EXAMPLES.map((x) => <button key={x} onClick={() => { setText(x); ask(x); }} className="rounded-md bg-surface px-2.5 py-1 text-xs text-ink-soft hover:bg-surface-2">{x}</button>)}
        </div>
        {asked && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-xs text-muted">
            <span className="font-medium text-ink-soft">“{asked.text}”</span>
            {asked.understood.map((u) => <Badge key={u} tone="outline">{u}</Badge>)}
            {asked.notes.map((n) => <span key={n} className="text-warning">{n}</span>)}
            <button onClick={() => setAsked(null)} className="ml-auto inline-flex items-center gap-1 hover:text-ink"><X className="h-3 w-3" /> Clear</button>
          </div>
        )}
      </Card>

      <Card className={cn('mb-8 p-4 sm:p-5', asked && 'opacity-60')}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="scrollbar-none flex flex-1 gap-2 overflow-x-auto">
            {OCCASIONS.map((o) => <Chip key={o} active={!asked && occasion === o} onClick={() => { setAsked(null); setOccasion(o); }} className="capitalize">{o}</Chip>)}
          </div>
          <div className="w-40"><Select aria-label="Season" value={season} onChange={(e) => setSeason(e.target.value)} options={[{ value: 'current', label: 'This season' }, { value: 'any', label: 'Any season' }, ...SEASONS.map((s) => ({ value: s, label: titleCase(s) }))]} /></div>
          <Button variant="ghost" size="icon" aria-label="Refresh" onClick={() => refetch()}><RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} /></Button>
        </div>
        <div className="mt-2 max-w-md"><Switch checked={includeShopping} onChange={setIncludeShopping} label="Include wishlist & shopping finds" description="Mix in pieces you don’t own yet — they’re clearly marked." /></div>
      </Card>

      {asking || (isLoading && !asked) ? (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-[420px] rounded-[var(--radius-card)]" />)}</div>
      ) : !recs.length ? (
        <EmptyState icon={<Wand2 className="h-6 w-6" />} title="Not enough to style yet"
          description={(items?.length ?? 0) === 0 ? 'Add some garments — at least a top and a bottom — and the stylist will start combining them.' : `No ${occasion} combinations for ${data?.season ?? 'this season'} yet. Try “Any season”, another occasion, or tag your garments with seasons and occasions.`}
          action={<Link href="/wardrobe"><Button variant="outline">Go to wardrobe</Button></Link>} />
      ) : (
        <motion.div key={asked ? `ask:${asked.text}` : occasion + season + includeShopping} variants={stagger(0.06)} initial="hidden" animate="show" className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {recs.map((r) => {
            const gs = resolveRefs(r.items, index);
            return (
              <motion.div key={r.id} variants={fadeUp}>
                <Card className="group flex h-full flex-col overflow-hidden">
                  <OutfitCollage garments={gs} className="aspect-[4/3] w-full" />
                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex items-start gap-3">
                      <ScoreRing score={r.score} />
                      <div className="min-w-0">
                        <h3 className="font-display text-2xl leading-tight">{r.title}</h3>
                        <div className="mt-1 flex flex-wrap gap-1"><Badge>{titleCase(r.occasion)}</Badge>{r.season && <Badge tone="outline">{titleCase(r.season)}</Badge>}{r.matchesSavedOutfit && <Badge tone="accent">Already saved</Badge>}</div>
                      </div>
                    </div>
                    <ul className="mt-4 space-y-1.5 text-[13px] text-ink-soft">
                      {r.reasons.map((x) => <li key={x} className="flex gap-2"><span className="text-success">✓</span>{x}</li>)}
                      {r.warnings.map((x) => <li key={x} className="flex gap-2"><span className="text-warning">!</span>{x}</li>)}
                    </ul>
                    <ul className="mt-4 space-y-1 border-t border-line pt-3 text-xs text-muted">
                      {gs.map((g) => <li key={g.key} className="flex items-center gap-2"><ColorDot color={g.color} className="h-2.5 w-2.5" /><span className="truncate">{g.name}</span>{g.ownership !== 'OWNED' && <OwnershipBadge ownership={g.ownership} className="ml-auto !text-[10px]" />}</li>)}
                    </ul>
                    <div className="mt-auto flex gap-2 pt-5">
                      <Button size="sm" className="flex-1" leftIcon={<Sparkles className="h-3.5 w-3.5" />} onClick={() => openInStudio(r)}>Open in studio</Button>
                      <Button size="sm" variant="outline" leftIcon={<Save className="h-3.5 w-3.5" />} loading={saving === r.id} disabled={!!r.matchesSavedOutfit} onClick={() => save(r)}>Save</Button>
                    </div>
                  </div>
                </Card>
              </motion.div>
            );
          })}
        </motion.div>
      )}

      <AnimatePresence>
        {insights && (items?.length ?? 0) > 0 && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-14 grid gap-6 lg:grid-cols-3">
            <Card className="p-6">
              <SectionHeader eyebrow="Palette" title="Your colours" />
              <ul className="space-y-3">
                {insights.palette.slice(0, 6).map((p) => (
                  <li key={p.color} className="flex items-center gap-3 text-sm">
                    <ColorDot color={p.color} className="h-6 w-6" />
                    <span className="w-24">{COLOR_MAP[p.color]?.label ?? p.color} <span className="text-faint">· {p.count}</span></span>
                    <span className="flex gap-1" title="Pairs well with">{p.pairsWith.map((c) => <ColorDot key={c} color={c} className="h-3.5 w-3.5" />)}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card className="p-6">
              <SectionHeader eyebrow="Versatility" title="Hardest-working pieces" />
              <ul className="space-y-3">
                {insights.versatility.map((v) => {
                  const g = index.get(`${v.kind}:${v.id}`);
                  if (!g) return null;
                  return (
                    <li key={g.key}><Link href={`/wardrobe/${g.id}`} className="flex items-center gap-3 rounded-xl p-1 hover:bg-surface">
                      <GarmentVisual garment={g} className="h-12 w-12 rounded-lg" padded={false} />
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm">{g.name}</span><span className="text-xs text-muted">{subLabel(g.subcategory)} · pairs with {v.partners}</span></span>
                    </Link></li>
                  );
                })}
              </ul>
            </Card>
            <Card className="p-6">
              <SectionHeader eyebrow="Gaps" title="What would add the most" />
              {insights.gaps.length === 0 ? <p className="text-sm text-muted">Your wardrobe covers the essentials.</p> : (
                <ul className="space-y-4">{insights.gaps.map((g) => <li key={g.title}><p className="text-sm font-medium">{g.title}</p><p className="text-xs text-muted">{g.detail}</p></li>)}</ul>
              )}
              <Link href="/shopping" className="mt-5 inline-block text-sm font-medium underline underline-offset-4">Browse shopping</Link>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>
      <Notice icon={<Info className="h-4 w-4" />} className="mt-10">The stylist is a transparent rules-based engine (no paid AI service). Scores are guidance, not predictions; set preferred and avoided colours in your <Link href="/profile?tab=style" className="underline underline-offset-4">style profile</Link> to personalise them.</Notice>
    </div>
  );
}
