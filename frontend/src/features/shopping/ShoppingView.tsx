'use client';

import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Plus, Search, ShoppingBag } from 'lucide-react';
import { errorMessage } from '@/lib/api';
import { useCatalog, useProducts } from '@/hooks/queries';
import { CATEGORIES } from '@/lib/taxonomy';
import { pluralize, titleCase } from '@/lib/utils';
import { stagger } from '@/lib/motion';
import { toast } from '@/stores/ui';
import { Button, Chip, EmptyState, ErrorState, GridSkeleton, Input, Notice, PageHeader, Tabs } from '@/components/ui';
import type { CatalogProduct, Product } from '@/types/api';
import { AddProductModal, CompareModal, ProductCard, PurchaseModal, type CardProduct } from './ShoppingParts';
import { useProductActions } from './useProductActions';

const fromProduct = (p: Product): CardProduct => ({ key: p.id, name: p.name, brand: p.brand, store: p.store, price: p.price, subcategory: p.subcategory, color: p.color, imageUrl: p.thumbnailUrl ?? p.imageUrl, ownership: p.ownership, wishlisted: p.wishlisted, productUrl: p.productUrl || undefined });

export function ShoppingView() {
  const { data: catalog, isLoading, error, refetch } = useCatalog();
  const { data: products } = useProducts();
  const actions = useProductActions();
  const [tab, setTab] = useState<'catalog' | 'finds' | 'purchased'>('catalog');
  const [category, setCategory] = useState('all');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [purchaseFor, setPurchaseFor] = useState<Product | null>(null);
  const [compareFor, setCompareFor] = useState<Product | null>(null);
  const byCatalog = useMemo(() => new Map((products ?? []).filter((p) => p.catalogId).map((p) => [p.catalogId!, p])), [products]);

  const match = (x: { name: string; brand: string; category: string }) => (category === 'all' || x.category === category) && (!q || `${x.name} ${x.brand}`.toLowerCase().includes(q.toLowerCase()));
  const catalogList = (catalog?.products ?? []).filter(match);
  const finds = (products ?? []).filter((p) => p.status !== 'PURCHASED' && match(p));
  const purchased = (products ?? []).filter((p) => p.status === 'PURCHASED' && match(p));

  const withProduct = async (c: CatalogProduct, fn: (p: Product) => unknown) => {
    try { fn(byCatalog.get(c.id) ?? (await actions.ensure(c))); } catch (err) { toast.error('Something went wrong', errorMessage(err)); }
  };

  return (
    <div>
      <PageHeader eyebrow="Shopping" title="Find what’s missing" description="Browse pieces, save them to your wishlist, and see how they work with what you already own — before you buy."
        actions={<Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add a product</Button>} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'catalog', label: 'Catalog', count: catalog?.products.length }, { id: 'finds', label: 'My finds', count: (products ?? []).filter((p) => p.status !== 'PURCHASED').length }, { id: 'purchased', label: 'Purchased', count: (products ?? []).filter((p) => p.status === 'PURCHASED').length }]} />
        <div className="ml-auto w-full sm:w-64"><Input leading={<Search className="h-4 w-4" />} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" /></div>
      </div>
      <div className="scrollbar-none mb-6 flex gap-2 overflow-x-auto">
        {['all', ...CATEGORIES].map((c) => <Chip key={c} active={category === c} onClick={() => setCategory(c)}>{c === 'all' ? 'All' : titleCase(c)}</Chip>)}
      </div>
      {tab === 'catalog' && catalog?.notice && <Notice className="mb-6">{catalog.notice} Photos via Unsplash.</Notice>}

      {isLoading ? <GridSkeleton /> : error ? <ErrorState description={(error as Error).message} onRetry={() => refetch()} /> : (
        <motion.div key={tab + category} variants={stagger(0.035)} initial="hidden" animate="show" className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 xl:grid-cols-4">
          {tab === 'catalog' && catalogList.map((c) => {
            const p = byCatalog.get(c.id);
            const card: CardProduct = p ? { ...fromProduct(p), imageUrl: c.imageUrl } : { key: c.id, name: c.name, brand: c.brand, store: c.store, price: c.price, subcategory: c.subcategory, color: c.color, imageUrl: c.imageUrl, ownership: 'NOT_YET_PURCHASED', wishlisted: false };
            return (
              <ProductCard key={c.id} p={card}
                onWishlist={() => actions.toggleCatalogWishlist(c, p)}
                onTry={() => withProduct(c, actions.tryInStudio)}
                onCompare={() => withProduct(c, setCompareFor)}
                onPurchase={() => withProduct(c, setPurchaseFor)}
                onPlanning={() => withProduct(c, (x) => actions.setPlanning(x, !x.planning))} />
            );
          })}
          {tab === 'finds' && finds.map((p) => (
            <ProductCard key={p.id} p={fromProduct(p)} onWishlist={() => actions.setWishlisted(p, !p.wishlisted)} onTry={() => actions.tryInStudio(p)} onCompare={() => setCompareFor(p)} onPurchase={() => setPurchaseFor(p)} onPlanning={() => actions.setPlanning(p, !p.planning)} onRemove={() => actions.remove(p)} />
          ))}
          {tab === 'purchased' && purchased.map((p) => <ProductCard key={p.id} p={fromProduct(p)} onWishlist={() => undefined} onTry={() => undefined} />)}
        </motion.div>
      )}
      {tab === 'finds' && !finds.length && <EmptyState icon={<ShoppingBag className="h-6 w-6" />} title="No saved finds" description="Save catalog pieces or add products you’ve spotted elsewhere." action={<Button variant="outline" onClick={() => setTab('catalog')}>Browse the catalog</Button>} />}
      {tab === 'purchased' && !purchased.length && <EmptyState icon={<ShoppingBag className="h-6 w-6" />} title="Nothing purchased yet" description={`When you buy something, mark it as purchased and it moves into your wardrobe. ${pluralize(finds.length, 'find')} waiting.`} />}

      <AddProductModal open={adding} onClose={() => setAdding(false)} />
      <PurchaseModal product={purchaseFor} onClose={() => setPurchaseFor(null)} />
      <CompareModal product={compareFor} onClose={() => setCompareFor(null)} />
    </div>
  );
}
