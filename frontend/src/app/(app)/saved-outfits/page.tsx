import type { Metadata } from 'next';
import { SavedOutfitsView } from '@/features/outfits/SavedOutfitsView';

export const metadata: Metadata = { title: 'Saved Outfits' };
export default function Page() {
  return <SavedOutfitsView />;
}
