import type { ItemRef, Ownership, Product, WardrobeItem } from '@/types/api';
import { COLOR_MAP, SUBCATEGORY_MAP, type Slot } from './taxonomy';

/**
 * A unified view over owned wardrobe items and not-yet-owned shopping
 * products, so the studio, stylist and gallery treat them the same way
 * while always showing their ownership status.
 */
export interface Garment {
  key: string;
  kind: 'wardrobe' | 'product';
  id: string;
  name: string;
  brand: string;
  subcategory: string;
  category: string;
  slot: Slot;
  color: string;
  /** Best display image: transparent cutout when available. */
  image: string | null;
  thumb: string | null;
  /** True when `image` is a transparent cutout (render without a card). */
  transparent: boolean;
  aspect: number;
  ownership: Ownership;
  favorite: boolean;
  processing: boolean;
  /** Labelled size, if known. */
  size: string;
  /** Sleeve length set by the user ('' = the type's usual length). */
  sleeve: string;
}

export function fromItem(i: WardrobeItem): Garment {
  const transparent = !!i.images.cutout;
  return {
    key: `wardrobe:${i.id}`, kind: 'wardrobe', id: i.id, name: i.name, brand: i.brand, subcategory: i.subcategory, category: i.category,
    slot: SUBCATEGORY_MAP[i.subcategory]?.slot ?? 'accessory', color: i.primaryColor,
    image: i.images.cutout ?? i.images.original ?? i.images.thumbnail, thumb: i.images.thumbnail ?? i.images.cutout ?? i.images.original,
    transparent, aspect: i.imageWidth && i.imageHeight ? i.imageWidth / i.imageHeight : 0.8, ownership: 'OWNED', favorite: i.favorite, size: i.size ?? '', sleeve: i.sleeve ?? '',
    processing: i.backgroundRemoval.status === 'PENDING' || i.backgroundRemoval.status === 'PROCESSING',
  };
}

export function fromProduct(p: Product): Garment {
  return {
    key: `product:${p.id}`, kind: 'product', id: p.id, name: p.name, brand: p.brand, subcategory: p.subcategory, category: p.category,
    slot: SUBCATEGORY_MAP[p.subcategory]?.slot ?? 'accessory', color: p.color, image: p.imageUrl, thumb: p.thumbnailUrl ?? p.imageUrl,
    transparent: false, aspect: 0.8, ownership: p.ownership, favorite: p.wishlisted, processing: false, size: p.size ?? '', sleeve: p.sleeve ?? '',
  };
}

/** Index of all garments the user can style (owned + unpurchased products). */
export function garmentIndex(items: WardrobeItem[] = [], products: Product[] = []) {
  const map = new Map<string, Garment>();
  items.forEach((i) => map.set(`wardrobe:${i.id}`, fromItem(i)));
  products.filter((p) => p.status !== 'PURCHASED').forEach((p) => map.set(`product:${p.id}`, fromProduct(p)));
  return map;
}

export const resolveRefs = (refs: ItemRef[], index: Map<string, Garment>) =>
  refs.map((r) => index.get(`${r.kind}:${r.id}`)).filter((g): g is Garment => !!g);

export const OWNERSHIP_LABEL: Record<Ownership, string> = { OWNED: 'Own', PLANNING: 'Planning to buy', WISHLIST: 'Wishlist', NOT_YET_PURCHASED: 'Not yet purchased' };

export const colorHex = (c: string) => COLOR_MAP[c]?.hex ?? '#ccc';
export const subLabel = (s: string) => SUBCATEGORY_MAP[s]?.label ?? s;

/** Default flat-lay position for a slot: a classic top-to-toe arrangement. */
export function defaultPlacement(slot: Slot, indexInSlot: number, z: number) {
  const base: Record<Slot, { x: number; y: number; scale: number }> = {
    outerwear: { x: 30, y: 30, scale: 1 },
    top: { x: 58, y: 27, scale: 0.95 },
    bottom: { x: 50, y: 64, scale: 0.95 },
    shoes: { x: 76, y: 85, scale: 0.55 },
    accessory: { x: 22, y: 72, scale: 0.42 },
  };
  const b = base[slot];
  const offset = indexInSlot * 9;
  return { x: Math.min(92, b.x + (slot === 'accessory' ? 0 : offset)), y: Math.min(92, b.y + (slot === 'accessory' ? offset * 1.6 : offset * 0.4)), scale: b.scale, rotation: slot === 'shoes' ? -8 : 0, z };
}
