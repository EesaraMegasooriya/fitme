import { z } from 'zod';
import type { App } from '../app.ts';
import { json, now } from '../db.ts';
import { requireUser } from '../lib/auth.ts';
import { COLOR_IDS, FIT_PREFERENCES, FITS, GENDER_PRESENTATIONS, OCCASIONS } from '../taxonomy.ts';

const cm = (min: number, max: number) => z.number().min(min).max(max).nullable().optional();

const sizeLabel = z.string().trim().max(12);

/**
 * Body profile: every value here is user-confirmed. Image/AI estimates (if a provider ever supplies them)
 * live separately in profiles.body_estimates and are never merged into these fields.
 */
export const BodySchema = z.object({
  units: z.enum(['metric', 'imperial']).default('metric'),
  genderPresentation: z.enum(GENDER_PRESENTATIONS).nullable().optional(),
  /** Usual letter size (XS–XXL) or a brand size such as "32" or "EU 42"; 'custom' = rely on measurements. */
  preferredSizes: z.object({ top: sizeLabel, bottom: sizeLabel, shoe: sizeLabel }).partial().optional(),
  preferredFit: z.enum(FIT_PREFERENCES).nullable().optional(),
  heightCm: cm(100, 250),
  weightKg: cm(30, 300),
  build: z.enum(['slim', 'average', 'athletic', 'muscular', 'broad', 'curvy']).nullable().optional(),
  chestCm: cm(50, 200),
  waistCm: cm(40, 200),
  hipCm: cm(50, 200),
  shoulderCm: cm(25, 80),
  inseamCm: cm(40, 120),
  neckCm: cm(25, 60),
  sleeveCm: cm(40, 100),
}).partial();

export const StyleSchema = z.object({
  preferredStyles: z.array(z.string().max(40)).max(20),
  preferredColors: z.array(z.enum(COLOR_IDS as [string, ...string[]])).max(30),
  avoidedColors: z.array(z.enum(COLOR_IDS as [string, ...string[]])).max(30),
  preferredBrands: z.array(z.string().max(60)).max(30),
  preferredFit: z.enum(FITS).nullable(),
  preferredOccasions: z.array(z.enum(OCCASIONS)).max(10),
  sizes: z.object({ top: z.string().max(12), bottom: z.string().max(12), shoe: z.string().max(12) }).partial(),
}).partial();

export const SettingsSchema = z.object({
  /** Explicit consent to send garment photos to Photoroom for background removal. */
  externalProcessingConsent: z.boolean(),
  /** Explicit consent to send person photos to FASHN for try-on (when enabled). */
  tryOnConsent: z.boolean(),
  currency: z.string().length(3),
  theme: z.enum(['light', 'dark', 'system']),
  reducedMotion: z.boolean(),
}).partial();

const DEFAULT_SETTINGS = { externalProcessingConsent: false, tryOnConsent: false, currency: 'USD', theme: 'light', reducedMotion: false };

export function readProfile(app: App, userId: string) {
  const row = app.ctx.db.prepare('SELECT body, style, settings, body_estimates, updated_at FROM profiles WHERE user_id = ?').get(userId) as
    { body: string; style: string; settings: string; body_estimates: string | null; updated_at: string } | undefined;
  const body = json<z.infer<typeof BodySchema>>(row?.body, {});
  const style = json<z.infer<typeof StyleSchema>>(row?.style, {});
  // Earlier versions kept sizes/fit under the style profile; surface them in the body profile.
  if (!body.preferredSizes && style.sizes) body.preferredSizes = style.sizes;
  if (body.preferredFit === undefined && style.preferredFit && style.preferredFit !== 'tailored') body.preferredFit = style.preferredFit as z.infer<typeof BodySchema>['preferredFit'];
  return {
    body,
    style,
    settings: { ...DEFAULT_SETTINGS, ...json<z.infer<typeof SettingsSchema>>(row?.settings, {}) },
    /** Never populated with guesses: null until a supported analysis provider produces estimates. */
    bodyEstimates: json<Record<string, number> | null>(row?.body_estimates, null),
    updatedAt: row?.updated_at ?? null,
  };
}

export default async function profileRoutes(app: App) {
  const { db } = app.ctx;

  app.get('/api/profile', async (req) => readProfile(app, requireUser(req).id));

  app.patch('/api/profile', async (req) => {
    const user = requireUser(req);
    const body = z.object({ body: BodySchema, style: StyleSchema, settings: SettingsSchema }).strict().partial().parse(req.body);
    const cur = readProfile(app, user.id);
    const next = {
      body: body.body ? { ...cur.body, ...body.body } : cur.body,
      style: body.style ? { ...cur.style, ...body.style } : cur.style,
      settings: body.settings ? { ...cur.settings, ...body.settings } : cur.settings,
    };
    db.prepare(
      `INSERT INTO profiles (user_id, body, style, settings, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET body = excluded.body, style = excluded.style, settings = excluded.settings, updated_at = excluded.updated_at`,
    ).run(user.id, JSON.stringify(next.body), JSON.stringify(next.style), JSON.stringify(next.settings), now());
    return readProfile(app, user.id);
  });
}
