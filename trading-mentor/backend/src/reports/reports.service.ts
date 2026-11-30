import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { JournalService } from '../journal/journal.service';
import { DisciplineService } from '../discipline/discipline.service';
import { PsychologyService } from '../psychology/psychology.service';
import { PatternsService } from '../patterns/patterns.service';
import { BuiltReport, PeriodType, buildReport, periodFor, previousPeriod } from './report.builder';

export interface StoredReport {
  id: string;
  periodType: PeriodType;
  periodStart: string;
  periodEnd: string;
  summary: string;
  metrics: unknown;
  content: unknown;
  createdAt: string;
}

function map(r: Record<string, unknown>): StoredReport {
  return {
    id: r.id as string,
    periodType: r.period_type as PeriodType,
    periodStart: String(r.period_start),
    periodEnd: String(r.period_end),
    summary: r.summary as string,
    metrics: r.metrics,
    content: r.content,
    createdAt: (r.created_at as Date).toISOString(),
  };
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly journal: JournalService,
    private readonly discipline: DisciplineService,
    private readonly psychology: PsychologyService,
    private readonly patterns: PatternsService,
  ) {}

  async build(userId: string, type: PeriodType, anchorDate: string): Promise<{ built: BuiltReport; start: string; end: string }> {
    const { start, end } = periodFor(type, anchorDate);
    const prev = previousPeriod(type, start);
    const [trades, previousTrades, disciplineDays, entries, profile] = await Promise.all([
      this.journal.range(userId, start, end),
      this.journal.range(userId, prev.start, prev.end),
      this.discipline.evaluationsFor(userId, start, end),
      this.journal.listEntries(userId, start, end),
      this.psychology.profile(userId),
    ]);
    const patterns = type === 'daily' ? null : await this.patterns.discover(userId, start, end);
    const built = buildReport({
      type,
      periodStart: start,
      periodEnd: end,
      trades,
      previousTrades,
      disciplineDays,
      journal: entries.map((e) => ({ entryDate: e.entryDate, postMarketReview: e.postMarketReview, lessons: e.lessons, mood: e.mood })),
      psychology: profile,
      patterns,
    });
    return { built, start, end };
  }

  async generate(userId: string, type: PeriodType, anchorDate: string): Promise<StoredReport> {
    const { built, start, end } = await this.build(userId, type, anchorDate);
    const row = await this.db.one(
      `INSERT INTO reports (user_id, period_type, period_start, period_end, metrics, content, summary)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (user_id, period_type, period_start) DO UPDATE SET period_end = EXCLUDED.period_end,
         metrics = EXCLUDED.metrics, content = EXCLUDED.content, summary = EXCLUDED.summary, created_at = now()
       RETURNING *`,
      [userId, type, start, end, JSON.stringify(built.metrics), JSON.stringify(built.content), built.summary],
    );
    return map(row as Record<string, unknown>);
  }

  async list(userId: string, type?: PeriodType, limit = 50): Promise<Omit<StoredReport, 'content'>[]> {
    const rows = await this.db.query(
      `SELECT id, period_type, period_start, period_end, summary, metrics, created_at, '{}'::jsonb AS content FROM reports
       WHERE user_id = $1 AND ($2::text IS NULL OR period_type = $2) ORDER BY period_start DESC, period_type LIMIT $3`,
      [userId, type ?? null, limit],
    );
    return rows.map((r) => {
      const { content: _content, ...rest } = map(r);
      return rest;
    });
  }

  async get(userId: string, id: string): Promise<StoredReport> {
    const row = await this.db.one('SELECT * FROM reports WHERE id = $1 AND user_id = $2', [id, userId]);
    if (!row) throw new NotFoundException('Report nenalezen');
    return map(row);
  }

  async latest(userId: string): Promise<StoredReport | null> {
    const row = await this.db.one('SELECT * FROM reports WHERE user_id = $1 ORDER BY period_end DESC, created_at DESC LIMIT 1', [userId]);
    return row ? map(row) : null;
  }

  async listAllFull(userId: string): Promise<StoredReport[]> {
    const rows = await this.db.query('SELECT * FROM reports WHERE user_id = $1', [userId]);
    return rows.map(map);
  }
}
