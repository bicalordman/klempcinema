import { createServer, Server } from 'http';
import { AddressInfo } from 'net';
import { BadRequestException, NotImplementedException, ServiceUnavailableException } from '@nestjs/common';
import { GenericCsvBrokerImportPlugin, MAX_IMPORT_ROWS, neutralizeFormula } from '../../src/plugins/csv-import.plugin';
import { FetchLike } from '../../src/plugins/interfaces';
import { DiscordWebhookPlugin, TelegramBotPlugin } from '../../src/plugins/messaging.plugins';
import { UnavailableOcrPlugin } from '../../src/plugins/ocr.plugin';
import { RssNewsPlugin } from '../../src/plugins/rss-news.plugin';
import { TradingViewWebhookPlugin } from '../../src/plugins/tradingview.plugin';
import { validateDiscordWebhook } from '../../src/settings/settings.service';

describe('GenericCsvBrokerImportPlugin', () => {
  const plugin = new GenericCsvBrokerImportPlugin();
  const header = 'symbol,side,open_time,close_time,open_price,close_price,qty,commission,profit,strategy,ticket';

  it('parses valid rows with aliases and both separators', () => {
    const csv = `${header}\nEURUSD,buy,2026-01-05T09:00:00Z,2026-01-05T09:30:00Z,1.1,1.102,10000,1.5,18.5,Breakout,T-1\nGBPUSD,sell,2026-01-05 10:00:00,,1.25,,5000,,,Reversal,T-2`;
    const r = plugin.parse(csv);
    expect(r.totalRows).toBe(2);
    expect(r.errors).toEqual([]);
    expect(r.rows[0]).toMatchObject({ instrument: 'EURUSD', direction: 'LONG', entryPrice: 1.1, exitPrice: 1.102, size: 10000, fees: 1.5, pnl: 18.5, setup: 'Breakout', externalId: 'T-1', line: 2 });
    expect(r.rows[1]).toMatchObject({ direction: 'SHORT', closedAt: undefined, exitPrice: undefined });
    expect(r.rows[1].openedAt.toISOString()).toBe('2026-01-05T10:00:00.000Z');

    const semi = plugin.parse('instrument;direction;opened_at;entry_price;size\nXAUUSD;long;2026-01-05T09:00:00Z;2050,5;1');
    expect(semi.rows[0].entryPrice).toBe(2050.5);
  });

  it('derives a deterministic external id when none is given', () => {
    const csv = 'instrument,direction,opened_at,entry_price,size\nEURUSD,long,2026-01-05T09:00:00Z,1.1,1';
    expect(plugin.parse(csv).rows[0].externalId).toBe(plugin.parse(csv).rows[0].externalId);
    expect(plugin.parse(csv).rows[0].externalId).toMatch(/^[0-9a-f]{40}$/);
  });

  it('reports row level errors with line numbers and keeps the good rows', () => {
    const csv = `${header}\nEURUSD,hodl,2026-01-05T09:00:00Z,,1.1,,1,,,,\nEURUSD,buy,yesterday,,1.1,,1,,,,\nEURUSD,buy,2026-01-05T09:00:00Z,,abc,,1,,,,\nEURUSD,buy,2026-01-05T09:00:00Z,,1.1,,-1,,,,\nEURUSD,buy,2026-01-05T09:00:00Z,,1.1,,1,,,,ok`;
    const r = plugin.parse(csv);
    expect(r.rows).toHaveLength(1);
    expect(r.errors.map((e) => e.line)).toEqual([2, 3, 4, 5]);
    expect(r.errors[0].message).toMatch(/direction/);
    expect(r.errors[1].message).toMatch(/ISO 8601/);
  });

  it('neutralises spreadsheet formula injection in text fields', () => {
    expect(neutralizeFormula('=HYPERLINK("http://evil")')).toBe(`'=HYPERLINK("http://evil")`);
    expect(neutralizeFormula('+1')).toBe("'+1");
    expect(neutralizeFormula('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(neutralizeFormula('Breakout')).toBe('Breakout');
    const csv = 'instrument,direction,opened_at,entry_price,size,setup,id\n=cmd|calc,long,2026-01-05T09:00:00Z,1.1,1,=1+1,@evil';
    const row = plugin.parse(csv).rows[0];
    expect(row.instrument.startsWith("'")).toBe(true);
    expect(row.setup!.startsWith("'")).toBe(true);
    expect(row.externalId.startsWith("'")).toBe(true);
  });

  it('rejects oversized, over-long and malformed files', () => {
    expect(() => plugin.parse('a'.repeat(1_000_001))).toThrow(BadRequestException);
    const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, () => 'EURUSD,long,2026-01-05T09:00:00Z,1.1,1').join('\n');
    expect(() => plugin.parse(`instrument,direction,opened_at,entry_price,size\n${rows}`)).toThrow(/příliš mnoho/);
    expect(() => plugin.parse('instrument,direction\n"unterminated,long')).toThrow(BadRequestException);
    expect(() => plugin.parse('instrument,direction,opened_at,entry_price,size\nEURUSD,long')).toThrow(BadRequestException);
  });
});

describe('RssNewsPlugin', () => {
  const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>
    <item><title>Fed holds rates</title><link>https://news.example/1</link><guid>g1</guid><pubDate>Mon, 05 Jan 2026 10:00:00 GMT</pubDate><description>&lt;p&gt;Rates &lt;b&gt;unchanged&lt;/b&gt;&lt;/p&gt;</description></item>
    <item><title>Oil falls</title><link>javascript:alert(1)</link><pubDate>Mon, 05 Jan 2026 11:00:00 GMT</pubDate></item>
    <item><title>No date</title></item>
  </channel></rss>`;
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom item</title><id>a1</id><link href="https://atom.example/a1"/><updated>2026-01-05T12:00:00Z</updated><summary>S</summary></entry></feed>`;

  let server: Server;
  let base: string;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/rss') res.setHeader('content-type', 'application/rss+xml').end(rss);
      else if (req.url === '/atom') res.setHeader('content-type', 'application/atom+xml').end(atom);
      else res.statusCode = 500, res.end('boom');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('parses RSS, strips HTML, drops undated items and non-http links', () => {
    const items = new RssNewsPlugin([]).parse(rss, 'news.example');
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ title: 'Fed holds rates', url: 'https://news.example/1', summary: 'Rates unchanged', source: 'news.example' });
    expect(items[1].url).toBeUndefined();
    expect(items[0].externalId).toMatch(/^[0-9a-f]{40}$/);
  });

  it('parses Atom', () => {
    const items = new RssNewsPlugin([]).parse(atom, 'atom.example');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: 'Atom item', url: 'https://atom.example/a1' });
  });

  it('fetches over HTTP, merges feeds newest first, limits, and survives a failing feed', async () => {
    const plugin = new RssNewsPlugin([`${base}/rss`, `${base}/atom`, `${base}/broken`]);
    const items = await plugin.fetchLatest(10);
    expect(items.map((i) => i.title)).toEqual(['Atom item', 'Oil falls', 'Fed holds rates']);
    expect(await plugin.fetchLatest(1)).toHaveLength(1);
  });
});

