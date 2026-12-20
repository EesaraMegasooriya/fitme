import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

// Isolated storage per test process; must be set before config.ts is imported.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fitme-test-'));
process.env.UPLOADS_DIR = path.join(tmp, 'uploads');
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.PHOTOROOM_API_KEY = 'test-key-not-real';
delete process.env.FASHN_API_KEY;

const { buildApp } = await import('../src/app.ts');
const { openDb } = await import('../src/db.ts');
const { BackgroundRemovalQueue } = await import('../src/lib/bgQueue.ts');
export const photoroom = await import('../src/lib/photoroom.ts');

export async function makeApp() {
  const db = openDb(':memory:');
  const queue = new BackgroundRemovalQueue(db, 2);
  queue.retryDelaysMs = [1, 1];
  const app = await buildApp(db, { bgQueue: queue });
  return { app, db, queue, tmp };
}

/** A garment-like photo: coloured shape on a light background (JPEG, no alpha). */
export async function garmentPhoto(color = '#24314F') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="700"><rect width="600" height="700" fill="#f2efe9"/><path d="M150 120 L250 80 L350 80 L450 120 L520 240 L450 270 L430 230 L430 620 L170 620 L170 230 L150 270 L80 240 Z" fill="${color}"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

/** What a background remover returns: same shape on a transparent canvas. */
export async function transparentCutout() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="700"><path d="M150 120 L250 80 L350 80 L450 120 L520 240 L450 270 L430 230 L430 620 L170 620 L170 230 L150 270 L80 240 Z" fill="#24314F"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export function multipart(fields: Record<string, unknown>, file?: { buffer: Buffer; filename?: string; type?: string }) {
  const boundary = '----fitmeTest' + Math.random().toString(16).slice(2);
  const parts: Buffer[] = [];
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="data"\r\n\r\n${JSON.stringify(fields)}\r\n`));
  if (file) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="${file.filename ?? 'photo.jpg'}"\r\nContent-Type: ${file.type ?? 'image/jpeg'}\r\n\r\n`));
    parts.push(file.buffer, Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

type App = Awaited<ReturnType<typeof makeApp>>['app'];

export async function signUp(app: App, email: string) {
  const res = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email, password: 'correct-horse-9', firstName: 'Test' } });
  if (res.statusCode !== 201) throw new Error(`register failed: ${res.body}`);
  const cookie = String(res.headers['set-cookie']).split(';')[0];
  return { cookie, user: res.json().user as { id: string } };
}

export const shirtFields = { name: 'Navy tee', subcategory: 't-shirt', primaryColor: 'navy', occasions: ['casual'], seasons: ['summer'] };
