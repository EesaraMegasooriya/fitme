import sharp, { type Metadata, type OverlayOptions } from 'sharp';
import { badRequest } from './errors.ts';

// Keep libvips lean on a shared 8 GB machine.
sharp.cache({ memory: 64, files: 0, items: 50 });
sharp.concurrency(1);

export const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp', 'avif']);
const EXT: Record<string, string> = { jpeg: 'jpg', png: 'png', webp: 'webp', avif: 'avif' };
const MIME: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' };
export const mimeFor = (rel: string) => MIME[rel.split('.').pop() ?? ''] ?? 'application/octet-stream';

export interface ValidatedImage { buffer: Buffer; format: string; ext: string; width: number; height: number }

/**
 * Validates an upload by decoding its header with libvips — the declared
 * MIME type and filename are never trusted.
 */
export async function validateImage(buffer: Buffer): Promise<ValidatedImage> {
  let meta: Metadata;
  try {
    meta = await sharp(buffer, { limitInputPixels: 50_000_000 }).metadata();
  } catch {
    throw badRequest('This file is not a supported image. Use JPEG, PNG, WebP or AVIF.');
  }
  if (!meta.format || !ACCEPTED_FORMATS.has(meta.format)) throw badRequest('Unsupported image format. Use JPEG, PNG, WebP or AVIF.');
  if (!meta.width || !meta.height || meta.width < 64 || meta.height < 64) throw badRequest('Image is too small (minimum 64 × 64 px).');
  if (meta.pages && meta.pages > 1) throw badRequest('Animated images are not supported.');
  // EXIF orientations 5–8 swap width and height.
  const rotated = (meta.orientation ?? 1) >= 5;
  return { buffer, format: meta.format, ext: EXT[meta.format], width: rotated ? meta.height : meta.width, height: rotated ? meta.width : meta.height };
}

/**
 * Prepares the copy sent for background removal: auto-oriented, within
 * Photoroom's 6,000 px limit (we cap at 4,000 px to bound memory), high-quality JPEG/PNG.
 * The untouched original is stored separately.
 */
export async function prepareForSegmentation(buffer: Buffer): Promise<{ data: Buffer; mime: string; filename: string }> {
  const img = sharp(buffer, { limitInputPixels: 50_000_000 }).rotate().resize({ width: 4000, height: 4000, fit: 'inside', withoutEnlargement: true });
  const meta = await sharp(buffer).metadata();
  if (meta.hasAlpha) return { data: await img.png({ compressionLevel: 6 }).toBuffer(), mime: 'image/png', filename: 'garment.png' };
  return { data: await img.jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toBuffer(), mime: 'image/jpeg', filename: 'garment.jpg' };
}

/**
 * Confirms that an image returned by the background remover really has
 * transparency: an alpha channel whose minimum is below 255 and that keeps
 * a meaningful amount of visible garment.
 */
export async function verifyTransparency(buffer: Buffer) {
  const img = sharp(buffer);
  const meta = await img.metadata();
  if (!meta.hasAlpha || (meta.channels ?? 0) < 4) return { ok: false, reason: 'Result has no alpha channel' } as const;
  const stats = await img.stats();
  const alpha = stats.channels[3];
  if (!alpha || alpha.min >= 255) return { ok: false, reason: 'Result has no transparent pixels' } as const;
  if (alpha.max === 0) return { ok: false, reason: 'No garment was detected in the photo' } as const;
  // mean alpha / 255 ≈ fraction of opaque area
  const coverage = alpha.mean / 255;
  if (coverage < 0.005) return { ok: false, reason: 'No garment was detected in the photo' } as const;
  return { ok: true, coverage, width: meta.width!, height: meta.height! } as const;
}

/**
 * Keeps the main subject of a cutout and drops detached leftovers (bits of other clothes on a rack,
 * a hanger hook, stray specks). Works on a downscaled alpha mask: connected regions smaller than 20 %
 * of the largest one are removed — so both shoes of a pair (two similar regions) are kept.
 */
