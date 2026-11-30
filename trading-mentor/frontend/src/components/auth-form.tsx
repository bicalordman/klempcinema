'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { Notice } from './ui';

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const { user, loading, login, register } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && user) router.replace('/dashboard');
  }, [loading, user, router]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'login') await login(email, password);
      else await register(email, password, displayName);
      router.replace('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Přihlášení selhalo');
    } finally {
      setBusy(false);
    }
  };

  const isLogin = mode === 'login';
  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={submit} aria-label={isLogin ? 'Přihlášení' : 'Registrace'}>
        <div className="brand"><span className="brand-mark" aria-hidden>◆</span> Trading Mentor</div>
        <h1>{isLogin ? 'Přihlášení' : 'Vytvořit účet'}</h1>
        <p className="muted">Deník, disciplína a psychologie. Mentor nikdy nedává doporučení k obchodům.</p>
        {error ? <Notice kind="error">{error}</Notice> : null}
        {!isLogin ? (
          <label className="field">
            <span className="field-label">Jméno</span>
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required maxLength={80} autoComplete="name" name="displayName" />
          </label>
        ) : null}
        <label className="field">
          <span className="field-label">E-mail</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" name="email" />
        </label>
        <label className="field">
          <span className="field-label">Heslo</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={isLogin ? 1 : 10} maxLength={128} autoComplete={isLogin ? 'current-password' : 'new-password'} name="password" />
          {!isLogin ? <span className="field-hint">Alespoň 10 znaků.</span> : null}
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Chvilku…' : isLogin ? 'Přihlásit se' : 'Vytvořit účet'}
        </button>
        <p className="muted small">
          {isLogin ? (
            <>
              Nemáš účet? <Link href="/register">Registrace</Link>
            </>
          ) : (
            <>
              Už máš účet? <Link href="/login">Přihlášení</Link>
            </>
          )}
        </p>
      </form>
    </div>
  );
}
