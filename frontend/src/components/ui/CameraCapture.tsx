'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Grid3x3, RefreshCcw, SwitchCamera, Timer } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './Button';
import { Modal } from './Modal';

export type CameraGuide = 'garment' | 'person';

const GUIDES: Record<CameraGuide, { aspect: number; facing: 'environment' | 'user'; title: string; tips: string[] }> = {
  garment: {
    aspect: 4 / 5,
    facing: 'environment',
    title: 'Photograph a garment',
    tips: ['Lay it flat on a plain, contrasting surface', 'Collar or waistband at the top marker', 'Fill the frame, centred on the cross', 'Even light, no harsh shadows'],
  },
  person: {
    aspect: 2 / 3,
    facing: 'user',
    title: 'Take a try-on photo',
    tips: ['Stand facing the camera, arms slightly away from your body', 'Head at the top line, feet at the bottom line', 'Plain background, good even light', 'Use the timer and prop the phone at waist height'],
  },
};

interface Props {
  open: boolean;
  onClose: () => void;
  guide?: CameraGuide;
  /** Called with each photo the user accepts. */
  onCapture: (file: File) => void;
  /** Offer "Use & take another" (garment batches). */
  multiple?: boolean;
}

/**
 * Live camera with alignment guides. Captures exactly what is inside the frame, at full camera
 * resolution. Needs a secure context (HTTPS or localhost); callers fall back to the file picker otherwise.
 */
export function CameraCapture({ open, onClose, guide = 'garment', onCapture, multiple }: Props) {
  const g = GUIDES[guide];
  return (
    <Modal open={open} onClose={onClose} title={g.title} size="md">
      {open && <CameraBody guide={guide} onCapture={onCapture} onClose={onClose} multiple={multiple} />}
    </Modal>
  );
}

export const cameraSupported = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && (typeof window === 'undefined' || window.isSecureContext);

function CameraBody({ guide, onCapture, onClose, multiple }: { guide: CameraGuide; onCapture: Props['onCapture']; onClose: () => void; multiple?: boolean }) {
  const g = GUIDES[guide];
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>(g.facing);
  const [cams, setCams] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [grid, setGrid] = useState(true);
  const [timer, setTimer] = useState<0 | 3 | 10>(guide === 'person' ? 3 : 0);
  const [count, setCount] = useState<number | null>(null);
  const [shot, setShot] = useState<{ url: string; blob: Blob } | null>(null);
  const [tilt, setTilt] = useState<{ level: boolean; deg: number } | null>(null);
  const [taken, setTaken] = useState(0);

  const stop = () => { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        stop();
        const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 2560 }, height: { ideal: 1920 } } });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        const v = videoRef.current;
        if (v) { v.srcObject = stream; await v.play().catch(() => {}); }
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (!cancelled) setCams(devices.filter((d) => d.kind === 'videoinput').length);
      } catch (e) {
        if (cancelled) return;
        const name = (e as DOMException)?.name;
        setError(name === 'NotAllowedError' ? 'Camera access was blocked. Allow the camera for this site in your browser settings, or choose a file instead.'
          : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'No camera was found on this device.'
          : 'The camera could not be started. Close other apps using it and try again.');
      }
    })();
    return () => { cancelled = true; stop(); };
  }, [facing]);

  // Phone tilt level (where the browser exposes it without a permission prompt).
  useEffect(() => {
    const onOrient = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      // Garments are shot from above (phone flat); people with the phone upright.
      const deg = guide === 'garment' ? Math.max(Math.abs(e.beta), Math.abs(e.gamma)) : Math.abs(e.gamma);
      setTilt({ deg: Math.round(deg), level: deg < 4 });
    };
    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, [guide]);

  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);

  const grab = useCallback(() => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    // Same centre crop the preview shows (object-cover into the guide's aspect).
    const vw = v.videoWidth, vh = v.videoHeight;
    let sw = vw, sh = vw / g.aspect;
    if (sh > vh) { sh = vh; sw = vh * g.aspect; }
    const c = document.createElement('canvas');
    c.width = Math.round(sw);
    c.height = Math.round(sh);
    const ctx = c.getContext('2d')!;
    // The preview is mirrored for the front camera (like a mirror); the saved photo is the true, unmirrored view.
    ctx.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, c.width, c.height);
    c.toBlob((blob) => { if (blob) setShot({ blob, url: URL.createObjectURL(blob) }); }, 'image/jpeg', 0.92);
  }, [g.aspect]);

  const shoot = () => {
    if (!timer) return grab();
    let n = timer;
    setCount(n);
    const id = setInterval(() => {
      n -= 1;
      if (n <= 0) { clearInterval(id); setCount(null); grab(); } else setCount(n);
    }, 1000);
  };

  const accept = (again: boolean) => {
    if (!shot) return;
    onCapture(new File([shot.blob], `${guide}-${Date.now()}.jpg`, { type: 'image/jpeg' }));
    setTaken((t) => t + 1);
    setShot(null);
    if (!again) onClose();
  };

  if (error) return <div className="space-y-4 py-6 text-center"><Camera className="mx-auto h-8 w-8 text-faint" /><p className="text-sm text-muted">{error}</p><Button variant="outline" onClick={onClose}>Close</Button></div>;

  return (
    <div className="space-y-3">
      <div className="relative mx-auto w-full max-w-[420px] overflow-hidden rounded-md bg-black" style={{ aspectRatio: String(g.aspect) }}>
        <video ref={videoRef} playsInline muted onLoadedMetadata={() => setReady(true)}
          className={cn('absolute inset-0 h-full w-full object-cover', facing === 'user' && '-scale-x-100', shot && 'invisible')} />
        {shot && <img src={shot.url} alt="Captured" className="absolute inset-0 h-full w-full object-cover" />}
        {!shot && <GuideOverlay guide={guide} grid={grid} />}
        {!ready && !shot && <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">Starting camera…</p>}
        {count != null && <p className="absolute inset-0 flex items-center justify-center font-display text-7xl text-white drop-shadow">{count}</p>}
        {tilt && !shot && (
          <span className={cn('absolute top-2 right-2 rounded-sm px-2 py-0.5 text-[11px] font-medium', tilt.level ? 'bg-success text-white' : 'bg-black/60 text-white')}>
            {tilt.level ? 'Level' : `Tilt ${tilt.deg}°`}
          </span>
        )}
      </div>

      {shot ? (
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" leftIcon={<RefreshCcw className="h-4 w-4" />} onClick={() => setShot(null)}>Retake</Button>
          {multiple && <Button variant="outline" onClick={() => accept(true)}>Use & take another</Button>}
          <Button onClick={() => accept(false)}>Use photo</Button>
        </div>
      ) : (
        <div className="flex items-center justify-center gap-2">
          <Button size="icon-sm" variant={grid ? 'primary' : 'outline'} aria-label="Grid" aria-pressed={grid} title="Grid" onClick={() => setGrid((v) => !v)}><Grid3x3 className="h-4 w-4" /></Button>
          <Button size="sm" variant={timer ? 'primary' : 'outline'} leftIcon={<Timer className="h-4 w-4" />} title="Self-timer" onClick={() => setTimer((t) => (t === 0 ? 3 : t === 3 ? 10 : 0))}>{timer ? `${timer}s` : 'Off'}</Button>
          <button type="button" aria-label="Take photo" disabled={!ready || count != null} onClick={shoot}
            className="mx-2 flex h-14 w-14 items-center justify-center rounded-full border-4 border-ink/15 bg-ink text-white transition active:scale-95 disabled:opacity-40">
            <Camera className="h-5 w-5" />
          </button>
          {cams > 1 && <Button size="icon-sm" variant="outline" aria-label="Switch camera" title="Switch camera" onClick={() => { setReady(false); setFacing((f) => (f === 'user' ? 'environment' : 'user')); }}><SwitchCamera className="h-4 w-4" /></Button>}
        </div>
      )}
      <ul className="grid gap-1 text-xs text-muted sm:grid-cols-2">{g.tips.map((t) => <li key={t}>• {t}</li>)}</ul>
      {taken > 0 && multiple && <p className="text-center text-xs text-muted">{taken} photo{taken === 1 ? '' : 's'} added</p>}
    </div>
  );
}

