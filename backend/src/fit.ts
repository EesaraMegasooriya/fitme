import { SIZES, SUBCATEGORY_MAP, type FitPreference, type GarmentMeasurementKey } from './taxonomy.ts';

/**
 * FitMe fit engine — a transparent estimate of how a garment may sit on the user.
 *
 * Basis, in order of preference:
 *   1. measurements — garment measurements compared with the user's confirmed body measurements (ease in cm);
 *   2. size — the garment's size label against the user's usual size, adjusted by the garment's cut.
 *      Labelled approximate: sizes are NOT consistent across brands.
 * Nothing here simulates drape. The optional `promptHint` is only a styling instruction for AI try-on.
 */
export type FitLevel = 'tight' | 'close' | 'regular' | 'relaxed' | 'oversized';
export const FIT_LEVELS: FitLevel[] = ['tight', 'close', 'regular', 'relaxed', 'oversized'];
export const FIT_LABEL: Record<FitLevel, string> = { tight: 'Likely tight', close: 'Close fit', regular: 'Regular fit', relaxed: 'Relaxed', oversized: 'Oversized' };

export interface GarmentFitInput {
  name: string;
  subcategory: string;
  size: string;
  /** The garment's cut, e.g. slim / regular / relaxed / oversized / tailored. */
  fit?: string;
  measurements?: Partial<Record<GarmentMeasurementKey, number>>;
}

export interface BodyFitInput {
  chestCm?: number | null; waistCm?: number | null; hipCm?: number | null; shoulderCm?: number | null;
  inseamCm?: number | null; sleeveCm?: number | null;
  preferredSizes?: { top?: string; bottom?: string; shoe?: string };
  preferredFit?: FitPreference | null;
}

export interface FitEstimate {
  level: FitLevel | null;
  label: string;
  basis: 'measurements' | 'size' | 'none';
  approximate: boolean;
  /** Size steps away from the user's usual size (size basis only). */
  sizeDelta: number | null;
  summary: string;
  notes: string[];
  /** Short wearing instruction for AI try-on providers that accept a text prompt; null when nothing to say. */
  promptHint: string | null;
}

type Group = 'top' | 'bottom' | 'shoes' | 'accessory';
const groupOf = (subcategory: string): Group => {
  const slot = SUBCATEGORY_MAP[subcategory]?.slot;
  if (slot === 'top' || slot === 'outerwear') return 'top';
  if (slot === 'bottom') return 'bottom';
  if (slot === 'shoes') return 'shoes';
  return 'accessory';
};

const clampLevel = (i: number) => FIT_LEVELS[Math.max(0, Math.min(4, Math.round(i)))];
const levelIndex = (l: FitLevel) => FIT_LEVELS.indexOf(l);
const pos = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

const LETTER_ALIASES: Record<string, string> = { XXS: 'XS', '2XL': 'XXL', XXXL: 'XXL', '3XL': 'XXL', SMALL: 'S', MEDIUM: 'M', LARGE: 'L' };
function letterIndex(size: string) {
  const s = size.trim().toUpperCase().replace(/\s+/g, '');
  const norm = LETTER_ALIASES[s] ?? s;
  const i = (SIZES as readonly string[]).indexOf(norm);
  return i >= 0 ? i : null;
}
function numericSize(size: string) {
  const m = size.trim().match(/^(?:W)?(\d{2}(?:\.\d)?)(?:\s*[x/]\s*L?\d{2})?$/i);
  return m ? Number(m[1]) : null;
}

/** Steps between garment size and usual size; numeric waist sizes count 2 units per step. */
export function sizeDelta(itemSize: string, usualSize: string | undefined): number | null {
  if (!itemSize || !usualSize) return null;
  const a = letterIndex(itemSize), b = letterIndex(usualSize);
  if (a !== null && b !== null) return a - b;
  const x = numericSize(itemSize), y = numericSize(usualSize);
  if (x !== null && y !== null) return Math.round((x - y) / 2);
  return null;
}

const CUT_SHIFT: Record<string, number> = { slim: -1, tailored: -1, regular: 0, relaxed: 1, oversized: 2 };

