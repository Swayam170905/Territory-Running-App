import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_ORIGIN } from './config.js';
import { ApiError, AUTH, parseRetryAfter, refreshAccessToken, request } from './request.js';
import { clearSession, getSession, setSession, subscribe } from './sessionStore.js';

const json = (status, body, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: new Headers(headers), json: async () => body });
const user = { id: 'u1' };

beforeEach(() => clearSession());
afterEach(() => clearSession());

describe('request helper', () => {
  it('REQ-01 adds the Bearer token for the API and never for a third-party URL', async () => {
    setSession({ accessToken: 'access-1', refreshToken: 'refresh-1', user });
    const fetchMock = vi.fn().mockResolvedValue(json(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await request('/api/me');
    await request('https://geocoder.example/reverse?lat=1');
    expect(fetchMock.mock.calls[0][0]).toBe(`${API_ORIGIN}/api/me`);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer access-1');
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBeUndefined();
  });

  it('REQ-02 maps the API error envelope into ApiError { status, code, message, requestId }', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(409, { error: { code: 'RUN_FINISHED', message: 'This run is already finished.' } },
      { 'X-Request-Id': 'req-123' })));
    const error = await request('/api/runs/1/finish', { method: 'POST' }).catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: 'RUN_FINISHED', message: 'This run is already finished.', requestId: 'req-123', retryAfter: null });
  });

  it('REQ-03 gives a plain-English message when the body is not the envelope (e.g. an HTML 502)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502, json: async () => { throw new SyntaxError('<html>'); } }));
    await expect(request('/api/me')).rejects.toMatchObject({ status: 502, code: 'REQUEST_FAILED',
      message: 'The server could not complete this request. Try again in a moment.' });
  });

  it('REQ-04 surfaces retryAfter on 429 from Retry-After or the draft-8 RateLimit header', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(429, { error: { code: 'RATE_LIMITED', message: 'Slow down.' } }, { 'Retry-After': '30' })));
    await expect(request('/api/runs')).rejects.toMatchObject({ status: 429, code: 'RATE_LIMITED', retryAfter: 30 });
    expect(parseRetryAfter(new Headers({ RateLimit: '"15-in-15min";r=0;t=42' }))).toBe(42);
    expect(parseRetryAfter(new Headers({ 'Retry-After': 'Wed, 01 Dec 2026 10:00:30 GMT' }), Date.parse('2026-12-01T10:00:00Z'))).toBe(30);
    expect(parseRetryAfter(new Headers())).toBeNull();
  });

  it('REQ-05 a 401 rotates the refresh token once and retries with the new access token', async () => {
    setSession({ accessToken: 'old', refreshToken: 'refresh-1', user });
    const fetchMock = vi.fn(async (url, options) => {
      if (url.endsWith('/api/auth/refresh')) return json(200, { accessToken: 'new', refreshToken: 'refresh-2', expiresIn: 900, user });
      return options.headers.Authorization === 'Bearer new' ? json(200, { id: 'u1' }) : json(401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    // Two requests fail at once: only one refresh call is made (single flight).
    const [a, b] = await Promise.all([request('/api/me'), request('/api/me/profile')]);
    expect(a).toEqual({ id: 'u1' });
    expect(b).toEqual({ id: 'u1' });
    expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/api/auth/refresh'))).toHaveLength(1);
    expect(getSession()).toMatchObject({ accessToken: 'new', refreshToken: 'refresh-2' });
  });

  it('REQ-06 a refused refresh token clears the session (logout cleanup) and notifies subscribers', async () => {
    setSession({ accessToken: 'old', refreshToken: 'stolen-or-expired', user });
    const reasons = [];
    const unsubscribe = subscribe((_session, reason) => reasons.push(reason));
    vi.stubGlobal('fetch', vi.fn(async (url) => (url.endsWith('/api/auth/refresh')
      ? json(401, { error: { code: 'REFRESH_REUSED', message: 'x' } })
      : json(401, { error: { code: 'UNAUTHORIZED', message: 'x' } }))));

    await expect(request('/api/me')).rejects.toMatchObject({ status: 401, code: 'SESSION_EXPIRED' });
    expect(getSession()).toBeNull();
    expect(reasons).toEqual(['expired']);
    unsubscribe();
  });

  it('REQ-07 a network failure during refresh keeps the session for a later retry', async () => {
    setSession({ accessToken: 'old', refreshToken: 'refresh-1', user });
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url.endsWith('/api/auth/refresh')) throw new TypeError('Failed to fetch');
      return json(401, {});
    }));
    await expect(refreshAccessToken()).rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
    expect(getSession()).not.toBeNull();
  });

  it('REQ-08 a 401 on a sign-in endpoint (auth: none) never touches the session', async () => {
    setSession({ accessToken: 'keep', refreshToken: 'keep', user });
    const fetchMock = vi.fn().mockResolvedValue(json(401, { error: { code: 'AUTH_FAILED', message: 'Incorrect email or password.' } }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(request('/api/auth/login', { method: 'POST', body: {}, auth: AUTH.NONE })).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
    expect(getSession()?.accessToken).toBe('keep');
  });

  it('REQ-09 auth: required fails before any network call when signed out', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(request('/api/me', { auth: AUTH.REQUIRED })).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('REQ-10 network failure, timeout and caller abort become typed errors and leave no timers', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
      await expect(request('/api/ready')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });

      let signal;
      vi.stubGlobal('fetch', vi.fn((_url, options) => { signal = options.signal; return new Promise(() => {}); }));
      const timedOut = request('/api/ready', { timeoutMs: 1000 }).catch((error) => error);
      await vi.advanceTimersByTimeAsync(1000);
      expect(await timedOut).toMatchObject({ code: 'TIMEOUT' });
      expect(signal.aborted).toBe(true);

      const controller = new AbortController();
      const aborted = request('/api/ready', { signal: controller.signal }).catch((error) => error);
      controller.abort();
      expect(await aborted).toMatchObject({ code: 'ABORTED' });
      expect(signal.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('REQ-11 encodes object bodies as JSON and returns null for 204', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204 });
    vi.stubGlobal('fetch', fetchMock);
    expect(await request('/api/auth/logout', { method: 'POST', body: { refreshToken: 'r' }, auth: AUTH.NONE })).toBeNull();
    const [, options] = fetchMock.mock.calls[0];
    expect(options.body).toBe('{"refreshToken":"r"}');
    expect(options.headers['Content-Type']).toBe('application/json');
  });
});
