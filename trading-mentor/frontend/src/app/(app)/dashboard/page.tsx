'use client';

import Link from 'next/link';
import { useState } from 'react';
import { BarChart, LineChart } from '@/components/charts';
import { LimitBanner } from '@/components/limit-banner';
import { Card, DataState, Empty, Notice, PageHeader, ScoreBar, Stat } from '@/components/ui';
import { get, post } from '@/lib/api';
import { addDays, formatDate, formatMoney, formatNumber, formatPercent, pnlClass } from '@/lib/format';
import { useAsync } from '@/lib/hooks';
import { useSettings } from '@/lib/settings-context';
import type { AnalysisOverview, DayStatus, DisciplineSummary, MorningBriefing, PsychologyProfile } from '@/lib/types';

export default function DashboardPage() {
  const { today, currency } = useSettings();
  const from = addDays(today, -29);
  const status = useAsync(() => get<DayStatus>('/discipline/status'), []);
  const overview = useAsync(() => get<AnalysisOverview>('/analysis/overview', { from, to: today }), [from, today]);
  const discipline = useAsync(() => get<DisciplineSummary>('/discipline/summary', { from, to: today }), [from, today]);
  const profile = useAsync(() => get<PsychologyProfile>('/psychology/profile'), []);
  const briefing = useAsync(() => get<MorningBriefing>('/agents/morning/latest'), []);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);

  const runMorning = async () => {
    setRunning(true);
    setRunError(null);
    try {
      await post<MorningBriefing>('/agents/morning/run', { date: today });
      briefing.reload();
      status.reload();
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Ranní přehled se nepodařilo vytvořit');
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <PageHeader title="Přehled" subtitle={`Posledních 30 dní do ${formatDate(today)}`} actions={<Link href="/journal" className="btn btn-primary">Zapsat obchod</Link>} />

      <DataState state={status}>{(s) => <LimitBanner status={s} />}</DataState>

      <DataState state={overview}>
        {(o) => (
          <>
            <Card title="Výkonnost">
              <div className="stats">
                <Stat label="Obchodů" value={o.metrics.tradeCount} />
                <Stat label="Čistý výsledek" value={formatMoney(o.metrics.netPnl, currency)} tone={pnlClass(o.metrics.netPnl) as 'pos' | 'neg' | ''} />
                <Stat label="Úspěšnost" value={formatPercent(o.metrics.winRate)} />
                <Stat label="Profit factor" value={formatNumber(o.metrics.profitFactor)} />
                <Stat label="Očekávání / obchod" value={formatMoney(o.metrics.expectancy)} tone={pnlClass(o.metrics.expectancy) as 'pos' | 'neg' | ''} />
                <Stat label="Max. pokles" value={formatNumber(o.metrics.maxDrawdown)} />
              </div>
            </Card>
            <div className="grid grid-2">
              <Card title="Kapitálová křivka">
                <LineChart title="Kumulativní výsledek" points={o.equity.map((p) => ({ label: p.tradeDate.slice(5), value: p.cumulative }))} />
              </Card>
              <Card title="Denní výsledek">
                <BarChart title="Denní výsledek" points={o.daily.map((d) => ({ label: d.tradeDate.slice(5), value: d.pnl }))} />
              </Card>
            </div>
          </>
        )}
      </DataState>

      <div className="grid grid-2">
        <Card title="Disciplína" actions={<Link href="/discipline">Detail</Link>}>
          <DataState state={discipline}>
            {(d) =>
              d.tradingDays === 0 ? (
                <Empty>Zatím žádné obchodní dny v tomto období.</Empty>
              ) : (
                <div className="stats">
                  <Stat label="Průměrné skóre" value={d.averageScore === null ? '–' : Math.round(d.averageScore)} hint="z 100" />
                  <Stat label="Dny s limitem" value={`${d.limitReachedDays} / ${d.tradingDays}`} />
                  <Stat label="Revenge obchody" value={d.revengeTrades} tone={d.revengeTrades > 0 ? 'neg' : ''} />
                  <Stat label="Porušení plánu" value={d.planViolations} tone={d.planViolations > 0 ? 'neg' : ''} />
                </div>
              )
            }
          </DataState>
        </Card>

        <Card title="Psychologický profil" actions={<Link href="/psychology">Detail</Link>}>
          <DataState state={profile} empty={(_, status) => (status === 404 ? <Empty>Profil vznikne po prvním zapsaném obchodu.</Empty> : null)}>
            {(p) => (
              <>
                <ScoreBar label="Disciplína" value={p.discipline} />
                <ScoreBar label="Trpělivost" value={p.patience} />
                <ScoreBar label="Impulzivita" value={p.impulsivity} inverse />
                <ScoreBar label="Konzistence" value={p.consistency} />
              </>
            )}
          </DataState>
        </Card>
      </div>

      <Card title="Ranní přehled" actions={<button type="button" className="btn" onClick={runMorning} disabled={running}>{running ? 'Připravuji…' : 'Vytvořit pro dnešek'}</button>}>
        {runError ? <Notice kind="error">{runError}</Notice> : null}
        <DataState state={briefing} empty={(_, status) => (status === 404 ? <Empty>Ranní přehled zatím nebyl vytvořen.</Empty> : null)}>
          {(b) => (
            <>
              <p className="muted small">Přehled pro {formatDate(b.date)}</p>
              <div className="pre" data-testid="briefing-text">{b.text}</div>
              {b.upcomingEvents.length > 0 ? (
                <ul className="bullets">
                  {b.upcomingEvents.map((e) => (
                    <li key={`${e.time}-${e.title}`}>{e.title} ({e.impact}{e.currency ? `, ${e.currency}` : ''})</li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </DataState>
      </Card>
    </>
  );
}

