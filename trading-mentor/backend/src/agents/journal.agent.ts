import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { TradeRecord } from '../domain/types';
import { TradeReview, reviewTrade } from '../analysis/trade-review';
import { DayEvaluation, LIMIT_MESSAGE, effectiveLimit, evaluateDay } from '../discipline/discipline.engine';
import { EnrichedTrade, TradeInput, enrichTrade } from '../journal/trade.enrich';
import { JournalEntryRecord, JournalService, StoredTrade } from '../journal/journal.service';
import { MarketEventsService } from '../market/market-events.service';
import { BrokerImportPlugin, PLUGINS } from '../plugins/interfaces';
import { LongTermProfile } from '../psychology/psychology.engine';
import { journalEntryDocument, tradeDocument } from '../rag/rag.documents';
import { RagService } from '../rag/rag.service';
import { SettingsService } from '../settings/settings.service';
import { tradeDateOf } from '../common/time';
import { Agent, AgentMeta } from './agent';
import { DisciplineAgent } from './discipline.agent';
import { PsychologyAgent } from './psychology.agent';

export type JournalAgentInput =
  | { action: 'record'; userId: string; trade: TradeInput; acknowledgeOverLimit?: boolean }
  | { action: 'update'; userId: string; tradeId: string; patch: Partial<TradeInput> }
  | { action: 'delete'; userId: string; tradeId: string }
  | { action: 'import'; userId: string; pluginId: string; content: string }
  | { action: 'entry'; userId: string; date: string; entry: Partial<Omit<JournalEntryRecord, 'id' | 'entryDate'>> };

export interface TradeOutcome {
  trade: TradeRecord;
  review: TradeReview;
  discipline: DayEvaluation | null;
  psychology: LongTermProfile | null;
}

export interface ImportOutcome {
  batchId: string;
  rowsTotal: number;
  rowsImported: number;
  rowsSkipped: number;
  errors: { line: number; message: string }[];
}

export type JournalAgentOutput =
  | ({ action: 'record' | 'update' } & TradeOutcome)
  | { action: 'delete'; deleted: true; discipline: DayEvaluation | null }
  | ({ action: 'import' } & ImportOutcome)
  | { action: 'entry'; entry: JournalEntryRecord };

const PRICE_FIELDS: (keyof TradeInput)[] = ['entryPrice', 'exitPrice', 'size', 'fees', 'direction'];

@Injectable()
export class JournalAgent implements Agent<JournalAgentInput, JournalAgentOutput> {
  readonly meta: AgentMeta = {
    name: 'journal',
    responsibility:
      'Owns writes to the trading journal: validates and enriches trades (trade date in user timezone, PnL, R-multiple, news proximity), enforces the 3-trades-per-day limit (409 "Dnešní limit dosažen."), persists, triggers discipline and psychology re-evaluation, indexes the trade in RAG and imports broker CSV files.',
    inputs: {
      action: 'record | update | delete | import | entry',
      trade: 'trade fields for record/update',
      acknowledgeOverLimit: 'record the trade although the daily limit is reached (creates a LIMIT_EXCEEDED event)',
      content: 'CSV text for import',
      entry: 'daily journal entry (plan, review, mood, lessons)',
    },
    outputs: {
      trade: 'stored trade',
      review: 'TradeReview (outcome, R, ordinal in day, observations)',
      discipline: 'DayEvaluation of the affected day',
      psychology: 'refreshed LongTermProfile',
      import: 'batch id and imported/skipped/error counts',
    },
    http: ['POST /journal/trades', 'PATCH /journal/trades/:id', 'DELETE /journal/trades/:id', 'POST /journal/import', 'PUT /journal/entries/:date', 'POST /agents/journal/run (not exposed, use the journal routes)'],
  };