export async function keepMainSubject(buffer: Buffer): Promise<Buffer> {
  const meta = await sharp(buffer).metadata();
  const W = meta.width!, H = meta.height!;
  const scale = Math.min(1, 512 / Math.max(W, H));
  const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
  const alpha = await sharp(buffer).ensureAlpha().extractChannel(3).resize(w, h, { fit: 'fill' }).raw().toBuffer();
  const labels = new Int32Array(w * h);
  const sizes: number[] = [0];
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (labels[i] || alpha[i] < 128) continue;
    const id = sizes.length;
    let n = 0;
    labels[i] = id; stack.push(i);
    while (stack.length) {
      const p = stack.pop()!; n++;
      const x = p % w, y = (p / w) | 0;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && !labels[q] && alpha[q] >= 128) { labels[q] = id; stack.push(q); }
      }
    }
    sizes.push(n);
  }
  if (sizes.length <= 2) return buffer; // one region (or none): nothing to clean
  const largest = Math.max(...sizes);
  const keep = sizes.map((n) => n >= largest * 0.2);
  if (keep.slice(1).every(Boolean)) return buffer;
  // Mask of kept regions, dilated slightly so soft edges are not cut, then scaled back up.
  const mask = Buffer.alloc(w * h);
  for (let i = 0; i < w * h; i++) {
    if (keep[labels[i]]) mask[i] = 255;
    else if (!labels[i] && alpha[i] > 0) {
      // faint edge pixels belong to whichever neighbour region is kept
      const x = i % w, y = (i / w) | 0;
      const near = [x > 0 ? i - 1 : i, x < w - 1 ? i + 1 : i, y > 0 ? i - w : i, y < h - 1 ? i + w : i];
      if (near.some((q) => labels[q] && keep[labels[q]])) mask[i] = 255;
    }
  }
  const fullMask = await sharp(mask, { raw: { width: w, height: h, channels: 1 } }).dilate(1).resize(W, H, { fit: 'fill', kernel: 'linear' }).blur(1).extractChannel(0).raw().toBuffer();
  const rgba = await sharp(buffer).ensureAlpha().raw().toBuffer();
  for (let i = 0, j = 3; i < W * H; i++, j += 4) rgba[j] = Math.min(rgba[j], fullMask[i]);
  return sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
}

/** Trims empty transparent border and stores a lossless PNG (no destructive compression). */
export async function finalizeCutout(buffer: Buffer) {
  const out = await sharp(await keepMainSubject(buffer)).trim({ threshold: 1 }).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer({ resolveWithObject: true });
  return { data: out.data, width: out.info.width, height: out.info.height };
}

/** Small WebP thumbnail that keeps transparency, for grids and pickers. */
export async function makeThumbnail(buffer: Buffer, size = 480) {
  return sharp(buffer, { limitInputPixels: 50_000_000 })
    .rotate()
    .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 86, alphaQuality: 100, effort: 4 })
    .toBuffer();
}

/** Normalised display copy for user photos (try-on person photos, product photos). */
export async function normalizePhoto(buffer: Buffer, max = 2048) {
  return sharp(buffer, { limitInputPixels: 50_000_000 })
    .rotate()
    .resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 92 })
    .toBuffer();
}

export type OutfitSlot = 'top' | 'outerwear' | 'bottom' | 'shoes' | 'accessory';

/**
 * Builds the single "whole outfit" product image FASHN recommends for multi-garment try-on
 * (tryon-max: "Send one product_image that shows the whole outfit in a single request").
 * Garments are laid out flat on white, top-to-toe: [outerwear | top] / bottom / shoes,
 * with accessories in a narrow right-hand column. Cutouts keep their aspect ratio.
 */
