import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { garmentPhoto, makeApp, multipart, signUp, transparentCutout } from './helpers.ts';
import { keepMainSubject } from '../src/lib/images.ts';

// FASHN is never contacted from tests: a fake key plus a mocked fetch. No real credits can be used.
process.env.FASHN_API_KEY = 'fashn-test-key-not-real';
const { config } = await import('../src/config.ts');
const tryon = await import('../src/lib/tryon.ts');
const { estimateFit } = await import('../src/fit.ts');
const { MIGRATIONS, openDb } = await import('../src/db.ts');
config.fashn.pollIntervalMs = 2;

const { app, db, tmp } = await makeApp();
const queue = app.ctx.tryOnQueue;
queue.retryDelaysMs = [1, 1];
after(() => app.close());

// ---- FASHN mock -----------------------------------------------------------
type Step = { status: number; body: unknown; headers?: Record<string, string> };
const calls: { url: string; init?: RequestInit }[] = [];
let runScript: Step[] = [];
let statusScript: Step[] = [];
let downloadOk = true;
let resultPng: Buffer;
tryon.__setTryOnFetch((async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  calls.push({ url: u, init });
  if (u === 'https://api.fashn.ai/v1/run') {
    const s = runScript.shift() ?? { status: 200, body: { id: `job_${calls.length}`, error: null }, headers: { 'x-fashn-credits-used': '1' } };
    return new Response(JSON.stringify(s.body), { status: s.status, headers: { 'content-type': 'application/json', ...s.headers } });
  }
  if (u.startsWith('https://api.fashn.ai/v1/status/')) {
    const s = statusScript.shift() ?? { status: 200, body: { status: 'completed', output: ['https://cdn.fashn.test/out.png'], error: null } };
    return new Response(JSON.stringify(s.body), { status: s.status, headers: { 'content-type': 'application/json', ...s.headers } });
  }
  if (u === 'https://cdn.fashn.test/out.png') {
    return downloadOk ? new Response(new Uint8Array(resultPng), { headers: { 'content-type': 'image/png' } }) : new Response('nope', { status: 500 });
  }
  throw new Error(`unexpected fetch ${u}`);
}) as typeof fetch);
const runCalls = () => calls.filter((c) => c.url.endsWith('/v1/run')).length;

