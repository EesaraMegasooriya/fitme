import { z } from 'zod';
import type { App } from '../app.ts';
import { now, tx } from '../db.ts';
import { outfitDto, type OutfitItemRow, type OutfitRow } from '../dto.ts';
import { requireUser } from '../lib/auth.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { validateImage } from '../lib/images.ts';
import { newId, readFile, relPath, removeFiles, writeFile } from '../lib/storage.ts';
import { OCCASIONS, SEASONS } from '../taxonomy.ts';

const Placement = z.object({
  x: z.number().min(-50).max(150),
  y: z.number().min(-50).max(150),
  scale: z.number().min(0.1).max(4),
  rotation: z.number().min(-360).max(360),
  z: z.number().int().min(0).max(10_000),
});
const ItemRef = z.object({ kind: z.enum(['wardrobe', 'product']), id: z.string().min(1).max(64) });

const OutfitFields = z.object({
  name: z.string().trim().min(1, 'Name your outfit').max(120),
  occasion: z.enum(OCCASIONS).default('casual'),
  season: z.enum(SEASONS).nullable().default(null),
  tags: z.array(z.string().trim().min(1).max(30)).max(12).default([]),
  notes: z.string().max(2000).default(''),
  favorite: z.boolean().default(false),
  items: z.array(ItemRef).max(20).default([]),
  layout: z.record(z.string(), Placement).default({}),
  /** Personal photo used for try-on with this outfit. */
  photoId: z.string().max(64).nullable().default(null),
  /** Per-garment size overrides, keyed "kind:id". */
  fitSettings: z.record(z.string(), z.object({ size: z.string().trim().max(12).optional() })).default({}),
  /** A COMPLETED try-on of this outfit, shown as its preview. */
  generationId: z.string().max(64).nullable().default(null),
});

