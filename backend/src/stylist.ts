import { COLOR_MAP, SUBCATEGORY_MAP, type Occasion, type Season, type Slot } from './taxonomy.ts';

/**
 * FitMe rules-based stylist. Transparent heuristics — colour harmony,
 * formality consistency, occasion and season suitability, pattern balance,
 * personal preferences and wear freshness. Pure functions, so a future
 * AI provider can replace or re-rank candidates behind the same interface.
 */
export interface StylistGarment {
  kind: 'wardrobe' | 'product';
  id: string;
  name: string;
  subcategory: string;
  color: string;
  pattern: string;
  fit: string;
  occasions: string[];
  seasons: string[];
  favorite: boolean;
  wearCount: number;
  lastWornAt: string | null;
}

export interface StylistContext {
  preferredColors: string[];
  avoidedColors: string[];
  preferredFit: string | null;
  preferredStyles: string[];
  /** Core garment keys of saved outfits, to suggest new combinations rather than repeats. */
  savedCombos: { outfitId: string; keys: string[] }[];
  today: Date;
}

export interface Recommendation {
  id: string;
  title: string;
  occasion: Occasion;
  season: Season | null;
  items: { kind: 'wardrobe' | 'product'; id: string }[];
  score: number;
  reasons: string[];
  warnings: string[];
  usesShopping: boolean;
  matchesSavedOutfit: string | null;
}

const slotOf = (g: StylistGarment): Slot => SUBCATEGORY_MAP[g.subcategory]?.slot ?? 'accessory';
const formalityOf = (g: StylistGarment) => SUBCATEGORY_MAP[g.subcategory]?.formality ?? 2;
const keyOf = (g: StylistGarment) => `${g.kind}:${g.id}`;
const colorLabel = (c: string) => COLOR_MAP[c]?.label.toLowerCase() ?? c;

export const OCCASION_FORMALITY: Record<Occasion, number> = { casual: 1.7, work: 3.6, formal: 4.6, party: 2.6, travel: 1.6, date: 3, sport: 1, event: 3.8 };

const GOOD_PAIRS = [
  'navy|beige', 'navy|white', 'navy|grey', 'navy|tan', 'navy|brown', 'navy|cream', 'navy|light-blue', 'blue|beige', 'blue|white', 'blue|brown', 'blue|tan',
  'light-blue|beige', 'light-blue|charcoal', 'light-blue|white', 'olive|white', 'olive|cream', 'olive|black', 'olive|tan', 'olive|beige',
  'sage|beige', 'sage|white', 'sage|cream', 'sage|navy', 'burgundy|grey', 'burgundy|navy', 'burgundy|beige', 'brown|cream', 'brown|white', 'brown|blue',
  'tan|white', 'black|white', 'black|grey', 'charcoal|white', 'sand|navy', 'sand|olive', 'sand|white', 'blue|black', 'grey|white', 'pink|navy', 'pink|grey',
];
const CLASH_PAIRS = ['red|green', 'burgundy|red', 'navy|black', 'brown|black', 'olive|green', 'blue|green', 'orange|pink', 'purple|orange', 'red|pink'];
const pairIn = (list: string[], a: string, b: string) => list.includes(`${a}|${b}`) || list.includes(`${b}|${a}`);

/** 0..1 harmony between two colours. */
export function colorHarmony(a: string, b: string): number {
  if (pairIn(CLASH_PAIRS, a, b)) return 0.35;
  if (pairIn(GOOD_PAIRS, a, b)) return 1;
  const ca = COLOR_MAP[a], cb = COLOR_MAP[b];
  if (!ca || !cb) return 0.7;
  if (a === b) return ca.neutral ? 0.8 : 0.5;
  if (ca.family === 'metal' || cb.family === 'metal') return 0.85;
  if (ca.neutral && cb.neutral) return 0.9;
  if (ca.neutral || cb.neutral) return 0.86;
  if (ca.family === cb.family) return 0.62;
  const fam = new Set([ca.family, cb.family]);
  if (fam.has('earth') && fam.has('green')) return 0.82;
  if (fam.has('blue') && fam.has('earth')) return 0.88;
  return 0.55;
}

