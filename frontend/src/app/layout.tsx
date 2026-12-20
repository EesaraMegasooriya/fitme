import type { Metadata, Viewport } from 'next';
import { Cormorant_Garamond, Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const cormorant = Cormorant_Garamond({ subsets: ['latin'], weight: ['400', '500', '600'], style: ['normal', 'italic'], variable: '--font-cormorant', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'FitMe — Your personal stylist', template: '%s · FitMe' },
  description: 'Digitise your wardrobe, remove photo backgrounds automatically, compose flat-lay outfits and plan what to wear.',
  icons: { icon: '/favicon.svg' },
};

export const viewport: Viewport = { themeColor: '#f8f6f1', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${cormorant.variable}`} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