async function personPhoto(w = 600, h = 900) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#dfe4ea"/><circle cx="${w / 2}" cy="${h * 0.14}" r="${w * 0.08}" fill="#c69c7b"/><rect x="${w * 0.35}" y="${h * 0.22}" width="${w * 0.3}" height="${h * 0.38}" fill="#304a6e"/><rect x="${w * 0.37}" y="${h * 0.6}" width="${w * 0.26}" height="${h * 0.36}" fill="#2b2b2b"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg().toBuffer();
}
const upload = (cookie: string, buffer: Buffer) => {
  const m = multipart({}, { buffer });
  return app.inject({ method: 'POST', url: '/api/photos', headers: { cookie, ...m.headers }, payload: m.payload });
};
const addItem = async (cookie: string, name: string, subcategory: string, color: string, extra: Record<string, unknown> = {}) => {
  const m = multipart({ name, subcategory, primaryColor: color, occasions: ['casual'], seasons: [], removeBackground: false, ...extra }, { buffer: await garmentPhoto() });
  const r = await app.inject({ method: 'POST', url: '/api/wardrobe', headers: { cookie, ...m.headers }, payload: m.payload });
  assert.equal(r.statusCode, 201, r.body);
  return r.json().item.id as string;
};
// Each request from its own address so the per-IP rate limit (10/min, tested elsewhere) does not interfere.
let ipSeq = 0;
const generate = (cookie: string, payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/api/tryon/generations', headers: { cookie }, payload, remoteAddress: `10.9.0.${++ipSeq}` });
const getGen = async (cookie: string, id: string) => (await app.inject({ url: `/api/tryon/generations/${id}`, headers: { cookie } })).json().generation;

resultPng = await transparentCutout();

// ---- Fit engine ----------------------------------------------------------
describe('fit engine', () => {
  const tee = { name: 'Tee', subcategory: 't-shirt', fit: 'regular' };
  test('size-based estimates follow the usual size and the cut, and are approximate', () => {
    const body = { preferredSizes: { top: 'M' } };
    const same = estimateFit({ ...tee, size: 'M' }, body);
    assert.equal(same.basis, 'size');
    assert.equal(same.level, 'regular');
    assert.equal(same.approximate, true);
    assert.equal(estimateFit({ ...tee, size: 'S' }, body).level, 'close');
    assert.equal(estimateFit({ ...tee, size: 'XS' }, body).level, 'tight');
    assert.equal(estimateFit({ ...tee, size: 'L' }, body).level, 'relaxed');
    assert.equal(estimateFit({ ...tee, size: 'XL' }, body).level, 'oversized');
    assert.equal(estimateFit({ ...tee, size: 'M', fit: 'oversized' }, body).level, 'oversized');
    assert.ok(estimateFit({ ...tee, size: 'L' }, body).promptHint);
  });
  test('measurement-based estimates use garment vs body measurements', () => {
    const body = { chestCm: 96, preferredSizes: { top: 'M' } };
    const r = estimateFit({ ...tee, size: 'M', measurements: { chest: 106 } }, body);
    assert.equal(r.basis, 'measurements');
    assert.equal(r.approximate, true); // always: fabric stretch and cut are unknown
    assert.equal(r.level, 'regular');
    assert.equal(estimateFit({ ...tee, size: 'M', measurements: { chest: 97 } }, body).level, 'tight');
    assert.equal(estimateFit({ ...tee, size: 'M', measurements: { chest: 130 } }, body).level, 'oversized');
  });
  test('no measurements and no usual size → no estimate, never invented', () => {
    const r = estimateFit({ ...tee, size: 'M' }, {});
    assert.equal(r.level, null);
    assert.equal(r.basis, 'none');
  });
  test('fit estimate endpoint resolves owned items only', async () => {
    const { cookie } = await signUp(app, 'fit@example.com');
    await app.inject({ method: 'PATCH', url: '/api/profile', headers: { cookie }, payload: { body: { preferredSizes: { top: 'M' }, chestCm: 96 } } });
    const id = await addItem(cookie, 'Linen shirt', 'casual-shirt', 'white', { size: 'L' });
    const r = await app.inject({ method: 'POST', url: '/api/fit/estimate', headers: { cookie }, payload: { items: [{ kind: 'wardrobe', id }, { kind: 'wardrobe', id: 'itm_notmine00' }] } });
    assert.equal(r.statusCode, 200, r.body);
    const est = r.json().estimates;
    assert.equal(est[`wardrobe:${id}`].level, 'relaxed');
    assert.equal(est['wardrobe:itm_notmine00'], undefined);
  });
});

// ---- Personal photos -----------------------------------------------------
describe('personal photos', () => {
  test('upload, primary, isolation, delete', async () => {
    const a = await signUp(app, 'photos-a@example.com');
    const b = await signUp(app, 'photos-b@example.com');
    const small = await upload(a.cookie, await personPhoto(200, 300));
    assert.equal(small.statusCode, 400);
    const p1 = (await upload(a.cookie, await personPhoto())).json();
    assert.equal(p1.photo.isPrimary, true);
    const p2 = (await upload(a.cookie, await personPhoto(900, 600))).json();
    assert.equal(p2.photo.isPrimary, false);
    assert.ok(p2.hints.some((h: string) => /landscape|portrait|upright/i.test(h)));
    // Other users can neither list nor load these photos.
    assert.equal((await app.inject({ url: '/api/photos', headers: { cookie: b.cookie } })).json().photos.length, 0);
    assert.equal((await app.inject({ url: p1.photo.imageUrl, headers: { cookie: b.cookie } })).statusCode, 404);
    assert.equal((await app.inject({ url: p1.photo.imageUrl })).statusCode, 401);
    const img = await app.inject({ url: p1.photo.imageUrl, headers: { cookie: a.cookie } });
    assert.equal(img.statusCode, 200);
    const meta = await sharp(img.rawPayload).metadata();
    assert.equal(meta.exif, undefined);
    // Primary switch, then deleting the primary promotes the other one.
    let list = (await app.inject({ method: 'POST', url: `/api/photos/${p2.photo.id}/primary`, headers: { cookie: a.cookie } })).json().photos;
    assert.equal(list.find((p: { isPrimary: boolean }) => p.isPrimary).id, p2.photo.id);
    assert.equal((await app.inject({ method: 'DELETE', url: `/api/photos/${p2.photo.id}`, headers: { cookie: b.cookie } })).statusCode, 404);
    list = (await app.inject({ method: 'DELETE', url: `/api/photos/${p2.photo.id}`, headers: { cookie: a.cookie } })).json().photos;
    assert.equal(list.length, 1);
    assert.equal(list[0].isPrimary, true);
  });
});

// ---- Try-on (mocked FASHN) -------------------------------------------------
describe('virtual try-on with mocked FASHN', async () => {
  const { cookie } = await signUp(app, 'tryon@example.com');
  const other = await signUp(app, 'tryon-other@example.com');
  const top = await addItem(cookie, 'Navy oxford', 'casual-shirt', 'navy', { size: 'M' });
  const bottom = await addItem(cookie, 'Beige chinos', 'chinos', 'beige', { size: 'M' });
  const shoes = await addItem(cookie, 'White sneakers', 'sneakers', 'white');
  const otherItem = await addItem(other.cookie, 'Not yours', 't-shirt', 'red');
  const look = { items: [{ kind: 'wardrobe', id: top }, { kind: 'wardrobe', id: bottom }, { kind: 'wardrobe', id: shoes }], useFitHints: true, confirmCredits: 1 };

  test('config exposes cost and budget but never the key', async () => {
    const r = await app.inject({ url: '/api/tryon/config', headers: { cookie } });
    assert.equal(r.statusCode, 200);
    const cfg = r.json();
    assert.equal(cfg.configured, true);
    assert.equal(cfg.model, 'tryon-max');
    assert.equal(cfg.budget.perGeneration, 1);
    assert.ok(!r.body.includes('fashn-test-key-not-real'));
  });

  test('guards: consent, missing photo, missing garment, ownership, confirmation — no provider call', async () => {
    let r = await generate(cookie, look);
    assert.equal(r.json().error, 'consent_required');
    await app.inject({ method: 'PATCH', url: '/api/profile', headers: { cookie }, payload: { settings: { tryOnConsent: true }, body: { preferredSizes: { top: 'S' } } } });
    r = await generate(cookie, look);
    assert.equal(r.statusCode, 400);
    assert.equal(r.json().error, 'missing_photo');
    await upload(cookie, await personPhoto());
    r = await generate(cookie, { ...look, items: [] });
    assert.equal(r.json().error, 'missing_garment');
    r = await generate(cookie, { ...look, items: [{ kind: 'wardrobe', id: otherItem }] });
    assert.equal(r.json().error, 'missing_garment');
    r = await generate(cookie, { ...look, confirmCredits: 0 });
    assert.equal(r.statusCode, 409);
    assert.equal(r.json().error, 'confirm_required');
    assert.equal(calls.length, 0);
  });

  let firstId = '';
  test('generates once, reports phases, stores the result privately and records credits', async () => {
    statusScript = [{ status: 200, body: { status: 'processing', output: null, error: null } }];
    const r = await generate(cookie, look);
    assert.equal(r.statusCode, 202, r.body);
    const g = r.json().generation;
    firstId = g.id;
    assert.deepEqual(g.items.map((i: { slot: string }) => i.slot), ['top', 'bottom', 'shoes']);
    // Same look again while in flight → returned, not paid for twice.
    const dup = await generate(cookie, look);
    assert.equal(dup.json().duplicate, true);
    assert.equal(dup.json().generation.id, g.id);
    await queue.idle();
    assert.equal(runCalls(), 1);
    const run = calls.find((c) => c.url.endsWith('/v1/run'))!;
    assert.equal((run.init!.headers as Record<string, string>).Authorization, 'Bearer fashn-test-key-not-real');
    const sent = JSON.parse(String(run.init!.body));
    assert.equal(sent.model_name, 'tryon-max');
    assert.equal(sent.inputs.num_images, 1);
    assert.equal(sent.inputs.generation_mode, 'balanced');
    assert.match(sent.inputs.model_image, /^data:image\/jpeg;base64,/);
    assert.match(sent.inputs.product_image, /^data:image\/png;base64,/);
    assert.match(sent.inputs.prompt, /oxford/i); // fit hint: M on a usual S
    assert.match(sent.inputs.prompt, /dress the person in the casual shirt shown/);
    assert.match(sent.inputs.prompt, /same sleeve length, collar, pattern and colours/);
    const done = await getGen(cookie, g.id);
    assert.equal(done.status, 'COMPLETED');
    assert.equal(done.phaseLabel, 'Completed');
    assert.equal(done.creditsUsed, 1);
    assert.equal((await app.inject({ url: done.resultUrl, headers: { cookie } })).statusCode, 200);
    assert.equal((await app.inject({ url: done.resultUrl, headers: { cookie: other.cookie } })).statusCode, 404);
    assert.equal((await app.inject({ url: `/api/tryon/generations/${g.id}`, headers: { cookie: other.cookie } })).statusCode, 404);
    // Generating the same look again after completion is a new, explicit run.
    calls.length = 0;
  });

  test('provider job failure → FAILED with a friendly message, not charged; retry needs confirmation', async () => {
    statusScript = [{ status: 200, body: { status: 'failed', output: null, error: { name: 'PoseError', message: 'x' } } }];
    const g = (await generate(cookie, { ...look, items: look.items.slice(0, 2) })).json().generation;
    await queue.idle();
    const failed = await getGen(cookie, g.id);
    assert.equal(failed.status, 'FAILED');
    assert.equal(failed.errorCode, 'PoseError');
    assert.match(failed.error, /pose/i);
    assert.equal(failed.creditsUsed, 0);
    assert.equal(failed.resultUrl, null);
    assert.equal((await app.inject({ method: 'POST', url: `/api/tryon/generations/${g.id}/retry`, headers: { cookie }, payload: { confirmCredits: 0 } })).json().error, 'confirm_required');
    const before = runCalls();
    const rr = await app.inject({ method: 'POST', url: `/api/tryon/generations/${g.id}/retry`, headers: { cookie }, payload: { confirmCredits: 1 } });
    assert.equal(rr.statusCode, 200, rr.body);
    await queue.idle();
    assert.equal(runCalls(), before + 1);
    assert.equal((await getGen(cookie, g.id)).status, 'COMPLETED');
  });

  test('auth errors fail fast; temporary 5xx rejections are retried at most 3 times', async () => {
    runScript = [{ status: 401, body: { error: 'UnauthorizedAccess' } }];
    let g = (await generate(cookie, { ...look, items: [look.items[0]] })).json().generation;
    await queue.idle();
    let row = await getGen(cookie, g.id);
    assert.equal(row.errorCode, 'auth');
    assert.ok(!JSON.stringify(row).includes('fashn-test-key-not-real'));
    const before = runCalls();
    runScript = [0, 1, 2].map(() => ({ status: 503, body: { error: 'Unavailable' } }));
    g = (await generate(cookie, { ...look, items: [look.items[1]] })).json().generation;
    await queue.idle();
    row = await getGen(cookie, g.id);
    assert.equal(row.errorCode, 'provider_error');
    assert.equal(runCalls(), before + 3);
    runScript = [];
  });

  test('timeout keeps the job id; "check again" fetches it without a new paid run', async () => {
    config.fashn.timeoutMs = 40;
    statusScript = Array.from({ length: 200 }, () => ({ status: 200, body: { status: 'processing', output: null, error: null } }));
    const g = (await generate(cookie, { ...look, items: [look.items[2]] })).json().generation;
    await queue.idle();
    config.fashn.timeoutMs = 300_000;
    statusScript = [];
    const t = await getGen(cookie, g.id);
    assert.equal(t.errorCode, 'timeout');
    assert.equal(t.canCheckAgain, true);
    const retry = await app.inject({ method: 'POST', url: `/api/tryon/generations/${g.id}/retry`, headers: { cookie }, payload: { confirmCredits: 1 } });
    assert.equal(retry.json().error, 'check_first');
    const before = runCalls();
    await app.inject({ method: 'POST', url: `/api/tryon/generations/${g.id}/check`, headers: { cookie } });
    await queue.idle();
    assert.equal(runCalls(), before);
    assert.equal((await getGen(cookie, g.id)).status, 'COMPLETED');
  });

  test('download failure after completion can be checked again for free', async () => {
    downloadOk = false;
    const g = (await generate(cookie, { ...look, items: [look.items[0], look.items[2]] })).json().generation;
    await queue.idle();
    downloadOk = true;
    assert.equal((await getGen(cookie, g.id)).canCheckAgain, true);
    const before = runCalls();
    await app.inject({ method: 'POST', url: `/api/tryon/generations/${g.id}/check`, headers: { cookie } });
    await queue.idle();
    assert.equal(runCalls(), before);
    assert.equal((await getGen(cookie, g.id)).status, 'COMPLETED');
  });

  test('daily and total credit budgets are enforced server-side', async () => {
    const cfg = (await app.inject({ url: '/api/tryon/config', headers: { cookie } })).json();
    const used = cfg.budget.usedToday;
    assert.ok(used >= 4);
    const saved = { daily: config.fashn.dailyCreditsPerUser, total: config.fashn.totalCreditBudget };
    config.fashn.dailyCreditsPerUser = used;
    let r = await generate(cookie, { ...look, useFitHints: false });
    assert.equal(r.statusCode, 402);
    assert.equal(r.json().error, 'daily_limit');
    config.fashn.dailyCreditsPerUser = 1000;
    config.fashn.totalCreditBudget = cfg.budget.totalUsed;
    r = await generate(cookie, { ...look, useFitHints: false });
    assert.equal(r.json().error, 'budget_exhausted');
    config.fashn.dailyCreditsPerUser = saved.daily;
    config.fashn.totalCreditBudget = saved.total;
  });

  test('history, favourite, delete; deleting a photo keeps past results', async () => {
    const list = (await app.inject({ url: '/api/tryon/generations', headers: { cookie } })).json().generations;
    assert.ok(list.length >= 5);
    const fav = await app.inject({ method: 'PATCH', url: `/api/tryon/generations/${firstId}`, headers: { cookie }, payload: { favorite: true } });
    assert.equal(fav.json().generation.favorite, true);
    const dash = (await app.inject({ url: '/api/dashboard', headers: { cookie } })).json();
    assert.ok(dash.recentTryOns.length > 0);
    assert.ok(dash.primaryPhoto);
    const resultFile = (db.prepare('SELECT result_path FROM tryon_generations WHERE id = ?').get(firstId) as { result_path: string }).result_path;
    const del = await app.inject({ method: 'DELETE', url: `/api/tryon/generations/${firstId}`, headers: { cookie } });
    assert.equal(del.statusCode, 200);
    assert.ok(!fs.existsSync(path.join(tmp, 'uploads', resultFile)));
    const photo = (await app.inject({ url: '/api/photos', headers: { cookie } })).json().photos[0];
    await app.inject({ method: 'DELETE', url: `/api/photos/${photo.id}`, headers: { cookie } });
    const rest = (await app.inject({ url: '/api/tryon/generations', headers: { cookie } })).json().generations;
    assert.ok(rest.some((g: { status: string; resultUrl: string | null; personUrl: string | null }) => g.status === 'COMPLETED' && g.resultUrl && g.personUrl === null));
  });

  test('restart: accepted jobs resume polling, interrupted uploads fail without resubmitting', async () => {
    const uid = (db.prepare('SELECT id FROM users WHERE email = ?').get('tryon@example.com') as { id: string }).id;
    const ins = db.prepare(`INSERT INTO tryon_generations (id, user_id, provider, model, status, phase, person_path, external_id, credits_estimated, created_at, updated_at) VALUES (?, ?, 'fashn', 'tryon-max', 'PROCESSING', ?, 'users/x/y.jpg', ?, 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`);
    ins.run('gen_resume_ok', uid, 'generating', 'job_resume');
    ins.run('gen_resume_up', uid, 'uploading', null);
    const before = runCalls();
    queue.resume();
    await queue.idle();
    assert.equal(runCalls(), before);
    assert.equal((await getGen(cookie, 'gen_resume_ok')).status, 'COMPLETED');
    assert.equal((await getGen(cookie, 'gen_resume_up')).errorCode, 'interrupted');
  });

  test('not configured: generation refused before anything is stored', async () => {
    const key = process.env.FASHN_API_KEY;
    delete process.env.FASHN_API_KEY;
    const r = await generate(cookie, look);
    process.env.FASHN_API_KEY = key;
    assert.equal(r.statusCode, 503);
  });
});

// ---- Stylist: variations + natural language ------------------------------------
describe('stylist variations and requests', async () => {
  const { cookie } = await signUp(app, 'stylist@example.com');
  const tee = await addItem(cookie, 'White tee', 't-shirt', 'white');
  const shirt = await addItem(cookie, 'Blue oxford', 'casual-shirt', 'light-blue');
  const jeans = await addItem(cookie, 'Blue jeans', 'jeans', 'blue');
  const chinos = await addItem(cookie, 'Beige chinos', 'chinos', 'beige');
  const sneakers = await addItem(cookie, 'White sneakers', 'sneakers', 'white');
  const boots = await addItem(cookie, 'Brown boots', 'boots', 'brown');

  test('variations keep unselected slots fixed and only change chosen ones', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/stylist/variations', headers: { cookie }, payload: { items: [{ kind: 'wardrobe', id: tee }, { kind: 'wardrobe', id: jeans }, { kind: 'wardrobe', id: sneakers }], vary: ['shoes'] } });
    assert.equal(r.statusCode, 200, r.body);
    const v = r.json().variations;
    assert.equal(v.length, 1);
    const ids = v[0].items.map((i: { id: string }) => i.id);
    assert.ok(ids.includes(tee) && ids.includes(jeans) && ids.includes(boots) && !ids.includes(sneakers));
    const r2 = (await app.inject({ method: 'POST', url: '/api/stylist/variations', headers: { cookie }, payload: { items: [{ kind: 'wardrobe', id: tee }, { kind: 'wardrobe', id: jeans }, { kind: 'wardrobe', id: sneakers }], vary: ['top', 'bottom'] } })).json().variations;
    assert.ok(r2.length >= 3);
    for (const x of r2) assert.ok(x.items.some((i: { id: string }) => i.id === sneakers));
  });

  test('natural-language request builds looks around the named item', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/stylist/request', headers: { cookie }, payload: { text: 'Create two office outfits using my blue jeans' } });
    assert.equal(r.statusCode, 200, r.body);
    const body = r.json();
    assert.equal(body.occasion, 'work');
    assert.equal(body.anchor.id, jeans);
    assert.ok(body.recommendations.length >= 1 && body.recommendations.length <= 2);
    for (const rec of body.recommendations) assert.ok(rec.items.some((i: { id: string }) => i.id === jeans));
    const m = (await app.inject({ method: 'POST', url: '/api/stylist/request', headers: { cookie }, payload: { text: 'What matches my white sneakers?' } })).json();
    assert.equal(m.anchor.id, sneakers);
    void shirt; void chinos;
  });
});

