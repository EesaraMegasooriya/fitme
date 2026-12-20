import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ItemDetailView } from '@/features/wardrobe/ItemDetailView';

export const metadata: Metadata = { title: 'Garment' };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Suspense><ItemDetailView id={id} /></Suspense>;
}
