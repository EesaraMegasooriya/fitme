import { Providers } from '../providers';
import { AppShell } from '@/components/layout/AppShell';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers authed>
      <AppShell>{children}</AppShell>
    </Providers>
  );
}
