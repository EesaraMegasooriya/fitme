'use client';

import { useState, type ImgHTMLAttributes } from 'react';
import { motion } from 'motion/react';
import { ImageOff } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Image with a skeleton while loading, a gentle fade-in, and a graceful
 * fallback. Private images are served by authenticated /api/media routes,
 * so they are not passed through the Next.js image optimizer (which would
 * fetch without the user's session); the API already serves sized thumbnails.
 */
export function Img({ src, alt = '', className, imgClassName, fit = 'contain', ...rest }: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src?: string | null; imgClassName?: string; fit?: 'contain' | 'cover' }) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [lastSrc, setLastSrc] = useState(src);
  if (src !== lastSrc) { setLastSrc(src); setState('loading'); }
  if (!src || state === 'error')
    return (
      <div className={cn('flex items-center justify-center bg-surface text-faint', className)} role="img" aria-label={alt || 'Image unavailable'}>
        <ImageOff className="h-6 w-6" />
      </div>
    );
  return (
    <div className={cn('relative overflow-hidden', className)}>
      {state === 'loading' && <div className="skeleton absolute inset-0" aria-hidden />}
      <motion.img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        draggable={false}
        initial={{ opacity: 0 }}
        animate={{ opacity: state === 'ready' ? 1 : 0 }}
        transition={{ duration: 0.3 }}
        onLoad={() => setState('ready')}
        onError={() => setState('error')}
        className={cn('h-full w-full', fit === 'contain' ? 'object-contain' : 'object-cover', imgClassName)}
        {...(rest as object)}
      />
    </div>
  );
}
