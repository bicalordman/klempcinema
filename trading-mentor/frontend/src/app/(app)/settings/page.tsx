'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Card, DataState, Empty, Field, Notice, PageHeader } from '@/components/ui';
import { del, get, post, put } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useAsync } from '@/lib/hooks';
import { useSettings } from '@/lib/settings-context';
import type { AgentMeta, AgentRun, MarketEvent, PluginInfo, RagStats, UserSettings } from '@/lib/types';

type Msg = { kind: 'success' | 'error' | 'warn'; text: string } | null;

function SettingsForm() {
  const { settings, reload } = useSettings();
  const [form, setForm] = useState({ timezone: '', accountBalance: '', currency: '', maxTradesPerDay: '3', telegramChatId: '', discordWebhookUrl: '', notifyReports: false });
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState<{ token: string; webhookPath: string } | null>(null);

  useEffect(() => {
    if (!settings) return;
    setForm({
      timezone: settings.timezone,
      accountBalance: String(settings.accountBalance),
      currency: settings.currency,
      maxTradesPerDay: String(settings.maxTradesPerDay),
      telegramChatId: settings.telegramChatId ?? '',
      discordWebhookUrl: settings.discordWebhookUrl ?? '',
      notifyReports: settings.notifyReports,
    });
  }, [settings]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const balance = Number(form.accountBalance.replace(',', '.'));
    if (!(balance > 0)) {
      setMsg({ kind: 'error', text: 'Zůstatek účtu musí být kladné číslo.' });
      return;
    }
    setBusy(true);
    try {
      await put<UserSettings>('/settings', {
        timezone: form.timezone.trim(),
        accountBalance: balance,
        currency: form.currency.trim(),
        maxTradesPerDay: Number(form.maxTradesPerDay),
        telegramChatId: form.telegramChatId.trim(),
        discordWebhookUrl: form.discordWebhookUrl.trim(),
        notifyReports: form.notifyReports,
      });
      setMsg({ kind: 'success', text: 'Nastavení uloženo.' });
      reload();
    } catch (err) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : 'Uložení selhalo' });
    } finally {
      setBusy(false);
    }
  };

  const rotate = async () => {
    if (settings?.hasTradingViewToken && !window.confirm('Nový token zneplatní ten stávající. Pokračovat?')) return;
    try {
      setToken(await post<{ token: string; webhookPath: string }>('/settings/tradingview-token'));
      reload();
    } catch (err) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : 'Token se nepodařilo vytvořit' });
    }
  };

  const testNotify = async () => {
    setMsg(null);
    try {
      const out = await post<{ sent: string[]; failed: { channel: string; error: string }[] }>('/integrations/notify/test');
      if (out.sent.length === 0 && out.failed.length === 0) setMsg({ kind: 'warn', text: 'Není nastaven žádný kanál (Telegram chat ID nebo Discord webhook).' });
      else if (out.failed.length > 0) setMsg({ kind: 'error', text: `Selhalo: ${out.failed.map((f) => `${f.channel} (${f.error})`).join(', ')}.` });
      else setMsg({ kind: 'success', text: `Testovací zpráva odeslána: ${out.sent.join(', ')}.` });
    } catch (err) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : 'Odeslání selhalo' });
    }
  };

  const set = (k: keyof typeof form, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <Card title="Obecné">
      {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}
      <form onSubmit={submit} aria-label="Nastavení">
        <div className="form-grid">
          <Field label="Časová zóna" hint="IANA název, např. Europe/Prague. Určuje, do kterého dne obchod patří."><input value={form.timezone} onChange={(e) => set('timezone', e.target.value)} name="timezone" /></Field>
          <Field label="Zůstatek účtu"><input value={form.accountBalance} inputMode="decimal" onChange={(e) => set('accountBalance', e.target.value)} name="accountBalance" /></Field>
          <Field label="Měna"><input value={form.currency} maxLength={3} onChange={(e) => set('currency', e.target.value.toUpperCase())} name="currency" /></Field>
          <Field label="Max. obchodů za den" hint="Tvrdé maximum je 3. Můžeš si nastavit přísnější limit (1 nebo 2).">
            <select value={form.maxTradesPerDay} onChange={(e) => set('maxTradesPerDay', e.target.value)} name="maxTradesPerDay">
              <option value="1">1</option><option value="2">2</option><option value="3">3</option>
            </select>
          </Field>
          <Field label="Telegram chat ID" hint="Bot token nastavuje provozovatel serveru (TELEGRAM_BOT_TOKEN)."><input value={form.telegramChatId} onChange={(e) => set('telegramChatId', e.target.value)} name="telegramChatId" /></Field>
          <Field label="Discord webhook" hint="Pouze https://discord.com/api/webhooks/…"><input value={form.discordWebhookUrl} onChange={(e) => set('discordWebhookUrl', e.target.value)} name="discordWebhookUrl" type="url" /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={form.notifyReports} onChange={(e) => set('notifyReports', e.target.checked)} name="notifyReports" /> Posílat automatické reporty do nastavených kanálů</label>
        <div className="row">
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Ukládám…' : 'Uložit'}</button>
          <button type="button" className="btn" onClick={testNotify}>Poslat testovací zprávu</button>
        </div>
      </form>

      <h3>TradingView webhook</h3>
      <p className="muted small">Alerty z TradingView se uloží jako tržní kontext pro mentora. Token se zobrazí pouze jednou, na serveru se ukládá jen jeho hash.</p>
      <div className="row">
        <button type="button" className="btn" onClick={rotate}>{settings?.hasTradingViewToken ? 'Vygenerovat nový token' : 'Vygenerovat token'}</button>
        <span className="muted small">{settings?.hasTradingViewToken ? 'Token je nastaven.' : 'Token zatím není vytvořen.'}</span>
      </div>
      {token ? (
        <Notice kind="warn">
          Zkopíruj teď, znovu se nezobrazí. URL webhooku: <code data-testid="tv-webhook">{`${typeof window !== 'undefined' ? window.location.origin : ''}/api${token.webhookPath}`}</code>
        </Notice>
      ) : null}
    </Card>
  );
}

