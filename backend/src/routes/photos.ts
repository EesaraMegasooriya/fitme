import type { App } from '../app.ts';
import { now, tx } from '../db.ts';
import { requireUser } from '../lib/auth.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { applyImageEdit, isNoopEdit, preparePersonalPhoto, validateImage } from '../lib/images.ts';
import { imageEditSchema } from '../lib/imageEditSchema.ts';
import { readUpload } from '../lib/multipart.ts';
import { newId, readFile, relPath, removeFiles, writeFile } from '../lib/storage.ts';

export interface PhotoRow { id: string; user_id: string; original_path: string; image_path: string; thumb_path: string; width: number; height: number; is_primary: number; created_at: string }

const MAX_PHOTOS = 12;

// The file name changes on every edit, so it doubles as a cache-busting version.
const ver = (rel: string) => rel.split('/').pop()!.split('.')[0];
export const photoDto = (r: PhotoRow) => ({
  id: r.id,
  imageUrl: `/api/media/photos/${r.id}/image?v=${ver(r.image_path)}`,
  thumbnailUrl: `/api/media/photos/${r.id}/thumb?v=${ver(r.thumb_path)}`,
  width: r.width,
  height: r.height,
  isPrimary: !!r.is_primary,
  createdAt: r.created_at,
});

/** Personal (full-body) photos used for try-on. Private: only the owner can list or load them. */
export default async function photoRoutes(app: App) {
  const { db } = app.ctx;
  const list = (userId: string) => (db.prepare('SELECT * FROM personal_photos WHERE user_id = ? ORDER BY is_primary DESC, created_at DESC').all(userId) as unknown as PhotoRow[]).map(photoDto);

  app.get('/api/photos', async (req) => ({ photos: list(requireUser(req).id) }));

  app.post('/api/photos', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const user = requireUser(req);
    const count = (db.prepare('SELECT COUNT(*) AS n FROM personal_photos WHERE user_id = ?').get(user.id) as { n: number }).n;
    if (count >= MAX_PHOTOS) throw badRequest(`You can keep up to ${MAX_PHOTOS} photos. Delete one first.`);
    const { file } = await readUpload(req, { requireFile: true });
    const img = await validateImage(file!);
    if (img.width < 256 || img.height < 384) throw badRequest('Photo is too small for try-on (minimum 256 × 384 px).');
    const prepared = await preparePersonalPhoto(file!);
    const id = newId('pho');
    const original = relPath(user.id, 'photos/originals', img.ext);
    const display = relPath(user.id, 'photos/display', 'jpg');
    const thumb = relPath(user.id, 'photos/display', 'webp');
    await writeFile(original, file!);
    await writeFile(display, prepared.display);
    await writeFile(thumb, prepared.thumb);
    db.prepare('INSERT INTO personal_photos (id, user_id, original_path, image_path, thumb_path, width, height, is_primary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, user.id, original, display, thumb, prepared.width, prepared.height, count === 0 ? 1 : 0, now());
    const photo = photoDto(db.prepare('SELECT * FROM personal_photos WHERE id = ?').get(id) as unknown as PhotoRow);
    return reply.code(201).send({ photo, hints: prepared.hints });
  });

  /** Crop / rotate / flip the photo used for try-on (local only). The uploaded original is kept as-is. */
  app.post('/api/photos/:id/edit', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const row = db.prepare('SELECT * FROM personal_photos WHERE id = ? AND user_id = ?').get(id, user.id) as PhotoRow | undefined;
    if (!row) throw notFound('Photo');
    const busy = db.prepare(`SELECT COUNT(*) AS n FROM tryon_generations WHERE photo_id = ? AND status IN ('PENDING','PROCESSING')`).get(id) as { n: number };
    if (busy.n) throw badRequest('This photo is being used by a try-on in progress. Try again when it finishes.');
    const edit = imageEditSchema.parse(req.body);
    if (isNoopEdit(edit)) return { photo: photoDto(row) };
    const edited = await applyImageEdit(await readFile(row.image_path), edit, 'jpeg');
    if (edited.width < 256 || edited.height < 384) throw badRequest('The cropped photo is too small for try-on (minimum 256 × 384 px).');
    const prepared = await preparePersonalPhoto(edited.data);
    const display = relPath(user.id, 'photos/display', 'jpg');
    const thumb = relPath(user.id, 'photos/display', 'webp');
    await writeFile(display, prepared.display);
    await writeFile(thumb, prepared.thumb);
    // Past try-ons keep their own person snapshot path; only drop the old files if nothing references them.
    db.prepare('UPDATE personal_photos SET image_path = ?, thumb_path = ?, width = ?, height = ? WHERE id = ?').run(display, thumb, prepared.width, prepared.height, id);
    const used = db.prepare('SELECT COUNT(*) AS n FROM tryon_generations WHERE person_path = ?').get(row.image_path) as { n: number };
    await removeFiles(used.n ? null : row.image_path, row.thumb_path);
    return { photo: photoDto(db.prepare('SELECT * FROM personal_photos WHERE id = ?').get(id) as unknown as PhotoRow), hints: prepared.hints };
  });

  app.post('/api/photos/:id/primary', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const row = db.prepare('SELECT id FROM personal_photos WHERE id = ? AND user_id = ?').get(id, user.id);
    if (!row) throw notFound('Photo');
    tx(db, () => {
      db.prepare('UPDATE personal_photos SET is_primary = 0 WHERE user_id = ?').run(user.id);
      db.prepare('UPDATE personal_photos SET is_primary = 1 WHERE id = ?').run(id);
    });
    return { photos: list(user.id) };
  });

  /** Deletes the photo and its files. Past try-on results remain; their person snapshot is removed too. */
  app.delete('/api/photos/:id', async (req) => {
    const user = requireUser(req);
    const { id } = req.params as { id: string };
    const row = db.prepare('SELECT * FROM personal_photos WHERE id = ? AND user_id = ?').get(id, user.id) as PhotoRow | undefined;
    if (!row) throw notFound('Photo');
    const busy = db.prepare(`SELECT COUNT(*) AS n FROM tryon_generations WHERE photo_id = ? AND status IN ('PENDING','PROCESSING')`).get(id) as { n: number };
    if (busy.n) throw badRequest('This photo is being used by a try-on in progress. Try again when it finishes.');
    // Earlier (pre-edit) versions of this photo may still be referenced by past try-ons: remove those too.
    const snapshots = (db.prepare('SELECT DISTINCT person_path AS p FROM tryon_generations WHERE photo_id = ? AND person_path IS NOT NULL').all(id) as { p: string }[]).map((r) => r.p);
    tx(db, () => {
      db.prepare('UPDATE tryon_generations SET person_path = NULL WHERE photo_id = ?').run(id);
      db.prepare('DELETE FROM personal_photos WHERE id = ?').run(id);
      if (row.is_primary) {
        const next = db.prepare('SELECT id FROM personal_photos WHERE user_id = ? ORDER BY created_at DESC LIMIT 1').get(user.id) as { id: string } | undefined;
        if (next) db.prepare('UPDATE personal_photos SET is_primary = 1 WHERE id = ?').run(next.id);
      }
    });
    await removeFiles(row.original_path, row.image_path, row.thumb_path, ...snapshots.filter((p) => p !== row.image_path));
    return { photos: list(user.id) };
  });
}