// ---- Password reset ------------------------------------------------------------
describe('password reset', () => {
  test('single-use token resets the password and signs out other sessions', async () => {
    const { cookie } = await signUp(app, 'reset@example.com');
    const logs: string[] = [];
    const orig = console.info;
    console.info = (...a: unknown[]) => { logs.push(a.join(' ')); };
    const r = await app.inject({ method: 'POST', url: '/api/auth/forgot-password', payload: { email: 'reset@example.com' } });
    const unknown = await app.inject({ method: 'POST', url: '/api/auth/forgot-password', payload: { email: 'nobody@example.com' } });
    console.info = orig;
    assert.equal(r.statusCode, 200);
    assert.deepEqual(unknown.json(), r.json()); // no account enumeration
    assert.equal(logs.length, 1);
    const token = logs[0].match(/token=([\w-]+)/)![1];
    assert.equal((await app.inject({ method: 'POST', url: '/api/auth/reset-password', payload: { token: 'bogus-token-value-123', password: 'new-password-42' } })).statusCode, 400);
    const ok = await app.inject({ method: 'POST', url: '/api/auth/reset-password', payload: { token, password: 'new-password-42' } });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal((await app.inject({ url: '/api/auth/me', headers: { cookie } })).statusCode, 401);
    assert.equal((await app.inject({ method: 'POST', url: '/api/auth/reset-password', payload: { token, password: 'another-pass-99' } })).statusCode, 400);
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'reset@example.com', password: 'new-password-42' } });
    assert.equal(login.statusCode, 200);
  });
});

