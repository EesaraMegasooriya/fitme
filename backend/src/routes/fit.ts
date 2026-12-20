import { z } from 'zod';
import type { App } from '../app.ts';
import { json } from '../db.ts';
import { estimateFit } from '../fit.ts';
import { requireUser } from '../lib/auth.ts';
import { readProfile } from './profile.ts';

/** Fit estimates for garments the user owns or saved (optionally at a different size, e.g. before buying). */
export default async function fitRoutes(app: App) {
  const { db } = app.ctx;
  app.post('/api/fit/estimate', async (req) => {
    const user = requireUser(req);
    const { items } = z.object({ items: z.array(z.object({ kind: z.enum(['wardrobe', 'product']), id: z.string().max(64), size: z.string().trim().max(12).optional() })).max(20) }).parse(req.body);
    const body = readProfile(app, user.id).body;
    const estimates: Record<string, ReturnType<typeof estimateFit>> = {};
    for (const it of items) {
      const row = (it.kind === 'wardrobe'
        ? db.prepare('SELECT name, subcategory, size, fit, measurements FROM wardrobe_items WHERE id = ? AND user_id = ?').get(it.id, user.id)
        : db.prepare(`SELECT name, subcategory, size, 'regular' AS fit, measurements FROM products WHERE id = ? AND user_id = ?`).get(it.id, user.id)) as
        { name: string; subcategory: string; size: string; fit: string; measurements: string } | undefined;
      if (!row) continue;
      estimates[`${it.kind}:${it.id}`] = estimateFit({ name: row.name, subcategory: row.subcategory, size: it.size ?? row.size, fit: row.fit, measurements: json(row.measurements, {}) }, body);
    }
    return { estimates, profileComplete: { sizes: !!(body.preferredSizes?.top || body.preferredSizes?.bottom), measurements: !!(body.chestCm || body.waistCm) } };
  });
}
