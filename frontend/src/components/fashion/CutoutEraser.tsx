'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Eraser, Undo2 } from 'lucide-react';
import { Button, Modal, Slider, Spinner } from '@/components/ui';

interface Props {
  open: boolean;
  onClose: () => void;
  src: string | null;
  /** Receives the edited cutout (PNG, same size as the source). */
  onSave: (png: Blob) => Promise<void>;
}

type Stroke = { size: number; points: { x: number; y: number }[] };
const VIEW = { w: 560, h: 480 };

/**
 * Brush away leftovers from a background-removed cutout (a hand, a hanger, a bit of another
 * garment). Strokes are replayed on the full-resolution image, so undo is exact and cheap.
 */
export function CutoutEraser({ open, onClose, src, onSave }: Props) {
  return (
    <Modal open={open} onClose={onClose} title="Touch up cutout" description="Brush over anything that isn’t part of the garment — a hand, hanger, tag or a piece of another item." size="lg">
      {open && src && <EraserBody key={src} src={src} onSave={onSave} onClose={onClose} />}
    </Modal>
  );
}

function EraserBody({ src, onSave, onClose }: { src: string; onSave: Props['onSave']; onClose: () => void }) {
  const viewRef = useRef<HTMLCanvasElement>(null);
  const fullRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [size, setSize] = useState(36);
  const [room, setRoom] = useState(VIEW.w);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const live = useRef<Stroke | null>(null);

  useEffect(() => {
    const el = new Image();
    el.onload = () => setImg(el);
    el.onerror = () => setFailed(true);
    el.src = src;
  }, [src]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setRoom(Math.max(160, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = img?.naturalWidth ?? 1;
  const H = img?.naturalHeight ?? 1;
  const scale = Math.min(Math.min(VIEW.w, room) / W, VIEW.h / H, 1);
  const dw = Math.round(W * scale);
  const dh = Math.round(H * scale);

  /** Draws the image and all strokes on the full-size canvas, then mirrors it to the preview. */
  const render = useCallback((extra?: Stroke | null) => {
    if (!img) return;
    let full = fullRef.current;
    if (!full) { full = document.createElement('canvas'); full.width = W; full.height = H; fullRef.current = full; }
    const f = full.getContext('2d')!;
    f.globalCompositeOperation = 'source-over';
    f.clearRect(0, 0, W, H);
    f.drawImage(img, 0, 0);
    f.globalCompositeOperation = 'destination-out';
    f.lineCap = 'round';
    f.lineJoin = 'round';
    for (const s of extra ? [...strokes, extra] : strokes) {
      f.lineWidth = s.size;
      f.beginPath();
      s.points.forEach((p, i) => (i ? f.lineTo(p.x, p.y) : f.moveTo(p.x, p.y)));
      if (s.points.length === 1) f.lineTo(s.points[0].x + 0.01, s.points[0].y);
      f.stroke();
    }
    const v = viewRef.current;
    if (!v) return;
    const dpr = window.devicePixelRatio || 1;
    v.width = dw * dpr;
    v.height = dh * dpr;
    const ctx = v.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, dw, dh);
    ctx.drawImage(full, 0, 0, dw, dh);
  }, [img, strokes, W, H, dw, dh]);

  useEffect(() => { render(); }, [render]);

  // Brush size is in screen pixels; strokes are stored in image pixels.
  const toImage = (e: ReactPointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const onDown = (e: ReactPointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    live.current = { size: size / scale, points: [toImage(e)] };
    render(live.current);
  };
  const onMove = (e: ReactPointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setCursor({ x: e.clientX - r.left, y: e.clientY - r.top });
    if (!live.current) return;
    live.current.points.push(toImage(e));
    render(live.current);
  };
  const onUp = () => {
    if (live.current) { const s = live.current; live.current = null; setStrokes((list) => [...list, s]); }
  };

  const save = async () => {
    const full = fullRef.current;
    if (!full) return;
    setSaving(true);
    try {
      const blob = await new Promise<Blob | null>((r) => full.toBlob(r, 'image/png'));
      if (!blob) throw new Error('Could not export the cutout');
      await onSave(blob);
      onClose();
    } catch { /* caller shows the error */ }
    setSaving(false);
  };

  if (failed) return <p className="py-10 text-center text-sm text-muted">Could not load the cutout.</p>;
  return (
    <div className="space-y-4">
      <div className="checkerboard rounded-md border border-line p-3">
        <div ref={stageRef} className="flex min-h-[260px] items-center justify-center">
          {!img ? <Spinner label="Loading cutout…" /> : (
            <div className="relative touch-none select-none" style={{ width: dw, height: dh, cursor: 'none' }}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => setCursor(null)}>
              <canvas ref={viewRef} style={{ width: dw, height: dh }} className="block" />
              {cursor && (
                <span className="pointer-events-none absolute rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)]"
                  style={{ width: size, height: size, left: cursor.x - size / 2, top: cursor.y - size / 2 }} />
              )}
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[180px] flex-1"><Slider label="Brush size" value={size} min={8} max={120} onChange={setSize} format={(v) => `${v}px`} /></div>
        <Button size="sm" variant="outline" leftIcon={<Undo2 className="h-4 w-4" />} disabled={!strokes.length || saving} onClick={() => setStrokes((s) => s.slice(0, -1))}>Undo</Button>
        <Button size="sm" variant="ghost" disabled={!strokes.length || saving} onClick={() => setStrokes([])}>Reset</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <p className="flex items-center gap-1.5 text-xs text-muted"><Eraser className="h-3.5 w-3.5" /> Edited privately — nothing is sent to an external service.</p>
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} loading={saving} disabled={!strokes.length || !img}>Save</Button>
        </div>
      </div>
    </div>
  );
}
