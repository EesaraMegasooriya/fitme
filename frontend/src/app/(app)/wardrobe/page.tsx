import type { Metadata } from 'next';
import { Suspense } from 'react';
import { WardrobeView } from '@/features/wardrobe/WardrobeView';

export const metadata: Metadata = { title: 'Wardrobe' };
export default function Page() {
  return <Suspense><WardrobeView /></Suspense>;
}
