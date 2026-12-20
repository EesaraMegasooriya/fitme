'use client';

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw, Undo2 } from 'lucide-react';
import { Button, Modal, Spinner, Tabs } from '@/components/ui';
import { cn } from '@/lib/utils';

export interface ImageEdit {
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  /** Normalised (0–1) box relative to the image after rotate + flip. */
  crop: { x: number; y: number; width: number; height: number } | null;
}

type Box = NonNullable<ImageEdit['crop']>;
type Aspect = 'free' | '1:1' | '3:4' | '4:5' | '2:3';
const ASPECTS: Record<Exclude<Aspect, 'free'>, number> = { '1:1': 1, '3:4': 3 / 4, '4:5': 4 / 5, '2:3': 2 / 3 };
const FULL: Box = { x: 0, y: 0, width: 1, height: 1 };
const MIN = 0.05;
const VIEW = { w: 560, h: 460 };

interface Props {
  open: boolean;
  onClose: () => void;
  src: string | null;
  title?: string;
  description?: string;
  /** Aspect presets to offer; the first one is selected initially. */
  aspects?: Aspect[];
  checkerboard?: boolean;
  onSave: (edit: ImageEdit) => Promise<void>;
}

/**
 * Crop / rotate / flip editor. The preview is drawn on a canvas in the same order the
 * server applies the edit (rotate → flip → crop), so what you see is what is saved.
 */
export function ImageEditor({ open, onClose, src, title = 'Edit photo', description, aspects = ['free', '1:1', '3:4', '4:5'], checkerboard, onSave }: Props) {
  return (
    <Modal open={open} onClose={onClose} title={title} description={description} size="lg">
      {open && src && <EditorBody key={src} src={src} aspects={aspects} checkerboard={checkerboard} onSave={onSave} onClose={onClose} />}
    </Modal>
  );
}

