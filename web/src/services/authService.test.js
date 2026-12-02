import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  normalizeEmail,
  validatePhone,
  validateDisplayName,
  validatePassword,
  getStoredSession,
  saveSession,
  clearStoredSession,
  registerUser,
  loginUser,
  googleLoginUser,
  logoutUser,
  authenticatedFetch,
  fetchCurrentUser,
  validateActionToken,
  formatAuthErrorMessage,
  requestPasswordReset,
  confirmPasswordReset,
  changePassword,
  requestEmailVerification,
  confirmEmailVerification,
  listActiveSessions,
  revokeActiveSession,
  listAuthIdentities,
  linkGoogleAccount,
  AUTH_SESSION_KEY,
} from './authService.js';
import { purgeLegacySession } from './sessionStore.js';
import { PENDING_SIGN_IN_KEY } from './googleAuth.js';

describe('authService', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    clearStoredSession();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    clearStoredSession();
  });

  describe('Validation & Normalization', () => {
    it('normalizes emails to lowercase trimmed format', () => {
      expect(normalizeEmail('  Arjun.Sharma@GMAIL.COM  ')).toBe('arjun.sharma@gmail.com');
      expect(normalizeEmail('TEST@Example.com')).toBe('test@example.com');
      expect(normalizeEmail(null)).toBe('');
    });

    it('validates phone numbers correctly', () => {
      expect(validatePhone('+919876543210')).toBe(true);
      expect(validatePhone('+91 98765 43210')).toBe(true);
      expect(validatePhone('(555) 123-4567')).toBe(true);
      expect(validatePhone('9876543210')).toBe(true);
      expect(validatePhone('12345')).toBe(false);
      expect(validatePhone('abc123456789')).toBe(false);
      expect(validatePhone('')).toBe(false);
    });

    it('validates display names', () => {
      expect(validateDisplayName('Arjun Sharma')).toBe(true);
      expect(validateDisplayName('A')).toBe(false);
      expect(validateDisplayName('   ')).toBe(false);
      expect(validateDisplayName('A'.repeat(61))).toBe(false);
    });

    it('validates minimum password length', () => {
      expect(validatePassword('12345678')).toBe(true);
      expect(validatePassword('short')).toBe(false);
      expect(validatePassword('')).toBe(false);
    });
  });

  describe('Session Storage', () => {
    it('keeps the session in memory and never writes tokens to Web Storage', () => {
      const mockSession = {
        accessToken: 'access.mock.jwt',
        refreshToken: 'refresh_mock_token_43_chars_long_string_123',
        user: { id: 'user-uuid-1', email: 'test@gmail.com', displayName: 'Test Runner' },
      };

      saveSession(mockSession);
      expect(getStoredSession()).toEqual(mockSession);
      expect(localStorage.length).toBe(0);
      expect(sessionStorage.length).toBe(0);

      clearStoredSession();
      expect(getStoredSession()).toBeNull();
    });

    it('ignores values that are not a session', () => {
      saveSession({ refreshToken: 'only-refresh' });
      expect(getStoredSession()).toBeNull();
    });

    it('start-up purge deletes tokens that earlier builds left in localStorage', () => {
      localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify({ accessToken: 'a', refreshToken: 'r', user: { id: 'u' } }));
      purgeLegacySession();
      expect(localStorage.getItem(AUTH_SESSION_KEY)).toBeNull();
      expect(getStoredSession()).toBeNull();
    });
  });

  describe('API Authentication Flows', () => {
    it('registers a new user and saves the session', async () => {
      const mockResponse = {
        accessToken: 'access.mock.token',
        refreshToken: 'refresh.mock.token',
        user: { id: 'u1', email: 'runner@gmail.com', displayName: 'Runner One' },
      };

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: true,
        status: 201,
        json: async () => mockResponse,
      }));

      const session = await registerUser({
        email: 'Runner@gmail.com',
        password: 'ValidPassword123',
        displayName: 'Runner One',
        phone: '+919876543210',
      });

      expect(session.user.email).toBe('runner@gmail.com');
      expect(session.phone).toBe('+919876543210');
      expect(getStoredSession()?.user?.id).toBe('u1');
    });

    it('rejects registration with friendly error when email already exists', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: { code: 'AUTH_FAILED', message: 'Cannot register or sign in with these details.' } }),
      }));

      await expect(registerUser({
        email: 'existing@gmail.com',
        password: 'ValidPassword123',
        displayName: 'Existing User',
        phone: '+919876543210',
      })).rejects.toThrow(/An account with this email address already exists/i);
    });

    it('authenticates user on login and saves session', async () => {
      const mockResponse = {
        accessToken: 'access.mock.token',
        refreshToken: 'refresh.mock.token',
        user: { id: 'u2', email: 'runner2@gmail.com', displayName: 'Runner Two' },
      };

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => mockResponse,
      }));

      const session = await loginUser({
        email: 'runner2@gmail.com',
        password: 'ValidPassword123',
      });

      expect(session.user.id).toBe('u2');
      expect(getStoredSession()?.user?.id).toBe('u2');
    });

    it('authenticates with a Google ID token only after the returned state matches', async () => {
      sessionStorage.setItem(PENDING_SIGN_IN_KEY, JSON.stringify({ state: 'client-state', nonce: 'server-nonce', expiresAt: Date.now() + 60000 }));
      const mockResponse = {
        accessToken: 'access.mock.google',
        refreshToken: 'refresh.mock.google',
        user: { id: 'u3', email: 'google.runner@gmail.com', displayName: 'Google Runner' },
      };
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => mockResponse });
      vi.stubGlobal('fetch', fetchMock);

      const session = await googleLoginUser('mock-id-token', '+919876543210', 'client-state');
      expect(session.user.email).toBe('google.runner@gmail.com');
      expect(getStoredSession()?.user?.id).toBe('u3');
      // The server receives its own signed nonce as `state`, never the client state.
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ idToken: 'mock-id-token', state: 'server-nonce' });
      expect(sessionStorage.getItem(PENDING_SIGN_IN_KEY)).toBeNull();
    });

    it('refuses a Google token whose state does not match, without calling the API', async () => {
      sessionStorage.setItem(PENDING_SIGN_IN_KEY, JSON.stringify({ state: 'client-state', nonce: 'n', expiresAt: Date.now() + 60000 }));
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      await expect(googleLoginUser('token', '', 'forged-state')).rejects.toMatchObject({ code: 'GOOGLE_STATE_MISMATCH' });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(getStoredSession()).toBeNull();
    });

    it('does not invent a session when Google sign-in is not configured', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      await expect(googleLoginUser('google_preview_token', '')).rejects.toMatchObject({ code: 'GOOGLE_NOT_CONFIGURED' });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(getStoredSession()).toBeNull();
    });

    it('does not invent a session when the API is unreachable', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
      await expect(loginUser({ email: 'a@b.co', password: 'ValidPassword123' })).rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
      await expect(registerUser({ email: 'a@b.co', password: 'ValidPassword123', displayName: 'Runner' }))
        .rejects.toMatchObject({ code: 'NETWORK_ERROR' });
      expect(getStoredSession()).toBeNull();
    });

    it('surfaces retryAfter when sign-in is rate limited', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429, headers: new Headers({ 'Retry-After': '120' }),
        json: async () => ({ error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' } }) }));
      await expect(loginUser({ email: 'a@b.co', password: 'x' })).rejects.toMatchObject({ status: 429, code: 'RATE_LIMITED', retryAfter: 120 });
    });

    it('fetchCurrentUser reads /api/me and /api/me/profile', async () => {
      saveSession({ accessToken: 'acc', refreshToken: 'ref', user: { id: 'u1' } });
      const fetchMock = vi.fn(async (url) => ({ ok: true, status: 200,
        json: async () => (url.endsWith('/api/me/profile') ? { profile: { bio: 'hi' }, regions: [{ id: 'r1' }] } : { id: 'u1' }) }));
      vi.stubGlobal('fetch', fetchMock);
      const result = await fetchCurrentUser();
      expect(result).toEqual({ user: { id: 'u1' }, profile: { bio: 'hi' }, regions: [{ id: 'r1' }] });
      expect(fetchMock.mock.calls.map(([url]) => new URL(url).pathname).sort()).toEqual(['/api/me', '/api/me/profile']);
    });

    it('logs out and revokes tokens', async () => {
      saveSession({
        accessToken: 'acc',
        refreshToken: 'ref',
        user: { id: 'u1' },
      });

      const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204 });
      vi.stubGlobal('fetch', fetchMock);

      await logoutUser();
      expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/auth/logout'), expect.objectContaining({
        method: 'POST',
      }));
      expect(getStoredSession()).toBeNull();
    });

    it('authenticatedFetch attaches Bearer token to request', async () => {
      saveSession({
        accessToken: 'valid-jwt-token',
        refreshToken: 'refresh-jwt-token',
        user: { id: 'u1' },
      });

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ id: 'u1', email: 'runner@gmail.com' }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const result = await authenticatedFetch('/api/me');
      expect(result.id).toBe('u1');
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/me'),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer valid-jwt-token',
          }),
        })
      );
    });
  });

  describe('Password Recovery, Verification, Identities & Session Controls', () => {
    const validToken = 'C'.repeat(43);

    it('validates 43-character base64url action tokens and formats rate-limit errors', () => {
      expect(validateActionToken(validToken)).toBe(true);
      expect(validateActionToken(`  ${validToken}  `)).toBe(true);
      expect(validateActionToken('short')).toBe(false);
      expect(validateActionToken('invalid spaces ' + 'a'.repeat(28))).toBe(false);

      expect(formatAuthErrorMessage({ code: 'RATE_LIMITED', message: 'Too fast.', retryAfter: 30 })).toBe(
        'Too fast. Please wait 30s before retrying.'
      );
      expect(formatAuthErrorMessage(null, 'Fallback msg')).toBe('Fallback msg');
    });

    it('requests and confirms password resets with pre-flight validation', async () => {
      await expect(requestPasswordReset('not-an-email')).rejects.toMatchObject({ code: 'INVALID_INPUT' });

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 202,
        json: async () => ({ message: 'If an account exists, a password reset email will arrive shortly.' }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const res = await requestPasswordReset('Runner@Gmail.COM');
      expect(res.message).toMatch(/password reset email/i);
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ email: 'runner@gmail.com' });

      await expect(confirmPasswordReset({ token: 'bad', newPassword: 'ValidPassword123' })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
      await expect(confirmPasswordReset({ token: validToken, newPassword: 'short' })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });

      const resetFetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true }) });
      vi.stubGlobal('fetch', resetFetch);
      await confirmPasswordReset({ token: validToken, newPassword: 'StrongNewPassword1' });
      expect(JSON.parse(resetFetch.mock.calls[0][1].body)).toEqual({
        token: validToken,
        newPassword: 'StrongNewPassword1',
      });
    });

    it('changes password, requests/confirms email verification, manages sessions, and links Google identity', async () => {
      saveSession({
        accessToken: 'acc-jwt',
        refreshToken: 'ref-jwt',
        user: { id: 'u1', email: 'runner@gmail.com' },
      });

      await expect(changePassword({ currentPassword: '', newPassword: 'ValidPassword123' })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
      await expect(changePassword({ currentPassword: 'OldPassword123', newPassword: 'short' })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
      await expect(changePassword({ currentPassword: 'Password123', newPassword: 'Password123' })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });

      const fetchMock = vi.fn(async (url) => {
        if (url.endsWith('/api/auth/sessions')) {
          return { ok: true, status: 200, json: async () => ({ sessions: [{ id: 's1', current: true }] }) };
        }
        if (url.endsWith('/api/auth/sessions/s2')) {
          return { ok: true, status: 204 };
        }
        if (url.endsWith('/api/auth/identities')) {
          return { ok: true, status: 200, json: async () => ({ identities: [{ provider: 'PASSWORD' }] }) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      });
      vi.stubGlobal('fetch', fetchMock);

      await changePassword({ currentPassword: 'OldPassword123', newPassword: 'NewPassword123' });
      await requestEmailVerification();
      await confirmEmailVerification(validToken);

      const sessData = await listActiveSessions();
      expect(sessData.sessions).toHaveLength(1);
      await revokeActiveSession('s2');
      const idData = await listAuthIdentities();
      expect(idData.identities[0].provider).toBe('PASSWORD');

      sessionStorage.setItem(
        PENDING_SIGN_IN_KEY,
        JSON.stringify({ state: 'link-state', nonce: 'link-nonce', expiresAt: Date.now() + 60000 })
      );
      await linkGoogleAccount({ idToken: 'google-id-token-payload', state: 'link-state' });
      const linkCall = fetchMock.mock.calls.find(([url]) => url.endsWith('/api/auth/google/link'));
      expect(JSON.parse(linkCall[1].body)).toEqual({ idToken: 'google-id-token-payload', state: 'link-nonce' });
    });
  });
});
