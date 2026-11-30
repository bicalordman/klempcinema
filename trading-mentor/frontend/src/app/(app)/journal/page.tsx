'use client';

import { useState } from 'react';
import { CsvImport } from '@/components/csv-import';
import { JournalEntryEditor } from '@/components/journal-entry-editor';
import { LimitBanner } from '@/components/limit-banner';
import { TradeForm } from '@/components/trade-form';
import { Card, DataState, Empty, Notice, PageHeader } from '@/components/ui';
import { del, get } from '@/lib/api';
import { addDays, emotionLabel, formatDateTime, formatMoney, formatNumber, pnlClass } from '@/lib/format';
import { useAsync } from '@/lib/hooks';
import { useSettings } from '@/lib/settings-context';
import type { DayStatus, Trade, TradeList } from '@/lib/types';

type Tab = 'trades' | 'new' | 'entry' | 'import';
const PAGE_SIZE = 25;

export default function JournalPage() {
  const { today, timezone, currency } = useSettings();
  const [tab, setTab] = useState<Tab>('trades');
  const [filters, setFilters] = useState({ from: addDays(today, -89), to: today, instrument: '', setup: '' });
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<Trade | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const status = useAsync(() => get<DayStatus>('/discipline/status'), []);
  const trades = useAsync(
    () => get<TradeList>('/journal/trades', { from: filters.from, to: filters.to, instrument: filters.instrument.trim().toUpperCase(), setup: filters.setup.trim(), limit: PAGE_SIZE, offset }),
    [filters.from, filters.to, filters.instrument, filters.setup, offset],
  );

  const refresh = () => {
    trades.reload();
    status.reload();
  };

  const remove = async (t: Trade) => {
    if (!window.confirm(`Smazat obchod ${t.instrument} z ${formatDateTime(t.openedAt, timezone)}?`)) return;
    setDeleteError(null);
    try {
      await del(`/journal/trades/${t.id}`);
      refresh();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Smazání selhalo');
    }
  };

  const tabs: [Tab, string][] = [['trades', 'Obchody'], ['new', 'Nový obchod'], ['entry', 'Denní záznam'], ['import', 'Import CSV']];

  return (
    <>
      <PageHeader title="Deník" subtitle="Obchody, denní záznamy a import z CSV" />
      <DataState state={status}>{(s) => <LimitBanner status={s} />}</DataState>

      <div className="tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setEditing(null); }}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'new' ? (
        <Card title="Zapsat obchod">
          <TradeForm onSaved={refresh} />
        </Card>
      ) : null}

      {tab === 'entry' ? (
        <Card title="Denní záznam">
          <JournalEntryEditor initialDate={today} />
        </Card>
      ) : null}

      {tab === 'import' ? (
        <Card title="Import z CSV">
          <CsvImport onImported={refresh} />
        </Card>
      ) : null}

      {tab === 'trades' ? (
        <>
          {editing ? (
            <Card title={`Upravit obchod ${editing.instrument}`}>
              <TradeForm trade={editing} onSaved={() => { setEditing(null); refresh(); }} onCancel={() => setEditing(null)} />
            </Card>
          ) : null}
          <Card title="Obchody">
            <div className="row" style={{ marginBottom: 12 }}>
              <label className="field inline"><span className="field-label">Od</span><input type="date" value={filters.from} onChange={(e) => { setOffset(0); e.target.value && setFilters({ ...filters, from: e.target.value }); }} aria-label="Od" /></label>
              <label className="field inline"><span className="field-label">Do</span><input type="date" value={filters.to} onChange={(e) => { setOffset(0); e.target.value && setFilters({ ...filters, to: e.target.value }); }} aria-label="Do" /></label>
              <label className="field inline"><span className="field-label">Instrument</span><input value={filters.instrument} onChange={(e) => { setOffset(0); setFilters({ ...filters, instrument: e.target.value }); }} aria-label="Instrument" /></label>
              <label className="field inline"><span className="field-label">Setup</span><input value={filters.setup} onChange={(e) => { setOffset(0); setFilters({ ...filters, setup: e.target.value }); }} aria-label="Setup" /></label>
            </div>
            {deleteError ? <Notice kind="error">{deleteError}</Notice> : null}
            <DataState state={trades}>
              {(list) =>
                list.items.length === 0 ? (
                  <Empty>V tomto výběru nejsou žádné obchody.</Empty>
                ) : (
                  <>
                    <div className="table-wrap">
                      <table className="table" aria-label="Seznam obchodů">
                        <thead>
                          <tr>
                            <th>Čas</th><th>Instrument</th><th>Směr</th><th>Setup</th>
                            <th className="num">Vstup</th><th className="num">Výstup</th><th className="num">Výsledek</th><th className="num">R</th>
                            <th>Emoce</th><th>Příznaky</th><th />
                          </tr>
                        </thead>
                        <tbody>
                          {list.items.map((t) => (
                            <tr key={t.id}>
                              <td>{formatDateTime(t.openedAt, timezone)}</td>
                              <td>{t.instrument}</td>
                              <td>{t.direction}</td>
                              <td>{t.setup ?? '–'}</td>
                              <td className="num">{formatNumber(t.entryPrice, 6)}</td>
                              <td className="num">{formatNumber(t.exitPrice, 6)}</td>
                              <td className={`num ${pnlClass(t.pnl)}`}>{t.status === 'open' ? 'otevřený' : formatMoney(t.pnl, currency)}</td>
                              <td className="num">{formatNumber(t.rMultiple)}</td>
                              <td>{emotionLabel(t.emotionBefore)}</td>
                              <td>
                                {t.overLimit ? <span className="tag tag-bad">nad limit</span> : null}
                                {!t.followedPlan ? <span className="tag tag-warn">mimo plán</span> : null}
                                {t.nearNews ? <span className="tag">zprávy</span> : null}
                              </td>
                              <td>
                                <button type="button" className="btn btn-sm" onClick={() => setEditing(t)}>Upravit</button>{' '}
                                <button type="button" className="btn btn-sm btn-danger" onClick={() => void remove(t)}>Smazat</button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="row" style={{ marginTop: 12 }}>
                      <span className="muted small">
                        {offset + 1}–{offset + list.items.length} z {list.total}
                      </span>
                      <span className="spacer" />
                      <button type="button" className="btn btn-sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Novější</button>
                      <button type="button" className="btn btn-sm" disabled={offset + PAGE_SIZE >= list.total} onClick={() => setOffset(offset + PAGE_SIZE)}>Starší</button>
                    </div>
                  </>
                )
              }
            </DataState>
          </Card>
        </>
      ) : null}
    </>
  );
}
