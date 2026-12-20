import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="eyebrow">404</p>
      <h1 className="font-display text-5xl">This page is not in the wardrobe</h1>
      <Link href="/dashboard" className="text-sm font-medium underline underline-offset-4">Back to dashboard</Link>
    </div>
  );
}
