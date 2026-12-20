'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type {
  CalendarEntry, CatalogProduct, Dashboard, FitEstimate, Insights, Outfit, PersonalPhoto, Product, Profile, Recommendation, TryOnConfig, TryOnGeneration, User, WardrobeItem,
} from '@/types/api';

export const keys = {
  me: ['me'] as const,
  profile: ['profile'] as const,
  wardrobe: ['wardrobe'] as const,
  item: (id: string) => ['wardrobe', id] as const,
  products: ['products'] as const,
  catalog: ['catalog'] as const,
  outfits: ['outfits'] as const,
  outfit: (id: string) => ['outfits', id] as const,
  calendar: ['calendar'] as const,
  dashboard: ['dashboard'] as const,
  recommendations: (q: string) => ['recommendations', q] as const,
  insights: ['insights'] as const,
  matches: (id: string) => ['matches', id] as const,
  tryon: ['tryon'] as const,
  generation: (id: string) => ['tryon', id] as const,
  tryonConfig: ['tryon-config'] as const,
  photos: ['photos'] as const,
  fit: (q: string) => ['fit', q] as const,
};

const busy = (items?: WardrobeItem[]) => items?.some((i) => i.backgroundRemoval.status === 'PENDING' || i.backgroundRemoval.status === 'PROCESSING');

export const useMe = () => useQuery({ queryKey: keys.me, queryFn: () => api.get<{ user: User }>('/api/auth/me').then((r) => r.user), retry: false, staleTime: 5 * 60_000 });
export const useProfile = () => useQuery({ queryKey: keys.profile, queryFn: () => api.get<Profile>('/api/profile'), staleTime: 60_000 });

/** Wardrobe list; polls every 2s while any background removal is in flight. */
export const useWardrobe = () =>
  useQuery({
    queryKey: keys.wardrobe,
    queryFn: () => api.get<{ items: WardrobeItem[] }>('/api/wardrobe').then((r) => r.items),
    refetchInterval: (q) => (busy(q.state.data) ? 2000 : false),
  });

export const useWardrobeItem = (id: string) =>
  useQuery({
    queryKey: keys.item(id),
    queryFn: () => api.get<{ item: WardrobeItem }>(`/api/wardrobe/${id}`).then((r) => r.item),
    refetchInterval: (q) => (busy(q.state.data ? [q.state.data] : undefined) ? 2000 : false),
  });

export const useProducts = () => useQuery({ queryKey: keys.products, queryFn: () => api.get<{ products: Product[] }>('/api/products').then((r) => r.products) });
export const useCatalog = () => useQuery({ queryKey: keys.catalog, queryFn: () => api.get<{ products: CatalogProduct[]; notice: string }>('/api/catalog'), staleTime: Infinity });
export const useOutfits = () => useQuery({ queryKey: keys.outfits, queryFn: () => api.get<{ outfits: Outfit[] }>('/api/outfits').then((r) => r.outfits) });
export const useOutfit = (id: string | null) =>
  useQuery({ queryKey: keys.outfit(id ?? ''), queryFn: () => api.get<{ outfit: Outfit }>(`/api/outfits/${id}`).then((r) => r.outfit), enabled: !!id });
export const useCalendar = () => useQuery({ queryKey: keys.calendar, queryFn: () => api.get<{ entries: CalendarEntry[] }>('/api/calendar').then((r) => r.entries) });
export const useDashboard = () =>
  useQuery({ queryKey: keys.dashboard, queryFn: () => api.get<Dashboard>('/api/dashboard'), refetchInterval: (q) => ((q.state.data?.stats.processing ?? 0) > 0 ? 2500 : false) });
export const useInsights = () => useQuery({ queryKey: keys.insights, queryFn: () => api.get<Insights>('/api/stylist/insights') });
export const useMatches = (id: string) =>
  useQuery({ queryKey: keys.matches(id), queryFn: () => api.get<{ matches: Record<string, { kind: 'wardrobe' | 'product'; id: string; score: number; reason: string }[]> }>(`/api/stylist/matches/${id}`).then((r) => r.matches) });

