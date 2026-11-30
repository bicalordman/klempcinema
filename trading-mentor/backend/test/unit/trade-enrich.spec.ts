import { BadRequestException } from '@nestjs/common';
import { calculatePnl, enrichTrade } from '../../src/journal/trade.enrich';

const base = {
  instrument: ' eurusd ',
  direction: 'LONG' as const,
  openedAt: new Date('2026-01-05T09:00:00Z'),
  entryPrice: 1.1,
  size: 10000,
};
const now = new Date('2026-01-06T00:00:00Z');

describe('trade enrichment', () => {
  it('computes pnl for LONG and SHORT, including fees', () => {
    expect(calculatePnl('LONG', 1.1, 1.102, 10000, 0)).toBe(20);
    expect(calculatePnl('SHORT', 1.1, 1.102, 10000, 0)).toBe(-20);
    expect(calculatePnl('LONG', 1.1, 1.102, 10000, 2.5)).toBe(17.5);
  });

  it('normalises instrument, computes pnl and R-multiple', () => {
    const t = enrichTrade({ ...base, closedAt: new Date('2026-01-05T09:30:00Z'), exitPrice: 1.102, riskAmount: 10 }, now);
    expect(t.instrument).toBe('EURUSD');
    expect(t.pnl).toBe(20);
    expect(t.rMultiple).toBe(2);
    expect(t.followedPlan).toBe(true);
  });

  it('keeps an explicit pnl', () => {
    const t = enrichTrade({ ...base, closedAt: new Date('2026-01-05T09:30:00Z'), exitPrice: 1.102, pnl: 12.34 }, now);
    expect(t.pnl).toBe(12.34);
    expect(t.rMultiple).toBeNull();
  });

  it('keeps an open trade open', () => {
    const t = enrichTrade(base, now);
    expect(t.closedAt).toBeNull();
    expect(t.pnl).toBeNull();
  });

  it('rejects inconsistent input', () => {
    expect(() => enrichTrade({ ...base, closedAt: new Date('2026-01-05T09:30:00Z') }, now)).toThrow(BadRequestException);
    expect(() => enrichTrade({ ...base, exitPrice: 1.2 }, now)).toThrow(BadRequestException);
    expect(() => enrichTrade({ ...base, closedAt: new Date('2026-01-05T08:00:00Z'), exitPrice: 1.2 }, now)).toThrow(BadRequestException);
    expect(() => enrichTrade({ ...base, openedAt: new Date('2026-02-01T00:00:00Z') }, now)).toThrow(BadRequestException);
    expect(() => enrichTrade({ ...base, pnl: 5 }, now)).toThrow(BadRequestException);
  });

  it('strips control characters and caps tags', () => {
    const t = enrichTrade({ ...base, notes: 'ok\u0000\u0007 text', tags: Array.from({ length: 15 }, (_, i) => `t${i}`) }, now);
    expect(t.notes).toBe('ok text');
    expect(t.tags).toHaveLength(10);
  });
});
