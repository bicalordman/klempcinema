import { TradeRecord } from '../domain/types';
import { mean, round, sum } from '../common/math';

export interface PerformanceMetrics {
  tradeCount: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRate: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  avgWin: number;
  avgLoss: number;
  expectancy: number;
  avgR: number | null;
  maxDrawdown: number;
  bestTrade: number | null;
  worstTrade: number | null;
}

export interface EquityPoint {
  closedAt: string;
  tradeDate: string;
  pnl: number;
  cumulative: number;
}

export interface Breakdown {
  key: string;
  trades: number;
  netPnl: number;
  winRate: number;
  expectancy: number;
  avgR: number | null;
}

export type ClosedTrade = TradeRecord & { closedAt: Date; pnl: number };

export function closedTrades(trades: TradeRecord[]): ClosedTrade[] {
  return trades
    .filter((t): t is ClosedTrade => t.closedAt !== null && t.pnl !== null)
    .sort((a, b) => a.closedAt.getTime() - b.closedAt.getTime());
}

export function computeMetrics(trades: TradeRecord[]): PerformanceMetrics {
  const closed = closedTrades(trades);
  const pnls = closed.map((t) => t.pnl);
  const winsArr = pnls.filter((p) => p > 0);
  const lossArr = pnls.filter((p) => p < 0);
  const grossProfit = sum(winsArr);
  const grossLoss = Math.abs(sum(lossArr));
  const rs = closed.map((t) => t.rMultiple).filter((r): r is number => r !== null);

  let peak = 0;
  let cumulative = 0;
  let maxDrawdown = 0;
  for (const p of pnls) {
    cumulative += p;
    peak = Math.max(peak, cumulative);
    maxDrawdown = Math.max(maxDrawdown, peak - cumulative);
  }

  const count = closed.length;
  return {
    tradeCount: count,
    wins: winsArr.length,
    losses: lossArr.length,
    breakeven: count - winsArr.length - lossArr.length,
    winRate: count === 0 ? 0 : round((winsArr.length / count) * 100, 1),
    netPnl: round(sum(pnls)),
    grossProfit: round(grossProfit),
    grossLoss: round(grossLoss),
    profitFactor: grossLoss === 0 ? null : round(grossProfit / grossLoss),
    avgWin: round(mean(winsArr)),
    avgLoss: round(mean(lossArr)),
    expectancy: round(mean(pnls)),
    avgR: rs.length === 0 ? null : round(mean(rs), 3),
    maxDrawdown: round(maxDrawdown),
    bestTrade: count === 0 ? null : Math.max(...pnls),
    worstTrade: count === 0 ? null : Math.min(...pnls),
  };
}

export function equityCurve(trades: TradeRecord[]): EquityPoint[] {
  let cumulative = 0;
  return closedTrades(trades).map((t) => {
    cumulative = round(cumulative + t.pnl);
    return { closedAt: t.closedAt.toISOString(), tradeDate: t.tradeDate, pnl: t.pnl, cumulative };
  });
}

export function breakdownBy(trades: TradeRecord[], keyFn: (t: TradeRecord) => string): Breakdown[] {
  const groups = new Map<string, TradeRecord[]>();
  for (const t of closedTrades(trades)) {
    const key = keyFn(t);
    const list = groups.get(key) ?? [];
    list.push(t);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const m = computeMetrics(list);
      return { key, trades: m.tradeCount, netPnl: m.netPnl, winRate: m.winRate, expectancy: m.expectancy, avgR: m.avgR };
    })
    .sort((a, b) => b.netPnl - a.netPnl);
}

export function dailyPnl(trades: TradeRecord[]): { tradeDate: string; pnl: number; trades: number }[] {
  const map = new Map<string, { pnl: number; trades: number }>();
  for (const t of closedTrades(trades)) {
    const cur = map.get(t.tradeDate) ?? { pnl: 0, trades: 0 };
    cur.pnl = round(cur.pnl + t.pnl);
    cur.trades += 1;
    map.set(t.tradeDate, cur);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([tradeDate, v]) => ({ tradeDate, ...v }));
}
