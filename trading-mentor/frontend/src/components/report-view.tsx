'use client';

import { BarChart } from '@/components/charts';
import { Card, DataState, Stat } from '@/components/ui';
import { get } from '@/lib/api';
import { formatDate, formatMoney, formatNumber, formatPercent, pnlClass } from '@/lib/format';
import { useAsync } from '@/lib/hooks';
import type { ReportDetail } from '@/lib/types';

export function ReportView({ id }: { id: string }) {
  const report = useAsync(() => get<ReportDetail>(`/reports/${id}`), [id]);
  return (
    <DataState state={report}>
      {(r) => {
        const c = r.content;
        return (
          <Card title={c.title}>
            <div className="stats">
              <Stat label="Obchodů" value={r.metrics.tradeCount} />
              <Stat label="Čistý výsledek" value={formatMoney(r.metrics.netPnl)} tone={pnlClass(r.metrics.netPnl) as 'pos' | 'neg' | ''} />
              <Stat label="Úspěšnost" value={formatPercent(r.metrics.winRate)} />
              <Stat label="Profit factor" value={formatNumber(r.metrics.profitFactor)} />
              <Stat label="Max. pokles" value={formatNumber(r.metrics.maxDrawdown)} />
            </div>
            <h3>Hlavní body</h3>
            <ul className="bullets">{c.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
            {c.dailyPnl.length > 1 ? <BarChart title="Denní výsledek v reportu" points={c.dailyPnl.map((d) => ({ label: d.tradeDate.slice(5), value: d.pnl }))} /> : null}
            {c.comparison ? <p className="small">Oproti předchozímu období: {formatMoney(c.comparison.netPnlChange)} (předtím {formatMoney(c.comparison.previousNetPnl)}).</p> : null}
            {c.discipline ? <p className="small">Disciplína: revenge obchody {c.discipline.revengeTrades ?? 0}, dny s limitem {c.discipline.limitReachedDays ?? 0}{c.discipline.averageScore != null ? `, průměrné skóre ${Math.round(c.discipline.averageScore)}` : ''}.</p> : null}
            {c.patterns ? (
              <>
                <h3>Vzory</h3>
                <ul className="bullets">
                  {c.patterns.bestHours.length > 0 ? <li>Nejlepší hodiny: {c.patterns.bestHours.join('; ')}</li> : null}
                  {c.patterns.worstHours.length > 0 ? <li>Nejslabší hodiny: {c.patterns.worstHours.join('; ')}</li> : null}
                  {c.patterns.bestSetups.length > 0 ? <li>Nejlepší setupy: {c.patterns.bestSetups.join('; ')}</li> : null}
                  {c.patterns.worstSetups.length > 0 ? <li>Nejslabší setupy: {c.patterns.worstSetups.join('; ')}</li> : null}
                  <li>{c.patterns.newsVerdict}</li>
                  <li>{c.patterns.tradeCountVerdict}</li>
                </ul>
              </>
            ) : null}
            {c.journalHighlights && c.journalHighlights.length > 0 ? (
              <>
                <h3>Z deníku</h3>
                <ul className="bullets">{c.journalHighlights.map((h) => (
                    <li key={h.date}>
                      {formatDate(h.date)}
                      {h.mood != null ? ` (nálada ${h.mood}/5)` : ''}
                      {h.lessons ? ` – poučení: ${h.lessons}` : ''}
                      {h.review ? ` – zhodnocení: ${h.review}` : ''}
                    </li>
                  ))}</ul>
              </>
            ) : null}
            <h3>Shrnutí (text odeslaný do Telegramu / Discordu)</h3>
            <div className="pre">{r.summary}</div>
          </Card>
        );
      }}
    </DataState>
  );
}
