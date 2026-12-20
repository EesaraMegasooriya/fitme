import type { App } from '../app.ts';
import { outfitDto, type OutfitItemRow, type OutfitRow, wardrobeDto, type WardrobeRow } from '../dto.ts';
import { requireUser } from '../lib/auth.ts';
import { photoroomConfigured } from '../lib/photoroom.ts';
import { tryOnProvider } from '../lib/tryon.ts';
import { recommend } from '../stylist.ts';
import { photoDto, type PhotoRow } from './photos.ts';
import { currentSeason, loadStylistData } from './stylist.ts';
import { generationDto, type GenItemRow, type GenRow } from './tryon.ts';

/** Aggregates the signed-in user's real data for the dashboard. */
export default async function dashboardRoutes(app: App) {
  const { db } = app.ctx;
  app.get('/api/dashboard', async (req) => {
    const user = requireUser(req);
    const n = (sql: string) => (db.prepare(sql).get(user.id) as { n: number }).n;
    const stats = {
      wardrobe: n('SELECT COUNT(*) AS n FROM wardrobe_items WHERE user_id = ?'),
      outfits: n('SELECT COUNT(*) AS n FROM outfits WHERE user_id = ?'),
      favorites: n('SELECT COUNT(*) AS n FROM wardrobe_items WHERE user_id = ? AND favorite = 1') + n('SELECT COUNT(*) AS n FROM outfits WHERE user_id = ? AND favorite = 1'),
      wishlist: n(`SELECT COUNT(*) AS n FROM products WHERE user_id = ? AND wishlisted = 1 AND status = 'NOT_PURCHASED'`),
      tryOns: n(`SELECT COUNT(*) AS n FROM tryon_generations WHERE user_id = ? AND status = 'COMPLETED'`),
      processing: n(`SELECT COUNT(*) AS n FROM wardrobe_items WHERE user_id = ? AND bg_status IN ('PENDING', 'PROCESSING')`),
    };
    const recentItems = (db.prepare('SELECT * FROM wardrobe_items WHERE user_id = ? ORDER BY created_at DESC LIMIT 8').all(user.id) as unknown as WardrobeRow[]).map(wardrobeDto);
    const outfitRows = db.prepare('SELECT * FROM outfits WHERE user_id = ? ORDER BY created_at DESC LIMIT 4').all(user.id) as unknown as OutfitRow[];
    const recentOutfits = outfitRows.map((o) => outfitDto(o, db.prepare('SELECT * FROM outfit_items WHERE outfit_id = ?').all(o.id) as unknown as OutfitItemRow[]));
    const outfitsWithItems = (rows: OutfitRow[]) => rows.map((o) => outfitDto(o, db.prepare('SELECT * FROM outfit_items WHERE outfit_id = ?').all(o.id) as unknown as OutfitItemRow[]));
    const favoriteOutfits = outfitsWithItems(db.prepare('SELECT * FROM outfits WHERE user_id = ? AND favorite = 1 ORDER BY updated_at DESC LIMIT 4').all(user.id) as unknown as OutfitRow[]);
    const photoRow = db.prepare('SELECT * FROM personal_photos WHERE user_id = ? ORDER BY is_primary DESC, created_at DESC LIMIT 1').get(user.id) as PhotoRow | undefined;
    const genRows = db.prepare(`SELECT * FROM tryon_generations WHERE user_id = ? ORDER BY created_at DESC LIMIT 6`).all(user.id) as unknown as GenRow[];
    const recentTryOns = genRows.map((g) => generationDto(g, db.prepare('SELECT * FROM tryon_generation_items WHERE generation_id = ? ORDER BY position').all(g.id) as unknown as GenItemRow[]));
    const today = new Date();
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const upcoming = (db.prepare(
      `SELECT c.id, c.date, c.type, c.note, c.outfit_id, o.name AS outfit_name FROM calendar_entries c JOIN outfits o ON o.id = c.outfit_id
       WHERE c.user_id = ? AND c.date >= ? ORDER BY c.date LIMIT 5`,
    ).all(user.id, iso(today)) as { id: string; date: string; type: string; note: string; outfit_id: string; outfit_name: string }[])
      .map((r) => ({ id: r.id, date: r.date, type: r.type, note: r.note, outfitId: r.outfit_id, outfitName: r.outfit_name }));
    const { garments, ctx } = loadStylistData(app, user.id, false);
    const weekday = today.getDay() >= 1 && today.getDay() <= 5;
    const recommendations = recommend(garments, { occasion: weekday ? 'work' : 'casual', season: currentSeason(today), limit: 3 }, ctx);
    return {
      stats, recentItems, recentOutfits, favoriteOutfits, primaryPhoto: photoRow ? photoDto(photoRow) : null, recentTryOns, upcoming, recommendations,
      services: { backgroundRemoval: photoroomConfigured(), tryOn: tryOnProvider().configured() },
    };
  });
}
