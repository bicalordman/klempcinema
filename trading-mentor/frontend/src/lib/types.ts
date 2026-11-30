export interface User {
  id: string;
  email: string;
  displayName: string;
}

export type Direction = 'LONG' | 'SHORT';

export interface Trade {
  id: string;
  instrument: string;
  direction: Direction;
  setup: string | null;
  openedAt: string;
  closedAt: string | null;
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
  nearNews: boolean;
  overLimit: boolean;
  tags: string[];
  notes: string | null;
  source: string;
  externalId: string | null;
  tradeDate: string;
  status: 'open' | 'closed';
}

export interface TradeList {
  total: number;
  items: Trade[];
}

export interface TradeInput {
  instrument: string;
  direction: Direction;
  setup?: string;
  openedAt: string;
  closedAt?: string;
  entryPrice: number;
  exitPrice?: number;
  size: number;
  fees?: number;
  riskAmount?: number;
  emotionBefore?: string;
  emotionAfter?: string;
  confidence?: number;
  followedPlan?: boolean;
  tags?: string[];
  notes?: string;
  acknowledgeOverLimit?: boolean;
}

export interface JournalEntry {
  id: string;
  entryDate: string;
  preMarketPlan: string | null;
  postMarketReview: string | null;
  mood: number | null;
  lessons: string | null;
}

export interface DayStatus {
  tradeDate: string;
  tradeCount: number;
  limit: number;
  remaining: number;
  limitReached: boolean;
  message: string | null;
}

export interface DisciplineDay {
  tradeDate: string;
  tradeCount: number;
  limit: number;
  limitReached: boolean;
  overtrading: boolean;
  revengeCount: number;
  planViolations: number;
  score: number;
}

