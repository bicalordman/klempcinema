'use client';

import { FormEvent, useState } from 'react';
import { ApiError, patch, post } from '@/lib/api';
import { EMOTIONS, emotionLabel, isoToLocalInput, localInputToIso } from '@/lib/format';
import type { Trade, TradeInput } from '@/lib/types';
import { LIMIT_REACHED_TEXT } from './limit-banner';
import { Field, Notice } from './ui';

export interface TradeFormValues {
  instrument: string;
  direction: 'LONG' | 'SHORT';
  setup: string;
  openedAt: string;
  closedAt: string;
  entryPrice: string;
  exitPrice: string;
  size: string;
  fees: string;
  riskAmount: string;
  emotionBefore: string;
  emotionAfter: string;
  confidence: string;
  followedPlan: boolean;
  tags: string;
  notes: string;
}

export function emptyValues(now: Date = new Date()): TradeFormValues {
  return {
    instrument: '',
    direction: 'LONG',
    setup: '',
    openedAt: isoToLocalInput(now.toISOString()),
    closedAt: '',
    entryPrice: '',
    exitPrice: '',
    size: '',
    fees: '',
    riskAmount: '',
    emotionBefore: '',
    emotionAfter: '',
    confidence: '',
    followedPlan: true,
    tags: '',
    notes: '',
  };
}

export function valuesFromTrade(t: Trade): TradeFormValues {
  return {
    instrument: t.instrument,
    direction: t.direction,
    setup: t.setup ?? '',
    openedAt: isoToLocalInput(t.openedAt),
    closedAt: isoToLocalInput(t.closedAt),
    entryPrice: String(t.entryPrice),
    exitPrice: t.exitPrice === null ? '' : String(t.exitPrice),
    size: String(t.size),
    fees: t.fees ? String(t.fees) : '',
    riskAmount: t.riskAmount === null ? '' : String(t.riskAmount),
    emotionBefore: t.emotionBefore ?? '',
    emotionAfter: t.emotionAfter ?? '',
    confidence: t.confidence === null ? '' : String(t.confidence),
    followedPlan: t.followedPlan,
    tags: t.tags.join(', '),
    notes: t.notes ?? '',
  };
}

const num = (s: string): number | undefined => (s.trim() === '' ? undefined : Number(s.replace(',', '.')));

export function toTradeInput(v: TradeFormValues): TradeInput {
  const input: TradeInput = {
    instrument: v.instrument.trim().toUpperCase(),
    direction: v.direction,
    openedAt: localInputToIso(v.openedAt) ?? '',
    entryPrice: num(v.entryPrice) as number,
    size: num(v.size) as number,
    followedPlan: v.followedPlan,
  };
  if (v.setup.trim()) input.setup = v.setup.trim();
  const closed = localInputToIso(v.closedAt);
  if (closed) input.closedAt = closed;
  const exit = num(v.exitPrice);
  if (exit !== undefined) input.exitPrice = exit;
  const fees = num(v.fees);
  if (fees !== undefined) input.fees = fees;
  const risk = num(v.riskAmount);
  if (risk !== undefined) input.riskAmount = risk;
  if (v.emotionBefore) input.emotionBefore = v.emotionBefore;
  if (v.emotionAfter) input.emotionAfter = v.emotionAfter;
  const conf = num(v.confidence);
  if (conf !== undefined) input.confidence = conf;
  const tags = v.tags.split(',').map((t) => t.trim()).filter(Boolean);
  if (tags.length > 0) input.tags = tags;
  if (v.notes.trim()) input.notes = v.notes.trim();
  return input;
}

export function validateTradeValues(v: TradeFormValues): string | null {
  if (!v.instrument.trim()) return 'Zadej instrument.';
  const entry = num(v.entryPrice);
  const size = num(v.size);
  if (entry === undefined || !(entry > 0)) return 'Vstupní cena musí být kladné číslo.';
  if (size === undefined || !(size > 0)) return 'Velikost musí být kladné číslo.';
  if (!localInputToIso(v.openedAt)) return 'Zadej čas otevření.';
  const closed = v.closedAt ? localInputToIso(v.closedAt) : undefined;
  const exit = num(v.exitPrice);
  if ((closed && exit === undefined) || (!closed && exit !== undefined)) return 'Čas uzavření a výstupní cena se vyplňují společně.';
  if (closed && closed < (localInputToIso(v.openedAt) as string)) return 'Uzavření nesmí být před otevřením.';
  return null;
}

interface Props {
  trade?: Trade;
  onSaved: () => void;
  onCancel?: () => void;
}

