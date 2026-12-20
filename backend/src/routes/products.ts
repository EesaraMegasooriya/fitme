import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { App } from '../app.ts';
import { CATALOG, CATALOG_MAP, catalogDir, catalogImageUrl } from '../catalog.ts';
import { now, tx } from '../db.ts';
import { productDto, type ProductRow, wardrobeDto, type WardrobeRow } from '../dto.ts';
import { requireUser } from '../lib/auth.ts';
import { HttpError, notFound } from '../lib/errors.ts';
import { makeThumbnail, normalizePhoto, validateImage } from '../lib/images.ts';
import { readUpload } from '../lib/multipart.ts';
import { newId, readFile, relPath, removeFiles, writeFile } from '../lib/storage.ts';
import { COLOR_IDS, PATTERNS, SLEEVES, SUBCATEGORY_IDS, SUBCATEGORY_MAP } from '../taxonomy.ts';
import { MeasurementsSchema, storeOriginal } from './wardrobe.ts';

const ProductFields = z.object({
  name: z.string().trim().min(1).max(120),
  subcategory: z.enum(SUBCATEGORY_IDS as [string, ...string[]]),
  brand: z.string().trim().max(80).default(''),
  store: z.string().trim().max(80).default(''),
  productUrl: z.union([z.url({ protocol: /^https?$/ }).max(500), z.literal('')]).default(''),
  price: z.number().min(0).max(1_000_000).nullable().default(null),
  color: z.enum(COLOR_IDS as [string, ...string[]]),
  pattern: z.enum(PATTERNS).default('solid'),
  wishlisted: z.boolean().default(false),
  planning: z.boolean().default(false),
  size: z.string().trim().max(20).default(''),
  measurements: MeasurementsSchema.default({}),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  notes: z.string().max(2000).default(''),
});

