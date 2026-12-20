import { z } from 'zod';
import type { App } from '../app.ts';
import { config } from '../config.ts';
import { json, now, tx } from '../db.ts';
import { estimateFit, type BodyFitInput } from '../fit.ts';
import { requireUser } from '../lib/auth.ts';
import { badRequest, HttpError, notFound } from '../lib/errors.ts';
import type { OutfitSlot } from '../lib/images.ts';
import { newId, removeFiles } from '../lib/storage.ts';
import { tryOnProvider } from '../lib/tryon.ts';
import { DEFAULT_SLEEVE, SUBCATEGORY_MAP, type Sleeve } from '../taxonomy.ts';
import { readProfile } from './profile.ts';

export interface GenRow {
  id: string; user_id: string; photo_id: string | null; outfit_id: string | null; provider: string; model: string; status: string; phase: string;
  selection_key: string; fit_settings: string; prompt: string; person_path: string | null; input_path: string | null; external_id: string | null;
  result_path: string | null; error: string | null; error_code: string | null; favorite: number; created_at: string; updated_at: string;
  completed_at: string | null; credits_estimated: number; credits_used: number | null; settings: string;
}
export interface GenItemRow { generation_id: string; kind: 'wardrobe' | 'product'; ref_id: string; slot: string; name: string; size: string; position: number }

/** Failures after the provider accepted the job: the result may still be fetched without a new run. */
const CHECKABLE = ['timeout', 'download'];
const PHASE_LABEL: Record<string, string> = {
  preparing: 'Preparing outfit', uploading: 'Uploading images', generating: 'Generating your look', processing: 'Processing result', completed: 'Completed', failed: 'Failed',
};

export function generationDto(r: GenRow, items: GenItemRow[]) {
  return {
    id: r.id,
    provider: r.provider,
    model: r.model,
    status: r.status as 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED',
    phase: r.phase,
    phaseLabel: PHASE_LABEL[r.phase] ?? r.phase,
    photoId: r.photo_id,
    outfitId: r.outfit_id,
    items: items.sort((a, b) => a.position - b.position).map((i) => ({ kind: i.kind, id: i.ref_id, slot: i.slot, name: i.name, size: i.size })),
    fitSettings: json<Record<string, { size?: string }>>(r.fit_settings, {}),
    prompt: r.prompt,
    error: r.error,
    errorCode: r.error_code,
    /** A timed-out job may still finish at the provider; checking again is free. */
    canCheckAgain: r.status === 'FAILED' && CHECKABLE.includes(r.error_code ?? '') && !!r.external_id,
    favorite: !!r.favorite,
    personUrl: r.person_path ? `/api/media/tryons/${r.id}/person` : null,
    inputUrl: r.input_path ? `/api/media/tryons/${r.id}/input` : null,
    resultUrl: r.result_path ? `/api/media/tryons/${r.id}/result` : null,
    creditsEstimated: r.credits_estimated,
    creditsUsed: r.credits_used,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    completedAt: r.completed_at,
  };
}
export type GenerationDto = ReturnType<typeof generationDto>;

const ItemRef = z.object({ kind: z.enum(['wardrobe', 'product']), id: z.string().min(1).max(64), size: z.string().trim().max(12).optional() });
const CreateBody = z.object({
  photoId: z.string().min(1).max(64).optional(),
  items: z.array(ItemRef).max(8),
  outfitId: z.string().max(64).nullable().optional(),
  /** Pass the garment-fit styling hints to the provider (only if it accepts text instructions). */
  useFitHints: z.boolean().default(true),
  /** Must equal the server's credit estimate: proves the user saw and confirmed the cost. */
  confirmCredits: z.number().int().min(0),
});

const utcDay = () => new Date().toISOString().slice(0, 10);

