import http from 'http';
import { AddressInfo } from 'net';
import { DiscordWebhookPlugin, TelegramBotPlugin } from '../../src/plugins/messaging.plugins';
import { PLUGINS } from '../../src/plugins/interfaces';
import { createTestApp, seedHistory, TestApp, TestUser } from '../helpers/app';

describe('settings, market events, RAG and integrations API', () => {
  let t: TestApp;
  let u: TestUser;
  let telegram: http.Server;
  const telegramCalls: { url: string; body: any }[] = [];
  const discordCalls: { url: string; body: any }[] = [];

  beforeAll(async () => {
    telegram = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        telegramCalls.push({ url: req.url as string, body: JSON.parse(raw) });
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
      });
    });
    await new Promise<void>((r) => telegram.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(telegram.address() as AddressInfo).port}`;
    const discordFetch = (async (url: string, init: { body: string }) => {
      discordCalls.push({ url, body: JSON.parse(init.body) });
      return { ok: true, status: 204 };
    }) as never;
    t = await createTestApp((b) =>
      b
        .overrideProvider(PLUGINS.telegram).useValue(new TelegramBotPlugin('123:test-token', fetch as never, base))
        .overrideProvider(PLUGINS.discord).useValue(new DiscordWebhookPlugin(discordFetch)),
    );
    u = await t.register();
  });
  afterAll(async () => {
    await t.close();
    await new Promise((r) => telegram.close(r));
  });

  describe('settings', () => {
    it('returns defaults and enforces the 3-trade cap (users may only be stricter)', async () => {
      const s = (await u.agent.get('/settings').expect(200)).body;
      expect(s).toMatchObject({ maxTradesPerDay: 3, timezone: 'Europe/Prague', notifyReports: false, hasTradingViewToken: false });
      expect((await u.agent.put('/settings').send({ maxTradesPerDay: 2 }).expect(200)).body.maxTradesPerDay).toBe(2);
      await u.agent.put('/settings').send({ maxTradesPerDay: 5 }).expect(400);
      await u.agent.put('/settings').send({ maxTradesPerDay: 0 }).expect(400);
      expect((await u.agent.put('/settings').send({ maxTradesPerDay: 3 }).expect(200)).body.maxTradesPerDay).toBe(3);
    });

    it('validates timezone, balance, currency and the Discord host allow-list', async () => {
      await u.agent.put('/settings').send({ timezone: 'Mars/Olympus' }).expect(400);
      await u.agent.put('/settings').send({ accountBalance: -5 }).expect(400);
      await u.agent.put('/settings').send({ currency: 'EURO' }).expect(400);
      await u.agent.put('/settings').send({ unknown: true }).expect(400);
      for (const bad of ['http://discord.com/api/webhooks/1/x', 'https://evil.example/api/webhooks/1/x', 'https://discord.com.evil.example/api/webhooks/1/x', 'https://discord.com/other', 'https://127.0.0.1/api/webhooks/1']) {
        await u.agent.put('/settings').send({ discordWebhookUrl: bad }).expect(400);
      }
      const ok = await u.agent
        .put('/settings')
        .send({ timezone: 'America/New_York', accountBalance: 25000.5, currency: 'usd', discordWebhookUrl: 'https://discord.com/api/webhooks/1/abc', telegramChatId: '42', notifyReports: true })
        .expect(200);
      expect(ok.body).toMatchObject({ timezone: 'America/New_York', accountBalance: 25000.5, currency: 'USD', telegramChatId: '42', notifyReports: true });
      expect((await u.agent.put('/settings').send({ timezone: 'Europe/Prague', discordWebhookUrl: '' }).expect(200)).body.discordWebhookUrl).toBeNull();
    });

    it('applies a stricter personal limit to the discipline engine', async () => {
      const strict = await t.register();
      await strict.agent.put('/settings').send({ maxTradesPerDay: 1 }).expect(200);
      const { trade } = await import('../helpers/app');
      await strict.agent.post('/journal/trades').send(trade(8, 0, { day: '2026-02-02' })).expect(201);
      const res = await strict.agent.post('/journal/trades').send(trade(9, 0, { day: '2026-02-02' })).expect(409);
      expect(res.body.code).toBe('DAILY_LIMIT_REACHED');
      expect(res.body.message).toBe('Dnešní limit dosažen.');
    });
  });

  describe('market events', () => {
    it('creates, lists, filters and deletes events, mirroring them into RAG', async () => {
      const created = (await u.agent.post('/market/events').send({ kind: 'economic', title: 'US CPI inflace', impact: 'high', eventTime: '2026-03-10T13:30:00Z', currency: 'usd', body: 'Spotřebitelské ceny v USA' }).expect(201)).body;
      expect(created).toMatchObject({ kind: 'economic', impact: 'high', currency: 'USD', source: 'manual' });
      const list = (await u.agent.get('/market/events?from=2026-03-01T00:00:00Z&to=2026-03-31T00:00:00Z').expect(200)).body;
      expect(list.map((e: any) => e.id)).toContain(created.id);
      expect((await u.agent.get('/market/events?from=2026-03-01T00:00:00Z&to=2026-03-31T00:00:00Z&kind=news').expect(200)).body).toEqual([]);
      await u.agent.get('/market/events?kind=bogus').expect(400);
      await u.agent.get('/market/events?from=not-a-date').expect(400);

      const hits = (await u.agent.get('/rag/search?q=inflace CPI&kinds=market_context').expect(200)).body;
      expect(hits[0].sourceId).toBe(`event:${created.id}`);

      await u.agent.delete(`/market/events/${created.id}`).expect(204);
      await u.agent.delete(`/market/events/${created.id}`).expect(404);
      expect((await u.agent.get('/rag/search?q=inflace CPI&kinds=market_context').expect(200)).body).toEqual([]);
    });

    it('validates input and is tenant-scoped', async () => {
      await u.agent.post('/market/events').send({ kind: 'economic', title: '', impact: 'high', eventTime: '2026-03-10T13:30:00Z' }).expect(400);
      await u.agent.post('/market/events').send({ kind: 'weird', title: 'x', impact: 'high', eventTime: '2026-03-10T13:30:00Z' }).expect(400);
      await u.agent.post('/market/events').send({ kind: 'news', title: 'x', impact: 'high', eventTime: 'yesterday' }).expect(400);
      const ev = (await u.agent.post('/market/events').send({ kind: 'news', title: 'Soukromá zpráva', impact: 'low', eventTime: '2026-03-11T10:00:00Z' }).expect(201)).body;
      const other = await t.register();
      await other.agent.delete(`/market/events/${ev.id}`).expect(404);
      expect((await other.agent.get('/market/events?from=2026-03-01T00:00:00Z&to=2026-03-31T00:00:00Z').expect(200)).body).toEqual([]);
    });
  });

  describe('RAG', () => {
    let r: TestUser;
    beforeAll(async () => {
      r = await t.register();
      await seedHistory(r);
      await r.agent.put('/journal/entries/2026-01-06').send({ postMarketReview: 'Dnes jsem po ztrátě obchodoval z vzteku a porušil plán.', lessons: 'Pauza po ztrátě' }).expect(200);
      await r.agent.post('/reports/generate').send({ type: 'weekly', date: '2026-01-07' }).expect(201);
      await r.agent.post('/psychology/rebuild').expect(201);
    });

    it('indexes journal, summaries, reports and psychology automatically', async () => {
      const stats = (await r.agent.get('/rag/stats').expect(200)).body;
      expect(stats.byKind.journal).toBeGreaterThanOrEqual(14);
      expect(stats.byKind.report).toBeGreaterThanOrEqual(1);
      expect(stats.byKind.psychology).toBe(1);
      expect(stats.byKind.summary).toBeGreaterThanOrEqual(5);
      expect(stats.points).toBeGreaterThanOrEqual(stats.documents);
    });

    it('retrieves relevant text with kind and date filters', async () => {
      const hits = (await r.agent.get('/rag/search?q=obchodoval z vzteku po ztrátě&limit=3').expect(200)).body;
      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0].text).toMatch(/vzteku/);
      expect(hits[0].score).toBeGreaterThan(hits[hits.length - 1].score - 1e-9);
      const reports = (await r.agent.get('/rag/search?q=týdenní report&kinds=report').expect(200)).body;
      expect(reports.every((h: any) => h.kind === 'report')).toBe(true);
      const early = (await r.agent.get('/rag/search?q=obchod&kinds=journal&from=2026-01-05&to=2026-01-05&limit=20').expect(200)).body;
      expect(early.length).toBeGreaterThan(0);
      expect(early.every((h: any) => h.date === '2026-01-05')).toBe(true);
    });

    it('never returns another tenant\'s documents', async () => {
      const stranger = await t.register();
      expect((await stranger.agent.get('/rag/search?q=obchodoval z vzteku po ztrátě').expect(200)).body).toEqual([]);
      expect((await stranger.agent.get('/rag/stats').expect(200)).body).toMatchObject({ documents: 0, points: 0 });
    });

    it('reindexes everything from PostgreSQL idempotently', async () => {
      const before = (await r.agent.get('/rag/stats').expect(200)).body;
      const first = (await r.agent.post('/rag/reindex').expect(201)).body;
      expect(first.total).toBeGreaterThan(0);
      const after = (await r.agent.get('/rag/stats').expect(200)).body;
      expect(after.documents).toBe(before.documents);
      expect(after.points).toBe(before.points);
    });

    it('validates query parameters', async () => {
      await r.agent.get('/rag/search').expect(400);
      await r.agent.get('/rag/search?q=%20').expect(400);
      await r.agent.get(`/rag/search?q=${'x'.repeat(501)}`).expect(400);
      await r.agent.get('/rag/search?q=a&kinds=secrets').expect(400);
      await r.agent.get('/rag/search?q=a&limit=0').expect(400);
      await r.agent.get('/rag/search?q=a&limit=21').expect(400);
      await r.agent.get('/rag/search?q=a&from=2026-13-40').expect(400);
    });
  });

  describe('integrations', () => {
    it('lists all seven plugin interfaces and marks OCR as NOT IMPLEMENTED', async () => {
      const cat = (await u.agent.get('/integrations/plugins').expect(200)).body;
      expect(cat.map((p: any) => p.interface).sort()).toEqual(['BrokerImportPlugin', 'DiscordPlugin', 'EconomicCalendarPlugin', 'NewsPlugin', 'OCRPlugin', 'TelegramPlugin', 'TradingViewPlugin']);
      expect(cat.find((p: any) => p.interface === 'OCRPlugin')).toMatchObject({ status: 'not_implemented' });
      await u.agent.post('/integrations/ocr/extract').expect(501);
    });

    it('sends notifications through the configured Telegram and Discord channels', async () => {
      const n = await t.register();
      expect((await n.agent.post('/integrations/notify/test').expect(200)).body).toEqual({ sent: [], failed: [] });
      await n.agent.put('/settings').send({ telegramChatId: '777', discordWebhookUrl: 'https://discord.com/api/webhooks/9/zzz' }).expect(200);
      const res = (await n.agent.post('/integrations/notify/test').expect(200)).body;
      expect(res).toEqual({ sent: ['telegram', 'discord'], failed: [] });
      expect(telegramCalls.at(-1)).toMatchObject({ url: '/bot123:test-token/sendMessage', body: { chat_id: '777' } });
      expect(discordCalls.at(-1)?.url).toBe('https://discord.com/api/webhooks/9/zzz');
      expect(discordCalls.at(-1)?.body.content).toMatch(/testovací zpráva/);
    });

    it('receives TradingView alerts with a rotating per-user token', async () => {
      const tv = await t.register();
      const rotated = (await tv.agent.post('/settings/tradingview-token').expect(201)).body;
      expect(rotated.token).toMatch(/^tmtv_[a-f0-9]{48}$/);
      expect((await tv.agent.get('/settings').expect(200)).body.hasTradingViewToken).toBe(true);
      const anon = t.anon();
      const path = `/integrations/tradingview/webhook/${rotated.token}`;
      expect(rotated.webhookPath).toBe(path);
      const alert = { ticker: 'EURUSD', interval: '15', close: '1.0852', message: 'RSI přes 70', time: '2026-03-12T09:00:00Z' };
      expect((await anon.post(path).send(alert).expect(200)).body).toEqual({ stored: true });
      expect((await anon.post(path).send(alert).expect(200)).body).toEqual({ stored: false });
      const events = (await tv.agent.get('/market/events?from=2026-03-12T00:00:00Z&to=2026-03-13T00:00:00Z&kind=tradingview').expect(200)).body;
      expect(events).toHaveLength(1);
      expect(events[0].title).toMatch(/EURUSD: RSI/);
      expect((await tv.agent.get('/rag/search?q=RSI přes 70&kinds=market_context').expect(200)).body.length).toBe(1);

      await anon.post(path).send({ message: 'bez tickeru' }).expect(400);
      await anon.post(path).send([1, 2]).expect(400);
      await anon.post(path).send({ ticker: 'X', close: 'abc' }).expect(400);
      await anon.post('/integrations/tradingview/webhook/tmtv_' + 'a'.repeat(48)).send(alert).expect(404);
      await anon.post('/integrations/tradingview/webhook/short').send(alert).expect(404);

      const second = (await tv.agent.post('/settings/tradingview-token').expect(201)).body;
      expect(second.token).not.toBe(rotated.token);
      await anon.post(path).send(alert).expect(404);
    });

    it('stores only the token hash', async () => {
      const x = await t.register();
      const { token } = (await x.agent.post('/settings/tradingview-token').expect(201)).body;
      const row = await t.db.one<{ tradingview_token_hash: string }>('SELECT tradingview_token_hash FROM user_settings WHERE user_id = $1', [x.id]);
      expect(row?.tradingview_token_hash).toMatch(/^[a-f0-9]{64}$/);
      expect(row?.tradingview_token_hash).not.toContain(token);
    });
  });
});
