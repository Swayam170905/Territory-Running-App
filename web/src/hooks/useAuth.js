import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { getSession, setSession, subscribe } from '../services/sessionStore.js';

// The auth service (and Google sign-in) is loaded on first use, keeping it out of the landing page's JavaScript.
const loadAuthService = () => import('../services/authService.js');

/** Values of `status`. */
export const AUTH_STATUS = Object.freeze({ AUTHENTICATED: 'authenticated', UNAUTHENTICATED: 'unauthenticated' });

const FALLBACK_ERRORS = Object.freeze({
  LOGIN: 'Login failed.',
  REGISTER: 'Registration failed.',
  GOOGLE: 'Google sign-in failed.',
});

/**
 * React binding for the in-memory session.
 *
 * The session store is the single source of truth, so a 401 anywhere in the app
 * (which clears the store) signs the UI out immediately.
 * @returns {{user:object|null, profile:object|null, session:object|null, status:string, isAuthenticated:boolean,
 *   isLoading:boolean, error:string|null, login:Function, register:Function, googleLogin:Function, logout:Function}}
 *   `session` never contains tokens. Actions re-throw their ApiError after recording `error`, so forms can show it too.
 */
export function useAuth() {
  const stored = useSyncExternalStore(subscribe, getSession, getSession);
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  const loadProfile = useCallback(async ({ updateUser = false } = {}) => {
    try {
      const data = await (await loadAuthService()).fetchCurrentUser();
      if (data.profile) setProfile(data.profile);
      const current = getSession();
      if (updateUser && data.user && current) setSession({ ...current, user: data.user });
    } catch {
      // A 401 has already cleared the session; anything else keeps the cached user.
    }
  }, []);

  // Refresh the cached user once on mount when a session already exists (e.g. after a Google redirect).
  useEffect(() => {
    if (getSession()) loadProfile({ updateUser: true });
  }, [loadProfile]);

  // Forget the profile as soon as the session ends, whatever ended it.
  useEffect(() => {
    if (!stored) setProfile(null);
  }, [stored]);

  const run = useCallback(async (action, fallbackMessage, afterwards) => {
    setIsLoading(true);
    setError(null);
    try {
      const session = await action();
      afterwards?.();
      return session;
    } catch (err) {
      setError(err.message || fallbackMessage);
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const login = useCallback((credentials) =>
    run(async () => (await loadAuthService()).loginUser(credentials), FALLBACK_ERRORS.LOGIN, loadProfile), [run, loadProfile]);
  const register = useCallback((details) =>
    run(async () => (await loadAuthService()).registerUser(details), FALLBACK_ERRORS.REGISTER), [run]);
  const googleLogin = useCallback((idToken, phone = '', state) =>
    run(async () => (await loadAuthService()).googleLoginUser(idToken, phone, state), FALLBACK_ERRORS.GOOGLE, loadProfile),
  [run, loadProfile]);

  const logout = useCallback(async () => {
    setIsLoading(true);
    try {
      await (await loadAuthService()).logoutUser();
    } finally {
      setProfile(null);
      setError(null);
      setIsLoading(false);
    }
  }, []);

  const user = stored?.user ?? null;
  const session = useMemo(() => (stored ? { user: stored.user, expiresIn: stored.expiresIn ?? null, phone: stored.phone ?? '' } : null),
    [stored]);
  const status = stored ? AUTH_STATUS.AUTHENTICATED : AUTH_STATUS.UNAUTHENTICATED;

  return {
    user,
    profile,
    session,
    status,
    isAuthenticated: status === AUTH_STATUS.AUTHENTICATED && Boolean(user),
    isLoading,
    error,
    login,
    register,
    googleLogin,
    logout,
  };
}
