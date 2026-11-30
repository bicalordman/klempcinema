import { Direction, Impact } from '../domain/types';

export interface EconomicEvent {
  title: string;
  time: Date;
  impact: Impact;
  currency?: string;
  externalId?: string;
}

export interface EconomicCalendarPlugin {
  readonly id: string;
  getEvents(userId: string, from: Date, to: Date): Promise<EconomicEvent[]>;
}

export interface NewsItem {
  externalId: string;
  title: string;
  publishedAt: Date;
  source: string;
  url?: string;
  summary?: string;
}

export interface NewsPlugin {
  readonly id: string;
  fetchLatest(limit: number): Promise<NewsItem[]>;
}

export interface TradingViewAlert {
  title: string;
  time: Date;
  instrument: string;
  price: number | null;
  interval: string | null;
  message: string;
}

export interface TradingViewPlugin {
  readonly id: string;
  parseAlert(payload: unknown): TradingViewAlert;
}

export interface ImportedTradeRow {
  instrument: string;
  direction: Direction;
  setup?: string;
  openedAt: Date;
  closedAt?: Date;
  entryPrice: number;
  exitPrice?: number;
  size: number;
  fees?: number;
  pnl?: number;
  externalId: string;
  line: number;
}

export interface ImportParseResult {
  totalRows: number;
  rows: ImportedTradeRow[];
  errors: { line: number; message: string }[];
}

export interface BrokerImportPlugin {
  readonly id: string;
  parse(content: string): ImportParseResult;
}

export interface OCRPlugin {
  readonly id: string;
  extractText(image: Buffer, mimeType: string): Promise<string>;
}

export interface TelegramPlugin {
  readonly id: string;
  send(chatId: string, text: string): Promise<void>;
}

export interface DiscordPlugin {
  readonly id: string;
  send(webhookUrl: string, text: string): Promise<void>;
}

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

export const PLUGINS = {
  economicCalendar: Symbol('EconomicCalendarPlugin'),
  news: Symbol('NewsPlugin'),
  tradingView: Symbol('TradingViewPlugin'),
  brokerImport: Symbol('BrokerImportPlugin'),
  ocr: Symbol('OCRPlugin'),
  telegram: Symbol('TelegramPlugin'),
  discord: Symbol('DiscordPlugin'),
};
