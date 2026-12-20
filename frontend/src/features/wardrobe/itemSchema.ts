import { z } from 'zod';
import { COLOR_IDS, FITS, GARMENT_MEASUREMENTS, OCCASIONS, PATTERNS, SEASONS, SLEEVES, STYLES, SUBCATEGORY_IDS } from '@/lib/taxonomy';

export const itemSchema = z.object({
  name: z.string().trim().min(1, 'Give this garment a name').max(120),
  subcategory: z.string().refine((v) => SUBCATEGORY_IDS.includes(v), 'Choose a category'),
  brand: z.string().trim().max(80),
  primaryColor: z.string().refine((v) => COLOR_IDS.includes(v), 'Choose the main colour'),
  secondaryColors: z.array(z.string()).max(5),
  pattern: z.enum(PATTERNS),
  material: z.string().trim().max(80),
  size: z.string().trim().max(20),
  fit: z.enum(FITS),
  style: z.union([z.enum(STYLES), z.literal('')]),
  /** '' = the garment type's usual length. */
  sleeve: z.union([z.enum(SLEEVES), z.literal('')]),
  /** Garment measurements in cm, as typed (blank = unknown). */
  measurements: z.partialRecord(z.enum(GARMENT_MEASUREMENTS), z.string().refine((v) => v.trim() === '' || (Number(v) >= 1 && Number(v) <= 250), 'Use cm (1–250)')),
  seasons: z.array(z.enum(SEASONS)),
  occasions: z.array(z.enum(OCCASIONS)),
  purchaseDate: z.string(),
  purchasePrice: z.string().refine((v) => v === '' || (!Number.isNaN(Number(v)) && Number(v) >= 0), 'Enter a valid price'),
  notes: z.string().max(2000),
});
export type ItemValues = z.infer<typeof itemSchema>;

export const emptyItem = (name = ''): ItemValues => ({
  name, subcategory: '', brand: '', primaryColor: '', secondaryColors: [], pattern: 'solid', material: '', size: '', fit: 'regular', style: '', sleeve: '', measurements: {},
  seasons: [], occasions: [], purchaseDate: '', purchasePrice: '', notes: '',
});

/** Form values → API payload. */
export const toPayload = (v: ItemValues) => ({
  ...v,
  measurements: Object.fromEntries(Object.entries(v.measurements ?? {}).filter(([, x]) => x && x.trim() !== '').map(([k, x]) => [k, Number(x)])),
  purchaseDate: v.purchaseDate || null,
  purchasePrice: v.purchasePrice === '' ? null : Number(v.purchasePrice),
});

/** Measurements stored as numbers → form strings. */
export const measurementsToForm = (m: Record<string, number> | undefined) => Object.fromEntries(Object.entries(m ?? {}).map(([k, v]) => [k, String(v)])) as ItemValues['measurements'];
