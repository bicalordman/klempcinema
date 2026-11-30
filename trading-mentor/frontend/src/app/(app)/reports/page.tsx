'use client';

import { useState } from 'react';
import { ReportView } from '@/components/report-view';
import { Card, DataState, Empty, Field, Notice, PageHeader } from '@/components/ui';
import { get, post } from '@/lib/api';
import { formatDate, formatMoney, pnlClass } from '@/lib/format';
import { useAsync } from '@/lib/hooks';
import { useSettings } from '@/lib/settings-context';
import type { ReportListItem } from '@/lib/types';

const TYPE_LABELS = { daily: 'Denní', weekly: 'Týdenní', monthly: 'Měsíční' } as const;

export default function ReportsPage() {
  const { today } = useSettings();
  const [type, setType] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [date, setDate] = useState(today);
  const [filter, setFilter] = useState<'' | 'daily' | 'weekly' | 'monthly'>('');
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const list = useAsync(() => get<ReportListItem[]>('/reports', { type: filter }), [filter]);

  const generate = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const out = await post<{ report: ReportListItem }>('/reports/generate', { type, date });
      setMessage({ kind: 'success', text: `${TYPE_LABELS[type]} report ${formatDate(out.report.periodStart)} – ${formatDate(out.report.periodEnd)} vytvořen.` });
      setSelected(out.report.id);
      list.reload();
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Report se nepodařilo vytvořit' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Reporty" subtitle="Denní, týdenní a měsíční přehledy" />
      <Card title="Vytvořit report">
        {message ? <Notice kind={message.kind}>{message.text}</Notice> : null}
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <Field label="Typ">
            <select value={type} onChange={(e) => setType(e.target.value as typeof type)} aria-label="Typ reportu">
              <option value="daily">Denní</option>
              <option value="weekly">Týdenní</option>
              <option value="monthly">Měsíční</option>
            </select>
          </Field>
          <Field label="Datum v období" hint="Report pokryje den, ISO týden nebo měsíc s tímto datem">
            <input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Datum reportu" />
          </Field>
          <div style={{ marginBottom: 12 }}>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={generate}>{busy ? 'Vytvářím…' : 'Vytvořit report'}</button>
          </div>
        </div>
      </Card>

      <div className="grid grid-2">
        <Card title="Uložené reporty" actions={
          <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Filtr typu" style={{ width: 'auto' }}>
            <option value="">Všechny</option>
            <option value="daily">Denní</option>
            <option value="weekly">Týdenní</option>
            <option value="monthly">Měsíční</option>
          </select>
        }>
          <DataState state={list}>
            {(items) =>
              items.length === 0 ? (
                <Empty>Zatím žádné reporty.</Empty>
              ) : (
                <ul className="plain" aria-label="Seznam reportů">
                  {items.map((r) => (
                    <li key={r.id}>
                      <button type="button" className={`btn btn-sm ${selected === r.id ? 'btn-primary' : ''}`} onClick={() => setSelected(r.id)}>
                        {TYPE_LABELS[r.periodType]} {formatDate(r.periodStart)}{r.periodStart !== r.periodEnd ? ` – ${formatDate(r.periodEnd)}` : ''}
                      </button>{' '}
                      <span className={pnlClass(r.metrics.netPnl)}>{formatMoney(r.metrics.netPnl)}</span>{' '}
                      <span className="muted small">{r.metrics.tradeCount} obchodů</span>
                    </li>
                  ))}
                </ul>
              )
            }
          </DataState>
        </Card>
        <div>{selected ? <ReportView id={selected} /> : <Card><Empty>Vyber report ze seznamu nebo nějaký vytvoř.</Empty></Card>}</div>
      </div>
    </>
  );
}

