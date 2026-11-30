import { DatabaseService } from '../../src/db/database.service';
import { JournalService } from '../../src/journal/journal.service';
import { SettingsService } from '../../src/settings/settings.service';
import { createTestApp, PASSWORD, TestApp } from '../helpers/app';

describe('database constraints and transactional services (real PostgreSQL)', () => {
  let t: TestApp;
  let db: DatabaseService;

  beforeAll(async () => {
    t = await createTestApp();
    db = t.db;
  });
  afterAll(async () => {
    await t.close();
  });

  const insertTrade = (userId: string, o: Record<string, unknown> = {}) => {
    const v = { instrument: 'EURUSD', direction: 'LONG', entry: 1.1, size: 1000, opened: '2026-01-05T08:00:00Z', tradeDate: '2026-01-05', ...o };
    return db.query(
      `INSERT INTO trades (user_id, instrument, direction, entry_price, size, opened_at, trade_date, confidence, risk_amount, exit_price, closed_at, pnl)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [userId, v.instrument, v.direction, v.entry, v.size, v.opened, v.tradeDate, v.confidence ?? null, v.risk ?? null, v.exit ?? null, v.closed ?? null, v.closed ? 1 : null],
    );
  };

  it('rejects invalid trade rows at the database level', async () => {
    const u = await t.register();
    await expect(insertTrade(u.id, { direction: 'FLAT' })).rejects.toThrow(/direction/);
    await expect(insertTrade(u.id, { entry: 0 })).rejects.toThrow(/entry_price/);
    await expect(insertTrade(u.id, { size: -1 })).rejects.toThrow(/size/);
    await expect(insertTrade(u.id, { confidence: 6 })).rejects.toThrow(/confidence/);
    await expect(insertTrade(u.id, { risk: 0 })).rejects.toThrow(/risk_amount/);
    await expect(insertTrade(u.id, { exit: 1.2 })).rejects.toThrow(/trades_closed_consistent/);
    await insertTrade(u.id, { exit: 1.2, closed: '2026-01-05T09:00:00Z' });
  });

  it('enforces case-insensitive unique e-mail addresses and the settings caps', async () => {
    const u = await t.register('Mixed.Case@Example.com');
    await expect(t.anon().post('/auth/register').send({ email: 'mixed.case@example.com', password: PASSWORD, displayName: 'x' })).resolves.toMatchObject({ status: 409 });
    await expect(db.query('UPDATE user_settings SET max_trades_per_day = 4 WHERE user_id = $1', [u.id])).rejects.toThrow(/max_trades_per_day/);
    await t.app.get(SettingsService).get(u.id);
    await expect(db.query('UPDATE user_settings SET max_trades_per_day = 4 WHERE user_id = $1', [u.id])).rejects.toThrow(/max_trades_per_day/);
    await expect(db.query('UPDATE user_settings SET currency = $2 WHERE user_id = $1', [u.id, 'EURO'])).rejects.toThrow(/currency/);
  });

  it('deduplicates imported trades by (user, source, external id)', async () => {
    const u = await t.register();
    const ins = () =>
      db.query(`INSERT INTO trades (user_id, instrument, direction, entry_price, size, opened_at, trade_date, source, external_id) VALUES ($1,'EURUSD','LONG',1,1,now(),'2026-01-05','generic-csv','T1')`, [u.id]);
    await ins();
    await expect(ins()).rejects.toThrow(/trades_external_uq/);
  });

  it('cascades every user-owned table when the user is deleted', async () => {
    const u = await t.register();
    await t.anon();
    await u.agent.post('/journal/trades').send({ instrument: 'EURUSD', direction: 'LONG', openedAt: '2026-01-05T08:00:00Z', closedAt: '2026-01-05T08:10:00Z', entryPrice: 1.1, exitPrice: 1.101, size: 1000 }).expect(201);
    await u.agent.put('/journal/entries/2026-01-05').send({ mood: 3 }).expect(200);
    await u.agent.post('/chat/messages').send({ message: 'Jak mi šel týden?' }).expect(201);
    await u.agent.post('/reports/generate').send({ type: 'daily', date: '2026-01-05' }).expect(201);
    await u.agent.post('/psychology/rebuild').expect(201);
    const tables = (await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'user_id' AND table_name <> 'schema_migrations'`,
    )).map((r) => r.table_name);
    expect(tables.length).toBeGreaterThanOrEqual(15);
    await db.query('DELETE FROM users WHERE id = $1', [u.id]);
    for (const table of tables) {
      const row = await db.one<{ c: string }>(`SELECT count(*) AS c FROM ${table} WHERE user_id = $1`, [u.id]);
      expect({ table, rows: Number(row?.c) }).toEqual({ table, rows: 0 });
    }
  });

  it('rolls back a failed transaction completely', async () => {
    const u = await t.register();
    await expect(
      db.tx(async (c) => {
        await c.query(`INSERT INTO trades (user_id, instrument, direction, entry_price, size, opened_at, trade_date) VALUES ($1,'X','LONG',1,1,now(),'2026-01-05')`, [u.id]);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(Number((await db.one<{ c: string }>('SELECT count(*) AS c FROM trades WHERE user_id = $1', [u.id]))?.c)).toBe(0);
  });

  it('returns DATE columns as plain strings regardless of the server timezone', async () => {
    const u = await t.register();
    await insertTrade(u.id, { tradeDate: '2026-03-29' });
    const row = await db.one<{ trade_date: unknown }>('SELECT trade_date FROM trades WHERE user_id = $1', [u.id]);
    expect(row?.trade_date).toBe('2026-03-29');
  });

  it('keeps the daily limit exact under concurrent inserts (advisory lock)', async () => {
    const u = await t.register();
    const journal = t.app.get(JournalService);
    const base = {
      instrument: 'EURUSD', direction: 'LONG' as const, setup: null, closedAt: null, entryPrice: 1.1, exitPrice: null, size: 1, fees: 0, pnl: null, riskAmount: null,
      rMultiple: null, emotionBefore: null, emotionAfter: null, confidence: null, followedPlan: true, tags: [], notes: null,
      tradeDate: '2026-01-05', nearNews: false, source: 'manual', externalId: null,
    };
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) =>
        journal.insertGuarded(u.id, { ...base, openedAt: new Date(`2026-01-05T0${i}:00:00Z`) }, 3, false, 'Dnešní limit dosažen.'),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(5);
    expect(Number((await db.one<{ c: string }>('SELECT count(*) AS c FROM trades WHERE user_id = $1', [u.id]))?.c)).toBe(3);
  });
});
