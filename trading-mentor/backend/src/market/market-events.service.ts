import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { Impact, MarketEventRecord } from '../domain/types';
import { mapEvent } from '../journal/trade.mapper';

export interface NewMarketEvent {
  kind: MarketEventRecord['kind'];
  title: string;
  impact: Impact;
  eventTime: Date;
  currency?: string | null;
  source: string;
  externalId?: string | null;
  body?: string | null;
}

export const NEWS_LINK_WINDOW_MINUTES = 30;

@Injectable()
export class MarketEventsService {
  constructor(private readonly db: DatabaseService) {}

  async create(userId: string, e: NewMarketEvent): Promise<{ event: MarketEventRecord; created: boolean }> {
    const rows = await this.db.query(
      `INSERT INTO market_events (user_id, kind, title, impact, event_time, currency, source, external_id, body)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (user_id, source, external_id) WHERE external_id IS NOT NULL DO NOTHING
       RETURNING *`,
      [userId, e.kind, e.title.slice(0, 300), e.impact, e.eventTime, e.currency ?? null, e.source, e.externalId ?? null, e.body?.slice(0, 4000) ?? null],
    );
    if (rows.length > 0) return { event: mapEvent(rows[0]), created: true };
    const existing = await this.db.one(
      'SELECT * FROM market_events WHERE user_id = $1 AND source = $2 AND external_id = $3',
      [userId, e.source, e.externalId],
    );
    return { event: mapEvent(existing as Record<string, unknown>), created: false };
  }

  async list(userId: string, from: Date, to: Date, kind?: string): Promise<MarketEventRecord[]> {
    const rows = await this.db.query(
      `SELECT * FROM market_events WHERE user_id = $1 AND event_time >= $2 AND event_time <= $3
         AND ($4::text IS NULL OR kind = $4) ORDER BY event_time ASC LIMIT 500`,
      [userId, from, to, kind ?? null],
    );
    return rows.map(mapEvent);
  }

  async listAll(userId: string): Promise<MarketEventRecord[]> {
    const rows = await this.db.query('SELECT * FROM market_events WHERE user_id = $1 ORDER BY event_time ASC', [userId]);
    return rows.map(mapEvent);
  }

  async delete(userId: string, id: string): Promise<void> {
    const rows = await this.db.query('DELETE FROM market_events WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]);
    if (rows.length === 0) throw new NotFoundException('Událost nenalezena');
  }

  async hasHighImpactNear(userId: string, at: Date, windowMinutes = NEWS_LINK_WINDOW_MINUTES): Promise<boolean> {
    const ms = windowMinutes * 60_000;
    const row = await this.db.one(
      `SELECT 1 FROM market_events WHERE user_id = $1 AND impact = 'high' AND event_time BETWEEN $2 AND $3 LIMIT 1`,
      [userId, new Date(at.getTime() - ms), new Date(at.getTime() + ms)],
    );
    return row !== null;
  }
}
