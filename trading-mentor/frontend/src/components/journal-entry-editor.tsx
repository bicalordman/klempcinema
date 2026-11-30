'use client';

import { FormEvent, useEffect, useState } from 'react';
import { get, put } from '@/lib/api';
import type { JournalEntry } from '@/lib/types';
import { Field, Notice } from './ui';

export function JournalEntryEditor({ initialDate, onSaved }: { initialDate: string; onSaved?: () => void }) {
  const [date, setDate] = useState(initialDate);
  const [plan, setPlan] = useState('');
  const [review, setReview] = useState('');
  const [lessons, setLessons] = useState('');
  const [mood, setMood] = useState('');
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setMessage(null);
    get<JournalEntry | null>(`/journal/entries/${date}`).then(
      (e) => {
        if (cancelled) return;
        setPlan(e?.preMarketPlan ?? '');
        setReview(e?.postMarketReview ?? '');
        setLessons(e?.lessons ?? '');
        setMood(e?.mood ? String(e.mood) : '');
      },
      (err: unknown) => !cancelled && setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Načtení selhalo' }),
    );
    return () => {
      cancelled = true;
    };
  }, [date]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await put(`/journal/entries/${date}`, {
        ...(plan.trim() ? { preMarketPlan: plan.trim() } : {}),
        ...(review.trim() ? { postMarketReview: review.trim() } : {}),
        ...(lessons.trim() ? { lessons: lessons.trim() } : {}),
        ...(mood ? { mood: Number(mood) } : {}),
      });
      setMessage({ kind: 'success', text: 'Záznam uložen.' });
      onSaved?.();
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Uložení selhalo' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} aria-label="Denní záznam">
      {message ? <Notice kind={message.kind}>{message.text}</Notice> : null}
      <div className="form-grid">
        <Field label="Den">
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
        <Field label="Nálada (1–5)">
          <select value={mood} onChange={(e) => setMood(e.target.value)}>
            <option value="">–</option>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Plán před seancí">
        <textarea value={plan} onChange={(e) => setPlan(e.target.value)} maxLength={8000} />
      </Field>
      <Field label="Zhodnocení po seanci">
        <textarea value={review} onChange={(e) => setReview(e.target.value)} maxLength={8000} />
      </Field>
      <Field label="Ponaučení">
        <textarea value={lessons} onChange={(e) => setLessons(e.target.value)} maxLength={4000} />
      </Field>
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? 'Ukládám…' : 'Uložit záznam'}
      </button>
    </form>
  );
}
