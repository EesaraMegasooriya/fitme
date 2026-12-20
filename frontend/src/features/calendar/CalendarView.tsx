'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { addDays, addMonths, addWeeks, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, isToday, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { CalendarDays, ChevronLeft, ChevronRight, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useCalendar, useInvalidate, useOutfits, useProducts, useWardrobe } from '@/hooks/queries';
import { garmentIndex, resolveRefs } from '@/lib/garments';
import { SCHEDULE_TYPES } from '@/lib/taxonomy';
import { cn, isoDate, titleCase } from '@/lib/utils';
import { fadeUp, stagger } from '@/lib/motion';
import { confirmDialog, toast } from '@/stores/ui';
import { Badge, Button, Card, Drawer, EmptyState, Field, Img, Input, PageHeader, Select, Skeleton, Tabs, Textarea } from '@/components/ui';
import { OutfitCollage } from '@/components/fashion';
import type { CalendarEntry } from '@/types/api';

const TYPE_STYLE: Record<string, string> = {
  work: 'bg-[#e6ebf2] text-[#33496b]', casual: 'bg-accent-soft text-accent-ink', travel: 'bg-[#e4eee6] text-[#3f6b4e]',
  event: 'bg-[#f1e3e4] text-[#6e2a30]', special: 'bg-[#efe7f4] text-[#5b4275]',
};

type View = 'month' | 'week' | 'day';