export default async function outfitRoutes(app: App) {
  const { db } = app.ctx;

  const load = (userId: string, id: string) => {
    const row = db.prepare('SELECT * FROM outfits WHERE id = ? AND user_id = ?').get(id, userId) as OutfitRow | undefined;
    if (!row) throw notFound('Outfit');
    const items = db.prepare('SELECT * FROM outfit_items WHERE outfit_id = ?').all(id) as unknown as OutfitItemRow[];
    return outfitDto(row, items);
  };

  /** Every referenced garment must belong to the user — prevents cross-user references. */
  const assertOwnership = (userId: string, items: z.infer<typeof ItemRef>[]) => {
    for (const it of items) {
      const table = it.kind === 'wardrobe' ? 'wardrobe_items' : 'products';
      const ok = db.prepare(`SELECT 1 FROM ${table} WHERE id = ? AND user_id = ?`).get(it.id, userId);
      if (!ok) throw badRequest(`Unknown ${it.kind === 'wardrobe' ? 'wardrobe item' : 'product'} in outfit`);
    }
  };

  /** Keeps only layout entries for garments in the outfit. */
  const cleanLayout = (items: z.infer<typeof ItemRef>[], layout: Record<string, z.infer<typeof Placement>>) => {
    const keys = new Set(items.map((i) => `${i.kind}:${i.id}`));
    return Object.fromEntries(Object.entries(layout).filter(([k]) => keys.has(k)));
  };

  const ownedPhoto = (userId: string, id: string | null | undefined) =>
    id ? (db.prepare('SELECT 1 FROM personal_photos WHERE id = ? AND user_id = ?').get(id, userId) ? id : null) : null;
  const ownedGeneration = (userId: string, id: string | null | undefined) =>
    id ? (db.prepare(`SELECT 1 FROM tryon_generations WHERE id = ? AND user_id = ? AND status = 'COMPLETED'`).get(id, userId) ? id : null) : null;

  const writeItems = (outfitId: string, items: z.infer<typeof ItemRef>[]) => {
    db.prepare('DELETE FROM outfit_items WHERE outfit_id = ?').run(outfitId);
    const seen = new Set<string>();
    items.forEach((it, position) => {
      const k = `${it.kind}:${it.id}`;
      if (seen.has(k)) return;
      seen.add(k);
      db.prepare('INSERT INTO outfit_items (outfit_id, kind, ref_id, position) VALUES (?, ?, ?, ?)').run(outfitId, it.kind, it.id, position);
    });
  };

  app.get('/api/outfits', async (req) => {
    const user = requireUser(req);
    const rows = db.prepare('SELECT * FROM outfits WHERE user_id = ? ORDER BY updated_at DESC').all(user.id) as unknown as OutfitRow[];
    const items = db.prepare('SELECT oi.* FROM outfit_items oi JOIN outfits o ON o.id = oi.outfit_id WHERE o.user_id = ?').all(user.id) as unknown as OutfitItemRow[];
    const by = new Map<string, OutfitItemRow[]>();
    items.forEach((i) => by.set(i.outfit_id, [...(by.get(i.outfit_id) ?? []), i]));
    return { outfits: rows.map((r) => outfitDto(r, by.get(r.id) ?? [])) };
  });

  app.get('/api/outfits/:id', async (req) => {
    const user = requireUser(req);
    return { outfit: load(user.id, (req.params as { id: string }).id) };
  });

  app.post('/api/outfits', async (req, reply) => {
    const user = requireUser(req);
    const f = OutfitFields.parse(req.body);
    assertOwnership(user.id, f.items);
    const id = newId('out');
    const ts = now();
    tx(db, () => {
      db.prepare(
        `INSERT INTO outfits (id, user_id, name, occasion, season, tags, notes, favorite, layout, created_at, updated_at, photo_id, fit_settings, generation_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, user.id, f.name, f.occasion, f.season, JSON.stringify(f.tags), f.notes, f.favorite ? 1 : 0, JSON.stringify(cleanLayout(f.items, f.layout)), ts, ts,
        ownedPhoto(user.id, f.photoId), JSON.stringify(f.fitSettings), ownedGeneration(user.id, f.generationId));
      writeItems(id, f.items);
      if (f.generationId) db.prepare('UPDATE tryon_generations SET outfit_id = ? WHERE id = ? AND user_id = ? AND outfit_id IS NULL').run(id, f.generationId, user.id);
    });
    return reply.code(201).send({ outfit: load(user.id, id) });
  });

  app.patch('/api/outfits/:id', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const cur = load(user.id, id);
    const p = OutfitFields.partial().parse(req.body);
    if (p.items) assertOwnership(user.id, p.items);
    const items = p.items ?? cur.items;
    const layout = cleanLayout(items, p.layout ?? cur.layout);
    tx(db, () => {
      db.prepare(
        `UPDATE outfits SET name = ?, occasion = ?, season = ?, tags = ?, notes = ?, favorite = ?, layout = ?, updated_at = ?, photo_id = ?, fit_settings = ?, generation_id = ? WHERE id = ? AND user_id = ?`,
      ).run(p.name ?? cur.name, p.occasion ?? cur.occasion, p.season !== undefined ? p.season : cur.season, JSON.stringify(p.tags ?? cur.tags),
        p.notes ?? cur.notes, (p.favorite ?? cur.favorite) ? 1 : 0, JSON.stringify(layout), now(),
        p.photoId !== undefined ? ownedPhoto(user.id, p.photoId) : cur.photoId,
        JSON.stringify(p.fitSettings ?? cur.fitSettings),
        p.generationId !== undefined ? ownedGeneration(user.id, p.generationId) : cur.generationId, id, user.id);
      if (p.items) writeItems(id, p.items);
      if (p.generationId) db.prepare('UPDATE tryon_generations SET outfit_id = ? WHERE id = ? AND user_id = ? AND outfit_id IS NULL').run(id, p.generationId, user.id);
    });
    return { outfit: load(user.id, id) };
  });

  /** Creates an independent copy: new outfit row, copied item references and layout. */
  app.post('/api/outfits/:id/duplicate', async (req, reply) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const src = load(user.id, id);
    const body = z.object({ name: z.string().trim().min(1).max(120).optional() }).parse(req.body ?? {});
    const newOutfitId = newId('out');
    const ts = now();
    tx(db, () => {
      db.prepare(
        `INSERT INTO outfits (id, user_id, name, occasion, season, tags, notes, favorite, layout, duplicated_from, created_at, updated_at, photo_id, fit_settings) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
      ).run(newOutfitId, user.id, body.name ?? `${src.name} (copy)`, src.occasion, src.season, JSON.stringify(src.tags), src.notes, JSON.stringify(src.layout), src.id, ts, ts,
        src.photoId, JSON.stringify(src.fitSettings));
      writeItems(newOutfitId, src.items);
    });
    // Give the copy its own preview file so later edits to either outfit never affect the other.
    const srcPreview = (db.prepare('SELECT preview_path FROM outfits WHERE id = ?').get(src.id) as { preview_path: string | null }).preview_path;
    if (srcPreview) {
      try {
        const rel = relPath(user.id, 'outfits', srcPreview.endsWith('.webp') ? 'webp' : 'png');
        await writeFile(rel, await readFile(srcPreview));
        db.prepare('UPDATE outfits SET preview_path = ?, preview_version = 1 WHERE id = ?').run(rel, newOutfitId);
      } catch { /* preview is optional; the layout is the source of truth */ }
    }
    return reply.code(201).send({ outfit: load(user.id, newOutfitId) });
  });

  app.delete('/api/outfits/:id', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const row = db.prepare('SELECT preview_path FROM outfits WHERE id = ? AND user_id = ?').get(id, user.id) as { preview_path: string | null } | undefined;
    if (!row) throw notFound('Outfit');
    db.prepare('DELETE FROM outfits WHERE id = ? AND user_id = ?').run(id, user.id);
    await removeFiles(row.preview_path);
    return { ok: true };
  });

  /** Stores the rendered PNG preview (the editable layout itself is saved separately). */
  app.put('/api/outfits/:id/preview', { bodyLimit: 8 * 1024 * 1024 }, async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const row = db.prepare('SELECT preview_path FROM outfits WHERE id = ? AND user_id = ?').get(id, user.id) as { preview_path: string | null } | undefined;
    if (!row) throw notFound('Outfit');
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || !buf.length) throw badRequest('Expected a PNG body');
    const img = await validateImage(buf);
    if (img.format !== 'png' && img.format !== 'webp') throw badRequest('Preview must be PNG or WebP');
    const rel = relPath(user.id, 'outfits', img.ext);
    await writeFile(rel, buf);
    db.prepare('UPDATE outfits SET preview_path = ?, preview_version = preview_version + 1 WHERE id = ?').run(rel, id);
    await removeFiles(row.preview_path);
    return { outfit: load(user.id, id) };
  });
}
