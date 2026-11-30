import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { requireIsoDate } from '../common/dto';
import { tradeDateOf } from '../common/time';
import { SettingsService } from '../settings/settings.service';
import { Agent, AgentMeta } from './agent';
import { AgentRunner } from './agent-runner';
import { DisciplineAgent } from './discipline.agent';
import { JournalAgent } from './journal.agent';
import { MorningAgent } from './morning.agent';
import { NewsAgent } from './news.agent';
import { PatternAgent } from './pattern.agent';
import { PsychologyAgent } from './psychology.agent';
import { ReportingAgent } from './reporting.agent';
import { PeriodType } from '../reports/report.builder';

@Injectable()
export class AgentsService {
  private readonly registry: Map<string, Agent<never, unknown>>;

  constructor(
    readonly morning: MorningAgent,
    readonly news: NewsAgent,
    readonly journal: JournalAgent,
    readonly discipline: DisciplineAgent,
    readonly psychology: PsychologyAgent,
    readonly pattern: PatternAgent,
    readonly reporting: ReportingAgent,
    private readonly runner: AgentRunner,
    private readonly settings: SettingsService,
    private readonly db: DatabaseService,
  ) {
    this.registry = new Map<string, Agent<never, unknown>>(
      [morning, news, journal, discipline, psychology, pattern, reporting].map((a) => [a.meta.name, a as unknown as Agent<never, unknown>]),
    );
  }

  list(): AgentMeta[] {
    return [...this.registry.values()].map((a) => a.meta);
  }

  async runByName(userId: string, name: string, body: Record<string, unknown>): Promise<unknown> {
    const agent = this.registry.get(name);
    if (!agent) throw new NotFoundException(`Agent ${name} neexistuje`);
    const settings = await this.settings.get(userId);
    const today = tradeDateOf(new Date(), settings.timezone);
    const optDate = (v: unknown, field: string) => (v === undefined ? undefined : requireIsoDate(String(v), field));
    const optTime = (v: unknown, field: string) => {
      if (v === undefined) return undefined;
      const d = new Date(String(v));
      if (Number.isNaN(d.getTime())) throw new BadRequestException(`${field} musí být platný ISO čas`);
      return d;
    };

    switch (name) {
      case 'morning':
        return this.runner.exec(this.morning, { userId, date: optDate(body.date, 'date') });
      case 'news':
        return this.runner.exec(this.news, {
          userId,
          from: optTime(body.from, 'from'),
          to: optTime(body.to, 'to'),
          fetchNews: body.fetchNews === undefined ? undefined : body.fetchNews === true,
        });
      case 'discipline':
        return this.runner.exec(this.discipline, { userId, date: requireIsoDate(String(body.date ?? today), 'date') });
      case 'psychology':
        return this.runner.exec(this.psychology, { userId, date: optDate(body.date, 'date'), rebuild: body.rebuild === true });
      case 'pattern':
        return this.runner.exec(this.pattern, { userId });
      case 'reporting': {
        const type = String(body.type ?? '');
        if (!['daily', 'weekly', 'monthly'].includes(type)) throw new BadRequestException('type musí být daily, weekly nebo monthly');
        return this.runner.exec(this.reporting, {
          userId,
          type: type as PeriodType,
          date: requireIsoDate(String(body.date ?? today), 'date'),
          notify: body.notify === true,
        });
      }
      default:
        throw new BadRequestException('Agent journal se spouští přes /journal endpointy, protože vyžaduje validované vstupy.');
    }
  }
}
