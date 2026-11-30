import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { ModulesContainer } from '@nestjs/core/injector/modules-container';
import { IS_PUBLIC } from '../../src/common/decorators';
import { createTestApp, PASSWORD, seedHistory, TestApp } from '../helpers/app';
import { JwtService } from '@nestjs/jwt';
import { INestApplication } from '@nestjs/common';

interface RouteInfo {
  method: string;
  path: string;
  isPublic: boolean;
}

const METHODS: Record<number, string> = { 0: 'GET', 1: 'POST', 2: 'PUT', 3: 'DELETE', 4: 'PATCH' };

function discoverRoutes(app: INestApplication): RouteInfo[] {
  const discovery = new DiscoveryService(app.get(ModulesContainer));
  const scanner = new MetadataScanner();
  const reflector = app.get(Reflector);
  const routes: RouteInfo[] = [];
  for (const wrapper of discovery.getControllers()) {
    const { instance, metatype } = wrapper;
    if (!instance || !metatype) continue;
    const base = Reflect.getMetadata('path', metatype) as string;
    for (const name of scanner.getAllMethodNames(Object.getPrototypeOf(instance))) {
      const handler = instance[name];
      const method = Reflect.getMetadata('method', handler) as number | undefined;
      if (method === undefined) continue;
      const sub = Reflect.getMetadata('path', handler) as string;
      const path = `/${[base, sub].filter((p) => p && p !== '/').join('/')}`.replace(/\/+/g, '/');
      routes.push({ method: METHODS[method], path, isPublic: Boolean(reflector.getAllAndOverride(IS_PUBLIC, [handler, metatype])) });
    }
  }
  return routes;
}

