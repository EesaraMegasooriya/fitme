import type { ImageEdit } from '@/components/fashion/ImageEditor';

const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('Could not read this photo.'));
  img.src = src;
});

/**
 * Applies a crop / rotate / flip in the browser (same order as the server: rotate → flip → crop)
 * and returns a new JPEG file. Used before upload, so only the framed garment is ever sent for
 * background removal.
 */
export async function editImageFile(file: File, edit: ImageEdit): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const swap = edit.rotate === 90 || edit.rotate === 270;
    const W = swap ? img.naturalHeight : img.naturalWidth;
    const H = swap ? img.naturalWidth : img.naturalHeight;
    const c = edit.crop ?? { x: 0, y: 0, width: 1, height: 1 };
    const cw = Math.max(1, Math.round(c.width * W));
    const ch = Math.max(1, Math.round(c.height * H));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cw, ch);
    // Move the crop origin to (0,0), then draw the rotated + flipped image around the full frame's centre.
    ctx.translate(-Math.round(c.x * W), -Math.round(c.y * H));
    ctx.translate(W / 2, H / 2);
    ctx.scale(edit.flipH ? -1 : 1, edit.flipV ? -1 : 1);
    ctx.rotate((edit.rotate * Math.PI) / 180);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.95));
    if (!blob) throw new Error('Could not save the edited photo.');
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } finally {
    URL.revokeObjectURL(url);
  }
}
