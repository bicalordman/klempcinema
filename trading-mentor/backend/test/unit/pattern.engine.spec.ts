import { MarketEventRecord } from '../../src/domain/types';
import { discoverPatterns, isNearNews } from '../../src/patterns/pattern.engine';
import { rec } from '../helpers/records';

const tz = 'Europe/Prague'; // UTC+1 in January

function dayTrades(day: string, specs: [string, number, string?][]) {
  return specs.map(([time, pnl, setup]) =>
    rec(`${day}T${time}:00Z`, { pnl, setup: setup ?? 'Breakout', tradeDate: day, rMultiple: pnl / 10 }),
  );
}

describe('pattern engine', () => {
  const trades = [
    // Monday 2026-01-05: three trades at 08:xx UTC (09:xx Prague) all winners
    ...dayTrades('2026-01-05', [['08:00', 30], ['08:20', 30], ['08:40', 30]]),
    // Tuesday: three trades at 14:xx UTC (15:xx Prague) all losers, setup Reversal
    ...dayTrades('2026-01-06', [['14:00', -20, 'Reversal'], ['14:20', -20, 'Reversal'], ['14:40', -20, 'Reversal']]),
    // Wednesday: mixed, 4 trades
    ...dayTrades('2026-01-07', [['08:00', 10], ['09:00', -5], ['10:00', -5], ['11:00', -5]]),
  ];

  const result = discoverPatterns(trades, [], tz);

  it('ranks best and worst hours in the user timezone', () => {
    expect(result.hours.best[0].key).toBe('09');
    expect(result.hours.best[0].label).toBe('09:00–09:59');
    expect(result.hours.worst[0].key).toBe('15');
    expect(result.hours.worst[0].expectancy).toBe(-20);
  });

  it('ranks weekdays', () => {
    expect(result.weekdays.best[0].label).toBe('Pondělí');
    expect(result.weekdays.worst[0].label).toBe('Úterý');
  });

  it('ranks setups', () => {
    expect(result.setups.best[0].key).toBe('Breakout');
    expect(result.setups.worst[0].key).toBe('Reversal');
  });

  it('ignores buckets below the minimum sample size', () => {
    const hourKeys = result.hours.best.concat(result.hours.worst).map((b) => b.key);
    expect(hourKeys).not.toContain('12'); // single trade at 11:00 UTC
  });

  it('measures the impact of the trade count within a day', () => {
    const buckets = result.tradeCountImpact.buckets;
    expect(buckets.map((b) => b.key)).toEqual(['1', '2', '3', '4+']);
    expect(buckets.find((b) => b.key === '1')!.trades).toBe(3);
    expect(buckets.find((b) => b.key === '4+')!.trades).toBe(1);
    expect(result.tradeCountImpact.verdict).toMatch(/Nejlépe/);
  });

  describe('news impact', () => {
    const event = (iso: string, impact: MarketEventRecord['impact'] = 'high'): MarketEventRecord => ({
      id: 'e1', kind: 'economic', title: 'NFP', impact, eventTime: new Date(iso), currency: 'USD', source: 'manual', externalId: null, body: null,
    });

    it('detects proximity to a high-impact event within +-30 minutes', () => {
      const t = rec('2026-01-05T08:20:00Z');
      expect(isNearNews(t, [event('2026-01-05T08:00:00Z')])).toBe(true);
      expect(isNearNews(t, [event('2026-01-05T07:50:00Z')])).toBe(true);
      expect(isNearNews(t, [event('2026-01-05T07:00:00Z')])).toBe(false);
      expect(isNearNews(t, [event('2026-01-05T08:10:00Z', 'medium')])).toBe(false);
      expect(isNearNews({ ...t, nearNews: true }, [])).toBe(true);
    });

    it('compares trades near news with the rest', () => {
      const withNews = discoverPatterns(trades, [event('2026-01-06T14:10:00Z')], tz);
      expect(withNews.newsImpact.nearNews!.trades).toBe(3);
      expect(withNews.newsImpact.nearNews!.expectancy).toBe(-20);
      expect(withNews.newsImpact.expectancyDelta).toBeLessThan(0);
      expect(withNews.newsImpact.verdict).toMatch(/nižší/);
    });

    it('explains when there is not enough data', () => {
      expect(result.newsImpact.expectancyDelta).toBeNull();
      expect(result.newsImpact.verdict).toMatch(/není dost dat/);
    });
  });

  it('handles an empty history', () => {
    const empty = discoverPatterns([], [], tz);
    expect(empty.sampleSize).toBe(0);
    expect(empty.hours.best).toEqual([]);
    expect(empty.tradeCountImpact.buckets).toEqual([]);
  });
});