export default async function tryOnRoutes(app: App) {
  const { db, tryOnQueue } = app.ctx;

  const itemsOf = (id: string) => db.prepare('SELECT * FROM tryon_generation_items WHERE generation_id = ?').all(id) as unknown as GenItemRow[];
  const getOwned = (userId: string, id: string) => {
    const r = db.prepare('SELECT * FROM tryon_generations WHERE id = ? AND user_id = ?').get(id, userId) as GenRow | undefined;
    if (!r) throw notFound('Try-on');
    return r;
  };
  const dto = (r: GenRow) => generationDto(r, itemsOf(r.id));

  /** Credits counted against budgets: actual usage when known, the estimate while in flight; failed runs are free. */
  const creditsSpent = (where: string, ...args: (string | number)[]) =>
    (db.prepare(`SELECT COALESCE(SUM(CASE WHEN credits_used IS NOT NULL THEN credits_used WHEN status IN ('PENDING','PROCESSING') THEN credits_estimated ELSE 0 END), 0) AS n FROM tryon_generations WHERE ${where}`).get(...args) as { n: number }).n;
  const budget = (userId: string) => {
    const usedToday = creditsSpent('user_id = ? AND substr(created_at, 1, 10) = ?', userId, utcDay());
    const totalUsed = creditsSpent('1 = 1');
    return {
      perGeneration: tryOnProvider().creditsPerRun(),
      dailyLimit: config.fashn.dailyCreditsPerUser,
      usedToday,
      totalBudget: config.fashn.totalCreditBudget || null,
      totalUsed,
    };
  };
  const assertBudget = (userId: string, cost: number) => {
    const b = budget(userId);
    if (b.usedToday + cost > b.dailyLimit) throw new HttpError(402, `Daily try-on limit reached (${b.dailyLimit} credits per day). It resets at 00:00 UTC.`, 'daily_limit');
    if (b.totalBudget !== null && b.totalUsed + cost > b.totalBudget) throw new HttpError(402, 'The try-on credit budget set on the server has been used up.', 'budget_exhausted');
  };

  app.get('/api/tryon/config', async (req) => {
    const user = requireUser(req);
    const p = tryOnProvider();
    return {
      provider: p.id, providerLabel: p.label, model: p.model, configured: p.configured(), capabilities: p.capabilities(), settings: p.settings(),
      budget: budget(user.id), consent: readProfile(app, user.id).settings.tryOnConsent,
    };
  });

  app.get('/api/tryon/generations', async (req) => {
    const user = requireUser(req);
    const q = z.object({ limit: z.coerce.number().int().min(1).max(100).default(40), outfitId: z.string().max(64).optional() }).parse(req.query);
    const rows = (q.outfitId
      ? db.prepare('SELECT * FROM tryon_generations WHERE user_id = ? AND outfit_id = ? ORDER BY created_at DESC LIMIT ?').all(user.id, q.outfitId, q.limit)
      : db.prepare('SELECT * FROM tryon_generations WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').all(user.id, q.limit)) as unknown as GenRow[];
    return { generations: rows.map(dto) };
  });

  app.get('/api/tryon/generations/:id', async (req) => ({ generation: dto(getOwned(requireUser(req).id, (req.params as { id: string }).id)) }));

  app.post('/api/tryon/generations', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const user = requireUser(req);
    const body = CreateBody.parse(req.body);
    const p = tryOnProvider();
    if (!p.configured()) throw new HttpError(503, 'Virtual try-on is not configured on the server yet.', 'not_configured');
    const profile = readProfile(app, user.id);
    if (!profile.settings.tryOnConsent) throw new HttpError(409, 'Please allow FitMe to send your photo to the try-on provider first.', 'consent_required');

    // Photo: explicit choice, else the preferred one.
    const photo = (body.photoId
      ? db.prepare('SELECT id, image_path FROM personal_photos WHERE id = ? AND user_id = ?').get(body.photoId, user.id)
      : db.prepare('SELECT id, image_path FROM personal_photos WHERE user_id = ? ORDER BY is_primary DESC, created_at DESC LIMIT 1').get(user.id)) as { id: string; image_path: string } | undefined;
    if (!photo) throw new HttpError(400, 'Add a full-body photo of yourself first.', 'missing_photo');
    if (!body.items.length) throw new HttpError(400, 'Select at least one garment to try on.', 'missing_garment');

    // Garments: must be owned by the user; one per slot except accessories.
    const caps = p.capabilities();
    const resolved: { kind: 'wardrobe' | 'product'; id: string; slot: OutfitSlot; name: string; size: string; hint: string | null; desc: string }[] = [];
    const seen = new Set<string>();
    const bodyFit: BodyFitInput = profile.body;
    for (const it of body.items) {
      const row = (it.kind === 'wardrobe'
        ? db.prepare('SELECT name, subcategory, size, fit, measurements, sleeve, cutout_path, original_path AS img FROM wardrobe_items WHERE id = ? AND user_id = ?').get(it.id, user.id)
        : db.prepare(`SELECT name, subcategory, size, 'regular' AS fit, measurements, sleeve, image_path AS img, catalog_id FROM products WHERE id = ? AND user_id = ?`).get(it.id, user.id)) as
        { name: string; subcategory: string; size: string; fit: string; measurements: string; sleeve: string; img: string | null; cutout_path?: string | null; catalog_id?: string | null } | undefined;
      if (!row) throw new HttpError(400, 'One of the selected garments no longer exists.', 'missing_garment');
      if (!row.img && !row.cutout_path && !row.catalog_id) throw new HttpError(400, `“${row.name}” has no photo.`, 'missing_garment');
      const slot = (SUBCATEGORY_MAP[row.subcategory]?.slot ?? 'accessory') as OutfitSlot;
      if (!caps.slots.includes(slot)) throw new HttpError(400, `The current try-on model can’t dress ${slot === 'shoes' ? 'shoes' : slot === 'accessory' ? 'accessories' : `${slot}s`}. Remove “${row.name}” to continue.`, 'unsupported_slot');
      if (slot !== 'accessory' && seen.has(slot)) throw badRequest(`Only one ${slot} can be tried on at a time.`);
      seen.add(slot);
      const size = it.size ?? row.size ?? '';
      const fit = estimateFit({ name: row.name, subcategory: row.subcategory, size, fit: row.fit, measurements: json(row.measurements, {}) }, bodyFit);
      resolved.push({ kind: it.kind, id: it.id, slot, name: row.name, size, hint: fit.promptHint, desc: garmentDescription(row.subcategory, row.sleeve) });
    }
    if (resolved.length > caps.maxGarments) throw new HttpError(400, caps.maxGarments === 1 ? 'The current try-on model dresses one garment at a time.' : `Select at most ${caps.maxGarments} garments.`, 'too_many_garments');

    const order: OutfitSlot[] = ['outerwear', 'top', 'bottom', 'shoes', 'accessory'];
    resolved.sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot));
    const selectionKey = `${photo.id}|${resolved.map((r) => `${r.kind}:${r.id}:${r.size}:${r.desc}`).join(',')}|${body.useFitHints ? 'fit' : 'nofit'}`;

    // Duplicate protection: the same look already in flight is returned instead of paying twice.
    const inflight = db.prepare(`SELECT * FROM tryon_generations WHERE user_id = ? AND selection_key = ? AND status IN ('PENDING','PROCESSING')`).get(user.id, selectionKey) as GenRow | undefined;
    if (inflight) return reply.code(200).send({ generation: dto(inflight), duplicate: true });
    const active = (db.prepare(`SELECT COUNT(*) AS n FROM tryon_generations WHERE user_id = ? AND status IN ('PENDING','PROCESSING')`).get(user.id) as { n: number }).n;
    if (active >= 2) throw new HttpError(429, 'Two try-ons are already in progress. Wait for one to finish.', 'too_many_active');

    const cost = p.creditsPerRun();
    if (body.confirmCredits !== cost) throw new HttpError(409, `This try-on uses ${cost} credit${cost === 1 ? '' : 's'}. Please confirm to continue.`, 'confirm_required');
    assertBudget(user.id, cost);

    const prompt = caps.acceptsPrompt
      ? [
          `dress the person in ${resolved.map((r) => r.desc).join(', ')}`,
          'reproduce each garment exactly as in the product image: same sleeve length, collar, pattern and colours',
          body.useFitHints ? resolved.map((r) => r.hint).filter(Boolean).join('; ') : '',
          'keep the person’s face, hair, body shape, pose and background unchanged',
        ].filter(Boolean).join('. ')
      : '';
    const outfitId = body.outfitId && db.prepare('SELECT 1 FROM outfits WHERE id = ? AND user_id = ?').get(body.outfitId, user.id) ? body.outfitId : null;
    const id = newId('gen');
    const ts = now();
    const fitSettings = Object.fromEntries(resolved.map((r) => [`${r.kind}:${r.id}`, { size: r.size }]));
    tx(db, () => {
      db.prepare(`INSERT INTO tryon_generations (id, user_id, photo_id, outfit_id, provider, model, status, phase, selection_key, fit_settings, prompt, person_path, credits_estimated, settings, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'PENDING', 'preparing', ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, user.id, photo.id, outfitId, p.id, p.model, selectionKey, JSON.stringify(fitSettings), prompt, photo.image_path, cost, JSON.stringify(p.settings()), ts, ts);
      const ins = db.prepare('INSERT INTO tryon_generation_items (generation_id, kind, ref_id, slot, name, size, position) VALUES (?, ?, ?, ?, ?, ?, ?)');
      resolved.forEach((r, i) => ins.run(id, r.kind, r.id, r.slot, r.name, r.size, i));
    });
    tryOnQueue.enqueue(id);
    return reply.code(202).send({ generation: dto(getOwned(user.id, id)) });
  });

  /** Retry a failed generation with the same inputs. This is a new paid run, so it needs confirmation again. */
  app.post('/api/tryon/generations/:id/retry', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const user = requireUser(req);
    const r = getOwned(user.id, (req.params as { id: string }).id);
    if (r.status !== 'FAILED') throw badRequest('Only failed try-ons can be retried.');
    if (!tryOnProvider().configured()) throw new HttpError(503, 'Virtual try-on is not configured on the server yet.', 'not_configured');
    if (!r.person_path) throw new HttpError(400, 'The photo used for this try-on was deleted.', 'missing_photo');
    if (r.error_code && ['missing_garment', 'unsupported_slot'].includes(r.error_code)) throw badRequest('Fix the outfit selection and generate again.');
    const { confirmCredits, skipCheck } = z.object({ confirmCredits: z.number().int(), skipCheck: z.boolean().default(false) }).parse(req.body ?? {});
    if (CHECKABLE.includes(r.error_code ?? '') && r.external_id && !skipCheck) {
      throw new HttpError(409, 'The provider may already have finished this try-on. Use “Check again” first; it is free.', 'check_first');
    }
    const cost = tryOnProvider().creditsPerRun();
    if (confirmCredits !== cost) throw new HttpError(409, `Retrying uses ${cost} credit${cost === 1 ? '' : 's'}. Please confirm to continue.`, 'confirm_required');
    assertBudget(user.id, cost);
    db.prepare(`UPDATE tryon_generations SET status = 'PENDING', phase = 'preparing', external_id = NULL, error = NULL, error_code = NULL, credits_used = NULL, credits_estimated = ?, created_at = ?, updated_at = ? WHERE id = ?`).run(cost, now(), now(), r.id);
    tryOnQueue.enqueue(r.id);
    return { generation: dto(getOwned(user.id, r.id)) };
  });

  /** Re-check a job that timed out locally; the provider may have finished it. Free: no new run is started. */
  app.post('/api/tryon/generations/:id/check', async (req) => {
    const user = requireUser(req);
    const r = getOwned(user.id, (req.params as { id: string }).id);
    if (!(r.status === 'FAILED' && CHECKABLE.includes(r.error_code ?? '') && r.external_id)) throw badRequest('There is nothing to check for this try-on.');
    db.prepare(`UPDATE tryon_generations SET status = 'PROCESSING', phase = 'generating', error = NULL, error_code = NULL, updated_at = ? WHERE id = ?`).run(now(), r.id);
    tryOnQueue.enqueue(r.id);
    return { generation: dto(getOwned(user.id, r.id)) };
  });

  app.patch('/api/tryon/generations/:id', async (req) => {
    const user = requireUser(req);
    const r = getOwned(user.id, (req.params as { id: string }).id);
    const body = z.object({ favorite: z.boolean() }).partial().parse(req.body);
    if (body.favorite !== undefined) db.prepare('UPDATE tryon_generations SET favorite = ?, updated_at = ? WHERE id = ?').run(body.favorite ? 1 : 0, now(), r.id);
    return { generation: dto(getOwned(user.id, r.id)) };
  });

  app.delete('/api/tryon/generations/:id', async (req) => {
    const user = requireUser(req);
    const r = getOwned(user.id, (req.params as { id: string }).id);
    if (r.status === 'PENDING' || r.status === 'PROCESSING') throw badRequest('Wait for this try-on to finish before deleting it.');
    tx(db, () => {
      db.prepare('UPDATE outfits SET generation_id = NULL WHERE generation_id = ?').run(r.id);
      db.prepare('DELETE FROM tryon_generations WHERE id = ?').run(r.id);
    });
    // The person photo belongs to personal_photos and is not deleted here.
    await removeFiles(r.result_path, r.input_path);
    return { ok: true };
  });
}

const SLEEVE_TEXT: Record<Sleeve, string> = {
  sleeveless: 'sleeveless',
  short: 'short-sleeve',
  'three-quarter': 'three-quarter-sleeve',
  long: 'long-sleeve (full-length sleeves down to the wrists)',
};
/**
 * A short, factual description from the item's own data: its type and sleeve length (the user's
 * setting, else the type's usual length). Sleeves are stated explicitly because product photos often
 * hide or fold the cuffs, and the model otherwise guesses.
 */
export function garmentDescription(subcategory: string, sleeve = ''): string {
  const label = (SUBCATEGORY_MAP[subcategory]?.label ?? 'garment').toLowerCase();
  const s = (sleeve || DEFAULT_SLEEVE[subcategory]) as Sleeve | undefined;
  return `the ${s ? `${SLEEVE_TEXT[s]} ` : ''}${label} shown`;
}
