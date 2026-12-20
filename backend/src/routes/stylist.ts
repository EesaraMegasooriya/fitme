import { z } from 'zod';
import type { App } from '../app.ts';
import { json } from '../db.ts';
import type { ProductRow, WardrobeRow } from '../dto.ts';
import { requireUser } from '../lib/auth.ts';
import { notFound } from '../lib/errors.ts';
import { bestMatches, insights, parseStyleRequest, recommend, scoreOutfit, variations, type StylistContext, type StylistGarment } from '../stylist.ts';
import { OCCASIONS, SEASONS, SLOTS, SUBCATEGORY_MAP } from '../taxonomy.ts';
import { readProfile } from './profile.ts';

export function currentSeason(d = new Date()): (typeof SEASONS)[number] {
  const m = d.getMonth();
  return m < 2 || m === 11 ? 'winter' : m < 5 ? 'spring' : m < 8 ? 'summer' : 'autumn';
}

export function loadStylistData(app: App, userId: string, includeShopping: boolean) {
  const { db } = app.ctx;
  const items = db.prepare('SELECT * FROM wardrobe_items WHERE user_id = ?').all(userId) as unknown as WardrobeRow[];
  const garments: StylistGarment[] = items.map((r) => ({
    kind: 'wardrobe', id: r.id, name: r.name, subcategory: r.subcategory, color: r.primary_color, pattern: r.pattern, fit: r.fit,
    occasions: json(r.occasions, []), seasons: json(r.seasons, []), favorite: !!r.favorite, wearCount: r.wear_count, lastWornAt: r.last_worn_at,
  }));
  if (includeShopping) {
    const products = db.prepare(`SELECT * FROM products WHERE user_id = ? AND status = 'NOT_PURCHASED'`).all(userId) as unknown as ProductRow[];
    garments.push(...products.map((p): StylistGarment => ({
      kind: 'product', id: p.id, name: p.name, subcategory: p.subcategory, color: p.color, pattern: p.pattern, fit: 'regular',
      occasions: [], seasons: [], favorite: !!p.wishlisted, wearCount: 0, lastWornAt: null,
    })));
  }
  const profile = readProfile(app, userId);
  const saved = db.prepare('SELECT oi.outfit_id, oi.kind, oi.ref_id, oi.ref_id FROM outfit_items oi JOIN outfits o ON o.id = oi.outfit_id WHERE o.user_id = ?').all(userId) as { outfit_id: string; kind: string; ref_id: string }[];
  const combos = new Map<string, string[]>();
  saved.forEach((s) => combos.set(s.outfit_id, [...(combos.get(s.outfit_id) ?? []), `${s.kind}:${s.ref_id}`]));
  const ctx: StylistContext = {
    preferredColors: profile.style.preferredColors ?? [],
    avoidedColors: profile.style.avoidedColors ?? [],
    preferredFit: profile.style.preferredFit ?? null,
    preferredStyles: profile.style.preferredStyles ?? [],
    savedCombos: [...combos.entries()].map(([outfitId, keys]) => ({ outfitId, keys })),
    today: new Date(),
  };
  return { garments, ctx };
}

