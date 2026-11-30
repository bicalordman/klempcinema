import { Confidence, MarketEventRecord, TradeRecord } from '../domain/types';
import { round } from '../common/math';
import { localParts } from '../common/time';
import { Breakdown, closedTrades, breakdownBy, computeMetrics } from '../analysis/metrics';

export const MIN_BUCKET_SAMPLE = 3;
export const NEWS_WINDOW_MINUTES = 30;

export interface PatternBucket extends Breakdown {
  label: string;
  confidence: Confidence;
}

export interface RankedPattern {
  best: PatternBucket[];
  worst: PatternBucket[];
  all: PatternBucket[];
  sampleSize: number;
}

export interface NewsImpact {
  nearNews: PatternBucket | null;
  otherTrades: PatternBucket | null;
  expectancyDelta: number | null;
  sampleSize: number;
  verdict: string;
}

export interface TradeCountImpact {
  buckets: PatternBucket[];
  sampleSize: number;
  verdict: string;
}

export interface DiscoveredPatterns {
  hours: RankedPattern;
  weekdays: RankedPattern;
  setups: RankedPattern;
  newsImpact: NewsImpact;
  tradeCountImpact: TradeCountImpact;
  sampleSize: number;
}

const WEEKDAY_LABELS = ['', 'Pondělí', 'Úterý', 'Středa', 'Čtvrtek', 'Pátek', 'Sobota', 'Neděle'];

export function confidenceOf(n: number): Confidence {
  return n < 10 ? 'low' : n < 30 ? 'medium' : 'high';
}

function toBucket(b: Breakdown, label: string): PatternBucket {
  return { ...b, label, confidence: confidenceOf(b.trades) };
}

function rank(buckets: PatternBucket[], sampleSize: number): RankedPattern {
  const eligible = buckets.filter((b) => b.trades >= MIN_BUCKET_SAMPLE);
  const sorted = [...eligible].sort((a, b) => b.expectancy - a.expectancy || b.netPnl - a.netPnl);
  if (sorted.length === 0) return { best: [], worst: [], all: buckets, sampleSize };
  if (sorted.length === 1) return { best: sorted, worst: [], all: buckets, sampleSize };
  const k = Math.min(3, Math.floor(sorted.length / 2));
  return { best: sorted.slice(0, k), worst: sorted.slice(-k).reverse(), all: buckets, sampleSize };
}

function ranked(trades: TradeRecord[], keyFn: (t: TradeRecord) => string, labelFn: (key: string) => string, order?: (a: PatternBucket, b: PatternBucket) => number): RankedPattern {
  const closed = closedTrades(trades);
  let buckets = breakdownBy(closed, keyFn).map((b) => toBucket(b, labelFn(b.key)));
  const result = rank(buckets, closed.length);
  if (order) buckets = [...buckets].sort(order);
  return { ...result, all: buckets };
}

export function isNearNews(trade: TradeRecord, events: MarketEventRecord[]): boolean {
  if (trade.nearNews) return true;
  const t = trade.openedAt.getTime();
  return events.some(
    (e) => e.impact === 'high' && Math.abs(e.eventTime.getTime() - t) <= NEWS_WINDOW_MINUTES * 60_000,
  );
}

export function discoverPatterns(trades: TradeRecord[], events: MarketEventRecord[], timezone: string): DiscoveredPatterns {
  const closed = closedTrades(trades);

  const hours = ranked(
    closed,
    (t) => String(localParts(t.openedAt, timezone).hour).padStart(2, '0'),
    (k) => `${k}:00–${k}:59`,
    (a, b) => a.key.localeCompare(b.key),
  );
  const weekdays = ranked(
    closed,
    (t) => String(localParts(t.openedAt, timezone).weekday),
    (k) => WEEKDAY_LABELS[Number(k)],
    (a, b) => Number(a.key) - Number(b.key),
  );
  const setups = ranked(closed, (t) => t.setup?.trim() || 'bez setupu', (k) => k);

  const near = closed.filter((t) => isNearNews(t, events));
  const other = closed.filter((t) => !isNearNews(t, events));
  const nearBucket = near.length > 0 ? toBucket({ key: 'near_news', ...summary(near) }, 'Obchody kolem zpráv') : null;
  const otherBucket = other.length > 0 ? toBucket({ key: 'other', ...summary(other) }, 'Ostatní obchody') : null;
  let delta: number | null = null;
  let newsVerdict = 'Zatím není dost dat pro srovnání obchodů kolem zpráv.';
  if (nearBucket && otherBucket && nearBucket.trades >= MIN_BUCKET_SAMPLE && otherBucket.trades >= MIN_BUCKET_SAMPLE) {
    delta = round(nearBucket.expectancy - otherBucket.expectancy);
    newsVerdict =
      delta < 0
        ? `Obchody kolem důležitých zpráv mají o ${Math.abs(delta)} nižší průměrný výsledek než ostatní.`
        : delta > 0
          ? `Obchody kolem důležitých zpráv mají o ${delta} vyšší průměrný výsledek než ostatní.`
          : 'Obchody kolem zpráv mají stejný průměrný výsledek jako ostatní.';
  }

  const ordinalBuckets = tradeCountBuckets(closed);
  const eligible = ordinalBuckets.filter((b) => b.trades >= MIN_BUCKET_SAMPLE);
  let countVerdict = 'Zatím není dost dat pro vyhodnocení vlivu počtu obchodů za den.';
  if (eligible.length >= 2) {
    const bestB = [...eligible].sort((a, b) => b.expectancy - a.expectancy)[0];
    const worstB = [...eligible].sort((a, b) => a.expectancy - b.expectancy)[0];
    countVerdict = `Nejlépe ti vychází ${bestB.label.toLowerCase()} (průměr ${bestB.expectancy}), nejhůře ${worstB.label.toLowerCase()} (průměr ${worstB.expectancy}).`;
  }

  return {
    hours,
    weekdays,
    setups,
    newsImpact: {
      nearNews: nearBucket,
      otherTrades: otherBucket,
      expectancyDelta: delta,
      sampleSize: closed.length,
      verdict: newsVerdict,
    },
    tradeCountImpact: { buckets: ordinalBuckets, sampleSize: closed.length, verdict: countVerdict },
    sampleSize: closed.length,
  };
}

function summary(trades: TradeRecord[]): Omit<Breakdown, 'key'> {
  const m = computeMetrics(trades);
  return { trades: m.tradeCount, netPnl: m.netPnl, winRate: m.winRate, expectancy: m.expectancy, avgR: m.avgR };
}

function tradeCountBuckets(closed: TradeRecord[]): PatternBucket[] {
  const byDate = new Map<string, TradeRecord[]>();
  for (const t of closed) {
    const list = byDate.get(t.tradeDate) ?? [];
    list.push(t);
    byDate.set(t.tradeDate, list);
  }
  const groups: Record<string, TradeRecord[]> = { '1': [], '2': [], '3': [], '4+': [] };
  for (const list of byDate.values()) {
    list.sort((a, b) => a.openedAt.getTime() - b.openedAt.getTime());
    list.forEach((t, i) => groups[i >= 3 ? '4+' : String(i + 1)].push(t));
  }
  const labels: Record<string, string> = { '1': '1. obchod dne', '2': '2. obchod dne', '3': '3. obchod dne', '4+': '4. a další obchod dne' };
  return Object.entries(groups)
    .filter(([, list]) => list.length > 0)
    .map(([key, list]) => toBucket({ key, ...summary(list) }, labels[key]));
}
