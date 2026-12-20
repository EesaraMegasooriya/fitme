'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import { format, parseISO } from 'date-fns';
import { ArrowRight, CalendarDays, Camera, Heart, ImageIcon, Layers, Plus, Scan, Shirt, Sparkles, Wand2 } from 'lucide-react';
import { useDashboard, useMe, useProducts, useWardrobe } from '@/hooks/queries';
import { fromItem, garmentIndex, resolveRefs } from '@/lib/garments';
import { fadeUp, stagger } from '@/lib/motion';
import { titleCase } from '@/lib/utils';
import { useStudio } from '@/stores/studio';
import { useUI } from '@/stores/ui';
import { Badge, Button, Card, EmptyState, ErrorState, Img, SectionHeader, Skeleton } from '@/components/ui';
import { AnimatedNumber } from '@/components/motion';
import { GarmentVisual, OutfitCollage, ScoreRing } from '@/components/fashion';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function DashboardView() {
  const router = useRouter();
  const { data: me } = useMe();
  const { data, isLoading, error, refetch } = useDashboard();
  const { data: items } = useWardrobe();
  const { data: products } = useProducts();
  const index = useMemo(() => garmentIndex(items, products), [items, products]);
  const setUploadOpen = useUI((s) => s.setUploadOpen);

  if (error) return <ErrorState description="Could not load your dashboard." onRetry={() => refetch()} />;
  if (isLoading || !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-28 w-2/3" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28" />)}</div>
        <Skeleton className="h-72" />
      </div>
    );
  }

  const { stats } = data;
  const empty = stats.wardrobe === 0;
  const tiles = [
    { label: 'Pieces in wardrobe', value: stats.wardrobe, icon: Shirt, href: '/wardrobe' },
    { label: 'Saved outfits', value: stats.outfits, icon: Layers, href: '/saved-outfits' },
    { label: 'Try-ons', value: stats.tryOns, icon: Scan, href: '/try-on' },
    { label: 'On your wishlist', value: stats.wishlist, icon: Sparkles, href: '/wishlist' },
  ];

  return (
    <div className="space-y-12">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow mb-2">{format(new Date(), 'EEEE, d MMMM')}</p>
          <h1 className="font-display text-4xl leading-[1.05] sm:text-5xl">{greeting()}{me?.firstName ? `, ${me.firstName}` : ''}</h1>
          <p className="mt-2 max-w-xl text-ink-soft">{empty ? 'Start by photographing a few garments — FitMe will cut them out and help you style them.' : 'Here’s what’s happening in your wardrobe.'}</p>
        </div>
        <div className="flex gap-2">
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setUploadOpen(true)}>Add garments</Button>
          <Button variant="outline" leftIcon={<Sparkles className="h-4 w-4" />} onClick={() => { useStudio.getState().clear(); router.push('/outfit-studio?new=1'); }}>New outfit</Button>
        </div>
      </header>

      <motion.div variants={stagger(0.06)} initial="hidden" animate="show" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {tiles.map((t) => (
          <motion.div key={t.label} variants={fadeUp}>
            <Link href={t.href} className="group block">
              <Card className="p-5 transition-shadow group-hover:shadow-[var(--shadow-lift)]">
                <t.icon className="mb-4 h-5 w-5 text-muted transition-colors group-hover:text-ink" />
                <AnimatedNumber value={t.value} className="font-display text-4xl" />
                <p className="mt-1 text-xs text-muted">{t.label}</p>
              </Card>
            </Link>
          </motion.div>
        ))}
      </motion.div>

      {stats.processing > 0 && (
        <Card className="flex items-center gap-3 p-4 text-sm">
          <span className="relative flex h-2.5 w-2.5"><span className="absolute inset-0 animate-ping rounded-full bg-accent opacity-60" /><span className="relative h-2.5 w-2.5 rounded-full bg-accent" /></span>
          Removing the background from {stats.processing} {stats.processing === 1 ? 'photo' : 'photos'}…
          <Link href="/wardrobe" className="ml-auto font-medium underline underline-offset-4">View</Link>
        </Card>
      )}

      <section className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
        <Card className="overflow-hidden p-0">
          {data.primaryPhoto ? (
            <Link href="/outfit-studio" className="group block">
              <Img src={data.primaryPhoto.thumbnailUrl} alt="Your try-on photo" fit="cover" className="aspect-[3/4] w-full bg-studio transition-transform duration-500 group-hover:scale-[1.02]" />
              <p className="flex items-center justify-between px-4 py-3 text-sm font-medium">Fitting room <ArrowRight className="h-4 w-4" /></p>
            </Link>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <Camera className="h-6 w-6 text-muted" />
              <p className="text-sm font-medium">Add your photo</p>
              <p className="text-xs text-muted">Try outfits on yourself, not a model.</p>
              <Link href="/profile?tab=photos"><Button size="sm" variant="outline">Add photo</Button></Link>
            </div>
          )}
        </Card>
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div><p className="eyebrow">Virtual try-on</p><p className="font-display text-2xl">Recent try-ons</p></div>
            <Link href="/try-on" className="flex items-center gap-1 text-sm font-medium">History <ArrowRight className="h-4 w-4" /></Link>
          </div>
          {data.recentTryOns.length === 0 ? (
            <p className="text-sm text-muted">No try-ons yet. Choose garments in the <Link href="/outfit-studio" className="underline underline-offset-4">fitting room</Link> and press Generate — try-ons are only created when you ask.</p>
          ) : (
            <div className="scrollbar-none flex gap-3 overflow-x-auto">
              {data.recentTryOns.map((g) => (
                <Link key={g.id} href="/try-on" className="w-24 shrink-0">
                  {g.resultUrl ? <Img src={g.resultUrl} alt="Try-on" fit="cover" className="aspect-[2/3] w-full rounded-md bg-studio" />
                    : <span className="flex aspect-[2/3] w-full items-center justify-center rounded-md bg-surface text-[11px] text-muted">{g.status === 'FAILED' ? 'Failed' : g.status === 'COMPLETED' ? <ImageIcon className="h-4 w-4" /> : g.phaseLabel}</span>}
                  <p className="mt-1 truncate text-[11px] text-muted">{g.items.map((i) => i.name).join(', ')}</p>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </section>

      {empty ? (
        <EmptyState icon={<Shirt className="h-6 w-6" />} title="Your wardrobe is empty"
          description="Add photos of your clothes. With your permission, backgrounds are removed automatically so pieces can be arranged into flat-lay outfits."
          action={<Button onClick={() => setUploadOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>Add your first garment</Button>} />
      ) : (
        <section>
          <SectionHeader eyebrow="Recently added" title="New in your wardrobe" action={<Link href="/wardrobe" className="flex items-center gap-1 text-sm font-medium">All pieces <ArrowRight className="h-4 w-4" /></Link>} />
          <div className="scrollbar-none -mx-1 flex gap-4 overflow-x-auto px-1 pb-2">
            {data.recentItems.map((it) => {
              const g = fromItem(it);
              return (
                <Link key={it.id} href={`/wardrobe/${it.id}`} className="group w-40 shrink-0 sm:w-44">
                  <GarmentVisual garment={g} className="aspect-[4/5] rounded-2xl transition-transform duration-300 group-hover:-translate-y-1" />
                  <p className="mt-2 truncate text-sm">{it.name}</p>
                  <p className="text-xs text-muted">{titleCase(it.subcategory.replace(/-/g, ' '))}</p>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section>
          <SectionHeader eyebrow="Today’s ideas" title="Suggested outfits" action={<Link href="/ai-stylist" className="flex items-center gap-1 text-sm font-medium">AI Stylist <ArrowRight className="h-4 w-4" /></Link>} />
          {data.recommendations.length === 0 ? (
            <EmptyState icon={<Wand2 className="h-6 w-6" />} title="No suggestions yet" description="Add at least a top, a bottom and a pair of shoes and the stylist will start combining them." />
          ) : (
            <div className="grid gap-4 sm:grid-cols-3">
              {data.recommendations.map((r) => {
                const gs = resolveRefs(r.items, index);
                return (
                  <button key={r.id} onClick={() => { useStudio.getState().loadDraft(r.items, { name: r.title, occasion: r.occasion, season: r.season }, (k) => index.get(k)?.slot); router.push('/outfit-studio'); }}
                    className="group text-left">
                    <Card className="overflow-hidden transition-shadow group-hover:shadow-[var(--shadow-lift)]">
                      <OutfitCollage garments={gs} className="aspect-square w-full" />
                      <div className="flex items-center gap-3 p-4">
                        <ScoreRing score={r.score} size={40} />
                        <div className="min-w-0"><p className="truncate font-display text-lg leading-tight">{r.title}</p><p className="text-xs text-muted">Open in studio</p></div>
                      </div>
                    </Card>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section>
          <SectionHeader eyebrow="Planned" title="Coming up" action={<Link href="/calendar" className="flex items-center gap-1 text-sm font-medium">Calendar <ArrowRight className="h-4 w-4" /></Link>} />
          <Card className="divide-y divide-line">
            {data.upcoming.length === 0 ? (
              <div className="p-6 text-sm text-muted"><CalendarDays className="mb-3 h-5 w-5" />Nothing scheduled. Plan outfits from <Link href="/saved-outfits" className="underline underline-offset-4">Saved Outfits</Link>.</div>
            ) : data.upcoming.map((u) => (
              <Link key={u.id} href={`/outfit-studio?outfit=${u.outfitId}`} className="flex items-center gap-4 p-4 hover:bg-surface/60">
                <div className="w-12 text-center"><p className="text-[11px] uppercase tracking-wider text-muted">{format(parseISO(u.date), 'MMM')}</p><p className="font-display text-2xl leading-none">{format(parseISO(u.date), 'd')}</p></div>
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{u.outfitName}</p><p className="truncate text-xs text-muted">{titleCase(u.type)}{u.note ? ` · ${u.note}` : ''}</p></div>
              </Link>
            ))}
          </Card>

          {data.favoriteOutfits.length > 0 && (
            <>
              <SectionHeader className="mt-10" eyebrow="Favourites" title="Outfits you love" />
              <div className="grid grid-cols-2 gap-3">
                {data.favoriteOutfits.map((o) => (
                  <Link key={o.id} href={`/outfit-studio?outfit=${o.id}`} className="group">
                    {o.tryOnUrl ? <Img src={o.tryOnUrl} alt={o.name} fit="cover" className="aspect-square rounded-2xl bg-studio" /> : <OutfitCollage garments={resolveRefs(o.items, index)} previewUrl={o.previewUrl} className="aspect-square rounded-2xl" />}
                    <p className="mt-1.5 flex items-center gap-1 truncate text-sm"><Heart className="h-3 w-3 fill-danger text-danger" />{o.name}</p>
                  </Link>
                ))}
              </div>
            </>
          )}

          {data.recentOutfits.length > 0 && (
            <>
              <SectionHeader className="mt-10" eyebrow="Lately" title="Recent outfits" />
              <div className="grid grid-cols-2 gap-3">
                {data.recentOutfits.slice(0, 4).map((o) => (
                  <Link key={o.id} href={`/outfit-studio?outfit=${o.id}`} className="group">
                    <OutfitCollage garments={resolveRefs(o.items, index)} previewUrl={o.previewUrl} className="aspect-square rounded-2xl" />
                    <p className="mt-1.5 truncate text-sm">{o.name}</p>
                  </Link>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      <section className="flex flex-wrap items-center gap-3 border-t border-line pt-6 text-xs text-muted">
        <span>Services:</span>
        <Badge tone={data.services.backgroundRemoval ? 'success' : 'warning'}>Background removal {data.services.backgroundRemoval ? 'active' : 'not configured'}</Badge>
        <Link href="/try-on"><Badge tone={data.services.tryOn ? 'success' : 'outline'}><Scan className="h-3 w-3" />Virtual try-on {data.services.tryOn ? 'active' : 'not activated'}</Badge></Link>
      </section>
    </div>
  );
}
