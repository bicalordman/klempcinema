import { createTestApp, seedHistory, TestApp, TestUser } from '../helpers/app';

describe('analysis / discipline / psychology / patterns / reports API', () => {
  let t: TestApp;
  let u: TestUser;
  beforeAll(async () => {
    t = await createTestApp();
    u = await t.register();
    await seedHistory(u);
  });
  afterAll(async () => { await t.close(); });

  describe('analysis', () => {
    it('returns metrics, equity curve and breakdowns for a range', async () => {
      const res = await u.agent.get('/analysis/overview?from=2026-01-05&to=2026-01-09').expect(200);
      expect(res.body.metrics.tradeCount).toBe(13);
      expect(res.body.equity).toHaveLength(13);
      expect(res.body.equity[12].cumulative).toBe(res.body.metrics.netPnl);
      expect(res.body.daily.map((d: any) => d.tradeDate)).toEqual(['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09']);
      expect(res.body.bySetup.map((b: any) => b.key).sort()).toEqual(['Breakout', 'Pullback', 'Reversal']);
      expect(res.body.byHour.length).toBeGreaterThan(3);
      const breakout = res.body.bySetup.find((b: any) => b.key === 'Breakout');
      expect(breakout.netPnl).toBeGreaterThan(0);
      expect(res.body.bySetup.find((b: any) => b.key === 'Reversal').netPnl).toBeLessThan(0);
    });

    it('limits ranges and validates dates', async () => {
      await u.agent.get('/analysis/overview?from=2026-02-01&to=2026-01-01').expect(400);
      await u.agent.get('/analysis/overview?from=2020-01-01&to=2026-01-01').expect(400);
      await u.agent.get('/analysis/overview?from=bad').expect(400);
      const empty = await u.agent.get('/analysis/overview?from=2025-01-01&to=2025-01-31').expect(200);
      expect(empty.body.metrics.tradeCount).toBe(0);
    });
  });

  describe('discipline', () => {
    it('tracks overtrading, revenge trading and plan violations per day', async () => {
      const daily = (await u.agent.get('/discipline/daily?from=2026-01-05&to=2026-01-09').expect(200)).body;
      const byDay = Object.fromEntries(daily.map((d: any) => [d.tradeDate, d]));
      expect(byDay['2026-01-05']).toMatchObject({ tradeCount: 3, limitReached: true, overtrading: false, revengeCount: 0, score: 100 });
      expect(byDay['2026-01-06'].revengeCount).toBe(2);
      expect(byDay['2026-01-06'].score).toBeLessThanOrEqual(60);
      expect(byDay['2026-01-07']).toMatchObject({ tradeCount: 4, overtrading: true, planViolations: 1 });
      expect(byDay['2026-01-09'].planViolations).toBe(1);
    });

    it('summarises a range', async () => {
      const s = (await u.agent.get('/discipline/summary?from=2026-01-05&to=2026-01-09').expect(200)).body;
      expect(s).toMatchObject({ tradingDays: 5, overtradingDays: 1, revengeTrades: 2, planViolations: 2 });
      expect(s.limitReachedDays).toBe(3);
    });

    it('re-evaluates a day on demand through the DisciplineAgent', async () => {
      const r = await u.agent.post('/discipline/evaluate').send({ date: '2026-01-07' }).expect(201);
      expect(r.body.evaluation).toMatchObject({ tradeCount: 4, overtrading: true });
      await u.agent.post('/discipline/evaluate').send({ date: 'x' }).expect(400);
    });
  });

  describe('psychology', () => {
    it('serves a long-term profile with the five scores', async () => {
      const p = (await u.agent.get('/psychology/profile').expect(200)).body;
      for (const k of ['discipline', 'patience', 'impulsivity', 'consistency', 'riskTolerance']) {
        expect(p[k]).toBeGreaterThanOrEqual(0);
        expect(p[k]).toBeLessThanOrEqual(100);
      }
      expect(p.snapshotsCount).toBe(5);
      expect(['conservative', 'moderate', 'aggressive']).toContain(p.riskLabel);
      expect(p.insights.length).toBeGreaterThan(0);
    });

    it('stores one snapshot per trading day and rebuilds idempotently', async () => {
      const snaps = (await u.agent.get('/psychology/snapshots?from=2026-01-01&to=2026-01-31').expect(200)).body;
      expect(snaps.map((s: any) => s.snapshotDate)).toEqual(['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09']);
      const before = (await u.agent.get('/psychology/profile').expect(200)).body;
      await u.agent.post('/psychology/rebuild').expect(201);
      const after = (await u.agent.get('/psychology/profile').expect(200)).body;
      for (const k of ['discipline', 'patience', 'impulsivity', 'consistency', 'riskTolerance']) expect(after[k]).toBe(before[k]);
      expect(snaps[0].details.revengeRate).toBe(0);
      expect(snaps[1].details.revengeRate).toBeGreaterThan(0);
      expect(snaps[1].impulsivity).toBeGreaterThan(snaps[0].impulsivity);
    });

    it('answers 404 for a user without trades', async () => {
      const fresh = await t.register();
      await fresh.agent.get('/psychology/profile').expect(404);
    });
  });

  describe('patterns', () => {
    it('discovers best/worst hours, weekdays, setups, news and trade-count impact', async () => {
      const p = (await u.agent.get('/patterns').expect(200)).body;
      expect(p.sampleSize).toBe(13);
      expect(p.hours.best[0].key).toBe('09');
      expect(p.hours.worst[0].key).toBe('15');
      expect(p.weekdays.best.length).toBeGreaterThan(0);
      expect(p.setups.best[0].key).toBe('Breakout');
      expect(p.setups.worst[0].key).toBe('Reversal');
      expect(p.tradeCountImpact.buckets.map((b: any) => b.key)).toEqual(['1', '2', '3', '4+']);
      expect(p.newsImpact).toHaveProperty('verdict');
    });

    it('persists insights when refreshed through the PatternAgent', async () => {
      const r = (await u.agent.post('/patterns/refresh').expect(201)).body;
      expect(r.summary).toMatch(/Nejlepší hodiny/);
      const rows = await t.db.query('SELECT dimension FROM pattern_insights WHERE user_id = $1 ORDER BY dimension', [u.id]);
      expect(rows.map((x: any) => x.dimension)).toEqual(['hour', 'news_impact', 'setup', 'trade_count', 'weekday']);
    });

    it('reflects high-impact news in the news impact pattern', async () => {
      await u.agent.post('/market/events').send({ kind: 'economic', title: 'CPI', impact: 'high', eventTime: '2026-01-06T14:10:00Z', currency: 'USD' }).expect(201);
      const p = (await u.agent.get('/patterns').expect(200)).body;
      expect(p.newsImpact.nearNews.trades).toBe(3);
      expect(p.newsImpact.expectancyDelta).toBeLessThan(0);
    });
  });

  describe('reports', () => {
    it('generates daily, weekly and monthly reports and lists them', async () => {
      const daily = (await u.agent.post('/reports/generate').send({ type: 'daily', date: '2026-01-06' }).expect(201)).body.report;
      expect(daily).toMatchObject({ periodType: 'daily', periodStart: '2026-01-06', periodEnd: '2026-01-06' });
      expect(daily.content.discipline.revengeTrades).toBe(2);
      const weekly = (await u.agent.post('/reports/generate').send({ type: 'weekly', date: '2026-01-07' }).expect(201)).body.report;
      expect(weekly).toMatchObject({ periodStart: '2026-01-05', periodEnd: '2026-01-11' });
      expect(weekly.metrics.tradeCount).toBe(13);
      expect(weekly.content.patterns).toBeTruthy();
      expect(weekly.content.psychology).toBeTruthy();
      const monthly = (await u.agent.post('/reports/generate').send({ type: 'monthly', date: '2026-01-20' }).expect(201)).body.report;
      expect(monthly).toMatchObject({ periodStart: '2026-01-01', periodEnd: '2026-01-31' });

      const list = (await u.agent.get('/reports').expect(200)).body;
      expect(list).toHaveLength(3);
      expect((await u.agent.get('/reports?type=weekly').expect(200)).body).toHaveLength(1);
      const one = (await u.agent.get(`/reports/${weekly.id}`).expect(200)).body;
      expect(one.summary).toBe(weekly.summary);
    });

    it('regenerating a report updates it in place', async () => {
      await u.agent.post('/reports/generate').send({ type: 'daily', date: '2026-01-06' }).expect(201);
      expect((await u.agent.get('/reports?type=daily').expect(200)).body).toHaveLength(1);
    });

    it('validates input and hides other users reports', async () => {
      await u.agent.post('/reports/generate').send({ type: 'yearly' }).expect(400);
      await u.agent.post('/reports/generate').send({ type: 'daily', date: '2026-99-99' }).expect(400);
      await u.agent.get('/reports?type=yearly').expect(400);
      await u.agent.get('/reports/not-a-uuid').expect(400);
      const id = (await u.agent.get('/reports').expect(200)).body[0].id;
      const other = await t.register();
      await other.agent.get(`/reports/${id}`).expect(404);
      expect((await other.agent.get('/reports').expect(200)).body).toEqual([]);
    });

    it('reports an empty period honestly', async () => {
      const r = (await u.agent.post('/reports/generate').send({ type: 'daily', date: '2025-06-01' }).expect(201)).body.report;
      expect(r.metrics.tradeCount).toBe(0);
      expect(r.summary).toMatch(/žádné uzavřené obchody/);
    });
  });
});
