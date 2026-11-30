'use client';

import { useState } from 'react';
import { BarChart } from '@/components/charts';
import { LimitBanner } from '@/components/limit-banner';
import { Card, DataState, Empty, Notice, PageHeader, RangePicker, Range, Stat } from '@/components/ui';
import { get, post } from '@/lib/api';
import { addDays, FINDING_LABELS, formatDate, formatDateTime } from '@/lib/format';
import { useAsync } from '@/lib/hooks';
import { useSettings } from '@/lib/settings-context';
import type { DayStatus, DisciplineDay, DisciplineEvent, DisciplineSummary } from '@/lib/types';

function describe(e: DisciplineEvent): string {
  const d = e.details;
  switch (e.kind) {
    case 'REVENGE_TRADING':
      return `Vstup ${d.gapMinutes ?? '?'} min po ztrátě${d.sizeIncreased ? ' se zvětšenou pozicí' : ''}${d.emotion ? `, emoce: ${String(d.emotion)}` : ''}.`;
    case 'LIMIT_EXCEEDED':
      return `Obchod č. ${d.ordinal ?? '?'} v den s limitem ${d.limit ?? 3}.`;
    case 'OVERTRADING':
      return `Počet obchodů ${d.tradeCount ?? '?'} překročil limit ${d.limit ?? 3}.`;
    case 'PLAN_VIOLATION':
      return 'Obchod mimo plán.';
    default:
      return '';
  }
}

export default function DisciplinePage() {
  const { today } = useSettings();
  const [range, setRange] = useState<Range>({ from: addDays(today, -29), to: today });
  const status = useAsync(() => get<DayStatus>('/discipline/status'), []);
  const summary = useAsync(() => get<DisciplineSummary>('/discipline/summary', range), [range.from, range.to]);
  const days = useAsync(() => get<DisciplineDay[]>('/discipline/daily', range), [range.from, range.to]);
  const events = useAsync(() => get<DisciplineEvent[]>('/discipline/events', range), [range.from, range.to]);
  const [evalDate, setEvalDate] = useState(today);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const evaluate = async () => {
    setMessage(null);
    try {
      const out = await post<{ evaluation: { score: number } | null }>('/discipline/evaluate', { date: evalDate });
      setMessage({ kind: 'success', text: out.evaluation ? `Den ${formatDate(evalDate)} vyhodnocen, skóre ${out.evaluation.score}/100.` : `Den ${formatDate(evalDate)} nemá žádné obchody.` });
      days.reload();
      events.reload();
      summary.reload();
      status.reload();
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Vyhodnocení selhalo' });
    }
  };

  return (
    <>
      <PageHeader title="Disciplína" subtitle="Maximálně 3 obchody denně, overtrading a revenge trading" actions={<RangePicker value={range} onChange={setRange} today={today} />} />
      <DataState state={status}>{(s) => <LimitBanner status={s} />}</DataState>

      <Card title="Souhrn období">
        <DataState state={summary}>
          {(s) =>
            s.tradingDays === 0 ? (
              <Empty>V tomto období nejsou žádné obchodní dny.</Empty>
            ) : (
              <div className="stats">
                <Stat label="Obchodní dny" value={s.tradingDays} />
                <Stat label="Průměrné skóre" value={s.averageScore === null ? '–' : Math.round(s.averageScore)} hint="z 100" />
                <Stat label="Dny s dosaženým limitem" value={s.limitReachedDays} />
                <Stat label="Dny s overtradingem" value={s.overtradingDays} tone={s.overtradingDays > 0 ? 'neg' : ''} />
                <Stat label="Revenge obchody" value={s.revengeTrades} tone={s.revengeTrades > 0 ? 'neg' : ''} />
                <Stat label="Porušení plánu" value={s.planViolations} tone={s.planViolations > 0 ? 'neg' : ''} />
              </div>
            )
          }
        </DataState>
      </Card>

      <div className="grid grid-2">
        <Card title="Skóre po dnech">
          <DataState state={days}>{(d) => <BarChart title="Skóre disciplíny po dnech" points={d.map((x) => ({ label: x.tradeDate.slice(5), value: x.score }))} />}</DataState>
        </Card>
        <Card title="Vyhodnotit den">
          {message ? <Notice kind={message.kind}>{message.text}</Notice> : null}
          <div className="row">
            <input type="date" value={evalDate} max={today} onChange={(e) => e.target.value && setEvalDate(e.target.value)} aria-label="Den k vyhodnocení" style={{ width: 'auto' }} />
            <button type="button" className="btn" onClick={evaluate}>Vyhodnotit</button>
          </div>
          <p className="muted small">Skóre = 100 − 30 za překročení limitu − 20 za každý revenge obchod − 15 za každé porušení plánu (min. 0).</p>
        </Card>
      </div>

      <Card title="Dny">
        <DataState state={days}>
          {(d) =>
            d.length === 0 ? (
              <Empty>Žádné dny.</Empty>
            ) : (
              <div className="table-wrap">
                <table className="table" aria-label="Disciplína po dnech">
                  <thead><tr><th>Den</th><th className="num">Obchodů</th><th>Limit</th><th>Overtrading</th><th className="num">Revenge</th><th className="num">Mimo plán</th><th className="num">Skóre</th></tr></thead>
                  <tbody>
                    {[...d].reverse().map((x) => (
                      <tr key={x.tradeDate}>
                        <td>{formatDate(x.tradeDate)}</td>
                        <td className="num">{x.tradeCount} / {x.limit}</td>
                        <td>{x.limitReached ? <span className="tag tag-warn">dosažen</span> : '–'}</td>
                        <td>{x.overtrading ? <span className="tag tag-bad">ano</span> : 'ne'}</td>
                        <td className="num">{x.revengeCount}</td>
                        <td className="num">{x.planViolations}</td>
                        <td className="num"><strong>{x.score}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </DataState>
      </Card>

      <Card title="Události">
        <DataState state={events}>
          {(ev) =>
            ev.length === 0 ? (
              <Empty>Žádná porušení pravidel v tomto období.</Empty>
            ) : (
              <ul className="plain" aria-label="Disciplinární události">
                {ev.map((e) => (
                  <li key={e.id}>
                    <span className={`tag ${e.severity >= 3 ? 'tag-bad' : 'tag-warn'}`}>{FINDING_LABELS[e.kind] ?? e.kind}</span>{' '}
                    <strong>{formatDate(e.tradeDate)}</strong> <span className="muted small">({formatDateTime(e.createdAt)})</span>
                    <div className="small">{describe(e)}</div>
                  </li>
                ))}
              </ul>
            )
          }
        </DataState>
      </Card>
    </>
  );
}
