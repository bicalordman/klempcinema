'use client';

import { useState } from 'react';
import { BarChart, LineChart } from '@/components/charts';
import { Card, DataState, Empty, PageHeader, RangePicker, Range, Stat } from '@/components/ui';
import { get } from '@/lib/api';
import { addDays, emotionLabel, formatMoney, formatNumber, formatPercent, pnlClass } from '@/lib/format';
import { useAsync } from '@/lib/hooks';
import { useSettings } from '@/lib/settings-context';
import type { AnalysisOverview, Breakdown } from '@/lib/types';

function BreakdownTable({ title, rows, label }: { title: string; rows: Breakdown[]; label?: (k: string) => string }) {
  return (
    <Card title={title}>
      {rows.length === 0 ? (
        <Empty>Žádná data.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table" aria-label={title}>
            <thead>
              <tr><th>Skupina</th><th className="num">Obchodů</th><th className="num">Výsledek</th><th className="num">Úspěšnost</th><th className="num">Očekávání</th><th className="num">Ø R</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>{label ? label(r.key) : r.key}</td>
                  <td className="num">{r.trades}</td>
                  <td className={`num ${pnlClass(r.netPnl)}`}>{formatMoney(r.netPnl)}</td>
                  <td className="num">{formatPercent(r.winRate)}</td>
                  <td className={`num ${pnlClass(r.expectancy)}`}>{formatMoney(r.expectancy)}</td>
                  <td className="num">{formatNumber(r.avgR)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function AnalysisPage() {
  const { today, currency } = useSettings();
  const [range, setRange] = useState<Range>({ from: addDays(today, -89), to: today });
  const overview = useAsync(() => get<AnalysisOverview>('/analysis/overview', range), [range.from, range.to]);

  return (
    <>
      <PageHeader title="Analýza" subtitle="Statistiky z uzavřených obchodů" actions={<RangePicker value={range} onChange={setRange} today={today} />} />
      <DataState state={overview}>
        {(o) =>
          o.metrics.tradeCount === 0 ? (
            <Card><Empty>V tomto období nejsou žádné uzavřené obchody.</Empty></Card>
          ) : (
            <>
              <Card title="Souhrn">
                <div className="stats">
                  <Stat label="Obchodů" value={o.metrics.tradeCount} hint={`${o.metrics.wins} výher / ${o.metrics.losses} ztrát`} />
                  <Stat label="Čistý výsledek" value={formatMoney(o.metrics.netPnl, currency)} tone={pnlClass(o.metrics.netPnl) as 'pos' | 'neg' | ''} />
                  <Stat label="Úspěšnost" value={formatPercent(o.metrics.winRate)} />
                  <Stat label="Profit factor" value={formatNumber(o.metrics.profitFactor)} />
                  <Stat label="Očekávání / obchod" value={formatMoney(o.metrics.expectancy)} tone={pnlClass(o.metrics.expectancy) as 'pos' | 'neg' | ''} />
                  <Stat label="Ø R" value={formatNumber(o.metrics.avgR)} />
                  <Stat label="Ø výhra" value={formatMoney(o.metrics.avgWin)} tone="pos" />
                  <Stat label="Ø ztráta" value={formatMoney(o.metrics.avgLoss)} tone="neg" />
                  <Stat label="Nejlepší obchod" value={formatMoney(o.metrics.bestTrade)} tone="pos" />
                  <Stat label="Nejhorší obchod" value={formatMoney(o.metrics.worstTrade)} tone="neg" />
                  <Stat label="Max. pokles" value={formatNumber(o.metrics.maxDrawdown)} />
                </div>
              </Card>
              <div className="grid grid-2">
                <Card title="Kapitálová křivka"><LineChart title="Kumulativní výsledek" points={o.equity.map((p) => ({ label: p.tradeDate.slice(5), value: p.cumulative }))} /></Card>
                <Card title="Denní výsledek"><BarChart title="Denní výsledek" points={o.daily.map((d) => ({ label: d.tradeDate.slice(5), value: d.pnl }))} /></Card>
              </div>
              <div className="grid grid-2">
                <BreakdownTable title="Podle setupu" rows={o.bySetup} />
                <BreakdownTable title="Podle instrumentu" rows={o.byInstrument} />
                <BreakdownTable title="Podle směru" rows={o.byDirection} />
                <BreakdownTable title="Podle emoce před obchodem" rows={o.byEmotion} label={emotionLabel} />
              </div>
            </>
          )
        }
      </DataState>
    </>
  );
}
