import type { Metadata } from 'next';
import { StylistView } from '@/features/stylist/StylistView';

export const metadata: Metadata = { title: 'AI Stylist' };
export default function Page() {
  return <StylistView />;
}
