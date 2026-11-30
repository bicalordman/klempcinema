import { buildReport, periodFor, previousPeriod } from '../../src/reports/report.builder';
import { evaluateDay } from '../../src/discipline/discipline.engine';
import { rec } from '../helpers/records';

describe('report builder', () => {
  it('computes daily, weekly and monthly periods', () => {
    expect(periodFor('daily', '2026-01-07')).toEqual({ start: '2026-01-07', end: '2026-01-07' });
    expect(periodFor('weekly', '2026-01-07')).toEqual({ start: '2026-01-05', end: '2026-01-11' });
    expect(periodFor('monthly', '2026-01-07')).toEqual({ start: '2026-01-01', end: '2026-01-31' });
    expect(previousPeriod('daily', '2026-01-07')).toEqual({ start: '2026-01-06', end: '2026-01-06' });
    expect(previousPeriod('weekly', '2026-01-05')).toEqual({ start: '2025-12-29', end: '2026-01-04' });
    expect(previousPeriod('monthly', '2026-03-01')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
  });

  const day = [
    rec('2026-01-05T09:00:00Z', { pnl: 50 }),
    rec('2026-01-05T09:20:00Z', { pnl: -30, followedPlan: false }),
    rec('2026-01-05T11:00:00Z', { pnl: 10 }),
    rec('2026-01-05T12:00:00Z', { pnl: 10 }),
  ];
  const prev = [rec('2026-01-04T09:00:00Z', { pnl: 5 })];

  it('builds metrics, discipline summary, comparison and a Czech narrative', () => {
    const report = buildReport({
      type: 'daily', periodStart: '2026-01-05', periodEnd: '2026-01-05',
      trades: day, previousTrades: prev,
      disciplineDays: [evaluateDay('2026-01-05', day)],
      journal: [{ entryDate: '2026-01-05', postMarketReview: 'Dobrý den', lessons: 'Držet plán', mood: 4 }],
      psychology: null, patterns: null,
    });
    expect(report.metrics.tradeCount).toBe(4);
    expect(report.metrics.netPnl).toBe(40);
    expect(report.content.title).toBe('Denní report 2026-01-05');
    expect(report.content.discipline).toMatchObject({ tradingDays: 1, overtradingDays: 1, planViolations: 1 });
    expect(report.content.comparison).toMatchObject({ previousNetPnl: 5, netPnlChange: 35 });
    expect(report.content.journalHighlights).toHaveLength(1);
    expect(report.summary).toContain('Denní report 2026-01-05');
    expect(report.summary).toContain('čistý výsledek +40');
    expect(report.summary).toContain('Overtrading');
  });

  it('labels weekly period range and handles an empty period', () => {
    const report = buildReport({
      type: 'weekly', periodStart: '2026-01-05', periodEnd: '2026-01-11',
      trades: [], previousTrades: [], disciplineDays: [], journal: [], psychology: null, patterns: null,
    });
    expect(report.content.title).toBe('Týdenní report 2026-01-05 – 2026-01-11');
    expect(report.summary).toContain('žádné uzavřené obchody');
    expect(report.content.discipline.averageScore).toBeNull();
  });
});
