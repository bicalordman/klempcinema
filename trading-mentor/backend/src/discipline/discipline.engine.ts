import { TradeRecord } from '../domain/types';

export const MAX_TRADES_PER_DAY = 3;
export const LIMIT_MESSAGE = 'Dnešní limit dosažen.';
export const REVENGE_WINDOW_MINUTES = 15;
export const NEGATIVE_EMOTIONS = ['anger', 'frustration', 'revenge', 'fomo', 'vztek', 'frustrace', 'pomsta'];

export type FindingKind = 'LIMIT_EXCEEDED' | 'OVERTRADING' | 'REVENGE_TRADING' | 'PLAN_VIOLATION';

export interface Finding {
  kind: FindingKind;
  tradeId: string | null;
  severity: 1 | 2 | 3;
  details: Record<string, unknown>;
}

export interface DayStatus {
  tradeCount: number;
  limit: number;
  remaining: number;
  limitReached: boolean;
  message: string | null;
}

export interface DayEvaluation extends DayStatus {
  tradeDate: string;
  overtrading: boolean;
  revengeCount: number;
  planViolations: number;
  limitExceededCount: number;
  findings: Finding[];
  score: number;
  /** trade ids (by chronological order) that exceed the limit */
  overLimitTradeIds: string[];
}

export function effectiveLimit(userLimit: number | undefined): number {
  if (userLimit === undefined || !Number.isInteger(userLimit) || userLimit < 1) return MAX_TRADES_PER_DAY;
  return Math.min(userLimit, MAX_TRADES_PER_DAY);
}

export function dayStatus(tradeCount: number, userLimit?: number): DayStatus {
  const limit = effectiveLimit(userLimit);
  const limitReached = tradeCount >= limit;
  return {
    tradeCount,
    limit,
    remaining: Math.max(0, limit - tradeCount),
    limitReached,
    message: limitReached ? LIMIT_MESSAGE : null,
  };
}

export function isNegativeEmotion(emotion: string | null): boolean {
  return emotion !== null && NEGATIVE_EMOTIONS.includes(emotion.trim().toLowerCase());
}

/**
 * A trade is a revenge-trade candidate when it opens within REVENGE_WINDOW_MINUTES after the most recently
 * closed losing trade and the trader did not reduce size, or entered with a negative/impulsive emotion.
 */
export function isRevengeTrade(trade: TradeRecord, earlier: TradeRecord[]): TradeRecord | null {
  let previous: TradeRecord | null = null;
  for (const e of earlier) {
    if (e.id === trade.id || e.closedAt === null) continue;
    if (e.closedAt.getTime() > trade.openedAt.getTime()) continue;
    if (previous === null || e.closedAt.getTime() > (previous.closedAt as Date).getTime()) previous = e;
  }
  if (!previous || previous.pnl === null || previous.pnl >= 0) return null;
  const gapMinutes = (trade.openedAt.getTime() - (previous.closedAt as Date).getTime()) / 60_000;
  if (gapMinutes > REVENGE_WINDOW_MINUTES) return null;
  if (trade.size >= previous.size || isNegativeEmotion(trade.emotionBefore)) return previous;
  return null;
}

export function evaluateDay(tradeDate: string, dayTrades: TradeRecord[], userLimit?: number): DayEvaluation {
  const trades = [...dayTrades].sort((a, b) => a.openedAt.getTime() - b.openedAt.getTime());
  const status = dayStatus(trades.length, userLimit);
  const findings: Finding[] = [];
  const overLimitTradeIds: string[] = [];
  let revengeCount = 0;
  let planViolations = 0;

  trades.forEach((trade, index) => {
    const ordinal = index + 1;
    if (ordinal > status.limit) {
      overLimitTradeIds.push(trade.id);
      findings.push({
        kind: 'LIMIT_EXCEEDED',
        tradeId: trade.id,
        severity: 3,
        details: { ordinal, limit: status.limit },
      });
    }
    const revengeOf = isRevengeTrade(trade, trades.slice(0, index));
    if (revengeOf) {
      revengeCount += 1;
      findings.push({
        kind: 'REVENGE_TRADING',
        tradeId: trade.id,
        severity: 3,
        details: {
          afterTradeId: revengeOf.id,
          gapMinutes: Math.round(
            (trade.openedAt.getTime() - (revengeOf.closedAt as Date).getTime()) / 60_000,
          ),
          sizeIncreased: trade.size >= revengeOf.size,
          emotion: trade.emotionBefore,
        },
      });
    }
    if (!trade.followedPlan) {
      planViolations += 1;
      findings.push({ kind: 'PLAN_VIOLATION', tradeId: trade.id, severity: 2, details: { ordinal } });
    }
  });

  const overtrading = trades.length > status.limit;
  if (overtrading) {
    findings.push({
      kind: 'OVERTRADING',
      tradeId: null,
      severity: 2,
      details: { tradeCount: trades.length, limit: status.limit },
    });
  }

  const limitExceededCount = overLimitTradeIds.length;
  const score = Math.max(0, 100 - 30 * limitExceededCount - 20 * revengeCount - 15 * planViolations);

  return {
    ...status,
    tradeDate,
    overtrading,
    revengeCount,
    planViolations,
    limitExceededCount,
    findings,
    score,
    overLimitTradeIds,
  };
}
