'use client';

import { useCallback, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDownToLine, ArrowUpToLine, Replace, RotateCcw, RotateCw, Trash2 } from 'lucide-react';
import type { Garment } from '@/lib/garments';
import type { Placement } from '@/types/api';
import { clamp, cn } from '@/lib/utils';
import { garmentPop } from '@/lib/motion';
import { Img } from '@/components/ui';
import { OwnershipBadge } from '@/components/fashion';
import { pieceWidth } from './flatlay';

export interface CanvasPiece { garment: Garment; placement: Placement }

interface Props {
  pieces: CanvasPiece[];
  selectedKey: string | null;
  showGrid: boolean;
  zoom: number;
  onSelect: (key: string | null) => void;
  onMove: (key: string, patch: Partial<Placement>) => void;
  onCommit: () => void;
  onForward: (key: string) => void;
  onBackward: (key: string) => void;
  onRemove: (key: string) => void;
  onReplace: (key: string) => void;
  emptyState?: React.ReactNode;
}

/**
 * Interactive flat-lay canvas. Placements are stored in % of the canvas, so
 * a composition is identical at every screen size, after reload, and in
 * the exported PNG. Pointer handling uses rAF to keep dragging smooth.
 */
export function FlatLayCanvas({ pieces, selectedKey, showGrid, zoom, onSelect, onMove, onCommit, onForward, onBackward, onRemove, onReplace, emptyState }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  const startGesture = useCallback((e: React.PointerEvent, key: string, mode: 'move' | 'resize' | 'rotate', orig: Placement) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect(key);
    const rect = ref.current!.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY;
    const cx = rect.left + (orig.x / 100) * rect.width, cy = rect.top + (orig.y / 100) * rect.height;
    const d0 = Math.max(12, Math.hypot(sx - cx, sy - cy));
    const a0 = Math.atan2(sy - cy, sx - cx);
    let frame = 0;
    let moved = false;
    let pending: PointerEvent | null = null;
    const apply = (ev: PointerEvent) => {
      moved = true;
      if (mode === 'move') {
        onMove(key, { x: clamp(orig.x + ((ev.clientX - sx) / rect.width) * 100, 0, 100), y: clamp(orig.y + ((ev.clientY - sy) / rect.height) * 100, 0, 100) });
      } else if (mode === 'resize') {
        onMove(key, { scale: clamp(orig.scale * (Math.hypot(ev.clientX - cx, ev.clientY - cy) / d0), 0.2, 2.5) });
      } else {
        let deg = orig.rotation + ((Math.atan2(ev.clientY - cy, ev.clientX - cx) - a0) * 180) / Math.PI;
        if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
        onMove(key, { rotation: Math.round(((deg + 540) % 360) - 180) });
      }
    };
    // Coalesce moves to one update per frame, but never drop the final position.
    const move = (ev: PointerEvent) => {
      pending = ev;
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; if (pending) { apply(pending); pending = null; } });
    };
    const up = (ev: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (pending) apply(pending);
      else if (!moved && (ev.clientX !== sx || ev.clientY !== sy)) apply(ev);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (moved) onCommit();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }, [onMove, onSelect, onCommit]);

  const selected = pieces.find((p) => p.garment.key === selectedKey);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!selected) return;
    const p = selected.placement;
    const step = e.shiftKey ? 5 : 1;
    const k = selected.garment.key;
    const map: Record<string, () => void> = {
      ArrowLeft: () => onMove(k, { x: clamp(p.x - step, 0, 100) }),
      ArrowRight: () => onMove(k, { x: clamp(p.x + step, 0, 100) }),
      ArrowUp: () => onMove(k, { y: clamp(p.y - step, 0, 100) }),
      ArrowDown: () => onMove(k, { y: clamp(p.y + step, 0, 100) }),
      '+': () => onMove(k, { scale: clamp(p.scale + 0.05, 0.2, 2.5) }),
      '=': () => onMove(k, { scale: clamp(p.scale + 0.05, 0.2, 2.5) }),
      '-': () => onMove(k, { scale: clamp(p.scale - 0.05, 0.2, 2.5) }),
      '[': () => onBackward(k),
      ']': () => onForward(k),
      r: () => onMove(k, { rotation: p.rotation + 5 }),
      R: () => onMove(k, { rotation: p.rotation - 5 }),
      Delete: () => onRemove(k),
      Backspace: () => onRemove(k),
      Escape: () => onSelect(null),
    };
    if (map[e.key]) { e.preventDefault(); map[e.key](); }
  };

  return (
    <div className="relative">
      <div className="relative aspect-[5/6] w-full overflow-hidden rounded-2xl border border-line">
        <div
          ref={ref}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onPointerDown={() => onSelect(null)}
          aria-label="Outfit canvas. Select a garment, then drag to move or use arrow keys. Plus/minus resize, R rotates, brackets change layer, Delete removes."
          className={cn('studio-backdrop absolute inset-0 touch-none outline-none select-none focus-visible:ring-2 focus-visible:ring-accent', showGrid && 'canvas-grid')}
          style={{ transform: `scale(${zoom})`, transformOrigin: 'center', transition: 'transform 0.25s cubic-bezier(0.22,1,0.36,1)' }}
        >
          <AnimatePresence>
            {pieces.length === 0 && emptyState}
          </AnimatePresence>
          <AnimatePresence>
            {pieces.map(({ garment: g, placement: p }) => {
              const isSel = g.key === selectedKey;
              return (
                <motion.div
                  key={g.key}
                  variants={garmentPop}
                  initial="hidden"
                  animate="show"
                  exit="exit"
                  className="absolute"
                  style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${pieceWidth(p.scale, g.transparent)}%`, zIndex: p.z, x: '-50%', y: '-50%', rotate: p.rotation }}
                >
                  <div
                    role="button"
                    tabIndex={-1}
                    aria-label={`${g.name}${isSel ? ' (selected)' : ''}`}
                    onPointerDown={(e) => startGesture(e, g.key, 'move', p)}
                    className={cn('relative cursor-grab rounded-xl active:cursor-grabbing', isSel && 'outline-[1.5px] outline-offset-4 outline-ink/50 outline-dashed')}
                  >
                    {g.transparent ? (
                      <div className="pointer-events-none w-full" style={{ aspectRatio: String(g.aspect) }}>
                        <Img src={g.image} alt={g.name} className="h-full w-full" imgClassName="garment-shadow" />
                      </div>
                    ) : (
                      <Img src={g.image} alt={g.name} fit="cover" className="pointer-events-none aspect-[4/5] w-full rounded-xl shadow-[0_14px_28px_rgba(60,45,25,0.2)] ring-1 ring-black/5" />
                    )}
                    {g.ownership !== 'OWNED' && <OwnershipBadge ownership={g.ownership} className="pointer-events-none absolute -top-2 -left-2 shadow" />}
                    {isSel && (
                      <>
                        <span onPointerDown={(e) => startGesture(e, g.key, 'resize', p)} className="absolute -right-3 -bottom-3 h-6 w-6 cursor-nwse-resize rounded-full border-2 border-ink bg-card shadow" aria-label="Resize" title="Drag to resize" />
                        <span onPointerDown={(e) => startGesture(e, g.key, 'rotate', p)} className="absolute -top-9 left-1/2 flex h-6 w-6 -translate-x-1/2 cursor-grab items-center justify-center rounded-full border-2 border-ink bg-card shadow" aria-label="Rotate" title="Drag to rotate (Shift snaps 15°)">
                          <RotateCw className="h-3 w-3" />
                        </span>
                        <span className="pointer-events-none absolute -top-3 left-1/2 h-3 w-px -translate-x-1/2 bg-ink/50" />
                      </>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </div>

      <AnimatePresence>
        {selected && (
          <motion.div
            initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
            className="absolute top-3 left-1/2 z-[60] flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-0.5 rounded-full border border-line bg-card/95 p-1 shadow-[var(--shadow-lift)] backdrop-blur"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span className="hidden max-w-[140px] truncate px-3 text-xs font-medium sm:block">{selected.garment.name}</span>
            <ToolbarBtn label="Rotate left" onClick={() => { onMove(selected.garment.key, { rotation: selected.placement.rotation - 5 }); onCommit(); }}><RotateCcw className="h-4 w-4" /></ToolbarBtn>
            <ToolbarBtn label="Rotate right" onClick={() => { onMove(selected.garment.key, { rotation: selected.placement.rotation + 5 }); onCommit(); }}><RotateCw className="h-4 w-4" /></ToolbarBtn>
            <ToolbarBtn label="Bring forward" onClick={() => onForward(selected.garment.key)}><ArrowUpToLine className="h-4 w-4" /></ToolbarBtn>
            <ToolbarBtn label="Send backward" onClick={() => onBackward(selected.garment.key)}><ArrowDownToLine className="h-4 w-4" /></ToolbarBtn>
            <ToolbarBtn label="Replace garment" onClick={() => onReplace(selected.garment.key)}><Replace className="h-4 w-4" /></ToolbarBtn>
            <ToolbarBtn label="Remove from outfit" onClick={() => onRemove(selected.garment.key)}><Trash2 className="h-4 w-4 text-danger" /></ToolbarBtn>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ToolbarBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <motion.button whileTap={{ scale: 0.88 }} type="button" title={label} aria-label={label} onClick={onClick} className="flex h-8 w-8 items-center justify-center rounded-full text-ink-soft hover:bg-surface hover:text-ink">
      {children}
    </motion.button>
  );
}
