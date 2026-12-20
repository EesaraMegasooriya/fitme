import type { FastifyReply } from 'fastify';
import type { App } from '../app.ts';
import { requireUser } from '../lib/auth.ts';
import { notFound } from '../lib/errors.ts';
import { mimeFor } from '../lib/images.ts';
import { readFile } from '../lib/storage.ts';

/**
 * Private image delivery. Every request is authenticated and the file is
 * looked up through a row owned by the requesting user — storage paths are
 * never exposed, and other users' images return 404.
 */
export default async function mediaRoutes(app: App) {
  const { db } = app.ctx;

  const send = async (reply: FastifyReply, rel: string | null | undefined) => {
    if (!rel) throw notFound('Image');
    let data: Buffer;
    try { data = await readFile(rel); } catch { throw notFound('Image'); }
    return reply
      .header('Cache-Control', 'private, max-age=86400')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', 'inline')
      .type(mimeFor(rel))
      .send(data);
  };

  app.get('/api/media/wardrobe/:id/:variant', async (req, reply) => {
    const user = requireUser(req);
    const { id, variant } = req.params as { id: string; variant: string };
    const col = ({ original: 'original_path', cutout: 'cutout_path', thumb: 'thumb_path' } as Record<string, string>)[variant];
    if (!col) throw notFound('Image');
    const row = db.prepare(`SELECT ${col} AS p FROM wardrobe_items WHERE id = ? AND user_id = ?`).get(id, user.id) as { p: string | null } | undefined;
    return send(reply, row?.p);
  });

  app.get('/api/media/products/:id/:variant', async (req, reply) => {
    const user = requireUser(req);
    const { id, variant } = req.params as { id: string; variant: string };
    const col = ({ image: 'image_path', thumb: 'thumb_path' } as Record<string, string>)[variant];
    if (!col) throw notFound('Image');
    const row = db.prepare(`SELECT ${col} AS p FROM products WHERE id = ? AND user_id = ?`).get(id, user.id) as { p: string | null } | undefined;
    return send(reply, row?.p);
  });

  app.get('/api/media/outfits/:id/preview', async (req, reply) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const row = db.prepare('SELECT preview_path AS p FROM outfits WHERE id = ? AND user_id = ?').get(id, user.id) as { p: string | null } | undefined;
    return send(reply, row?.p);
  });

  app.get('/api/media/tryons/:id/:variant', async (req, reply) => {
    const user = requireUser(req);
    const { id, variant } = req.params as { id: string; variant: string };
    const col = ({ person: 'person_path', result: 'result_path', input: 'input_path' } as Record<string, string>)[variant];
    if (!col) throw notFound('Image');
    const row = db.prepare(`SELECT ${col} AS p FROM tryon_generations WHERE id = ? AND user_id = ?`).get(id, user.id) as { p: string | null } | undefined;
    return send(reply, row?.p);
  });

  app.get('/api/media/photos/:id/:variant', async (req, reply) => {
    const user = requireUser(req);
    const { id, variant } = req.params as { id: string; variant: string };
    const col = ({ original: 'original_path', image: 'image_path', thumb: 'thumb_path' } as Record<string, string>)[variant];
    if (!col) throw notFound('Image');
    const row = db.prepare(`SELECT ${col} AS p FROM personal_photos WHERE id = ? AND user_id = ?`).get(id, user.id) as { p: string | null } | undefined;
    return send(reply, row?.p);
  });
}