function GuideOverlay({ guide, grid }: { guide: CameraGuide; grid: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0">
      {grid && (
        <div className="absolute inset-0 grid grid-cols-3 grid-rows-3">
          {Array.from({ length: 9 }, (_, i) => <span key={i} className="border-[0.5px] border-white/25" />)}
        </div>
      )}
      {guide === 'garment' ? (
        <>
          {/* placement frame with corner brackets */}
          <div className="absolute inset-[8%] rounded-sm border border-dashed border-white/70">
            {(['top-0 left-0 border-t-4 border-l-4', 'top-0 right-0 border-t-4 border-r-4', 'bottom-0 left-0 border-b-4 border-l-4', 'right-0 bottom-0 border-r-4 border-b-4'] as const).map((c) => (
              <span key={c} className={cn('absolute -m-[3px] h-6 w-6 border-white', c)} />
            ))}
          </div>
          {/* top marker: collar / waistband */}
          <div className="absolute top-[8%] left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-white px-2 py-0.5 text-[10px] font-semibold tracking-wide text-ink uppercase">Collar / waist ↑ top</div>
          {/* centre cross */}
          <span className="absolute top-1/2 left-1/2 h-8 w-px -translate-x-1/2 -translate-y-1/2 bg-white/80" />
          <span className="absolute top-1/2 left-1/2 h-px w-8 -translate-x-1/2 -translate-y-1/2 bg-white/80" />
        </>
      ) : (
        <>
          <span className="absolute inset-y-[4%] left-1/2 w-px -translate-x-1/2 border-l border-dashed border-white/50" />
          <div className="absolute inset-x-[18%] top-[5%] border-t-2 border-white/90"><span className="absolute -top-5 left-0 text-[10px] font-semibold text-white uppercase drop-shadow">Head here</span></div>
          <div className="absolute inset-x-[18%] bottom-[5%] border-b-2 border-white/90"><span className="absolute -bottom-5 left-0 text-[10px] font-semibold text-white uppercase drop-shadow">Feet here</span></div>
          {/* soft body zone */}
          <div className="absolute inset-x-[26%] top-[5%] bottom-[5%] rounded-[45%_45%_12%_12%/18%_18%_6%_6%] border border-dashed border-white/50" />
        </>
      )}
    </div>
  );
}
