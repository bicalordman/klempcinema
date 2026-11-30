import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReportView } from './report-view';

const metrics = {
  tradeCount: 4, wins: 2, losses: 2, breakeven: 0, netPnl: 120, grossProfit: 300, grossLoss: -180, winRate: 0.5,
  avgWin: 150, avgLoss: -90, avgR: 0.4, profitFactor: 1.67, expectancy: 30, maxDrawdown: 90, bestTrade: 200, worstTrade: -100,
};

function respondWith(body: unknown) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })));
}

afterEach(() => vi.unstubAllGlobals());

describe('ReportView', () => {
  it('renders a report whose journal highlights are objects, as produced by the backend', async () => {
    respondWith({
      id: 'r1', type: 'weekly', periodStart: '2026-01-05', periodEnd: '2026-01-11', summary: 'Souhrn týdne', createdAt: '2026-01-12T00:00:00Z', metrics,
      content: {
        title: 'Týdenní report',
        highlights: ['Čistý výsledek 120'],
        performance: metrics,
        bySetup: [],
        dailyPnl: [{ tradeDate: '2026-01-05', pnl: 50 }, { tradeDate: '2026-01-06', pnl: 70 }],
        discipline: { revengeTrades: 1, limitReachedDays: 0, averageScore: 82.4 },
        patterns: { bestHours: ['10:00'], worstHours: [], bestSetups: ['Breakout'], worstSetups: [], newsVerdict: 'Zprávy', tradeCountVerdict: 'Počet' },
        comparison: { previousNetPnl: 10, netPnlChange: 110 },
        journalHighlights: [{ date: '2026-01-05', mood: 4, review: 'Dobrá seance', lessons: 'Držet plán' }],
      },
    });
    render(<ReportView id="r1" />);
    expect(await screen.findByText(/poučení: Držet plán/)).toBeInTheDocument();
    expect(screen.getByText(/zhodnocení: Dobrá seance/)).toBeInTheDocument();
    expect(screen.getByText('Souhrn týdne')).toBeInTheDocument();
  });

  it('renders an empty daily report with null optional sections', async () => {
    respondWith({
      id: 'r2', type: 'daily', periodStart: '2026-01-05', periodEnd: '2026-01-05', summary: 'Prázdný den', createdAt: '2026-01-05T20:00:00Z',
      metrics: { ...metrics, tradeCount: 0, netPnl: 0, winRate: 0, profitFactor: null },
      content: {
        title: 'Denní report 2026-01-05', highlights: ['V tomto období nejsou žádné uzavřené obchody.'], performance: metrics,
        bySetup: [], dailyPnl: [], discipline: { tradingDays: 0, averageScore: null, revengeTrades: 0, limitReachedDays: 0 },
        patterns: null, comparison: null, psychology: null, journalHighlights: [],
      },
    });
    render(<ReportView id="r2" />);
    expect(await screen.findByText('Denní report 2026-01-05')).toBeInTheDocument();
    expect(screen.getByText('V tomto období nejsou žádné uzavřené obchody.')).toBeInTheDocument();
  });
});
