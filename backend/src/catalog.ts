import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.ts';

/**
 * Sample shopping catalog. Product photos are Unsplash-licensed images
 * (see catalog/CREDITS.md). Store names and prices are illustrative sample
 * data — FitMe is not connected to a retailer, and nothing here is "owned"
 * until the user marks it purchased.
 */
export interface CatalogProduct {
  id: string;
  name: string;
  subcategory: string;
  category: string;
  brand: string;
  store: string;
  price: number;
  color: string;
  pattern: string;
  file: string;
  description: string;
}

const P = (id: string, name: string, category: string, subcategory: string, color: string, pattern: string, price: number, brand: string, description: string): CatalogProduct =>
  ({ id, name, category, subcategory, color, pattern, price, brand, store: 'Sample catalog', file: `${id}.webp`, description });

export const CATALOG: CatalogProduct[] = [
  P('hoodie-heather-grey', 'Heavyweight Hoodie', 'tops', 'hoodie', 'grey', 'solid', 68, 'Atelier North', 'Brushed-back fleece hoodie with a relaxed shape.'),
  P('jacket-camel-wool', 'Camel Wool Blazer', 'tops', 'jacket', 'tan', 'solid', 240, 'Maison Corde', 'Soft-shouldered single-breasted blazer in wool.'),
  P('jacket-denim-rigid', 'Rigid Denim Jacket', 'tops', 'jacket', 'navy', 'denim', 120, 'Raw Studio', 'Classic trucker jacket with a corduroy collar.'),
  P('polo-navy-pique', 'Navy Piqué Polo', 'tops', 'polo', 'navy', 'textured', 55, 'Linea', 'Cotton piqué polo with a three-button placket.'),
  P('tee-sage-garment-dyed', 'Garment-Dyed Tee', 'tops', 't-shirt', 'sage', 'solid', 35, 'Common Thread', 'Midweight cotton tee, garment dyed for a soft hand.'),
  P('chinos-olive-pleated', 'Pleated Drawstring Trousers', 'bottoms', 'casual-trousers', 'olive', 'solid', 85, 'Field & Co', 'Tapered trousers with a drawstring waist.'),
  P('chinos-stone-beige', 'Stone Chinos', 'bottoms', 'chinos', 'beige', 'solid', 79, 'Field & Co', 'Straight-leg chinos in stone cotton twill.'),
  P('jeans-black-tapered', 'Black Tapered Jeans', 'bottoms', 'jeans', 'black', 'denim', 95, 'Raw Studio', 'Tapered fit in washed black denim.'),
  P('jeans-indigo-slim', 'Indigo Slim Jeans', 'bottoms', 'jeans', 'blue', 'denim', 98, 'Raw Studio', 'Slim jeans in mid-indigo denim.'),
  P('jeans-light-wash-straight', 'Light-Wash Straight Jeans', 'bottoms', 'jeans', 'light-blue', 'denim', 89, 'Raw Studio', 'Relaxed straight leg in a light vintage wash.'),
  P('shorts-black-drawstring', 'Drawstring Shorts', 'bottoms', 'shorts', 'black', 'solid', 45, 'Common Thread', 'Easy shorts with an elastic drawstring waist.'),
  P('trousers-charcoal-wool', 'Charcoal Wool Trousers', 'bottoms', 'formal-trousers', 'charcoal', 'checked', 150, 'Maison Corde', 'Tailored trousers in a fine charcoal check.'),
  P('loafers-suede-brown', 'Suede Horsebit Loafers', 'footwear', 'casual-shoes', 'tan', 'solid', 180, 'Calle', 'Unlined suede loafers with a metal bit.'),
  P('oxfords-brown-leather', 'Brown Brogue Oxfords', 'footwear', 'formal-shoes', 'brown', 'solid', 210, 'Calle', 'Polished leather wingtip oxfords.'),
  P('sneakers-black-runner', 'Black Leather Sneakers', 'footwear', 'sneakers', 'black', 'solid', 110, 'Lowline', 'Leather low-tops on a chunky white sole.'),
  P('sneakers-white-leather', 'White Leather Sneakers', 'footwear', 'sneakers', 'white', 'solid', 120, 'Lowline', 'Minimal white leather court sneakers.'),
  P('belt-brown-leather', 'Brown Leather Belt', 'accessories', 'belt', 'brown', 'solid', 60, 'Calle', 'Full-grain leather belt with a steel buckle.'),
  P('sunglasses-tortoiseshell', 'Tortoiseshell Sunglasses', 'accessories', 'sunglasses', 'brown', 'printed', 140, 'Optica', 'Acetate frames with brown lenses.'),
  P('watch-field-leather-strap', 'Field Watch', 'accessories', 'watch', 'brown', 'solid', 165, 'Tempo', 'Minimal field watch on a tan leather strap.'),
];

export const CATALOG_MAP = Object.fromEntries(CATALOG.map((p) => [p.id, p]));
export const catalogDir = path.join(config.root, 'catalog');
export const catalogImageUrl = (p: CatalogProduct) => `/api/catalog/images/${p.file}`;

/** Reads a sample-catalog photo (used when a catalog product is part of a try-on). */
export async function catalogImageBuffer(catalogId: string): Promise<Buffer | null> {
  const p = CATALOG_MAP[catalogId];
  if (!p) return null;
  return fs.readFile(path.join(catalogDir, p.file)).catch(() => null);
}
