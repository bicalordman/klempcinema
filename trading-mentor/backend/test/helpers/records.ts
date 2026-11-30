import { TradeRecord } from '../../src/domain/types';

let seq = 0;

export function rec(openedAtIso: string, o: Partial<TradeRecord> = {}): TradeRecord {
  const openedAt = new Date(openedAtIso);
  const closedAt = o.closedAt === undefined ? new Date(openedAt.getTime() + 10 * 60_000) : o.closedAt;
  return {
    id: `t${++seq}`,
    instrument: 'EURUSD',
    direction: 'LONG',
    setup: 'Breakout',
    openedAt,
    closedAt,
    entryPrice: 1.1,
    exitPrice: closedAt ? 1.102 : null,
    size: 1,
    fees: 0,
    pnl: closedAt ? 20 : null,
    riskAmount: 10,
    rMultiple: closedAt ? 2 : null,
    emotionBefore: 'calm',
    emotionAfter: null,
    confidence: 4,
    followedPlan: true,
    nearNews: false,
    overLimit: false,
    tags: [],
    notes: null,
    source: 'manual',
    externalId: null,
    tradeDate: openedAtIso.slice(0, 10),
    ...o,
  };
}
