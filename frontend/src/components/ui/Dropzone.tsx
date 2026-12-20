'use client';

import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Camera, ImagePlus, UploadCloud } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/ui';
import { Button } from './Button';
import { CameraCapture, cameraSupported, type CameraGuide } from './CameraCapture';

interface DropzoneProps {
  onFiles: (files: File[]) => void;
  multiple?: boolean;
  title?: string;
  hint?: string;
  compact?: boolean;
  className?: string;
  maxSizeMb?: number;
  /** Live camera with alignment guides for this kind of photo. */
  camera?: CameraGuide;
}

export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];

/** Drag-and-drop + file picker + mobile camera capture. Types and size are re-validated by the server. */
export function Dropzone({ onFiles, multiple = true, title = 'Drop photos here', hint = 'JPEG, PNG, WebP or AVIF · up to 15 MB each', compact, className, maxSizeMb = 15, camera = 'garment' }: DropzoneProps) {
  const [live, setLive] = useState(false);
  // Camera shots are handed over together when the camera closes, so a batch survives the parent re-rendering.
  const shots = useRef<File[]>([]);
  const closeLive = () => { setLive(false); if (shots.current.length) onFiles(shots.current); shots.current = []; };
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);

  const accept = (list: FileList | null) => {
    if (!list?.length) return;
    const files = Array.from(list);
    const valid = files.filter((f) => ACCEPTED_IMAGE_TYPES.includes(f.type) && f.size <= maxSizeMb * 1024 * 1024);
    if (valid.length < files.length) toast.error('Some files were skipped', `Only JPEG, PNG, WebP or AVIF images up to ${maxSizeMb} MB are supported.`);
    if (valid.length) onFiles(multiple ? valid : valid.slice(0, 1));
  };

  return (
    <motion.div
      animate={{ scale: over ? 1.01 : 1 }}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); accept(e.dataTransfer.files); }}
      className={cn(
        'flex flex-col items-center justify-center rounded-[var(--radius-card)] border-[1.5px] border-dashed text-center transition-colors',
        over ? 'border-accent bg-accent-soft/60' : 'border-line-strong bg-surface/50',
        compact ? 'gap-3 px-4 py-6' : 'gap-4 px-6 py-12',
        className,
      )}
    >
      <motion.div animate={{ y: over ? -4 : 0 }} className={cn('flex items-center justify-center rounded-full bg-card text-accent shadow-[var(--shadow-soft)]', compact ? 'h-11 w-11' : 'h-16 w-16')}>
        <UploadCloud className={compact ? 'h-5 w-5' : 'h-7 w-7'} />
      </motion.div>
      <div>
        <p className={cn('font-display text-ink', compact ? 'text-lg' : 'text-2xl')}>{title}</p>
        <p className="mt-1 text-xs text-muted">{hint}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="primary" size={compact ? 'sm' : 'md'} leftIcon={<ImagePlus className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>
          Choose {multiple ? 'files' : 'file'}
        </Button>
        <Button variant="outline" size={compact ? 'sm' : 'md'} leftIcon={<Camera className="h-4 w-4" />} onClick={() => (cameraSupported() ? setLive(true) : camRef.current?.click())}>
          Take photo
        </Button>
      </div>
      <input ref={fileRef} type="file" accept={ACCEPTED_IMAGE_TYPES.join(',')} multiple={multiple} className="hidden" onChange={(e) => { accept(e.target.files); e.target.value = ''; }} />
      <input ref={camRef} type="file" accept="image/*" capture={camera === 'person' ? 'user' : 'environment'} className="hidden" onChange={(e) => { accept(e.target.files); e.target.value = ''; }} />
      <CameraCapture open={live} onClose={closeLive} guide={camera} multiple={multiple} onCapture={(f) => { shots.current.push(f); }} />
    </motion.div>
  );
}