const isPatterned = (g: StylistGarment) => !['solid', 'textured'].includes(g.pattern) && !(g.pattern === 'denim' && slotOf(g) === 'bottom');

function occasionFit(g: StylistGarment, occasion: Occasion) {
  if (g.occasions.includes(occasion)) return 1;
  if (g.occasions.length === 0) return Math.max(0.3, 1 - Math.abs(formalityOf(g) - OCCASION_FORMALITY[occasion]) * 0.25);
  return 0.3;
}

export function scoreOutfit(gs: StylistGarment[], occasion: Occasion, ctx?: StylistContext) {
  const main = gs.filter((g) => slotOf(g) !== 'accessory');
  const reasons: string[] = [];
  const warnings: string[] = [];
  if (main.length < 2) return { score: 0, reasons, warnings: ['Add at least a top and a bottom'] };

  let pairSum = 0, pairs = 0, worst = 1, worstPair: [StylistGarment, StylistGarment] | null = null;
  for (let i = 0; i < main.length; i++)
    for (let j = i + 1; j < main.length; j++) {
      const h = colorHarmony(main[i].color, main[j].color);
      pairSum += h; pairs++;
      if (h < worst) { worst = h; worstPair = [main[i], main[j]]; }
    }
  const accents = new Set(main.filter((g) => !COLOR_MAP[g.color]?.neutral).map((g) => g.color));
  const color = Math.max(0, Math.min(1, pairSum / pairs - Math.max(0, accents.size - 2) * 0.12));
  if (accents.size === 0) reasons.push('A fully neutral palette that is easy to wear');
  else if (accents.size === 1) reasons.push(`Neutral base lets the ${colorLabel([...accents][0])} piece lead`);
  if (worst < 0.5 && worstPair) warnings.push(`${COLOR_MAP[worstPair[0].color]?.label ?? worstPair[0].color} and ${colorLabel(worstPair[1].color)} can compete`);
  else if (color > 0.85 && accents.size > 0) reasons.push('Strong colour harmony between pieces');

  const fs = main.map(formalityOf);
  const spread = Math.max(...fs) - Math.min(...fs);
  const avg = fs.reduce((a, b) => a + b, 0) / fs.length;
  const form = (1 - Math.min(1, spread * 0.17)) * 0.55 + (1 - Math.min(1, Math.abs(avg - OCCASION_FORMALITY[occasion]) * 0.22)) * 0.45;
  if (spread <= 1) reasons.push('Consistent level of formality');
  if (spread >= 3) {
    const lo = main.find((g) => formalityOf(g) === Math.min(...fs))!, hi = main.find((g) => formalityOf(g) === Math.max(...fs))!;
    warnings.push(`${SUBCATEGORY_MAP[lo.subcategory]?.label ?? lo.name} feels casual next to ${(SUBCATEGORY_MAP[hi.subcategory]?.label ?? hi.name).toLowerCase()}`);
  }

  const occ = main.reduce((a, g) => a + occasionFit(g, occasion), 0) / main.length;
  if (main.every((g) => g.occasions.includes(occasion))) reasons.push(`Every piece is tagged for ${occasion}`);
  else if (occ < 0.5) warnings.push(`Some pieces are not ideal for ${occasion}`);

  const patterned = main.filter(isPatterned).length;
  const pattern = patterned <= 1 ? 1 : patterned === 2 ? 0.55 : 0.25;
  if (patterned === 1) reasons.push('One pattern keeps the look focused');
  if (patterned >= 2) warnings.push('Multiple patterns — consider a solid piece');

  let personal = 0;
  if (ctx) {
    const liked = gs.filter((g) => ctx.preferredColors.includes(g.color));
    if (liked.length) { personal += 0.04 * Math.min(2, liked.length); reasons.push(`Uses your preferred ${colorLabel(liked[0].color)}`); }
    const avoided = gs.filter((g) => ctx.avoidedColors.includes(g.color));
    if (avoided.length) { personal -= 0.12 * avoided.length; warnings.push(`Includes ${colorLabel(avoided[0].color)}, which you prefer to avoid`); }
    if (ctx.preferredFit && main.some((g) => g.fit === ctx.preferredFit)) personal += 0.02;
    const recent = gs.filter((g) => g.kind === 'wardrobe' && g.lastWornAt && ctx.today.getTime() - new Date(g.lastWornAt).getTime() < 3 * 86_400_000);
    if (recent.length) { personal -= 0.05 * recent.length; warnings.push(`${recent[0].name} was worn in the last few days`); }
    if (gs.some((g) => g.favorite)) personal += 0.02;
  }

  const raw = color * 0.36 + form * 0.26 + occ * 0.24 + pattern * 0.14 + personal + (gs.some((g) => slotOf(g) === 'accessory') ? 0.02 : 0);
  const score = Math.round(Math.max(30, Math.min(98, 38 + raw * 60)));
  return { score, reasons: reasons.slice(0, 4), warnings };
}

