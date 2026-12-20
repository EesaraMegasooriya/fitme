import { secrets, config } from '../config.ts';

/**
 * Photoroom Remove Background API (Basic plan).
 * Verified against https://docs.photoroom.com/remove-background-api-basic-plan (Dec 2026):
 *   POST https://sdk.photoroom.com/v1/segment
 *   Header  x-api-key: <key>
 *   Body    multipart/form-data, field `image_file` (PNG/JPEG/WEBP/HEIC, ≤ 50 MB, ≤ 6,000 px)
 *   Options format=png (default, keeps transparency), size=preview|medium|hd|full (default full), crop
 *   Response: binary image (PNG by default)
 */
export const PHOTOROOM_ENDPOINT = 'https://sdk.photoroom.com/v1/segment';

export class PhotoroomError extends Error {
  status: number;
  retryable: boolean;
  constructor(message: string, status: number, retryable: boolean) {
    super(message);
    this.status = status;
    this.retryable = retryable;
  }
}

export const photoroomConfigured = () => secrets.photoroomKey().length > 0;

/** Allows tests to substitute the network call; production uses global fetch. */
let fetchImpl: typeof fetch = (...args) => fetch(...args);
export function __setPhotoroomFetch(f: typeof fetch) { fetchImpl = f; }

export async function removeBackground(image: Buffer, mime: string, filename: string): Promise<Buffer> {
  const key = secrets.photoroomKey();
  if (!key) throw new PhotoroomError('Background removal is not configured on the server.', 503, false);

  const form = new FormData();
  form.append('image_file', new Blob([new Uint8Array(image)], { type: mime }), filename);
  form.append('format', 'png');
  form.append('size', 'full');

  let res: Response;
  try {
    res = await fetchImpl(PHOTOROOM_ENDPOINT, {
      method: 'POST',
      headers: { 'x-api-key': key, Accept: 'image/png, application/json' },
      body: form,
      signal: AbortSignal.timeout(config.photoroomTimeoutMs),
    });
  } catch (err) {
    const timeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new PhotoroomError(timeout ? 'Background removal timed out. Please retry.' : 'Could not reach the background-removal service.', 504, true);
  }

  if (!res.ok) {
    // Error bodies are JSON ({detail, status_code, type}); never echo raw bodies that could include request data.
    let detail = '';
    try { const body = (await res.json()) as { detail?: unknown; message?: unknown }; detail = String(body.detail ?? body.message ?? '').slice(0, 200); } catch { /* ignore */ }
    const s = res.status;
    if (s === 429) throw new PhotoroomError('Background-removal rate limit reached. Please retry in a minute.', s, true);
    if (s === 402) throw new PhotoroomError('The Photoroom account has run out of credits.', s, false);
    if (s === 401 || s === 403) throw new PhotoroomError('The Photoroom API key was rejected by the service.', s, false);
    if (s === 400 || s === 413 || s === 415 || s === 422) throw new PhotoroomError(detail ? `Photoroom could not process this image: ${detail}` : 'Photoroom could not process this image.', s, false);
    throw new PhotoroomError('The background-removal service had a problem. Please retry.', s, s >= 500);
  }

  const type = res.headers.get('content-type') ?? '';
  if (type.includes('application/json')) {
    const body = (await res.json()) as { base64img?: string };
    if (!body.base64img) throw new PhotoroomError('Unexpected response from background-removal service.', 502, true);
    return Buffer.from(body.base64img.replace(/^data:image\/\w+;base64,/, ''), 'base64');
  }
  return Buffer.from(await res.arrayBuffer());
}