export interface DisciplineEvent {
  id: string;
  tradeId: string | null;
  tradeDate: string;
  kind: 'LIMIT_EXCEEDED' | 'OVERTRADING' | 'REVENGE_TRADING' | 'PLAN_VIOLATION';
  severity: 1 | 2 | 3;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface DisciplineSummary {
  from: string;
  to: string;
  tradingDays: number;
  limitReachedDays: number;
  overtradingDays: number;
  revengeTrades: number;
  planViolations: number;
  averageScore: number | null;
}

export interface Metrics {
  tradeCount: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRate: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  avgWin: number;
  avgLoss: number;
  expectancy: number;
  avgR: number | null;
  maxDrawdown: number;
  bestTrade: number;
  worstTrade: number;
}

export interface Breakdown {
  key: string;
  trades: number;
  netPnl: number;
  winRate: number;
  expectancy: number;
  avgR: number | null;
}

export interface EquityPoint {
  closedAt: string;
  tradeDate: string;
  pnl: number;
  cumulative: number;
}

export interface DailyPnl {
  tradeDate: string;
  pnl: number;
  trades: number;
}

export interface AnalysisOverview {
  from: string;
  to: string;
  metrics: Metrics;
  equity: EquityPoint[];
  daily: DailyPnl[];
  byInstrument: Breakdown[];
  bySetup: Breakdown[];
  byDirection: Breakdown[];
  byEmotion: Breakdown[];
}

export type ScoreKey = 'discipline' | 'patience' | 'impulsivity' | 'consistency' | 'riskTolerance';

export interface PsychologyProfile {
  discipline: number;
  patience: number;
  impulsivity: number;
  consistency: number;
  riskTolerance: number;
  riskLabel: 'conservative' | 'moderate' | 'aggressive';
  snapshotsCount: number;
  trend: (Record<ScoreKey, number> & { direction: Record<ScoreKey, 'improving' | 'declining' | 'stable'> }) | null;
  insights: string[];
  updatedAt?: string;
}

export interface PsychologySnapshot {
  snapshotDate: string;
  discipline: number;
  patience: number;
  impulsivity: number;
  consistency: number;
  riskTolerance: number;
  sampleSize: number;
  details: Record<string, number | null>;
}

export interface PatternBucket extends Breakdown {
  label: string;
  confidence: 'low' | 'medium' | 'high';
}

export interface RankedPattern {
  best: PatternBucket[];
  worst: PatternBucket[];
  all: PatternBucket[];
  sampleSize: number;
}

export interface DiscoveredPatterns {
  hours: RankedPattern;
  weekdays: RankedPattern;
  setups: RankedPattern;
  newsImpact: {
    nearNews: PatternBucket | null;
    otherTrades: PatternBucket | null;
    expectancyDelta: number | null;
    sampleSize: number;
    verdict: string;
  };
  tradeCountImpact: { buckets: PatternBucket[]; sampleSize: number; verdict: string };
  sampleSize: number;
}

export interface ReportListItem {
  id: string;
  periodType: 'daily' | 'weekly' | 'monthly';
  periodStart: string;
  periodEnd: string;
  summary: string;
  metrics: Metrics;
  createdAt: string;
}

export interface JournalHighlight {
  date: string;
  mood: number | null;
  review: string | null;
  lessons: string | null;
}

export interface ReportContent {
  title: string;
  highlights: string[];
  performance: Metrics;
  bySetup: Breakdown[];
  dailyPnl: DailyPnl[];
  discipline?: { tradingDays?: number; revengeTrades?: number; limitReachedDays?: number; averageScore?: number | null };
  psychology?: Partial<PsychologyProfile> | null;
  patterns?: { bestHours: string[]; worstHours: string[]; bestSetups: string[]; worstSetups: string[]; newsVerdict: string; tradeCountVerdict: string } | null;
  comparison?: { previousNetPnl: number; netPnlChange: number } | null;
  journalHighlights?: JournalHighlight[];
}

export interface ReportDetail extends ReportListItem {
  content: ReportContent;
}

export interface ChatSource {
  type: 'statistics' | 'discipline' | 'psychology' | 'patterns' | 'report' | 'rag';
  label: string;
  ref?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'mentor';
  content: string;
  sources: ChatSource[];
  guard: { status?: string; reason?: string; input?: string; violations?: unknown[] };
  createdAt: string;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
}

export interface ChatReply {
  sessionId: string;
  userMessage: ChatMessage;
  mentorMessage: ChatMessage;
}

export interface UserSettings {
  timezone: string;
  accountBalance: number;
  currency: string;
  maxTradesPerDay: number;
  telegramChatId: string | null;
  discordWebhookUrl: string | null;
  notifyReports: boolean;
  hasTradingViewToken: boolean;
}

export interface MarketEvent {
  id: string;
  kind: 'economic' | 'news' | 'tradingview';
  title: string;
  impact: 'low' | 'medium' | 'high';
  eventTime: string;
  currency: string | null;
  source: string;
  externalId: string | null;
  body: string | null;
}

export interface MorningBriefing {
  date: string;
  text: string;
  yesterday: { tradeDate: string; trades: number; netPnl: number; disciplineScore: number | null } | null;
  budget: { tradeCount: number; limit: number; remaining: number; limitReached: boolean; message: string | null };
  upcomingEvents: { title: string; time: string; impact: string; currency: string | null }[];
  focus: string[];
}

export interface AgentMeta {
  name: string;
  responsibility: string;
  inputs: Record<string, string>;
  outputs: Record<string, string>;
  http: string[];
}

export interface AgentRun {
  id: string;
  agent: string;
  status: 'running' | 'succeeded' | 'failed';
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface RagStats {
  documents: number;
  points: number;
  byKind: Record<string, number>;
}

export interface PluginInfo {
  interface: string;
  id: string;
  status: 'available' | 'not_implemented';
  note: string;
}

export interface ImportOutcome {
  batchId: string;
  rowsTotal: number;
  rowsImported: number;
  rowsSkipped: number;
  errors: { line: number; message: string }[];
}