describe('security', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });

  describe('authentication coverage', () => {
    it('discovers every route and only whitelists the intended public ones', () => {
      const routes = discoverRoutes(t.app);
      expect(routes.length).toBeGreaterThanOrEqual(51);
      const publicRoutes = routes.filter((r) => r.isPublic).map((r) => `${r.method} ${r.path}`).sort();
      expect(publicRoutes).toEqual(['GET /health', 'POST /auth/login', 'POST /auth/register', 'POST /integrations/tradingview/webhook/:token']);
    });

    it('rejects every non-public route without credentials with 401', async () => {
      const routes = discoverRoutes(t.app).filter((r) => !r.isPublic);
      const failures: string[] = [];
      for (const r of routes) {
        const path = r.path.replace(/:\w+/g, '11111111-1111-4111-8111-111111111111');
        const res = await (t.anon() as any)[r.method.toLowerCase()](path).send({});
        if (res.status !== 401) failures.push(`${r.method} ${r.path} -> ${res.status}`);
      }
      expect(failures).toEqual([]);
    });

    it('rejects tampered, wrong-algorithm, expired and unsigned tokens', async () => {
      const u = await t.register();
      const jwt = t.app.get(JwtService);
      const [h, p, s] = u.token.split('.');
      const forgedPayload = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), sub: '00000000-0000-4000-8000-000000000000' })).toString('base64url');
      const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const expired = await jwt.signAsync({ sub: u.id, email: u.email }, { expiresIn: -10 });
      const wrongSecret = await jwt.signAsync({ sub: u.id, email: u.email }, { secret: 'another-secret-another-secret-0000' });
      const tokens = [`${h}.${forgedPayload}.${s}`, `${noneHeader}.${p}.`, `${noneHeader}.${p}`, expired, wrongSecret, 'garbage', ''];
      for (const token of tokens) {
        await t.anon().get('/auth/me').set('Authorization', `Bearer ${token}`).expect(401);
      }
      await t.anon().get('/auth/me').set('Cookie', 'tm_token=garbage').expect(401);
      await t.anon().get('/auth/me').set('Authorization', `Bearer ${u.token}`).expect(200);
    });
  });

  describe('tenant isolation (IDOR)', () => {
    it('hides every resource of user A from user B and never accepts a foreign userId', async () => {
      const a = await t.register();
      const b = await t.register();
      await seedHistory(a);
      const trades = (await a.agent.get('/journal/trades').expect(200)).body;
      const tradeId = (trades.items ?? trades)[0].id;
      const report = (await a.agent.post('/reports/generate').send({ type: 'daily', date: '2026-01-06' }).expect(201)).body.report;
      const chat = (await a.agent.post('/chat/messages').send({ message: 'Jak mi šla disciplína?' }).expect(201)).body;
      const ev = (await a.agent.post('/market/events').send({ kind: 'news', title: 'A only', impact: 'low', eventTime: '2026-01-06T10:00:00Z' }).expect(201)).body;

      await b.agent.get(`/journal/trades/${tradeId}`).expect(404);
      await b.agent.patch(`/journal/trades/${tradeId}`).send({ notes: 'hacked' }).expect(404);
      await b.agent.delete(`/journal/trades/${tradeId}`).expect(404);
      await b.agent.get(`/reports/${report.id}`).expect(404);
      await b.agent.get(`/chat/sessions/${chat.sessionId}/messages`).expect(404);
      await b.agent.delete(`/market/events/${ev.id}`).expect(404);

      const emptyBodies = [
        (await b.agent.get('/journal/trades').expect(200)).body,
        (await b.agent.get('/reports').expect(200)).body,
        (await b.agent.get('/chat/sessions').expect(200)).body,
        (await b.agent.get('/discipline/events').expect(200)).body,
        (await b.agent.get('/psychology/snapshots').expect(200)).body,
      ];
      for (const body of emptyBodies) expect(JSON.stringify(body)).not.toContain(a.id);
      expect((await b.agent.get('/journal/trades').expect(200)).body.total ?? 0).toBe(0);
      expect((await b.agent.get('/analysis/overview?from=2026-01-01&to=2026-12-31').expect(200)).body.metrics.tradeCount).toBe(0);

      const stillThere = (await a.agent.get(`/journal/trades/${tradeId}`).expect(200)).body;
      expect(stillThere.notes).not.toBe('hacked');

      const spoof = await b.agent.post('/journal/trades').send({ userId: a.id, instrument: 'EURUSD', direction: 'LONG', openedAt: '2026-02-02T08:00:00Z', entryPrice: 1, size: 1 });
      expect(spoof.status).toBe(400);
    });
  });

  describe('HTTP hardening', () => {
    it('sets security headers and hides the framework', async () => {
      const res = await t.anon().get('/health').expect(200);
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['strict-transport-security']).toBeDefined();
      expect(res.headers['x-frame-options']).toBeDefined();
    });

    it('sets the session cookie as HttpOnly and SameSite=Lax', async () => {
      const res = await t.anon().post('/auth/register').send({ email: `cookie-${Date.now()}@example.com`, password: PASSWORD, displayName: 'Cookie' }).expect(201);
      const cookie = ([] as string[]).concat(res.headers['set-cookie'] as unknown as string[]).join(';');
      expect(cookie).toMatch(/tm_token=/);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Lax/i);
    });

    it('does not allow cross-origin requests when no origin is configured', async () => {
      const res = await t.anon().get('/health').set('Origin', 'https://evil.example');
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('rejects oversized bodies and unknown / non-whitelisted fields', async () => {
      const u = await t.register();
      await u.agent.post('/journal/import').send({ csv: 'x'.repeat(2_000_000) }).expect(413);
      await u.agent.put('/settings').send({ role: 'admin' }).expect(400);
      await u.agent.put('/settings').set('content-type', 'application/json').send('{"__proto__":{"admin":true},"timezone":"Europe/Prague"}');
      expect(({} as Record<string, unknown>).admin).toBeUndefined();
    });

    it('does not leak internals in errors', async () => {
      const u = await t.register();
      const res = await u.agent.get('/journal/trades/not-a-uuid').expect(400);
      expect(JSON.stringify(res.body)).not.toMatch(/node_modules|at \w+ \(|SELECT|pg_/i);
      const missing = await u.agent.get('/does-not-exist').expect(404);
      expect(JSON.stringify(missing.body)).not.toMatch(/node_modules|stack/i);
    });

    it('is not vulnerable to SQL injection through query parameters', async () => {
      const u = await t.register();
      await seedHistory(u);
      const evil = encodeURIComponent("2026-01-05'; DROP TABLE trades;--");
      await u.agent.get(`/journal/trades?from=${evil}`).expect(400);
      await u.agent.get(`/journal/trades?instrument=${encodeURIComponent("EURUSD' OR '1'='1")}`).expect(200).then((r) => {
        expect(((r.body.items ?? r.body) as unknown[]).length).toBe(0);
      });
      expect(Number((await t.db.one<{ c: string }>('SELECT count(*) AS c FROM trades'))?.c)).toBeGreaterThan(0);
    });
  });

  describe('credentials', () => {
    it('never returns or stores plaintext passwords and does not reveal which part of a login failed', async () => {
      const email = `pw-${Date.now()}@example.com`;
      const reg = await t.anon().post('/auth/register').send({ email, password: PASSWORD, displayName: 'Pw' }).expect(201);
      expect(JSON.stringify(reg.body)).not.toContain(PASSWORD);
      expect(JSON.stringify(reg.body)).not.toMatch(/hash|password/i);
      const row = await t.db.one<{ password_hash: string }>('SELECT password_hash FROM users WHERE email = $1', [email]);
      expect(row?.password_hash).toMatch(/^\$2[aby]\$12\$/);
      const wrongPw = await t.anon().post('/auth/login').send({ email, password: 'wrong-password-123' }).expect(401);
      const wrongUser = await t.anon().post('/auth/login').send({ email: `nobody-${Date.now()}@example.com`, password: PASSWORD }).expect(401);
      expect(wrongPw.body.message).toBe(wrongUser.body.message);
    });
  });
});

describe('security with rate limiting enabled', () => {
  let t: TestApp;
  const previous = process.env.THROTTLE_DISABLED;

  beforeAll(async () => {
    process.env.THROTTLE_DISABLED = 'false';
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
    process.env.THROTTLE_DISABLED = previous;
  });

  it('throttles repeated login attempts with 429', async () => {
    const email = `brute-${Date.now()}@example.com`;
    const statuses: number[] = [];
    for (let i = 0; i < 14; i++) {
      statuses.push((await t.anon().post('/auth/login').send({ email, password: 'wrong-password-123' })).status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429, 429, 429]);
  });
});
