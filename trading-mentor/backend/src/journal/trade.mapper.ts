import { MarketEventRecord, TradeRecord } from '../domain/types';

type Row = Record<string, unknown>;

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const isoDay = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

export function mapTrade(r: Row): TradeRecord {
  return {
    id: r.id as string,
    instrument: r.instrument as string,
    direction: r.direction as TradeRecord['direction'],
    setup: (r.setup as string | null) ?? null,
    openedAt: r.opened_at as Date,
    closedAt: (r.closed_at as Date | null) ?? null,
    entryPrice: Number(r.entry_price),
    exitPrice: num(r.exit_price),
    size: Number(r.size),
    fees: Number(r.fees),
    pnl: num(r.pnl),
    riskAmount: num(r.risk_amount),
    rMultiple: num(r.r_multiple),
    emotionBefore: (r.emotion_before as string | null) ?? null,
    emotionAfter: (r.emotion_after as string | null) ?? null,
    confidence: num(r.confidence),
    followedPlan: r.followed_plan as boolean,
    nearNews: r.near_news as boolean,
    overLimit: r.over_limit as boolean,
    tags: (r.tags as string[]) ?? [],
    notes: (r.notes as string | null) ?? null,
    source: r.source as string,
    externalId: (r.external_id as string | null) ?? null,
    tradeDate: isoDay(r.trade_date),
  };
}

export function mapEvent(r: Row): MarketEventRecord {
  return {
    id: r.id as string,
    kind: r.kind as MarketEventRecord['kind'],
    title: r.title as string,
    impact: r.impact as MarketEventRecord['impact'],
    eventTime: r.event_time as Date,
    currency: (r.currency as string | null) ?? null,
    source: r.source as string,
    externalId: (r.external_id as string | null) ?? null,
    body: (r.body as string | null) ?? null,
  };
}

export function tradeToJson(t: TradeRecord) {
  return {
    ...t,
    openedAt: t.openedAt.toISOString(),
    closedAt: t.closedAt ? t.closedAt.toISOString() : null,
    status: t.closedAt ? 'closed' : 'open',
  };
}
