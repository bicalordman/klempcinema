'use client';

import { createContext, ReactNode, useContext, useMemo } from 'react';
import { get } from './api';
import { DEFAULT_TIMEZONE, todayIso } from './format';
import { useAsync } from './hooks';
import type { UserSettings } from './types';

interface SettingsState {
  settings: UserSettings | null;
  timezone: string;
  today: string;
  currency: string;
  reload: () => void;
}

const SettingsContext = createContext<SettingsState | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const res = useAsync(() => get<UserSettings>('/settings'), []);
  const reload = res.reload;
  const value = useMemo<SettingsState>(() => {
    const timezone = res.data?.timezone ?? DEFAULT_TIMEZONE;
    return { settings: res.data, timezone, today: todayIso(timezone), currency: res.data?.currency ?? '', reload };
  }, [res.data, reload]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsState {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}