export async function composeOutfitImage(pieces: { slot: OutfitSlot; image: Buffer }[], size = { width: 1024, height: 1536 }) {
  const { width: W, height: H } = size;
  const pad = 24;
  const accessories = pieces.filter((p) => p.slot === 'accessory');
  const mainW = accessories.length ? Math.round(W * 0.78) : W;
  const uppers = pieces.filter((p) => p.slot === 'outerwear' || p.slot === 'top');
  const rows: { items: typeof pieces; weight: number }[] = [
    { items: uppers, weight: 0.42 },
    { items: pieces.filter((p) => p.slot === 'bottom'), weight: 0.42 },
    { items: pieces.filter((p) => p.slot === 'shoes'), weight: 0.16 },
  ].filter((r) => r.items.length);
  const totalWeight = rows.reduce((a, r) => a + r.weight, 0) || 1;
  const composites: OverlayOptions[] = [];
  const place = async (img: Buffer, x: number, y: number, w: number, h: number) => {
    const fitted = await sharp(img).rotate().resize({ width: Math.max(1, w - pad * 2), height: Math.max(1, h - pad * 2), fit: 'inside' }).png().toBuffer({ resolveWithObject: true });
    composites.push({ input: fitted.data, left: Math.round(x + (w - fitted.info.width) / 2), top: Math.round(y + (h - fitted.info.height) / 2) });
  };
  let y = 0;
  for (const row of rows) {
    const h = Math.round((row.weight / totalWeight) * H);
    const cellW = Math.floor(mainW / row.items.length);
    for (let i = 0; i < row.items.length; i++) await place(row.items[i].image, i * cellW, y, cellW, h);
    y += h;
  }
  if (accessories.length) {
    const cellH = Math.floor(H / Math.max(3, accessories.length));
    for (let i = 0; i < accessories.length; i++) await place(accessories[i].image, mainW, i * cellH, W - mainW, cellH);
  }
  return sharp({ create: { width: W, height: H, channels: 3, background: '#FFFFFF' } }).composite(composites).png({ compressionLevel: 8 }).toBuffer();
}

/**
 * Personal photo: auto-oriented, EXIF/GPS metadata stripped (sharp drops metadata by default),
 * plus quality hints. Hints never block the upload; they help the user pick a usable photo.
 */
export async function preparePersonalPhoto(buffer: Buffer) {
  const display = await sharp(buffer, { limitInputPixels: 50_000_000 }).rotate().resize({ width: 1600, height: 2400, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
  const thumb = await sharp(display.data).resize({ width: 360, height: 540, fit: 'inside' }).webp({ quality: 82 }).toBuffer();
  const { width, height } = display.info;
  const hints: string[] = [];
  if (height < 900) hints.push('Low resolution — a larger photo gives better try-on results.');
  if (width >= height) hints.push('Landscape photo — a portrait, full-body photo works best.');
  return { display: display.data, thumb, width, height, hints };
}

export interface ImageEdit {
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  /** Normalised (0–1) crop box, relative to the image after rotating and flipping. */
  crop?: { x: number; y: number; width: number; height: number } | null;
}
export const isNoopEdit = (e: ImageEdit) => !e.rotate && !e.flipH && !e.flipV && !e.crop;

/**
 * Applies rotate → flip → crop, in that order (the same order the editor previews).
 * Each step is a separate pass so libvips cannot reorder them. Lossless PNG in between.
 */
export async function applyImageEdit(buffer: Buffer, edit: ImageEdit, out: 'jpeg' | 'png', withCrop = true) {
  const opts = { limitInputPixels: 50_000_000 };
  let buf = await sharp(buffer, opts).rotate().rotate(edit.rotate).png({ compressionLevel: 1 }).toBuffer();
  if (edit.flipH || edit.flipV) {
    let img = sharp(buf, opts);
    if (edit.flipH) img = img.flop();
    if (edit.flipV) img = img.flip();
    buf = await img.png({ compressionLevel: 1 }).toBuffer();
  }
  let img = sharp(buf, opts);
  if (withCrop && edit.crop) {
    const { width = 0, height = 0 } = await img.metadata();
    const left = Math.max(0, Math.min(width - 1, Math.round(edit.crop.x * width)));
    const top = Math.max(0, Math.min(height - 1, Math.round(edit.crop.y * height)));
    const w = Math.max(1, Math.min(width - left, Math.round(edit.crop.width * width)));
    const h = Math.max(1, Math.min(height - top, Math.round(edit.crop.height * height)));
    if (w < 64 || h < 64) throw badRequest('The crop is too small (minimum 64 × 64 px).');
    img = sharp(buf, opts).extract({ left, top, width: w, height: h });
  }
  const res = await (out === 'png' ? img.png({ compressionLevel: 9 }) : img.jpeg({ quality: 95, chromaSubsampling: '4:4:4' })).toBuffer({ resolveWithObject: true });
  return { data: res.data, width: res.info.width, height: res.info.height };
}
