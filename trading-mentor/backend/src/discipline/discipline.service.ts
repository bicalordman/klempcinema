import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { JournalService } from '../journal/journal.service';
import { SettingsService } from '../settings/settings.service';
import { DayEvaluation, dayStatus, evaluateDay, DayStatus } from './discipline.engine';
import { tradeDateOf } from '../common/time';

export interface DisciplineDayRow {
  tradeDate: string;
  tradeCount: number;
  limit: number;
  limitReached: boolean;
  overtrading: boolean;
  revengeCount: number;
  planViolations: number;
  score: number;
}

export interface DisciplineEventRow {
  id: string;
  tradeId: string | null;
  tradeDate: string;
  kind: string;
  severity: number;
  details: Record<string, unknown>;
  createdAt: string;
}

@Injectable()
export class DisciplineService {
  constructor(
    private readonly db: DatabaseService,
    private readonly journal: JournalService,
    private readonly settings: SettingsService,
  ) {}

  async status(userId: string, date?: string): Promise<DayStatus & { tradeDate: string }> {
    const settings = await this.settings.get(userId);
    const tradeDate = date ?? tradeDateOf(new Date(), settings.timezone);
    const count = await this.journal.countForDate(userId, tradeDate);
    return { tradeDate, ...dayStatus(count, settings.maxTradesPerDay) };
  }

  /** Re-evaluates one trading day from the stored trades and persists daily row, events and over_limit flags. */
  async evaluateAndStore(userId: string, tradeDate: string): Promise<DayEvaluation | null> {
    const settings = await this.settings.get(userId);
    const trades = await this.journal.range(userId, tradeDate, tradeDate);
    if (trades.length === 0) {
      await this.db.tx(async (c) => {
        await c.query('DELETE FROM discipline_daily WHERE user_id = $1 AND trade_date = $2', [userId, tradeDate]);
        await c.query('DELETE FROM discipline_events WHERE user_id = $1 AND trade_date = $2', [userId, tradeDate]);
      });
      return null;
    }
    const evaluation = evaluateDay(tradeDate, trades, settings.maxTradesPerDay);
    await this.db.tx(async (c) => {
      await c.query(
        `INSERT INTO discipline_daily (user_id, trade_date, trade_count, trade_limit, limit_reached, overtrading,
           revenge_count, plan_violations, score, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now())
         ON CONFLICT (user_id, trade_date) DO UPDATE SET trade_count = EXCLUDED.trade_count,
           trade_limit = EXCLUDED.trade_limit, limit_reached = EXCLUDED.limit_reached,
           overtrading = EXCLUDED.overtrading, revenge_count = EXCLUDED.revenge_count,
           plan_violations = EXCLUDED.plan_violations, score = EXCLUDED.score, updated_at = now()`,
        [userId, tradeDate, evaluation.tradeCount, evaluation.limit, evaluation.limitReached, evaluation.overtrading,
          evaluation.revengeCount, evaluation.planViolations, evaluation.score],
      );
      await c.query('DELETE FROM discipline_events WHERE user_id = $1 AND trade_date = $2', [userId, tradeDate]);
      for (const f of evaluation.findings) {
        await c.query(
          `INSERT INTO discipline_events (user_id, trade_id, trade_date, kind, severity, details)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [userId, f.tradeId, tradeDate, f.kind, f.severity, JSON.stringify(f.details)],
        );
      }
      await c.query('UPDATE trades SET over_limit = (id = ANY($3::uuid[])) WHERE user_id = $1 AND trade_date = $2', [
        userId, tradeDate, evaluation.overLimitTradeIds,
      ]);
    });
    return evaluation;
  }

  async days(userId: string, from: string, to: string): Promise<DisciplineDayRow[]> {
    const rows = await this.db.query(
      'SELECT * FROM discipline_daily WHERE user_id = $1 AND trade_date >= $2 AND trade_date <= $3 ORDER BY trade_date ASC',
      [userId, from, to],
    );
    return rows.map((r) => ({
      tradeDate: String(r.trade_date),
      tradeCount: r.trade_count,
      limit: r.trade_limit,
      limitReached: r.limit_reached,
      overtrading: r.overtrading,
      revengeCount: r.revenge_count,
      planViolations: r.plan_violations,
      score: r.score,
    }));
  }

  async evaluationsFor(userId: string, from: string, to: string): Promise<DayEvaluation[]> {
    const settings = await this.settings.get(userId);
    const trades = await this.journal.range(userId, from, to);
    const byDate = new Map<string, typeof trades>();
    for (const t of trades) byDate.set(t.tradeDate, [...(byDate.get(t.tradeDate) ?? []), t]);
    return [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([d, list]) => evaluateDay(d, list, settings.maxTradesPerDay));
  }

  async events(userId: string, from: string, to: string): Promise<DisciplineEventRow[]> {
    const rows = await this.db.query(
      `SELECT * FROM discipline_events WHERE user_id = $1 AND trade_date >= $2 AND trade_date <= $3
       ORDER BY trade_date DESC, created_at DESC LIMIT 500`,
      [userId, from, to],
    );
    return rows.map((r) => ({
      id: r.id,
      tradeId: r.trade_id,
      tradeDate: String(r.trade_date),
      kind: r.kind,
      severity: r.severity,
      details: r.details,
      createdAt: (r.created_at as Date).toISOString(),
    }));
  }

  async summary(userId: string, from: string, to: string) {
    const days = await this.days(userId, from, to);
    return {
      from,
      to,
      tradingDays: days.length,
      limitReachedDays: days.filter((d) => d.limitReached).length,
      overtradingDays: days.filter((d) => d.overtrading).length,
      revengeTrades: days.reduce((s, d) => s + d.revengeCount, 0),
      planViolations: days.reduce((s, d) => s + d.planViolations, 0),
      averageScore: days.length === 0 ? null : Math.round((days.reduce((s, d) => s + d.score, 0) / days.length) * 10) / 10,
    };
  }
}
