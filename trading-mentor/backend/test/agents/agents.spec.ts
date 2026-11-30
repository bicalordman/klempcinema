import http from 'http';
import { AddressInfo } from 'net';
import { AgentRunner } from '../../src/agents/agent-runner';
import { AgentsService } from '../../src/agents/agents.service';
import { DisciplineAgent } from '../../src/agents/discipline.agent';
import { JournalAgent } from '../../src/agents/journal.agent';
import { MorningAgent } from '../../src/agents/morning.agent';
import { NewsAgent } from '../../src/agents/news.agent';
import { PatternAgent } from '../../src/agents/pattern.agent';
import { PsychologyAgent } from '../../src/agents/psychology.agent';
import { ReportingAgent } from '../../src/agents/reporting.agent';
import { PLUGINS } from '../../src/plugins/interfaces';
import { RssNewsPlugin } from '../../src/plugins/rss-news.plugin';
import { RagService } from '../../src/rag/rag.service';
import { createTestApp, seedHistory, TestApp, TestUser, trade } from '../helpers/app';

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title>
<item><title>ECB holds rates steady</title><link>https://example.com/ecb</link><description>&lt;p&gt;Central bank keeps the deposit rate&lt;/p&gt;</description><pubDate>Mon, 05 Jan 2026 08:05:00 GMT</pubDate><guid>ecb-1</guid></item>
<item><title>Oil jumps on supply fears</title><link>https://example.com/oil</link><description>Crude rallies</description><pubDate>Tue, 06 Jan 2026 10:00:00 GMT</pubDate><guid>oil-1</guid></item>
<item><title>javascript link is dropped</title><link>javascript:alert(1)</link><pubDate>Tue, 06 Jan 2026 11:00:00 GMT</pubDate><guid>js-1</guid></item>
</channel></rss>`;

describe('agents', () => {
  let t: TestApp;
  let feed: http.Server;
  let u: TestUser;
  let runner: AgentRunner;
  let rag: RagService;
  let agents: AgentsService;

  beforeAll(async () => {
    feed = http.createServer((req, res) => {
      if (req.url === '/feed.xml') res.writeHead(200, { 'content-type': 'application/rss+xml' }).end(RSS);
      else res.writeHead(404).end();
    });
    await new Promise<void>((r) => feed.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(feed.address() as AddressInfo).port}/feed.xml`;
    t = await createTestApp((b) => b.overrideProvider(PLUGINS.news).useValue(new RssNewsPlugin([url, 'http://127.0.0.1:1/unreachable.xml'])));
    runner = t.app.get(AgentRunner);
    rag = t.app.get(RagService);
    agents = t.app.get(AgentsService);
    u = await t.register();
    await seedHistory(u);
  });
  afterAll(async () => {
    await t.close();
    await new Promise((r) => feed.close(r));
  });

  describe('registry and audit trail', () => {
    it('exposes the seven agents with documented responsibility, inputs, outputs and routes', async () => {
      const list = (await u.agent.get('/agents').expect(200)).body;
      expect(list.map((a: any) => a.name).sort()).toEqual(['discipline', 'journal', 'morning', 'news', 'pattern', 'psychology', 'reporting']);
      for (const a of list) {
        expect(a.responsibility.length).toBeGreaterThan(40);
        expect(Object.keys(a.inputs).length).toBeGreaterThan(0);
        expect(Object.keys(a.outputs).length).toBeGreaterThan(0);
        expect(a.http.length).toBeGreaterThan(0);
      }
    });

    it('records every run in agent_runs and keeps them per user', async () => {
      const x = await t.register();
      await x.agent.post('/agents/pattern/run').send({}).expect(201);
      const runs = (await x.agent.get('/agents/runs').expect(200)).body;
      expect(runs[0]).toMatchObject({ agent: 'pattern', status: 'succeeded' });
      expect(runs[0].finishedAt).toBeTruthy();
      const other = await t.register();
      expect((await other.agent.get('/agents/runs').expect(200)).body).toEqual([]);
    });

    it('records failures with the error message and rethrows', async () => {
      const x = await t.register();
      await x.agent.post('/agents/discipline/run').send({ date: '2026-02-30' }).expect(400);
      await expect(runner.exec(t.app.get(DisciplineAgent), { userId: x.id, date: '2026-02-30' })).rejects.toBeDefined();
      const row = await t.db.one<{ status: string; error: string }>(`SELECT status, error FROM agent_runs WHERE user_id = $1 AND status = 'failed'`, [x.id]);
      expect(row?.error).toBeTruthy();
    });

    it('validates agent names and parameters', async () => {
      await u.agent.post('/agents/nope/run').send({}).expect(404);
      await u.agent.post('/agents/reporting/run').send({ type: 'yearly' }).expect(400);
      await u.agent.post('/agents/morning/run').send({ date: 'tomorrow' }).expect(400);
      await u.agent.post('/agents/news/run').send({ from: 'x' }).expect(400);
      await u.agent.post('/agents/journal/run').send({}).expect(400);
    });
  });

  describe('JournalAgent', () => {
    it('records a trade, reviews it, re-evaluates discipline and psychology and indexes it in RAG', async () => {
      const x = await t.register();
      const out = await runner.exec(t.app.get(JournalAgent), {
        action: 'record',
        userId: x.id,
        trade: {
          instrument: 'GBPUSD', direction: 'SHORT', setup: 'Breakout', openedAt: new Date('2026-02-03T08:00:00Z'), closedAt: new Date('2026-02-03T08:20:00Z'),
          entryPrice: 1.25, exitPrice: 1.24, size: 10000, riskAmount: 100, emotionBefore: 'calm', confidence: 4, followedPlan: true,
        },
      });
      if (out.action !== 'record') throw new Error('unexpected action');
      expect(out.trade.pnl).toBeCloseTo(100, 5);
      expect(out.trade.rMultiple).toBeCloseTo(1, 5);
      expect(out.trade.tradeDate).toBe('2026-02-03');
      expect(out.review.outcome).toBe('win');
      expect(out.discipline).toMatchObject({ tradeCount: 1, limitReached: false });
      expect(out.psychology).not.toBeNull();
      const hits = await rag.search(x.id, 'GBPUSD Breakout', { kinds: ['journal'] });
      expect(hits[0].sourceId).toBe(`trade:${out.trade.id}`);
    });

    it('enforces the daily limit with the exact message and supports acknowledged overrides', async () => {
      const x = await t.register();
      const agent = t.app.get(JournalAgent);
      const base = { instrument: 'EURUSD', direction: 'LONG' as const, entryPrice: 1.1, exitPrice: 1.101, size: 1000, followedPlan: true };
      for (const h of [8, 9, 10]) {
        await runner.exec(agent, { action: 'record', userId: x.id, trade: { ...base, openedAt: new Date(`2026-02-04T${String(h).padStart(2, '0')}:00:00Z`), closedAt: new Date(`2026-02-04T${String(h).padStart(2, '0')}:10:00Z`) } });
      }
      const fourth = { ...base, openedAt: new Date('2026-02-04T11:00:00Z'), closedAt: new Date('2026-02-04T11:10:00Z') };
      await expect(runner.exec(agent, { action: 'record', userId: x.id, trade: fourth })).rejects.toMatchObject({ response: { code: 'DAILY_LIMIT_REACHED', message: 'Dnešní limit dosažen.' } });
      const out = await runner.exec(agent, { action: 'record', userId: x.id, trade: fourth, acknowledgeOverLimit: true });
      if (out.action !== 'record') throw new Error('unexpected action');
      expect(out.trade.overLimit).toBe(true);
      expect(out.discipline?.findings.map((f) => f.kind)).toContain('LIMIT_EXCEEDED');
      const failed = await t.db.one<{ c: string }>(`SELECT count(*) AS c FROM agent_runs WHERE user_id = $1 AND status = 'failed'`, [x.id]);
      expect(Number(failed?.c)).toBe(1);
    });

    it('updates, deletes and imports with consistent derived data', async () => {
      const x = await t.register();
      const agent = t.app.get(JournalAgent);
      const csv = 'symbol,side,open_time,close_time,open_price,close_price,qty,ticket\nEURUSD,buy,2026-03-02T09:00:00Z,2026-03-02T09:30:00Z,1.1,1.102,10000,A1';
      const imp = await runner.exec(agent, { action: 'import', userId: x.id, pluginId: 'generic-csv', content: csv });
      if (imp.action !== 'import') throw new Error('unexpected action');
      expect(imp).toMatchObject({ rowsTotal: 1, rowsImported: 1, rowsSkipped: 0 });
      const run = await t.db.one<{ input: { content: string } }>(`SELECT input FROM agent_runs WHERE user_id = $1 AND agent = 'journal'`, [x.id]);
      expect(run?.input.content).toMatch(/^\[\d+ chars\]$/);

      const list = (await x.agent.get('/journal/trades').expect(200)).body.items;
      const upd = await runner.exec(agent, { action: 'update', userId: x.id, tradeId: list[0].id, patch: { exitPrice: 1.098 } });
      if (upd.action !== 'update') throw new Error('unexpected action');
      expect(upd.trade.pnl).toBeLessThan(0);
      expect(upd.discipline?.tradeCount).toBe(1);

      const del = await runner.exec(agent, { action: 'delete', userId: x.id, tradeId: list[0].id });
      expect(del).toMatchObject({ action: 'delete', deleted: true, discipline: null });
      expect((await rag.stats(x.id)).byKind.journal ?? 0).toBe(0);
    });

    it('stores a daily journal entry and indexes it', async () => {
      const x = await t.register();
      const out = await runner.exec(t.app.get(JournalAgent), { action: 'entry', userId: x.id, date: '2026-02-05', entry: { preMarketPlan: 'Čekat na pullback k EMA', mood: 4 } });
      if (out.action !== 'entry') throw new Error('unexpected action');
      expect(out.entry).toMatchObject({ entryDate: '2026-02-05', mood: 4 });
      expect((await rag.search(x.id, 'pullback EMA'))[0].text).toMatch(/pullback/);
    });
  });

  describe('DisciplineAgent', () => {
    it('evaluates a day: score, findings and a RAG summary', async () => {
      const out = (await u.agent.post('/agents/discipline/run').send({ date: '2026-01-06' }).expect(201)).body;
      expect(out.date).toBe('2026-01-06');
      expect(out.evaluation).toMatchObject({ tradeCount: 3, limitReached: true });
      expect(out.evaluation.findings.map((f: any) => f.kind)).toEqual(expect.arrayContaining(['REVENGE_TRADING']));
      expect(out.evaluation.score).toBeLessThan(100);
      const hits = await rag.search(u.id, 'disciplína revenge 2026-01-06', { kinds: ['summary'] });
      expect(hits.some((h) => h.sourceId === 'discipline:2026-01-06')).toBe(true);
    });

    it('returns null evaluation and removes the summary for an empty day', async () => {
      const out = await runner.exec(t.app.get(DisciplineAgent), { userId: u.id, date: '2026-01-10' });
      expect(out).toEqual({ date: '2026-01-10', evaluation: null });
    });
  });

  describe('PsychologyAgent', () => {
    it('rebuilds the long-term profile with five scores and indexes the insights', async () => {
      const out = await runner.exec(t.app.get(PsychologyAgent), { userId: u.id, rebuild: true });
      expect(out.rebuilt).toBe(true);
      for (const k of ['discipline', 'patience', 'impulsivity', 'consistency', 'riskTolerance'] as const) {
        expect(out.profile?.[k]).toBeGreaterThanOrEqual(0);
        expect(out.profile?.[k]).toBeLessThanOrEqual(100);
      }
      const hits = await rag.search(u.id, 'psychologický profil impulzivita', { kinds: ['psychology'] });
      expect(hits).toHaveLength(1);
    });

    it('refreshes a single day incrementally', async () => {
      const out = await runner.exec(t.app.get(PsychologyAgent), { userId: u.id, date: '2026-01-09' });
      expect(out.rebuilt).toBe(false);
      expect(out.profile).not.toBeNull();
    });

    it('yields no profile and no RAG document for a user without trades', async () => {
      const x = await t.register();
      const out = await runner.exec(t.app.get(PsychologyAgent), { userId: x.id, rebuild: true });
      expect(out).toEqual({ profile: null, rebuilt: true });
      expect((await rag.stats(x.id)).documents).toBe(0);
    });
  });

  describe('PatternAgent', () => {
    it('discovers patterns, persists them and indexes a summary', async () => {
      const out = await runner.exec(t.app.get(PatternAgent), { userId: u.id });
      expect(out.patterns.sampleSize).toBe(13);
      expect(out.patterns.setups.worst[0].label).toBe('Reversal');
      expect(out.summary).toMatch(/Nejslabší setupy: Reversal/);
      const hits = await rag.search(u.id, 'nejlepší hodiny setupy', { kinds: ['summary'] });
      expect(hits.some((h) => h.sourceId === 'patterns:latest')).toBe(true);
      const stored = await t.db.one<{ c: string }>('SELECT count(*) AS c FROM pattern_insights WHERE user_id = $1', [u.id]);
      expect(Number(stored?.c)).toBeGreaterThan(0);
    });

    it('does not index an empty summary when there is no data', async () => {
      const x = await t.register();
      const out = await runner.exec(t.app.get(PatternAgent), { userId: x.id });
      expect(out.summary).toBe('');
      expect((await rag.stats(x.id)).documents).toBe(0);
    });
  });

  describe('ReportingAgent', () => {
    it('generates and indexes daily, weekly and monthly reports', async () => {
      const agent = t.app.get(ReportingAgent);
      const weekly = await runner.exec(agent, { userId: u.id, type: 'weekly', date: '2026-01-08' });
      expect(weekly.report).toMatchObject({ periodType: 'weekly', periodStart: '2026-01-05', periodEnd: '2026-01-11' });
      expect(weekly.notified).toEqual([]);
      const monthly = await runner.exec(agent, { userId: u.id, type: 'monthly', date: '2026-01-31' });
      expect(monthly.report.periodStart).toBe('2026-01-01');
      expect((await rag.stats(u.id)).byKind.report).toBeGreaterThanOrEqual(2);
      const hits = await rag.search(u.id, monthly.report.summary, { kinds: ['report'], limit: 10 });
      expect(hits[0].sourceId).toBe(`report:${monthly.report.id}`);
    });

    it('is idempotent: regenerating a period updates the same report', async () => {
      const agent = t.app.get(ReportingAgent);
      const a = await runner.exec(agent, { userId: u.id, type: 'daily', date: '2026-01-06' });
      const b = await runner.exec(agent, { userId: u.id, type: 'daily', date: '2026-01-06' });
      expect(b.report.id).toBe(a.report.id);
      const count = await t.db.one<{ c: string }>(`SELECT count(*) AS c FROM reports WHERE user_id = $1 AND period_type = 'daily' AND period_start = '2026-01-06'`, [u.id]);
      expect(Number(count?.c)).toBe(1);
    });

    it('delivers only when the user enabled report notifications and a channel is configured', async () => {
      const x = await t.register();
      await seedHistory(x);
      const agent = t.app.get(ReportingAgent);
      expect((await runner.exec(agent, { userId: x.id, type: 'daily', date: '2026-01-05', notify: true })).notified).toEqual([]);
      await x.agent.put('/settings').send({ notifyReports: true }).expect(200);
      expect((await runner.exec(agent, { userId: x.id, type: 'daily', date: '2026-01-05', notify: true })).notified).toEqual([]);
    });
  });

  describe('NewsAgent', () => {
    it('reads the RSS feed, tolerates an unreachable feed, drops unsafe links and stays idempotent', async () => {
      const agent = t.app.get(NewsAgent);
      const from = new Date('2026-01-01T00:00:00Z');
      const to = new Date('2026-01-31T00:00:00Z');
      const first = await runner.exec(agent, { userId: u.id, from, to });
      expect(first.newsFetched).toBe(3);
      expect(first.newsStored).toBe(3);
      const second = await runner.exec(agent, { userId: u.id, from, to });
      expect(second.newsStored).toBe(0);
      const events = (await u.agent.get('/market/events?from=2026-01-01T00:00:00Z&to=2026-01-31T00:00:00Z&kind=news').expect(200)).body;
      expect(events.map((e: any) => e.title)).toEqual(expect.arrayContaining(['ECB holds rates steady', 'Oil jumps on supply fears']));
      expect(JSON.stringify(events)).not.toContain('javascript:');
      const hits = await rag.search(u.id, 'ECB deposit rate central bank', { kinds: ['market_context'] });
      expect(hits[0].text).toMatch(/ECB/);
    });

    it('flags trades opened within 30 minutes of a high-impact calendar event and clears the flag when it goes away', async () => {
      const x = await t.register();
      await seedHistory(x);
      const ev = (await x.agent.post('/market/events').send({ kind: 'economic', title: 'NFP', impact: 'high', eventTime: '2026-01-05T08:10:00Z', currency: 'USD' }).expect(201)).body;
      const agent = t.app.get(NewsAgent);
      const out = await runner.exec(agent, { userId: x.id, from: new Date('2026-01-01T00:00:00Z'), to: new Date('2026-01-31T00:00:00Z'), fetchNews: false });
      expect(out.newsFetched).toBe(0);
      expect(out.calendarEvents).toBe(1);
      expect(out.tradesLinked).toBe(2);
      const trades = (await x.agent.get('/journal/trades?from=2026-01-05&to=2026-01-05').expect(200)).body.items;
      expect(trades.filter((tr: any) => tr.nearNews)).toHaveLength(2);
      await x.agent.delete(`/market/events/${ev.id}`).expect(204);
      const cleared = await runner.exec(agent, { userId: x.id, from: new Date('2026-01-01T00:00:00Z'), to: new Date('2026-01-31T00:00:00Z'), fetchNews: false });
      expect(cleared.tradesLinked).toBe(2);
      expect((await x.agent.get('/journal/trades?from=2026-01-05&to=2026-01-05').expect(200)).body.items.some((tr: any) => tr.nearNews)).toBe(false);
    });

    it('feeds the pattern engine news impact', async () => {
      const x = await t.register();
      await seedHistory(x);
      await x.agent.post('/market/events').send({ kind: 'economic', title: 'CPI', impact: 'high', eventTime: '2026-01-06T14:05:00Z' }).expect(201);
      await x.agent.post('/agents/news/run').send({ fetchNews: false, from: '2026-01-01T00:00:00Z', to: '2026-01-31T00:00:00Z' }).expect(201);
      const p = (await x.agent.get('/patterns').expect(200)).body;
      expect(p.newsImpact.nearNews.trades).toBe(3);
      expect(p.newsImpact.otherTrades.trades).toBe(10);
      expect(p.newsImpact.expectancyDelta).not.toBeNull();
    });
  });

  describe('MorningAgent', () => {
    it('builds the briefing: last day recap, budget, events, focus; stores and indexes it', async () => {
      await u.agent.post('/market/events').send({ kind: 'economic', title: 'Rozhodnutí ECB', impact: 'high', eventTime: '2026-01-12T12:15:00Z', currency: 'EUR' }).expect(201);
      const b = (await u.agent.post('/agents/morning/run').send({ date: '2026-01-12' }).expect(201)).body;
      expect(b.date).toBe('2026-01-12');
      expect(b.yesterday).toMatchObject({ tradeDate: '2026-01-09', trades: 1 });
      expect(b.yesterday.netPnl).toBeLessThan(0);
      expect(b.budget).toMatchObject({ tradeCount: 0, limit: 3, remaining: 3, limitReached: false });
      expect(b.upcomingEvents.map((e: any) => e.title)).toEqual(['Rozhodnutí ECB']);
      expect(b.focus.length).toBeGreaterThan(0);
      expect(b.text).toMatch(/^Ranní přehled 2026-01-12\./);
      const latest = (await u.agent.get('/agents/morning/latest').expect(200)).body;
      expect(latest.text).toBe(b.text);
      expect((await rag.search(u.id, 'ranní přehled 2026-01-12', { kinds: ['summary'] })).length).toBeGreaterThan(0);
    });

    it('reflects a reached limit with the exact message', async () => {
      const x = await t.register();
      for (const h of [8, 9, 10]) await x.agent.post('/journal/trades').send(trade(h, 0, { day: '2026-01-14' })).expect(201);
      const b = await runner.exec(t.app.get(MorningAgent), { userId: x.id, date: '2026-01-14' });
      expect(b.budget.limitReached).toBe(true);
      expect(b.text).toContain('Dnešní limit dosažen.');
    });

    it('is honest without data and 404s on latest before the first run', async () => {
      const x = await t.register();
      await x.agent.get('/agents/morning/latest').expect(404);
      const b = (await x.agent.post('/agents/morning/run').send({ date: '2026-01-12' }).expect(201)).body;
      expect(b.yesterday).toBeNull();
      expect(b.text).toMatch(/nejsou v deníku žádné obchody/);
      expect(b.focus[0]).toMatch(/Zatím není dost dat/);
    });

    it('upserts one briefing per day', async () => {
      const x = await t.register();
      await x.agent.post('/agents/morning/run').send({ date: '2026-01-12' }).expect(201);
      await x.agent.post('/agents/morning/run').send({ date: '2026-01-12' }).expect(201);
      const c = await t.db.one<{ c: string }>('SELECT count(*) AS c FROM morning_briefings WHERE user_id = $1', [x.id]);
      expect(Number(c?.c)).toBe(1);
    });
  });

  it('runs all agents by name through the service', async () => {
    const x = await t.register();
    await seedHistory(x);
    for (const [name, body] of [['pattern', {}], ['psychology', { rebuild: true }], ['discipline', { date: '2026-01-07' }], ['reporting', { type: 'daily', date: '2026-01-07' }], ['morning', { date: '2026-01-12' }], ['news', { fetchNews: false }]] as const) {
      await expect(agents.runByName(x.id, name, body)).resolves.toBeDefined();
    }
  });
});
