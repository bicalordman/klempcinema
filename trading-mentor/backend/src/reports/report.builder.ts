import { TradeRecord } from '../domain/types';
import { round } from '../common/math';
import { PerformanceMetrics, breakdownBy, computeMetrics, dailyPnl } from '../analysis/metrics';
import { DayEvaluation } from '../discipline/discipline.engine';
import { LongTermProfile } from '../psychology/psychology.engine';
import { DiscoveredPatterns } from '../patterns/pattern.engine';
import { addDays, monthRange, weekRange } from '../common/time';

export type PeriodType = 'daily' | 'weekly' | 'monthly';

export interface JournalNote {
  entryDate: string;
  postMarketReview: string | null;
  lessons: string | null;
  mood: number | null;
}

export interface ReportInput {
  type: PeriodType;
  periodStart: string;
  periodEnd: string;
  trades: TradeRecord[];
  previousTrades: TradeRecord[];
  disciplineDays: DayEvaluation[];
  journal: JournalNote[];
  psychology: LongTermProfile | null;
  patterns: DiscoveredPatterns | null;
}

export interface ReportContent {
  title: string;
  period: { type: PeriodType; start: string; end: string };
  performance: PerformanceMetrics;
  comparison: { previousNetPnl: number; netPnlChange: number; previousTradeCount: number } | null;
  dailyPnl: { tradeDate: string; pnl: number; trades: number }[];
  bySetup: ReturnType<typeof breakdownBy>;
  discipline: {
    tradingDays: number;
    limitReachedDays: number;
    overtradingDays: number;
    revengeTrades: number;
    planViolations: number;
    averageScore: number | null;
  };
  psychology: {
    discipline: number;
    patience: number;
    impulsivity: number;
    consistency: number;
    riskTolerance: number;
    riskLabel: string;
    snapshotsCount: number;
  } | null;
  patterns: { bestHours: string[]; worstHours: string[]; bestSetups: string[]; worstSetups: string[]; newsVerdict: string; tradeCountVerdict: string } | null;
  journalHighlights: { date: string; lessons: string | null; review: string | null; mood: number | null }[];
  highlights: string[];
}

export interface BuiltReport {
  metrics: PerformanceMetrics;
  content: ReportContent;
  summary: string;
}

export function periodFor(type: PeriodType, anchor: string): { start: string; end: string } {
  if (type === 'daily') return { start: anchor, end: anchor };
  if (type === 'weekly') return weekRange(anchor);
  return monthRange(anchor);
}

export function previousPeriod(type: PeriodType, start: string): { start: string; end: string } {
  if (type === 'daily') return { start: addDays(start, -1), end: addDays(start, -1) };
  if (type === 'weekly') return { start: addDays(start, -7), end: addDays(start, -1) };
  return monthRange(addDays(start, -1));
}

const TITLES: Record<PeriodType, string> = { daily: 'Denní report', weekly: 'Týdenní report', monthly: 'Měsíční report' };

function money(v: number): string {
  return `${v > 0 ? '+' : ''}${round(v)}`;
}

