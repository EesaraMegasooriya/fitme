import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StudioView } from '@/features/studio/StudioView';

export const metadata: Metadata = { title: 'Outfit Studio' };
export default function Page() {
  return <Suspense><StudioView /></Suspense>;
}
