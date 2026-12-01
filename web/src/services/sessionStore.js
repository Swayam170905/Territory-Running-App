/**
 * In-memory holder for the signed-in session.
 *
 * Tokens are never written to localStorage or sessionStorage: a script injected
 * into the page (XSS) could read Web Storage and keep a 30-day refresh token.
 * Kept in a module variable, the tokens disappear when the tab closes or reloads.
 * The trade-off and the planned cookie-session upgrade are in docs/AUTH_CLIENT.md.
 */

/** localStorage key that earlier builds used to persist tokens; purged on start-up. */
export const LEGACY_SESSION_KEY = 'run_conquer_auth_session_v1';

/** Why a session ended, passed to subscribers. */
export const SESSION_END_REASON = Object.freeze({
  LOGOUT: 'logout',
  UNAUTHORIZED: 'unauthorized',
  EXPIRED: 'expired',
});

let current = null;
const listeners = new Set();

function emit(reason) {
  for (const listener of listeners) listener(current, reason);
}

/**
 * Tells whether a value has the minimum shape of a signed-in session.
 * @param {unknown} session Candidate session.
 * @returns {boolean} True when it has an access token and a user id; the refresh token is optional.
 */
export function isValidSession(session) {
  return Boolean(session && typeof session.accessToken === 'string' && session.accessToken && session.user?.id);
}

/**
 * Returns the current session object.
 * @returns {object|null} The same frozen object until the session changes (safe for useSyncExternalStore), or null.
 */
export function getSession() {
  return current;
}

/**
 * Replaces the current session and notifies subscribers.
 * @param {object} session `{ accessToken, refreshToken?, expiresIn?, user, ... }` from the API.
 * @returns {boolean} False (and nothing changes) when the value is not a valid session.
 */
export function setSession(session) {
  if (!isValidSession(session)) return false;
  current = Object.freeze({ ...session });
  emit(null);
  return true;
}

/**
 * Forgets the session and notifies subscribers.
 * @param {string} [reason=SESSION_END_REASON.LOGOUT] One of SESSION_END_REASON.
 * @returns {void} Does nothing (and notifies nobody) when already signed out.
 */
export function clearSession(reason = SESSION_END_REASON.LOGOUT) {
  if (!current) return;
  current = null;
  emit(reason);
}

/**
 * Subscribes to session changes.
 * @param {(session: object|null, reason: string|null) => void} listener Called after every change;
 *   `reason` is null when a session was set and a SESSION_END_REASON when it ended.
 * @returns {() => void} Unsubscribe function.
 */
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Deletes tokens that earlier builds saved in localStorage (one-time migration, run at start-up).
 * @param {Storage|undefined} [storage=globalThis.localStorage] Storage to clean (injectable for tests).
 * @returns {void} Storage access errors (private mode, blocked site data) are ignored.
 */
export function purgeLegacySession(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(LEGACY_SESSION_KEY);
  } catch {
    // Storage is unavailable, so there is nothing stored to remove either.
  }
}
