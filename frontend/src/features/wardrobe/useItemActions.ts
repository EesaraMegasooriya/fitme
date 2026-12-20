'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { api, errorMessage } from '@/lib/api';
import { keys, useInvalidate } from '@/hooks/queries';
import { confirmDialog, toast } from '@/stores/ui';
import { useStudio } from '@/stores/studio';
import { SUBCATEGORY_MAP } from '@/lib/taxonomy';
import { pluralize } from '@/lib/utils';
import type { WardrobeItem } from '@/types/api';

/** Wardrobe item mutations with optimistic updates and toast feedback. */
export function useItemActions() {
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  const router = useRouter();

  const patchCache = (id: string, patch: Partial<WardrobeItem>) => {
    qc.setQueryData<WardrobeItem[]>(keys.wardrobe, (items) => items?.map((i) => (i.id === id ? { ...i, ...patch } : i)));
    qc.setQueryData<WardrobeItem>(keys.item(id), (i) => (i ? { ...i, ...patch } : i));
  };

  const toggleFavorite = async (item: WardrobeItem) => {
    const favorite = !item.favorite;
    patchCache(item.id, { favorite });
    try {
      await api.patch(`/api/wardrobe/${item.id}`, { favorite });
      toast.success(favorite ? 'Added to favourites' : 'Removed from favourites');
      invalidate();
    } catch (err) {
      patchCache(item.id, { favorite: !favorite });
      toast.error('Could not update favourite', errorMessage(err));
    }
  };

  const remove = async (items: WardrobeItem[]) => {
    const ok = await confirmDialog({
      title: items.length === 1 ? `Delete “${items[0].name}”?` : `Delete ${items.length} garments?`,
      description: 'Photos (original and cutout) are permanently deleted, and the garments are removed from any saved outfits.',
      confirmLabel: 'Delete', tone: 'danger',
    });
    if (!ok) return false;
    try {
      if (items.length === 1) await api.delete(`/api/wardrobe/${items[0].id}`);
      else await api.post('/api/wardrobe/bulk-delete', { ids: items.map((i) => i.id) });
      const ids = new Set(items.map((i) => i.id));
      qc.setQueryData<WardrobeItem[]>(keys.wardrobe, (list) => list?.filter((i) => !ids.has(i.id)));
      items.forEach((i) => useStudio.getState().remove(`wardrobe:${i.id}`));
      invalidate('wardrobe', 'outfits');
      toast.success(`${pluralize(items.length, 'garment')} deleted`);
      return true;
    } catch (err) {
      toast.error('Delete failed', errorMessage(err));
      return false;
    }
  };

  const retryBackground = async (item: WardrobeItem) => {
    try {
      const r = await api.post<{ item: WardrobeItem; duplicate: boolean }>(`/api/wardrobe/${item.id}/remove-background`);
      patchCache(item.id, r.item);
      invalidate('wardrobe');
      toast.info(r.duplicate ? 'Already processing' : 'Removing background…', 'The cutout appears automatically when ready.');
    } catch (err) {
      toast.error('Could not start background removal', errorMessage(err));
    }
  };

  const wear = async (item: WardrobeItem) => {
    try {
      const r = await api.post<{ item: WardrobeItem }>(`/api/wardrobe/${item.id}/wear`);
      patchCache(item.id, r.item);
      invalidate();
      toast.success('Logged as worn today', `${item.name} · worn ${pluralize(r.item.wearCount, 'time')}`);
    } catch (err) {
      toast.error('Could not log wear', errorMessage(err));
    }
  };

  const addToStudio = (items: WardrobeItem[], navigate = true) => {
    const studio = useStudio.getState();
    const slotOf = (key: string) => {
      const id = key.split(':')[1];
      const it = qc.getQueryData<WardrobeItem[]>(keys.wardrobe)?.find((i) => i.id === id) ?? items.find((i) => i.id === id);
      return it ? SUBCATEGORY_MAP[it.subcategory]?.slot : undefined;
    };
    items.forEach((i) => studio.add({ kind: 'wardrobe', id: i.id }, SUBCATEGORY_MAP[i.subcategory]?.slot ?? 'accessory', slotOf));
    toast.success(`${pluralize(items.length, 'garment')} added to Outfit Studio`, undefined, navigate ? undefined : { label: 'Open studio', onClick: () => router.push('/outfit-studio') });
    if (navigate) router.push('/outfit-studio');
  };

  return { toggleFavorite, remove, retryBackground, wear, addToStudio, patchCache };
}
