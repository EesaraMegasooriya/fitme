'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { api, errorMessage } from '@/lib/api';
import { keys, useInvalidate } from '@/hooks/queries';
import { SUBCATEGORY_MAP } from '@/lib/taxonomy';
import { useStudio } from '@/stores/studio';
import { confirmDialog, toast } from '@/stores/ui';
import type { CatalogProduct, ItemRef, Product, WardrobeItem } from '@/types/api';

export function useProductActions() {
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  const router = useRouter();
  const upsert = (p: Product) => qc.setQueryData<Product[]>(keys.products, (list) => (list?.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? p : x)) : [p, ...(list ?? [])]));

  /** Ensures a catalog product exists in the user's collection (never marks it owned). */
  const ensure = async (c: CatalogProduct, wishlisted = false) => {
    const { product } = await api.post<{ product: Product }>('/api/products/from-catalog', { catalogId: c.id, wishlisted });
    upsert(product);
    return product;
  };

  const setWishlisted = async (p: Product, wishlisted: boolean) => {
    upsert({ ...p, wishlisted, ownership: p.status === 'PURCHASED' ? 'OWNED' : p.planning ? 'PLANNING' : wishlisted ? 'WISHLIST' : 'NOT_YET_PURCHASED' });
    try {
      const { product } = await api.patch<{ product: Product }>(`/api/products/${p.id}`, { wishlisted });
      upsert(product);
      invalidate('products');
      toast.success(wishlisted ? 'Saved to wishlist' : 'Removed from wishlist', p.name);
    } catch (err) { upsert(p); toast.error('Could not update wishlist', errorMessage(err)); }
  };

  /** “Planning to buy”: a firmer intent than wishlist. Still never marks the product as owned. */
  const setPlanning = async (p: Product, planning: boolean) => {
    upsert({ ...p, planning, ownership: p.status === 'PURCHASED' ? 'OWNED' : planning ? 'PLANNING' : p.wishlisted ? 'WISHLIST' : 'NOT_YET_PURCHASED' });
    try {
      const { product } = await api.patch<{ product: Product }>(`/api/products/${p.id}`, { planning });
      upsert(product);
      invalidate('products');
      toast.success(planning ? 'Marked as planning to buy' : 'No longer planning to buy', p.name);
    } catch (err) { upsert(p); toast.error('Could not update', errorMessage(err)); }
  };

  const toggleCatalogWishlist = async (c: CatalogProduct, existing?: Product) => {
    try {
      if (existing) return setWishlisted(existing, !existing.wishlisted);
      await ensure(c, true);
      invalidate('products');
      toast.success('Saved to wishlist', c.name);
    } catch (err) { toast.error('Could not save', errorMessage(err)); }
  };

  const tryInStudio = (p: Product) => {
    const ref: ItemRef = { kind: 'product', id: p.id };
    useStudio.getState().add(ref, SUBCATEGORY_MAP[p.subcategory]?.slot ?? 'accessory', () => undefined);
    toast.success('Added to Outfit Studio', 'Combine it with pieces you own.');
    router.push('/outfit-studio');
  };

  const purchase = async (p: Product, size = '') => {
    try {
      const r = await api.post<{ product: Product; item: WardrobeItem }>(`/api/products/${p.id}/purchase`, { size });
      upsert(r.product);
      useStudio.getState().replace(`product:${p.id}`, { kind: 'wardrobe', id: r.item.id });
      invalidate('products', 'wardrobe', 'outfits');
      toast.success('Moved to your wardrobe', `${p.name} is now marked as owned.`, { label: 'View garment', onClick: () => router.push(`/wardrobe/${r.item.id}`) });
      return r.item;
    } catch (err) { toast.error('Could not mark as purchased', errorMessage(err)); }
  };

  const remove = async (p: Product) => {
    if (!(await confirmDialog({ title: `Remove “${p.name}”?`, description: 'It will also be removed from any outfits that use it.', confirmLabel: 'Remove', tone: 'danger' }))) return;
    try {
      await api.delete(`/api/products/${p.id}`);
      qc.setQueryData<Product[]>(keys.products, (list) => list?.filter((x) => x.id !== p.id));
      useStudio.getState().remove(`product:${p.id}`);
      invalidate('products', 'outfits');
      toast.success('Removed', p.name);
    } catch (err) { toast.error('Could not remove', errorMessage(err)); }
  };

  return { ensure, setWishlisted, setPlanning, toggleCatalogWishlist, tryInStudio, purchase, remove, upsert };
}