export default async function productRoutes(app: App) {
  const { db } = app.ctx;

  const getOwned = (userId: string, id: string) => {
    const row = db.prepare('SELECT * FROM products WHERE id = ? AND user_id = ?').get(id, userId) as ProductRow | undefined;
    if (!row) throw notFound('Product');
    return row;
  };

  /** Public sample catalog (no user data). */
  app.get('/api/catalog', async () => ({
    products: CATALOG.map((p) => ({ ...p, imageUrl: catalogImageUrl(p), file: undefined })),
    notice: 'Sample catalog with illustrative prices. FitMe is not connected to a retailer.',
  }));

  app.get('/api/catalog/images/:file', async (req, reply) => {
    const { file } = req.params as { file: string };
    const product = CATALOG.find((p) => p.file === file);
    if (!product) throw notFound('Image');
    const data = await fs.readFile(path.join(catalogDir, product.file));
    return reply.header('Cache-Control', 'public, max-age=604800, immutable').type('image/webp').send(data);
  });

  app.get('/api/products', async (req) => {
    const user = requireUser(req);
    const rows = db.prepare('SELECT * FROM products WHERE user_id = ? ORDER BY created_at DESC').all(user.id) as unknown as ProductRow[];
    return { products: rows.map(productDto) };
  });

  /** Save a catalog product to the user's collection (idempotent per catalog id). */
  app.post('/api/products/from-catalog', async (req, reply) => {
    const user = requireUser(req);
    const body = z.object({ catalogId: z.string(), wishlisted: z.boolean().default(false), planning: z.boolean().default(false) }).parse(req.body);
    const c = CATALOG_MAP[body.catalogId];
    if (!c) throw notFound('Catalog product');
    const existing = db.prepare('SELECT * FROM products WHERE user_id = ? AND catalog_id = ?').get(user.id, c.id) as ProductRow | undefined;
    if (existing) {
      if (body.wishlisted && !existing.wishlisted) db.prepare('UPDATE products SET wishlisted = 1, updated_at = ? WHERE id = ?').run(now(), existing.id);
      if (body.planning && !existing.planning) db.prepare('UPDATE products SET planning = 1, updated_at = ? WHERE id = ?').run(now(), existing.id);
      return { product: productDto(getOwned(user.id, existing.id)) };
    }
    const id = newId('prd');
    const ts = now();
    db.prepare(
      `INSERT INTO products (id, user_id, catalog_id, name, category, subcategory, brand, store, price, color, pattern, wishlisted, planning, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, user.id, c.id, c.name, c.category, c.subcategory, c.brand, c.store, c.price, c.color, c.pattern, body.wishlisted ? 1 : 0, body.planning ? 1 : 0, ts, ts);
    return reply.code(201).send({ product: productDto(getOwned(user.id, id)) });
  });

  /** Add a product the user found elsewhere, with their own photo. */
  app.post('/api/products', async (req, reply) => {
    const user = requireUser(req);
    const { file, data } = await readUpload(req, { requireFile: true });
    const f = ProductFields.parse(data);
    await validateImage(file!);
    const imageRel = relPath(user.id, 'products', 'jpg');
    const thumbRel = relPath(user.id, 'products', 'webp');
    await writeFile(imageRel, await normalizePhoto(file!));
    await writeFile(thumbRel, await makeThumbnail(file!));
    const id = newId('prd');
    const ts = now();
    db.prepare(
      `INSERT INTO products (id, user_id, name, category, subcategory, brand, store, product_url, price, color, pattern, image_path, thumb_path, wishlisted, priority, notes, created_at, updated_at, planning, size, measurements)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, user.id, f.name, SUBCATEGORY_MAP[f.subcategory].category, f.subcategory, f.brand, f.store, f.productUrl, f.price, f.color, f.pattern,
      imageRel, thumbRel, f.wishlisted ? 1 : 0, f.priority, f.notes, ts, ts, f.planning ? 1 : 0, f.size, JSON.stringify(f.measurements));
    return reply.code(201).send({ product: productDto(getOwned(user.id, id)) });
  });

  app.patch('/api/products/:id', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    getOwned(user.id, id);
    const p = z.object({
      wishlisted: z.boolean(), planning: z.boolean(), priority: z.enum(['low', 'medium', 'high']), notes: z.string().max(2000), price: z.number().min(0).nullable(),
      size: z.string().trim().max(20), measurements: MeasurementsSchema, sleeve: z.union([z.enum(SLEEVES), z.literal('')]),
    }).partial().parse(req.body);
    const sets: string[] = []; const vals: (string | number | null)[] = [];
    if (p.wishlisted !== undefined) { sets.push('wishlisted = ?'); vals.push(p.wishlisted ? 1 : 0); }
    if (p.planning !== undefined) { sets.push('planning = ?'); vals.push(p.planning ? 1 : 0); }
    if (p.size !== undefined) { sets.push('size = ?'); vals.push(p.size); }
    if (p.measurements !== undefined) { sets.push('measurements = ?'); vals.push(JSON.stringify(p.measurements)); }
    if (p.sleeve !== undefined) { sets.push('sleeve = ?'); vals.push(p.sleeve); }
    if (p.priority !== undefined) { sets.push('priority = ?'); vals.push(p.priority); }
    if (p.notes !== undefined) { sets.push('notes = ?'); vals.push(p.notes); }
    if (p.price !== undefined) { sets.push('price = ?'); vals.push(p.price); }
    if (sets.length) db.prepare(`UPDATE products SET ${sets.join(', ')}, updated_at = ? WHERE id = ? AND user_id = ?`).run(...vals, now(), id, user.id);
    return { product: productDto(getOwned(user.id, id)) };
  });

  app.delete('/api/products/:id', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const row = getOwned(user.id, id);
    tx(db, () => {
      const outfits = db.prepare(`SELECT o.id, o.layout FROM outfits o JOIN outfit_items oi ON oi.outfit_id = o.id WHERE oi.kind = 'product' AND oi.ref_id = ? AND o.user_id = ?`).all(id, user.id) as { id: string; layout: string }[];
      for (const o of outfits) {
        const layout = JSON.parse(o.layout || '{}');
        delete layout[`product:${id}`];
        db.prepare('UPDATE outfits SET layout = ? WHERE id = ?').run(JSON.stringify(layout), o.id);
      }
      db.prepare(`DELETE FROM outfit_items WHERE kind = 'product' AND ref_id = ? AND outfit_id IN (SELECT id FROM outfits WHERE user_id = ?)`).run(id, user.id);
      db.prepare('DELETE FROM products WHERE id = ? AND user_id = ?').run(id, user.id);
    });
    await removeFiles(row.image_path, row.thumb_path);
    return { ok: true };
  });

  /**
   * Explicit user action: mark a product as purchased. Creates a wardrobe item
   * (copying the product photo as its original) and re-points outfits that used
   * the product to the new owned garment.
   */
  app.post('/api/products/:id/purchase', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const p = getOwned(user.id, id);
    if (p.status === 'PURCHASED') throw new HttpError(409, 'Already marked as purchased', 'already_purchased');
    const body = z.object({ size: z.string().max(20).optional(), purchasePrice: z.number().min(0).nullable().optional() }).parse(req.body ?? {});

    let source: Buffer | null = null;
    if (p.image_path) source = await readFile(p.image_path);
    else if (p.catalog_id && CATALOG_MAP[p.catalog_id]) source = await fs.readFile(path.join(catalogDir, CATALOG_MAP[p.catalog_id].file));
    const stored = source ? await storeOriginal(user.id, source) : { originalRel: null, thumbRel: null, width: null, height: null };

    const ts = now();
    const itemId = tx(db, () => {
      const newItem = app.insertWardrobeItem(user.id, {
        name: p.name, subcategory: p.subcategory, brand: p.brand, primaryColor: p.color, secondaryColors: [], pattern: p.pattern as never,
        material: '', size: body.size ?? p.size ?? '', fit: 'regular', style: '', sleeve: (p.sleeve ?? '') as (typeof SLEEVES)[number] | '', measurements: JSON.parse(p.measurements || '{}'), seasons: [], occasions: [], purchaseDate: ts.slice(0, 10),
        purchasePrice: body.purchasePrice ?? p.price, notes: p.notes, favorite: false,
      }, stored, p.id);
      db.prepare(`UPDATE products SET status = 'PURCHASED', wishlisted = 0, planning = 0, purchased_at = ?, wardrobe_item_id = ?, updated_at = ? WHERE id = ?`).run(ts, newItem, ts, p.id);
      const outfits = db.prepare(`SELECT o.id, o.layout FROM outfits o JOIN outfit_items oi ON oi.outfit_id = o.id WHERE oi.kind = 'product' AND oi.ref_id = ? AND o.user_id = ?`).all(p.id, user.id) as { id: string; layout: string }[];
      for (const o of outfits) {
        const layout = JSON.parse(o.layout || '{}');
        if (layout[`product:${p.id}`]) { layout[`wardrobe:${newItem}`] = layout[`product:${p.id}`]; delete layout[`product:${p.id}`]; }
        db.prepare('UPDATE outfits SET layout = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(layout), ts, o.id);
        db.prepare(`UPDATE outfit_items SET kind = 'wardrobe', ref_id = ? WHERE outfit_id = ? AND kind = 'product' AND ref_id = ?`).run(newItem, o.id, p.id);
      }
      return newItem;
    });
    const item = db.prepare('SELECT * FROM wardrobe_items WHERE id = ?').get(itemId) as unknown as WardrobeRow;
    return { product: productDto(getOwned(user.id, id)), item: wardrobeDto(item) };
  });
}
