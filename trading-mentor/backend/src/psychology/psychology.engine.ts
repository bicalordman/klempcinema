import { TradeRecord } from '../domain/types';
import { clamp, coefficientOfVariation, mean, round, stdev } from '../common/math';
import { localParts } from '../common/time';
import { evaluateDay, REVENGE_WINDOW_MINUTES } from '../discipline/discipline.engine';

export const PROFILE_ALPHA = 0.2;
export const SHRINKAGE_SAMPLE = 10;
export const IMPULSIVE_EMOTIONS = [
  'fomo', 'impatience', 'boredom', 'anger', 'frustration', 'revenge', 'greed', 'euphoria',
  'nedočkavost', 'nuda', 'vztek', 'frustrace', 'pomsta', 'chamtivost', 'euforie',
];

export type RiskLabel = 'conservative' | 'moderate' | 'aggressive';

export interface PsychologyScores {
  discipline: number;
  patience: number;
  impulsivity: number;
  consistency: number;
  riskTolerance: number;
}

export interface PsychologySnapshot extends PsychologyScores {
  sampleSize: number;
  details: Record<string, number | null>;
}

export interface SnapshotContext {
  timezone: string;
  accountBalance: number;
  userLimit?: number;
}

export interface Trend {
  discipline: number;
  patience: number;
  impulsivity: number;
  consistency: number;
  riskTolerance: number;
  direction: Record<keyof PsychologyScores, 'improving' | 'declining' | 'stable'>;
}

export interface LongTermProfile extends PsychologyScores {
  riskLabel: RiskLabel;
  snapshotsCount: number;
  trend: Trend | null;
  insights: string[];
}

function shrink(raw: number, sampleSize: number): number {
  const w = Math.min(1, sampleSize / SHRINKAGE_SAMPLE);
  return round(clamp(50 + (raw - 50) * w), 2);
}

export function riskLabelOf(score: number): RiskLabel {
  if (score < 33) return 'conservative';
  if (score < 66) return 'moderate';
  return 'aggressive';
}

function byOpen(trades: TradeRecord[]): TradeRecord[] {
  return [...trades].sort((a, b) => a.openedAt.getTime() - b.openedAt.getTime());
}

function groupByDate(trades: TradeRecord[]): Map<string, TradeRecord[]> {
  const map = new Map<string, TradeRecord[]>();
  for (const t of trades) {
    const list = map.get(t.tradeDate) ?? [];
    list.push(t);
    map.set(t.tradeDate, list);
  }
  return map;
}

/** Trades opened within the revenge window after a losing trade closed (regardless of size/emotion). */
function quickReentryCount(day: TradeRecord[]): number {
  let count = 0;
  for (let i = 1; i < day.length; i++) {
    const prior = day.slice(0, i).filter((p) => p.closedAt && p.closedAt <= day[i].openedAt);
    const last = prior.sort((a, b) => (b.closedAt as Date).getTime() - (a.closedAt as Date).getTime())[0];
    if (last && last.pnl !== null && last.pnl < 0) {
      const gap = (day[i].openedAt.getTime() - (last.closedAt as Date).getTime()) / 60_000;
      if (gap <= REVENGE_WINDOW_MINUTES) count += 1;
    }
  }
  return count;
}

