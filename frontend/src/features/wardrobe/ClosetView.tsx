'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, LayoutGroup, motion, type Transition } from 'motion/react';
import { ArrowUpRight, CalendarCheck, ChevronDown, DoorClosed, DoorOpen, Heart, Sparkles, X } from 'lucide-react';
import { COLORS } from '@/lib/taxonomy';
import { subLabel } from '@/lib/garments';
import { cn, titleCase } from '@/lib/utils';
import { Badge, Button, Portal } from '@/components/ui';
import { useOverlay } from '@/components/ui/useOverlay';
import { ColorDot } from '@/components/fashion';
import type { WardrobeItem } from '@/types/api';
import { useItemActions } from './useItemActions';

/* Where each kind of garment lives in the closet. */
const FOLDED_TOPS = new Set(['hoodie', 'sweatshirt', 'sweater']);
type Zone = 'hanging' | 'knitwear' | 'bottoms' | 'shoes' | 'accessories';
const zoneOf = (i: WardrobeItem): Zone =>
  i.category === 'footwear' ? 'shoes'
  : i.category === 'accessories' ? 'accessories'
  : i.category === 'bottoms' ? 'bottoms'
  : FOLDED_TOPS.has(i.subcategory) ? 'knitwear' : 'hanging';

// Real closets are hung by colour: light → dark, warm → cool.
const COLOR_ORDER = Object.fromEntries(COLORS.map((c, idx) => [c.id, idx]));
const byColour = (a: WardrobeItem, b: WardrobeItem) => (COLOR_ORDER[a.primaryColor] ?? 99) - (COLOR_ORDER[b.primaryColor] ?? 99);

const pop: Transition = { type: 'spring', stiffness: 300, damping: 30, mass: 0.9 };
const door: Transition = { type: 'spring', stiffness: 70, damping: 16, mass: 1.1 };

const img = (i: WardrobeItem) => i.images.cutout ?? i.images.original ?? i.images.thumbnail;