// ---- Garment photo rotation (free, local) ---------------------------------------
describe('photo editing', () => {
  test('crop + flip on a garment, and crop on a personal photo', async () => {
    const { cookie } = await signUp(app, 'crop@example.com');
    const id = await addItem(cookie, 'Crop me', 'casual-shirt', 'navy');
    const before = (await app.inject({ url: `/api/wardrobe/${id}`, headers: { cookie } })).json().item;
    const r = await app.inject({ method: 'POST', url: `/api/wardrobe/${id}/edit`, headers: { cookie }, payload: { flipH: true, crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 }, cropTarget: 'original' } });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().item.imageWidth, Math.round(before.imageWidth * 0.5));
    assert.equal(r.json().item.imageHeight, Math.round(before.imageHeight * 0.5));
    // Out-of-bounds and too-small crops are refused.
    assert.equal((await app.inject({ method: 'POST', url: `/api/wardrobe/${id}/edit`, headers: { cookie }, payload: { crop: { x: 0.8, y: 0, width: 0.5, height: 1 } } })).statusCode, 400);
    assert.equal((await app.inject({ method: 'POST', url: `/api/wardrobe/${id}/edit`, headers: { cookie }, payload: { crop: { x: 0, y: 0, width: 0.01, height: 0.01 } } })).statusCode, 400);

    const up = await upload(cookie, await personPhoto(800, 1200));
    assert.equal(up.statusCode, 201, up.body);
    const photo = up.json().photo;
    const e = await app.inject({ method: 'POST', url: `/api/photos/${photo.id}/edit`, headers: { cookie }, payload: { crop: { x: 0, y: 0, width: 1, height: 0.8 } } });
    assert.equal(e.statusCode, 200, e.body);
    assert.equal(e.json().photo.height, 960);
    assert.notEqual(e.json().photo.imageUrl, photo.imageUrl);
    assert.equal((await app.inject({ url: e.json().photo.imageUrl, headers: { cookie } })).statusCode, 200);
    // Too small for try-on after cropping → refused, photo unchanged.
    assert.equal((await app.inject({ method: 'POST', url: `/api/photos/${photo.id}/edit`, headers: { cookie }, payload: { crop: { x: 0, y: 0, width: 0.2, height: 0.2 } } })).statusCode, 400);
  });

  test('rotates the photo 90°, swaps dimensions, bumps the version and is owner-only', async () => {
    const { cookie } = await signUp(app, 'rotate@example.com');
    const id = await addItem(cookie, 'Sideways shirt', 't-shirt', 'navy');
    const before = (await app.inject({ url: `/api/wardrobe/${id}`, headers: { cookie } })).json().item;
    const r = await app.inject({ method: 'POST', url: `/api/wardrobe/${id}/edit`, headers: { cookie }, payload: { rotate: 90 } });
    assert.equal(r.statusCode, 200, r.body);
    const after = r.json().item;
    assert.notEqual(after.images.original, before.images.original);
    const img = await app.inject({ url: after.images.original, headers: { cookie } });
    assert.equal(img.statusCode, 200);
    const m1 = await sharp(img.rawPayload).metadata();
    assert.equal(after.imageWidth, before.imageHeight);
    assert.equal(after.imageHeight, before.imageWidth);
    assert.equal(m1.width, after.imageWidth);
    assert.equal(m1.height, after.imageHeight);
    assert.equal((await app.inject({ method: 'POST', url: `/api/wardrobe/${id}/edit`, headers: { cookie }, payload: { rotate: 45 } })).statusCode, 400);
    const other = await signUp(app, 'rotate-b@example.com');
    assert.equal((await app.inject({ method: 'POST', url: `/api/wardrobe/${id}/edit`, headers: { cookie: other.cookie }, payload: { rotate: 90 } })).statusCode, 404);
  });
});

