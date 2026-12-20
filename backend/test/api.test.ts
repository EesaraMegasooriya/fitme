import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import sharp from 'sharp';
import { garmentPhoto, makeApp, multipart, photoroom, shirtFields, signUp, transparentCutout } from './helpers.ts';

const { app, queue, tmp } = await makeApp();
after(() => app.close());

let fetchCalls = 0;
let nextResponses: (() => Response)[] = [];
photoroom.__setPhotoroomFetch((async (url: string | URL | Request, init?: RequestInit) => {
  fetchCalls++;
  assert.equal(String(url), 'https://sdk.photoroom.com/v1/segment');
  assert.equal((init?.headers as Record<string, string>)['x-api-key'], 'test-key-not-real');
  assert.ok(init?.body instanceof FormData && (init.body as FormData).get('image_file'));
  const next = nextResponses.shift();
  if (next) return next();
  return new Response(new Uint8Array(await transparentCutout()), { status: 200, headers: { 'content-type': 'image/png' } });
}) as typeof fetch);

const pngResponse = async () => { const b = await transparentCutout(); return () => new Response(new Uint8Array(b), { headers: { 'content-type': 'image/png' } }); };

describe('auth', () => {
  test('register, me, logout, login', async () => {
    const { cookie } = await signUp(app, 'auth@example.com');
    const me = await app.inject({ url: '/api/auth/me', headers: { cookie } });
    assert.equal(me.statusCode, 200);
    assert.equal(me.json().user.email, 'auth@example.com');
    assert.equal((await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } })).statusCode, 200);
    assert.equal((await app.inject({ url: '/api/auth/me', headers: { cookie } })).statusCode, 401);
    const bad = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'auth@example.com', password: 'nope-nope' } });
    assert.equal(bad.statusCode, 401);
    const ok = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'AUTH@example.com', password: 'correct-horse-9' } });
    assert.equal(ok.statusCode, 200);
    assert.match(String(ok.headers['set-cookie']), /HttpOnly/i);
  });

  test('duplicate email rejected; unauthenticated data access rejected', async () => {
    await signUp(app, 'dupe@example.com');
    const r = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email: 'dupe@example.com', password: 'whatever-123', firstName: 'X' } });
    assert.equal(r.statusCode, 409);
    assert.equal((await app.inject({ url: '/api/wardrobe' })).statusCode, 401);
  });

  test('cross-origin state change is rejected', async () => {
    const { cookie } = await signUp(app, 'csrf@example.com');
    const r = await app.inject({ method: 'PATCH', url: '/api/profile', headers: { cookie, origin: 'https://evil.example' }, payload: { settings: { theme: 'dark' } } });
    assert.equal(r.statusCode, 403);
  });
});