function byEase(ease: number, bands: [number, number, number, number]): FitLevel {
  const [tight, close, regular, relaxed] = bands;
  if (ease < tight) return 'tight';
  if (ease < close) return 'close';
  if (ease < regular) return 'regular';
  if (ease < relaxed) return 'relaxed';
  return 'oversized';
}

function hintFor(level: FitLevel, group: Group, name: string, extras: string[]): string | null {
  const what = name.trim() || (group === 'top' ? 'top' : 'trousers');
  const base: Record<FitLevel, string | null> = {
    tight: `the ${what} fits snugly and close to the body`,
    close: null,
    regular: null,
    relaxed: `the ${what} fits loosely with extra room`,
    oversized: group === 'top' ? `the ${what} is worn oversized: dropped shoulders, roomy body, longer sleeves` : `the ${what} is loose and baggy`,
  };
  const parts = [base[level], ...extras].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

export function estimateFit(garment: GarmentFitInput, body: BodyFitInput): FitEstimate {
  const group = groupOf(garment.subcategory);
  if (group === 'accessory') {
    return { level: null, label: 'Not applicable', basis: 'none', approximate: false, sizeDelta: null, summary: 'Fit estimates apply to clothing and shoes.', notes: [], promptHint: null };
  }
  const usual = group === 'top' ? body.preferredSizes?.top : group === 'bottom' ? body.preferredSizes?.bottom : body.preferredSizes?.shoe;

  if (group === 'shoes') {
    if (!garment.size || !usual) return none(garment.size ? 'Add your usual shoe size in your body profile to compare.' : 'Add this pair’s size to compare it with your usual size.');
    const same = garment.size.trim().toLowerCase() === usual.trim().toLowerCase();
    const notes = same ? ['Same as your usual shoe size.'] : [`Size ${garment.size} differs from your usual ${usual}.`, 'Shoe sizing varies by brand and country (UK/EU/US) — check the brand’s chart.'];
    return { level: same ? 'regular' : null, label: same ? 'Your usual size' : 'Different size', basis: 'size', approximate: true, sizeDelta: null, summary: notes[0], notes, promptHint: null };
  }

  const m = garment.measurements ?? {};
  const notes: string[] = [];
  const extras: string[] = [];

  // 1 — measurement basis
  let level: FitLevel | null = null;
  if (group === 'top' && pos(m.chest) && pos(body.chestCm)) {
    const ease = m.chest - body.chestCm;
    level = byEase(ease, [2, 8, 16, 26]);
    notes.push(ease >= 0 ? `About ${Math.round(ease)} cm of room around the chest.` : `About ${Math.round(-ease)} cm smaller than your chest — it will likely pull across the chest.`);
  } else if (group === 'bottom' && (pos(m.waist) && pos(body.waistCm) || pos(m.hip) && pos(body.hipCm))) {
    if (pos(m.waist) && pos(body.waistCm)) {
      const ease = m.waist - body.waistCm;
      level = byEase(ease, [0, 3, 7, 12]);
      notes.push(ease >= 0 ? `About ${Math.round(ease)} cm of room at the waist${ease >= 7 ? ' — a belt may be needed' : ''}.` : `Waist is about ${Math.round(-ease)} cm smaller than yours.`);
    }
    if (pos(m.hip) && pos(body.hipCm)) {
      const hipEase = m.hip - body.hipCm;
      const hipLevel = byEase(hipEase, [2, 6, 12, 20]);
      notes.push(hipEase >= 0 ? `About ${Math.round(hipEase)} cm of room through the hips.` : `Hips are about ${Math.round(-hipEase)} cm smaller than yours — it may feel tight on the seat and thighs.`);
      if (!level || levelIndex(hipLevel) < levelIndex(level)) level = hipLevel;
    }
  }
  if (level) {
    if (group === 'top' && pos(m.shoulder) && pos(body.shoulderCm)) {
      const d = m.shoulder - body.shoulderCm;
      if (d > 3) { notes.push(`Shoulders are ${Math.round(d)} cm wider than yours — the seams will drop past your shoulders.`); extras.push('shoulder seams drop past the shoulders'); }
      else if (d < -1.5) notes.push(`Shoulders are ${Math.round(-d)} cm narrower than yours — may restrict movement.`);
    }
    if (group === 'top' && pos(m.sleeve) && pos(body.sleeveCm)) {
      const d = m.sleeve - body.sleeveCm;
      if (d > 4) { notes.push(`Sleeves are about ${Math.round(d)} cm longer than your arm length.`); extras.push('sleeves slightly long'); }
      else if (d < -3) notes.push(`Sleeves are about ${Math.round(-d)} cm shorter than your arm length.`);
    }
    if (group === 'bottom' && pos(m.inseam) && pos(body.inseamCm)) {
      const d = m.inseam - body.inseamCm;
      if (d > 3) { notes.push('Longer than your inseam — expect stacking at the ankle.'); extras.push('hems stack at the ankle'); }
      else if (d < -3) { notes.push('Shorter than your inseam — will sit above the ankle.'); extras.push('cropped above the ankle'); }
    }
    preferenceNote(level, body.preferredFit, notes);
    return { level, label: FIT_LABEL[level], basis: 'measurements', approximate: true, sizeDelta: null, summary: `${FIT_LABEL[level]} based on the garment’s measurements.`, notes: [...notes, 'Estimate from measurements; fabric stretch and cut still affect the real fit.'], promptHint: hintFor(level, group, garment.name, extras) };
  }

  // 2 — size basis
  const delta = sizeDelta(garment.size, usual);
  if (delta === null) {
    if (!garment.size) return none('Add this item’s size (and ideally its measurements) to estimate the fit.');
    if (!usual) return none(`Add your usual ${group === 'top' ? 'top' : 'bottom'} size in your body profile to compare.`);
    return none(`Can’t compare size “${garment.size}” with your usual “${usual}”. Add garment measurements for an estimate.`);
  }
  const cut = (garment.fit ?? 'regular').toLowerCase();
  level = clampLevel(2 + delta + (CUT_SHIFT[cut] ?? 0));
  const steps = Math.abs(delta);
  const rel = delta === 0 ? `your usual size (${usual})` : `${steps === 1 ? 'one size' : `${steps} sizes`} ${delta > 0 ? 'above' : 'below'} your usual ${usual}`;
  notes.push(`Size ${garment.size} is ${rel}${cut !== 'regular' ? `, in a ${cut} cut` : ''}.`);
  if (delta > 0) {
    if (group === 'top') {
      notes.push('Shoulders may look wider, with seams sitting lower.', 'Sleeves may appear longer.', 'More room through the body.');
      extras.push(delta >= 2 ? 'sleeves noticeably long' : 'sleeves slightly long');
    } else {
      notes.push('The waist may be loose — a belt may be needed.', 'Legs may look fuller and longer.');
      extras.push('hems stack at the ankle');
    }
  } else if (delta < 0) {
    if (group === 'top') notes.push('It may appear tighter.', 'Less room in the chest and waist.', 'Sleeves and overall length may be shorter.');
    else notes.push('The waist and seat may feel snug.', 'The legs may be shorter.');
  }
  preferenceNote(level, body.preferredFit, notes);
  notes.push('Approximate: sizes vary between brands. Add the garment’s measurements for a better estimate.');
  return { level, label: FIT_LABEL[level], basis: 'size', approximate: true, sizeDelta: delta, summary: `${FIT_LABEL[level]} — size-based estimate.`, notes, promptHint: hintFor(level, group, garment.name, delta > 0 ? extras : []) };
}

function preferenceNote(level: FitLevel, preferred: FitPreference | null | undefined, notes: string[]) {
  if (!preferred) return;
  const target = ({ slim: 'close', regular: 'regular', relaxed: 'relaxed', oversized: 'oversized' } as const)[preferred];
  const d = levelIndex(level) - levelIndex(target);
  if (d >= 1) notes.push(`Looser than your preferred ${preferred} fit.`);
  else if (d <= -1) notes.push(`Tighter than your preferred ${preferred} fit.`);
}

function none(summary: string): FitEstimate {
  return { level: null, label: 'Not enough information', basis: 'none', approximate: true, sizeDelta: null, summary, notes: [summary], promptHint: null };
}