export function useRecommendations(params: { occasion: string; season: string; includeShopping: boolean; anchor?: string; limit?: number }, enabled = true) {
  const q = new URLSearchParams({ occasion: params.occasion, includeShopping: String(params.includeShopping), limit: String(params.limit ?? 6) });
  if (params.season) q.set('season', params.season);
  if (params.anchor) q.set('anchor', params.anchor);
  const qs = q.toString();
  return useQuery({
    queryKey: keys.recommendations(qs),
    queryFn: () => api.get<{ recommendations: Recommendation[]; season: string | null }>(`/api/stylist/recommendations?${qs}`),
    enabled,
  });
}

const inFlight = (g?: TryOnGeneration) => g?.status === 'PENDING' || g?.status === 'PROCESSING';

export const useTryOnConfig = () => useQuery({ queryKey: keys.tryonConfig, queryFn: () => api.get<TryOnConfig>('/api/tryon/config') });

/** Try-on history. Polls (free, local) only while one of the user's generations is in flight. */
export const useGenerations = (outfitId?: string) =>
  useQuery({
    queryKey: [...keys.tryon, 'list', outfitId ?? ''],
    queryFn: () => api.get<{ generations: TryOnGeneration[] }>(`/api/tryon/generations${outfitId ? `?outfitId=${encodeURIComponent(outfitId)}` : ''}`).then((r) => r.generations),
    refetchInterval: (q) => (q.state.data?.some(inFlight) ? 2500 : false),
  });

export const useGeneration = (id: string | null) =>
  useQuery({
    queryKey: keys.generation(id ?? ''),
    queryFn: () => api.get<{ generation: TryOnGeneration }>(`/api/tryon/generations/${id}`).then((r) => r.generation),
    enabled: !!id,
    refetchInterval: (q) => (inFlight(q.state.data) ? 2000 : false),
  });

export const usePhotos = () => useQuery({ queryKey: keys.photos, queryFn: () => api.get<{ photos: PersonalPhoto[] }>('/api/photos').then((r) => r.photos) });

/** Fit estimates for a selection; `size` overrides let the user preview a different size before trying it on. */
export function useFitEstimates(items: { kind: 'wardrobe' | 'product'; id: string; size?: string }[]) {
  const q = JSON.stringify(items);
  return useQuery({
    queryKey: keys.fit(q),
    queryFn: () => api.post<{ estimates: Record<string, FitEstimate>; profileComplete: { sizes: boolean; measurements: boolean } }>('/api/fit/estimate', { items }),
    enabled: items.length > 0,
    staleTime: 30_000,
  });
}

/** Invalidate everything derived from wardrobe/outfit data after a write. */
export function useInvalidate() {
  const qc = useQueryClient();
  return (...groups: ('wardrobe' | 'products' | 'outfits' | 'calendar' | 'profile' | 'photos' | 'tryon')[]) => {
    groups.forEach((g) => qc.invalidateQueries({ queryKey: [g] }));
    qc.invalidateQueries({ queryKey: keys.dashboard });
    qc.invalidateQueries({ queryKey: ['recommendations'] });
    qc.invalidateQueries({ queryKey: keys.insights });
    qc.invalidateQueries({ queryKey: ['matches'] });
    qc.invalidateQueries({ queryKey: ['fit'] });
  };
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: { body?: Partial<Profile['body']>; style?: Partial<Profile['style']>; settings?: Partial<Profile['settings']> }) => api.patch<Profile>('/api/profile', patch),
    onSuccess: (p) => {
      qc.setQueryData(keys.profile, p);
      qc.invalidateQueries({ queryKey: ['recommendations'] });
      qc.invalidateQueries({ queryKey: ['fit'] });
      qc.invalidateQueries({ queryKey: keys.tryonConfig });
    },
  });
}
