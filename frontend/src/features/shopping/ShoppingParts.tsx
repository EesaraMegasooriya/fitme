'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import { CalendarClock, Check, ExternalLink, Heart, Layers, ShoppingBag, Sparkles, Trash2 } from 'lucide-react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api, errorMessage } from '@/lib/api';
import { useProducts, useRecommendations, useWardrobe } from '@/hooks/queries';
import { garmentIndex, resolveRefs, subLabel } from '@/lib/garments';
import { COLOR_IDS, PATTERNS, SUBCATEGORY_IDS } from '@/lib/taxonomy';
import { cn, formatPrice, titleCase } from '@/lib/utils';
import { cardHover, fadeUp } from '@/lib/motion';
import { useStudio } from '@/stores/studio';
import { toast } from '@/stores/ui';
import { Button, Dropzone, Field, Img, Input, Modal, Notice, Select, Spinner, Textarea } from '@/components/ui';
import { ColorDot, OutfitCollage, OwnershipBadge, ScoreRing } from '@/components/fashion';
import { ColorPicker, SubcategorySelect } from '@/features/wardrobe/ItemFormFields';
import type { Ownership, Product } from '@/types/api';
import { useProductActions } from './useProductActions';

export interface CardProduct { key: string; name: string; brand: string; store: string; price: number | null; subcategory: string; color: string; imageUrl: string | null; ownership: Ownership; wishlisted: boolean; productUrl?: string }

export function ProductCard({ p, onWishlist, onTry, onCompare, onPurchase, onRemove, onPlanning }: {
  p: CardProduct; onWishlist: () => void; onTry: () => void; onCompare?: () => void; onPurchase?: () => void; onRemove?: () => void; onPlanning?: () => void;
}) {
  const owned = p.ownership === 'OWNED';
  return (
    <motion.article variants={fadeUp} layout="position" className="group">
      <motion.div variants={cardHover} initial="rest" whileHover="hover" className="relative overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
        <Img src={p.imageUrl} alt={p.name} fit="cover" className="aspect-[4/5] w-full transition-transform duration-500 group-hover:scale-[1.03]" />
        <OwnershipBadge ownership={p.ownership} className="absolute top-3 left-3 max-w-[calc(100%-4.5rem)] truncate shadow-[var(--shadow-soft)]" />
        {!owned && (
          <motion.button whileTap={{ scale: 0.85 }} onClick={onWishlist} aria-label={p.wishlisted ? 'Remove from wishlist' : 'Save to wishlist'} aria-pressed={p.wishlisted}
            className="absolute top-3 right-3 flex h-9 w-9 items-center justify-center rounded-full bg-card/90 shadow-[var(--shadow-soft)] backdrop-blur">
            <motion.span key={String(p.wishlisted)} initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 14 }}>
              <Heart className={cn('h-4 w-4', p.wishlisted && 'fill-danger text-danger')} />
            </motion.span>
          </motion.button>
        )}
      </motion.div>
      <div className="mt-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{p.name}</p>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted"><ColorDot color={p.color} className="h-2.5 w-2.5" />{p.brand} · {subLabel(p.subcategory)}</p>
        </div>
        <p className="shrink-0 text-sm font-medium tabular-nums">{formatPrice(p.price)}</p>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {!owned && <Button size="sm" variant="outline" leftIcon={<Sparkles className="h-3.5 w-3.5" />} onClick={onTry}>Try in studio</Button>}
        {!owned && onCompare && <Button size="sm" variant="ghost" leftIcon={<Layers className="h-3.5 w-3.5" />} onClick={onCompare}>Compare looks</Button>}
        {!owned && onPlanning && <Button size="sm" variant="ghost" aria-pressed={p.ownership === 'PLANNING'} leftIcon={<CalendarClock className="h-3.5 w-3.5" />} onClick={onPlanning}>{p.ownership === 'PLANNING' ? 'Not planning' : 'Plan to buy'}</Button>}
        {!owned && onPurchase && <Button size="sm" variant="ghost" leftIcon={<Check className="h-3.5 w-3.5" />} onClick={onPurchase}>I bought this</Button>}
        {p.productUrl && <a href={p.productUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-muted hover:text-ink"><ExternalLink className="h-3.5 w-3.5" /> Store</a>}
        {onRemove && <Button size="icon-sm" variant="ghost" aria-label="Remove" onClick={onRemove}><Trash2 className="h-3.5 w-3.5" /></Button>}
      </div>
    </motion.article>
  );
}

