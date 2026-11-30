'use client';

import { useRouter } from 'next/navigation';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, ApiError, get, post, UNAUTHORIZED_EVENT } from './api';
import type { User } from './types';

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, displayName: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    get<User>('/auth/me').then(
      (u) => {
        if (!cancelled) setUser(u);
      },
      (err: unknown) => {
        if (!(err instanceof ApiError && err.status === 401) && !cancelled) console.error(err);
      },
    ).finally(() => {
      if (!cancelled) setLoading(false);
    });
    const expired = () => setUser(null);
    window.addEventListener(UNAUTHORIZED_EVENT, expired);
    return () => {
      cancelled = true;
      window.removeEventListener(UNAUTHORIZED_EVENT, expired);
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api<{ user: User }>('/auth/login', { method: 'POST', body: { email, password }, anonymous: true });
    setUser(res.user);
  }, []);

  const register = useCallback(async (email: string, password: string, displayName: string) => {
    const res = await api<{ user: User }>('/auth/register', { method: 'POST', body: { email, password, displayName }, anonymous: true });
    setUser(res.user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await post('/auth/logout');
    } finally {
      setUser(null);
    }
  }, []);

  const value = useMemo(() => ({ user, loading, login, register, logout }), [user, loading, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** Redirects to /login when there is no session. Renders children only for a signed-in user. */
export function AuthGate({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [loading, user, router]);
  if (loading || !user) {
    return (
      <div className="center-screen" role="status" aria-live="polite">
        Načítání…
      </div>
    );
  }
  return <>{children}</>;
}
