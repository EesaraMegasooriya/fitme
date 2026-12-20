'use client';

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en"><body style={{ fontFamily: 'system-ui', display: 'grid', placeItems: 'center', minHeight: '100dvh', background: '#f8f6f1' }}>
      <div style={{ textAlign: 'center' }}>
        <h1>Something went wrong</h1>
        <button onClick={reset} style={{ marginTop: 16, padding: '8px 16px' }}>Try again</button>
      </div>
    </body></html>
  );
}