  constructor(
    private readonly journal: JournalService,
    private readonly settings: SettingsService,
    private readonly events: MarketEventsService,
    private readonly disciplineAgent: DisciplineAgent,
    private readonly psychologyAgent: PsychologyAgent,
    private readonly rag: RagService,
    private readonly db: DatabaseService,
    @Inject(PLUGINS.brokerImport) private readonly importPlugin: BrokerImportPlugin,
  ) {}

  async run(input: JournalAgentInput): Promise<JournalAgentOutput> {
    switch (input.action) {
      case 'record':
        return { action: 'record', ...(await this.record(input.userId, input.trade, input.acknowledgeOverLimit === true)) };
      case 'update':
        return { action: 'update', ...(await this.update(input.userId, input.tradeId, input.patch)) };
      case 'delete':
        return { action: 'delete', ...(await this.remove(input.userId, input.tradeId)) };
      case 'import':
        return { action: 'import', ...(await this.importTrades(input.userId, input.pluginId, input.content)) };
      case 'entry':
        return { action: 'entry', entry: await this.saveEntry(input.userId, input.date, input.entry) };
    }
  }

  private async toStored(userId: string, enriched: EnrichedTrade, source = 'manual', externalId: string | null = null): Promise<StoredTrade> {
    const settings = await this.settings.get(userId);
    return {
      ...enriched,
      tradeDate: tradeDateOf(enriched.openedAt, settings.timezone),
      nearNews: await this.events.hasHighImpactNear(userId, enriched.openedAt),
      source,
      externalId,
    };
  }

  private async record(userId: string, input: TradeInput, acknowledge: boolean): Promise<TradeOutcome> {
    const settings = await this.settings.get(userId);
    const stored = await this.toStored(userId, enrichTrade(input));
    const trade = await this.journal.insertGuarded(userId, stored, effectiveLimit(settings.maxTradesPerDay), acknowledge, LIMIT_MESSAGE);
    return this.afterChange(userId, [trade.tradeDate], trade.id);
  }

  private async update(userId: string, tradeId: string, patch: Partial<TradeInput>): Promise<TradeOutcome> {
    const existing = await this.journal.get(userId, tradeId);
    const priceChanged = PRICE_FIELDS.some((f) => patch[f] !== undefined);
    const merged: TradeInput = {
      instrument: patch.instrument ?? existing.instrument,
      direction: patch.direction ?? existing.direction,
      setup: patch.setup ?? existing.setup,
      openedAt: patch.openedAt ?? existing.openedAt,
      closedAt: patch.closedAt ?? existing.closedAt,
      entryPrice: patch.entryPrice ?? existing.entryPrice,
      exitPrice: patch.exitPrice ?? existing.exitPrice,
      size: patch.size ?? existing.size,
      fees: patch.fees ?? existing.fees,
      pnl: patch.pnl ?? (priceChanged ? undefined : existing.pnl),
      riskAmount: patch.riskAmount ?? existing.riskAmount,
      emotionBefore: patch.emotionBefore ?? existing.emotionBefore,
      emotionAfter: patch.emotionAfter ?? existing.emotionAfter,
      confidence: patch.confidence ?? existing.confidence,
      followedPlan: patch.followedPlan ?? existing.followedPlan,
      tags: patch.tags ?? existing.tags,
      notes: patch.notes ?? existing.notes,
    };
    const stored = await this.toStored(userId, enrichTrade(merged), existing.source, existing.externalId);
    const updated = await this.journal.update(userId, tradeId, stored);
    const dates = [...new Set([existing.tradeDate, updated.tradeDate])];
    return this.afterChange(userId, dates, updated.id);
  }

  private async remove(userId: string, tradeId: string): Promise<{ deleted: true; discipline: DayEvaluation | null }> {
    const removed = await this.journal.delete(userId, tradeId);
    await this.rag.deleteDocument(userId, 'journal', `trade:${tradeId}`);
    const out = await this.refreshDerived(userId, [removed.tradeDate]);
    return { deleted: true, discipline: out.discipline };
  }