export function computeSnapshot(windowTrades: TradeRecord[], ctx: SnapshotContext): PsychologySnapshot | null {
  const trades = byOpen(windowTrades);
  const n = trades.length;
  if (n === 0) return null;
  const days = groupByDate(trades);
  const evaluations = [...days.entries()].map(([date, list]) => evaluateDay(date, list, ctx.userLimit));

  const planAdherence = trades.filter((t) => t.followedPlan).length / n;
  const limitCompliance = evaluations.filter((e) => e.limitExceededCount === 0).length / evaluations.length;
  const revengeRate = evaluations.reduce((s, e) => s + e.revengeCount, 0) / n;
  const quickRate = [...days.values()].reduce((s, d) => s + quickReentryCount(byOpen(d)), 0) / n;

  const discipline = 100 * (0.5 * planAdherence + 0.3 * limitCompliance + 0.2 * (1 - Math.min(1, revengeRate * 3)));

  const gaps: number[] = [];
  for (const d of days.values()) {
    const sorted = byOpen(d);
    for (let i = 1; i < sorted.length; i++) {
      gaps.push((sorted[i].openedAt.getTime() - sorted[i - 1].openedAt.getTime()) / 60_000);
    }
  }
  const gapScore = gaps.length === 0 ? 1 : mean(gaps.map((g) => Math.min(1, g / 30)));
  const overLoad = mean(evaluations.map((e) => Math.min(1, Math.max(0, e.tradeCount - e.limit) / e.limit)));
  const patience = 100 * (0.5 * gapScore + 0.3 * (1 - Math.min(1, quickRate * 3)) + 0.2 * (1 - overLoad));

  const withConfidence = trades.filter((t) => t.confidence !== null);
  const lowConfidenceRate =
    withConfidence.length === 0 ? 0 : withConfidence.filter((t) => (t.confidence as number) <= 2).length / withConfidence.length;
  const impulsiveEmotionRate =
    trades.filter((t) => t.emotionBefore !== null && IMPULSIVE_EMOTIONS.includes(t.emotionBefore.trim().toLowerCase())).length / n;
  const noRiskRate = trades.filter((t) => t.riskAmount === null).length / n;
  const impulsivity =
    100 * (0.3 * Math.min(1, quickRate * 3) + 0.2 * lowConfidenceRate + 0.3 * impulsiveEmotionRate + 0.2 * noRiskRate);

  const sizeScore = 1 - Math.min(1, coefficientOfVariation(trades.map((t) => t.size)));
  const hours = trades.map((t) => localParts(t.openedAt, ctx.timezone).hour);
  const hourScore = 1 - Math.min(1, stdev(hours) / 6);
  const dailyCounts = [...days.values()].map((d) => d.length);
  const countScore = 1 - Math.min(1, coefficientOfVariation(dailyCounts));
  const consistency = 100 * (0.4 * sizeScore + 0.3 * hourScore + 0.3 * countScore);

  const risks = trades
    .filter((t) => t.riskAmount !== null)
    .map((t) => ((t.riskAmount as number) / ctx.accountBalance) * 100);
  const avgRiskPct = risks.length === 0 ? null : mean(risks);
  const riskPart = avgRiskPct === null ? 50 : clamp((avgRiskPct / 3) * 100);
  let escalations = 0;
  let afterLoss = 0;
  for (const d of days.values()) {
    const sorted = byOpen(d);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      if (prev.pnl !== null && prev.pnl < 0) {
        afterLoss += 1;
        if (sorted[i].size > prev.size) escalations += 1;
      }
    }
  }
  const escalationRate = afterLoss === 0 ? 0 : escalations / afterLoss;
  const riskTolerance = clamp(0.8 * riskPart + 20 * escalationRate);

  return {
    discipline: shrink(discipline, n),
    patience: shrink(patience, n),
    impulsivity: shrink(impulsivity, n),
    consistency: shrink(consistency, n),
    riskTolerance: shrink(riskTolerance, n),
    sampleSize: n,
    details: {
      planAdherence: round(planAdherence, 3),
      limitCompliance: round(limitCompliance, 3),
      revengeRate: round(revengeRate, 3),
      quickReentryRate: round(quickRate, 3),
      avgGapMinutes: gaps.length === 0 ? null : round(mean(gaps), 1),
      lowConfidenceRate: round(lowConfidenceRate, 3),
      impulsiveEmotionRate: round(impulsiveEmotionRate, 3),
      noRiskRate: round(noRiskRate, 3),
      avgRiskPct: avgRiskPct === null ? null : round(avgRiskPct, 3),
      escalationRate: round(escalationRate, 3),
    },
  };
}

const KEYS: (keyof PsychologyScores)[] = ['discipline', 'patience', 'impulsivity', 'consistency', 'riskTolerance'];

export function foldProfile(snapshotsAsc: PsychologyScores[], alpha = PROFILE_ALPHA): PsychologyScores | null {
  if (snapshotsAsc.length === 0) return null;
  const acc: PsychologyScores = { ...snapshotsAsc[0] };
  for (const s of snapshotsAsc.slice(1)) {
    for (const k of KEYS) acc[k] = alpha * s[k] + (1 - alpha) * acc[k];
  }
  for (const k of KEYS) acc[k] = round(acc[k], 2);
  return acc;
}

