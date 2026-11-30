import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AgentRunner } from '../agents/agent-runner';
import { MorningAgent } from '../agents/morning.agent';
import { ReportingAgent } from '../agents/reporting.agent';
import { addDays, isoWeekday, localParts } from '../common/time';
import { DatabaseService } from '../db/database.service';

export const MORNING_HOUR = 7;
export const REPORT_HOUR = 22;

@Injectable()
export class SchedulerService {
  private readonly logger = new Logger(SchedulerService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly runner: AgentRunner,
    private readonly morning: MorningAgent,
    private readonly reporting: ReportingAgent,
  ) {}

  @Cron('0 * * * *')
  async hourly(): Promise<void> {
    await this.tick(new Date());
  }

  /**
   * For every user, runs the MorningAgent at 07:00 local time and the ReportingAgent at 22:00 local time
   * (daily; weekly on Sunday; monthly on the last day of the month). Idempotent: reports and briefings are upserts.
   */
  async tick(now: Date): Promise<{ morning: number; reports: number }> {
    const users = await this.db.query<{ user_id: string; timezone: string }>('SELECT user_id, timezone FROM user_settings');
    let morning = 0;
    let reports = 0;
    for (const u of users) {
      const local = localParts(now, u.timezone);
      try {
        if (local.hour === MORNING_HOUR) {
          await this.runner.exec(this.morning, { userId: u.user_id, date: local.date });
          morning += 1;
        }
        if (local.hour === REPORT_HOUR) {
          await this.runner.exec(this.reporting, { userId: u.user_id, type: 'daily', date: local.date, notify: true });
          reports += 1;
          if (isoWeekday(local.date) === 7) {
            await this.runner.exec(this.reporting, { userId: u.user_id, type: 'weekly', date: local.date, notify: true });
            reports += 1;
          }
          if (addDays(local.date, 1).endsWith('-01')) {
            await this.runner.exec(this.reporting, { userId: u.user_id, type: 'monthly', date: local.date, notify: true });
            reports += 1;
          }
        }
      } catch (err) {
        this.logger.error(`Scheduled run failed for user ${u.user_id}: ${(err as Error).message}`);
      }
    }
    return { morning, reports };
  }
}
