'use client';

import { useState } from 'react';
import { MultiLineChart } from '@/components/charts';
import { Card, DataState, Empty, Notice, PageHeader, RangePicker, Range, ScoreBar } from '@/components/ui';
import { get, post } from '@/lib/api';
import { addDays, formatDateTime } from '@/lib/format';
import { useAsync } from '@/lib/hooks';
import { useSettings } from '@/lib/settings-context';
import type { PsychologyProfile, PsychologySnapshot, ScoreKey } from '@/lib/types';

const SCORES: { key: ScoreKey; label: string; inverse?: boolean; color: string; hint: string }[] = [
  { key: 'discipline', label: 'Disciplína', color: '#2563eb', hint: 'Dodržování limitu, plánu a absence revenge obchodů.' },
  { key: 'patience', label: 'Trpělivost', color: '#16a34a', hint: 'Odstup mezi obchody a držení pozic.' },
  { key: 'impulsivity', label: 'Impulzivita', inverse: true, color: '#dc2626', hint: 'Podíl impulzivních emocí a rychlých vstupů. Nižší je lepší.' },
  { key: 'consistency', label: 'Konzistence', color: '#9333ea', hint: 'Stabilita velikosti pozic a rizika.' },
  { key: 'riskTolerance', label: 'Tolerance rizika', color: '#f59e0b', hint: 'Průměrné riziko na obchod vůči účtu.' },
];

const RISK_LABELS = { conservative: 'konzervativní', moderate: 'střední', aggressive: 'agresivní' } as const;
const DIRECTION_LABELS = { improving: 'zlepšuje se', declining: 'zhoršuje se', stable: 'stabilní' } as const;

export default function PsychologyPage() {
  const { today } = useSettings();
  const [range, setRange] = useState<Range>({ from: addDays(today, -89), to: today });
  const profile = useAsync(() => get<PsychologyProfile>('/psychology/profile'), []);
  const snaps = useAsync(() => get<PsychologySnapshot[]>('/psychology/snapshots', range), [range.from, range.to]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rebuild = async () => {
    setBusy(true);
    setError(null);
    try {
      await post('/psychology/rebuild');
      profile.reload();
      snaps.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Přepočet selhal');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Psychologie" subtitle="Dlouhodobý profil z denních snímků" actions={<button type="button" className="btn" disabled={busy} onClick={rebuild}>{busy ? 'Přepočítávám…' : 'Přepočítat profil'}</button>} />
      {error ? <Notice kind="error">{error}</Notice> : null}

      <DataState state={profile} empty={(_, status) => (status === 404 ? <Card><Empty>Profil zatím neexistuje. Zapiš první obchod a profil se vytvoří automaticky.</Empty></Card> : null)}>
        {(p) => (
          <div className="grid grid-2">
            <Card title="Profil">
              {SCORES.map((s) => (
                <ScoreBar key={s.key} label={s.label} value={p[s.key]} inverse={s.inverse} hint={s.hint} delta={p.trend ? p.trend[s.key] : null} />
              ))}
              <p className="small">
                Přístup k riziku: <strong>{RISK_LABELS[p.riskLabel]}</strong>. Počet snímků: {p.snapshotsCount}.
                {p.updatedAt ? <span className="muted"> Aktualizováno {formatDateTime(p.updatedAt)}.</span> : null}
              </p>
            </Card>
            <Card title="Trend a poznatky">
              {p.trend ? (
                <ul className="plain" aria-label="Trend">
                  {SCORES.map((s) => (
                    <li key={s.key}>
                      {s.label}: <strong>{DIRECTION_LABELS[p.trend!.direction[s.key]]}</strong>
                      {p.trend![s.key] !== 0 ? <span className="muted"> ({p.trend![s.key] > 0 ? '+' : ''}{p.trend![s.key]})</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">Trend se zobrazí po alespoň deseti obchodních dnech.</p>
              )}
              <h3>Poznatky</h3>
              <ul className="bullets" aria-label="Poznatky">
                {p.insights.map((i) => <li key={i}>{i}</li>)}
              </ul>
            </Card>
          </div>
        )}
      </DataState>

      <Card title="Vývoj skóre" actions={<RangePicker value={range} onChange={setRange} today={today} />}>
        <DataState state={snaps}>
          {(s) =>
            s.length === 0 ? (
              <Empty>V tomto období nejsou žádné denní snímky.</Empty>
            ) : (
              <MultiLineChart
                title="Vývoj psychologických skóre"
                labels={s.map((x) => x.snapshotDate.slice(5))}
                series={SCORES.map((sc) => ({ name: sc.label, color: sc.color, values: s.map((x) => x[sc.key]) }))}
              />
            )
          }
        </DataState>
      </Card>
    </>
  );
}
