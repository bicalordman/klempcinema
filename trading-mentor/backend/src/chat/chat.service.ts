import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { computeMetrics } from '../analysis/metrics';
import { DisciplineService } from '../discipline/discipline.service';
import { JournalService } from '../journal/journal.service';
import { PatternsService } from '../patterns/patterns.service';
import { PsychologyService } from '../psychology/psychology.service';
import { RagService } from '../rag/rag.service';
import { ReportsService } from '../reports/reports.service';
import { SettingsService } from '../settings/settings.service';
import { addDays, tradeDateOf } from '../common/time';
import { BLOCKED_OUTPUT_MESSAGE, ChatGuard, REFUSAL_MESSAGE } from './chat.guard';
import { ChatContext, ChatSource, Composed, composeAnswer } from './composer';

export const CONTEXT_DAYS = 30;

export interface ChatMessageRow {
  id: string;
  role: 'user' | 'mentor';
  content: string;
  sources: ChatSource[];
  guard: Record<string, unknown>;
  createdAt: string;
}

export interface AskResult {
  sessionId: string;
  userMessage: ChatMessageRow;
  mentorMessage: ChatMessageRow;
}

@Injectable()
export class ChatService {
  constructor(
    private readonly db: DatabaseService,
    private readonly guard: ChatGuard,
    private readonly journal: JournalService,
    private readonly discipline: DisciplineService,
    private readonly psychology: PsychologyService,
    private readonly patterns: PatternsService,
    private readonly reports: ReportsService,
    private readonly rag: RagService,
    private readonly settings: SettingsService,
  ) {}

  /** Collects the only data the mentor may use: stored trades/statistics, RAG hits, reports and the psychology profile. */
  async buildContext(userId: string, message: string): Promise<ChatContext> {
    const settings = await this.settings.get(userId);
    const today = tradeDateOf(new Date(), settings.timezone);
    const dates = await this.journal.distinctDates(userId);
    const lastActive = dates.length > 0 ? dates[dates.length - 1] : today;
    // The window ends at the most recent trading day so a pause in trading does not hide the history.
    const to = lastActive < today ? lastActive : today;
    const from = addDays(to, -(CONTEXT_DAYS - 1));
    const trades = await this.journal.range(userId, from, to);
    const evaluations = await this.discipline.evaluationsFor(userId, from, to);
    const scores = evaluations.map((e) => e.score);
    const [profile, patterns, latest, hits, status] = await Promise.all([
      this.psychology.profile(userId),
      this.patterns.discover(userId),
      this.reports.latest(userId),
      this.rag.search(userId, message, { limit: 4 }),
      this.discipline.status(userId, today),
    ]);
    const all = await this.journal.list(userId, { limit: 1, offset: 0 });
    return {
      period: { from, to },
      tradesTotal: all.total,
      metrics: computeMetrics(trades),
      discipline: {
        tradingDays: evaluations.length,
        limitReachedDays: evaluations.filter((e) => e.limitReached).length,
        overtradingDays: evaluations.filter((e) => e.overtrading).length,
        revengeTrades: evaluations.reduce((s, e) => s + e.revengeCount, 0),
        planViolations: evaluations.reduce((s, e) => s + e.planViolations, 0),
        averageScore: scores.length === 0 ? null : Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10,
      },
      today: status,
      profile,
      patterns,
      latestReport: latest
        ? { periodType: latest.periodType, periodStart: latest.periodStart, periodEnd: latest.periodEnd, summary: latest.summary }
        : null,
      hits,
    };
  }

  /** Overridable seam so tests can prove that unsafe generator output never leaves the guard. */
  protected compose(message: string, ctx: ChatContext): Composed {
    return composeAnswer(message, ctx, { sanitize: (t) => this.guard.sanitizeSnippet(t) });
  }

  async ask(userId: string, message: string, sessionId?: string): Promise<AskResult> {
    const sid = sessionId ? await this.requireSession(userId, sessionId) : await this.createSession(userId, message);
    const inputCheck = this.guard.checkInput(message);
    const userRow = await this.store(sid, userId, 'user', message, [], { input: inputCheck.allowed ? 'allowed' : 'refused' });

    let reply: string;
    let sources: ChatSource[] = [];
    let guardInfo: Record<string, unknown>;
    if (!inputCheck.allowed) {
      reply = REFUSAL_MESSAGE;
      guardInfo = { status: 'refused_input', reason: inputCheck.reason };
    } else {
      const ctx = await this.buildContext(userId, message);
      const composed = this.compose(message, ctx);
      const out = this.guard.checkOutput(composed.text);
      if (out.ok) {
        reply = composed.text;
        sources = composed.sources;
        guardInfo = { status: 'passed' };
      } else {
        reply = BLOCKED_OUTPUT_MESSAGE;
        guardInfo = { status: 'blocked_output', violations: out.violations };
      }
    }
    const mentorRow = await this.store(sid, userId, 'mentor', reply, sources, guardInfo);
    return { sessionId: sid, userMessage: userRow, mentorMessage: mentorRow };
  }

  private async createSession(userId: string, firstMessage: string): Promise<string> {
    const title = this.guard.sanitizeSnippet(firstMessage).replace(/\s+/g, ' ').trim().slice(0, 60) || 'Nová konverzace';
    const row = await this.db.one<{ id: string }>('INSERT INTO chat_sessions (user_id, title) VALUES ($1, $2) RETURNING id', [userId, title]);
    return (row as { id: string }).id;
  }

  private async requireSession(userId: string, sessionId: string): Promise<string> {
    const row = await this.db.one<{ id: string }>('SELECT id FROM chat_sessions WHERE id = $1 AND user_id = $2', [sessionId, userId]);
    if (!row) throw new NotFoundException('Konverzace nenalezena');
    return row.id;
  }

  private async store(sessionId: string, userId: string, role: 'user' | 'mentor', content: string, sources: ChatSource[], guard: Record<string, unknown>): Promise<ChatMessageRow> {
    const row = await this.db.one(
      `INSERT INTO chat_messages (session_id, user_id, role, content, sources, guard) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [sessionId, userId, role, content, JSON.stringify(sources), JSON.stringify(guard)],
    );
    return this.map(row as Record<string, unknown>);
  }

  private map(r: Record<string, unknown>): ChatMessageRow {
    return {
      id: r.id as string,
      role: r.role as 'user' | 'mentor',
      content: r.content as string,
      sources: r.sources as ChatSource[],
      guard: r.guard as Record<string, unknown>,
      createdAt: (r.created_at as Date).toISOString(),
    };
  }

  async sessions(userId: string): Promise<{ id: string; title: string; createdAt: string }[]> {
    const rows = await this.db.query('SELECT id, title, created_at FROM chat_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100', [userId]);
    return rows.map((r) => ({ id: r.id, title: r.title, createdAt: (r.created_at as Date).toISOString() }));
  }

  async messages(userId: string, sessionId: string): Promise<ChatMessageRow[]> {
    await this.requireSession(userId, sessionId);
    const rows = await this.db.query('SELECT * FROM chat_messages WHERE session_id = $1 AND user_id = $2 ORDER BY created_at ASC, id ASC', [sessionId, userId]);
    return rows.map((r) => this.map(r));
  }

  async deleteSession(userId: string, sessionId: string): Promise<void> {
    const rows = await this.db.query('DELETE FROM chat_sessions WHERE id = $1 AND user_id = $2 RETURNING id', [sessionId, userId]);
    if (rows.length === 0) throw new NotFoundException('Konverzace nenalezena');
  }
}
