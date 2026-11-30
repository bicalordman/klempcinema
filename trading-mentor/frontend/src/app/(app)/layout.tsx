'use client';

import { ReactNode } from 'react';
import { Shell } from '@/components/shell';
import { AuthGate } from '@/lib/auth';
import { SettingsProvider } from '@/lib/settings-context';

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGate>
      <SettingsProvider>
        <Shell>{children}</Shell>
      </SettingsProvider>
    </AuthGate>
  );
}
