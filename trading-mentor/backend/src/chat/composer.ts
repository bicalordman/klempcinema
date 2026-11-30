import { PerformanceMetrics } from '../analysis/metrics';
import { DayStatus } from '../discipline/discipline.engine';
import { DiscoveredPatterns } from '../patterns/pattern.engine';
import { LongTermProfile } from '../psychology/psychology.engine';
import { RagHit } from '../rag/rag.service';
import { normalizeText } from '../rag/embedder';

export type Intent = 'performance' | 'discipline' | 'psychology' | 'patterns' | 'report';

export interface ChatSource {
  type: 'statistics' | 'discipline' | 'psychology' | 'patterns' | 'report' | 'rag';
  label: string;
  ref?: string;
}

export interface DisciplineDigest {
  tradingDays: number;
  limitReachedDays: number;
  overtradingDays: number;
  revengeTrades: number;
  planViolations: number;
  averageScore: number | null;
}

export interface ChatContext {
  period: { from: string; to: string };
  tradesTotal: number;
  metrics: PerformanceMetrics;
  discipline: DisciplineDigest;
  today: DayStatus & { tradeDate: string };
  profile: LongTermProfile | null;
  patterns: DiscoveredPatterns | null;
  latestReport: { periodType: string; periodStart: string; periodEnd: string; summary: string } | null;
  hits: RagHit[];
}

export interface Composed {
  text: string;
  sources: ChatSource[];
}

const INTENT_KEYWORDS: Record<Intent, RegExp> = {
  performance: /(vysled|pnl|zisk|ztrat|uspesnost|win\s?rate|drawdown|pokles|expectancy|profit|jak mi (to )?(slo|jde)|kolik jsem)/,
  discipline: /(disciplin|limit|overtrad|revenge|pomst|plan|pravidl|porusuj|porusil)/,
  psychology: /(psychol|emoc|nalad|trpeliv|impulz|konzisten|tolerance|profil|stres|strach|chamtiv|fomo)/,
  patterns: /(hodin|cas dne|den v tydnu|pondel|utery|stred|ctvrt|patek|setup|vzor|pattern|nejlepsi|nejhorsi|nejslabsi|zprav|news|kalendar|pocet obchodu)/,
  report: /(report|souhrn|shrnuti|tyden|tydenni|mesic|mesicni|denni)/,
};

export function detectIntents(message: string): Intent[] {
  const folded = normalizeText(message);
  return (Object.keys(INTENT_KEYWORDS) as Intent[]).filter((i) => INTENT_KEYWORDS[i].test(folded));
}

export const NO_DATA_MESSAGE =
  'V deníku zatím nemám žádné obchody, takže nemám z čeho čerpat. Zapiš první obchody (včetně emocí a plánu) a zeptej se mě znovu.';

const money = (v: number) => `${v > 0 ? '+' : ''}${v}`;

function performanceSection(ctx: ChatContext): string {
  const m = ctx.metrics;
  if (m.tradeCount === 0) return `Výsledky: v období ${ctx.period.from} až ${ctx.period.to} nemáš žádné uzavřené obchody.`;
  const parts = [
    `Výsledky za ${ctx.period.from} až ${ctx.period.to}: ${m.tradeCount} uzavřených obchodů, úspěšnost ${m.winRate} %, čistý výsledek ${money(m.netPnl)}.`,
    `Průměrná výhra ${m.avgWin}, průměrná ztráta ${m.avgLoss}, očekávaná hodnota na obchod ${money(m.expectancy)}.`,
  ];
  if (m.profitFactor !== null) parts.push(`Profit factor ${m.profitFactor}.`);
  if (m.maxDrawdown > 0) parts.push(`Maximální pokles ${m.maxDrawdown}.`);
  return parts.join(' ');
}

function disciplineSection(ctx: ChatContext): string {
  const d = ctx.discipline;
  const parts: string[] = [];
  if (d.tradingDays === 0) parts.push('Disciplína: v období nejsou obchodní dny k vyhodnocení.');
  else {
    parts.push(
      `Disciplína za ${d.tradingDays} obchodních dnů: průměrné skóre ${d.averageScore}/100, limit dosažen ${d.limitReachedDays}×, overtrading ${d.overtradingDays}×, revenge obchody ${d.revengeTrades}, obchody mimo plán ${d.planViolations}.`,
    );
  }
  parts.push(
    ctx.today.limitReached
      ? `Dnes (${ctx.today.tradeDate}): ${ctx.today.message} (${ctx.today.tradeCount}/${ctx.today.limit}).`
      : `Dnes (${ctx.today.tradeDate}): ${ctx.today.tradeCount}/${ctx.today.limit} obchodů, zbývá ${ctx.today.remaining}.`,
  );
  return parts.join(' ');
}