function MarketEvents() {
  const events = useAsync(() => get<MarketEvent[]>('/market/events'), []);
  const { timezone } = useSettings();
  const [title, setTitle] = useState('');
  const [impact, setImpact] = useState<'low' | 'medium' | 'high'>('high');
  const [time, setTime] = useState('');
  const [currency, setCurrency] = useState('');
  const [msg, setMsg] = useState<Msg>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const when = new Date(time);
    if (!title.trim() || Number.isNaN(when.getTime())) {
      setMsg({ kind: 'error', text: 'Zadej název a čas události.' });
      return;
    }
    try {
      await post('/market/events', { kind: 'economic', title: title.trim(), impact, eventTime: when.toISOString(), ...(currency.trim() ? { currency: currency.trim() } : {}) });
      setTitle('');
      setTime('');
      setCurrency('');
      events.reload();
    } catch (err) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : 'Událost se nepodařilo uložit' });
    }
  };

  const remove = async (id: string) => {
    try {
      await del(`/market/events/${id}`);
      events.reload();
    } catch (err) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : 'Smazání selhalo' });
    }
  };

  const refreshNews = async () => {
    setMsg(null);
    try {
      const out = await post<{ newsFetched: number; newsStored: number; tradesLinked: number }>('/integrations/news/refresh');
      setMsg({ kind: 'success', text: `Zprávy: načteno ${out.newsFetched}, nově uloženo ${out.newsStored}, obchodů označeno u zpráv: ${out.tradesLinked}.` });
      events.reload();
    } catch (err) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : 'Aktualizace selhala' });
    }
  };

  return (
    <Card title="Ekonomický kalendář a zprávy" actions={<button type="button" className="btn btn-sm" onClick={refreshNews}>Načíst zprávy a přepočítat blízkost zpráv</button>}>
      <p className="muted small">Události se ručně zadávají sem. Vzdálení poskytovatelé kalendáře: NOT IMPLEMENTED. Zprávy z RSS se načítají z kanálů nastavených provozovatelem (NEWS_RSS_FEEDS).</p>
      {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}
      <form onSubmit={add} aria-label="Nová událost" className="row" style={{ alignItems: 'flex-end' }}>
        <Field label="Název"><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} name="eventTitle" /></Field>
        <Field label="Dopad">
          <select value={impact} onChange={(e) => setImpact(e.target.value as typeof impact)} name="eventImpact"><option value="high">vysoký</option><option value="medium">střední</option><option value="low">nízký</option></select>
        </Field>
        <Field label="Čas"><input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} name="eventTime" /></Field>
        <Field label="Měna"><input value={currency} maxLength={8} onChange={(e) => setCurrency(e.target.value.toUpperCase())} name="eventCurrency" style={{ width: 90 }} /></Field>
        <div style={{ marginBottom: 12 }}><button type="submit" className="btn">Přidat</button></div>
      </form>
      <DataState state={events}>
        {(list) =>
          list.length === 0 ? (
            <Empty>V okně posledních 7 a příštích 14 dnů nejsou žádné události.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table" aria-label="Události">
                <thead><tr><th>Čas</th><th>Typ</th><th>Název</th><th>Dopad</th><th>Měna</th><th /></tr></thead>
                <tbody>
                  {list.map((e) => (
                    <tr key={e.id}>
                      <td>{formatDateTime(e.eventTime, timezone)}</td>
                      <td>{e.kind}</td>
                      <td>{e.title}</td>
                      <td><span className={`tag ${e.impact === 'high' ? 'tag-bad' : e.impact === 'medium' ? 'tag-warn' : ''}`}>{e.impact}</span></td>
                      <td>{e.currency ?? '–'}</td>
                      <td><button type="button" className="btn btn-sm btn-danger" onClick={() => void remove(e.id)}>Smazat</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </DataState>
    </Card>
  );
}

function SystemInfo() {
  const agents = useAsync(() => get<AgentMeta[]>('/agents'), []);
  const runs = useAsync(() => get<AgentRun[]>('/agents/runs'), []);
  const plugins = useAsync(() => get<PluginInfo[]>('/integrations/plugins'), []);
  const rag = useAsync(() => get<RagStats>('/rag/stats'), []);
  const [msg, setMsg] = useState<Msg>(null);
  const { timezone } = useSettings();

  const reindex = async () => {
    setMsg(null);
    try {
      const out = await post<{ total: number }>('/rag/reindex');
      setMsg({ kind: 'success', text: `Paměť mentora přeindexována (${out.total} dokumentů).` });
      rag.reload();
    } catch (err) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : 'Reindexace selhala' });
    }
  };

  return (
    <>
      <div className="grid grid-2">
        <Card title="Paměť mentora (Qdrant)" actions={<button type="button" className="btn btn-sm" onClick={reindex}>Přeindexovat z databáze</button>}>
          {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}
          <DataState state={rag}>
            {(r) => (
              <>
                <p>Dokumentů: <strong>{r.documents}</strong>, vektorů: <strong>{r.points}</strong>.</p>
                <ul className="plain">{Object.entries(r.byKind).map(([k, v]) => <li key={k}>{k}: {v}</li>)}</ul>
                <p className="muted small">Vyhledávání je lexikální (hashované n-gramy). Neuronové embeddingy: NOT IMPLEMENTED.</p>
              </>
            )}
          </DataState>
        </Card>
        <Card title="Pluginy">
          <DataState state={plugins}>
            {(list) => (
              <ul className="plain" aria-label="Pluginy">
                {list.map((p) => (
                  <li key={p.interface}>
                    <strong>{p.interface}</strong> <span className={`tag ${p.status === 'available' ? 'tag-good' : 'tag-bad'}`}>{p.status === 'available' ? 'dostupný' : 'NOT IMPLEMENTED'}</span>
                    <div className="muted small">{p.note}</div>
                  </li>
                ))}
              </ul>
            )}
          </DataState>
        </Card>
      </div>
      <div className="grid grid-2">
        <Card title="Agenti">
          <DataState state={agents}>
            {(list) => (
              <ul className="plain" aria-label="Agenti">
                {list.map((a) => (
                  <li key={a.name}>
                    <strong>{a.name}</strong>
                    <div className="muted small">{a.responsibility}</div>
                  </li>
                ))}
              </ul>
            )}
          </DataState>
        </Card>
        <Card title="Poslední běhy agentů" actions={<button type="button" className="btn btn-sm" onClick={runs.reload}>Obnovit</button>}>
          <DataState state={runs}>
            {(list) =>
              list.length === 0 ? (
                <Empty>Zatím žádné běhy.</Empty>
              ) : (
                <ul className="plain" aria-label="Běhy agentů">
                  {list.slice(0, 12).map((r) => (
                    <li key={r.id}>
                      <span className={`tag ${r.status === 'succeeded' ? 'tag-good' : r.status === 'failed' ? 'tag-bad' : ''}`}>{r.status}</span> {r.agent}{' '}
                      <span className="muted small">{formatDateTime(r.startedAt, timezone)}</span>
                      {r.error ? <div className="small neg">{r.error}</div> : null}
                    </li>
                  ))}
                </ul>
              )
            }
          </DataState>
        </Card>
      </div>
    </>
  );
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Nastavení" subtitle="Účet, limity, integrace a stav systému" />
      <SettingsForm />
      <MarketEvents />
      <SystemInfo />
    </>
  );
}
