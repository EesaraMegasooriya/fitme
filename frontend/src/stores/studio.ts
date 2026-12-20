'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ItemRef, Outfit, Placement } from '@/types/api';
import type { Slot } from '@/lib/taxonomy';
import { defaultPlacement } from '@/lib/garments';
import { refKey } from '@/lib/utils';

export interface StudioMeta { name: string; occasion: string; season: string | null; tags: string[]; notes: string; favorite: boolean }

const EMPTY_META: StudioMeta = { name: '', occasion: 'casual', season: null, tags: [], notes: '', favorite: false };

interface StudioState {
  /** Saved outfit being edited, or null for a new composition. */
  outfitId: string | null;
  items: ItemRef[];
  layout: Record<string, Placement>;
  meta: StudioMeta;
  /** Fitting room: chosen personal photo, per-garment size overrides, and the last try-on result for this look. */
  photoId: string | null;
  sizes: Record<string, string>;
  generationId: string | null;
  dirty: boolean;
  history: { items: ItemRef[]; layout: Record<string, Placement> }[];
  add: (ref: ItemRef, slot: Slot, slotOf: (key: string) => Slot | undefined) => void;
  /** Mix-and-match: puts `ref` into its slot, replacing whatever was there (accessories stack). Other slots are untouched. */
  setSlot: (ref: ItemRef, slot: Slot, slotOf: (key: string) => Slot | undefined) => void;
  setPhoto: (id: string | null) => void;
  setSize: (key: string, size: string | null) => void;
  setGeneration: (id: string | null) => void;
  /** Replace the garments of chosen slots only (stylist variations). */
  applyItems: (items: ItemRef[], slotOf: (key: string) => Slot | undefined) => void;
  remove: (key: string) => void;
  replace: (oldKey: string, ref: ItemRef) => void;
  move: (key: string, patch: Partial<Placement>) => void;
  commitMove: () => void;
  bringForward: (key: string) => void;
  sendBackward: (key: string) => void;
  resetLayout: (slotOf: (key: string) => Slot | undefined) => void;
  setMeta: (patch: Partial<StudioMeta>) => void;
  load: (o: Outfit) => void;
  loadDraft: (items: ItemRef[], meta?: Partial<StudioMeta>, slotOf?: (key: string) => Slot | undefined, extra?: { photoId?: string | null; sizes?: Record<string, string>; generationId?: string | null }) => void;
  markSaved: (o: Outfit) => void;
  clear: () => void;
  undo: () => void;
}

const fromOutfit = (o: Outfit) => ({
  photoId: o.photoId,
  sizes: Object.fromEntries(Object.entries(o.fitSettings ?? {}).filter(([, v]) => v.size).map(([k, v]) => [k, v.size!])),
  generationId: o.generationId,
});

const maxZ = (layout: Record<string, Placement>) => Object.values(layout).reduce((m, p) => Math.max(m, p.z), 0);

function autoLayout(items: ItemRef[], slotOf: (key: string) => Slot | undefined) {
  const counts: Partial<Record<Slot, number>> = {};
  const order: Slot[] = ['outerwear', 'top', 'bottom', 'shoes', 'accessory'];
  const layout: Record<string, Placement> = {};
  const sorted = [...items].sort((a, b) => order.indexOf(slotOf(refKey(a)) ?? 'accessory') - order.indexOf(slotOf(refKey(b)) ?? 'accessory'));
  sorted.forEach((r, i) => {
    const slot = slotOf(refKey(r)) ?? 'accessory';
    const n = counts[slot] ?? 0;
    counts[slot] = n + 1;
    layout[refKey(r)] = defaultPlacement(slot, n, i + 1);
  });
  return layout;
}