export function buildReport(input: ReportInput): BuiltReport {
  const metrics = computeMetrics(input.trades);
  const prevMetrics = computeMetrics(input.previousTrades);
  const days = input.disciplineDays;
  const scores = days.map((d) => d.score);

  const discipline = {
    tradingDays: days.length,
    limitReachedDays: days.filter((d) => d.limitReached).length,
    overtradingDays: days.filter((d) => d.overtrading).length,
    revengeTrades: days.reduce((s, d) => s + d.revengeCount, 0),
    planViolations: days.reduce((s, d) => s + d.planViolations, 0),
    averageScore: scores.length === 0 ? null : round(scores.reduce((a, b) => a + b, 0) / scores.length, 1),
  };

  const p = input.patterns;
  const patterns = p
    ? {
        bestHours: p.hours.best.map((b) => `${b.label} (průměr ${b.expectancy}, ${b.trades} obchodů)`),
        worstHours: p.hours.worst.map((b) => `${b.label} (průměr ${b.expectancy}, ${b.trades} obchodů)`),
        bestSetups: p.setups.best.map((b) => `${b.label} (průměr ${b.expectancy}, ${b.trades} obchodů)`),
        worstSetups: p.setups.worst.map((b) => `${b.label} (průměr ${b.expectancy}, ${b.trades} obchodů)`),
        newsVerdict: p.newsImpact.verdict,
        tradeCountVerdict: p.tradeCountImpact.verdict,
      }
    : null;

  const psy = input.psychology
    ? {
        discipline: input.psychology.discipline,
        patience: input.psychology.patience,
        impulsivity: input.psychology.impulsivity,
        consistency: input.psychology.consistency,
        riskTolerance: input.psychology.riskTolerance,
        riskLabel: input.psychology.riskLabel,
        snapshotsCount: input.psychology.snapshotsCount,
      }
    : null;

  const highlights: string[] = [];
  if (metrics.tradeCount === 0) {
    highlights.push('V tomto období nejsou žádné uzavřené obchody.');
  } else {
    highlights.push(
      `Uzavřeno ${metrics.tradeCount} obchodů, úspěšnost ${metrics.winRate} %, čistý výsledek ${money(metrics.netPnl)}.`,
    );
    if (metrics.profitFactor !== null) highlights.push(`Profit factor ${metrics.profitFactor}, očekávaná hodnota na obchod ${money(metrics.expectancy)}.`);
    if (metrics.maxDrawdown > 0) highlights.push(`Maximální pokles kapitálu v období: ${metrics.maxDrawdown}.`);
  }
  if (discipline.limitReachedDays > 0) highlights.push(`Denní limit byl dosažen ve dnech: ${discipline.limitReachedDays}.`);
  if (discipline.overtradingDays > 0) highlights.push(`Overtrading (nad limit) se objevil ve dnech: ${discipline.overtradingDays}.`);
  if (discipline.revengeTrades > 0) highlights.push(`Odhalené revenge obchody: ${discipline.revengeTrades}.`);
  if (discipline.planViolations > 0) highlights.push(`Obchody mimo plán: ${discipline.planViolations}.`);
  if (discipline.tradingDays > 0 && discipline.overtradingDays === 0 && discipline.revengeTrades === 0 && discipline.planViolations === 0) {
    highlights.push('Disciplína bez porušení: limit, plán i revenge pravidla dodržena.');
  }

  const comparison =
    input.type === 'daily' && prevMetrics.tradeCount === 0
      ? null
      : {
          previousNetPnl: prevMetrics.netPnl,
          netPnlChange: round(metrics.netPnl - prevMetrics.netPnl),
          previousTradeCount: prevMetrics.tradeCount,
        };
  if (comparison && prevMetrics.tradeCount > 0) {
    highlights.push(`Oproti předchozímu období se čistý výsledek změnil o ${money(comparison.netPnlChange)}.`);
  }

  const content: ReportContent = {
    title: `${TITLES[input.type]} ${input.periodStart}${input.periodEnd !== input.periodStart ? ` – ${input.periodEnd}` : ''}`,
    period: { type: input.type, start: input.periodStart, end: input.periodEnd },
    performance: metrics,
    comparison,
    dailyPnl: dailyPnl(input.trades),
    bySetup: breakdownBy(input.trades, (t) => t.setup?.trim() || 'bez setupu'),
    discipline,
    psychology: psy,
    patterns,
    journalHighlights: input.journal
      .filter((j) => j.lessons || j.postMarketReview)
      .map((j) => ({ date: j.entryDate, lessons: j.lessons, review: j.postMarketReview, mood: j.mood })),
    highlights,
  };

  const parts = [content.title + '.', ...highlights];
  if (psy) {
    parts.push(
      `Psychologický profil: disciplína ${Math.round(psy.discipline)}, trpělivost ${Math.round(psy.patience)}, impulzivita ${Math.round(psy.impulsivity)}, konzistence ${Math.round(psy.consistency)}.`,
    );
  }
  if (patterns && patterns.bestHours.length > 0) parts.push(`Nejlepší hodina: ${patterns.bestHours[0]}.`);
  if (patterns && patterns.worstHours.length > 0) parts.push(`Nejslabší hodina: ${patterns.worstHours[0]}.`);

  return { metrics, content, summary: parts.join(' ') };
}
