import sharp from 'sharp';
import { config, secrets } from '../config.ts';
import type { DB } from '../db.ts';
import { now } from '../db.ts';
import { composeOutfitImage, type OutfitSlot } from './images.ts';
import { readFile, relPath, writeFile } from './storage.ts';

/**
 * Real-photo virtual try-on behind a provider interface. FASHN is the first implementation.
 * Rules: nothing is generated without an explicit user request, results are never fabricated,
 * and a paid request that may have been accepted is never re-sent automatically.
 */
export interface TryOnCapabilities {
  /** Outfit slots the provider can dress. */
  slots: OutfitSlot[];
  /** 'composite' = several garments merged into one outfit image; 'single' = one garment per request. */
  multiGarment: 'composite' | 'single';
  maxGarments: number;
  /** Whether a free-text styling instruction (used for fit hints) is accepted. */
  acceptsPrompt: boolean;
}

export interface TryOnGarment { slot: OutfitSlot; name: string; image: Buffer }
export interface PreparedTryOn { productImage: Buffer; category: string | null; prompt: string }
export type PollResult =
  | { state: 'pending'; providerStatus: string; creditsUsed?: number }
  | { state: 'completed'; outputUrl: string; creditsUsed?: number }
  | { state: 'failed'; code: string; message: string; creditsUsed?: number };

export interface VirtualTryOnProvider {
  id: string;
  model: string;
  label: string;
  configured(): boolean;
  capabilities(): TryOnCapabilities;
  /** Credits one generation will cost with the current settings. */
  creditsPerRun(): number;
  settings(): Record<string, string | number>;
  prepare(garments: TryOnGarment[], prompt: string): Promise<PreparedTryOn>;
  submit(person: Buffer, prepared: PreparedTryOn, signal: AbortSignal): Promise<{ externalId: string; creditsUsed?: number }>;
  poll(externalId: string, signal: AbortSignal): Promise<PollResult>;
  download(url: string, signal: AbortSignal): Promise<Buffer>;
}

/** Error raised by a provider; `retryable` means the request was rejected before any job was created. */
export class TryOnError extends Error {
  code: string;
  retryable: boolean;
  constructor(code: string, message: string, retryable = false) { super(message); this.code = code; this.retryable = retryable; }
}

let fetchImpl: typeof fetch = (...a) => fetch(...a);
/** Test hook: replace the HTTP client so tests never reach the real (paid) API. */
export function __setTryOnFetch(f: typeof fetch | null) { fetchImpl = f ?? ((...a) => fetch(...a)); }

const FASHN = 'https://api.fashn.ai/v1';
const dataUri = (b: Buffer, mime: string) => `data:${mime};base64,${b.toString('base64')}`;
const credits = (res: Response) => { const n = Number(res.headers.get('x-fashn-credits-used')); return Number.isFinite(n) && n >= 0 && res.headers.has('x-fashn-credits-used') ? n : undefined; };

/** Documented FASHN job error names → messages a user can act on. */
const FASHN_JOB_ERRORS: Record<string, string> = {
  ImageLoadError: 'The provider could not read one of the images. Try a different photo.',
  ContentModerationError: 'The provider’s content filter declined this photo.',
  InputValidationError: 'The provider rejected the inputs (image size or proportions).',
  PoseError: 'No full-body pose was detected. Use a clear, front-facing, full-body photo.',
  ThirdPartyError: 'The provider had a temporary problem. You can retry — failed runs are not charged.',
  UnavailableError: 'The provider is temporarily unavailable. You can retry — failed runs are not charged.',
  PipelineError: 'The provider failed while generating. You can retry — failed runs are not charged.',
};

/**
 * FASHN (docs.fashn.ai, read 2026-12-20):
 *   POST /v1/run  { model_name, inputs }  Authorization: Bearer <key>  → { id, error }
 *   GET  /v1/status/<id> → { status: starting|in_queue|processing|completed|failed, output: [url], error: { name, message } }
 *   tryon-max: product_image + model_image (+ prompt, generation_mode, resolution, num_images, output_format);
 *              supports clothing, shoes, hats, bags; FASHN recommends one product image showing the whole outfit.
 *   tryon-v1.6: garment_image + model_image, category tops|bottoms|one-pieces; one garment, no prompt.
 *   Inputs may be base64 data URIs (private photos never get public URLs). Output URLs expire after ~3 days,
 *   so results are downloaded immediately and stored privately. Failed predictions are not charged.
 */