export default async function stylistRoutes(app: App) {
  app.get('/api/stylist/recommendations', async (req) => {
    const user = requireUser(req);
    const q = z.object({
      occasion: z.enum(OCCASIONS).default('casual'),
      season: z.union([z.enum(SEASONS), z.literal('any')]).optional(),
      includeShopping: z.enum(['true', 'false']).default('false'),
      anchor: z.string().regex(/^(wardrobe|product):[\w-]+$/).optional(),
      limit: z.coerce.number().int().min(1).max(20).default(6),
    }).parse(req.query);
    const { garments, ctx } = loadStylistData(app, user.id, q.includeShopping === 'true');
    const season = q.season === 'any' ? null : q.season ?? currentSeason();
    const recommendations = recommend(garments, { occasion: q.occasion, season, anchorKey: q.anchor, limit: q.limit }, ctx);
    return { recommendations, season, engine: 'rules-v1' };
  });

  app.get('/api/stylist/matches/:id', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const { garments } = loadStylistData(app, user.id, false);
    const anchor = garments.find((g) => g.id === id);
    if (!anchor) throw notFound('Wardrobe item');
    const slot = SUBCATEGORY_MAP[anchor.subcategory]?.slot;
    const slots = (['top', 'bottom', 'shoes', 'outerwear', 'accessory'] as const).filter((s) => s !== slot);
    return { matches: Object.fromEntries(slots.map((s) => [s, bestMatches(anchor, garments, s)])) };
  });

  /** Live compatibility score for an arbitrary composition (used by the Outfit Studio). */
  app.post('/api/stylist/score', async (req) => {
    const user = requireUser(req);
    const body = z.object({
      occasion: z.enum(OCCASIONS).default('casual'),
      items: z.array(z.object({ kind: z.enum(['wardrobe', 'product']), id: z.string() })).max(20),
    }).parse(req.body);
    const { garments, ctx } = loadStylistData(app, user.id, true);
    const wanted = new Set(body.items.map((i) => `${i.kind}:${i.id}`));
    const picked = garments.filter((g) => wanted.has(`${g.kind}:${g.id}`));
    return scoreOutfit(picked, body.occasion, ctx);
  });

  app.get('/api/stylist/insights', async (req) => {
    const user = requireUser(req);
    const { garments } = loadStylistData(app, user.id, false);
    return insights(garments);
  });

  /** Variations of a look: keep every slot except the ones in `vary`. */
  app.post('/api/stylist/variations', async (req) => {
    const user = requireUser(req);
    const body = z.object({
      occasion: z.enum(OCCASIONS).default('casual'),
      items: z.array(z.object({ kind: z.enum(['wardrobe', 'product']), id: z.string() })).min(1).max(12),
      vary: z.array(z.enum(SLOTS)).min(1).max(5),
      includeShopping: z.boolean().default(false),
      limit: z.number().int().min(1).max(12).default(6),
    }).parse(req.body);
    const { garments, ctx } = loadStylistData(app, user.id, true);
    // Current items may be shopping pieces; alternatives come from the wardrobe unless shopping is included.
    const currentKeys = new Set(body.items.map((i) => `${i.kind}:${i.id}`));
    const pool = garments.filter((g) => g.kind === 'wardrobe' || body.includeShopping || currentKeys.has(`${g.kind}:${g.id}`));
    return { variations: variations(pool, { occasion: body.occasion, current: body.items, vary: body.vary, limit: body.limit }, ctx) };
  });

  /** Natural-language request, e.g. "Create three office outfits using my blue jeans". */
  app.post('/api/stylist/request', async (req) => {
    const user = requireUser(req);
    const body = z.object({ text: z.string().trim().min(3).max(300) }).parse(req.body);
    const all = loadStylistData(app, user.id, true);
    const parsed = parseStyleRequest(body.text, all.garments);
    const pool = parsed.includeShopping ? all.garments : all.garments.filter((g) => g.kind === 'wardrobe');
    let recommendations = recommend(pool, { occasion: parsed.occasion, season: parsed.season, anchorKey: parsed.anchor ? `${parsed.anchor.kind}:${parsed.anchor.id}` : undefined, limit: parsed.limit }, all.ctx);
    const notes: string[] = [];
    if (recommendations.length === 0 && parsed.season) {
      recommendations = recommend(pool, { occasion: parsed.occasion, season: null, anchorKey: parsed.anchor ? `${parsed.anchor.kind}:${parsed.anchor.id}` : undefined, limit: parsed.limit }, all.ctx);
      if (recommendations.length) notes.push(`Not enough ${parsed.season} pieces, so season was ignored.`);
    }
    if (recommendations.length < parsed.limit) notes.push(recommendations.length ? `Only ${recommendations.length} distinct look${recommendations.length === 1 ? '' : 's'} could be made from your wardrobe.` : 'Your wardrobe needs at least one top and one bottom for this request.');
    return {
      understood: parsed.understood,
      anchor: parsed.anchor ? { kind: parsed.anchor.kind, id: parsed.anchor.id, name: parsed.anchor.name } : null,
      occasion: parsed.occasion,
      recommendations,
      notes,
      engine: 'rules-v1',
    };
  });
}