function titleFor(gs: StylistGarment[], occasion: Occasion) {
  const top = gs.find((g) => slotOf(g) === 'top') ?? gs[0];
  const bottom = gs.find((g) => slotOf(g) === 'bottom');
  const c1 = COLOR_MAP[top.color]?.label ?? top.color;
  const c2 = bottom ? COLOR_MAP[bottom.color]?.label ?? bottom.color : '';
  const suffix: Record<Occasion, string> = { casual: 'Weekend', work: 'Workday', formal: 'Evening', party: 'Night Out', travel: 'Travel', date: 'Date', sport: 'Active', event: 'Occasion' };
  return c2 && c2 !== c1 ? `${c1} & ${c2} ${suffix[occasion]}` : `Tonal ${c1} ${suffix[occasion]}`;
}

export interface RecommendQuery { occasion: Occasion; season?: Season | null; anchorKey?: string; limit?: number }

/** Enumerates top × bottom × shoes (+ optional layer, accessory) and returns diverse, ranked outfits. */
export function recommend(all: StylistGarment[], q: RecommendQuery, ctx: StylistContext): Recommendation[] {
  const season = q.season ?? null;
  const pool = all.filter((g) => !season || g.seasons.length === 0 || g.seasons.includes(season));
  const by = (slot: Slot) => pool.filter((g) => slotOf(g) === slot);
  const tops = by('top'), bottoms = by('bottom'), shoes = by('shoes'), layers = by('outerwear'), accessories = by('accessory');
  const savedIndex = ctx.savedCombos.map((s) => ({ ...s, set: new Set(s.keys) }));
  const candidates: (Recommendation & { rank: number })[] = [];

  // Bound the search on very large wardrobes.
  const cap = <T,>(xs: T[], n: number) => xs.slice(0, n);
  for (const t of cap(tops, 40)) for (const b of cap(bottoms, 30)) for (const s of shoes.length ? cap(shoes, 20) : [null]) {
    let garments = [t, b, ...(s ? [s] : [])];
    let best = scoreOutfit(garments, q.occasion, ctx);
    if (layers.length && ['travel', 'casual', 'work', 'event'].includes(q.occasion) && season !== 'summer') {
      for (const l of layers) {
        const withLayer = scoreOutfit([...garments, l], q.occasion, ctx);
        if (withLayer.score > best.score + 1) { best = withLayer; garments = [t, b, ...(s ? [s] : []), l]; }
      }
    }
    const acc = accessories
      .filter((a) => a.occasions.length === 0 || a.occasions.includes(q.occasion) || a.subcategory === 'watch')
      .sort((a, c) => colorHarmony(c.color, garments[0].color) - colorHarmony(a.color, garments[0].color))[0];
    if (acc) { garments = [...garments, acc]; best = scoreOutfit(garments, q.occasion, ctx); }
    if (q.anchorKey && !garments.some((g) => keyOf(g) === q.anchorKey)) continue;

    const keys = garments.map(keyOf);
    const core = [t, b, s].filter(Boolean).map((g) => keyOf(g!));
    const saved = savedIndex.find((x) => core.every((k) => x.set.has(k)));
    const usesShopping = garments.some((g) => g.kind === 'product');
    const reasons = [...best.reasons];
    if (usesShopping) reasons.push('Includes a piece you have not bought yet');
    candidates.push({
      id: `${q.occasion}:${keys.join(',')}`,
      title: titleFor(garments, q.occasion),
      occasion: q.occasion,
      season,
      items: garments.map((g) => ({ kind: g.kind, id: g.id })),
      score: best.score,
      reasons,
      warnings: best.warnings,
      usesShopping,
      matchesSavedOutfit: saved?.outfitId ?? null,
      rank: best.score - (saved ? 6 : 0) - (usesShopping ? 2 : 0),
    });
  }

  candidates.sort((a, b) => b.rank - a.rank);
  const picked: typeof candidates = [];
  for (const c of candidates) {
    const core = c.items.filter((i) => ['top', 'bottom', 'shoes'].includes(slotOf(pool.find((g) => g.id === i.id && g.kind === i.kind)!))).map((i) => `${i.kind}:${i.id}`);
    const dup = picked.some((p) => p.items.filter((i) => core.includes(`${i.kind}:${i.id}`)).length >= 2);
    if (!dup) picked.push(c);
    if (picked.length >= (q.limit ?? 6)) break;
  }
  return picked.map(({ rank: _rank, ...r }) => r);
}