export function CalendarView() {
  const [view, setView] = useState<View>('month');
  const [cursor, setCursor] = useState(() => new Date());
  const month = startOfMonth(cursor);
  const [day, setDay] = useState<string | null>(null);
  const { data: entries, isLoading } = useCalendar();
  const { data: outfits } = useOutfits();
  const { data: items } = useWardrobe();
  const { data: products } = useProducts();
  const index = useMemo(() => garmentIndex(items, products), [items, products]);
  const outfitMap = useMemo(() => new Map((outfits ?? []).map((o) => [o.id, o])), [outfits]);
  const byDate = useMemo(() => {
    const m = new Map<string, CalendarEntry[]>();
    entries?.forEach((e) => m.set(e.date, [...(m.get(e.date) ?? []), e]));
    return m;
  }, [entries]);
  const days = eachDayOfInterval({ start: startOfWeek(month, { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }) });
  const weekDays = eachDayOfInterval({ start: startOfWeek(cursor, { weekStartsOn: 1 }), end: endOfWeek(cursor, { weekStartsOn: 1 }) });
  const upcoming = (entries ?? []).filter((e) => e.date >= isoDate()).slice(0, 8);
  const history = (entries ?? []).filter((e) => e.date < isoDate()).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  const [dir, setDir] = useState(0);
  const step = (n: number) => { setDir(n); setCursor((c) => (view === 'month' ? addMonths(c, n) : view === 'week' ? addWeeks(c, n) : addDays(c, n))); };
  const label = view === 'month' ? format(month, 'MMMM yyyy')
    : view === 'week' ? `${format(weekDays[0], 'd MMM')} – ${format(weekDays[6], 'd MMM yyyy')}`
    : format(cursor, 'EEEE d MMMM');
  const cursorKey = isoDate(cursor);

  return (
    <div>
      <PageHeader eyebrow="Plan" title="Outfit Calendar" description="Plan looks for work, weekends, trips and occasions."
        actions={<Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setDay(isoDate())}>Plan today</Button>} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <AnimatePresence mode="wait" initial={false}>
              <motion.h2 key={label} initial={{ opacity: 0, x: dir * 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: dir * -20 }} className="font-display text-2xl sm:text-3xl">{label}</motion.h2>
            </AnimatePresence>
            <div className="flex flex-wrap items-center gap-1">
              <Tabs value={view} onChange={setView} ariaLabel="Calendar view" tabs={[{ id: 'month', label: 'Month' }, { id: 'week', label: 'Week' }, { id: 'day', label: 'Day' }]} />
              <Button size="icon-sm" variant="ghost" aria-label={`Previous ${view}`} onClick={() => step(-1)}><ChevronLeft className="h-4 w-4" /></Button>
              <Button size="sm" variant="ghost" onClick={() => { setDir(0); setCursor(new Date()); }}>Today</Button>
              <Button size="icon-sm" variant="ghost" aria-label={`Next ${view}`} onClick={() => step(1)}><ChevronRight className="h-4 w-4" /></Button>
            </div>
          </div>
          {view === 'week' && (
            <div className="grid grid-cols-1 divide-y divide-line sm:grid-cols-7 sm:divide-x sm:divide-y-0">
              {weekDays.map((d) => {
                const key = isoDate(d);
                const list = byDate.get(key) ?? [];
                return (
                  <div key={key} className={cn('min-h-[120px] p-2 sm:min-h-[260px]', isToday(d) && 'bg-accent-soft/40')}>
                    <button onClick={() => setDay(key)} className="mb-2 flex w-full items-baseline justify-between text-left">
                      <span className="text-[11px] font-medium uppercase tracking-wider text-muted">{format(d, 'EEE')}</span>
                      <span className={cn('font-display text-xl', isToday(d) && 'font-semibold')}>{format(d, 'd')}</span>
                    </button>
                    <div className="space-y-2">
                      {list.map((e) => {
                        const o = outfitMap.get(e.outfitId);
                        return (
                          <button key={e.id} onClick={() => setDay(key)} className="block w-full text-left">
                            {o?.tryOnUrl ? <Img src={o.tryOnUrl} alt="" fit="cover" className="aspect-[3/4] w-full rounded-md bg-studio" /> : <OutfitCollage garments={o ? resolveRefs(o.items, index) : []} previewUrl={o?.previewUrl} className="aspect-[3/4] w-full rounded-md" />}
                            <span className={cn('mt-1 block truncate rounded-sm px-1.5 py-0.5 text-[10px] font-medium', TYPE_STYLE[e.type])}>{e.outfitName}</span>
                          </button>
                        );
                      })}
                      {list.length === 0 && <button onClick={() => setDay(key)} className="flex h-10 w-full items-center justify-center rounded-md border border-dashed border-line text-faint hover:text-ink" aria-label={`Plan ${format(d, 'EEEE')}`}><Plus className="h-3.5 w-3.5" /></button>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {view === 'day' && (
            <div className="p-5">
              {(byDate.get(cursorKey) ?? []).length === 0 ? (
                <EmptyState icon={<CalendarDays className="h-6 w-6" />} title="Nothing planned" description="Schedule a saved outfit for this day." action={<Button variant="outline" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setDay(cursorKey)}>Plan this day</Button>} />
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {(byDate.get(cursorKey) ?? []).map((e) => {
                    const o = outfitMap.get(e.outfitId);
                    return (
                      <div key={e.id} className="rounded-lg border border-line p-3">
                        {o?.tryOnUrl ? <Img src={o.tryOnUrl} alt="" fit="cover" className="aspect-[3/4] w-full rounded-md bg-studio" /> : <OutfitCollage garments={o ? resolveRefs(o.items, index) : []} previewUrl={o?.previewUrl} className="aspect-[3/4] w-full rounded-md" />}
                        <p className="mt-2 font-display text-xl">{e.outfitName}</p>
                        <p className="text-xs text-muted">{titleCase(e.type)}{e.note ? ` · ${e.note}` : ''}</p>
                        <Button size="sm" variant="outline" className="mt-2" onClick={() => setDay(cursorKey)}>Edit</Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          {view === 'month' && <>
          <div className="grid grid-cols-7 border-b border-line text-center text-[11px] font-medium uppercase tracking-wider text-muted">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="py-2">{d}</div>)}
          </div>
          {isLoading ? <Skeleton className="m-4 h-96" /> : (
            <motion.div key={month.toISOString()} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="grid grid-cols-7">
              {days.map((d) => {
                const key = isoDate(d);
                const list = byDate.get(key) ?? [];
                return (
                  <button key={key} onClick={() => setDay(key)}
                    className={cn('group relative min-h-[76px] border-r border-b border-line p-1.5 text-left transition-colors last:border-r-0 hover:bg-surface/60 sm:min-h-[110px] sm:p-2 [&:nth-child(7n)]:border-r-0', !isSameMonth(d, month) && 'bg-surface/30 text-faint')}>
                    <span className={cn('inline-flex h-7 w-7 items-center justify-center rounded-full text-xs', isToday(d) && 'bg-ink font-semibold text-canvas')}>{format(d, 'd')}</span>
                    <div className="mt-1 space-y-1">
                      {list.slice(0, 2).map((e) => (
                        <motion.div key={e.id} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className={cn('truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium sm:text-[11px]', TYPE_STYLE[e.type])}>{e.outfitName}</motion.div>
                      ))}
                      {list.length > 2 && <p className="px-1 text-[10px] text-muted">+{list.length - 2} more</p>}
                    </div>
                    <Plus className="absolute right-2 bottom-2 h-3.5 w-3.5 text-faint opacity-0 transition-opacity group-hover:opacity-100" />
                  </button>
                );
              })}
            </motion.div>
          )}
          </>}
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <p className="eyebrow mb-3">Upcoming</p>
            {upcoming.length === 0 ? <p className="text-sm text-muted">Nothing planned yet. Click any day to schedule a saved outfit.</p> : (
              <motion.ul variants={stagger(0.04)} initial="hidden" animate="show" className="space-y-2">
                {upcoming.map((e) => {
                  const o = outfitMap.get(e.outfitId);
                  return (
                    <motion.li key={e.id} variants={fadeUp}>
                      <button onClick={() => setDay(e.date)} className="flex w-full items-center gap-3 rounded-xl p-1.5 text-left hover:bg-surface">
                        <OutfitCollage garments={o ? resolveRefs(o.items, index) : []} previewUrl={o?.previewUrl} className="h-14 w-12 shrink-0 rounded-lg" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{e.outfitName}</span>
                          <span className="text-xs text-muted">{format(parseISO(e.date), 'EEE d MMM')} · {titleCase(e.type)}</span>
                        </span>
                      </button>
                    </motion.li>
                  );
                })}
              </motion.ul>
            )}
          </Card>
          <Card className="p-5">
            <p className="eyebrow mb-3">History</p>
            {history.length === 0 ? <p className="text-sm text-muted">Outfits you planned for past days appear here.</p> : (
              <ul className="space-y-2">
                {history.map((e) => {
                  const o = outfitMap.get(e.outfitId);
                  return (
                    <li key={e.id}>
                      <button onClick={() => { setCursor(parseISO(e.date)); setView('day'); }} className="flex w-full items-center gap-3 rounded-md p-1.5 text-left hover:bg-surface">
                        <OutfitCollage garments={o ? resolveRefs(o.items, index) : []} previewUrl={o?.previewUrl} className="h-12 w-10 shrink-0 rounded-md" />
                        <span className="min-w-0 flex-1"><span className="block truncate text-sm">{e.outfitName}</span><span className="text-xs text-muted">{format(parseISO(e.date), 'EEE d MMM yyyy')}</span></span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <div className="flex flex-wrap gap-1.5 px-1">{SCHEDULE_TYPES.map((t) => <span key={t} className={cn('rounded-md px-2 py-0.5 text-[11px] font-medium', TYPE_STYLE[t])}>{titleCase(t)}</span>)}</div>
        </div>
      </div>
      <DayDrawer date={day} onClose={() => setDay(null)} entries={day ? byDate.get(day) ?? [] : []} />
    </div>
  );
}

function DayDrawer({ date, onClose, entries }: { date: string | null; onClose: () => void; entries: CalendarEntry[] }) {
  const { data: outfits } = useOutfits();
  const { data: items } = useWardrobe();
  const { data: products } = useProducts();
  const index = useMemo(() => garmentIndex(items, products), [items, products]);
  const invalidate = useInvalidate();
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [form, setForm] = useState({ outfitId: '', type: 'casual', note: '', date: '' });
  const [busy, setBusy] = useState(false);
  const [lastDate, setLastDate] = useState<string | null>(null);
  if (date !== lastDate) { setLastDate(date); setEditing(null); }

  const startNew = () => { setForm({ outfitId: outfits?.[0]?.id ?? '', type: 'casual', note: '', date: date! }); setEditing('new'); };
  const startEdit = (e: CalendarEntry) => { setForm({ outfitId: e.outfitId, type: e.type, note: e.note, date: e.date }); setEditing(e.id); };
  const submit = async () => {
    if (!form.outfitId) { toast.error('Choose an outfit'); return; }
    setBusy(true);
    try {
      if (editing === 'new') await api.post('/api/calendar', form);
      else await api.patch(`/api/calendar/${editing}`, form);
      invalidate('calendar');
      toast.success(editing === 'new' ? 'Outfit scheduled' : 'Schedule updated');
      setEditing(null);
      if (form.date !== date) onClose();
    } catch (err) { toast.error('Could not save', errorMessage(err)); }
    setBusy(false);
  };
  const remove = async (e: CalendarEntry) => {
    if (!(await confirmDialog({ title: 'Remove from calendar?', description: `${e.outfitName} on ${format(parseISO(e.date), 'd MMM')}. The outfit itself is kept.`, confirmLabel: 'Remove', tone: 'danger' }))) return;
    try { await api.delete(`/api/calendar/${e.id}`); invalidate('calendar'); toast.success('Removed from calendar'); } catch (err) { toast.error('Could not remove', errorMessage(err)); }
  };

  return (
    <Drawer open={!!date} onClose={onClose} title={date ? format(parseISO(date), 'EEEE d MMMM') : ''}>
      <div className="space-y-4">
        <AnimatePresence initial={false}>
          {entries.map((e) => {
            const o = outfits?.find((x) => x.id === e.outfitId);
            return editing === e.id ? null : (
              <motion.div key={e.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 30 }} className="flex gap-3 rounded-2xl border border-line p-3">
                <OutfitCollage garments={o ? resolveRefs(o.items, index) : []} previewUrl={o?.previewUrl} className="h-24 w-20 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{e.outfitName}</p>
                  <Badge className={cn('mt-1', TYPE_STYLE[e.type])}>{titleCase(e.type)}</Badge>
                  {e.note && <p className="mt-1.5 text-xs text-muted">{e.note}</p>}
                  <div className="mt-2 flex gap-1">
                    <Link href={`/outfit-studio?outfit=${e.outfitId}`}><Button size="sm" variant="ghost" leftIcon={<ExternalLink className="h-3.5 w-3.5" />}>Open</Button></Link>
                    <Button size="icon-sm" variant="ghost" aria-label="Edit" onClick={() => startEdit(e)}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label="Delete" onClick={() => remove(e)}><Trash2 className="h-3.5 w-3.5 text-danger" /></Button>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
        {!entries.length && editing !== 'new' && <EmptyState className="py-8" icon={<CalendarDays className="h-6 w-6" />} title="Nothing planned" />}

        <AnimatePresence mode="wait">
          {editing ? (
            <motion.div key="form" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="space-y-3 overflow-hidden rounded-2xl bg-surface/60 p-4">
              <p className="text-sm font-medium">{editing === 'new' ? 'Schedule an outfit' : 'Edit schedule'}</p>
              {!outfits?.length ? <p className="text-sm text-muted">You have no saved outfits yet. <Link href="/outfit-studio?new=1" className="underline">Create one</Link>.</p> : (
                <>
                  <Field label="Outfit">{(id) => <Select id={id} value={form.outfitId} onChange={(e) => setForm((f) => ({ ...f, outfitId: e.target.value }))} options={outfits.map((o) => ({ value: o.id, label: o.name }))} />}</Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Type">{(id) => <Select id={id} value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))} options={SCHEDULE_TYPES.map((t) => ({ value: t, label: titleCase(t) }))} />}</Field>
                    <Field label="Date">{(id) => <Input id={id} type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} />}</Field>
                  </div>
                  <Field label="Note">{(id) => <Textarea id={id} className="min-h-[60px]" value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} maxLength={500} />}</Field>
                  <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button loading={busy} onClick={submit}>Save</Button></div>
                </>
              )}
            </motion.div>
          ) : (
            <motion.div key="add" initial={{ opacity: 0 }} animate={{ opacity: 1 }}><Button variant="outline" className="w-full" leftIcon={<Plus className="h-4 w-4" />} onClick={startNew}>Schedule an outfit</Button></motion.div>
          )}
        </AnimatePresence>
      </div>
    </Drawer>
  );
}