describe('wardrobe + Photoroom background removal', () => {
  let cookie = '';
  before(async () => {
    ({ cookie } = await signUp(app, 'closet@example.com'));
  });

  test('requires consent before sending photos to Photoroom', async () => {
    const m = multipart({ ...shirtFields, removeBackground: true }, { buffer: await garmentPhoto() });
    const r = await app.inject({ method: 'POST', url: '/api/wardrobe', headers: { cookie, ...m.headers }, payload: m.payload });
    assert.equal(r.statusCode, 409);
    assert.equal(r.json().error, 'consent_required');
  });

  test('rejects non-images', async () => {
    const m = multipart({ ...shirtFields, removeBackground: false }, { buffer: Buffer.from('not an image at all'), type: 'image/jpeg' });
    const r = await app.inject({ method: 'POST', url: '/api/wardrobe', headers: { cookie, ...m.headers }, payload: m.payload });
    assert.equal(r.statusCode, 400);
  });

  test('upload → PENDING → COMPLETED with transparent cutout, original preserved', async () => {
    await app.inject({ method: 'PATCH', url: '/api/profile', headers: { cookie }, payload: { settings: { externalProcessingConsent: true } } });
    const photo = await garmentPhoto();
    const m = multipart({ ...shirtFields, removeBackground: true }, { buffer: photo });
    const r = await app.inject({ method: 'POST', url: '/api/wardrobe', headers: { cookie, ...m.headers }, payload: m.payload });
    assert.equal(r.statusCode, 201, r.body);
    const created = r.json();
    assert.equal(created.bgQueued, true);
    assert.ok(['PENDING', 'PROCESSING'].includes(created.item.backgroundRemoval.status));
    await queue.idle();

    const item = (await app.inject({ url: `/api/wardrobe/${created.item.id}`, headers: { cookie } })).json().item;
    assert.equal(item.backgroundRemoval.status, 'COMPLETED');
    assert.ok(item.images.cutout && item.images.original && item.images.thumbnail);

    const original = await app.inject({ url: item.images.original, headers: { cookie } });
    assert.equal(original.statusCode, 200);
    assert.deepEqual(original.rawPayload, photo, 'original bytes are preserved exactly');

    const cutout = await app.inject({ url: item.images.cutout, headers: { cookie } });
    assert.equal(cutout.headers['content-type'], 'image/png');
    const meta = await sharp(cutout.rawPayload).metadata();
    assert.equal(meta.hasAlpha, true);
    const stats = await sharp(cutout.rawPayload).stats();
    assert.ok(stats.channels[3].min < 255, 'cutout has transparent pixels');
    assert.match(String(cutout.headers['cache-control']), /private/);
  });

  test('eraser touch-up replaces the cutout (same size PNG only)', async () => {
    const items = (await app.inject({ url: '/api/wardrobe', headers: { cookie } })).json().items as { id: string; images: { cutout: string | null } }[];
    const item = items.find((i) => i.images.cutout)!;
    const cut = (await app.inject({ url: item.images.cutout!, headers: { cookie } })).rawPayload;
    const { width = 0, height = 0 } = await sharp(cut).metadata();
    // Erase the left half.
    const erased = await sharp(cut).composite([{ input: { create: { width: Math.floor(width / 2), height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } }, left: 0, top: 0, blend: 'dest-out' }]).png().toBuffer();
    const m = multipart({}, { buffer: erased, filename: 'cutout.png', type: 'image/png' });
    const r = await app.inject({ method: 'POST', url: `/api/wardrobe/${item.id}/cutout`, headers: { cookie, ...m.headers }, payload: m.payload });
    assert.equal(r.statusCode, 200, r.body);
    assert.notEqual(r.json().item.images.cutout, item.images.cutout);
    const next = (await app.inject({ url: r.json().item.images.cutout, headers: { cookie } })).rawPayload;
    assert.ok((await sharp(next).metadata()).width! < width, 'erased area is trimmed away');
    // A different-size image is refused.
    const bad = multipart({}, { buffer: await sharp(erased).resize(50, 50).png().toBuffer(), filename: 'c.png', type: 'image/png' });
    assert.equal((await app.inject({ method: 'POST', url: `/api/wardrobe/${item.id}/cutout`, headers: { cookie, ...bad.headers }, payload: bad.payload })).statusCode, 400);
  });

  test('failure → FAILED with message, retry → COMPLETED; duplicate request blocked', async () => {
    const err500 = () => new Response(JSON.stringify({ detail: 'boom' }), { status: 500, headers: { 'content-type': 'application/json' } });
    nextResponses = [err500, err500, err500]; // initial + 2 automatic retries
    const m = multipart({ ...shirtFields, name: 'Fails first', removeBackground: true }, { buffer: await garmentPhoto('#6B4226') });
    const id = (await app.inject({ method: 'POST', url: '/api/wardrobe', headers: { cookie, ...m.headers }, payload: m.payload })).json().item.id;
    await queue.idle();
    let item = (await app.inject({ url: `/api/wardrobe/${id}`, headers: { cookie } })).json().item;
    assert.equal(item.backgroundRemoval.status, 'FAILED');
    assert.match(item.backgroundRemoval.error, /retry/i);
    assert.equal(item.images.cutout, null);
    assert.ok(item.images.original, 'original kept after failure');

    nextResponses = [await pngResponse()];
    const retry = await app.inject({ method: 'POST', url: `/api/wardrobe/${id}/remove-background`, headers: { cookie } });
    assert.equal(retry.statusCode, 202);
    const dup = await app.inject({ method: 'POST', url: `/api/wardrobe/${id}/remove-background`, headers: { cookie } });
    assert.equal(dup.json().duplicate, true, 'second request while pending is a no-op');
    await queue.idle();
    item = (await app.inject({ url: `/api/wardrobe/${id}`, headers: { cookie } })).json().item;
    assert.equal(item.backgroundRemoval.status, 'COMPLETED');
  });

  test('non-retryable errors (402) fail fast; opaque results are rejected', async () => {
    const before = fetchCalls;
    nextResponses = [() => new Response(JSON.stringify({ detail: 'no credits' }), { status: 402, headers: { 'content-type': 'application/json' } })];
    const m = multipart({ ...shirtFields, name: 'Credits', removeBackground: true }, { buffer: await garmentPhoto() });
    const id = (await app.inject({ method: 'POST', url: '/api/wardrobe', headers: { cookie, ...m.headers }, payload: m.payload })).json().item.id;
    await queue.idle();
    let item = (await app.inject({ url: `/api/wardrobe/${id}`, headers: { cookie } })).json().item;
    assert.equal(fetchCalls - before, 1, 'no automatic retry for 402');
    assert.match(item.backgroundRemoval.error, /credits/);

    const opaque = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#fff' } }).png().toBuffer();
    nextResponses = [() => new Response(new Uint8Array(opaque), { headers: { 'content-type': 'image/png' } })];
    await app.inject({ method: 'POST', url: `/api/wardrobe/${id}/remove-background`, headers: { cookie } });
    await queue.idle();
    item = (await app.inject({ url: `/api/wardrobe/${id}`, headers: { cookie } })).json().item;
    assert.equal(item.backgroundRemoval.status, 'FAILED');
    assert.match(item.backgroundRemoval.error, /alpha|transparent/i);
  });

  test('edit, favorite, wear, delete removes files', async () => {
    const m = multipart({ ...shirtFields, name: 'Editable', removeBackground: false }, { buffer: await garmentPhoto() });
    const item = (await app.inject({ method: 'POST', url: '/api/wardrobe', headers: { cookie, ...m.headers }, payload: m.payload })).json().item;
    assert.equal(item.backgroundRemoval.status, null);
    const patched = (await app.inject({ method: 'PATCH', url: `/api/wardrobe/${item.id}`, headers: { cookie }, payload: { name: 'Edited', favorite: true, subcategory: 'polo', brand: 'Linea' } })).json().item;
    assert.equal(patched.name, 'Edited');
    assert.equal(patched.favorite, true);
    assert.equal(patched.category, 'tops');
    const worn = (await app.inject({ method: 'POST', url: `/api/wardrobe/${item.id}/wear`, headers: { cookie } })).json().item;
    assert.equal(worn.wearCount, 1);
    const files = fs.readdirSync(path.join(tmp, 'uploads/users')).length;
    assert.ok(files > 0);
    assert.equal((await app.inject({ method: 'DELETE', url: `/api/wardrobe/${item.id}`, headers: { cookie } })).statusCode, 200);
    assert.equal((await app.inject({ url: item.images.original, headers: { cookie } })).statusCode, 404);
  });
});

