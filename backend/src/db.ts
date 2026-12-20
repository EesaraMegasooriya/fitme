import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.ts';

/**
 * SQLite via Node's built-in driver: no native build step, a single file,
 * and tiny memory use — suited to a small shared server.
 * Migrations are append-only; each runs once and is recorded in schema_migrations.
 */
export const MIGRATIONS: string[] = [
  /* 001 — core schema */ `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    first_name TEXT NOT NULL DEFAULT '',
    last_name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE profiles (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL DEFAULT '{}',
    style TEXT NOT NULL DEFAULT '{}',
    settings TEXT NOT NULL DEFAULT '{}',
    avatar TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE wardrobe_items (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    subcategory TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    primary_color TEXT NOT NULL,
    secondary_colors TEXT NOT NULL DEFAULT '[]',
    pattern TEXT NOT NULL DEFAULT 'solid',
    material TEXT NOT NULL DEFAULT '',
    size TEXT NOT NULL DEFAULT '',
    fit TEXT NOT NULL DEFAULT 'regular',
    seasons TEXT NOT NULL DEFAULT '[]',
    occasions TEXT NOT NULL DEFAULT '[]',
    purchase_date TEXT,
    purchase_price REAL,
    notes TEXT NOT NULL DEFAULT '',
    favorite INTEGER NOT NULL DEFAULT 0,
    wear_count INTEGER NOT NULL DEFAULT 0,
    last_worn_at TEXT,
    original_path TEXT,
    cutout_path TEXT,
    thumb_path TEXT,
    image_width INTEGER,
    image_height INTEGER,
    bg_status TEXT,
    bg_error TEXT,
    bg_attempts INTEGER NOT NULL DEFAULT 0,
    bg_updated_at TEXT,
    image_version INTEGER NOT NULL DEFAULT 1,
    source_product_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX wardrobe_user ON wardrobe_items(user_id, created_at);

  CREATE TABLE products (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    catalog_id TEXT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    subcategory TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    store TEXT NOT NULL DEFAULT '',
    product_url TEXT NOT NULL DEFAULT '',
    price REAL,
    color TEXT NOT NULL,
    pattern TEXT NOT NULL DEFAULT 'solid',
    image_path TEXT,
    image_url TEXT,
    thumb_path TEXT,
    status TEXT NOT NULL DEFAULT 'NOT_PURCHASED',
    wishlisted INTEGER NOT NULL DEFAULT 0,
    priority TEXT NOT NULL DEFAULT 'medium',
    notes TEXT NOT NULL DEFAULT '',
    purchased_at TEXT,
    wardrobe_item_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (user_id, catalog_id)
  );
  CREATE INDEX products_user ON products(user_id);

  CREATE TABLE outfits (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    occasion TEXT NOT NULL DEFAULT 'casual',
    season TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    favorite INTEGER NOT NULL DEFAULT 0,
    layout TEXT NOT NULL DEFAULT '{}',
    preview_path TEXT,
    preview_version INTEGER NOT NULL DEFAULT 0,
    duplicated_from TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX outfits_user ON outfits(user_id, updated_at);

  CREATE TABLE outfit_items (
    outfit_id TEXT NOT NULL REFERENCES outfits(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('wardrobe', 'product')),
    ref_id TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (outfit_id, kind, ref_id)
  );
  CREATE INDEX outfit_items_ref ON outfit_items(kind, ref_id);

  CREATE TABLE calendar_entries (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    outfit_id TEXT NOT NULL REFERENCES outfits(id) ON DELETE CASCADE,
    type TEXT NOT NULL DEFAULT 'casual',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX calendar_user_date ON calendar_entries(user_id, date);

  CREATE TABLE tryon_jobs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    status TEXT NOT NULL,
    person_path TEXT NOT NULL,
    garment_item_id TEXT NOT NULL,
    external_id TEXT,
    result_path TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX tryon_user ON tryon_jobs(user_id, created_at);
  `,
  /* 002 — real-photo fitting room: personal photos, multi-garment try-on generations, fit data,
     password resets, planning-to-buy; the 3D avatar is removed. Existing rows are preserved. */ `
  CREATE TABLE personal_photos (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    original_path TEXT NOT NULL,
    image_path TEXT NOT NULL,
    thumb_path TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    is_primary INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX personal_photos_user ON personal_photos(user_id, created_at);

  CREATE TABLE tryon_generations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    photo_id TEXT REFERENCES personal_photos(id) ON DELETE SET NULL,
    outfit_id TEXT REFERENCES outfits(id) ON DELETE SET NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    phase TEXT NOT NULL DEFAULT 'preparing',
    selection_key TEXT NOT NULL DEFAULT '',
    fit_settings TEXT NOT NULL DEFAULT '{}',
    prompt TEXT NOT NULL DEFAULT '',
    person_path TEXT,
    input_path TEXT,
    external_id TEXT,
    result_path TEXT,
    error TEXT,
    error_code TEXT,
    favorite INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT
  );
  CREATE INDEX tryon_gen_user ON tryon_generations(user_id, created_at);

  CREATE TABLE tryon_generation_items (
    generation_id TEXT NOT NULL REFERENCES tryon_generations(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('wardrobe', 'product')),
    ref_id TEXT NOT NULL,
    slot TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    size TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (generation_id, kind, ref_id)
  );

  /* Carry over any jobs from the single-garment prototype table, then retire it. */
  INSERT INTO tryon_generations (id, user_id, provider, model, status, phase, person_path, external_id, result_path, error, created_at, updated_at)
    SELECT id, user_id, provider, 'tryon-v1.6', status, CASE status WHEN 'COMPLETED' THEN 'completed' WHEN 'FAILED' THEN 'failed' ELSE 'preparing' END,
           person_path, external_id, result_path, error, created_at, updated_at FROM tryon_jobs;
  INSERT INTO tryon_generation_items (generation_id, kind, ref_id, slot)
    SELECT id, 'wardrobe', garment_item_id, 'top' FROM tryon_jobs;
  DROP TABLE tryon_jobs;

  CREATE TABLE password_resets (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  );

  ALTER TABLE wardrobe_items ADD COLUMN style TEXT NOT NULL DEFAULT '';
  ALTER TABLE wardrobe_items ADD COLUMN measurements TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE products ADD COLUMN planning INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE products ADD COLUMN size TEXT NOT NULL DEFAULT '';
  ALTER TABLE products ADD COLUMN measurements TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE outfits ADD COLUMN photo_id TEXT REFERENCES personal_photos(id) ON DELETE SET NULL;
  ALTER TABLE outfits ADD COLUMN fit_settings TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE outfits ADD COLUMN generation_id TEXT REFERENCES tryon_generations(id) ON DELETE SET NULL;
  /* AI/image estimates are kept apart from what the user confirmed. */
  ALTER TABLE profiles ADD COLUMN body_estimates TEXT;
  ALTER TABLE profiles DROP COLUMN avatar;
  `,
  /* 003 — paid try-on accounting: what each generation cost and the settings used. */ `
  ALTER TABLE tryon_generations ADD COLUMN credits_estimated INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tryon_generations ADD COLUMN credits_used INTEGER;
  ALTER TABLE tryon_generations ADD COLUMN settings TEXT NOT NULL DEFAULT '{}';
  CREATE INDEX tryon_gen_status ON tryon_generations(status);
  `,
  /* 004 — sleeve length on tops (sent to the try-on model; '' = use the garment type's usual length). */ `
  ALTER TABLE wardrobe_items ADD COLUMN sleeve TEXT NOT NULL DEFAULT '';
  ALTER TABLE products ADD COLUMN sleeve TEXT NOT NULL DEFAULT '';
  `,
];

export type DB = DatabaseSync;

export function openDb(file = path.join(config.dataDir, 'fitme.sqlite')): DB {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  const applied = new Set((db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[]).map((r) => r.version));
  MIGRATIONS.forEach((sql, i) => {
    const version = i + 1;
    if (applied.has(version)) return;
    db.exec('BEGIN');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(version, new Date().toISOString());
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  });
  return db;
}

export function tx<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export const now = () => new Date().toISOString();
export const json = <T>(s: string | null | undefined, fallback: T): T => {
  if (!s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
};