export function computeTrend(snapshotsAsc: PsychologyScores[]): Trend | null {
  if (snapshotsAsc.length < 4) return null;
  const recent = snapshotsAsc.slice(-5);
  const previous = snapshotsAsc.slice(-10, -5);
  const base = previous.length > 0 ? previous : snapshotsAsc.slice(0, Math.floor(snapshotsAsc.length / 2));
  const recentSet = previous.length > 0 ? recent : snapshotsAsc.slice(Math.floor(snapshotsAsc.length / 2));
  const delta = {} as Record<keyof PsychologyScores, number>;
  const direction = {} as Trend['direction'];
  for (const k of KEYS) {
    delta[k] = round(mean(recentSet.map((s) => s[k])) - mean(base.map((s) => s[k])), 2);
    const better = k === 'impulsivity' ? -delta[k] : delta[k];
    direction[k] = k === 'riskTolerance' ? 'stable' : better > 3 ? 'improving' : better < -3 ? 'declining' : 'stable';
  }
  return { ...delta, direction };
}

export function buildInsights(scores: PsychologyScores, riskLabel: RiskLabel, snapshotsCount: number, trend: Trend | null): string[] {
  const out: string[] = [];
  if (snapshotsCount < 5) {
    out.push(`Profil vychází jen z ${snapshotsCount} obchodních dnů, takže je zatím orientační.`);
  }
  if (scores.discipline < 50) out.push(`Disciplína je nízká (${Math.round(scores.discipline)}/100): častěji porušuješ plán nebo denní limit.`);
  else if (scores.discipline >= 80) out.push(`Disciplína je silná (${Math.round(scores.discipline)}/100): plán i denní limit většinou dodržuješ.`);
  if (scores.patience < 50) out.push(`Trpělivost je nízká (${Math.round(scores.patience)}/100): obchody následují rychle po sobě nebo po ztrátě.`);
  else if (scores.patience >= 80) out.push(`Trpělivost je vysoká (${Math.round(scores.patience)}/100): mezi obchody necháváš dostatek času.`);
  if (scores.impulsivity >= 50) out.push(`Impulzivita je zvýšená (${Math.round(scores.impulsivity)}/100): v deníku se objevují impulzivní emoce, nízká jistota nebo chybí plánované riziko.`);
  else if (scores.impulsivity < 25) out.push(`Impulzivita je nízká (${Math.round(scores.impulsivity)}/100).`);
  if (scores.consistency < 50) out.push(`Konzistence je nízká (${Math.round(scores.consistency)}/100): velikost pozic, časy obchodování nebo počet obchodů za den hodně kolísají.`);
  else if (scores.consistency >= 80) out.push(`Konzistence je vysoká (${Math.round(scores.consistency)}/100).`);
  const label = { conservative: 'konzervativní', moderate: 'střední', aggressive: 'agresivní' }[riskLabel];
  out.push(`Tolerance rizika je ${label} (${Math.round(scores.riskTolerance)}/100).`);
  if (trend) {
    const names: Record<string, string> = {
      discipline: 'disciplína', patience: 'trpělivost', impulsivity: 'impulzivita', consistency: 'konzistence',
    };
    for (const k of ['discipline', 'patience', 'impulsivity', 'consistency'] as const) {
      if (trend.direction[k] === 'improving') out.push(`Trend: ${names[k]} se v poslední době zlepšuje.`);
      if (trend.direction[k] === 'declining') out.push(`Trend: ${names[k]} se v poslední době zhoršuje.`);
    }
  }
  return out;
}

export function buildProfile(snapshotsAsc: PsychologyScores[]): LongTermProfile | null {
  const scores = foldProfile(snapshotsAsc);
  if (!scores) return null;
  const riskLabel = riskLabelOf(scores.riskTolerance);
  const trend = computeTrend(snapshotsAsc);
  return {
    ...scores,
    riskLabel,
    snapshotsCount: snapshotsAsc.length,
    trend,
    insights: buildInsights(scores, riskLabel, snapshotsAsc.length, trend),
  };
}