// ---- Cutout cleanup ----------------------------------------------------------
describe('sleeve length in the try-on prompt', () => {
  test('uses the item setting, else the garment type, else says nothing', async () => {
    const { garmentDescription } = await import('../src/routes/tryon.ts');
    assert.equal(garmentDescription('casual-shirt'), 'the casual shirt shown');
    assert.match(garmentDescription('casual-shirt', 'long'), /long-sleeve \(full-length sleeves down to the wrists\) casual shirt/);
    assert.match(garmentDescription('t-shirt'), /short-sleeve t-shirt/);
    assert.match(garmentDescription('t-shirt', 'long'), /long-sleeve/);
  });
  test('sleeve is saved on wardrobe items and editable', async () => {
    const reg = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email: 'sleeve@example.com', password: 'correct-horse-9', firstName: 'S' }, remoteAddress: '10.8.0.1' });
    const cookie = String(reg.headers['set-cookie']).split(';')[0];
    const id = await addItem(cookie, 'Floral shirt', 'casual-shirt', 'white', { sleeve: 'long' });
    const item = (await app.inject({ url: `/api/wardrobe/${id}`, headers: { cookie } })).json().item;
    assert.equal(item.sleeve, 'long');
    const r = await app.inject({ method: 'PATCH', url: `/api/wardrobe/${id}`, headers: { cookie }, payload: { sleeve: 'short' } });
    assert.equal(r.json().item.sleeve, 'short');
    assert.equal((await app.inject({ method: 'PATCH', url: `/api/wardrobe/${id}`, headers: { cookie }, payload: { sleeve: 'elbow' } })).statusCode, 400);
  });
});

