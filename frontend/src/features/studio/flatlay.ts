import type { Placement } from '@/types/api';

/** Width (% of canvas) of a scale-1 piece. Transparent cutouts float free;
 *  photos (no cutout yet) are laid out as 4:5 product cards. */
export const PIECE_WIDTH = 46;
export const PHOTO_CARD_WIDTH = 36;
export const PHOTO_CARD_ASPECT = 1.25;
export const CANVAS_ASPECT = 1.2; // height / width
export const pieceWidth = (scale: number, transparent: boolean) => (transparent ? PIECE_WIDTH : PHOTO_CARD_WIDTH) * scale;

export interface RenderPiece { src: string; placement: Placement; transparent: boolean }

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${src}`));
    img.src = src;
  });
}

/**
 * Renders a composition to PNG. Images are same-origin (/api/media via the
 * Next.js proxy), so the canvas is never tainted. Layout math mirrors the
 * on-screen canvas exactly.
 */
export async function renderFlatLay(pieces: RenderPiece[], opts: { width?: number; title?: string } = {}): Promise<Blob> {
  const W = opts.width ?? 1200;
  const H = Math.round(W * CANVAS_ASPECT);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const bg = ctx.createRadialGradient(W / 2, H * 0.35, 50, W / 2, H * 0.4, W);
  bg.addColorStop(0, '#FCFAF6');
  bg.addColorStop(1, '#EFEAE2');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const sorted = [...pieces].sort((a, b) => a.placement.z - b.placement.z);
  const images = await Promise.all(sorted.map((p) => loadImage(p.src).catch(() => null)));
  sorted.forEach((p, i) => {
    const img = images[i];
    if (!img) return;
    const w = (W * pieceWidth(p.placement.scale, p.transparent)) / 100;
    ctx.save();
    ctx.translate((p.placement.x / 100) * W, (p.placement.y / 100) * H);
    ctx.rotate((p.placement.rotation * Math.PI) / 180);
    if (p.transparent) {
      const h = (w * img.naturalHeight) / img.naturalWidth;
      ctx.shadowColor = 'rgba(60,45,25,0.18)';
      ctx.shadowBlur = w * 0.06;
      ctx.shadowOffsetY = w * 0.04;
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
    } else {
      drawPhotoCard(ctx, img, w, w * PHOTO_CARD_ASPECT);
    }
    ctx.restore();
  });

  ctx.fillStyle = 'rgba(36,36,36,.72)';
  ctx.font = `italic 500 ${Math.round(W * 0.032)}px "Cormorant Garamond", Georgia, serif`;
  ctx.textAlign = 'left';
  ctx.fillText(opts.title || 'FitMe', W * 0.05, H - W * 0.05);
  ctx.font = `500 ${Math.round(W * 0.013)}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'right';
  ctx.fillText('Composed in FitMe', W * 0.95, H - W * 0.05);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not render preview'))), 'image/png'));
}

function drawPhotoCard(ctx: CanvasRenderingContext2D, img: HTMLImageElement, w: number, h: number) {
  const r = w * 0.05;
  ctx.save();
  ctx.shadowColor = 'rgba(40,30,20,0.2)';
  ctx.shadowBlur = w * 0.08;
  ctx.shadowOffsetY = w * 0.03;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, r);
  ctx.fillStyle = '#F4F1EC';
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, r);
  ctx.clip();
  const cover = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  ctx.drawImage(img, (-img.naturalWidth * cover) / 2, (-img.naturalHeight * cover) / 2, img.naturalWidth * cover, img.naturalHeight * cover);
  ctx.restore();
}