/** Best partners for one garment within a slot (e.g. shoes for these jeans). */
export function bestMatches(anchor: StylistGarment, all: StylistGarment[], slot: Slot, limit = 3) {
  const occ = (anchor.occasions[0] as Occasion) ?? 'casual';
  return all
    .filter((g) => slotOf(g) === slot && keyOf(g) !== keyOf(anchor))
    .map((g) => {
      const h = colorHarmony(anchor.color, g.color);
      const f = 1 - Math.min(1, Math.abs(formalityOf(anchor) - formalityOf(g)) * 0.2);
      const o = occasionFit(g, occ);
      return { kind: g.kind, id: g.id, score: Math.round(40 + (h * 0.5 + f * 0.3 + o * 0.2) * 58), reason: h >= 0.9 ? `${COLOR_MAP[g.color]?.label ?? g.color} pairs well with ${colorLabel(anchor.color)}` : 'Similar level of formality' };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Wardrobe gaps, colour palette and most versatile pieces. */
export function insights(owned: StylistGarment[]) {
  const count = (pred: (g: StylistGarment) => boolean) => owned.filter(pred).length;
  const gaps: { title: string; detail: string; subcategory: string }[] = [];
  if (!count((g) => slotOf(g) === 'top')) gaps.push({ title: 'Tops', detail: 'Add a few tops to start generating outfits.', subcategory: 't-shirt' });
  if (!count((g) => slotOf(g) === 'bottom')) gaps.push({ title: 'Bottoms', detail: 'Add trousers or jeans — every outfit needs one.', subcategory: 'jeans' });
  if (!count((g) => slotOf(g) === 'shoes')) gaps.push({ title: 'Footwear', detail: 'Shoes complete an outfit and change its formality.', subcategory: 'sneakers' });
  if (count((g) => slotOf(g) === 'top') && !count((g) => g.subcategory === 'formal-shoes')) gaps.push({ title: 'Formal footwear', detail: 'No dress shoes yet — limits work and formal outfits.', subcategory: 'formal-shoes' });
  if (count((g) => slotOf(g) === 'top') && !count((g) => slotOf(g) === 'outerwear')) gaps.push({ title: 'A versatile jacket', detail: 'A layer adds polish for travel and cooler evenings.', subcategory: 'jacket' });

  const colors = new Map<string, number>();
  owned.filter((g) => slotOf(g) !== 'accessory').forEach((g) => colors.set(g.color, (colors.get(g.color) ?? 0) + 1));
  const palette = [...colors.entries()].sort((a, b) => b[1] - a[1]).map(([color, n]) => ({
    color, count: n,
    pairsWith: [...colors.keys()].filter((c) => c !== color).sort((a, b) => colorHarmony(color, b) - colorHarmony(color, a)).slice(0, 4),
  }));

  const versatility = owned.filter((g) => slotOf(g) !== 'accessory').map((g) => {
    const partners = owned.filter((o) => slotOf(o) !== slotOf(g) && slotOf(o) !== 'accessory' && colorHarmony(g.color, o.color) >= 0.85).length;
    return { kind: g.kind, id: g.id, partners };
  }).sort((a, b) => b.partners - a.partners).slice(0, 5);

  return { gaps: gaps.slice(0, 4), palette, versatility };
}

export interface VariationQuery {
  occasion: Occasion;
  /** The current look: real garment keys "kind:id". */
  current: { kind: 'wardrobe' | 'product'; id: string }[];
  /** Slots to vary. Every other slot of the current look is kept exactly as is. */
  vary: Slot[];
  limit?: number;
}

/**
 * Variations of an existing look: keeps all items outside `vary` and swaps in
 * alternatives only for the chosen slots. Returns distinct, ranked looks.
 */
export function variations(all: StylistGarment[], q: VariationQuery, ctx: StylistContext): Recommendation[] {
  const byKey = new Map(all.map((g) => [keyOf(g), g]));
  const current = q.current.map((i) => byKey.get(`${i.kind}:${i.id}`)).filter((g): g is StylistGarment => !!g);
  const varySet = new Set(q.vary);
  const fixed = current.filter((g) => !varySet.has(slotOf(g)));
  const currentKeys = new Set(current.map(keyOf));
  const fixedKeys = new Set(fixed.map(keyOf));
  // Options per varied slot: every candidate garment in that slot (including the current one, so a single-slot change is possible).
  const options = q.vary.map((slot) => {
    const xs = all.filter((g) => slotOf(g) === slot && !fixedKeys.has(keyOf(g)));
    return xs.slice(0, 30);
  });
  if (options.every((o) => o.length === 0)) return [];

  const results: (Recommendation & { rank: number })[] = [];
  const walk = (i: number, acc: StylistGarment[]) => {
    if (results.length > 2000) return;
    if (i === options.length) {
      const garments = [...fixed, ...acc];
      const keys = garments.map(keyOf);
      if (keys.length === currentKeys.size && keys.every((k) => currentKeys.has(k))) return; // identical to the current look
      const s = scoreOutfit(garments, q.occasion, ctx);
      const usesShopping = garments.some((g) => g.kind === 'product');
      const changed = acc.filter((g) => !currentKeys.has(keyOf(g)));
      results.push({
        id: `var:${keys.join(',')}`,
        title: titleFor(garments, q.occasion),
        occasion: q.occasion,
        season: null,
        items: garments.map((g) => ({ kind: g.kind, id: g.id })),
        score: s.score,
        reasons: [changed.length ? `Swaps in ${changed.map((g) => g.name).join(' and ')}` : 'Keeps your current pieces', ...s.reasons].slice(0, 4),
        warnings: s.warnings,
        usesShopping,
        matchesSavedOutfit: null,
        rank: s.score - (usesShopping ? 2 : 0),
      });
      return;
    }
    if (options[i].length === 0) { walk(i + 1, acc); return; }
    for (const g of options[i]) walk(i + 1, [...acc, g]);
  };
  walk(0, []);
  results.sort((a, b) => b.rank - a.rank);
  return results.slice(0, q.limit ?? 6).map(({ rank: _rank, ...r }) => r);
}

const OCCASION_WORDS: [Occasion, RegExp][] = [
  ['work', /\b(work|office|meeting|business|interview|client)\b/],
  ['formal', /\b(formal|wedding|gala|black[- ]tie|ceremony)\b/],
  ['party', /\b(party|club|night ?out|drinks|bar)\b/],
  ['date', /\b(date|dinner|romantic)\b/],
  ['travel', /\b(travel|trip|flight|airport|vacation|holiday)\b/],
  ['sport', /\b(gym|sport|run|running|workout|training|hike)\b/],
  ['event', /\b(event|concert|festival|graduation)\b/],
  ['casual', /\b(casual|weekend|everyday|relaxed|errands|brunch)\b/],
];
const SEASON_WORDS: [Season, RegExp][] = [
  ['summer', /\b(summer|hot|warm)\b/], ['winter', /\b(winter|cold|snow)\b/], ['spring', /\bspring\b/], ['autumn', /\b(autumn|fall)\b/],
];
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

export interface ParsedRequest {
  occasion: Occasion;
  season: Season | null;
  limit: number;
  anchor: StylistGarment | null;
  includeShopping: boolean;
  /** Human-readable account of how the request was understood. */
  understood: string[];
}

/**
 * Small, transparent natural-language reader for stylist requests such as
 * "Create three office outfits with my blue jeans" or "What matches my white sneakers?".
 * It only ever resolves to garments that exist in `all`.
 */
export function parseStyleRequest(text: string, all: StylistGarment[]): ParsedRequest {
  const t = ` ${text.toLowerCase().replace(/[^\w\s-]/g, ' ')} `;
  const understood: string[] = [];
  const occasion = OCCASION_WORDS.find(([, re]) => re.test(t))?.[0] ?? 'casual';
  understood.push(`Occasion: ${occasion}`);
  const season = SEASON_WORDS.find(([, re]) => re.test(t))?.[0] ?? null;
  if (season) understood.push(`Season: ${season}`);
  const num = t.match(/\b(\d{1,2})\b/)?.[1] ?? Object.keys(NUMBER_WORDS).find((w) => new RegExp(`\\b${w}\\b`).test(t));
  const limit = Math.max(1, Math.min(10, num ? Number(num) || NUMBER_WORDS[num] : 3));
  understood.push(`Looks: ${limit}`);
  const includeShopping = /\b(buy|shop|shopping|wishlist|new piece|purchase)\b/.test(t);
  if (includeShopping) understood.push('Including pieces you have not bought yet');

  // Anchor: best garment whose name, subcategory and/or colour words appear in the text.
  let anchor: StylistGarment | null = null;
  let best = 0;
  for (const g of all) {
    const sub = SUBCATEGORY_MAP[g.subcategory];
    const subWords = [g.subcategory.replace(/-/g, ' '), sub?.label.toLowerCase() ?? '', g.subcategory.replace(/s$/, '')].filter(Boolean);
    const colorWords = [COLOR_MAP[g.color]?.label.toLowerCase() ?? g.color, g.color.replace(/-/g, ' ')];
    let s = 0;
    if (subWords.some((w) => w && t.includes(` ${w}`))) s += 3;
    if (s && colorWords.some((w) => t.includes(` ${w} `))) s += 2;
    const nameTokens = g.name.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
    if (nameTokens.length && nameTokens.every((w) => t.includes(w))) s += 4;
    if (g.kind === 'product') s -= 1;
    if (s > best) { best = s; anchor = g; }
  }
  if (best < 3) anchor = null;
  if (anchor) understood.push(`Built around: ${anchor.name}`);
  return { occasion, season, limit, anchor, includeShopping: includeShopping || anchor?.kind === 'product', understood };
}
