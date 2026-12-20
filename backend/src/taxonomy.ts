/**
 * FitMe garment taxonomy. Mirrored in frontend/src/lib/taxonomy.ts (and backend/src/taxonomy.ts) —
 * test/taxonomy.test.ts fails if the two copies drift apart.
 */
export const CATEGORIES = ['tops', 'bottoms', 'footwear', 'accessories'] as const;
export type Category = (typeof CATEGORIES)[number];

/** Position a garment occupies in an outfit. */
export const SLOTS = ['top', 'outerwear', 'bottom', 'shoes', 'accessory'] as const;
export type Slot = (typeof SLOTS)[number];

export interface SubcategoryMeta {
  id: string;
  label: string;
  category: Category;
  slot: Slot;
  /** 1 = very casual … 5 = formal. */
  formality: number;
}

export const SUBCATEGORIES: SubcategoryMeta[] = [
  { id: 't-shirt', label: 'T-shirt', category: 'tops', slot: 'top', formality: 1 },
  { id: 'polo', label: 'Polo shirt', category: 'tops', slot: 'top', formality: 2 },
  { id: 'casual-shirt', label: 'Casual shirt', category: 'tops', slot: 'top', formality: 3 },
  { id: 'formal-shirt', label: 'Formal shirt', category: 'tops', slot: 'top', formality: 5 },
  { id: 'oversized-shirt', label: 'Oversized shirt', category: 'tops', slot: 'top', formality: 2 },
  { id: 'hoodie', label: 'Hoodie', category: 'tops', slot: 'top', formality: 1 },
  { id: 'sweatshirt', label: 'Sweatshirt', category: 'tops', slot: 'top', formality: 1 },
  { id: 'sweater', label: 'Sweater', category: 'tops', slot: 'top', formality: 3 },
  { id: 'jacket', label: 'Jacket', category: 'tops', slot: 'outerwear', formality: 3 },
  { id: 'blazer', label: 'Blazer', category: 'tops', slot: 'outerwear', formality: 4 },
  { id: 'jeans', label: 'Jeans', category: 'bottoms', slot: 'bottom', formality: 2 },
  { id: 'chinos', label: 'Chinos', category: 'bottoms', slot: 'bottom', formality: 3 },
  { id: 'formal-trousers', label: 'Formal trousers', category: 'bottoms', slot: 'bottom', formality: 5 },
  { id: 'casual-trousers', label: 'Casual trousers', category: 'bottoms', slot: 'bottom', formality: 2 },
  { id: 'joggers', label: 'Joggers', category: 'bottoms', slot: 'bottom', formality: 1 },
  { id: 'denim-shorts', label: 'Denim shorts', category: 'bottoms', slot: 'bottom', formality: 1 },
  { id: 'shorts', label: 'Shorts', category: 'bottoms', slot: 'bottom', formality: 1 },
  { id: 'sneakers', label: 'Sneakers', category: 'footwear', slot: 'shoes', formality: 1 },
  { id: 'casual-shoes', label: 'Casual shoes', category: 'footwear', slot: 'shoes', formality: 3 },
  { id: 'formal-shoes', label: 'Formal shoes', category: 'footwear', slot: 'shoes', formality: 5 },
  { id: 'boots', label: 'Boots', category: 'footwear', slot: 'shoes', formality: 3 },
  { id: 'sandals', label: 'Sandals', category: 'footwear', slot: 'shoes', formality: 1 },
  { id: 'slippers', label: 'Slippers', category: 'footwear', slot: 'shoes', formality: 1 },
  { id: 'watch', label: 'Watch', category: 'accessories', slot: 'accessory', formality: 3 },
  { id: 'sunglasses', label: 'Sunglasses', category: 'accessories', slot: 'accessory', formality: 2 },
  { id: 'belt', label: 'Belt', category: 'accessories', slot: 'accessory', formality: 3 },
  { id: 'bag', label: 'Bag', category: 'accessories', slot: 'accessory', formality: 2 },
  { id: 'cap', label: 'Cap', category: 'accessories', slot: 'accessory', formality: 1 },
  { id: 'hat', label: 'Hat', category: 'accessories', slot: 'accessory', formality: 1 },
  { id: 'other-accessory', label: 'Other accessory', category: 'accessories', slot: 'accessory', formality: 2 },
];
export const SUBCATEGORY_IDS = SUBCATEGORIES.map((s) => s.id);
export const SUBCATEGORY_MAP: Record<string, SubcategoryMeta> = Object.fromEntries(SUBCATEGORIES.map((s) => [s.id, s]));

export type ColorFamily = 'neutral' | 'earth' | 'blue' | 'green' | 'red' | 'metal' | 'bright';
export interface ColorMeta { id: string; label: string; hex: string; neutral: boolean; family: ColorFamily }