/** Explicit purchase confirmation — products are never marked owned automatically. */
export function PurchaseModal({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const actions = useProductActions();
  const [size, setSize] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);
  if (product && product.id !== lastId) { setLastId(product.id); setSize(product.size ?? ''); }
  return (
    <Modal open={!!product} onClose={onClose} size="sm" title="Mark as purchased" description={product?.name}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} leftIcon={<ShoppingBag className="h-4 w-4" />} onClick={async () => { if (!product) return; setBusy(true); const ok = await actions.purchase(product, size); setBusy(false); if (ok) { setSize(''); onClose(); } }}>Move to wardrobe</Button></>}>
      <div className="space-y-4 pb-2">
        <p className="text-sm text-muted">This creates a garment in your wardrobe from this product, and any outfits using it will switch to your owned piece.</p>
        <Field label="Size (optional)">{(id) => <Input id={id} placeholder="M, 32, 42…" value={size} onChange={(e) => setSize(e.target.value)} maxLength={20} />}</Field>
      </div>
    </Modal>
  );
}

/** Side-by-side comparison of the best outfits a product would create with what you own. */
export function CompareModal({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const router = useRouter();
  const { data: items } = useWardrobe();
  const { data: products } = useProducts();
  const index = useMemo(() => garmentIndex(items, products), [items, products]);
  const { data, isLoading } = useRecommendations({ occasion: 'casual', season: 'any', includeShopping: true, anchor: product ? `product:${product.id}` : undefined, limit: 3 }, !!product);
  const recs = data?.recommendations ?? [];
  return (
    <Modal open={!!product} onClose={onClose} size="xl" title="Compare combinations" description={product ? `The strongest looks ${product.name} creates with your wardrobe` : undefined}>
      {isLoading ? <Spinner className="py-16" label="Styling…" /> : !recs.length ? (
        <Notice className="mb-4">Add a few owned tops, bottoms and shoes to your wardrobe to compare combinations with this piece.</Notice>
      ) : (
        <div className="grid gap-4 pb-4 md:grid-cols-3">
          {recs.map((r, i) => {
            const gs = resolveRefs(r.items, index);
            return (
              <motion.div key={r.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08 }} className="rounded-2xl border border-line p-3">
                <OutfitCollage garments={gs} className="aspect-square rounded-xl" />
                <div className="mt-3 flex items-center gap-3">
                  <ScoreRing score={r.score} size={44} />
                  <p className="font-display text-xl leading-tight">{r.title}</p>
                </div>
                <ul className="mt-2 space-y-1 text-xs text-ink-soft">{r.reasons.slice(0, 3).map((x) => <li key={x}>✓ {x}</li>)}{r.warnings.slice(0, 1).map((x) => <li key={x} className="text-warning">! {x}</li>)}</ul>
                <div className="mt-2 flex flex-wrap gap-1">{gs.map((g) => <OwnershipBadge key={g.key} ownership={g.ownership} className="!text-[10px]" />)}</div>
                <Button size="sm" variant="outline" className="mt-3 w-full" onClick={() => { useStudio.getState().loadDraft(r.items, { name: r.title, occasion: r.occasion }, (k) => index.get(k)?.slot); onClose(); router.push('/outfit-studio'); }}>Open in studio</Button>
              </motion.div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

const productSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  subcategory: z.string().refine((v) => SUBCATEGORY_IDS.includes(v), 'Choose a category'),
  brand: z.string().max(80), store: z.string().max(80),
  productUrl: z.string().refine((v) => v === '' || /^https?:\/\//.test(v), 'Use a full http(s) link'),
  price: z.string().refine((v) => v === '' || Number(v) >= 0, 'Invalid price'),
  color: z.string().refine((v) => COLOR_IDS.includes(v), 'Choose a colour'),
  pattern: z.enum(PATTERNS), notes: z.string().max(2000), wishlisted: z.boolean(),
});
type ProductValues = z.infer<typeof productSchema>;

/** Add a product found elsewhere (your own photo). */
export function AddProductModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const actions = useProductActions();
  const [file, setFile] = useState<File | null>(null);
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  const form = useForm<ProductValues>({ resolver: zodResolver(productSchema), defaultValues: { name: '', subcategory: '', brand: '', store: '', productUrl: '', price: '', color: '', pattern: 'solid', notes: '', wishlisted: true } });
  const { register, control, formState: { errors, isSubmitting } } = form;
  const close = () => { onClose(); setTimeout(() => { form.reset(); setFile(null); }, 250); };
  const submit = form.handleSubmit(async (v) => {
    if (!file) { toast.error('Add a product photo'); return; }
    try {
      const { product } = await api.upload<{ product: Product }>('/api/products', file, { ...v, price: v.price === '' ? null : Number(v.price) });
      actions.upsert(product);
      toast.success(v.wishlisted ? 'Saved to wishlist' : 'Product added', product.name);
      close();
    } catch (err) { toast.error('Could not add product', errorMessage(err)); }
  });
  return (
    <Modal open={open} onClose={close} size="lg" title="Add a product" description="Something you spotted in a store or online. It stays “not purchased” until you say otherwise."
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button loading={isSubmitting} onClick={submit}>Add product</Button></>}>
      <form onSubmit={submit} className="grid gap-5 pb-2 md:grid-cols-[200px_minmax(0,1fr)]">
        <div>{preview ? (
          <div className="relative"><img src={preview} alt="" className="aspect-[4/5] w-full rounded-2xl bg-surface object-cover" /><Button size="sm" variant="ghost" className="mt-2 w-full" onClick={() => setFile(null)}>Change photo</Button></div>
        ) : <Dropzone compact multiple={false} onFiles={(f) => setFile(f[0])} title="Product photo" hint="JPEG, PNG or WebP" />}</div>
        <div className="space-y-4">
          <Field label="Name" required error={errors.name?.message}>{(id) => <Input id={id} {...register('name')} />}</Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Category" required error={errors.subcategory?.message}>{(id) => <Controller control={control} name="subcategory" render={({ field }) => <SubcategorySelect id={id} value={field.value} onChange={field.onChange} invalid={!!errors.subcategory} />} />}</Field>
            <Field label="Pattern">{(id) => <Select id={id} options={PATTERNS.map((p) => ({ value: p, label: titleCase(p) }))} {...register('pattern')} />}</Field>
          </div>
          <Field label="Colour" required error={errors.color?.message}>{() => <Controller control={control} name="color" render={({ field }) => <ColorPicker value={field.value} onChange={field.onChange} />} />}</Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Brand">{(id) => <Input id={id} {...register('brand')} />}</Field>
            <Field label="Store">{(id) => <Input id={id} {...register('store')} />}</Field>
            <Field label="Price" error={errors.price?.message}>{(id) => <Input id={id} inputMode="decimal" {...register('price')} />}</Field>
          </div>
          <Field label="Link" error={errors.productUrl?.message}>{(id) => <Input id={id} placeholder="https://" {...register('productUrl')} />}</Field>
          <Field label="Notes">{(id) => <Textarea id={id} className="min-h-[64px]" {...register('notes')} />}</Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--ink)]" {...register('wishlisted')} /> Save to wishlist</label>
        </div>
      </form>
    </Modal>
  );
}