describe('ownership isolation', () => {
  test("users cannot read, edit, delete or reference another user's data", async () => {
    const a = await signUp(app, 'alice@example.com');
    const b = await signUp(app, 'bob@example.com');
    const m = multipart({ ...shirtFields, removeBackground: false }, { buffer: await garmentPhoto() });
    const item = (await app.inject({ method: 'POST', url: '/api/wardrobe', headers: { cookie: a.cookie, ...m.headers }, payload: m.payload })).json().item;

    assert.equal((await app.inject({ url: `/api/wardrobe/${item.id}`, headers: { cookie: b.cookie } })).statusCode, 404);
    assert.equal((await app.inject({ url: item.images.original, headers: { cookie: b.cookie } })).statusCode, 404);
    assert.equal((await app.inject({ url: item.images.original })).statusCode, 401);
    assert.equal((await app.inject({ method: 'PATCH', url: `/api/wardrobe/${item.id}`, headers: { cookie: b.cookie }, payload: { name: 'pwned' } })).statusCode, 404);
    assert.equal((await app.inject({ method: 'DELETE', url: `/api/wardrobe/${item.id}`, headers: { cookie: b.cookie } })).statusCode, 404);
    assert.equal((await app.inject({ url: '/api/wardrobe', headers: { cookie: b.cookie } })).json().items.length, 0);
    const steal = await app.inject({ method: 'POST', url: '/api/outfits', headers: { cookie: b.cookie }, payload: { name: 'Stolen', items: [{ kind: 'wardrobe', id: item.id }] } });
    assert.equal(steal.statusCode, 400);
  });
});

