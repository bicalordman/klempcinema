import { createTestApp, TestApp, TestUser, trade, LOSS } from '../helpers/app';

describe('journal API and the 3-trades-per-day limit', () => {
  let t: TestApp;
  let u: TestUser;
  beforeAll(async () => { t = await createTestApp(); u = await t.register(); });
  afterAll(async () => { await t.close(); });

  const post = (body: Record<string, unknown>) => u.agent.post('/journal/trades').send(body);

  it('creates a trade, computes pnl/R, trade date and returns a review', async () => {
    const res = await post(trade(9)).expect(201);
    expect(res.body.trade).toMatchObject({ instrument: 'EURUSD', direction: 'LONG', pnl: 20, rMultiple: 0.2, tradeDate: '2026-01-05', status: 'closed', followedPlan: true });
    expect(res.body.review).toMatchObject({ outcome: 'win', ordinalInDay: 1 });
    expect(res.body.discipline).toMatchObject({ tradeCount: 1, limitReached: false });
    expect(res.body.psychology).toBeTruthy();
  });

  it('allows the 2nd and 3rd trade, then answers 409 with the exact limit message', async () => {
    await post(trade(11)).expect(201);
    const third = await post(trade(13)).expect(201);
    expect(third.body.discipline).toMatchObject({ tradeCount: 3, limitReached: true, message: 'Dnešní limit dosažen.' });
    const fourth = await post(trade(14)).expect(409);
    expect(fourth.body).toMatchObject({ code: 'DAILY_LIMIT_REACHED', message: 'Dnešní limit dosažen.', tradeCount: 3, limit: 3, tradeDate: '2026-01-05' });
    const list = await u.agent.get('/journal/trades?from=2026-01-05&to=2026-01-05').expect(200);
    expect(list.body.total).toBe(3);
  });

  it('exposes the status through the discipline API', async () => {
    const res = await u.agent.get('/discipline/status?date=2026-01-05').expect(200);
    expect(res.body).toEqual({ tradeDate: '2026-01-05', tradeCount: 3, limit: 3, remaining: 0, limitReached: true, message: 'Dnešní limit dosažen.' });
    const other = await u.agent.get('/discipline/status?date=2026-01-06').expect(200);
    expect(other.body).toMatchObject({ tradeCount: 0, limitReached: false, message: null, remaining: 3 });
  });

  it('records an over-limit trade only when acknowledged and tracks overtrading', async () => {
    const res = await post(trade(15, 0, { acknowledgeOverLimit: true })).expect(201);
    expect(res.body.trade.overLimit).toBe(true);
    expect(res.body.discipline).toMatchObject({ overtrading: true, limitExceededCount: 1 });
    const events = await u.agent.get('/discipline/events?from=2026-01-05&to=2026-01-05').expect(200);
    expect(events.body.map((e: any) => e.kind).sort()).toEqual(['LIMIT_EXCEEDED', 'OVERTRADING']);
    const daily = await u.agent.get('/discipline/daily?from=2026-01-05&to=2026-01-05').expect(200);
    expect(daily.body[0]).toMatchObject({ tradeCount: 4, overtrading: true, limitReached: true });
    expect(daily.body[0].score).toBeLessThanOrEqual(70);
  });

  it('holds the limit under concurrent requests', async () => {
    const v = await t.register();
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) => v.agent.post('/journal/trades').send(trade(8 + i, 0, { day: '2026-01-12' }))),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 409)).toHaveLength(5 - 2);
  });

  it('enforces a stricter user limit but never a looser one', async () => {
    const v = await t.register();
    await v.agent.put('/settings').send({ maxTradesPerDay: 4 }).expect(400);
    await v.agent.put('/settings').send({ maxTradesPerDay: 2 }).expect(200);
    await v.agent.post('/journal/trades').send(trade(8, 0, { day: '2026-01-13' })).expect(201);
    await v.agent.post('/journal/trades').send(trade(10, 0, { day: '2026-01-13' })).expect(201);
    const r = await v.agent.post('/journal/trades').send(trade(12, 0, { day: '2026-01-13' })).expect(409);
    expect(r.body).toMatchObject({ message: 'Dnešní limit dosažen.', limit: 2 });
  });

  it('flags a revenge trade after a loss', async () => {
    const v = await t.register();
    const day = '2026-01-14';
    await v.agent.post('/journal/trades').send(trade(9, 0, { day, ...LOSS, durationMin: 5 })).expect(201);
    const second = await v.agent.post('/journal/trades').send(trade(9, 12, { day, size: 20000 })).expect(201);
    expect(second.body.discipline.revengeCount).toBe(1);
    expect(second.body.review.observations.join(' ')).toMatch(/revenge/);
    const events = await v.agent.get(`/discipline/events?from=${day}&to=${day}`).expect(200);
    expect(events.body.map((e: any) => e.kind)).toContain('REVENGE_TRADING');
  });

  it('lists with filters and pagination', async () => {
    const v = await t.register();
    await v.agent.post('/journal/trades').send(trade(9, 0, { day: '2026-02-02', instrument: 'xauusd', setup: 'Reversal' })).expect(201);
    await v.agent.post('/journal/trades').send(trade(9, 0, { day: '2026-02-03' })).expect(201);
    const all = await v.agent.get('/journal/trades').expect(200);
    expect(all.body.total).toBe(2);
    expect(all.body.items[0].tradeDate).toBe('2026-02-03');
    expect((await v.agent.get('/journal/trades?instrument=xauusd').expect(200)).body.total).toBe(1);
    expect((await v.agent.get('/journal/trades?setup=Reversal').expect(200)).body.total).toBe(1);
    expect((await v.agent.get('/journal/trades?from=2026-02-03').expect(200)).body.total).toBe(1);
    expect((await v.agent.get('/journal/trades?limit=1&offset=1').expect(200)).body.items).toHaveLength(1);
    await v.agent.get('/journal/trades?limit=1000').expect(400);
    await v.agent.get('/journal/trades?from=garbage').expect(400);
  });

  it('gets, updates (recalculating pnl) and deletes a trade', async () => {
    const v = await t.register();
    const created = await v.agent.post('/journal/trades').send(trade(9, 0, { day: '2026-02-09' })).expect(201);
    const id = created.body.trade.id;
    const got = await v.agent.get(`/journal/trades/${id}`).expect(200);
    expect(got.body.review.tradeId).toBe(id);

    const notesOnly = await v.agent.patch(`/journal/trades/${id}`).send({ notes: 'Poznámka' }).expect(200);
    expect(notesOnly.body.trade.pnl).toBe(20);
    expect(notesOnly.body.trade.notes).toBe('Poznámka');

    const repriced = await v.agent.patch(`/journal/trades/${id}`).send({ exitPrice: 1.098, followedPlan: false }).expect(200);
    expect(repriced.body.trade.pnl).toBe(-20);
    expect(repriced.body.trade.followedPlan).toBe(false);
    expect(repriced.body.discipline.planViolations).toBe(1);

    const del = await v.agent.delete(`/journal/trades/${id}`).expect(200);
    expect(del.body).toMatchObject({ action: 'delete', deleted: true, discipline: null });
    await v.agent.get(`/journal/trades/${id}`).expect(404);
    expect((await v.agent.get('/discipline/status?date=2026-02-09').expect(200)).body.tradeCount).toBe(0);
  });

  it('moves a trade to another day and re-evaluates both days', async () => {
    const v = await t.register();
    const a = await v.agent.post('/journal/trades').send(trade(9, 0, { day: '2026-02-10' })).expect(201);
    const moved = await v.agent.patch(`/journal/trades/${a.body.trade.id}`).send({ openedAt: '2026-02-11T09:00:00Z', closedAt: '2026-02-11T09:10:00Z' }).expect(200);
    expect(moved.body.trade.tradeDate).toBe('2026-02-11');
    expect((await v.agent.get('/discipline/status?date=2026-02-10').expect(200)).body.tradeCount).toBe(0);
    expect((await v.agent.get('/discipline/status?date=2026-02-11').expect(200)).body.tradeCount).toBe(1);
  });

  it('validates trade payloads', async () => {
    const bad: Record<string, unknown>[] = [
      {}, { ...trade(9), direction: 'BUY' }, { ...trade(9), size: -1 }, { ...trade(9), entryPrice: 0 }, { ...trade(9), confidence: 9 },
      { ...trade(9), openedAt: 'not-a-date' }, { ...trade(9), closedAt: undefined }, { ...trade(9), openedAt: '2999-01-01T00:00:00Z', closedAt: undefined, exitPrice: undefined },
      { ...trade(9), closedAt: '2026-01-05T08:00:00Z' }, { ...trade(9), unknownField: 1 }, { ...trade(9), tags: Array(11).fill('x') },
    ];
    for (const b of bad) await post(b).expect(400);
  });

  it('keeps open trades open and excludes them from performance', async () => {
    const v = await t.register();
    const open = trade(9, 0, { day: '2026-02-16' });
    delete open.closedAt;
    delete open.exitPrice;
    const res = await v.agent.post('/journal/trades').send(open).expect(201);
    expect(res.body.trade).toMatchObject({ status: 'open', pnl: null });
    const overview = await v.agent.get('/analysis/overview?from=2026-02-16&to=2026-02-16').expect(200);
    expect(overview.body.metrics.tradeCount).toBe(0);
    expect(overview.body.openTrades).toBe(1);
  });

  it('imports a CSV once and skips duplicates', async () => {
    const v = await t.register();
    const csv = 'symbol,side,open_time,close_time,open_price,close_price,qty,ticket\nEURUSD,buy,2026-03-02T09:00:00Z,2026-03-02T09:30:00Z,1.1,1.102,10000,A1\nEURUSD,sell,2026-03-02T11:00:00Z,2026-03-02T11:30:00Z,1.1,1.102,10000,A2\nEURUSD,hodl,2026-03-02T12:00:00Z,,1.1,,1,A3';
    const first = await v.agent.post('/journal/import').send({ plugin: 'generic-csv', content: csv }).expect(201);
    expect(first.body).toMatchObject({ rowsTotal: 3, rowsImported: 2, rowsSkipped: 1 });
    expect(first.body.errors[0]).toMatchObject({ line: 4 });
    const second = await v.agent.post('/journal/import').send({ plugin: 'generic-csv', content: csv }).expect(201);
    expect(second.body).toMatchObject({ rowsImported: 0, rowsSkipped: 3 });
    const list = await v.agent.get('/journal/trades').expect(200);
    expect(list.body.items.map((x: any) => x.direction).sort()).toEqual(['LONG', 'SHORT']);
    expect(list.body.items[0].source).toBe('generic-csv');
    await v.agent.post('/journal/import').send({ plugin: 'unknown', content: csv }).expect(400);
    await v.agent.post('/journal/import').send({ plugin: 'generic-csv', content: 'a'.repeat(1_000_001) }).expect(400);
  });

  it('saves daily journal entries', async () => {
    const v = await t.register();
    const saved = await v.agent.put('/journal/entries/2026-03-03').send({ preMarketPlan: 'Plán A', mood: 4 }).expect(200);
    expect(saved).toBeTruthy();
    const merged = await v.agent.put('/journal/entries/2026-03-03').send({ lessons: 'Trpělivost' }).expect(200);
    expect(merged.body).toMatchObject({ entryDate: '2026-03-03', preMarketPlan: 'Plán A', lessons: 'Trpělivost', mood: 4 });
    expect((await v.agent.get('/journal/entries/2026-03-03').expect(200)).body.lessons).toBe('Trpělivost');
    expect((await v.agent.get('/journal/entries?from=2026-03-01').expect(200)).body).toHaveLength(1);
    await v.agent.put('/journal/entries/2026-13-45').send({}).expect(400);
    await v.agent.delete('/journal/entries/2026-03-03').expect(200);
    await v.agent.delete('/journal/entries/2026-03-03').expect(404);
  });
});
