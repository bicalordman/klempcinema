import { breakdownBy, closedTrades, computeMetrics, dailyPnl, equityCurve } from '../../src/analysis/metrics';
import { rec } from '../helpers/records';

describe('analysis metrics', () => {
  const trades = [
    rec('2026-01-05T09:00:00Z', { pnl: 100, rMultiple: 1 }),
    rec('2026-01-05T10:00:00Z', { pnl: -50, rMultiple: -0.5 }),
    rec('2026-01-05T11:00:00Z', { pnl: -30, rMultiple: -0.3, setup: 'Reversal' }),
    rec('2026-01-06T09:00:00Z', { pnl: 60, rMultiple: 0.6, setup: 'Reversal' }),
    rec('2026-01-06T10:00:00Z', { closedAt: null, pnl: null, exitPrice: null, rMultiple: null }),
  ];

  it('computes win rate, net pnl, profit factor and expectancy on closed trades only', () => {
    const m = computeMetrics(trades);
    expect(m.tradeCount).toBe(4);
    expect(m.wins).toBe(2);
    expect(m.losses).toBe(2);
    expect(m.winRate).toBe(50);
    expect(m.netPnl).toBe(80);
    expect(m.grossProfit).toBe(160);
    expect(m.grossLoss).toBe(80);
    expect(m.profitFactor).toBe(2);
    expect(m.expectancy).toBe(20);
    expect(m.avgWin).toBe(80);
    expect(m.avgLoss).toBe(-40);
    expect(m.bestTrade).toBe(100);
    expect(m.worstTrade).toBe(-50);
    expect(m.avgR).toBe(0.2);
  });

  it('computes max drawdown on the cumulative curve', () => {
    // cumulative: 100, 50, 20, 80 -> peak 100, trough 20 => drawdown 80
    expect(computeMetrics(trades).maxDrawdown).toBe(80);
  });

  it('returns null profit factor without losses and zeros for no trades', () => {
    expect(computeMetrics([rec('2026-01-05T09:00:00Z')]).profitFactor).toBeNull();
    const empty = computeMetrics([]);
    expect(empty.tradeCount).toBe(0);
    expect(empty.winRate).toBe(0);
    expect(empty.bestTrade).toBeNull();
  });

  it('builds the equity curve in close order', () => {
    expect(equityCurve(trades).map((p) => p.cumulative)).toEqual([100, 50, 20, 80]);
    expect(closedTrades(trades)).toHaveLength(4);
  });

  it('breaks down by key and aggregates daily pnl', () => {
    const bySetup = breakdownBy(trades, (t) => t.setup ?? 'none');
    expect(bySetup.find((b) => b.key === 'Breakout')).toMatchObject({ trades: 2, netPnl: 50 });
    expect(bySetup.find((b) => b.key === 'Reversal')).toMatchObject({ trades: 2, netPnl: 30 });
    expect(dailyPnl(trades)).toEqual([
      { tradeDate: '2026-01-05', pnl: 20, trades: 3 },
      { tradeDate: '2026-01-06', pnl: 60, trades: 1 },
    ]);
  });
});
