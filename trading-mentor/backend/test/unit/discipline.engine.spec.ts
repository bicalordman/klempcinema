import {
  LIMIT_MESSAGE, MAX_TRADES_PER_DAY, dayStatus, effectiveLimit, evaluateDay, isRevengeTrade,
} from '../../src/discipline/discipline.engine';
import { rec } from '../helpers/records';

describe('discipline engine', () => {
  it('has a hard maximum of 3 trades and the exact limit message', () => {
    expect(MAX_TRADES_PER_DAY).toBe(3);
    expect(LIMIT_MESSAGE).toBe('Dnešní limit dosažen.');
  });

  it('never allows a limit above 3, but allows a stricter one', () => {
    expect(effectiveLimit(undefined)).toBe(3);
    expect(effectiveLimit(10)).toBe(3);
    expect(effectiveLimit(2)).toBe(2);
    expect(effectiveLimit(0)).toBe(3);
  });

  it('shows the message only when the limit is reached', () => {
    expect(dayStatus(0)).toMatchObject({ limitReached: false, remaining: 3, message: null });
    expect(dayStatus(2)).toMatchObject({ limitReached: false, remaining: 1, message: null });
    expect(dayStatus(3)).toMatchObject({ limitReached: true, remaining: 0, message: 'Dnešní limit dosažen.' });
    expect(dayStatus(5)).toMatchObject({ limitReached: true, remaining: 0, message: 'Dnešní limit dosažen.' });
    expect(dayStatus(2, 2)).toMatchObject({ limitReached: true, message: 'Dnešní limit dosažen.' });
  });

  it('flags LIMIT_EXCEEDED and OVERTRADING for trades above the limit', () => {
    const day = [9, 10, 11, 12, 13].map((h) => rec(`2026-01-05T${String(h).padStart(2, '0')}:00:00Z`));
    const ev = evaluateDay('2026-01-05', day);
    expect(ev.overtrading).toBe(true);
    expect(ev.limitExceededCount).toBe(2);
    expect(ev.overLimitTradeIds).toEqual([day[3].id, day[4].id]);
    expect(ev.findings.filter((f) => f.kind === 'LIMIT_EXCEEDED')).toHaveLength(2);
    expect(ev.findings.some((f) => f.kind === 'OVERTRADING' && f.tradeId === null)).toBe(true);
    expect(ev.score).toBe(40);
  });

  it('does not flag overtrading at exactly the limit', () => {
    const day = [9, 10, 11].map((h) => rec(`2026-01-05T${String(h).padStart(2, '0')}:00:00Z`));
    const ev = evaluateDay('2026-01-05', day);
    expect(ev.limitReached).toBe(true);
    expect(ev.overtrading).toBe(false);
    expect(ev.score).toBe(100);
  });

  describe('revenge trading', () => {
    const loser = rec('2026-01-05T09:00:00Z', { pnl: -50, size: 2 });

    it('detects a same-or-bigger trade within 15 minutes after a loss', () => {
      const next = rec('2026-01-05T09:20:00Z', { size: 2 });
      expect(isRevengeTrade(next, [loser])).toBe(loser);
      expect(evaluateDay('2026-01-05', [loser, next]).revengeCount).toBe(1);
    });

    it('detects a smaller trade when the emotion is negative', () => {
      const next = rec('2026-01-05T09:20:00Z', { size: 1, emotionBefore: 'Frustration' });
      expect(isRevengeTrade(next, [loser])).toBe(loser);
    });

    it('ignores a reduced size with a calm emotion', () => {
      expect(isRevengeTrade(rec('2026-01-05T09:20:00Z', { size: 1 }), [loser])).toBeNull();
    });

    it('ignores trades after the 15 minute window or after a win', () => {
      expect(isRevengeTrade(rec('2026-01-05T09:40:00Z', { size: 5 }), [loser])).toBeNull();
      const winner = rec('2026-01-05T09:00:00Z', { pnl: 50 });
      expect(isRevengeTrade(rec('2026-01-05T09:20:00Z', { size: 5 }), [winner])).toBeNull();
    });

    it('ignores trades that open while the losing trade is still open', () => {
      const stillOpen = rec('2026-01-05T09:00:00Z', { closedAt: new Date('2026-01-05T09:30:00Z'), pnl: -10 });
      expect(isRevengeTrade(rec('2026-01-05T09:10:00Z', { size: 5 }), [stillOpen])).toBeNull();
    });
  });

  it('flags plan violations and scores penalties', () => {
    const day = [rec('2026-01-05T09:00:00Z', { followedPlan: false }), rec('2026-01-05T11:00:00Z')];
    const ev = evaluateDay('2026-01-05', day);
    expect(ev.planViolations).toBe(1);
    expect(ev.score).toBe(85);
  });

  it('never goes below zero', () => {
    const day = Array.from({ length: 8 }, (_, i) => rec(`2026-01-05T${String(9 + i).padStart(2, '0')}:00:00Z`, { followedPlan: false }));
    expect(evaluateDay('2026-01-05', day).score).toBe(0);
  });
});