describe('outfits, shopping, calendar, stylist', () => {
  let cookie = '';
  const ids: Record<string, string> = {};
  before(async () => {
    ({ cookie } = await signUp(app, 'stylist@example.com'));
    const add = async (name: string, subcategory: string, primaryColor: string, occasions: string[]) => {
      const m = multipart({ name, subcategory, primaryColor, occasions, removeBackground: false }, { buffer: await garmentPhoto() });
      return (await app.inject({ method: 'POST', url: '/api/wardrobe', headers: { cookie, ...m.headers }, payload: m.payload })).json().item.id as string;
    };
    ids.tee = await add('White tee', 't-shirt', 'white', ['casual']);
    ids.jeans = await add('Dark jeans', 'jeans', 'navy', ['casual']);
    ids.chinos = await add('Beige chinos', 'chinos', 'beige', ['casual', 'work']);
    ids.sneakers = await add('White sneakers', 'sneakers', 'white', ['casual']);
    ids.watch = await add('Black watch', 'watch', 'black', []);
  });

  test('save, reopen, duplicate independently, edit copy', async () => {
    const layout = { [`wardrobe:${ids.tee}`]: { x: 50, y: 25, scale: 1, rotation: 0, z: 1 }, [`wardrobe:${ids.jeans}`]: { x: 48, y: 62, scale: 1.1, rotation: -4, z: 2 } };
    const created = await app.inject({ method: 'POST', url: '/api/outfits', headers: { cookie }, payload: {
      name: 'Weekend', occasion: 'casual', season: 'summer', tags: ['easy'], items: [{ kind: 'wardrobe', id: ids.tee }, { kind: 'wardrobe', id: ids.jeans }, { kind: 'wardrobe', id: ids.sneakers }], layout,
    } });
    assert.equal(created.statusCode, 201, created.body);
    const outfit = created.json().outfit;
    const reopened = (await app.inject({ url: `/api/outfits/${outfit.id}`, headers: { cookie } })).json().outfit;
    assert.deepEqual(reopened.layout, layout);
    assert.equal(reopened.items.length, 3);

    const copy = (await app.inject({ method: 'POST', url: `/api/outfits/${outfit.id}/duplicate`, headers: { cookie } })).json().outfit;
    assert.notEqual(copy.id, outfit.id);
    const items = copy.items.map((i: { kind: string; id: string }) => (i.id === ids.jeans ? { kind: 'wardrobe', id: ids.chinos } : i));
    const editedLayout = { ...copy.layout, [`wardrobe:${ids.chinos}`]: copy.layout[`wardrobe:${ids.jeans}`] };
    const edited = (await app.inject({ method: 'PATCH', url: `/api/outfits/${copy.id}`, headers: { cookie }, payload: { name: 'Weekend (chinos)', items, layout: editedLayout } })).json().outfit;
    assert.ok(edited.items.some((i: { id: string }) => i.id === ids.chinos));
    assert.equal(edited.layout[`wardrobe:${ids.jeans}`], undefined, 'stale layout entries removed');

    const original = (await app.inject({ url: `/api/outfits/${outfit.id}`, headers: { cookie } })).json().outfit;
    assert.deepEqual(original.items.map((i: { id: string }) => i.id), [ids.tee, ids.jeans, ids.sneakers], 'original unchanged');
    assert.equal(original.name, 'Weekend');

    const png = await sharp({ create: { width: 400, height: 480, channels: 4, background: '#f4f1ec' } }).png().toBuffer();
    const prev = await app.inject({ method: 'PUT', url: `/api/outfits/${outfit.id}/preview`, headers: { cookie, 'content-type': 'image/png' }, payload: png });
    assert.equal(prev.statusCode, 200, prev.body);
    assert.ok(prev.json().outfit.previewUrl);
    const copy2 = (await app.inject({ method: 'POST', url: `/api/outfits/${outfit.id}/duplicate`, headers: { cookie } })).json().outfit;
    assert.ok(copy2.previewUrl, 'duplicate carries its own preview');
    await app.inject({ method: 'DELETE', url: `/api/outfits/${copy2.id}`, headers: { cookie } });
    const stillThere = await app.inject({ url: prev.json().outfit.previewUrl, headers: { cookie } });
    assert.equal(stillThere.statusCode, 200, 'deleting the copy keeps the original preview');
    ids.outfit = outfit.id;
  });

  test('catalog product: wishlist, add to outfit, purchase moves it into wardrobe', async () => {
    const saved = (await app.inject({ method: 'POST', url: '/api/products/from-catalog', headers: { cookie }, payload: { catalogId: 'jacket-camel-wool', wishlisted: true } })).json().product;
    assert.equal(saved.ownership, 'WISHLIST');
    const planned = (await app.inject({ method: 'PATCH', url: `/api/products/${saved.id}`, headers: { cookie }, payload: { planning: true, size: 'L', measurements: { chest: 112 } } })).json().product;
    assert.equal(planned.ownership, 'PLANNING');
    assert.equal(planned.size, 'L');
    assert.equal(planned.measurements.chest, 112);
    const outfit = (await app.inject({ method: 'POST', url: '/api/outfits', headers: { cookie }, payload: {
      name: 'With blazer', items: [{ kind: 'wardrobe', id: ids.tee }, { kind: 'wardrobe', id: ids.chinos }, { kind: 'product', id: saved.id }],
      layout: { [`product:${saved.id}`]: { x: 30, y: 30, scale: 1, rotation: 0, z: 3 } },
    } })).json().outfit;
    const items = (await app.inject({ url: '/api/wardrobe', headers: { cookie } })).json().items;
    assert.ok(!items.some((i: { sourceProductId: string }) => i.sourceProductId === saved.id), 'not owned until purchased');

    const bought = (await app.inject({ method: 'POST', url: `/api/products/${saved.id}/purchase`, headers: { cookie }, payload: { size: 'M' } })).json();
    assert.equal(bought.product.ownership, 'OWNED');
    assert.equal(bought.item.sourceProductId, saved.id);
    assert.ok(bought.item.images.original);
    const after = (await app.inject({ url: `/api/outfits/${outfit.id}`, headers: { cookie } })).json().outfit;
    assert.ok(after.items.some((i: { kind: string; id: string }) => i.kind === 'wardrobe' && i.id === bought.item.id));
    assert.ok(after.layout[`wardrobe:${bought.item.id}`]);
  });

  test('calendar CRUD', async () => {
    const e = (await app.inject({ method: 'POST', url: '/api/calendar', headers: { cookie }, payload: { date: '2026-12-24', outfitId: ids.outfit, type: 'event', note: 'Dinner' } })).json().entry;
    assert.equal(e.outfitName, 'Weekend');
    const list = (await app.inject({ url: '/api/calendar?from=2026-12-01&to=2026-12-31', headers: { cookie } })).json().entries;
    assert.equal(list.length, 1);
    const moved = (await app.inject({ method: 'PATCH', url: `/api/calendar/${e.id}`, headers: { cookie }, payload: { date: '2026-12-25' } })).json().entry;
    assert.equal(moved.date, '2026-12-25');
    assert.equal((await app.inject({ method: 'DELETE', url: `/api/calendar/${e.id}`, headers: { cookie } })).statusCode, 200);
  });

  test('stylist recommendations reference real wardrobe ids with explanations', async () => {
    const r = (await app.inject({ url: '/api/stylist/recommendations?occasion=casual&season=any', headers: { cookie } })).json();
    assert.ok(r.recommendations.length > 0);
    const owned = new Set((await app.inject({ url: '/api/wardrobe', headers: { cookie } })).json().items.map((i: { id: string }) => i.id));
    for (const rec of r.recommendations) {
      assert.ok(rec.items.every((i: { kind: string; id: string }) => i.kind === 'wardrobe' && owned.has(i.id)));
      assert.ok(rec.reasons.length > 0);
      assert.ok(rec.score >= 30 && rec.score <= 98);
    }
  });

  test('try-on reports not configured without FASHN key and never fabricates', async () => {
    const cfg = (await app.inject({ url: '/api/tryon/config', headers: { cookie } })).json();
    assert.equal(cfg.configured, false);
    const r = await app.inject({ method: 'POST', url: '/api/tryon/generations', headers: { cookie }, payload: { items: [{ kind: 'wardrobe', id: ids.tee }], useFitHints: true, confirmCredits: 1 } });
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().error, 'not_configured');
    assert.equal((await app.inject({ url: '/api/tryon/generations', headers: { cookie } })).json().generations.length, 0);
  });

  test('dashboard and health never leak secrets', async () => {
    const d = await app.inject({ url: '/api/dashboard', headers: { cookie } });
    assert.equal(d.statusCode, 200);
    assert.equal(d.json().stats.wardrobe, 6);
    const h = await app.inject({ url: '/api/health' });
    for (const body of [d.body, h.body]) assert.ok(!body.includes('test-key-not-real'));
    assert.equal(h.json().services.backgroundRemoval, true);
  });
});
