import { Inject, Injectable } from '@nestjs/common';
import { JournalService } from '../journal/journal.service';
import { MarketEventsService } from '../market/market-events.service';
import { EconomicCalendarPlugin, NewsPlugin, PLUGINS } from '../plugins/interfaces';
import { marketEventDocument } from '../rag/rag.documents';
import { RagService } from '../rag/rag.service';
import { tradeDateOf, addDays } from '../common/time';
import { SettingsService } from '../settings/settings.service';
import { Agent, AgentMeta } from './agent';

export interface NewsAgentInput {
  userId: string;
  /** Default: now − 30 days */
  from?: Date;
  /** Default: now + 7 days */
  to?: Date;
  /** Default true. Reads the operator-configured RSS feeds. */
  fetchNews?: boolean;
}

export interface NewsAgentOutput {
  newsFetched: number;
  newsStored: number;
  calendarEvents: number;
  marketContextIndexed: number;
  tradesLinked: number;
}

@Injectable()
export class NewsAgent implements Agent<NewsAgentInput, NewsAgentOutput> {
  readonly meta: AgentMeta = {
    name: 'news',
    responsibility:
      'Collects news (NewsPlugin) and the economic calendar (EconomicCalendarPlugin), stores items in market_events, indexes them as market context in RAG and flags trades opened within 30 minutes of a high-impact event.',
    inputs: { from: 'optional ISO time', to: 'optional ISO time', fetchNews: 'optional boolean (default true)' },
    outputs: {
      newsFetched: 'items returned by the news plugin',
      newsStored: 'new items stored (duplicates skipped)',
      calendarEvents: 'calendar events in range',
      marketContextIndexed: 'events indexed in RAG',
      tradesLinked: 'trades whose near_news flag changed',
    },
    http: ['POST /agents/news/run', 'POST /integrations/news/refresh'],
  };

  constructor(
    private readonly events: MarketEventsService,
    private readonly journal: JournalService,
    private readonly rag: RagService,
    private readonly settings: SettingsService,
    @Inject(PLUGINS.news) private readonly newsPlugin: NewsPlugin,
    @Inject(PLUGINS.economicCalendar) private readonly calendar: EconomicCalendarPlugin,
  ) {}

  async run(input: NewsAgentInput): Promise<NewsAgentOutput> {
    const now = new Date();
    const from = input.from ?? new Date(now.getTime() - 30 * 86_400_000);
    const to = input.to ?? new Date(now.getTime() + 7 * 86_400_000);
    let newsFetched = 0;
    let newsStored = 0;
    let indexed = 0;

    if (input.fetchNews !== false) {
      const items = await this.newsPlugin.fetchLatest(50);
      newsFetched = items.length;
      for (const item of items) {
        const { event, created } = await this.events.create(input.userId, {
          kind: 'news',
          title: item.title,
          impact: 'low',
          eventTime: item.publishedAt,
          source: `${this.newsPlugin.id}:${item.source}`,
          externalId: item.externalId,
          body: [item.summary, item.url].filter(Boolean).join(' '),
        });
        if (created) {
          newsStored += 1;
          const r = await this.rag.indexDocument(marketEventDocument(input.userId, event));
          if (r.status === 'indexed') indexed += 1;
        }
      }
    }

    const calendar = await this.calendar.getEvents(input.userId, from, to);
    for (const ev of await this.events.list(input.userId, from, to, 'economic')) {
      const r = await this.rag.indexDocument(marketEventDocument(input.userId, ev));
      if (r.status === 'indexed') indexed += 1;
    }

    const settings = await this.settings.get(input.userId);
    const fromDate = addDays(tradeDateOf(from, settings.timezone), -1);
    const toDate = addDays(tradeDateOf(to, settings.timezone), 1);
    let tradesLinked = 0;
    for (const trade of await this.journal.range(input.userId, fromDate, toDate)) {
      const near = await this.events.hasHighImpactNear(input.userId, trade.openedAt);
      if (near !== trade.nearNews) {
        await this.journal.setNearNews(input.userId, trade.id, near);
        tradesLinked += 1;
      }
    }

    return { newsFetched, newsStored, calendarEvents: calendar.length, marketContextIndexed: indexed, tradesLinked };
  }
}
