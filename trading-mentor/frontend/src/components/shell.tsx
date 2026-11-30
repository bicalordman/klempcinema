'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useState } from 'react';
import { useAuth } from '@/lib/auth';

export const NAV = [
  { href: '/dashboard', label: 'Přehled' },
  { href: '/journal', label: 'Deník' },
  { href: '/analysis', label: 'Analýza' },
  { href: '/discipline', label: 'Disciplína' },
  { href: '/psychology', label: 'Psychologie' },
  { href: '/patterns', label: 'Vzory' },
  { href: '/reports', label: 'Reporty' },
  { href: '/chat', label: 'Mentor' },
  { href: '/settings', label: 'Nastavení' },
];

export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);

  const signOut = async () => {
    await logout();
    router.replace('/login');
  };

  return (
    <div className="shell">
      <aside className={`sidebar${open ? ' open' : ''}`}>
        <div className="brand">
          <span className="brand-mark" aria-hidden>◆</span> Trading Mentor
        </div>
        <nav aria-label="Hlavní navigace">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className={pathname?.startsWith(item.href) ? 'active' : ''} aria-current={pathname?.startsWith(item.href) ? 'page' : undefined} onClick={() => setOpen(false)}>
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="muted small" title={user?.email}>{user?.displayName}</div>
          <button type="button" className="btn btn-ghost" onClick={signOut}>
            Odhlásit
          </button>
        </div>
      </aside>
      <div className="main">
        <div className="topbar">
          <button type="button" className="btn btn-ghost menu-btn" aria-label="Menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            ☰
          </button>
          <span className="brand-inline">Trading Mentor</span>
        </div>
        <main id="content">{children}</main>
      </div>
    </div>
  );
}
