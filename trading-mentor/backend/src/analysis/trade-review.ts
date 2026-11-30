import { TradeRecord } from '../domain/types';
import { Finding } from '../discipline/discipline.engine';

export interface TradeReview {
  tradeId: string;
  outcome: 'win' | 'loss' | 'breakeven' | 'open';
  rMultiple: number | null;
  ordinalInDay: number;
  holdingMinutes: number | null;
  observations: string[];
  findings: Finding[];
}

export function reviewTrade(trade: TradeRecord, dayTrades: TradeRecord[], findings: Finding[]): TradeReview {
  const ordered = [...dayTrades].sort((a, b) => a.openedAt.getTime() - b.openedAt.getTime());
  const ordinalInDay = ordered.findIndex((t) => t.id === trade.id) + 1;
  const outcome = trade.pnl === null ? 'open' : trade.pnl > 0 ? 'win' : trade.pnl < 0 ? 'loss' : 'breakeven';
  const holdingMinutes = trade.closedAt ? Math.round((trade.closedAt.getTime() - trade.openedAt.getTime()) / 60_000) : null;
  const mine = findings.filter((f) => f.tradeId === trade.id);
  const observations: string[] = [];

  if (outcome === 'open') observations.push('Obchod je stále otevřený, výsledek zatím nelze vyhodnotit.');
  if (trade.rMultiple !== null) observations.push(`Výsledek v násobcích rizika: ${trade.rMultiple} R.`);
  else if (trade.closedAt) observations.push('Chybí plánované riziko, proto nelze spočítat R-násobek.');
  if (mine.some((f) => f.kind === 'LIMIT_EXCEEDED')) observations.push(`Tento obchod byl ${ordinalInDay}. v pořadí a překročil denní limit.`);
  if (mine.some((f) => f.kind === 'REVENGE_TRADING')) observations.push('Obchod následoval krátce po ztrátě a vykazuje znaky revenge tradingu.');
  if (!trade.followedPlan) observations.push('Obchod nebyl veden podle plánu.');
  if (trade.nearNews) observations.push('Obchod byl otevřen v blízkosti důležité zprávy.');
  if (trade.emotionBefore) observations.push(`Emoce před obchodem: ${trade.emotionBefore}.`);
  if (holdingMinutes !== null) observations.push(`Doba držení: ${holdingMinutes} min.`);
  if (observations.length === 0) observations.push('Žádná zvláštní pozorování.');

  return { tradeId: trade.id, outcome, rMultiple: trade.rMultiple, ordinalInDay, holdingMinutes, observations, findings: mine };
}
