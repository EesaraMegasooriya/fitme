'use client';

import { ErrorState } from '@/components/ui/States';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <div className="py-16"><ErrorState title="This page hit a problem" description={error.message || 'Please try again.'} onRetry={reset} /></div>;
}
