import { describe, expect, it } from 'vitest';
import { addDays, formatDate, formatMoney, formatNumber, isoToLocalInput, localInputToIso, pluralTrades, pnlClass, todayIso } from './format';

describe('dates', () => {
  it('computes the local trading day in the given timezone', () => {
    const instant = new Date('2026-01-05T23:30:00Z');
    expect(todayIso('Europe/Prague', instant)).toBe('2026-01-06');
    expect(todayIso('America/New_York', instant)).toBe('2026-01-05');
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2026-02-27', 2)).toBe('2026-03-01');
  });

  it('formats Czech dates', () => {
    expect(formatDate('2026-01-05')).toBe('5. 1. 2026');
  });

  it('round-trips datetime-local values', () => {
    const iso = '2026-03-02T09:15:00.000Z';
    expect(localInputToIso(isoToLocalInput(iso))).toBe(iso);
    expect(localInputToIso('')).toBeUndefined();
    expect(localInputToIso('nonsense')).toBeUndefined();
    expect(isoToLocalInput(null)).toBe('');
  });
});

describe('numbers', () => {
  it('formats money with sign and handles missing values', () => {
    expect(formatMoney(12.5)).toBe('+12,5');
    expect(formatMoney(-3)).toBe('-3');
    expect(formatMoney(0)).toBe('0');
    expect(formatMoney(null)).toBe('–');
    expect(formatNumber(undefined)).toBe('–');
  });

  it('chooses the tone of a result', () => {
    expect(pnlClass(1)).toBe('pos');
    expect(pnlClass(-1)).toBe('neg');
    expect(pnlClass(0)).toBe('');
    expect(pnlClass(null)).toBe('');
  });

  it('inflects Czech trade counts', () => {
    expect(pluralTrades(0)).toBe('0 obchodů');
    expect(pluralTrades(1)).toBe('1 obchod');
    expect(pluralTrades(3)).toBe('3 obchody');
    expect(pluralTrades(5)).toBe('5 obchodů');
  });
});
