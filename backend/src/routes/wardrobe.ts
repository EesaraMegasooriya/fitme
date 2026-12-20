import { z } from 'zod';
import type { App } from '../app.ts';
import { now, tx } from '../db.ts';
import { wardrobeDto, type WardrobeRow } from '../dto.ts';
import { requireUser } from '../lib/auth.ts';
import { badRequest, HttpError, notFound } from '../lib/errors.ts';
import { makeThumbnail, validateImage } from '../lib/images.ts';
import { readUpload } from '../lib/multipart.ts';
import { photoroomConfigured } from '../lib/photoroom.ts';
import { applyImageEdit, isNoopEdit, verifyTransparency } from '../lib/images.ts';
import sharp from 'sharp';
import { imageEditSchema } from '../lib/imageEditSchema.ts';
import { newId, readFile, relPath, removeFiles, writeFile } from '../lib/storage.ts';
import { COLOR_IDS, FITS, GARMENT_MEASUREMENTS, OCCASIONS, PATTERNS, SEASONS, SLEEVES, STYLES, SUBCATEGORY_IDS, SUBCATEGORY_MAP } from '../taxonomy.ts';
import { readProfile } from './profile.ts';

const colorEnum = z.enum(COLOR_IDS as [string, ...string[]]);
/** Garment measurements in cm (chest/waist/hip = full circumference). Used by the fit engine. */
export const MeasurementsSchema = z.partialRecord(z.enum(GARMENT_MEASUREMENTS), z.number().min(1).max(250));
export const ItemFields = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  subcategory: z.enum(SUBCATEGORY_IDS as [string, ...string[]]),
  brand: z.string().trim().max(80).default(''),
  primaryColor: colorEnum,
  secondaryColors: z.array(colorEnum).max(5).default([]),
  pattern: z.enum(PATTERNS).default('solid'),
  material: z.string().trim().max(80).default(''),
  size: z.string().trim().max(20).default(''),
  fit: z.enum(FITS).default('regular'),
  style: z.union([z.enum(STYLES), z.literal('')]).default(''),
  sleeve: z.union([z.enum(SLEEVES), z.literal('')]).default(''),
  measurements: MeasurementsSchema.default({}),
  seasons: z.array(z.enum(SEASONS)).max(4).default([]),
  occasions: z.array(z.enum(OCCASIONS)).max(8).default([]),
  purchaseDate: z.iso.date().nullable().default(null),
  purchasePrice: z.number().min(0).max(1_000_000).nullable().default(null),
  notes: z.string().max(2000).default(''),
  favorite: z.boolean().default(false),
});
const ItemPatch = ItemFields.partial();

export function getOwnedItem(app: App, userId: string, id: string) {
  const row = app.ctx.db.prepare('SELECT * FROM wardrobe_items WHERE id = ? AND user_id = ?').get(id, userId) as WardrobeRow | undefined;
  if (!row) throw notFound('Wardrobe item');
  return row;
}

/** Stores a validated original + thumbnail for a user, returning relative paths. */
export async function storeOriginal(userId: string, buffer: Buffer) {
  const img = await validateImage(buffer);
  const originalRel = relPath(userId, 'wardrobe/originals', img.ext);
  const thumbRel = relPath(userId, 'wardrobe/thumbnails', 'webp');
  await writeFile(originalRel, img.buffer); // original bytes preserved untouched
  await writeFile(thumbRel, await makeThumbnail(img.buffer));
  return { originalRel, thumbRel, width: img.width, height: img.height };
}

