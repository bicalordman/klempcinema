import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { computeMetrics } from '../analysis/metrics';
import { DisciplineService } from '../discipline/discipline.service';
import { JournalService } from '../journal/journal.service';
import { MarketEventsService } from '../market/market-events.service';
import { PatternsService } from '../patterns/patterns.service';
import { PsychologyService } from '../psychology/psychology.service';
import { briefingDocument } from '../rag/rag.documents';
import { RagService } from '../rag/rag.service';
import { SettingsService } from '../settings/settings.service';
import { addDays, localParts, tradeDateOf } from '../common/time';
import { Agent, AgentMeta } from './agent';

export interface MorningAgentInput {
  userId: string;
  /** Briefing day (YYYY-MM-DD, user timezone). Default: today. */
  date?: string;
}

export interface MorningBriefing {
  date: string;
  text: string;
  yesterday: { tradeDate: string; trades: number; netPnl: number; disciplineScore: number | null } | null;
  budget: { tradeCount: number; limit: number; remaining: number; limitReached: boolean; message: string | null };
  upcomingEvents: { title: string; time: string; impact: string; currency: string | null }[];
  focus: string[];
}

@Injectable()
export class MorningAgent implements Agent<MorningAgentInput, MorningBriefing> {
  readonly meta: AgentMeta = {
    name: 'morning',
    responsibility:
      "Prepares the pre-session briefing: recap of the last trading day, today's remaining trade budget, today's calendar events, weakest hours/setups and the psychology focus. Stores it and indexes it in RAG.",
    inputs: { date: 'optional YYYY-MM-DD (default today in the user timezone)' },
    outputs: { text: 'Czech briefing text', yesterday: 'recap', budget: 'trade budget', upcomingEvents: 'events of the day', focus: 'focus points' },
    http: ['POST /agents/morning/run', 'GET /agents/morning/latest'],
  };

  constructor(
    private readonly db: DatabaseService,
    private readonly journal: JournalService,
    private readonly discipline: DisciplineService,
    private readonly psychology: PsychologyService,
    private readonly patterns: PatternsService,
    private readonly events: MarketEventsService,
    private readonly settings: SettingsService,
    private readonly rag: RagService,
  ) {}

  async run(input: MorningAgentInput): Promise<MorningBriefing> {
    const settings = await this.settings.get(input.userId);
    const date = input.date ?? tradeDateOf(new Date(), settings.timezone);

    const recent = await this.journal.range(input.userId, addDays(date, -14), addDays(date, -1));
    const lastDate = recent.length > 0 ? recent[recent.length - 1].tradeDate : null;
    let yesterday: MorningBriefing['yesterday'] = null;
    if (lastDate) {
      const dayTrades = recent.filter((t) => t.tradeDate === lastDate);
      const [evaluation] = await this.discipline.evaluationsFor(input.userId, lastDate, lastDate);
      yesterday = {
        tradeDate: lastDate,
        trades: dayTrades.length,
        netPnl: computeMetrics(dayTrades).netPnl,
        disciplineScore: evaluation ? evaluation.score : null,
      };
    }

    const budget = await this.discipline.status(input.userId, date);
    const dayEvents = (await this.events.list(input.userId, new Date(`${addDays(date, -1)}T00:00:00Z`), new Date(`${addDays(date, 2)}T00:00:00Z`)))
      .filter((e) => e.kind !== 'news' && localParts(e.eventTime, settings.timezone).date === date)
      .map((e) => ({ title: e.title, time: e.eventTime.toISOString(), impact: e.impact, currency: e.currency }));

    const focus: string[] = [];
    const patterns = await this.patterns.discover(input.userId);
    if (patterns.hours.worst[0] && patterns.hours.worst[0].expectancy < 0) {
      focus.push(`Nejslabší hodina bývá ${patterns.hours.worst[0].label} (průměr ${patterns.hours.worst[0].expectancy}).`);
    }
    if (patterns.setups.worst[0] && patterns.setups.worst[0].expectancy < 0) {
      focus.push(`Nejslabší setup: ${patterns.setups.worst[0].label} (průměr ${patterns.setups.worst[0].expectancy}).`);
    }
    const profile = await this.psychology.profile(input.userId);
    if (profile) {
      const weakness: [string, number][] = [
        ['disciplína', profile.discipline],
        ['trpělivost', profile.patience],
        ['konzistence', profile.consistency],
        ['klid (nízká impulzivita)', 100 - profile.impulsivity],
      ];
      weakness.sort((a, b) => a[1] - b[1]);
      focus.push(`Dnes pozor na ${weakness[0][0]} (profil ${Math.round(weakness[0][1])}/100).`);
    }
    if (yesterday && yesterday.disciplineScore !== null && yesterday.disciplineScore < 70) {
      focus.push('Včerejší disciplína byla pod 70, začni dnes pomalu a drž se plánu.');
    }
    if (focus.length === 0) focus.push('Zatím není dost dat pro osobní zaměření. Zapisuj obchody a emoce.');

    const lines: string[] = [`Ranní přehled ${date}.`];
    if (yesterday) {
      lines.push(`Poslední obchodní den ${yesterday.tradeDate}: ${yesterday.trades} obchodů, výsledek ${yesterday.netPnl > 0 ? '+' : ''}${yesterday.netPnl}${yesterday.disciplineScore !== null ? `, disciplína ${yesterday.disciplineScore}/100` : ''}.`);
    } else {
      lines.push('Za poslední dva týdny nejsou v deníku žádné obchody.');
    }
    lines.push(
      budget.limitReached
        ? `${budget.message} (${budget.tradeCount}/${budget.limit}).`
        : `Dnes máš k dispozici ještě ${budget.remaining} z ${budget.limit} obchodů.`,
    );
    if (dayEvents.length > 0) lines.push(`Události dne: ${dayEvents.map((e) => `${e.title} (${e.impact})`).join('; ')}.`);
    lines.push(...focus);
    const text = lines.join(' ');

    const briefing: MorningBriefing = { date, text, yesterday, budget, upcomingEvents: dayEvents, focus };
    await this.db.query(
      `INSERT INTO morning_briefings (user_id, briefing_date, content) VALUES ($1,$2,$3)
       ON CONFLICT (user_id, briefing_date) DO UPDATE SET content = EXCLUDED.content, created_at = now()`,
      [input.userId, date, JSON.stringify(briefing)],
    );
    await this.rag.indexDocument(briefingDocument(input.userId, date, text));
    return briefing;
  }

  async latest(userId: string): Promise<MorningBriefing | null> {
    const row = await this.db.one<{ content: MorningBriefing }>(
      'SELECT content FROM morning_briefings WHERE user_id = $1 ORDER BY briefing_date DESC LIMIT 1',
      [userId],
    );
    return row?.content ?? null;
  }
}