export function TradeForm({ trade, onSaved, onCancel }: Props) {
  const [values, setValues] = useState<TradeFormValues>(() => (trade ? valuesFromTrade(trade) : emptyValues()));
  const [error, setError] = useState<string | null>(null);
  const [limitMessage, setLimitMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  const set = <K extends keyof TradeFormValues>(key: K, value: TradeFormValues[K]) => setValues((v) => ({ ...v, [key]: value }));

  const submit = async (acknowledgeOverLimit: boolean) => {
    setError(null);
    setSaved(null);
    const problem = validateTradeValues(values);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    try {
      const input = toTradeInput(values);
      if (trade) {
        await patch(`/journal/trades/${trade.id}`, input);
      } else {
        await post('/journal/trades', acknowledgeOverLimit ? { ...input, acknowledgeOverLimit: true } : input);
      }
      setLimitMessage(null);
      setSaved(trade ? 'Obchod upraven.' : acknowledgeOverLimit ? 'Obchod zapsán jako porušení limitu.' : 'Obchod zapsán.');
      if (!trade) setValues(emptyValues());
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DAILY_LIMIT_REACHED') {
        setLimitMessage(err.message || LIMIT_REACHED_TEXT);
      } else {
        setError(err instanceof Error ? err.message : 'Uložení selhalo');
      }
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(false);
  };

  return (
    <form onSubmit={onSubmit} aria-label={trade ? 'Upravit obchod' : 'Nový obchod'} noValidate>
      {limitMessage ? (
        <div className="limit-banner limit-reached" role="alert" data-testid="limit-error">
          <strong>{limitMessage}</strong>
          <span>Další obchod v tento den by porušil limit tří obchodů. Pokud ho přesto zapíšeš, zaznamená se jako porušení pravidla a sníží skóre disciplíny.</span>
          {!trade ? (
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void submit(true)}>
              Zapsat přesto (porušení pravidla)
            </button>
          ) : null}
        </div>
      ) : null}
      {error ? <Notice kind="error">{error}</Notice> : null}
      {saved ? <Notice kind="success">{saved}</Notice> : null}
      <div className="form-grid">
        <Field label="Instrument">
          <input name="instrument" value={values.instrument} onChange={(e) => set('instrument', e.target.value)} maxLength={32} placeholder="např. EURUSD" />
        </Field>
        <Field label="Směr">
          <select name="direction" value={values.direction} onChange={(e) => set('direction', e.target.value as 'LONG' | 'SHORT')}>
            <option value="LONG">LONG</option>
            <option value="SHORT">SHORT</option>
          </select>
        </Field>
        <Field label="Setup">
          <input name="setup" value={values.setup} onChange={(e) => set('setup', e.target.value)} maxLength={64} />
        </Field>
        <Field label="Otevřeno">
          <input name="openedAt" type="datetime-local" value={values.openedAt} onChange={(e) => set('openedAt', e.target.value)} />
        </Field>
        <Field label="Uzavřeno" hint="Prázdné = obchod je otevřený">
          <input name="closedAt" type="datetime-local" value={values.closedAt} onChange={(e) => set('closedAt', e.target.value)} />
        </Field>
        <Field label="Vstupní cena">
          <input name="entryPrice" inputMode="decimal" value={values.entryPrice} onChange={(e) => set('entryPrice', e.target.value)} />
        </Field>
        <Field label="Výstupní cena">
          <input name="exitPrice" inputMode="decimal" value={values.exitPrice} onChange={(e) => set('exitPrice', e.target.value)} />
        </Field>
        <Field label="Velikost">
          <input name="size" inputMode="decimal" value={values.size} onChange={(e) => set('size', e.target.value)} />
        </Field>
        <Field label="Riziko (částka)" hint="Pro výpočet R-násobku">
          <input name="riskAmount" inputMode="decimal" value={values.riskAmount} onChange={(e) => set('riskAmount', e.target.value)} />
        </Field>
        <Field label="Poplatky">
          <input name="fees" inputMode="decimal" value={values.fees} onChange={(e) => set('fees', e.target.value)} />
        </Field>
        <Field label="Emoce před">
          <select name="emotionBefore" value={values.emotionBefore} onChange={(e) => set('emotionBefore', e.target.value)}>
            <option value="">–</option>
            {EMOTIONS.map((x) => <option key={x} value={x}>{emotionLabel(x)}</option>)}
          </select>
        </Field>
        <Field label="Emoce po">
          <select name="emotionAfter" value={values.emotionAfter} onChange={(e) => set('emotionAfter', e.target.value)}>
            <option value="">–</option>
            {EMOTIONS.map((x) => <option key={x} value={x}>{emotionLabel(x)}</option>)}
          </select>
        </Field>
        <Field label="Jistota (1–5)">
          <select name="confidence" value={values.confidence} onChange={(e) => set('confidence', e.target.value)}>
            <option value="">–</option>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
        <Field label="Štítky" hint="oddělené čárkou">
          <input name="tags" value={values.tags} onChange={(e) => set('tags', e.target.value)} />
        </Field>
      </div>
      <Field label="Poznámky">
        <textarea name="notes" value={values.notes} onChange={(e) => set('notes', e.target.value)} maxLength={4000} />
      </Field>
      <label className="check">
        <input type="checkbox" name="followedPlan" checked={values.followedPlan} onChange={(e) => set('followedPlan', e.target.checked)} />
        Dodržel jsem plán
      </label>
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Ukládám…' : trade ? 'Uložit změny' : 'Zapsat obchod'}
        </button>
        {onCancel ? (
          <button type="button" className="btn" onClick={onCancel}>
            Zrušit
          </button>
        ) : null}
      </div>
    </form>
  );
}
