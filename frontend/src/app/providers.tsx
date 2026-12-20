'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { useProfile } from '@/hooks/queries';
import { Toaster } from '@/components/ui/Toaster';
import { ConfirmHost } from '@/components/ui/ConfirmHost';

function PreferenceSync({ children }: { children: ReactNode }) {
  const { data } = useProfile();
  const theme = data?.settings.theme ?? 'light';
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && mq.matches));
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  // "user" follows the OS setting; the in-app switch forces reduced motion everywhere.
  return <MotionConfig reducedMotion={data?.settings.reducedMotion ? 'always' : 'user'}>{children}</MotionConfig>;
}

export function Providers({ children, authed }: { children: ReactNode; authed: boolean }) {
  const [client] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 20_000,
        refetchOnWindowFocus: false,
        retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
      },
    },
  }));
  return (
    <QueryClientProvider client={client}>
      {authed ? <PreferenceSync>{children}</PreferenceSync> : <MotionConfig reducedMotion="user">{children}</MotionConfig>}
      <Toaster />
      <ConfirmHost />
    </QueryClientProvider>
  );
}