export const COLORS: ColorMeta[] = [
  { id: 'white', label: 'White', hex: '#F7F5F0', neutral: true, family: 'neutral' },
  { id: 'cream', label: 'Cream', hex: '#EFE6D3', neutral: true, family: 'neutral' },
  { id: 'beige', label: 'Beige', hex: '#CDB894', neutral: true, family: 'earth' },
  { id: 'sand', label: 'Sand', hex: '#E3D6BF', neutral: true, family: 'earth' },
  { id: 'tan', label: 'Tan', hex: '#B48A5E', neutral: false, family: 'earth' },
  { id: 'brown', label: 'Brown', hex: '#6B4226', neutral: false, family: 'earth' },
  { id: 'olive', label: 'Olive', hex: '#6B6A48', neutral: false, family: 'green' },
  { id: 'sage', label: 'Sage', hex: '#A9B49A', neutral: false, family: 'green' },
  { id: 'green', label: 'Green', hex: '#3F6B4E', neutral: false, family: 'green' },
  { id: 'navy', label: 'Navy', hex: '#24314F', neutral: true, family: 'blue' },
  { id: 'blue', label: 'Blue', hex: '#3F5F8C', neutral: false, family: 'blue' },
  { id: 'light-blue', label: 'Light blue', hex: '#A9C1DC', neutral: false, family: 'blue' },
  { id: 'grey', label: 'Grey', hex: '#9D9A95', neutral: true, family: 'neutral' },
  { id: 'charcoal', label: 'Charcoal', hex: '#3B3C40', neutral: true, family: 'neutral' },
  { id: 'black', label: 'Black', hex: '#232323', neutral: true, family: 'neutral' },
  { id: 'burgundy', label: 'Burgundy', hex: '#6E2A30', neutral: false, family: 'red' },
  { id: 'red', label: 'Red', hex: '#A63A32', neutral: false, family: 'red' },
  { id: 'pink', label: 'Pink', hex: '#E3B5B8', neutral: false, family: 'red' },
  { id: 'yellow', label: 'Yellow', hex: '#E2C35A', neutral: false, family: 'bright' },
  { id: 'orange', label: 'Orange', hex: '#D7793F', neutral: false, family: 'bright' },
  { id: 'purple', label: 'Purple', hex: '#6B5285', neutral: false, family: 'bright' },
  { id: 'gold', label: 'Gold', hex: '#C9B48A', neutral: false, family: 'metal' },
  { id: 'silver', label: 'Silver', hex: '#C7C9CC', neutral: true, family: 'metal' },
  { id: 'multi', label: 'Multicolour', hex: '#B9A58C', neutral: false, family: 'bright' },
];
export const COLOR_IDS = COLORS.map((c) => c.id);
export const COLOR_MAP: Record<string, ColorMeta> = Object.fromEntries(COLORS.map((c) => [c.id, c]));

export const PATTERNS = ['solid', 'striped', 'checked', 'denim', 'printed', 'textured', 'graphic'] as const;
export const FITS = ['slim', 'regular', 'relaxed', 'oversized', 'tailored'] as const;
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
/** Fit types used for both garments and the user's preferred fit (fit engine + try-on hints). */
export const FIT_PREFERENCES = ['slim', 'regular', 'relaxed', 'oversized'] as const;
export type FitPreference = (typeof FIT_PREFERENCES)[number];
/** Letter sizes in order; 'custom' means the user relies on measurements. */
export const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const;
export type LetterSize = (typeof SIZES)[number];
/** Sleeve length — told to the try-on model explicitly, because product photos often hide the cuffs. */
export const SLEEVES = ['sleeveless', 'short', 'three-quarter', 'long'] as const;
export type Sleeve = (typeof SLEEVES)[number];
export const SLEEVE_LABEL: Record<Sleeve, string> = { sleeveless: 'Sleeveless', short: 'Short sleeves', 'three-quarter': '¾ sleeves', long: 'Long sleeves' };
/** What a garment type usually has; '' means it varies (e.g. casual shirts) and the user should say. */
export const DEFAULT_SLEEVE: Record<string, Sleeve> = {
  't-shirt': 'short', polo: 'short', 'formal-shirt': 'long', hoodie: 'long', sweatshirt: 'long', sweater: 'long', jacket: 'long', blazer: 'long',
};
export const hasSleeves = (subcategory: string) => SUBCATEGORY_MAP[subcategory]?.slot === 'top' || SUBCATEGORY_MAP[subcategory]?.slot === 'outerwear';

export const STYLES = ['minimal', 'classic', 'smart-casual', 'streetwear', 'sporty', 'business', 'bohemian', 'vintage'] as const;
export const GENDER_PRESENTATIONS = ['menswear', 'womenswear', 'unisex'] as const;
/** Garment measurement keys (centimetres). Chest/waist/hip are full circumference; shoulder/length/sleeve/inseam are straight lengths. */
export const GARMENT_MEASUREMENTS = ['chest', 'shoulder', 'length', 'sleeve', 'waist', 'hip', 'inseam'] as const;
export type GarmentMeasurementKey = (typeof GARMENT_MEASUREMENTS)[number];
export const OCCASIONS = ['casual', 'work', 'formal', 'party', 'travel', 'date', 'sport', 'event'] as const;
export type Occasion = (typeof OCCASIONS)[number];
export type Season = (typeof SEASONS)[number];

export const SCHEDULE_TYPES = ['work', 'casual', 'travel', 'event', 'special'] as const;
