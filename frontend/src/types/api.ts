import type { Sleeve } from '@/lib/taxonomy';
/** DTOs returned by the FitMe API (see backend/src/dto.ts). */
export type BgStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | null;

export interface User { id: string; email: string; firstName: string; lastName: string; createdAt: string }

export interface WardrobeItem {
  id: string;
  name: string;
  category: string;
  subcategory: string;
  brand: string;
  primaryColor: string;
  secondaryColors: string[];
  pattern: string;
  material: string;
  size: string;
  fit: string;
  style: string;
  sleeve: Sleeve | '';
  measurements: GarmentMeasurements;
  seasons: string[];
  occasions: string[];
  purchaseDate: string | null;
  purchasePrice: number | null;
  notes: string;
  favorite: boolean;
  wearCount: number;
  lastWornAt: string | null;
  images: { original: string | null; cutout: string | null; thumbnail: string | null };
  imageWidth: number | null;
  imageHeight: number | null;
  backgroundRemoval: { status: BgStatus; error: string | null; attempts: number; updatedAt: string | null };
  sourceProductId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type GarmentMeasurements = Partial<Record<'chest' | 'shoulder' | 'length' | 'sleeve' | 'waist' | 'hip' | 'inseam', number>>;

export type Ownership = 'OWNED' | 'PLANNING' | 'WISHLIST' | 'NOT_YET_PURCHASED';

export interface Product {
  id: string;
  catalogId: string | null;
  name: string;
  category: string;
  subcategory: string;
  brand: string;
  store: string;
  productUrl: string;
  price: number | null;
  color: string;
  pattern: string;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  status: 'NOT_PURCHASED' | 'PURCHASED';
  ownership: Ownership;
  wishlisted: boolean;
  planning: boolean;
  size: string;
  sleeve: Sleeve | '';
  measurements: GarmentMeasurements;
  priority: 'low' | 'medium' | 'high';
  notes: string;
  purchasedAt: string | null;
  wardrobeItemId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogProduct {
  id: string; name: string; subcategory: string; category: string; brand: string; store: string;
  price: number; color: string; pattern: string; description: string; imageUrl: string;
}

export interface Placement { x: number; y: number; scale: number; rotation: number; z: number }
export interface ItemRef { kind: 'wardrobe' | 'product'; id: string }

export interface Outfit {
  id: string;
  name: string;
  occasion: string;
  season: string | null;
  tags: string[];
  notes: string;
  favorite: boolean;
  items: ItemRef[];
  layout: Record<string, Placement>;
  previewUrl: string | null;
  photoId: string | null;
  fitSettings: Record<string, { size?: string }>;
  generationId: string | null;
  tryOnUrl: string | null;
  duplicatedFrom: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarEntry {
  id: string; date: string; outfitId: string; outfitName: string | null; type: string; note: string; createdAt: string; updatedAt: string;
}

export interface Recommendation {
  id: string;
  title: string;
  occasion: string;
  season: string | null;
  items: ItemRef[];
  score: number;
  reasons: string[];
  warnings: string[];
  usesShopping: boolean;
  matchesSavedOutfit: string | null;
}

export interface BodyProfile {
  units?: 'metric' | 'imperial';
  genderPresentation?: 'menswear' | 'womenswear' | 'unisex' | null;
  preferredSizes?: { top?: string; bottom?: string; shoe?: string };
  preferredFit?: 'slim' | 'regular' | 'relaxed' | 'oversized' | null;
  heightCm?: number | null; weightKg?: number | null; build?: string | null;
  chestCm?: number | null; waistCm?: number | null; hipCm?: number | null; shoulderCm?: number | null;
  inseamCm?: number | null; neckCm?: number | null; sleeveCm?: number | null;
}
export interface StyleProfile {
  preferredStyles?: string[]; preferredColors?: string[]; avoidedColors?: string[]; preferredBrands?: string[];
  preferredFit?: string | null; preferredOccasions?: string[]; sizes?: { top?: string; bottom?: string; shoe?: string };
}
export interface Settings { externalProcessingConsent: boolean; tryOnConsent: boolean; currency: string; theme: 'light' | 'dark' | 'system'; reducedMotion: boolean }
export interface Profile { body: BodyProfile; style: StyleProfile; settings: Settings; bodyEstimates: Record<string, unknown> | null; updatedAt: string | null }

export interface Dashboard {
  stats: { wardrobe: number; outfits: number; favorites: number; wishlist: number; tryOns: number; processing: number };
  recentItems: WardrobeItem[];
  recentOutfits: Outfit[];
  favoriteOutfits: Outfit[];
  primaryPhoto: PersonalPhoto | null;
  recentTryOns: TryOnGeneration[];
  upcoming: { id: string; date: string; type: string; note: string; outfitId: string; outfitName: string }[];
  recommendations: Recommendation[];
  services: { backgroundRemoval: boolean; tryOn: boolean };
}

export interface Insights {
  gaps: { title: string; detail: string; subcategory: string }[];
  palette: { color: string; count: number; pairsWith: string[] }[];
  versatility: { kind: 'wardrobe' | 'product'; id: string; partners: number }[];
}

export interface PersonalPhoto { id: string; imageUrl: string; thumbnailUrl: string; width: number; height: number; isPrimary: boolean; createdAt: string }

export type GenerationStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
export interface TryOnGeneration {
  id: string;
  provider: string;
  model: string;
  status: GenerationStatus;
  phase: 'preparing' | 'uploading' | 'generating' | 'processing' | 'completed' | 'failed';
  phaseLabel: string;
  photoId: string | null;
  outfitId: string | null;
  items: { kind: 'wardrobe' | 'product'; id: string; slot: string; name: string; size: string }[];
  fitSettings: Record<string, { size?: string }>;
  prompt: string;
  error: string | null;
  errorCode: string | null;
  canCheckAgain: boolean;
  favorite: boolean;
  personUrl: string | null;
  inputUrl: string | null;
  resultUrl: string | null;
  creditsEstimated: number;
  creditsUsed: number | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface TryOnConfig {
  provider: string;
  providerLabel: string;
  model: string;
  configured: boolean;
  capabilities: { slots: string[]; multiGarment: 'composite' | 'single'; maxGarments: number; acceptsPrompt: boolean };
  settings: Record<string, string | number>;
  budget: { perGeneration: number; dailyLimit: number; usedToday: number; totalBudget: number | null; totalUsed: number };
  consent: boolean;
}

export type FitLevel = 'tight' | 'close' | 'regular' | 'relaxed' | 'oversized';
export interface FitEstimate {
  level: FitLevel | null;
  label: string;
  basis: 'measurements' | 'size' | 'none';
  approximate: boolean;
  sizeDelta: number | null;
  summary: string;
  notes: string[];
  promptHint: string | null;
}