export const useStudio = create<StudioState>()(
  persist(
    (set, get) => {
      const snapshot = () => {
        const { items, layout, history } = get();
        return { history: [...history.slice(-19), { items, layout }] };
      };
      return {
        outfitId: null,
        items: [],
        layout: {},
        meta: EMPTY_META,
        photoId: null,
        sizes: {},
        generationId: null,
        dirty: false,
        history: [],
        add: (ref, slot, slotOf) => {
          const key = refKey(ref);
          if (get().layout[key]) return;
          const inSlot = get().items.filter((r) => slotOf(refKey(r)) === slot).length;
          set((s) => ({ ...snapshot(), items: [...s.items, ref], layout: { ...s.layout, [key]: defaultPlacement(slot, inSlot, maxZ(s.layout) + 1) }, dirty: true }));
        },
        setSlot: (ref, slot, slotOf) => {
          const key = refKey(ref);
          if (get().layout[key]) return;
          const existing = slot === 'accessory' ? undefined : get().items.find((r) => slotOf(refKey(r)) === slot);
          if (existing) get().replace(refKey(existing), ref);
          else get().add(ref, slot, slotOf);
        },
        setPhoto: (photoId) => set({ photoId, dirty: true }),
        setSize: (key, size) => set((s) => {
          const sizes = { ...s.sizes };
          if (size) sizes[key] = size; else delete sizes[key];
          return { sizes, dirty: true };
        }),
        setGeneration: (generationId) => set({ generationId }),
        applyItems: (items, slotOf) => set((s) => {
          const keep = new Set(items.map(refKey));
          const layout: Record<string, Placement> = {};
          const counts: Partial<Record<Slot, number>> = {};
          items.forEach((r, i) => {
            const k = refKey(r);
            const slot = slotOf(k) ?? 'accessory';
            // Reuse the previous slot occupant's position so the flat lay stays put.
            const prev = s.layout[k] ?? Object.entries(s.layout).find(([ok]) => !keep.has(ok) && slotOf(ok) === slot)?.[1];
            const n = counts[slot] ?? 0;
            counts[slot] = n + 1;
            layout[k] = prev ?? defaultPlacement(slot, n, maxZ(s.layout) + i + 1);
          });
          const sizes = Object.fromEntries(Object.entries(s.sizes).filter(([k]) => keep.has(k)));
          return { ...snapshot(), items, layout, sizes, dirty: true };
        }),
        remove: (key) => set((s) => {
          const layout = { ...s.layout };
          delete layout[key];
          const sizes = { ...s.sizes };
          delete sizes[key];
          return { ...snapshot(), items: s.items.filter((r) => refKey(r) !== key), layout, sizes, dirty: true };
        }),
        replace: (oldKey, ref) => set((s) => {
          const key = refKey(ref);
          if (s.layout[key]) return s;
          const layout = { ...s.layout, [key]: s.layout[oldKey] };
          delete layout[oldKey];
          const sizes = { ...s.sizes };
          delete sizes[oldKey];
          return { ...snapshot(), items: s.items.map((r) => (refKey(r) === oldKey ? ref : r)), layout, sizes, dirty: true };
        }),
        move: (key, patch) => set((s) => (s.layout[key] ? { layout: { ...s.layout, [key]: { ...s.layout[key], ...patch } }, dirty: true } : s)),
        commitMove: () => set(snapshot()),
        bringForward: (key) => set((s) => {
          const sorted = Object.entries(s.layout).sort((a, b) => a[1].z - b[1].z);
          const i = sorted.findIndex(([k]) => k === key);
          if (i < 0 || i === sorted.length - 1) return s;
          [sorted[i], sorted[i + 1]] = [sorted[i + 1], sorted[i]];
          return { ...snapshot(), layout: Object.fromEntries(sorted.map(([k, p], z) => [k, { ...p, z: z + 1 }])), dirty: true };
        }),
        sendBackward: (key) => set((s) => {
          const sorted = Object.entries(s.layout).sort((a, b) => a[1].z - b[1].z);
          const i = sorted.findIndex(([k]) => k === key);
          if (i <= 0) return s;
          [sorted[i], sorted[i - 1]] = [sorted[i - 1], sorted[i]];
          return { ...snapshot(), layout: Object.fromEntries(sorted.map(([k, p], z) => [k, { ...p, z: z + 1 }])), dirty: true };
        }),
        resetLayout: (slotOf) => set((s) => ({ ...snapshot(), layout: autoLayout(s.items, slotOf), dirty: true })),
        setMeta: (patch) => set((s) => ({ meta: { ...s.meta, ...patch }, dirty: true })),
        load: (o) => set({
          outfitId: o.id, items: o.items, layout: o.layout,
          meta: { name: o.name, occasion: o.occasion, season: o.season, tags: o.tags, notes: o.notes, favorite: o.favorite },
          ...fromOutfit(o),
          dirty: false, history: [],
        }),
        loadDraft: (items, meta, slotOf, extra) => set((s) => ({
          outfitId: null, items, layout: slotOf ? autoLayout(items, slotOf) : {}, meta: { ...EMPTY_META, ...meta },
          photoId: extra?.photoId ?? s.photoId, sizes: extra?.sizes ?? {}, generationId: extra?.generationId ?? null, dirty: true, history: [],
        })),
        markSaved: (o) => set({ outfitId: o.id, items: o.items, layout: o.layout, meta: { name: o.name, occasion: o.occasion, season: o.season, tags: o.tags, notes: o.notes, favorite: o.favorite }, ...fromOutfit(o), dirty: false }),
        clear: () => set((s) => ({ outfitId: null, items: [], layout: {}, meta: EMPTY_META, photoId: s.photoId, sizes: {}, generationId: null, dirty: false, history: [] })),
        undo: () => set((s) => {
          const prev = s.history[s.history.length - 1];
          if (!prev) return s;
          return { items: prev.items, layout: prev.layout, history: s.history.slice(0, -1), dirty: true };
        }),
      };
    },
    { name: 'fitme:studio-draft', partialize: (s) => ({ outfitId: s.outfitId, items: s.items, layout: s.layout, meta: s.meta, photoId: s.photoId, sizes: s.sizes, generationId: s.generationId, dirty: s.dirty }) },
  ),
);
