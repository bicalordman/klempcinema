export const DEFAULT_TIMEZONE = 'Europe/Prague';

export function todayIso(timezone: string = DEFAULT_TIMEZONE, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function formatNumber(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–';
  return new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(value);
}

export function formatMoney(value: number | null | undefined, currency?: string): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–';
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatNumber(value, 2)}${currency ? ` ${currency}` : ''}`;
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) return '–';
  return `${formatNumber(value, 1)} %`;
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${Number(d)}. ${Number(m)}. ${y}`;
}

export function formatDateTime(iso: string, timezone: string = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat('cs-CZ', { timeZone: timezone, dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
}

export function formatTime(iso: string, timezone: string = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat('cs-CZ', { timeZone: timezone, timeStyle: 'short' }).format(new Date(iso));
}

/** Converts a `datetime-local` value (wall-clock time of the browser) to an ISO instant. */
export function localInputToIso(value: string): string | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function pluralTrades(n: number): string {
  if (n === 1) return '1 obchod';
  if (n >= 2 && n <= 4) return `${n} obchody`;
  return `${n} obchodů`;
}

export function pnlClass(value: number | null | undefined): string {
  if (value === null || value === undefined || value === 0) return '';
  return value > 0 ? 'pos' : 'neg';
}

export const EMOTIONS = ['calm', 'confident', 'focused', 'neutral', 'anxious', 'fomo', 'impatience', 'boredom', 'anger', 'frustration', 'revenge', 'greed', 'euphoria'];

export const EMOTION_LABELS: Record<string, string> = {
  calm: 'Klid',
  confident: 'Sebevědomí',
  focused: 'Soustředění',
  neutral: 'Neutrální',
  anxious: 'Úzkost',
  fomo: 'FOMO',
  impatience: 'Nedočkavost',
  boredom: 'Nuda',
  anger: 'Vztek',
  frustration: 'Frustrace',
  revenge: 'Pomsta',
  greed: 'Chamtivost',
  euphoria: 'Euforie',
};

export const emotionLabel = (key: string | null | undefined): string => (key ? EMOTION_LABELS[key] ?? key : '–');

export const FINDING_LABELS: Record<string, string> = {
  LIMIT_EXCEEDED: 'Překročení denního limitu',
  OVERTRADING: 'Overtrading',
  REVENGE_TRADING: 'Revenge trading',
  PLAN_VIOLATION: 'Porušení plánu',
};
