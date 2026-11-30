import { createTestApp, PASSWORD, TestApp } from '../helpers/app';

describe('auth API', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.close(); });

  it('registers, sets an httpOnly SameSite=Lax cookie and never returns the hash', async () => {
    const res = await t.anon().post('/auth/register').send({ email: 'Alice@Example.com', password: PASSWORD, displayName: 'Alice' }).expect(201);
    expect(res.body.user).toMatchObject({ email: 'Alice@Example.com', displayName: 'Alice' });
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(JSON.stringify(res.body)).not.toMatch(/password|hash/i);
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('tm_token='))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
  });

  it('stores a bcrypt hash, not the password', async () => {
    const row = await t.db.one<{ password_hash: string }>(`SELECT password_hash FROM users WHERE lower(email) = 'alice@example.com'`);
    expect(row!.password_hash).toMatch(/^\$2[aby]\$12\$/);
    expect(row!.password_hash).not.toContain(PASSWORD);
  });

  it('rejects duplicate e-mails case-insensitively', async () => {
    await t.anon().post('/auth/register').send({ email: 'alice@example.com', password: PASSWORD, displayName: 'A2' }).expect(409);
  });

  it('validates registration input', async () => {
    const a = t.anon();
    await a.post('/auth/register').send({ email: 'nope', password: PASSWORD, displayName: 'x' }).expect(400);
    await a.post('/auth/register').send({ email: 'b@example.com', password: 'short', displayName: 'x' }).expect(400);
    await a.post('/auth/register').send({ email: 'b@example.com', password: PASSWORD }).expect(400);
    await a.post('/auth/register').send({ email: 'b@example.com', password: PASSWORD, displayName: 'x', isAdmin: true }).expect(400);
  });

  it('logs in with the cookie flow and serves /auth/me', async () => {
    const agent = t.anon();
    await agent.post('/auth/login').send({ email: 'ALICE@example.com', password: PASSWORD }).expect(200);
    const me = await agent.get('/auth/me').expect(200);
    expect(me.body.email).toBe('Alice@Example.com');
  });

  it('accepts the Bearer token as well', async () => {
    const login = await t.anon().post('/auth/login').send({ email: 'alice@example.com', password: PASSWORD }).expect(200);
    await t.anon().get('/auth/me').set('Authorization', `Bearer ${login.body.accessToken}`).expect(200);
  });

  it('gives the same generic error for a wrong password and an unknown user', async () => {
    const wrong = await t.anon().post('/auth/login').send({ email: 'alice@example.com', password: 'wrong-password-123' }).expect(401);
    const unknown = await t.anon().post('/auth/login').send({ email: 'ghost@example.com', password: 'wrong-password-123' }).expect(401);
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  it('logs out by clearing the cookie', async () => {
    const agent = t.anon();
    await agent.post('/auth/login').send({ email: 'alice@example.com', password: PASSWORD }).expect(200);
    const res = await agent.post('/auth/logout').expect(204);
    expect((res.headers['set-cookie'] as unknown as string[]).join(';')).toMatch(/tm_token=;/);
    await agent.get('/auth/me').expect(401);
  });

  it('rejects missing, malformed, tampered and wrong-algorithm tokens', async () => {
    await t.anon().get('/auth/me').expect(401);
    await t.anon().get('/auth/me').set('Authorization', 'Bearer not.a.jwt').expect(401);
    const login = await t.anon().post('/auth/login').send({ email: 'alice@example.com', password: PASSWORD }).expect(200);
    const [h, p, s] = (login.body.accessToken as string).split('.');
    await t.anon().get('/auth/me').set('Authorization', `Bearer ${h}.${p}.${s.slice(0, -2)}xx`).expect(401);
    const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    await t.anon().get('/auth/me').set('Authorization', `Bearer ${none}.${p}.`).expect(401);
  });

  it('rejects a token for a user that no longer exists', async () => {
    const u = await t.register();
    await t.db.query('DELETE FROM users WHERE id = $1', [u.id]);
    await u.agent.get('/auth/me').expect(401);
  });
});
