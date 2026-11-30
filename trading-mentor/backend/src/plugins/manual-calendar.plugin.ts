import { Injectable } from '@nestjs/common';
import { MarketEventsService } from '../market/market-events.service';
import { EconomicCalendarPlugin, EconomicEvent } from './interfaces';

/** Calendar backed by events the user entered through the API (stored in market_events, kind = economic). */
@Injectable()
export class ManualEconomicCalendarPlugin implements EconomicCalendarPlugin {
  readonly id = 'manual-calendar';

  constructor(private readonly events: MarketEventsService) {}

  async getEvents(userId: string, from: Date, to: Date): Promise<EconomicEvent[]> {
    const list = await this.events.list(userId, from, to, 'economic');
    return list.map((e) => ({
      title: e.title,
      time: e.eventTime,
      impact: e.impact,
      currency: e.currency ?? undefined,
      externalId: e.externalId ?? undefined,
    }));
  }
}