function EditorBody({ src, aspects, checkerboard, onSave, onClose }: { src: string; aspects: Aspect[]; checkerboard?: boolean; onSave: Props['onSave']; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [rotate, setRotate] = useState<ImageEdit['rotate']>(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [aspect, setAspect] = useState<Aspect>(aspects[0]);
  const [crop, setCrop] = useState<Box>(FULL);
  const [saving, setSaving] = useState(false);
  // Fit the preview to the space available (the dialog is full-width on phones).
  const stageRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(VIEW.w);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setRoom(Math.max(160, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = new Image();
    el.onload = () => setImg(el);
    el.onerror = () => setFailed(true);
    el.src = src;
  }, [src]);

  // Dimensions of the image after rotation (natural px) and of the on-screen preview.
  const swap = rotate === 90 || rotate === 270;
  const W = img ? (swap ? img.naturalHeight : img.naturalWidth) : 1;
  const H = img ? (swap ? img.naturalWidth : img.naturalHeight) : 1;
  const scale = Math.min(Math.min(VIEW.w, room) / W, VIEW.h / H, 1);
  const dw = Math.round(W * scale);
  const dh = Math.round(H * scale);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !img) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = dw * dpr;
    c.height = dh * dpr;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, dw, dh);
    ctx.translate(dw / 2, dh / 2);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.rotate((rotate * Math.PI) / 180);
    const iw = img.naturalWidth * scale;
    const ih = img.naturalHeight * scale;
    ctx.drawImage(img, -iw / 2, -ih / 2, iw, ih);
  }, [img, rotate, flipH, flipV, dw, dh, scale]);

  /** Largest centred box with the chosen aspect (in real pixels) for an image of w × h. */
  const fitBox = (a: Aspect, w = W, h = H): Box => {
    if (a === 'free') return FULL;
    const r = ASPECTS[a] * (h / w); // normalised width / normalised height
    const width = Math.min(1, r);
    const height = width / r;
    return { x: (1 - width) / 2, y: (1 - height) / 2, width, height };
  };
  const chooseAspect = (a: Aspect) => { setAspect(a); setCrop(fitBox(a)); };
  const turn = (deg: 90 | -90) => {
    const next = (((rotate + deg) % 360) + 360) % 360 as ImageEdit['rotate'];
    setRotate(next);
    // The image's shape changes, so the crop box starts over.
    const nextSwap = next === 90 || next === 270;
    const nw = img ? (nextSwap ? img.naturalHeight : img.naturalWidth) : 1;
    const nh = img ? (nextSwap ? img.naturalWidth : img.naturalHeight) : 1;
    setCrop(fitBox(aspect, nw, nh));
  };
  const reset = () => { setRotate(0); setFlipH(false); setFlipV(false); setAspect(aspects[0]); setCrop(img ? fitBox(aspects[0], img.naturalWidth, img.naturalHeight) : FULL); };

  // Drag to move the box, or a corner to resize it.
  const drag = useRef<{ mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'; px: number; py: number; start: Box } | null>(null);
  const onDown = (e: ReactPointerEvent<HTMLElement>) => {
    const mode = e.currentTarget.dataset.mode as 'move' | 'nw' | 'ne' | 'sw' | 'se';
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { mode, px: e.clientX, py: e.clientY, start: crop };
  };
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.px) / dw;
    const dy = (e.clientY - d.py) / dh;
    const s = d.start;
    if (d.mode === 'move') {
      setCrop({ ...s, x: clamp(s.x + dx, 0, 1 - s.width), y: clamp(s.y + dy, 0, 1 - s.height) });
      return;
    }
    // Opposite corner stays fixed.
    const ax = d.mode.includes('w') ? s.x + s.width : s.x;
    const ay = d.mode.includes('n') ? s.y + s.height : s.y;
    const px = clamp((d.mode.includes('w') ? s.x : s.x + s.width) + dx, 0, 1);
    const py = clamp((d.mode.includes('n') ? s.y : s.y + s.height) + dy, 0, 1);
    let w = Math.max(MIN, Math.abs(px - ax));
    let h = Math.max(MIN, Math.abs(py - ay));
    if (aspect !== 'free') {
      const r = ASPECTS[aspect] * (H / W);
      if (w / h > r) w = h * r; else h = w / r;
      const maxW = d.mode.includes('w') ? ax : 1 - ax;
      const maxH = d.mode.includes('n') ? ay : 1 - ay;
      if (w > maxW) { w = maxW; h = w / r; }
      if (h > maxH) { h = maxH; w = h * r; }
    } else {
      w = Math.min(w, d.mode.includes('w') ? ax : 1 - ax);
      h = Math.min(h, d.mode.includes('n') ? ay : 1 - ay);
    }
    setCrop({ x: d.mode.includes('w') ? ax - w : ax, y: d.mode.includes('n') ? ay - h : ay, width: w, height: h });
  };
  const onUp = () => { drag.current = null; };

  const isFull = crop.x < 0.001 && crop.y < 0.001 && crop.width > 0.999 && crop.height > 0.999;
  const changed = rotate !== 0 || flipH || flipV || !isFull;
  const save = async () => {
    setSaving(true);
    try {
      await onSave({ rotate, flipH, flipV, crop: isFull ? null : crop });
      onClose();
    } catch { /* caller shows the error */ }
    setSaving(false);
  };

  if (failed) return <p className="py-10 text-center text-sm text-muted">Could not load this photo.</p>;
  return (
    <div className="space-y-4">
      <div className={cn('rounded-md border border-line p-3', checkerboard ? 'checkerboard' : 'bg-surface')}>
      <div ref={stageRef} className="flex min-h-[260px] items-center justify-center">
        {!img ? <Spinner label="Loading photo…" /> : (
          <div className="relative touch-none select-none overflow-hidden" style={{ width: dw, height: dh }} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
            <canvas ref={canvasRef} style={{ width: dw, height: dh }} className="block" />
            <div
              className="absolute cursor-move border border-white shadow-[0_0_0_9999px_rgba(11,23,40,0.55)]"
              style={{ left: crop.x * dw, top: crop.y * dh, width: crop.width * dw, height: crop.height * dh }}
              data-mode="move" onPointerDown={onDown}
            >
              {/* rule-of-thirds guides */}
              <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                {Array.from({ length: 9 }, (_, i) => <span key={i} className="border-[0.5px] border-white/30" />)}
              </div>
              {(['nw', 'ne', 'sw', 'se'] as const).map((c) => (
                <span key={c} data-mode={c} onPointerDown={onDown} aria-hidden
                  className={cn('absolute h-4 w-4 border-white',
                    c === 'nw' && '-top-0.5 -left-0.5 cursor-nwse-resize border-t-[3px] border-l-[3px]',
                    c === 'ne' && '-top-0.5 -right-0.5 cursor-nesw-resize border-t-[3px] border-r-[3px]',
                    c === 'sw' && '-bottom-0.5 -left-0.5 cursor-nesw-resize border-b-[3px] border-l-[3px]',
                    c === 'se' && '-right-0.5 -bottom-0.5 cursor-nwse-resize border-r-[3px] border-b-[3px]')} />
              ))}
            </div>
          </div>
        )}
      </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={aspect} onChange={chooseAspect} ariaLabel="Crop shape" tabs={aspects.map((a) => ({ id: a, label: a === 'free' ? 'Free' : a }))} />
        <div className="ml-auto flex gap-1">
          <Button size="icon-sm" variant="outline" aria-label="Rotate left" title="Rotate left" onClick={() => turn(-90)}><RotateCcw className="h-4 w-4" /></Button>
          <Button size="icon-sm" variant="outline" aria-label="Rotate right" title="Rotate right" onClick={() => turn(90)}><RotateCw className="h-4 w-4" /></Button>
          <Button size="icon-sm" variant={flipH ? 'primary' : 'outline'} aria-label="Flip horizontally" aria-pressed={flipH} title="Flip horizontally" onClick={() => setFlipH((v) => !v)}><FlipHorizontal2 className="h-4 w-4" /></Button>
          <Button size="icon-sm" variant={flipV ? 'primary' : 'outline'} aria-label="Flip vertically" aria-pressed={flipV} title="Flip vertically" onClick={() => setFlipV((v) => !v)}><FlipVertical2 className="h-4 w-4" /></Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <p className="text-xs text-muted">
          {img && `${Math.round(crop.width * W)} × ${Math.round(crop.height * H)} px`} · Edited privately — nothing is sent to an external service.
        </p>
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" leftIcon={<Undo2 className="h-4 w-4" />} disabled={!changed || saving} onClick={reset}>Reset</Button>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} loading={saving} disabled={!changed || !img}>Save</Button>
        </div>
      </div>
    </div>
  );
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
