'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, Check, Heart, MoreHorizontal, Pencil, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import type { WardrobeItem } from '@/types/api';
import { fromItem, subLabel } from '@/lib/garments';
import { cardHover, fadeUp } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { Dropdown } from '@/components/ui';
import { ColorDot, GarmentVisual } from '@/components/fashion';
import { useItemActions } from './useItemActions';

interface Props {
  item: WardrobeItem;
  selecting: boolean;
  selected: boolean;
  onToggleSelect: () => void;
}

export function GarmentCard({ item, selecting, selected, onToggleSelect }: Props) {
  const actions = useItemActions();
  const router = useRouter();
  const g = fromItem(item);
  const failed = item.backgroundRemoval.status === 'FAILED';

  const body = (
    <motion.div variants={cardHover} initial="rest" whileHover="hover" animate="rest" className="relative">
      <div className={cn('relative aspect-[4/5] overflow-hidden rounded-[var(--radius-card)] border transition-colors', selected ? 'border-ink ring-2 ring-ink/80' : 'border-line group-hover:border-line-strong')}>
        <GarmentVisual garment={g} className="h-full w-full transition-transform duration-500 group-hover:scale-[1.03]" />
        {failed && (
          <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-md bg-card/95 px-2.5 py-1 text-[11px] font-medium text-danger shadow-[var(--shadow-soft)]">
            <AlertCircle className="h-3 w-3" /> Background not removed
          </span>
        )}
        <AnimatePresence>
          {selecting && (
            <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }}
              className={cn('absolute top-3 left-3 flex h-6 w-6 items-center justify-center rounded-full border-2 shadow', selected ? 'border-ink bg-ink text-canvas' : 'border-card bg-card/70')}>
              {selected && <Check className="h-3.5 w-3.5" />}
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <div className="mt-3 flex items-start justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{item.name}</p>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted">
            <ColorDot color={item.primaryColor} className="h-2.5 w-2.5" />
            {item.brand ? `${item.brand} · ` : ''}{subLabel(item.subcategory)}
          </p>
        </div>
        {item.wearCount > 0 && <span className="shrink-0 text-[11px] tabular-nums text-faint">{item.wearCount}× worn</span>}
      </div>
    </motion.div>
  );

  return (
    <motion.div variants={fadeUp} layout="position" className="group relative">
      {selecting ? (
        <button type="button" onClick={onToggleSelect} className="block w-full text-left" aria-pressed={selected} aria-label={`Select ${item.name}`}>{body}</button>
      ) : (
        <Link href={`/wardrobe/${item.id}`} className="block">{body}</Link>
      )}
      {!selecting && (
        <div className="absolute top-3 right-3 flex flex-col gap-1.5">
          <motion.button whileTap={{ scale: 0.85 }} onClick={() => actions.toggleFavorite(item)} aria-label={item.favorite ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={item.favorite}
            className={cn('flex h-8 w-8 items-center justify-center rounded-full bg-card/90 shadow-[var(--shadow-soft)] backdrop-blur transition-opacity', item.favorite ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100 max-md:opacity-100')}>
            <motion.span key={String(item.favorite)} initial={{ scale: 0.5 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 15 }}>
              <Heart className={cn('h-4 w-4', item.favorite ? 'fill-danger text-danger' : 'text-ink')} />
            </motion.span>
          </motion.button>
          <Dropdown
            className="opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 max-md:opacity-100"
            trigger={({ toggle }) => (
              <button onClick={toggle} aria-label="More actions" className="flex h-8 w-8 items-center justify-center rounded-full bg-card/90 shadow-[var(--shadow-soft)] backdrop-blur"><MoreHorizontal className="h-4 w-4" /></button>
            )}
            items={[
              { label: 'Style in Outfit Studio', icon: <Sparkles />, onSelect: () => actions.addToStudio([item]) },
              { label: 'Edit details', icon: <Pencil />, onSelect: () => router.push(`/wardrobe/${item.id}?edit=1`) },
              ...(failed || (!item.images.cutout && item.backgroundRemoval.status !== 'PENDING' && item.backgroundRemoval.status !== 'PROCESSING')
                ? [{ label: failed ? 'Retry background removal' : 'Remove background', icon: <RefreshCw />, onSelect: () => actions.retryBackground(item) }] : []),
              'divider' as const,
              { label: 'Delete', icon: <Trash2 />, onSelect: () => actions.remove([item]), danger: true },
            ]}
          />
        </div>
      )}
    </motion.div>
  );
}
