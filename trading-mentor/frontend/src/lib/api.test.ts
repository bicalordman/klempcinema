import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, buildUrl, messageOf, UNAUTHORIZED_EVENT } from './api';

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(body === null ? null : JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('buildUrl', () => {
  it('prefixes /api and drops empty query values', () => {
    expect(buildUrl('/journal/trades', { from: '2026-01-01', instrument: '', limit: 25, setup: undefined })).toBe('/api/journal/trades?from=2026-01-01&limit=25');
    expect(buildUrl('/settings')).toBe('/api/settings');
  });
});

describe('messageOf', () => {
  it('joins validation message arrays and falls back otherwise', () => {
    expect(messageOf({ message: ['a', 'b'] }, 'x')).toBe('a b');
    expect(messageOf({ message: 'Dnešní limit dosažen.' }, 'x')).toBe('Dnešní limit dosažen.');
    expect(messageOf(null, 'fallback')).toBe('fallback');
  });
});

describe('api', () => {
  it('sends JSON with the session cookie and parses the response', async () => {
    const fetchMock = mockFetch(200, { ok: true });
    await expect(api('/x', { method: 'POST', body: { a: 1 } })).resolves.toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/x');
    expect(init.credentials).toBe('same-origin');
    expect(init.body).toBe('{"a":1}');
    expect((init.headers as Record<string, string>)['content-type']).toBe('application/json');
  });

  it('returns null for empty bodies (204)', async () => {
    mockFetch(204, null);
    await expect(api('/chat/sessions/1', { method: 'DELETE' })).resolves.toBeNull();
  });

  it('exposes status, code and message of backend errors', async () => {
    mockFetch(409, { statusCode: 409, code: 'DAILY_LIMIT_REACHED', message: 'Dnešní limit dosažen.' });
    const err = await api('/journal/trades', { method: 'POST', body: {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: 'DAILY_LIMIT_REACHED', message: 'Dnešní limit dosažen.' });
  });

  it('broadcasts an unauthorized event on 401 unless anonymous', async () => {
    const handler = vi.fn();
    window.addEventListener(UNAUTHORIZED_EVENT, handler);
    mockFetch(401, { message: 'Přihlášení je vyžadováno' });
    await expect(api('/settings')).rejects.toMatchObject({ status: 401 });
    expect(handler).toHaveBeenCalledTimes(1);
    await expect(api('/auth/login', { method: 'POST', body: {}, anonymous: true })).rejects.toMatchObject({ status: 401 });
    expect(handler).toHaveBeenCalledTimes(1);
    window.removeEventListener(UNAUTHORIZED_EVENT, handler);
  });

  it('reports a network failure as status 0', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('failed'); }));
    await expect(api('/x')).rejects.toMatchObject({ status: 0 });
  });
});
