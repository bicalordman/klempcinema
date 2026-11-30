import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PoolClient } from 'pg';
import { DatabaseService } from '../db/database.service';
import { TradeRecord } from '../domain/types';
import { EnrichedTrade } from './trade.enrich';
import { mapTrade } from './trade.mapper';

export interface TradeFilter {
  from?: string;
  to?: string;
  instrument?: string;
  setup?: string;
  limit: number;
  offset: number;
}

export interface JournalEntryRecord {
  id: string;
  entryDate: string;
  preMarketPlan: string | null;
  postMarketReview: string | null;
  mood: number | null;
  lessons: string | null;
}

export interface StoredTrade extends EnrichedTrade {
  tradeDate: string;
  nearNews: boolean;
  source: string;
  externalId: string | null;
}

const TRADE_COLUMNS = `instrument, direction, setup, opened_at, closed_at, entry_price, exit_price, size, fees, pnl,
  risk_amount, r_multiple, emotion_before, emotion_after, confidence, followed_plan, near_news, tags, notes, source,
  external_id, trade_date`;

function tradeParams(t: StoredTrade): unknown[] {
  return [
    t.instrument, t.direction, t.setup, t.openedAt, t.closedAt, t.entryPrice, t.exitPrice, t.size, t.fees, t.pnl,
    t.riskAmount, t.rMultiple, t.emotionBefore, t.emotionAfter, t.confidence, t.followedPlan, t.nearNews, t.tags,
    t.notes, t.source, t.externalId, t.tradeDate,
  ];
}

@Injectable()
export class JournalService {
  constructor(private readonly db: DatabaseService) {}

  async countForDate(userId: string, tradeDate: string): Promise<number> {
    const row = await this.db.one<{ n: string }>('SELECT count(*) AS n FROM trades WHERE user_id = $1 AND trade_date = $2', [
      userId,
      tradeDate,
    ]);
    return Number(row?.n ?? 0);
  }

  async insert(userId: string, trade: StoredTrade, client?: PoolClient): Promise<TradeRecord> {
    const sql = `INSERT INTO trades (user_id, ${TRADE_COLUMNS}) VALUES ($1, ${Array.from({ length: 22 }, (_, i) => `$${i + 2}`).join(', ')}) RETURNING *`;
    const params = [userId, ...tradeParams(trade)];
    const rows = client ? (await client.query(sql, params)).rows : await this.db.query(sql, params);
    return mapTrade(rows[0]);
  }

