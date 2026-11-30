'use client';

import { useState } from 'react';
import { Card, DataState, Empty, Notice, PageHeader } from '@/components/ui';
import { get, post } from '@/lib/api';
import { formatMoney, formatNumber, formatPercent, pnlClass } from '@/lib/format';
import { useAsync } from '@/lib/hooks';
import type { DiscoveredPatterns, PatternBucket, RankedPattern } from '@/lib/types';

const CONFIDENCE = { low: 'nízká jistota', medium: 'střední jistota', high: 'vysoká jistota' } as const;

function BucketTable({ rows, caption }: { rows: PatternBucket[]; caption: string }) {
  if (rows.length === 0) return <Empty>Zatím málo dat (alespoň 3 obchody v kategorii).</Empty>;
  return (
    <div className="table-wrap">
      <table className="table" aria-label={caption}>
        <thead><tr><th>Skupina</th><th className="num">Obchodů</th><th className="num">Výsledek</th><th className="num">Úspěšnost</th><th className="num">Očekávání</th><th>Spolehlivost</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td>{r.label}</td>
              <td className="num">{r.trades}</td>
              <td className={`num ${pnlClass(r.netPnl)}`}>{formatMoney(r.netPnl)}</td>
              <td className="num">{formatPercent(r.winRate)}</td>
              <td className={`num ${pnlClass(r.expectancy)}`}>{formatMoney(r.expectancy)}</td>
              <td><span className="tag">{CONFIDENCE[r.confidence]}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Ranked({ title, data }: { title: string; data: RankedPattern }) {
  return (
    <Card title={title}>
      <h3>Nejlepší</h3>
      <BucketTable rows={data.best} caption={`${title}: nejlepší`} />
      <h3>Nejslabší</h3>
      <BucketTable rows={data.worst} caption={`${title}: nejslabší`} />
      <details style={{ marginTop: 10 }}>
        <summary className="small muted">Všechny skupiny ({data.all.length})</summary>
        <BucketTable rows={data.all} caption={`${title}: všechny`} />
      </details>
    </Card>
  );
}

export default function PatternsPage() {
  const patterns = useAsync(() => get<DiscoveredPatterns>('/patterns'), []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const refresh = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await post('/patterns/refresh');
      setMessage({ kind: 'success', text: 'Vzory přepočítány a uloženy do paměti mentora.' });
      patterns.reload();
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Přepočet selhal' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Vzory" subtitle="Nejlepší a nejhorší hodiny, dny a setupy, vliv zpráv a počtu obchodů" actions={<button type="button" className="btn" disabled={busy} onClick={refresh}>{busy ? 'Přepočítávám…' : 'Přepočítat a uložit'}</button>} />
      {message ? <Notice kind={message.kind}>{message.text}</Notice> : null}
      <DataState state={patterns}>
        {(p) =>
          p.sampleSize === 0 ? (
            <Card><Empty>Zatím nejsou uzavřené obchody, ze kterých by šlo vzory odvodit.</Empty></Card>
          ) : (
            <>
              <p className="muted small">Vzorek: {p.sampleSize} uzavřených obchodů. Výsledky na malých vzorcích jsou orientační, proto je u každé skupiny uvedena spolehlivost.</p>
              <div className="grid grid-2">
                <Ranked title="Hodiny" data={p.hours} />
                <Ranked title="Dny v týdnu" data={p.weekdays} />
                <Ranked title="Setupy" data={p.setups} />
                <Card title="Vliv zpráv">
                  <p>{p.newsImpact.verdict}</p>
                  <div className="stats">
                    <div className="stat"><div className="stat-label">Kolem zpráv</div><div className="stat-value">{p.newsImpact.nearNews ? `${p.newsImpact.nearNews.trades} obchodů` : '–'}</div><div className="stat-hint">očekávání {p.newsImpact.nearNews ? formatMoney(p.newsImpact.nearNews.expectancy) : '–'}</div></div>
                    <div className="stat"><div className="stat-label">Ostatní</div><div className="stat-value">{p.newsImpact.otherTrades ? `${p.newsImpact.otherTrades.trades} obchodů` : '–'}</div><div className="stat-hint">očekávání {p.newsImpact.otherTrades ? formatMoney(p.newsImpact.otherTrades.expectancy) : '–'}</div></div>
                    <div className="stat"><div className="stat-label">Rozdíl</div><div className="stat-value">{formatNumber(p.newsImpact.expectancyDelta)}</div></div>
                  </div>
                </Card>
              </div>
              <Card title="Vliv počtu obchodů za den">
                <p>{p.tradeCountImpact.verdict}</p>
                <BucketTable rows={p.tradeCountImpact.buckets} caption="Pořadí obchodu v dni" />
              </Card>
            </>
          )
        }
      </DataState>
    </>
  );
}
