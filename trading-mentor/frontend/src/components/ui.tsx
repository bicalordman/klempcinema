'use client';

import { ReactNode } from 'react';
import type { Async } from '@/lib/hooks';
import { addDays } from '@/lib/format';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p className="muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  );
}

export function Card({ title, children, actions, className }: { title?: string; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={`card${className ? ` ${className}` : ''}`}>
      {title || actions ? (
        <div className="card-head">
          {title ? <h2>{title}</h2> : <span />}
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Stat({ label, value, tone, hint }: { label: string; value: ReactNode; tone?: 'pos' | 'neg' | ''; hint?: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className={`stat-value ${tone ?? ''}`}>{value}</div>
      {hint ? <div className="stat-hint">{hint}</div> : null}
    </div>
  );
}

export function Notice({ kind = 'info', children, role }: { kind?: 'info' | 'error' | 'success' | 'warn'; children: ReactNode; role?: string }) {
  return (
    <div className={`notice notice-${kind}`} role={role ?? (kind === 'error' ? 'alert' : 'status')}>
      {children}
    </div>
  );
}

export function Loading({ label = 'Načítání…' }: { label?: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      {label}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

/** Renders loading / error / content states for an async resource. */
export function DataState<T>({ state, children, empty }: { state: Async<T>; children: (data: T) => ReactNode; empty?: (error: string, status: number | null) => ReactNode | null }) {
  if (state.loading && state.data === null) return <Loading />;
  if (state.error) {
    const custom = empty?.(state.error, state.status);
    if (custom) return <>{custom}</>;
    return (
      <Notice kind="error">
        {state.error}{' '}
        <button type="button" className="link" onClick={state.reload}>
          Zkusit znovu
        </button>
      </Notice>
    );
  }
  if (state.data === null) return null;
  return <>{children(state.data)}</>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export type Range = { from: string; to: string };

export function RangePicker({ value, onChange, today }: { value: Range; onChange: (r: Range) => void; today: string }) {
  const preset = (days: number) => onChange({ from: addDays(today, -(days - 1)), to: today });
  return (
    <div className="range-picker">
      <label className="field inline">
        <span className="field-label">Od</span>
        <input type="date" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} aria-label="Od" />
      </label>
      <label className="field inline">
        <span className="field-label">Do</span>
        <input type="date" value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} aria-label="Do" />
      </label>
      <button type="button" className="btn btn-ghost" onClick={() => preset(7)}>7 dní</button>
      <button type="button" className="btn btn-ghost" onClick={() => preset(30)}>30 dní</button>
      <button type="button" className="btn btn-ghost" onClick={() => preset(90)}>90 dní</button>
      <button type="button" className="btn btn-ghost" onClick={() => preset(365)}>Rok</button>
    </div>
  );
}

export function ScoreBar({ label, value, inverse, hint, delta }: { label: string; value: number; inverse?: boolean; hint?: string; delta?: number | null }) {
  const clamped = Math.max(0, Math.min(100, value));
  const good = inverse ? 100 - clamped : clamped;
  const tone = good >= 66 ? 'good' : good >= 40 ? 'mid' : 'bad';
  return (
    <div className="score">
      <div className="score-head">
        <span>{label}</span>
        <strong>
          {Math.round(clamped)}
          <small>/100</small>
          {delta !== undefined && delta !== null && delta !== 0 ? <small className={delta > 0 ? 'pos' : 'neg'}> {delta > 0 ? '▲' : '▼'} {Math.abs(delta)}</small> : null}
        </strong>
      </div>
      <div className="score-track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamped)}>
        <div className={`score-fill ${tone}`} style={{ width: `${clamped}%` }} />
      </div>
      {hint ? <div className="field-hint">{hint}</div> : null}
    </div>
  );
}
