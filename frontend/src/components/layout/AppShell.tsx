'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronsLeft, LogOut, Menu, Plus, UserRound } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { NAV, NAV_SECTIONS } from '@/lib/nav';
import { cn } from '@/lib/utils';
import { api } from '@/lib/api';
import { spring } from '@/lib/motion';
import { useMe } from '@/hooks/queries';
import { useUI } from '@/stores/ui';
import { useStudio } from '@/stores/studio';
import { Button, Drawer, Dropdown } from '@/components/ui';
import { UploadModal } from '@/features/wardrobe/UploadModal';
import { Logo } from './Logo';

const isActive = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const setUploadOpen = useUI((s) => s.setUploadOpen);
  const [lastPath, setLastPath] = useState(path);
  if (path !== lastPath) { setLastPath(path); setMoreOpen(false); }

  useEffect(() => {
    const saved = localStorage.getItem('fitme:sidebar-collapsed') === '1';
    if (saved) setCollapsed(true); // eslint-disable-line react-hooks/set-state-in-effect -- restore persisted UI preference after hydration
  }, []);
  const toggle = () => setCollapsed((c) => { localStorage.setItem('fitme:sidebar-collapsed', c ? '0' : '1'); return !c; });

  return (
    <div className="min-h-dvh">
      {/* Desktop / tablet sidebar */}
      <motion.aside
        animate={{ width: collapsed ? 84 : 260 }}
        transition={spring.panel}
        className="fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-line bg-canvas/95 backdrop-blur md:flex"
      >
        <div className={cn('flex h-[72px] items-center', collapsed ? 'justify-center' : 'justify-between px-6')}>
          <Link href="/dashboard" aria-label="FitMe home"><Logo compact={collapsed} /></Link>
          {!collapsed && (
            <button onClick={toggle} className="rounded-lg p-1.5 text-faint hover:bg-surface hover:text-ink" aria-label="Collapse sidebar"><ChevronsLeft className="h-4 w-4" /></button>
          )}
        </div>
        <nav className="thin-scroll flex-1 overflow-y-auto px-3 pb-4" aria-label="Main">
          {NAV_SECTIONS.map((s) => (
            <div key={s.id} className="mt-4 first:mt-1">
              <AnimatePresence initial={false}>
                {!collapsed && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="eyebrow mb-1.5 px-3">{s.label}</motion.p>}
              </AnimatePresence>
              {NAV.filter((n) => n.section === s.id).map((n) => {
                const active = isActive(path, n.href);
                return (
                  <Link key={n.href} href={n.href} title={collapsed ? n.label : undefined}
                    className={cn('group relative flex h-10 items-center gap-3 rounded-xl text-sm transition-colors', collapsed ? 'justify-center' : 'px-3', active ? 'text-ink' : 'text-muted hover:text-ink')}>
                    {active && <motion.span layoutId="nav-active" transition={spring.snappy} className="absolute inset-0 rounded-xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-line" />}
                    <n.icon className="relative h-[18px] w-[18px] shrink-0 transition-transform group-hover:scale-105" strokeWidth={active ? 2 : 1.6} />
                    {!collapsed && <span className="relative font-medium">{n.label}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className={cn('border-t border-line p-3', collapsed && 'flex flex-col items-center gap-2')}>
          {collapsed && <button onClick={toggle} className="rounded-lg p-2 text-faint hover:bg-surface hover:text-ink" aria-label="Expand sidebar"><ChevronsLeft className="h-4 w-4 rotate-180" /></button>}
          <UserMenu compact={collapsed} />
        </div>
      </motion.aside>

      {/* Mobile header */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-canvas/90 px-4 backdrop-blur md:hidden">
        <Link href="/dashboard"><Logo /></Link>
        <div className="flex items-center gap-1">
          <Button size="icon-sm" variant="ghost" aria-label="Add garment" onClick={() => setUploadOpen(true)}><Plus className="h-5 w-5" /></Button>
          <UserMenu compact />
        </div>
      </header>

      <main className={cn('min-h-dvh pb-24 md:pb-10', collapsed ? 'md:pl-[84px]' : 'md:pl-[260px]')} style={{ transition: 'padding 0.3s cubic-bezier(0.22,1,0.36,1)' }}>
        <div className="mx-auto w-full max-w-[1440px] px-4 pt-6 sm:px-6 md:px-10 md:pt-10">{children}</div>
      </main>

      {/* Mobile bottom navigation */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-canvas/95 backdrop-blur md:hidden" aria-label="Primary">
        <div className="grid grid-cols-5">
          {NAV.filter((n) => n.mobile).map((n) => {
            const active = isActive(path, n.href);
            return (
              <Link key={n.href} href={n.href} className={cn('relative flex h-16 flex-col items-center justify-center gap-1 text-[10px] font-medium', active ? 'text-ink' : 'text-muted')}>
                {active && <motion.span layoutId="bottom-active" className="absolute top-0 h-0.5 w-8 rounded-full bg-ink" transition={spring.snappy} />}
                <n.icon className="h-5 w-5" strokeWidth={active ? 2 : 1.6} />
                {n.label.replace('Outfit ', '').replace('Saved ', '')}
              </Link>
            );
          })}
          <button onClick={() => setMoreOpen(true)} className="flex h-16 flex-col items-center justify-center gap-1 text-[10px] font-medium text-muted">
            <Menu className="h-5 w-5" strokeWidth={1.6} /> More
          </button>
        </div>
      </nav>
      <Drawer open={moreOpen} onClose={() => setMoreOpen(false)} side="bottom" title="More">
        <div className="grid grid-cols-3 gap-2 pb-4">
          {NAV.filter((n) => !n.mobile).map((n) => (
            <Link key={n.href} href={n.href} className={cn('flex flex-col items-center gap-2 rounded-2xl border border-line p-4 text-center text-xs font-medium', isActive(path, n.href) ? 'bg-ink text-canvas' : 'bg-card')}>
              <n.icon className="h-5 w-5" /> {n.label}
            </Link>
          ))}
        </div>
      </Drawer>
      <UploadModal />
    </div>
  );
}

function UserMenu({ compact }: { compact?: boolean }) {
  const { data: user } = useMe();
  const router = useRouter();
  const qc = useQueryClient();
  const initials = user ? `${user.firstName[0] ?? ''}${user.lastName[0] ?? ''}`.toUpperCase() : '·';
  const signOut = async () => {
    await api.post('/api/auth/logout');
    useStudio.getState().clear();
    qc.clear();
    router.replace('/sign-in');
    router.refresh();
  };
  return (
    <Dropdown
      align="left"
      panelClassName={compact ? 'bottom-full top-auto mb-2 mt-0 right-0 left-auto md:left-0 md:right-auto' : 'bottom-full top-auto mb-2 mt-0 w-full'}
      trigger={({ toggle }) => (
        <button onClick={toggle} className={cn('flex items-center gap-3 rounded-xl text-left hover:bg-surface', compact ? 'p-1' : 'w-full p-2')} aria-label="Account menu">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-ink">{initials}</span>
          {!compact && user && (
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{user.firstName} {user.lastName}</span>
              <span className="block truncate text-xs text-muted">{user.email}</span>
            </span>
          )}
        </button>
      )}
      items={[
        { label: 'Profile & settings', icon: <UserRound />, onSelect: () => router.push('/profile') },
        'divider',
        { label: 'Sign out', icon: <LogOut />, onSelect: signOut, danger: true },
      ]}
    />
  );
}
