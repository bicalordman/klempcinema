import { Injectable } from '@nestjs/common';
import { JournalService } from '../journal/journal.service';
import { breakdownBy, closedTrades, computeMetrics, dailyPnl, equityCurve } from './metrics';
import { localParts } from '../common/time';
import { SettingsService } from '../settings/settings.service';

@Injectable()
export class AnalysisService {
  constructor(
    private readonly journal: JournalService,
    private readonly settings: SettingsService,
  ) {}

  async overview(userId: string, from: string, to: string) {
    const trades = await this.journal.range(userId, from, to);
    const settings = await this.settings.get(userId);
    return {
      from,
      to,
      metrics: computeMetrics(trades),
      equity: equityCurve(trades),
      daily: dailyPnl(trades),
      byInstrument: breakdownBy(trades, (t) => t.instrument),
      bySetup: breakdownBy(trades, (t) => t.setup ?? 'bez setupu'),
      byDirection: breakdownBy(trades, (t) => t.direction),
      byEmotion: breakdownBy(trades, (t) => t.emotionBefore ?? 'neuvedeno'),
      byHour: breakdownBy(trades, (t) => String(localParts(t.openedAt, settings.timezone).hour).padStart(2, '0')).sort((a, b) =>
        a.key.localeCompare(b.key),
      ),
      openTrades: trades.filter((t) => t.closedAt === null).length,
      closedTrades: closedTrades(trades).length,
    };
  }
}
