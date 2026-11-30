export type Direction = 'LONG' | 'SHORT';
export type Impact = 'low' | 'medium' | 'high';

export interface TradeRecord {
  id: string;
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
  nearNews: boolean;
  overLimit: boolean;
  tags: string[];
  notes: string | null;
  source: string;
  externalId: string | null;
  tradeDate: string;
}

export interface MarketEventRecord {
  id: string;
  kind: 'economic' | 'news' | 'tradingview';
  title: string;
  impact: Impact;
  eventTime: Date;
  currency: string | null;
  source: string;
  externalId: string | null;
  body: string | null;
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

export type Confidence = 'low' | 'medium' | 'high';