  private async refreshDerived(userId: string, dates: string[]): Promise<{ discipline: DayEvaluation | null; psychology: LongTermProfile | null }> {
    let discipline: DayEvaluation | null = null;
    for (const date of dates) {
      const r = await this.disciplineAgent.run({ userId, date });
      if (date === dates[dates.length - 1]) discipline = r.evaluation;
    }
    const all = await this.journal.distinctDates(userId);
    const latest = all[all.length - 1];
    const rebuild = dates.length > 1 || all.length === 0 || dates[0] < latest || !all.includes(dates[0]);
    const psy = await this.psychologyAgent.run({ userId, date: dates[0], rebuild });
    return { discipline, psychology: psy.profile };
  }

  private async afterChange(userId: string, dates: string[], tradeId: string): Promise<TradeOutcome> {
    const derived = await this.refreshDerived(userId, dates);
    const trade = await this.journal.get(userId, tradeId);
    await this.rag.indexDocument(tradeDocument(userId, trade));
    const dayTrades = await this.journal.range(userId, trade.tradeDate, trade.tradeDate);
    const review = reviewTrade(trade, dayTrades, derived.discipline?.findings ?? []);
    return { trade, review, discipline: derived.discipline, psychology: derived.psychology };
  }

  private async importTrades(userId: string, pluginId: string, content: string): Promise<ImportOutcome> {
    if (pluginId !== this.importPlugin.id) {
      throw new BadRequestException(`Neznámý import plugin ${pluginId}. Dostupné: ${this.importPlugin.id}`);
    }
    const parsed = this.importPlugin.parse(content);
    const errors = [...parsed.errors];
    const dates = new Set<string>();
    const importedTrades: TradeRecord[] = [];
    for (const row of parsed.rows) {
      try {
        const enriched = enrichTrade({ ...row, setup: row.setup ?? null });
        const stored = await this.toStored(userId, enriched, this.importPlugin.id, row.externalId);
        const inserted = await this.journal.insertIgnoringDuplicates(userId, stored);
        if (inserted) {
          importedTrades.push(inserted);
          dates.add(inserted.tradeDate);
        } else {
          errors.push({ line: row.line, message: 'Duplicitní obchod (stejné ID) byl přeskočen' });
        }
      } catch (err) {
        errors.push({ line: row.line, message: (err as Error).message });
      }
    }
    if (dates.size > 0) {
      await this.refreshDerived(userId, [...dates].sort());
      for (const t of importedTrades) await this.rag.indexDocument(tradeDocument(userId, await this.journal.get(userId, t.id)));
    }
    const rowsSkipped = parsed.totalRows - importedTrades.length;
    const batch = await this.db.one<{ id: string }>(
      `INSERT INTO import_batches (user_id, plugin, rows_total, rows_imported, rows_skipped, errors)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [userId, this.importPlugin.id, parsed.totalRows, importedTrades.length, rowsSkipped, JSON.stringify(errors.slice(0, 100))],
    );
    return {
      batchId: (batch as { id: string }).id,
      rowsTotal: parsed.totalRows,
      rowsImported: importedTrades.length,
      rowsSkipped,
      errors: errors.slice(0, 100),
    };
  }

  private async saveEntry(userId: string, date: string, entry: Partial<Omit<JournalEntryRecord, 'id' | 'entryDate'>>): Promise<JournalEntryRecord> {
    const saved = await this.journal.upsertEntry(userId, date, entry);
    const doc = journalEntryDocument(userId, saved);
    await this.rag.indexDocument(doc);
    return saved;
  }

  async getTradeOutcome(userId: string, tradeId: string): Promise<{ trade: TradeRecord; review: TradeReview }> {
    const trade = await this.journal.get(userId, tradeId);
    const settings = await this.settings.get(userId);
    const dayTrades = await this.journal.range(userId, trade.tradeDate, trade.tradeDate);
    const evaluation = evaluateDay(trade.tradeDate, dayTrades, settings.maxTradesPerDay);
    return { trade, review: reviewTrade(trade, dayTrades, evaluation.findings) };
  }
}
