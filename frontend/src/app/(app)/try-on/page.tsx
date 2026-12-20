import type { Metadata } from 'next';
import { TryOnView } from '@/features/tryon/TryOnView';

export const metadata: Metadata = { title: 'Virtual Try-On' };
export default function Page() {
  return <TryOnView />;
}
