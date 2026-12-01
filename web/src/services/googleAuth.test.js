import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  beginGoogleSignIn,
  buildGoogleAuthorizationUrl,
  createState,
  PENDING_SIGN_IN_KEY,
  readGoogleRedirect,
  STATE_MAX_AGE_MS,
  statesMatch,
  takePendingSignIn,
} from './googleAuth.js';
import { completeGoogleRedirect, startGoogleSignIn, takeRedirectError } from './authService.js';
import { clearSession, getSession } from './sessionStore.js';

const NOW = Date.parse('2026-12-01T10:00:00Z');
const stateResponse = { ok: true, status: 200, json: async () => ({ state: 'signed.server.nonce', expiresIn: 600 }) };

afterEach(() => {
  sessionStorage.clear();
  clearSession();
  window.history.replaceState(null, '', '/');
});

describe('Google OAuth state', () => {
  it('OAUTH-01 creates a 256-bit URL-safe state with crypto.getRandomValues', () => {
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues');
    const a = createState();
    const b = createState();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[0][0]).toHaveLength(32);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it('OAUTH-02 begin stores state and the API nonce in sessionStorage and puts both in the Google URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue(stateResponse);
    vi.stubGlobal('fetch', fetchMock);
    const result = await beginGoogleSignIn({ clientId: 'client.apps.googleusercontent.com', redirectUri: 'https://run.example/', now: NOW });

    expect(new URL(fetchMock.mock.calls[0][0]).pathname).toBe('/api/auth/google/state');
    const stored = JSON.parse(sessionStorage.getItem(PENDING_SIGN_IN_KEY));
    expect(stored).toEqual({ state: result.state, nonce: 'signed.server.nonce', expiresAt: NOW + STATE_MAX_AGE_MS });
    expect(localStorage.getItem(PENDING_SIGN_IN_KEY)).toBeNull();
    const url = new URL(result.authorizationUrl);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id: 'client.apps.googleusercontent.com', response_type: 'id_token',
      redirect_uri: 'https://run.example/', state: result.state, nonce: 'signed.server.nonce', scope: 'openid email profile' });
  });

  it('OAUTH-03 begin refuses without a client ID and makes no request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(beginGoogleSignIn({ clientId: '' })).rejects.toMatchObject({ code: 'GOOGLE_NOT_CONFIGURED' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('OAUTH-04 the returned state must match, is single use and expires after 10 minutes', () => {
    const save = (expiresAt = NOW + 1000) => sessionStorage.setItem(PENDING_SIGN_IN_KEY, JSON.stringify({ state: 'abc', nonce: 'n1', expiresAt }));
    save();
    expect(takePendingSignIn('abc', { now: NOW })).toBe('n1');
    expect(() => takePendingSignIn('abc', { now: NOW })).toThrow(expect.objectContaining({ code: 'GOOGLE_STATE_MISSING' }));
    save();
    expect(() => takePendingSignIn('abd', { now: NOW })).toThrow(expect.objectContaining({ code: 'GOOGLE_STATE_MISMATCH' }));
    expect(sessionStorage.getItem(PENDING_SIGN_IN_KEY)).toBeNull();
    save(NOW);
    expect(() => takePendingSignIn('abc', { now: NOW })).toThrow(expect.objectContaining({ code: 'GOOGLE_STATE_EXPIRED' }));
    expect(statesMatch('abc', 'abc')).toBe(true);
    expect(statesMatch('', '')).toBe(false);
    expect(statesMatch(undefined, 'abc')).toBe(false);
  });

  it('OAUTH-05 reads id_token/state/error from the redirect fragment and ignores normal anchors', () => {
    expect(readGoogleRedirect('#id_token=T&state=S')).toEqual({ idToken: 'T', state: 'S', error: null });
    expect(readGoogleRedirect('#error=access_denied&state=S')).toEqual({ idToken: null, state: 'S', error: 'access_denied' });
    expect(readGoogleRedirect('#dashboard')).toBeNull();
    expect(readGoogleRedirect('')).toBeNull();
    expect(buildGoogleAuthorizationUrl({ clientId: 'c', redirectUri: 'https://x/', state: 's', nonce: 'n' })).toContain('prompt=select_account');
  });

  it('OAUTH-06 startGoogleSignIn navigates to Google after storing the state', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(stateResponse));
    const navigate = vi.fn();
    const { authorizationUrl } = await startGoogleSignIn({ navigate, clientId: 'client-id', redirectUri: 'https://run.example/' });
    expect(navigate).toHaveBeenCalledWith(authorizationUrl);
    expect(sessionStorage.getItem(PENDING_SIGN_IN_KEY)).not.toBeNull();
  });

  it('OAUTH-07 the bootstrap completes a valid redirect, strips the token from the URL and opens the dashboard', async () => {
    sessionStorage.setItem(PENDING_SIGN_IN_KEY, JSON.stringify({ state: 'S', nonce: 'N', expiresAt: Date.now() + 60000 }));
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200,
      json: async () => ({ accessToken: 'a', refreshToken: 'r', expiresIn: 900, user: { id: 'g1' } }) });
    vi.stubGlobal('fetch', fetchMock);
    window.history.replaceState(null, '', '/#id_token=ID.TOKEN&state=S');

    const pending = completeGoogleRedirect();
    expect(window.location.hash).toBe(''); // the ID token leaves the address bar before any await
    expect(await pending).toBe(true);
    expect(window.location.hash).toBe('#dashboard');
    expect(getSession()?.user.id).toBe('g1');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ idToken: 'ID.TOKEN', state: 'N' });
  });

  it('OAUTH-08 a forged redirect (no pending state) is refused without calling the API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    window.history.replaceState(null, '', '/#id_token=ATTACKER.TOKEN&state=guess');
    expect(await completeGoogleRedirect()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getSession()).toBeNull();
    expect(window.location.hash).toBe('#auth');
    expect(takeRedirectError()).toMatchObject({ code: 'GOOGLE_STATE_MISSING' });
    expect(takeRedirectError()).toBeNull();
    expect(completeGoogleRedirect()).toBeNull(); // nothing left in the URL
  });
});