describe('TradingViewWebhookPlugin', () => {
  const plugin = new TradingViewWebhookPlugin();

  it('parses a TradingView alert payload', () => {
    const a = plugin.parseAlert({ ticker: 'XAUUSD', interval: '15', time: '2026-01-05T10:00:00Z', close: '2050.5', message: 'Průraz hladiny' });
    expect(a).toMatchObject({ instrument: 'XAUUSD', price: 2050.5, interval: '15', message: 'Průraz hladiny' });
    expect(a.title).toBe('XAUUSD: Průraz hladiny');
    expect(a.time.toISOString()).toBe('2026-01-05T10:00:00.000Z');
  });

  it('defaults time and message, and rejects bad payloads', () => {
    expect(plugin.parseAlert({ ticker: 'EURUSD' }).message).toBe('Alert pro EURUSD');
    for (const bad of [null, 'x', [], {}, { ticker: 'A', time: 'nope' }, { ticker: 'A', close: 'abc' }]) {
      expect(() => plugin.parseAlert(bad)).toThrow(BadRequestException);
    }
  });
});

describe('messaging plugins', () => {
  const calls: { url: string; body: any }[] = [];
  const ok: FetchLike = async (url, init) => {
    calls.push({ url, body: JSON.parse(init!.body as string) });
    return { ok: true, status: 200, text: async () => '' };
  };
  beforeEach(() => { calls.length = 0; });

  it('Telegram posts to the bot API and truncates long text', async () => {
    const tg = new TelegramBotPlugin('123:ABC', ok, 'http://tg.test');
    await tg.send('42', 'x'.repeat(5000));
    expect(calls[0].url).toBe('http://tg.test/bot123:ABC/sendMessage');
    expect(calls[0].body.chat_id).toBe('42');
    expect(calls[0].body.text).toHaveLength(4000);
  });

  it('Telegram without a token is unavailable and errors never leak the token', async () => {
    await expect(new TelegramBotPlugin(undefined, ok).send('1', 'x')).rejects.toBeInstanceOf(ServiceUnavailableException);
    const failing: FetchLike = async () => ({ ok: false, status: 401, text: async () => '' });
    await expect(new TelegramBotPlugin('SECRET-TOKEN', failing).send('1', 'x')).rejects.toThrow(/HTTP 401/);
    const throwing: FetchLike = async () => { throw new Error('connect ECONNREFUSED SECRET-TOKEN'); };
    await expect(new TelegramBotPlugin('SECRET-TOKEN', throwing).send('1', 'x')).rejects.toThrow(/síťová chyba/);
    await new TelegramBotPlugin('SECRET-TOKEN', throwing).send('1', 'x').catch((e) => expect(String(e.message)).not.toContain('SECRET-TOKEN'));
  });

  it('Discord posts only to discord hosts over https', async () => {
    const dc = new DiscordWebhookPlugin(ok);
    await dc.send('https://discord.com/api/webhooks/1/abc', 'hello');
    expect(calls[0].body).toEqual({ content: 'hello' });
    for (const bad of ['http://discord.com/api/webhooks/1/abc', 'https://evil.example/api/webhooks/1/abc', 'https://discord.com.evil.example/api/webhooks/1/a', 'https://discord.com/other', 'not a url', 'https://169.254.169.254/api/webhooks/x']) {
      await expect(dc.send(bad, 'x')).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(calls).toHaveLength(1);
  });

  it('validateDiscordWebhook accepts discordapp.com subdomains', () => {
    expect(validateDiscordWebhook('https://canary.discord.com/api/webhooks/1/a')).toContain('canary.discord.com');
    expect(validateDiscordWebhook('https://discordapp.com/api/webhooks/1/a')).toContain('discordapp.com');
  });
});

describe('OCR plugin', () => {
  it('is NOT IMPLEMENTED and says so', async () => {
    await expect(new UnavailableOcrPlugin().extractText()).rejects.toBeInstanceOf(NotImplementedException);
  });
});
