import { afterEach, expect, test, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useAuth } from './useAuth.js';
import { request } from '../services/request.js';
import { clearSession, getSession } from '../services/sessionStore.js';

const session = { accessToken: 'acc', refreshToken: 'ref', expiresIn: 900, user: { id: 'u1', displayName: 'Runner' } };
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });

afterEach(() => clearSession());

test('AUTH-HOOK-01 login stores the session in memory, exposes no tokens and logout revokes it', async () => {
  const fetchMock = vi.fn(async (url) => {
    if (url.endsWith('/api/auth/login')) return reply(200, session);
    if (url.endsWith('/api/auth/logout')) return { ok: true, status: 204 };
    return reply(200, url.endsWith('/api/me/profile') ? { profile: { bio: 'hi' } } : session.user);
  });
  vi.stubGlobal('fetch', fetchMock);
  const { result } = renderHook(() => useAuth());
  expect(result.current.status).toBe('unauthenticated');

  await act(() => result.current.login({ email: 'Runner@Example.com', password: 'ValidPassword123' }));
  expect(result.current.isAuthenticated).toBe(true);
  expect(result.current.session).toEqual({ user: session.user, expiresIn: 900, phone: '' });
  expect(JSON.stringify(result.current)).not.toContain('acc');
  expect(localStorage.length).toBe(0);
  await waitFor(() => expect(result.current.profile).toEqual({ bio: 'hi' }));

  await act(() => result.current.logout());
  expect(result.current.status).toBe('unauthenticated');
  expect(result.current.profile).toBeNull();
  const logout = fetchMock.mock.calls.find(([url]) => url.endsWith('/api/auth/logout'));
  expect(JSON.parse(logout[1].body)).toEqual({ refreshToken: 'ref' });
});

test('AUTH-HOOK-02 a 401 anywhere in the app signs the UI out', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => (url.endsWith('/api/auth/login') ? reply(200, session) : reply(401, { error: { code: 'X', message: 'x' } }))));
  const { result } = renderHook(() => useAuth());
  await act(() => result.current.login({ email: 'a@b.co', password: 'ValidPassword123' }));
  await act(async () => { await request('/api/runs').catch(() => {}); });
  expect(getSession()).toBeNull();
  expect(result.current.isAuthenticated).toBe(false);
  expect(result.current.user).toBeNull();
});

test('AUTH-HOOK-03 a failed login records the server message and re-throws the typed error', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(401, { error: { code: 'AUTH_FAILED', message: 'Incorrect email or password.' } })));
  const { result } = renderHook(() => useAuth());
  let caught;
  await act(async () => { caught = await result.current.login({ email: 'a@b.co', password: 'wrong-password' }).catch((error) => error); });
  expect(caught).toMatchObject({ status: 401, code: 'AUTH_FAILED' });
  expect(result.current.error).toBe('Incorrect email or password.');
  expect(result.current.isAuthenticated).toBe(false);
});
