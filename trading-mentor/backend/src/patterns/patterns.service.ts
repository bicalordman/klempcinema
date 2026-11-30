import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { JournalService } from '../journal/journal.service';
import { MarketEventsService } from '../market/market-events.service';
import { SettingsService } from '../settings/settings.service';
import { DiscoveredPatterns, discoverPatterns } from './pattern.engine';

@Injectable()
export class PatternsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly journal: JournalService,
    private readonly events: MarketEventsService,
    private readonly settings: SettingsService,
  ) {}

  async discover(userId: string, from?: string, to?: string): Promise<DiscoveredPatterns> {
    const settings = await this.settings.get(userId);
    const trades = from && to ? await this.journal.range(userId, from, to) : await this.journal.all(userId);
    const events = await this.events.listAll(userId);
    return discoverPatterns(trades, events, settings.timezone);
  }

  async discoverAndStore(userId: string): Promise<DiscoveredPatterns> {
    const patterns = await this.discover(userId);
    const entries: [string, unknown][] = [
      ['hour', patterns.hours],
      ['weekday', patterns.weekdays],
      ['setup', patterns.setups],
      ['news_impact', patterns.newsImpact],
      ['trade_count', patterns.tradeCountImpact],
    ];
    for (const [dimension, data] of entries) {
      await this.db.query(
        `INSERT INTO pattern_insights (user_id, dimension, data, sample_size, computed_at) VALUES ($1,$2,$3,$4, now())
         ON CONFLICT (user_id, dimension) DO UPDATE SET data = EXCLUDED.data, sample_size = EXCLUDED.sample_size, computed_at = now()`,
        [userId, dimension, JSON.stringify(data), patterns.sampleSize],
      );
    }
    return patterns;
  }
}
