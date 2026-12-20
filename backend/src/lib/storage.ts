import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.ts';

/**
 * Private, per-user file storage behind a small driver interface.
 *   users/<userId>/wardrobe/{originals,cutouts,thumbnails}
 *   users/<userId>/{products,outfits,tryons,photos/originals,photos/display}
 * Only server-generated relative keys are stored in the DB; files are served
 * exclusively through authenticated, ownership-checked routes (never statically).
 * LocalDiskDriver is used today; an object-storage driver (S3-compatible, private bucket)
 * can implement the same four methods without touching any route.
 */
export type Bucket =
  | 'wardrobe/originals' | 'wardrobe/cutouts' | 'wardrobe/thumbnails'
  | 'products' | 'outfits' | 'tryons' | 'tryons/inputs' | 'photos/originals' | 'photos/display';

export interface StorageDriver {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  removePrefix(prefix: string): Promise<void>;
}

const SAFE_ID = /^[A-Za-z0-9_-]{6,64}$/;

export function newId(prefix: string) {
  return `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;
}

/** Relative storage path for a new file. Names are random; never user-supplied. */
export function relPath(userId: string, bucket: Bucket, ext: string) {
  if (!SAFE_ID.test(userId)) throw new Error('Invalid user id');
  if (!/^[a-z0-9]{2,5}$/.test(ext)) throw new Error('Invalid extension');
  return path.posix.join('users', userId, bucket, `${crypto.randomBytes(12).toString('base64url')}.${ext}`);
}

/** Resolves a stored relative path, refusing anything that escapes the uploads root. */
export function absPath(rel: string) {
  const root = path.resolve(config.uploadsDir);
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(root + path.sep)) throw new Error('Path escapes storage root');
  return abs;
}

class LocalDiskDriver implements StorageDriver {
  async put(key: string, data: Buffer) {
    const abs = absPath(key);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    const tmp = `${abs}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmp, data, { mode: 0o600 });
    await fs.rename(tmp, abs);
  }
  get(key: string) { return fs.readFile(absPath(key)); }
  async remove(key: string) { await fs.rm(absPath(key), { force: true }).catch(() => undefined); }
  async removePrefix(prefix: string) { await fs.rm(absPath(prefix), { recursive: true, force: true }); }
}

export const storage: StorageDriver = new LocalDiskDriver();

export const writeFile = (rel: string, data: Buffer) => storage.put(rel, data);
export const readFile = (rel: string) => storage.get(rel);

export async function removeFiles(...rels: (string | null | undefined)[]) {
  await Promise.all(rels.filter(Boolean).map((r) => storage.remove(r!)));
}

export async function removeUserDir(userId: string) {
  if (!SAFE_ID.test(userId)) return;
  await storage.removePrefix(path.posix.join('users', userId));
}