describe('garment orientation', () => {
  test('a sideways phone photo (EXIF orientation 6) reaches the try-on model upright', async () => {
    const tall = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="500"><rect width="300" height="500" fill="#335"/></svg>')).png().toBuffer();
    // Stored landscape with an orientation tag, as phones do.
    const phone = await sharp(tall).rotate(-90).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const prepared = await tryon.createFashnProvider().prepare([{ slot: 'top', name: 'Shirt', image: phone }], '');
    const meta = await sharp(prepared.productImage).metadata();
    assert.equal(meta.width, 300);
    assert.equal(meta.height, 500);
  });
});

describe('cutout cleanup', () => {
  const svg = (extra: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect x="100" y="100" width="300" height="400" fill="#335"/>${extra}</svg>`)).png().toBuffer();
  const alphaAt = async (b: Buffer, x: number, y: number) => (await sharp(b).extractChannel(3).raw().toBuffer())[y * 800 + x];
  test('drops small detached leftovers (rack bits, specks) but keeps the garment', async () => {
    const out = await keepMainSubject(await svg('<rect x="690" y="40" width="24" height="24" fill="#a00"/>'));
    assert.equal(await alphaAt(out, 250, 300), 255);
    assert.equal(await alphaAt(out, 700, 50), 0);
  });
  test('keeps both items of a pair (e.g. two shoes)', async () => {
    const out = await keepMainSubject(await svg('<rect x="500" y="150" width="200" height="300" fill="#a00"/>'));
    assert.equal(await alphaAt(out, 250, 300), 255);
    assert.equal(await alphaAt(out, 600, 300), 255);
  });
});

// ---- Migration -----------------------------------------------------------------
describe('migrations', () => {
  test('upgrading a v1 database preserves users, wardrobe, profiles and old try-ons', () => {
    const file = path.join(tmp, 'migrate.sqlite');
    const v1 = new DatabaseSync(file);
    v1.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    v1.exec(MIGRATIONS[0]);
    v1.prepare("INSERT INTO schema_migrations VALUES (1, 'x')").run();
    v1.prepare("INSERT INTO users (id, email, password_hash, created_at) VALUES ('usr_mig000', 'm@example.com', 'h', 'x')").run();
    v1.prepare(`INSERT INTO profiles (user_id, body, style, settings, avatar, updated_at) VALUES ('usr_mig000', '{"heightCm":180}', '{"preferredFit":"relaxed"}', '{}', '{"skin":"x"}', 'x')`).run();
    v1.prepare("INSERT INTO tryon_jobs (id, user_id, provider, status, person_path, garment_item_id, result_path, created_at, updated_at) VALUES ('try_old000', 'usr_mig000', 'fashn', 'COMPLETED', 'p.jpg', 'itm_x', 'r.png', 'x', 'x')").run();
    v1.close();
    const db2 = openDb(file);
    assert.equal((db2.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n, 1);
    const prof = db2.prepare("SELECT body, style FROM profiles WHERE user_id = 'usr_mig000'").get() as { body: string; style: string };
    assert.equal(JSON.parse(prof.body).heightCm, 180);
    const cols = (db2.prepare('PRAGMA table_info(profiles)').all() as { name: string }[]).map((c) => c.name);
    assert.ok(!cols.includes('avatar'));
    const gen = db2.prepare("SELECT status, result_path FROM tryon_generations WHERE id = 'try_old000'").get() as { status: string; result_path: string };
    assert.equal(gen.status, 'COMPLETED');
    assert.equal(gen.result_path, 'r.png');
    assert.equal((db2.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number }).v, MIGRATIONS.length);
    db2.close();
  });
});
