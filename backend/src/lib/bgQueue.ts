import type { DB } from '../db.ts';
import { now } from '../db.ts';
import { finalizeCutout, makeThumbnail, prepareForSegmentation, verifyTransparency } from './images.ts';
import { PhotoroomError, removeBackground } from './photoroom.ts';
import { readFile, relPath, removeFiles, writeFile } from './storage.ts';

export type BgStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

interface Row { id: string; user_id: string; original_path: string | null; cutout_path: string | null; thumb_path: string | null; image_version: number }

/**
 * In-process background-removal queue with bounded concurrency.
 * State lives in the database, so a restart resumes PENDING/PROCESSING work.
 * Duplicate requests are prevented by an atomic status transition.
 */
export class BackgroundRemovalQueue {
  private db: DB;
  private concurrency: number;
  private queue: string[] = [];
  private active = 0;
  private idleWaiters: (() => void)[] = [];
  retryDelaysMs = [4_000, 15_000];

  constructor(db: DB, concurrency: number) {
    this.db = db;
    this.concurrency = Math.max(1, concurrency);
  }

  /** Re-queues work interrupted by a restart. */
  resume() {
    this.db.prepare(`UPDATE wardrobe_items SET bg_status = 'PENDING' WHERE bg_status = 'PROCESSING'`).run();
    const rows = this.db.prepare(`SELECT id FROM wardrobe_items WHERE bg_status = 'PENDING' ORDER BY bg_updated_at`).all() as { id: string }[];
    rows.forEach((r) => this.push(r.id));
  }

  /**
   * Marks the item PENDING and queues it. Returns false when a job is already
   * pending/processing for this item (duplicate request).
   */
  request(itemId: string, userId: string): boolean {
    const r = this.db.prepare(
      `UPDATE wardrobe_items SET bg_status = 'PENDING', bg_error = NULL, bg_updated_at = ?
       WHERE id = ? AND user_id = ? AND original_path IS NOT NULL
         AND (bg_status IS NULL OR bg_status NOT IN ('PENDING', 'PROCESSING'))`,
    ).run(now(), itemId, userId);
    if (Number(r.changes) === 0) return false;
    this.push(itemId);
    return true;
  }

  get stats() { return { queued: this.queue.length, active: this.active }; }

  /** Resolves when no jobs are queued or running (used by tests and shutdown). */
  idle() {
    if (!this.active && !this.queue.length) return Promise.resolve();
    return new Promise<void>((r) => this.idleWaiters.push(r));
  }

  private push(id: string) {
    if (!this.queue.includes(id)) this.queue.push(id);
    this.pump();
  }

  private pump() {
    while (this.active < this.concurrency && this.queue.length) {
      const id = this.queue.shift()!;
      this.active++;
      this.run(id).finally(() => {
        this.active--;
        this.pump();
        if (!this.active && !this.queue.length) this.idleWaiters.splice(0).forEach((r) => r());
      });
    }
  }

  private async run(id: string) {
    const claimed = this.db.prepare(
      `UPDATE wardrobe_items SET bg_status = 'PROCESSING', bg_attempts = bg_attempts + 1, bg_updated_at = ? WHERE id = ? AND bg_status = 'PENDING'`,
    ).run(now(), id);
    if (Number(claimed.changes) === 0) return;
    const row = this.db.prepare('SELECT id, user_id, original_path, cutout_path, thumb_path, image_version FROM wardrobe_items WHERE id = ?').get(id) as Row | undefined;
    if (!row?.original_path) return;

    const written: string[] = [];
    try {
      const original = await readFile(row.original_path);
      const prepared = await prepareForSegmentation(original);
      const result = await this.withRetry(() => removeBackground(prepared.data, prepared.mime, prepared.filename));
      const check = await verifyTransparency(result);
      if (!check.ok) throw new PhotoroomError(check.reason, 422, false);
      const cutout = await finalizeCutout(result);
      const thumb = await makeThumbnail(cutout.data);
      const cutoutRel = relPath(row.user_id, 'wardrobe/cutouts', 'png');
      const thumbRel = relPath(row.user_id, 'wardrobe/thumbnails', 'webp');
      await writeFile(cutoutRel, cutout.data); written.push(cutoutRel);
      await writeFile(thumbRel, thumb); written.push(thumbRel);

      // Only commit if the item still exists with the same original image.
      const upd = this.db.prepare(
        `UPDATE wardrobe_items SET bg_status = 'COMPLETED', bg_error = NULL, cutout_path = ?, thumb_path = ?,
           image_width = ?, image_height = ?, image_version = image_version + 1, bg_updated_at = ?, updated_at = ?
         WHERE id = ? AND original_path = ?`,
      ).run(cutoutRel, thumbRel, cutout.width, cutout.height, now(), now(), id, row.original_path);
      if (Number(upd.changes) === 0) { await removeFiles(...written); return; }
      await removeFiles(row.cutout_path, row.thumb_path !== thumbRel ? row.thumb_path : null);
    } catch (err) {
      await removeFiles(...written);
      const message = err instanceof PhotoroomError ? err.message : 'Background removal failed unexpectedly. Please retry.';
      if (!(err instanceof PhotoroomError)) console.error('[bg-removal] job failed', id, err instanceof Error ? err.message : err);
      this.db.prepare(`UPDATE wardrobe_items SET bg_status = 'FAILED', bg_error = ?, bg_updated_at = ? WHERE id = ? AND bg_status = 'PROCESSING'`)
        .run(message, now(), id);
    }
  }

  private async withRetry<T>(fn: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await fn();
      } catch (err) {
        const delay = this.retryDelaysMs[attempt];
        if (!(err instanceof PhotoroomError) || !err.retryable || delay === undefined) throw err;
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }
}
