import { Injectable } from '@nestjs/common';
import { PluginsService } from '../plugins/plugins.service';
import { reportDocument } from '../rag/rag.documents';
import { RagService } from '../rag/rag.service';
import { PeriodType } from '../reports/report.builder';
import { ReportsService, StoredReport } from '../reports/reports.service';
import { SettingsService } from '../settings/settings.service';
import { Agent, AgentMeta } from './agent';

export interface ReportingAgentInput {
  userId: string;
  type: PeriodType;
  /** Any date inside the wanted period (YYYY-MM-DD). */
  date: string;
  notify?: boolean;
}

export interface ReportingAgentOutput {
  report: StoredReport;
  notified: string[];
}

@Injectable()
export class ReportingAgent implements Agent<ReportingAgentInput, ReportingAgentOutput> {
  readonly meta: AgentMeta = {
    name: 'reporting',
    responsibility:
      'Builds the daily, weekly (ISO week) or monthly report from trades, discipline, psychology and patterns, stores it, indexes it in RAG and optionally delivers it to the configured Telegram/Discord channels.',
    inputs: { type: 'daily | weekly | monthly', date: 'YYYY-MM-DD inside the period', notify: 'optional boolean' },
    outputs: { report: 'StoredReport (metrics, content, summary)', notified: 'list of channels that received the summary' },
    http: ['POST /agents/reporting/run', 'POST /reports/generate'],
  };

  constructor(
    private readonly reports: ReportsService,
    private readonly rag: RagService,
    private readonly plugins: PluginsService,
    private readonly settings: SettingsService,
  ) {}

  async run(input: ReportingAgentInput): Promise<ReportingAgentOutput> {
    const report = await this.reports.generate(input.userId, input.type, input.date);
    await this.rag.indexDocument(reportDocument(input.userId, report));
    let notified: string[] = [];
    if (input.notify) {
      const settings = await this.settings.get(input.userId);
      if (settings.notifyReports) notified = (await this.plugins.notify(input.userId, report.summary)).sent;
    }
    return { report, notified };
  }
}
