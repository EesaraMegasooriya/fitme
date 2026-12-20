import { z } from 'zod';
import type { App } from '../app.ts';
import { now } from '../db.ts';
import { requireUser } from '../lib/auth.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { newId } from '../lib/storage.ts';
import { SCHEDULE_TYPES } from '../taxonomy.ts';

interface Row { id: string; date: string; outfit_id: string; type: string; note: string; created_at: string; updated_at: string; outfit_name: string | null }
const dto = (r: Row) => ({ id: r.id, date: r.date, outfitId: r.outfit_id, outfitName: r.outfit_name, type: r.type, note: r.note, createdAt: r.created_at, updatedAt: r.updated_at });

const Fields = z.object({
  date: z.iso.date(),
  outfitId: z.string().min(1),
  type: z.enum(SCHEDULE_TYPES).default('casual'),
  note: z.string().max(500).default(''),
});

export default async function calendarRoutes(app: App) {
  const { db } = app.ctx;
  const SELECT = 'SELECT c.*, o.name AS outfit_name FROM calendar_entries c LEFT JOIN outfits o ON o.id = c.outfit_id';

  const get = (userId: string, id: string) => {
    const r = db.prepare(`${SELECT} WHERE c.id = ? AND c.user_id = ?`).get(id, userId) as Row | undefined;
    if (!r) throw notFound('Calendar entry');
    return r;
  };
  const assertOutfit = (userId: string, outfitId: string) => {
    if (!db.prepare('SELECT 1 FROM outfits WHERE id = ? AND user_id = ?').get(outfitId, userId)) throw badRequest('Unknown outfit');
  };

  app.get('/api/calendar', async (req) => {
    const user = requireUser(req);
    const q = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional() }).parse(req.query);
    const rows = db.prepare(`${SELECT} WHERE c.user_id = ? AND c.date >= ? AND c.date <= ? ORDER BY c.date, c.created_at`)
      .all(user.id, q.from ?? '0000-01-01', q.to ?? '9999-12-31') as unknown as Row[];
    return { entries: rows.map(dto) };
  });

  app.post('/api/calendar', async (req, reply) => {
    const user = requireUser(req);
    const f = Fields.parse(req.body);
    assertOutfit(user.id, f.outfitId);
    const id = newId('cal');
    const ts = now();
    db.prepare('INSERT INTO calendar_entries (id, user_id, date, outfit_id, type, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, user.id, f.date, f.outfitId, f.type, f.note, ts, ts);
    return reply.code(201).send({ entry: dto(get(user.id, id)) });
  });

  app.patch('/api/calendar/:id', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const cur = get(user.id, id);
    const p = Fields.partial().parse(req.body);
    if (p.outfitId) assertOutfit(user.id, p.outfitId);
    db.prepare('UPDATE calendar_entries SET date = ?, outfit_id = ?, type = ?, note = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(p.date ?? cur.date, p.outfitId ?? cur.outfit_id, p.type ?? cur.type, p.note ?? cur.note, now(), id, user.id);
    return { entry: dto(get(user.id, id)) };
  });

  app.delete('/api/calendar/:id', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    get(user.id, id);
    db.prepare('DELETE FROM calendar_entries WHERE id = ? AND user_id = ?').run(id, user.id);
    return { ok: true };
  });
}
