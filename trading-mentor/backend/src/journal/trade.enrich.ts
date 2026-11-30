import { BadRequestException } from '@nestjs/common';
import { Direction } from '../domain/types';
import { round } from '../common/math';

export interface TradeInput {
  instrument: string;
  direction: Direction;
  setup?: string | null;
  openedAt: Date;
  closedAt?: Date | null;
  entryPrice: number;
  exitPrice?: number | null;
  size: number;
  fees?: number | null;
  pnl?: number | null;
  riskAmount?: number | null;
  emotionBefore?: string | null;
  emotionAfter?: string | null;
  confidence?: number | null;
  followedPlan?: boolean | null;
  tags?: string[] | null;
  notes?: string | null;
}

export interface EnrichedTrade {
  instrument: string;
  direction: Direction;
  setup: string | null;
  openedAt: Date;
  closedAt: Date | null;
  entryPrice: number;
  exitPrice: number | null;
  size: number;
  fees: number;
  pnl: number | null;
  riskAmount: number | null;
  rMultiple: number | null;
  emotionBefore: string | null;
  emotionAfter: string | null;
  confidence: number | null;
  followedPlan: boolean;
  tags: string[];
  notes: string | null;
}

const MAX_FUTURE_MS = 5 * 60_000;

function cleanText(value: string | null | undefined, max: number): string | null {
  if (value === null || value === undefined) return null;
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  return cleaned.length === 0 ? null : cleaned.slice(0, max);
}

export function calculatePnl(direction: Direction, entry: number, exit: number, size: number, fees: number): number {
  const sign = direction === 'LONG' ? 1 : -1;
  return round((exit - entry) * size * sign - fees);
}

export function enrichTrade(input: TradeInput, now = new Date()): EnrichedTrade {
  if (input.openedAt.getTime() > now.getTime() + MAX_FUTURE_MS) {
    throw new BadRequestException('Čas otevření obchodu nemůže být v budoucnosti');
  }
  const closedAt = input.closedAt ?? null;
  const exitPrice = input.exitPrice ?? null;
  if ((closedAt === null) !== (exitPrice === null)) {
    throw new BadRequestException('closedAt a exitPrice musí být zadány společně');
  }
  if (closedAt && closedAt.getTime() < input.openedAt.getTime()) {
    throw new BadRequestException('Uzavření obchodu nemůže být před otevřením');
  }
  if (closedAt && closedAt.getTime() > now.getTime() + MAX_FUTURE_MS) {
    throw new BadRequestException('Čas uzavření obchodu nemůže být v budoucnosti');
  }
  const fees = input.fees ?? 0;
  let pnl: number | null = null;
  if (closedAt && exitPrice !== null) {
    pnl = input.pnl ?? calculatePnl(input.direction, input.entryPrice, exitPrice, input.size, fees);
  } else if (input.pnl !== undefined && input.pnl !== null) {
    throw new BadRequestException('Otevřený obchod nemůže mít výsledek (pnl)');
  }
  const riskAmount = input.riskAmount ?? null;
  const rMultiple = pnl !== null && riskAmount !== null ? round(pnl / riskAmount, 3) : null;
  return {
    instrument: input.instrument.trim().toUpperCase(),
    direction: input.direction,
    setup: cleanText(input.setup, 64),
    openedAt: input.openedAt,
    closedAt,
    entryPrice: input.entryPrice,
    exitPrice,
    size: input.size,
    fees,
    pnl,
    riskAmount,
    rMultiple,
    emotionBefore: cleanText(input.emotionBefore, 32)?.toLowerCase() ?? null,
    emotionAfter: cleanText(input.emotionAfter, 32)?.toLowerCase() ?? null,
    confidence: input.confidence ?? null,
    followedPlan: input.followedPlan ?? true,
    tags: (input.tags ?? []).map((t) => cleanText(t, 32)).filter((t): t is string => t !== null).slice(0, 10),
    notes: cleanText(input.notes, 4000),
  };
}
