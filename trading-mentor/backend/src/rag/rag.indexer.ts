import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { JournalService } from '../journal/journal.service';
import { MarketEventsService } from '../market/market-events.service';
import { PsychologyService } from '../psychology/psychology.service';
import { ReportsService } from '../reports/reports.service';
import { DisciplineService } from '../discipline/discipline.service';
import { RagService } from './rag.service';
import { RagKind } from './qdrant.store';
import {
  disciplineSummaryDocument, journalEntryDocument, marketEventDocument, psychologyDocument, reportDocument, tradeDocument,
} from './rag.documents';

@Injectable()
export class RagIndexer {
  constructor(
    private readonly rag: RagService,
    private readonly db: DatabaseService,
    private readonly journal: JournalService,
    private readonly events: MarketEventsService,
    private readonly psychology: PsychologyService,
    private readonly reports: ReportsService,
    private readonly discipline: DisciplineService,
  ) {}

  /** Drops the user's vectors and rebuilds every document kind from PostgreSQL (source of truth). */
  async reindexUser(userId: string): Promise<{ indexed: Record<RagKind, number>; total: number }> {
    await this.rag.deleteAllForUser(userId);
    const indexed: Record<RagKind, number> = { journal: 0, summary: 0, report: 0, psychology: 0, market_context: 0 };
    const count = async (kind: RagKind, p: Promise<{ status: string }>) => {
      const r = await p;
      if (r.status === 'indexed') indexed[kind] += 1;
    };

    for (const t of await this.journal.all(userId)) await count('journal', this.rag.indexDocument(tradeDocument(userId, t)));
    for (const e of await this.journal.listEntries(userId)) await count('journal', this.rag.indexDocument(journalEntryDocument(userId, e)));
    for (const r of await this.reports.listAllFull(userId)) await count('report', this.rag.indexDocument(reportDocument(userId, r)));
    for (const ev of await this.events.listAll(userId)) await count('market_context', this.rag.indexDocument(marketEventDocument(userId, ev)));
    const profile = await this.psychology.profile(userId);
    if (profile) await count('psychology', this.rag.indexDocument(psychologyDocument(userId, profile, profile.updatedAt.slice(0, 10))));
    const dates = await this.journal.distinctDates(userId);
    if (dates.length > 0) {
      for (const d of await this.discipline.evaluationsFor(userId, dates[0], dates[dates.length - 1])) {
        await count('summary', this.rag.indexDocument(disciplineSummaryDocument(userId, d)));
      }
    }
    const briefings = await this.db.query<{ briefing_date: string; content: { text?: string } }>(
      'SELECT briefing_date, content FROM morning_briefings WHERE user_id = $1',
      [userId],
    );
    for (const b of briefings) {
      if (b.content.text) {
        await count('summary', this.rag.indexDocument({ userId, kind: 'summary', sourceId: `briefing:${b.briefing_date}`, date: String(b.briefing_date), text: b.content.text }));
      }
    }
    return { indexed, total: Object.values(indexed).reduce((a, b) => a + b, 0) };
  }
}
