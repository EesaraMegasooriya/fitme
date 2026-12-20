import type { Metadata } from 'next';
import { WishlistView } from '@/features/shopping/WishlistView';

export const metadata: Metadata = { title: 'Wishlist' };
export default function Page() {
  return <WishlistView />;
}