export function createFashnProvider(): VirtualTryOnProvider {
  const model = () => config.fashn.model;
  const isMax = () => model() === 'tryon-max';
  const headers = () => ({ Authorization: `Bearer ${secrets.fashnKey()}`, 'Content-Type': 'application/json' });

  return {
    id: 'fashn',
    get model() { return model(); },
    label: 'FASHN',
    configured: () => secrets.fashnKey().length > 0,
    capabilities: () => isMax()
      ? { slots: ['top', 'outerwear', 'bottom', 'shoes', 'accessory'], multiGarment: 'composite', maxGarments: 6, acceptsPrompt: true }
      : { slots: ['top', 'outerwear', 'bottom'], multiGarment: 'single', maxGarments: 1, acceptsPrompt: false },
    creditsPerRun() {
      if (!isMax()) return 1;
      const table = { fast: { '1k': 1, '2k': 1, '4k': 1 }, balanced: { '1k': 1, '2k': 1, '4k': 2 }, quality: { '1k': 2, '2k': 2, '4k': 3 } } as const;
      return table[config.fashn.generationMode]?.[config.fashn.resolution] ?? 2;
    },
    settings: (): Record<string, string | number> => (isMax()
      ? { model: model(), generation_mode: config.fashn.generationMode, resolution: config.fashn.resolution, num_images: 1 }
      : { model: model(), mode: 'balanced', num_samples: 1 }),

    async prepare(garments, prompt) {
      if (!garments.length) throw new TryOnError('missing_garment', 'Select at least one garment');
      if (isMax()) {
        const productImage = garments.length === 1
          ? await sharp(garments[0].image).rotate().flatten({ background: '#FFFFFF' }).png().toBuffer() // rotate(): honour phone EXIF orientation
          : await composeOutfitImage(garments.map((g) => ({ slot: g.slot, image: g.image })));
        return { productImage, category: null, prompt };
      }
      const g = garments[0];
      return { productImage: await sharp(g.image).rotate().png().toBuffer(), category: g.slot === 'bottom' ? 'bottoms' : 'tops', prompt: '' };
    },

    async submit(person, prepared, signal) {
      if (!secrets.fashnKey()) throw new TryOnError('not_configured', 'Virtual try-on is not configured');
      const inputs = isMax()
        ? {
          model_image: dataUri(person, 'image/jpeg'),
          product_image: dataUri(prepared.productImage, 'image/png'),
          ...(prepared.prompt ? { prompt: prepared.prompt } : {}),
          generation_mode: config.fashn.generationMode,
          resolution: config.fashn.resolution,
          num_images: 1,
          output_format: 'png',
        }
        : {
          model_image: dataUri(person, 'image/jpeg'),
          garment_image: dataUri(prepared.productImage, 'image/png'),
          category: prepared.category ?? 'auto',
          garment_photo_type: 'flat-lay',
          mode: 'balanced',
          num_samples: 1,
          output_format: 'png',
        };
      let res: Response;
      try {
        res = await fetchImpl(`${FASHN}/run`, { method: 'POST', headers: headers(), body: JSON.stringify({ model_name: model(), inputs }), signal });
      } catch (err) {
        // Unknown whether FASHN received it: not safe to resend automatically.
        throw new TryOnError('network', signal.aborted ? 'The request to the provider timed out' : 'Could not reach the try-on provider', false);
      }
      const body = (await res.json().catch(() => ({}))) as { id?: string; error?: unknown; message?: string };
      if (res.ok && body.id) return { externalId: body.id, creditsUsed: credits(res) };
      const name = typeof body.error === 'string' ? body.error : '';
      if (res.status === 401) throw new TryOnError('auth', 'The try-on provider rejected the API key.');
      if (res.status === 429 && name === 'OutOfCredits') throw new TryOnError('credits', 'The try-on provider account is out of credits.');
      if (res.status === 429) throw new TryOnError('rate_limited', 'The try-on provider is busy. Please retry in a minute.', true);
      if (res.status >= 500) throw new TryOnError('provider_error', 'The try-on provider had a temporary problem.', true);
      throw new TryOnError('rejected', `The try-on provider rejected the request${body.message ? `: ${String(body.message).slice(0, 160)}` : ''}`);
    },

    async poll(externalId, signal) {
      const res = await fetchImpl(`${FASHN}/status/${encodeURIComponent(externalId)}`, { headers: headers(), signal });
      if (res.status === 429 || res.status >= 500) return { state: 'pending', providerStatus: `http_${res.status}` };
      const st = (await res.json().catch(() => ({}))) as { status?: string; output?: string[]; error?: { name?: string; message?: string } | null };
      const used = credits(res);
      if (st.status === 'completed' && st.output?.[0]) return { state: 'completed', outputUrl: st.output[0], creditsUsed: used };
      if (st.status === 'failed' || (!res.ok && res.status !== 404)) {
        const code = st.error?.name || `http_${res.status}`;
        return { state: 'failed', code, message: FASHN_JOB_ERRORS[code] ?? (st.error?.message ? `Try-on failed: ${st.error.message.slice(0, 160)}` : 'Try-on failed'), creditsUsed: used };
      }
      if (res.status === 404) return { state: 'failed', code: 'not_found', message: 'The provider no longer has this job.' };
      return { state: 'pending', providerStatus: st.status ?? 'unknown' };
    },

    async download(url, signal) {
      if (!/^https:\/\//.test(url)) throw new TryOnError('bad_output', 'The provider returned an invalid result');
      const res = await fetchImpl(url, { signal });
      if (!res.ok) throw new TryOnError('download', 'Could not download the generated image');
      return Buffer.from(await res.arrayBuffer());
    },
  };
}

let provider: VirtualTryOnProvider = createFashnProvider();
export const tryOnProvider = () => provider;
/** Test hook. */
export function __setTryOnProvider(p: VirtualTryOnProvider | null) { provider = p ?? createFashnProvider(); }

interface GenRow {
  id: string; user_id: string; status: string; phase: string; person_path: string | null; prompt: string;
  external_id: string | null; input_path: string | null; credits_estimated: number; created_at: string;
}
interface ItemRow { kind: 'wardrobe' | 'product'; ref_id: string; slot: OutfitSlot; name: string }

/**
 * Runs generations one at a time (FASHN does the heavy lifting; this keeps the server idle).
 * States: PENDING(preparing) → PROCESSING(uploading → generating → processing) → COMPLETED | FAILED.
 */
export class TryOnQueue {
  private db: DB;
  private running = false;
  private queue: string[] = [];
  private pending = new Set<string>();
  private waiters: (() => void)[] = [];
  /** Waits before re-submitting a request the provider rejected as temporarily busy (never charged). */
  retryDelaysMs = [5000, 15000];
  constructor(db: DB) { this.db = db; }

  /** Resume after a restart without ever paying twice. */
  resume() {
    const rows = this.db.prepare(`SELECT id, phase, external_id FROM tryon_generations WHERE status IN ('PENDING','PROCESSING') ORDER BY created_at`).all() as { id: string; phase: string; external_id: string | null }[];
    for (const r of rows) {
      if (r.external_id) this.enqueue(r.id); // accepted by the provider: just keep polling
      else if (r.phase === 'uploading') {
        this.fail(r.id, 'interrupted', 'The server restarted while sending this request. Check your provider dashboard before retrying.');
      } else this.enqueue(r.id);
    }
  }

  enqueue(id: string) {
    if (this.pending.has(id)) return;
    this.pending.add(id);
    this.queue.push(id);
    void this.pump();
  }

  /** Resolves when the queue is drained (tests). */
  idle() { return this.running || this.queue.length ? new Promise<void>((r) => this.waiters.push(r)) : Promise.resolve(); }

  private set(id: string, fields: Record<string, string | number | null>) {
    const keys = Object.keys(fields);
    this.db.prepare(`UPDATE tryon_generations SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => fields[k]), now(), id);
  }
  private fail(id: string, code: string, message: string, creditsUsed?: number) {
    this.set(id, { status: 'FAILED', phase: 'failed', error_code: code, error: message, ...(creditsUsed !== undefined ? { credits_used: creditsUsed } : {}) });
  }

  private async pump() {
    if (this.running) return;
    this.running = true;
    while (this.queue.length) {
      const id = this.queue.shift()!;
      this.pending.delete(id);
      try { await this.process(id); } catch (err) {
        this.fail(id, err instanceof TryOnError ? err.code : 'internal', err instanceof Error ? err.message : 'Try-on failed');
      }
    }
    this.running = false;
    this.waiters.splice(0).forEach((r) => r());
  }

  private async loadGarment(userId: string, it: ItemRow): Promise<Buffer> {
    if (it.kind === 'wardrobe') {
      const r = this.db.prepare('SELECT cutout_path, original_path FROM wardrobe_items WHERE id = ? AND user_id = ?').get(it.ref_id, userId) as { cutout_path: string | null; original_path: string | null } | undefined;
      const p = r?.cutout_path ?? r?.original_path;
      if (!p) throw new TryOnError('missing_garment', `“${it.name || 'A garment'}” is no longer in your wardrobe`);
      return readFile(p);
    }
    const r = this.db.prepare('SELECT image_path, catalog_id FROM products WHERE id = ? AND user_id = ?').get(it.ref_id, userId) as { image_path: string | null; catalog_id: string | null } | undefined;
    if (!r) throw new TryOnError('missing_garment', `“${it.name || 'A product'}” was removed`);
    if (r.image_path) return readFile(r.image_path);
    if (r.catalog_id) {
      const { catalogImageBuffer } = await import('../catalog.ts');
      const buf = await catalogImageBuffer(r.catalog_id);
      if (buf) return buf;
    }
    throw new TryOnError('missing_garment', `“${it.name || 'A product'}” has no image`);
  }

  private async process(id: string) {
    const p = provider;
    const row = this.db.prepare('SELECT * FROM tryon_generations WHERE id = ?').get(id) as GenRow | undefined;
    if (!row || (row.status !== 'PENDING' && row.status !== 'PROCESSING')) return;
    const signal = AbortSignal.timeout(config.fashn.timeoutMs);
    let externalId = row.external_id;

    if (!externalId) {
      if (!p.configured()) throw new TryOnError('not_configured', 'Virtual try-on is not configured');
      if (!row.person_path) throw new TryOnError('missing_photo', 'The selected photo was deleted');
      this.set(id, { status: 'PROCESSING', phase: 'preparing' });
      const items = this.db.prepare('SELECT kind, ref_id, slot, name FROM tryon_generation_items WHERE generation_id = ? ORDER BY position').all(id) as unknown as ItemRow[];
      const garments: TryOnGarment[] = [];
      for (const it of items) garments.push({ slot: it.slot, name: it.name, image: await this.loadGarment(row.user_id, it) });
      const prepared = await p.prepare(garments, row.prompt);
      const inputRel = row.input_path ?? relPath(row.user_id, 'tryons/inputs', 'png');
      await writeFile(inputRel, prepared.productImage);
      const person = await readFile(row.person_path);
      this.set(id, { phase: 'uploading', input_path: inputRel });

      // Only requests the provider explicitly rejected before creating a job are retried (never charged).
      let submitted: { externalId: string; creditsUsed?: number } | null = null;
      for (let attempt = 0; attempt < 3 && !submitted; attempt++) {
        try { submitted = await p.submit(person, prepared, signal); } catch (err) {
          if (err instanceof TryOnError && err.retryable && attempt < 2) { await sleep(this.retryDelaysMs[attempt] ?? 15000); continue; }
          throw err;
        }
      }
      externalId = submitted!.externalId;
      this.set(id, { phase: 'generating', external_id: externalId, ...(submitted!.creditsUsed !== undefined ? { credits_used: submitted!.creditsUsed } : {}) });
    } else {
      this.set(id, { status: 'PROCESSING', phase: 'generating' });
    }

    while (!signal.aborted) {
      await sleep(config.fashn.pollIntervalMs);
      let r: PollResult;
      try { r = await p.poll(externalId, signal); } catch { continue; } // network blip: polling is free
      if (r.state === 'pending') continue;
      if (r.state === 'failed') return this.fail(id, r.code, r.message, r.creditsUsed ?? 0);
      this.set(id, { phase: 'processing', ...(r.creditsUsed !== undefined ? { credits_used: r.creditsUsed } : {}) });
      let out: Buffer;
      try { out = await p.download(r.outputUrl, signal); } catch (err) {
        // The run is finished and paid for at the provider; keep the id so “Check again” can fetch it for free.
        return this.fail(id, 'download', `${err instanceof Error ? err.message : 'Could not download the result'}. Use “Check again” — this does not start a new paid run.`);
      }
      const meta = await sharp(out).metadata().catch(() => null);
      if (!meta?.width) throw new TryOnError('bad_output', 'The provider returned an unreadable image');
      const rel = relPath(row.user_id, 'tryons', 'png');
      await writeFile(rel, out);
      const used = (this.db.prepare('SELECT credits_used FROM tryon_generations WHERE id = ?').get(id) as { credits_used: number | null }).credits_used;
      this.set(id, { status: 'COMPLETED', phase: 'completed', result_path: rel, error: null, error_code: null, completed_at: now(), credits_used: used ?? row.credits_estimated });
      return;
    }
    // Timed out while polling: the job may still finish at the provider, so keep the id for a later check.
    this.fail(id, 'timeout', 'The provider is taking too long. Use “Check again” — this does not start a new paid run.');
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
