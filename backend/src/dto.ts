import { json } from './db.ts';
import { CATALOG_MAP, catalogImageUrl } from './catalog.ts';

export interface WardrobeRow {
  id: string; user_id: string; name: string; category: string; subcategory: string; brand: string;
  primary_color: string; secondary_colors: string; pattern: string; material: string; size: string; fit: string;
  seasons: string; occasions: string; purchase_date: string | null; purchase_price: number | null; notes: string;
  favorite: number; wear_count: number; last_worn_at: string | null;
  original_path: string | null; cutout_path: string | null; thumb_path: string | null;
  image_width: number | null; image_height: number | null;
  bg_status: string | null; bg_error: string | null; bg_attempts: number; bg_updated_at: string | null;
  image_version: number; source_product_id: string | null; created_at: string; updated_at: string;
  style: string; measurements: string; sleeve: string;
}

export function wardrobeDto(r: WardrobeRow) {
  const v = r.image_version;
  const media = (variant: string) => `/api/media/wardrobe/${r.id}/${variant}?v=${v}`;
  return {
    id: r.id,
    name: r.name,
    category: r.category,
    subcategory: r.subcategory,
    brand: r.brand,
    primaryColor: r.primary_color,
    secondaryColors: json<string[]>(r.secondary_colors, []),
    pattern: r.pattern,
    material: r.material,
    size: r.size,
    fit: r.fit,
    style: r.style ?? '',
    sleeve: r.sleeve ?? '',
    measurements: json<Record<string, number>>(r.measurements, {}),
    seasons: json<string[]>(r.seasons, []),
    occasions: json<string[]>(r.occasions, []),
    purchaseDate: r.purchase_date,
    purchasePrice: r.purchase_price,
    notes: r.notes,
    favorite: !!r.favorite,
    wearCount: r.wear_count,
    lastWornAt: r.last_worn_at,
    images: {
      original: r.original_path ? media('original') : null,
      cutout: r.cutout_path ? media('cutout') : null,
      thumbnail: r.thumb_path ? media('thumb') : null,
    },
    imageWidth: r.image_width,
    imageHeight: r.image_height,
    backgroundRemoval: { status: r.bg_status, error: r.bg_error, attempts: r.bg_attempts, updatedAt: r.bg_updated_at },
    sourceProductId: r.source_product_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
export type WardrobeDto = ReturnType<typeof wardrobeDto>;

export interface ProductRow {
  id: string; user_id: string; catalog_id: string | null; name: string; category: string; subcategory: string;
  brand: string; store: string; product_url: string; price: number | null; color: string; pattern: string;
  image_path: string | null; image_url: string | null; thumb_path: string | null; status: string; wishlisted: number;
  priority: string; notes: string; purchased_at: string | null; wardrobe_item_id: string | null; created_at: string; updated_at: string;
  planning: number; size: string; measurements: string; sleeve: string;
}

export function productDto(r: ProductRow) {
  const cat = r.catalog_id ? CATALOG_MAP[r.catalog_id] : undefined;
  const image = r.image_path ? `/api/media/products/${r.id}/image` : cat ? catalogImageUrl(cat) : r.image_url;
  const thumb = r.thumb_path ? `/api/media/products/${r.id}/thumb` : image;
  return {
    id: r.id,
    catalogId: r.catalog_id,
    name: r.name,
    category: r.category,
    subcategory: r.subcategory,
    brand: r.brand,
    store: r.store,
    productUrl: r.product_url,
    price: r.price,
    color: r.color,
    pattern: r.pattern,
    imageUrl: image,
    thumbnailUrl: thumb,
    status: r.status as 'NOT_PURCHASED' | 'PURCHASED',
    /** OWNED = purchased and moved into the wardrobe. PLANNING outranks WISHLIST. Never set automatically. */
    ownership: (r.status === 'PURCHASED' ? 'OWNED' : r.planning ? 'PLANNING' : r.wishlisted ? 'WISHLIST' : 'NOT_YET_PURCHASED') as 'OWNED' | 'PLANNING' | 'WISHLIST' | 'NOT_YET_PURCHASED',
    wishlisted: !!r.wishlisted,
    planning: !!r.planning,
    size: r.size ?? '',
    measurements: json<Record<string, number>>(r.measurements, {}),
    sleeve: r.sleeve ?? '',
    priority: r.priority,
    notes: r.notes,
    purchasedAt: r.purchased_at,
    wardrobeItemId: r.wardrobe_item_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
export type ProductDto = ReturnType<typeof productDto>;

export interface OutfitRow {
  id: string; user_id: string; name: string; occasion: string; season: string | null; tags: string; notes: string;
  favorite: number; layout: string; preview_path: string | null; preview_version: number; duplicated_from: string | null;
  created_at: string; updated_at: string;
  photo_id: string | null; fit_settings: string; generation_id: string | null;
}
export interface OutfitItemRow { outfit_id: string; kind: 'wardrobe' | 'product'; ref_id: string; position: number }

export interface Placement { x: number; y: number; scale: number; rotation: number; z: number }

export function outfitDto(r: OutfitRow, items: OutfitItemRow[]) {
  return {
    id: r.id,
    name: r.name,
    occasion: r.occasion,
    season: r.season,
    tags: json<string[]>(r.tags, []),
    notes: r.notes,
    favorite: !!r.favorite,
    items: items.sort((a, b) => a.position - b.position).map((i) => ({ kind: i.kind, id: i.ref_id })),
    layout: json<Record<string, Placement>>(r.layout, {}),
    previewUrl: r.preview_path ? `/api/media/outfits/${r.id}/preview?v=${r.preview_version}` : null,
    duplicatedFrom: r.duplicated_from,
    photoId: r.photo_id ?? null,
    fitSettings: json<Record<string, { size?: string }>>(r.fit_settings, {}),
    /** Latest completed try-on linked to this outfit (only ever set to a COMPLETED generation). */
    generationId: r.generation_id ?? null,
    tryOnUrl: r.generation_id ? `/api/media/tryons/${r.generation_id}/result` : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
export type OutfitDto = ReturnType<typeof outfitDto>;
