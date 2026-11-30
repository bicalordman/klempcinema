import { loadConfig } from '../../src/config/config';

const good = { DATABASE_URL: 'postgres://u@localhost/db', JWT_SECRET: 'x'.repeat(32) };

describe('configuration', () => {
  it('fails fast without a database url or with a short/missing JWT secret', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL is required/);
    expect(() => loadConfig({ DATABASE_URL: 'postgres://u@localhost/db' })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ ...good, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });

  it('has no default secret and sensible defaults otherwise', () => {
    const c = loadConfig(good);
    expect(c.port).toBe(4000);
    expect(c.qdrantCollection).toBe('tm_memory');
    expect(c.allowRegistration).toBe(true);
    expect(c.cookieSecure).toBe(false);
    expect(c.enableScheduler).toBe(false);
  });

  it('enables secure cookies in production and validates feeds', () => {
    expect(loadConfig({ ...good, NODE_ENV: 'production' }).cookieSecure).toBe(true);
    expect(() => loadConfig({ ...good, NEWS_RSS_FEEDS: 'not a url' })).toThrow(/NEWS_RSS_FEEDS/);
    expect(() => loadConfig({ ...good, NEWS_RSS_FEEDS: 'file:///etc/passwd' })).toThrow(/protocol/);
    expect(loadConfig({ ...good, NEWS_RSS_FEEDS: 'https://a.example/rss, https://b.example/feed' }).newsRssFeeds).toHaveLength(2);
  });

  it('honours throttle disabling only in test', () => {
    expect(loadConfig({ ...good, THROTTLE_DISABLED: 'true' }).throttleDisabled).toBe(false);
    expect(loadConfig({ ...good, THROTTLE_DISABLED: 'true', NODE_ENV: 'test' }).throttleDisabled).toBe(true);
  });
});