export function ClosetView({ items }: { items: WardrobeItem[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [doorsOpen, setDoorsOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);

  const zones = useMemo(() => {
    const z: Record<Zone, WardrobeItem[]> = { hanging: [], knitwear: [], bottoms: [], shoes: [], accessories: [] };
    items.forEach((i) => z[zoneOf(i)].push(i));
    (Object.keys(z) as Zone[]).forEach((k) => z[k].sort(byColour));
    return z;
  }, [items]);
  const opened = items.find((i) => i.id === openId) ?? null;
  const pick = (i: WardrobeItem) => setOpenId(i.id);

  return (
    <LayoutGroup>
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted">Tap any piece to take it out. Hung by colour.</p>
          <Button size="sm" variant="ghost" leftIcon={doorsOpen ? <DoorClosed className="h-4 w-4" /> : <DoorOpen className="h-4 w-4" />} onClick={() => setDoorsOpen((o) => !o)}>
            {doorsOpen ? 'Close doors' : 'Open doors'}
          </Button>
        </div>

        {/* Cabinet */}
        <div className="closet-wood relative rounded-lg p-2.5 shadow-[0_30px_60px_-30px_rgba(11,23,40,0.55)] sm:p-3.5 [perspective:2200px]">
          <div className="relative overflow-hidden rounded-[4px]">
            <div className="closet-interior grid gap-2.5 p-2.5 sm:gap-3 sm:p-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              {/* Hanging bay */}
              <Bay className="min-h-[400px] sm:min-h-[440px]">
                <div className="flex items-center justify-between pr-3"><p className="closet-label">Hanging · {zones.hanging.length}</p><p className="pt-2.5 text-[10px] text-[#9a8670]">{zones.hanging.length > 1 ? 'Hover or tap to turn a piece round' : ''}</p></div>
                <Rail />
                {zones.hanging.length ? (
                  <div className="closet-scroll -mx-1 flex overflow-x-auto overflow-y-hidden px-4 pt-[22px] pb-3 -mt-1" onPointerLeave={(e) => { if (e.pointerType === 'mouse') setActiveId(null); }}>
                    {zones.hanging.map((i, idx) => <Hanging key={i.id} item={i} index={idx} hidden={openId === i.id} active={activeId === i.id} onActivate={setActiveId} onPick={pick} />)}
                  </div>
                ) : <EmptyZone label="Shirts, tees and jackets will hang here" />}
              </Bay>

              {/* Shelves */}
              <div className="grid gap-2.5 sm:gap-3">
                <Shelf title="Knitwear & hoodies" items={zones.knitwear} openId={openId} onPick={pick} empty="Sweaters and hoodies are folded here" />
                <Shelf title="Trousers & shorts" items={zones.bottoms} openId={openId} onPick={pick} empty="Jeans, chinos and shorts go here" />
              </div>

              {/* Shoe shelf */}
              <Bay className="lg:col-span-2">
                <p className="closet-label">Shoes</p>
                {zones.shoes.length ? (
                  <div className="closet-scroll flex items-end overflow-x-auto px-3 pt-3 pb-1">
                    {zones.shoes.map((i, idx) => <Placed key={i.id} item={i} index={idx} hidden={openId === i.id} onPick={pick} className="-mr-16 h-32 w-40 last:mr-0 sm:-mr-14 sm:h-28 sm:w-36" />)}
                  </div>
                ) : <EmptyZone label="Your shoes line up here" small />}
                <div className="closet-shelf-edge" />
              </Bay>

              {/* Accessories drawer */}
              <div className="lg:col-span-2">
                <button type="button" onClick={() => setDrawerOpen((o) => !o)} aria-expanded={drawerOpen}
                  className="closet-wood-soft relative z-10 flex h-14 w-full items-center justify-center gap-3 rounded-[3px] text-sm font-medium text-[#3b2a1c] shadow-[inset_0_-2px_0_rgba(0,0,0,0.12)] transition-[filter] hover:brightness-105 active:brightness-95">
                  <span className="h-1.5 w-16 rounded-full bg-[#2a2622] shadow-[0_1px_0_rgba(255,255,255,0.35)]" />
                  <span className="absolute right-4 flex items-center gap-1 text-xs opacity-80">Accessories · {zones.accessories.length}<motion.span animate={{ rotate: drawerOpen ? 180 : 0 }} transition={pop}><ChevronDown className="h-3.5 w-3.5" /></motion.span></span>
                </button>
                <AnimatePresence initial={false}>
                  {drawerOpen && (
                    <motion.div initial={{ height: 0, opacity: 0.6 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0.6 }} transition={{ type: 'spring', stiffness: 220, damping: 28 }} className="overflow-hidden">
                      <motion.div initial={{ y: -24 }} animate={{ y: 0 }} exit={{ y: -24 }} transition={{ type: 'spring', stiffness: 220, damping: 28 }}
                        className="closet-tray flex min-h-[110px] flex-wrap items-center gap-3 rounded-b-[4px] p-3">
                        {zones.accessories.length ? zones.accessories.map((i, idx) => (
                          <Placed key={i.id} item={i} index={idx} hidden={openId === i.id} onPick={pick} className="h-24 w-24 rounded-md bg-white/60 p-1.5 shadow-sm" />
                        )) : <EmptyZone label="Watches, belts and bags are kept in this drawer" small />}
                      </motion.div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* Doors */}
            <Door side="left" open={doorsOpen} onOpen={() => setDoorsOpen(true)} />
            <Door side="right" open={doorsOpen} onOpen={() => setDoorsOpen(true)} />
          </div>
        </div>
      </div>

      <AnimatePresence>{opened && <ItemPopup key={opened.id} item={opened} onClose={() => setOpenId(null)} />}</AnimatePresence>
    </LayoutGroup>
  );
}

/* ---------------------------------------------------------------- parts */

function Bay({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('closet-bay relative flex flex-col rounded-[3px]', className)}>{children}</div>;
}

function Rail() {
  return <div className="closet-rail relative z-10 mx-2 mt-3 h-2 shrink-0 rounded-full" aria-hidden />;
}

function EmptyZone({ label, small }: { label: string; small?: boolean }) {
  return <p className={cn('flex flex-1 items-center justify-center px-6 text-center text-xs text-[#8b7a66]', small ? 'py-6' : 'py-16')}>{label}</p>;
}

function Door({ side, open, onOpen }: { side: 'left' | 'right'; open: boolean; onOpen: () => void }) {
  const left = side === 'left';
  return (
    <motion.div
      aria-hidden
      onClick={open ? undefined : onOpen}
      initial={{ rotateY: 0 }}
      animate={{ rotateY: open ? (left ? -104 : 104) : 0, opacity: open ? 0 : 1 }}
      transition={{ rotateY: { ...door, delay: open ? 0.15 : 0 }, opacity: { duration: open ? 0.5 : 0.12, delay: open ? 0.55 : 0 } }}
      style={{ transformOrigin: left ? 'left center' : 'right center', backfaceVisibility: 'hidden' }}
      className={cn('closet-door absolute inset-y-0 z-30 w-1/2', open ? 'pointer-events-none' : 'cursor-pointer', left ? 'left-0 border-r border-black/20' : 'right-0 border-l border-white/10')}
    >
      <span className={cn('absolute top-1/2 h-24 w-2 -translate-y-1/2 rounded-full bg-[#2a2622] shadow-[1px_1px_0_rgba(255,255,255,0.25)]', left ? 'right-4' : 'left-4')} />
    </motion.div>
  );
}

/**
 * A garment stored side-on on the rail (like a real closet, so many pieces fit).
 * Hover / focus — or a first tap on touch screens — swings it round to face you; the rail opens up around it.
 */
function Hanging({ item, index, hidden, active, onActivate, onPick }: {
  item: WardrobeItem; index: number; hidden: boolean; active: boolean;
  onActivate: (id: string | null) => void; onPick: (i: WardrobeItem) => void;
}) {
  const src = img(item);
  const touch = useRef(false);
  return (
    <motion.button
      type="button"
      aria-label={`Take out ${item.name}`}
      initial={{ opacity: 0, y: -14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...pop, delay: 0.35 + Math.min(index, 20) * 0.03 }}
      onPointerDown={(e) => { touch.current = e.pointerType !== 'mouse'; }}
      onHoverStart={() => onActivate(item.id)}
      onHoverEnd={() => onActivate(null)}
      onFocus={() => onActivate(item.id)}
      onBlur={() => onActivate(null)}
      // On touch, the first tap turns the garment to face you; the second takes it out.
      onClick={() => { if (touch.current && !active) onActivate(item.id); else onPick(item); }}
      whileTap={{ scale: 0.98 }}
      className={cn(
        'group relative h-[372px] shrink-0 snap-center outline-none [perspective:800px] sm:h-[338px]',
        'transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]',
        active ? 'z-20 w-[176px] sm:w-[156px]' : 'z-0 w-[46px] sm:w-[40px]',
      )}
    >
      {/* hook stays on the rail */}
      <svg viewBox="0 0 20 20" className="absolute -top-[22px] left-1/2 h-5 w-5 -translate-x-1/2 stroke-[#9aa1a9]" fill="none" strokeWidth={2.4} strokeLinecap="round" aria-hidden>
        <path d="M10 20 C10 13 15 12 15 7 C15 2 9 1 6 4" />
      </svg>
      <motion.div
        className="absolute top-0 left-1/2 flex w-[172px] -translate-x-1/2 flex-col items-center sm:w-[150px]"
        style={{ transformStyle: 'preserve-3d', transformOrigin: '50% 0%' }}
        animate={{ rotateY: active ? 0 : -70, rotateZ: active ? [0, 1.6, -1, 0.5, 0] : 0, filter: active ? 'brightness(1)' : 'brightness(0.86)' }}
        transition={{ rotateY: { type: 'spring', stiffness: 170, damping: 22 }, rotateZ: { duration: 1, ease: 'easeInOut', delay: 0.15 }, filter: { duration: 0.35 } }}
      >
        <Hanger />
        <div className="relative -mt-1 h-[300px] w-full sm:h-[270px]">
          {!hidden && src && (
            <motion.img layoutId={`closet-${item.id}`} transition={pop} src={src} alt={item.name} draggable={false}
              className={cn('absolute inset-0 h-full w-full object-contain object-top drop-shadow-[0_10px_12px_rgba(40,28,16,0.28)]',
                !item.images.cutout && 'rounded-md object-cover shadow-md')} />
          )}
        </div>
      </motion.div>
      {item.favorite && <Heart className={cn('absolute top-2 right-1/2 h-3.5 w-3.5 translate-x-1/2 fill-danger text-danger drop-shadow transition-opacity', active ? 'opacity-0' : 'opacity-100')} />}
      <AnimatePresence>
        {active && (
          <motion.span initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, delay: 0.1 }}
            className="absolute inset-x-0 bottom-0 truncate px-1 text-center text-[11px] font-medium text-[#5b4a38]">
            {item.name}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

function Hanger() {
  return (
    <svg viewBox="0 0 100 24" className="relative z-10 h-6 w-[86%]" fill="none" aria-hidden>
      <path d="M50 2 L8 18 Q4 20 8 21 L92 21 Q96 20 92 18 Z" className="fill-[#b8875a]/90 stroke-[#8c6239]" strokeWidth={1.6} strokeLinejoin="round" />
    </svg>
  );
}

function Shelf({ title, items, openId, onPick, empty }: { title: string; items: WardrobeItem[]; openId: string | null; onPick: (i: WardrobeItem) => void; empty: string }) {
  return (
    <Bay className="min-h-[170px]">
      <p className="closet-label">{title}</p>
      {items.length ? (
        <div className="closet-scroll flex flex-1 items-end overflow-x-auto px-3 pt-3 pb-1">
          {items.map((i, idx) => <Placed key={i.id} item={i} index={idx} hidden={openId === i.id} onPick={onPick} className="-mr-20 h-40 w-40 last:mr-0 sm:-mr-[4.5rem] sm:h-36 sm:w-36" />)}
        </div>
      ) : <EmptyZone label={empty} small />}
      <div className="closet-shelf-edge" />
    </Bay>
  );
}

/** A folded garment, pair of shoes or accessory sitting on a shelf. */
function Placed({ item, index, hidden, onPick, className }: { item: WardrobeItem; index: number; hidden: boolean; onPick: (i: WardrobeItem) => void; className?: string }) {
  const src = img(item);
  return (
    <motion.button
      type="button"
      onClick={() => onPick(item)}
      aria-label={`Take out ${item.name}`}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...pop, delay: 0.45 + Math.min(index, 12) * 0.04 }}
      whileHover={{ y: -10, scale: 1.06, transition: pop }}
      whileFocus={{ y: -10, scale: 1.06, transition: pop }}
      whileTap={{ scale: 0.96 }}
      className={cn('group relative shrink-0 rounded-md outline-none hover:z-20 focus-visible:z-20 focus-visible:ring-2 focus-visible:ring-[var(--accent)]', className)}
    >
      {!hidden && src && (
        <motion.img layoutId={`closet-${item.id}`} transition={pop} src={src} alt={item.name} draggable={false}
          className={cn('h-full w-full object-contain object-bottom drop-shadow-[0_8px_8px_rgba(40,28,16,0.25)]', !item.images.cutout && 'rounded-md object-cover shadow-md')} />
      )}
      {item.favorite && <Heart className="absolute top-1 right-1 h-3.5 w-3.5 fill-danger text-danger drop-shadow" />}
    </motion.button>
  );
}

/* ---------------------------------------------------------------- popup */

function ItemPopup({ item, onClose }: { item: WardrobeItem; onClose: () => void }) {
  const ref = useOverlay(true, onClose);
  const actions = useItemActions();
  const src = img(item);
  const facts: [string, string][] = [
    ['Type', subLabel(item.subcategory)],
    ['Size', item.size || '—'],
    ['Fit', item.fit ? titleCase(item.fit) : '—'],
    ['Brand', item.brand || '—'],
    ['Worn', item.wearCount ? `${item.wearCount}×` : 'Not yet'],
    ['Material', item.material || '—'],
  ];
  return (
    <Portal>
      <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6">
        <motion.div className="absolute inset-0 bg-[rgba(11,23,40,0.5)] backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} onClick={onClose} />
        <motion.div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-label={item.name}
          tabIndex={-1}
          className="relative grid max-h-[92dvh] w-full max-w-3xl overflow-hidden rounded-t-2xl bg-card shadow-[var(--shadow-pop)] outline-none sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] sm:rounded-xl"
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 30, transition: { duration: 0.2 } }}
          transition={pop}
        >
          <div className="relative flex h-[44dvh] items-center justify-center bg-[radial-gradient(ellipse_at_center,#fbf8f3_0%,#efe8dd_100%)] p-6 sm:h-auto sm:min-h-[440px]">
            {src && (
              <motion.img layoutId={`closet-${item.id}`} transition={pop} src={src} alt={item.name}
                className={cn('relative z-10 max-h-full max-w-full object-contain drop-shadow-[0_24px_28px_rgba(40,28,16,0.3)]', !item.images.cutout && 'rounded-lg shadow-xl')} />
            )}
            <button type="button" data-close onClick={onClose} aria-label="Put back" className="absolute top-3 right-3 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-card/90 text-ink shadow-[var(--shadow-soft)] transition hover:scale-105 sm:hidden"><X className="h-4 w-4" /></button>
          </div>
          <motion.div className="flex flex-col gap-4 overflow-y-auto p-5 sm:p-6" initial="hidden" animate="show" variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05, delayChildren: 0.12 } } }}>
            <motion.div variants={rise} className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="eyebrow">{titleCase(item.category)}</p>
                <h2 className="mt-1 font-display text-2xl leading-tight text-ink">{item.name}</h2>
                <p className="mt-1.5 flex items-center gap-2 text-xs text-muted"><ColorDot color={item.primaryColor} />{titleCase(item.primaryColor)}{item.pattern && item.pattern !== 'solid' ? ` · ${titleCase(item.pattern)}` : ''}</p>
              </div>
              <button type="button" data-close onClick={onClose} aria-label="Put back" className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-surface hover:text-ink sm:flex"><X className="h-4 w-4" /></button>
            </motion.div>
            <motion.dl variants={rise} className="grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-md border border-line p-3 text-sm">
              {facts.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-[11px] text-muted">{k}</dt><dd className="truncate">{v}</dd></div>)}
            </motion.dl>
            {(item.occasions.length > 0 || item.seasons.length > 0) && (
              <motion.div variants={rise} className="flex flex-wrap gap-1.5">
                {[...item.occasions, ...item.seasons].map((t) => <Badge key={t} className="capitalize">{t}</Badge>)}
              </motion.div>
            )}
            <motion.div variants={rise} className="mt-auto grid grid-cols-2 gap-2 pt-1">
              <Button leftIcon={<Sparkles className="h-4 w-4" />} onClick={() => actions.addToStudio([item])}>Style it</Button>
              <Button variant="outline" leftIcon={<CalendarCheck className="h-4 w-4" />} onClick={() => actions.wear(item)}>Wore it today</Button>
              <Button variant="outline" leftIcon={<Heart className={cn('h-4 w-4', item.favorite && 'fill-danger text-danger')} />} onClick={() => actions.toggleFavorite(item)}>{item.favorite ? 'Favourite' : 'Add to favourites'}</Button>
              <Link href={`/wardrobe/${item.id}`} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-line-strong text-sm font-medium transition hover:bg-surface">Full details <ArrowUpRight className="h-4 w-4" /></Link>
            </motion.div>
          </motion.div>
        </motion.div>
      </div>
    </Portal>
  );
}

const rise = { hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 320, damping: 30 } } } as const;