  /** Serialises per user+day, enforces the daily limit and inserts atomically. */
  async insertGuarded(
    userId: string,
    trade: StoredTrade,
    limit: number,
    acknowledgeOverLimit: boolean,
    limitMessage: string,
  ): Promise<TradeRecord> {
    return this.db.tx(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${userId}:${trade.tradeDate}`]);
      const res = await client.query<{ n: string }>('SELECT count(*) AS n FROM trades WHERE user_id = $1 AND trade_date = $2', [
        userId,
        trade.tradeDate,
      ]);
      const count = Number(res.rows[0].n);
      if (count >= limit && !acknowledgeOverLimit) {
        throw new ConflictException({
          statusCode: 409,
          code: 'DAILY_LIMIT_REACHED',
          message: limitMessage,
          tradeCount: count,
          limit,
          tradeDate: trade.tradeDate,
        });
      }
      return this.insert(userId, trade, client);
    });
  }

  async insertIgnoringDuplicates(userId: string, trade: StoredTrade): Promise<TradeRecord | null> {
    const sql = `INSERT INTO trades (user_id, ${TRADE_COLUMNS}) VALUES ($1, ${Array.from({ length: 22 }, (_, i) => `$${i + 2}`).join(', ')})
      ON CONFLICT (user_id, source, external_id) WHERE external_id IS NOT NULL DO NOTHING RETURNING *`;
    const rows = await this.db.query(sql, [userId, ...tradeParams(trade)]);
    return rows.length === 0 ? null : mapTrade(rows[0]);
  }

  async update(userId: string, id: string, trade: StoredTrade): Promise<TradeRecord> {
    const cols = TRADE_COLUMNS.split(',').map((c) => c.trim());
    const set = cols.map((c, i) => `${c} = $${i + 3}`).join(', ');
    const rows = await this.db.query(
      `UPDATE trades SET ${set}, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING *`,
      [id, userId, ...tradeParams(trade)],
    );
    if (rows.length === 0) throw new NotFoundException('Obchod nenalezen');
    return mapTrade(rows[0]);
  }

  async delete(userId: string, id: string): Promise<TradeRecord> {
    const rows = await this.db.query('DELETE FROM trades WHERE id = $1 AND user_id = $2 RETURNING *', [id, userId]);
    if (rows.length === 0) throw new NotFoundException('Obchod nenalezen');
    return mapTrade(rows[0]);
  }

  async get(userId: string, id: string): Promise<TradeRecord> {
    const row = await this.db.one('SELECT * FROM trades WHERE id = $1 AND user_id = $2', [id, userId]);
    if (!row) throw new NotFoundException('Obchod nenalezen');
    return mapTrade(row);
  }

  async list(userId: string, f: TradeFilter): Promise<{ items: TradeRecord[]; total: number }> {
    const where = `user_id = $1 AND ($2::date IS NULL OR trade_date >= $2) AND ($3::date IS NULL OR trade_date <= $3)
      AND ($4::text IS NULL OR instrument = $4) AND ($5::text IS NULL OR setup = $5)`;
    const params = [userId, f.from ?? null, f.to ?? null, f.instrument?.toUpperCase() ?? null, f.setup ?? null];
    const rows = await this.db.query(
      `SELECT * FROM trades WHERE ${where} ORDER BY opened_at DESC LIMIT $6 OFFSET $7`,
      [...params, f.limit, f.offset],
    );
    const total = await this.db.one<{ n: string }>(`SELECT count(*) AS n FROM trades WHERE ${where}`, params);
    return { items: rows.map(mapTrade), total: Number(total?.n ?? 0) };
  }

  async range(userId: string, from: string, to: string): Promise<TradeRecord[]> {
    const rows = await this.db.query(
      'SELECT * FROM trades WHERE user_id = $1 AND trade_date >= $2 AND trade_date <= $3 ORDER BY opened_at ASC',
      [userId, from, to],
    );
    return rows.map(mapTrade);
  }

  async all(userId: string): Promise<TradeRecord[]> {
    const rows = await this.db.query('SELECT * FROM trades WHERE user_id = $1 ORDER BY opened_at ASC', [userId]);
    return rows.map(mapTrade);
  }

  async lastN(userId: string, upToDate: string, n: number): Promise<TradeRecord[]> {
    const rows = await this.db.query(
      'SELECT * FROM trades WHERE user_id = $1 AND trade_date <= $2 ORDER BY opened_at DESC LIMIT $3',
      [userId, upToDate, n],
    );
    return rows.map(mapTrade).reverse();
  }

  async distinctDates(userId: string): Promise<string[]> {
    const rows = await this.db.query<{ d: Date | string }>(
      'SELECT DISTINCT trade_date AS d FROM trades WHERE user_id = $1 ORDER BY d ASC',
      [userId],
    );
    return rows.map((r) => (r.d instanceof Date ? r.d.toISOString().slice(0, 10) : String(r.d).slice(0, 10)));
  }

  async setNearNews(userId: string, tradeId: string, value: boolean): Promise<void> {
    await this.db.query('UPDATE trades SET near_news = $3 WHERE id = $2 AND user_id = $1', [userId, tradeId, value]);
  }

  async upsertEntry(userId: string, date: string, e: Partial<Omit<JournalEntryRecord, 'id' | 'entryDate'>>): Promise<JournalEntryRecord> {
    const row = await this.db.one(
      `INSERT INTO journal_entries (user_id, entry_date, pre_market_plan, post_market_review, mood, lessons)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (user_id, entry_date) DO UPDATE SET
         pre_market_plan = COALESCE($3, journal_entries.pre_market_plan),
         post_market_review = COALESCE($4, journal_entries.post_market_review),
         mood = COALESCE($5, journal_entries.mood),
         lessons = COALESCE($6, journal_entries.lessons),
         updated_at = now()
       RETURNING *`,
      [userId, date, e.preMarketPlan ?? null, e.postMarketReview ?? null, e.mood ?? null, e.lessons ?? null],
    );
    return this.mapEntry(row as Record<string, unknown>);
  }

  async getEntry(userId: string, date: string): Promise<JournalEntryRecord | null> {
    const row = await this.db.one('SELECT * FROM journal_entries WHERE user_id = $1 AND entry_date = $2', [userId, date]);
    return row ? this.mapEntry(row) : null;
  }

  async listEntries(userId: string, from?: string, to?: string): Promise<JournalEntryRecord[]> {
    const rows = await this.db.query(
      `SELECT * FROM journal_entries WHERE user_id = $1 AND ($2::date IS NULL OR entry_date >= $2)
         AND ($3::date IS NULL OR entry_date <= $3) ORDER BY entry_date DESC LIMIT 400`,
      [userId, from ?? null, to ?? null],
    );
    return rows.map((r) => this.mapEntry(r));
  }

  async deleteEntry(userId: string, date: string): Promise<void> {
    const rows = await this.db.query('DELETE FROM journal_entries WHERE user_id = $1 AND entry_date = $2 RETURNING id', [userId, date]);
    if (rows.length === 0) throw new NotFoundException('Záznam nenalezen');
  }

  private mapEntry(r: Record<string, unknown>): JournalEntryRecord {
    const d = r.entry_date;
    return {
      id: r.id as string,
      entryDate: d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10),
      preMarketPlan: (r.pre_market_plan as string | null) ?? null,
      postMarketReview: (r.post_market_review as string | null) ?? null,
      mood: (r.mood as number | null) ?? null,
      lessons: (r.lessons as string | null) ?? null,
    };
  }
}
