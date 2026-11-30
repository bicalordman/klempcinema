import { MarketEventRecord, TradeRecord } from '../domain/types';
import { DayEvaluation } from '../discipline/discipline.engine';
import { LongTermProfile } from '../psychology/psychology.engine';
import { RagDocument } from './rag.service';
import type { JournalEntryRecord } from '../journal/journal.service';
import type { StoredReport } from '../reports/reports.service';

const KIND_LABELS: Record<MarketEventRecord['kind'], string> = {
  economic: 'Ekonomická událost',
  news: 'Zpráva',
  tradingview: 'TradingView alert',
};

export function tradeDocument(userId: string, t: TradeRecord): RagDocument {
  const parts: string[] = [`Obchod ${t.tradeDate}: ${t.instrument} ${t.direction}${t.setup ? `, setup ${t.setup}` : ''}.`];
  if (t.closedAt && t.pnl !== null) {
    parts.push(`Výsledek ${t.pnl > 0 ? '+' : ''}${t.pnl}${t.rMultiple !== null ? ` (${t.rMultiple} R)` : ''}, ${t.pnl > 0 ? 'zisk' : t.pnl < 0 ? 'ztráta' : 'nulový výsledek'}.`);
  } else {
    parts.push('Obchod je otevřený, zatím bez výsledku.');
  }
  if (t.emotionBefore) parts.push(`Emoce před obchodem: ${t.emotionBefore}.`);
  if (t.emotionAfter) parts.push(`Emoce po obchodu: ${t.emotionAfter}.`);
  if (t.confidence !== null) parts.push(`Jistota ${t.confidence} z 5.`);
  parts.push(t.followedPlan ? 'Plán dodržen.' : 'Plán nedodržen.');
  if (t.nearNews) parts.push('Obchod v blízkosti důležité zprávy.');
  if (t.overLimit) parts.push('Obchod nad denní limit.');
  if (t.tags.length > 0) parts.push(`Štítky: ${t.tags.join(', ')}.`);
  if (t.notes) parts.push(`Poznámky: ${t.notes}`);
  return { userId, kind: 'journal', sourceId: `trade:${t.id}`, date: t.tradeDate, text: parts.join(' ') };
}

export function journalEntryDocument(userId: string, e: JournalEntryRecord): RagDocument {
  const parts: string[] = [`Deník ${e.entryDate}.`];
  if (e.preMarketPlan) parts.push(`Plán před seancí: ${e.preMarketPlan}`);
  if (e.postMarketReview) parts.push(`Zhodnocení po seanci: ${e.postMarketReview}`);
  if (e.mood !== null) parts.push(`Nálada ${e.mood} z 5.`);
  if (e.lessons) parts.push(`Ponaučení: ${e.lessons}`);
  const onlyHeader = parts.length === 1;
  return { userId, kind: 'journal', sourceId: `entry:${e.entryDate}`, date: e.entryDate, text: onlyHeader ? '' : parts.join(' ') };
}

export function reportDocument(userId: string, r: StoredReport): RagDocument {
  const content = r.content as { highlights?: string[]; patterns?: { bestHours: string[]; worstHours: string[]; bestSetups: string[]; worstSetups: string[]; newsVerdict: string; tradeCountVerdict: string } | null };
  const parts = [r.summary];
  const p = content.patterns;
  if (p) {
    if (p.bestSetups.length) parts.push(`Nejlepší setupy: ${p.bestSetups.join('; ')}.`);
    if (p.worstSetups.length) parts.push(`Nejslabší setupy: ${p.worstSetups.join('; ')}.`);
    parts.push(p.newsVerdict, p.tradeCountVerdict);
  }
  return { userId, kind: 'report', sourceId: `report:${r.id}`, date: r.periodEnd, text: parts.join(' ') };
}

export function psychologyDocument(userId: string, p: LongTermProfile & { updatedAt?: string }, date: string): RagDocument {
  const text = [
    `Psychologický profil: disciplína ${Math.round(p.discipline)}, trpělivost ${Math.round(p.patience)}, impulzivita ${Math.round(p.impulsivity)}, konzistence ${Math.round(p.consistency)}, tolerance rizika ${Math.round(p.riskTolerance)} (${p.riskLabel}).`,
    ...p.insights,
  ].join(' ');
  return { userId, kind: 'psychology', sourceId: 'profile', date, text };
}

export function marketEventDocument(userId: string, e: MarketEventRecord): RagDocument {
  const text = [
    `${KIND_LABELS[e.kind]}: ${e.title}.`,
    `Dopad: ${e.impact}.`,
    e.currency ? `Měna: ${e.currency}.` : '',
    `Čas: ${e.eventTime.toISOString()}.`,
    e.body ?? '',
  ].filter(Boolean).join(' ');
  return { userId, kind: 'market_context', sourceId: `event:${e.id}`, date: e.eventTime.toISOString().slice(0, 10), text };
}

export function disciplineSummaryDocument(userId: string, d: DayEvaluation): RagDocument {
  const parts = [
    `Disciplína ${d.tradeDate}: ${d.tradeCount} obchodů při limitu ${d.limit}, skóre ${d.score} ze 100.`,
  ];
  if (d.limitReached) parts.push('Dnešní limit dosažen.');
  if (d.overtrading) parts.push(`Overtrading: ${d.limitExceededCount} obchodů nad limit.`);
  if (d.revengeCount > 0) parts.push(`Revenge obchody: ${d.revengeCount}.`);
  if (d.planViolations > 0) parts.push(`Obchody mimo plán: ${d.planViolations}.`);
  return { userId, kind: 'summary', sourceId: `discipline:${d.tradeDate}`, date: d.tradeDate, text: parts.join(' ') };
}

export function briefingDocument(userId: string, date: string, text: string): RagDocument {
  return { userId, kind: 'summary', sourceId: `briefing:${date}`, date, text };
}
