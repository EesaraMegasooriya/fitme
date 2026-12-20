import type { Metadata } from 'next';
import { ShoppingView } from '@/features/shopping/ShoppingView';

export const metadata: Metadata = { title: 'Shopping' };
export default function Page() {
  return <ShoppingView />;
}