export default async function wardrobeRoutes(app: App) {
  const { db, bgQueue } = app.ctx;
  const uploadLimit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

  const insertItem = (userId: string, f: z.infer<typeof ItemFields>, files: { originalRel: string | null; thumbRel: string | null; width: number | null; height: number | null }, sourceProductId: string | null = null) => {
    const id = newId('itm');
    const ts = now();
    db.prepare(
      `INSERT INTO wardrobe_items (id, user_id, name, category, subcategory, brand, primary_color, secondary_colors, pattern, material, size, fit,
         seasons, occasions, purchase_date, purchase_price, notes, favorite, original_path, thumb_path, image_width, image_height, source_product_id, created_at, updated_at,
         style, measurements, sleeve)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, userId, f.name, SUBCATEGORY_MAP[f.subcategory].category, f.subcategory, f.brand, f.primaryColor, JSON.stringify(f.secondaryColors), f.pattern,
      f.material, f.size, f.fit, JSON.stringify(f.seasons), JSON.stringify(f.occasions), f.purchaseDate, f.purchasePrice, f.notes, f.favorite ? 1 : 0,
      files.originalRel, files.thumbRel, files.width, files.height, sourceProductId, ts, ts, f.style ?? '', JSON.stringify(f.measurements ?? {}), f.sleeve ?? '');
    return id;
  };
  app.decorate('insertWardrobeItem', insertItem);

  const consented = (userId: string) => readProfile(app, userId).settings.externalProcessingConsent === true;

  app.get('/api/wardrobe', async (req) => {
    const user = requireUser(req);
    const rows = db.prepare('SELECT * FROM wardrobe_items WHERE user_id = ? ORDER BY created_at DESC').all(user.id) as unknown as WardrobeRow[];
    return { items: rows.map(wardrobeDto) };
  });

  app.get('/api/wardrobe/:id', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    return { item: wardrobeDto(getOwnedItem(app, user.id, id)) };
  });

  /** Upload a garment photo with its details. Background removal starts when requested and consented. */
  app.post('/api/wardrobe', uploadLimit, async (req, reply) => {
    const user = requireUser(req);
    const { file, data } = await readUpload(req, { requireFile: true });
    const parsed = ItemFields.extend({ removeBackground: z.boolean().default(true) }).parse(data);
    if (parsed.removeBackground && !consented(user.id)) throw new HttpError(409, 'Please allow external processing before removing backgrounds', 'consent_required');
    const stored = await storeOriginal(user.id, file!);
    let id: string;
    try {
      id = insertItem(user.id, parsed, stored);
    } catch (err) {
      await removeFiles(stored.originalRel, stored.thumbRel);
      throw err;
    }
    let bgQueued = false;
    if (parsed.removeBackground && photoroomConfigured()) bgQueued = bgQueue.request(id, user.id);
    return reply.code(201).send({ item: wardrobeDto(getOwnedItem(app, user.id, id)), bgQueued });
  });

  app.patch('/api/wardrobe/:id', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    getOwnedItem(app, user.id, id);
    const p = ItemPatch.parse(req.body);
    const sets: string[] = [];
    const vals: (string | number | null)[] = [];
    const set = (col: string, v: string | number | null) => { sets.push(`${col} = ?`); vals.push(v); };
    if (p.name !== undefined) set('name', p.name);
    if (p.subcategory !== undefined) { set('subcategory', p.subcategory); set('category', SUBCATEGORY_MAP[p.subcategory].category); }
    if (p.brand !== undefined) set('brand', p.brand);
    if (p.primaryColor !== undefined) set('primary_color', p.primaryColor);
    if (p.secondaryColors !== undefined) set('secondary_colors', JSON.stringify(p.secondaryColors));
    if (p.pattern !== undefined) set('pattern', p.pattern);
    if (p.material !== undefined) set('material', p.material);
    if (p.size !== undefined) set('size', p.size);
    if (p.fit !== undefined) set('fit', p.fit);
    if (p.style !== undefined) set('style', p.style);
    if (p.sleeve !== undefined) set('sleeve', p.sleeve);
    if (p.measurements !== undefined) set('measurements', JSON.stringify(p.measurements));
    if (p.seasons !== undefined) set('seasons', JSON.stringify(p.seasons));
    if (p.occasions !== undefined) set('occasions', JSON.stringify(p.occasions));
    if (p.purchaseDate !== undefined) set('purchase_date', p.purchaseDate);
    if (p.purchasePrice !== undefined) set('purchase_price', p.purchasePrice);
    if (p.notes !== undefined) set('notes', p.notes);
    if (p.favorite !== undefined) set('favorite', p.favorite ? 1 : 0);
    if (sets.length) {
      set('updated_at', now());
      db.prepare(`UPDATE wardrobe_items SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).run(...vals, id, user.id);
    }
    return { item: wardrobeDto(getOwnedItem(app, user.id, id)) };
  });

  const deleteItems = async (userId: string, ids: string[]) => {
    const rows = ids.map((id) => getOwnedItem(app, userId, id));
    tx(db, () => {
      for (const r of rows) {
        // Remove the garment from any outfit composition that referenced it.
        const outfits = db.prepare(`SELECT o.id, o.layout FROM outfits o JOIN outfit_items oi ON oi.outfit_id = o.id WHERE oi.kind = 'wardrobe' AND oi.ref_id = ? AND o.user_id = ?`).all(r.id, userId) as { id: string; layout: string }[];
        for (const o of outfits) {
          const layout = JSON.parse(o.layout || '{}');
          delete layout[`wardrobe:${r.id}`];
          db.prepare('UPDATE outfits SET layout = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(layout), now(), o.id);
        }
        db.prepare(`DELETE FROM outfit_items WHERE kind = 'wardrobe' AND ref_id = ? AND outfit_id IN (SELECT id FROM outfits WHERE user_id = ?)`).run(r.id, userId);
        db.prepare('UPDATE products SET wardrobe_item_id = NULL WHERE wardrobe_item_id = ? AND user_id = ?').run(r.id, userId);
        db.prepare('DELETE FROM wardrobe_items WHERE id = ? AND user_id = ?').run(r.id, userId);
      }
    });
    await Promise.all(rows.map((r) => removeFiles(r.original_path, r.cutout_path, r.thumb_path)));
  };

  app.delete('/api/wardrobe/:id', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    await deleteItems(user.id, [id]);
    return { ok: true };
  });

  app.post('/api/wardrobe/bulk-delete', async (req) => {
    const user = requireUser(req);
    const { ids } = z.object({ ids: z.array(z.string()).min(1).max(200) }).parse(req.body);
    await deleteItems(user.id, [...new Set(ids)]);
    return { ok: true, deleted: ids.length };
  });

  /** Start (or retry) background removal. Idempotent while a job is pending/processing. */
  app.post('/api/wardrobe/:id/remove-background', uploadLimit, async (req, reply) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const row = getOwnedItem(app, user.id, id);
    if (!row.original_path) throw badRequest('This item has no photo to process');
    if (!consented(user.id)) throw new HttpError(409, 'Please allow external processing before removing backgrounds', 'consent_required');
    if (!photoroomConfigured()) throw new HttpError(503, 'Background removal is not configured on the server', 'not_configured');
    const queued = bgQueue.request(id, user.id);
    return reply.code(queued ? 202 : 200).send({ item: wardrobeDto(getOwnedItem(app, user.id, id)), queued, duplicate: !queued });
  });

  /** Replace the garment photo. The previous original and cutout are deleted. */
  app.post('/api/wardrobe/:id/image', uploadLimit, async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const row = getOwnedItem(app, user.id, id);
    if (row.bg_status === 'PROCESSING' || row.bg_status === 'PENDING') throw new HttpError(409, 'Wait for background removal to finish before replacing the photo', 'busy');
    const { file, data } = await readUpload(req, { requireFile: true });
    const { removeBackground } = z.object({ removeBackground: z.boolean().default(true) }).parse(data);
    if (removeBackground && !consented(user.id)) throw new HttpError(409, 'Please allow external processing before removing backgrounds', 'consent_required');
    const stored = await storeOriginal(user.id, file!);
    db.prepare(
      `UPDATE wardrobe_items SET original_path = ?, thumb_path = ?, cutout_path = NULL, image_width = ?, image_height = ?, bg_status = NULL, bg_error = NULL,
         bg_attempts = 0, image_version = image_version + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
    ).run(stored.originalRel, stored.thumbRel, stored.width, stored.height, now(), id, user.id);
    await removeFiles(row.original_path, row.cutout_path, row.thumb_path);
    let bgQueued = false;
    if (removeBackground && photoroomConfigured()) bgQueued = bgQueue.request(id, user.id);
    return { item: wardrobeDto(getOwnedItem(app, user.id, id)), bgQueued };
  });

  /**
   * Edit a garment's photos locally (no external call): rotate and flip apply to both the original
   * and the cutout so they stay consistent; the crop applies to the image the editor showed (`cropTarget`).
   */
  app.post('/api/wardrobe/:id/edit', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const row = getOwnedItem(app, user.id, id);
    if (row.bg_status === 'PROCESSING' || row.bg_status === 'PENDING') throw new HttpError(409, 'Wait for background removal to finish before editing the photo', 'busy');
    const edit = imageEditSchema.extend({ cropTarget: z.enum(['original', 'cutout']).default('original') }).parse(req.body);
    if (isNoopEdit(edit)) return { item: wardrobeDto(row) };
    const apply = async (rel: string | null, bucket: 'wardrobe/originals' | 'wardrobe/cutouts', target: 'original' | 'cutout') => {
      if (!rel) return null;
      const res = await applyImageEdit(await readFile(rel), edit, target === 'cutout' ? 'png' : 'jpeg', edit.cropTarget === target);
      const next = relPath(user.id, bucket, target === 'cutout' ? 'png' : 'jpg');
      await writeFile(next, res.data);
      return { rel: next, ...res };
    };
    const original = await apply(row.original_path, 'wardrobe/originals', 'original');
    const cutout = await apply(row.cutout_path, 'wardrobe/cutouts', 'cutout');
    const thumbSrc = cutout?.data ?? original?.data;
    const thumbRel = thumbSrc ? relPath(user.id, 'wardrobe/thumbnails', 'webp') : row.thumb_path;
    if (thumbSrc && thumbRel) await writeFile(thumbRel, await makeThumbnail(thumbSrc));
    db.prepare(`UPDATE wardrobe_items SET original_path = ?, cutout_path = ?, thumb_path = ?, image_width = ?, image_height = ?, image_version = image_version + 1, updated_at = ? WHERE id = ? AND user_id = ?`)
      .run(original?.rel ?? row.original_path, cutout?.rel ?? row.cutout_path, thumbRel, original?.width ?? row.image_width, original?.height ?? row.image_height, now(), id, user.id);
    await removeFiles(original ? row.original_path : null, cutout ? row.cutout_path : null, thumbSrc ? row.thumb_path : null);
    return { item: wardrobeDto(getOwnedItem(app, user.id, id)) };
  });

  /**
   * Save a touched-up cutout (the in-app eraser removes leftovers such as a hand or hanger).
   * Must be a PNG with transparency and the same size as the current cutout. Local only.
   */
  app.post('/api/wardrobe/:id/cutout', uploadLimit, async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const row = getOwnedItem(app, user.id, id);
    if (!row.cutout_path) throw badRequest('This item has no cutout to touch up');
    if (row.bg_status === 'PROCESSING' || row.bg_status === 'PENDING') throw new HttpError(409, 'Wait for background removal to finish first', 'busy');
    const { file } = await readUpload(req, { requireFile: true });
    const img = await validateImage(file!);
    const current = await sharp(await readFile(row.cutout_path)).metadata();
    if (img.format !== 'png' || img.width !== current.width || img.height !== current.height) throw badRequest('The edited cutout does not match the original cutout.');
    const check = await verifyTransparency(file!);
    if (!check.ok) throw badRequest('Nothing is left in the cutout — undo some of the erasing.');
    const trimmed = await sharp(file!).trim({ threshold: 1 }).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
    const cutoutRel = relPath(user.id, 'wardrobe/cutouts', 'png');
    const thumbRel = relPath(user.id, 'wardrobe/thumbnails', 'webp');
    await writeFile(cutoutRel, trimmed);
    await writeFile(thumbRel, await makeThumbnail(trimmed));
    db.prepare('UPDATE wardrobe_items SET cutout_path = ?, thumb_path = ?, image_version = image_version + 1, updated_at = ? WHERE id = ? AND user_id = ?').run(cutoutRel, thumbRel, now(), id, user.id);
    await removeFiles(row.cutout_path, row.thumb_path);
    return { item: wardrobeDto(getOwnedItem(app, user.id, id)) };
  });

  app.post('/api/wardrobe/:id/wear', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    getOwnedItem(app, user.id, id);
    const ts = now();
    db.prepare('UPDATE wardrobe_items SET wear_count = wear_count + 1, last_worn_at = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(ts, ts, id, user.id);
    return { item: wardrobeDto(getOwnedItem(app, user.id, id)) };
  });
}

declare module 'fastify' {
  interface FastifyInstance {
    insertWardrobeItem: (userId: string, f: z.infer<typeof ItemFields>, files: { originalRel: string | null; thumbRel: string | null; width: number | null; height: number | null }, sourceProductId?: string | null) => string;
  }
}
