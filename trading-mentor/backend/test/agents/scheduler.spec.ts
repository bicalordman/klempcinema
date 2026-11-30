import { SchedulerService } from '../../src/scheduler/scheduler.service';
import { createTestApp, seedHistory, TestApp } from '../helpers/app';

describe('SchedulerService', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });

  it('runs the morning agent at 07:00 and reports at 22:00 in each user timezone, only then', async () => {
    const prague = await t.register();
    const ny = await t.register();
    await ny.agent.put('/settings').send({ timezone: 'America/New_York' }).expect(200);
    await seedHistory(prague);
    const scheduler = t.app.get(SchedulerService);

    // 2026-01-12 06:00Z = 07:00 Prague, 01:00 New York
    expect(await scheduler.tick(new Date('2026-01-12T06:00:00Z'))).toEqual({ morning: 1, reports: 0 });
    expect((await prague.agent.get('/agents/morning/latest').expect(200)).body.date).toBe('2026-01-12');
    await ny.agent.get('/agents/morning/latest').expect(404);

    expect(await scheduler.tick(new Date('2026-01-12T10:00:00Z'))).toEqual({ morning: 0, reports: 0 });
  });

  it('generates daily, weekly (Sunday) and monthly (month end) reports at 22:00 local time', async () => {
    const u = await t.register();
    await seedHistory(u);
    const scheduler = t.app.get(SchedulerService);
    const before = Number((await t.db.one<{ c: string }>('SELECT count(*) AS c FROM reports WHERE user_id = $1', [u.id]))?.c);
    expect(before).toBe(0);

    // Sunday 2026-01-11 21:00Z = 22:00 Prague -> daily + weekly
    const total = await scheduler.tick(new Date('2026-01-11T21:00:00Z'));
    expect(total.reports).toBeGreaterThanOrEqual(2);
    const types = (await u.agent.get('/reports').expect(200)).body.map((r: any) => r.periodType).sort();
    expect(types).toEqual(['daily', 'weekly']);

    // Saturday 2026-01-31 21:00Z = 22:00 Prague, last day of month -> daily + monthly
    await scheduler.tick(new Date('2026-01-31T21:00:00Z'));
    const monthly = (await u.agent.get('/reports?type=monthly').expect(200)).body;
    expect(monthly).toHaveLength(1);
    expect(monthly[0]).toMatchObject({ periodStart: '2026-01-01', periodEnd: '2026-01-31' });
  });

  it('is idempotent for repeated ticks in the same hour', async () => {
    const u = await t.register();
    await seedHistory(u);
    const scheduler = t.app.get(SchedulerService);
    const now = new Date('2026-01-06T21:30:00Z');
    await scheduler.tick(now);
    await scheduler.tick(now);
    const c = await t.db.one<{ c: string }>(`SELECT count(*) AS c FROM reports WHERE user_id = $1 AND period_type = 'daily'`, [u.id]);
    expect(Number(c?.c)).toBe(1);
  });
});