function psychologySection(ctx: ChatContext): string {
  const p = ctx.profile;
  if (!p) return 'Psychologie: profil zatím nemám, protože chybí zapsané obchody.';
  return [
    `Psychologický profil (${p.snapshotsCount} obchodních dnů): disciplína ${Math.round(p.discipline)}, trpělivost ${Math.round(p.patience)}, impulzivita ${Math.round(p.impulsivity)}, konzistence ${Math.round(p.consistency)}, tolerance rizika ${Math.round(p.riskTolerance)}.`,
    ...p.insights,
  ].join(' ');
}

function patternsSection(ctx: ChatContext): string {
  const p = ctx.patterns;
  if (!p || p.sampleSize === 0) return 'Vzory: zatím není dost uzavřených obchodů.';
  const fmt = (label: string, list: { label: string; expectancy: number; trades: number }[]) =>
    list.length > 0 ? `${label}: ${list.map((b) => `${b.label} (průměr ${b.expectancy}, ${b.trades} obchodů)`).join('; ')}.` : '';
  return [
    `Vzory z ${p.sampleSize} uzavřených obchodů.`,
    fmt('Nejlepší hodiny', p.hours.best),
    fmt('Nejslabší hodiny', p.hours.worst),
    fmt('Nejlepší dny', p.weekdays.best),
    fmt('Nejslabší dny', p.weekdays.worst),
    fmt('Nejlepší setupy', p.setups.best),
    fmt('Nejslabší setupy', p.setups.worst),
    p.newsImpact.verdict,
    p.tradeCountImpact.verdict,
  ].filter(Boolean).join(' ');
}

function reportSection(ctx: ChatContext): string {
  const r = ctx.latestReport;
  if (!r) return 'Reporty: zatím žádný report nebyl vygenerován.';
  return `Poslední report (${r.periodType}, ${r.periodStart} až ${r.periodEnd}): ${r.summary}`;
}

export interface ComposeOptions {
  sanitize: (text: string) => string;
}

export function composeAnswer(message: string, ctx: ChatContext, options: ComposeOptions): Composed {
  if (ctx.tradesTotal === 0 && !ctx.profile && ctx.hits.length === 0 && !ctx.latestReport) {
    return { text: NO_DATA_MESSAGE, sources: [] };
  }
  const intents = detectIntents(message);
  const chosen: Intent[] = intents.length > 0 ? intents : ['performance', 'discipline', 'psychology'];
  const sections: string[] = [];
  const sources: ChatSource[] = [];

  for (const intent of chosen) {
    if (intent === 'performance') {
      sections.push(performanceSection(ctx));
      sources.push({ type: 'statistics', label: `Statistiky ${ctx.period.from} až ${ctx.period.to}` });
    } else if (intent === 'discipline') {
      sections.push(disciplineSection(ctx));
      sources.push({ type: 'discipline', label: 'Disciplinární engine' });
    } else if (intent === 'psychology') {
      sections.push(psychologySection(ctx));
      if (ctx.profile) sources.push({ type: 'psychology', label: 'Dlouhodobý psychologický profil' });
    } else if (intent === 'patterns') {
      sections.push(patternsSection(ctx));
      sources.push({ type: 'patterns', label: 'Objevené vzory' });
    } else if (intent === 'report') {
      sections.push(reportSection(ctx));
      if (ctx.latestReport) {
        sources.push({ type: 'report', label: `Report ${ctx.latestReport.periodStart} až ${ctx.latestReport.periodEnd}`, ref: ctx.latestReport.periodType });
      }
    }
  }

  if (ctx.hits.length > 0) {
    const lines = ctx.hits.map((h) => {
      const snippet = options.sanitize(h.text).slice(0, 220);
      return `• ${h.date ?? 'bez data'}: ${snippet}`;
    });
    sections.push(`Relevantní záznamy z tvé historie:\n${lines.join('\n')}`);
    for (const h of ctx.hits) sources.push({ type: 'rag', label: `${h.kind} ${h.date ?? ''}`.trim(), ref: h.sourceId });
  }

  sections.push('Vycházím pouze z tvých zapsaných dat. Co z toho je pro tebe nejdůležitější změnit v příštím týdnu?');
  return { text: options.sanitize(sections.join('\n\n')), sources };
}
