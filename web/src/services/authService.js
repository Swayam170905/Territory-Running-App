/**
 * Account sign-in, sign-up, sign-out and the current user, for the website.
 *
 * All HTTP goes through request.js; the session lives only in memory
 * (sessionStore.js). There are no offline or "preview" sessions: if the API
 * cannot be reached, sign-in fails with a clear error. See docs/AUTH_CLIENT.md.
 */
import { createLogger } from './logger.js';
import { ApiError, AUTH, NO_RESPONSE_STATUS, refreshAccessToken, request } from './request.js';
import { clearSession, getSession, LEGACY_SESSION_KEY, setSession, SESSION_END_REASON } from './sessionStore.js';
import { beginGoogleSignIn, googleError, GOOGLE_ERROR_CODES, PENDING_SIGN_IN_KEY, readGoogleRedirect,
  takePendingSignIn } from './googleAuth.js';

const log = createLogger('auth');

/**
 * @deprecated Tokens are no longer persisted. This is the localStorage key earlier builds used;
 * main.jsx deletes it at start-up (see purgeLegacySession).
 */
export const AUTH_SESSION_KEY = LEGACY_SESSION_KEY;

/** API endpoints used by this module. */
export const AUTH_PATHS = Object.freeze({
  REGISTER: '/api/auth/register',
  LOGIN: '/api/auth/login',
  LOGOUT: '/api/auth/logout',
  GOOGLE: '/api/auth/google',
  GOOGLE_LINK: '/api/auth/google/link',
  IDENTITIES: '/api/auth/identities',
  SESSIONS: '/api/auth/sessions',
  FORGOT_PASSWORD: '/api/auth/password/forgot',
  RESET_PASSWORD: '/api/auth/password/reset',
  CHANGE_PASSWORD: '/api/auth/password/change',
  VERIFY_EMAIL_REQUEST: '/api/auth/verify-email/request',
  VERIFY_EMAIL_CONFIRM: '/api/auth/verify-email/confirm',
  ME: '/api/me',
  PROFILE: '/api/me/profile',
});

/** Action tokens (email verification & password reset) are 32 random bytes = 43 base64url chars. */
export const ACTION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Display-name length the API accepts. */
export const DISPLAY_NAME_LIMITS = Object.freeze({ MIN: 2, MAX: 60 });

/** Shortest password the form accepts before asking the API (the API applies its own, stricter policy). */
export const MIN_PASSWORD_LENGTH = 8;

/** Optional leading "+", then 10 to 15 digits, after spaces, dashes and brackets are removed. */
export const PHONE_PATTERN = /^\+?[0-9]{10,15}$/;
const PHONE_SEPARATORS = /[\s\-()]/g;

/** Logout is best effort; do not keep the user waiting on a slow network. */
export const LOGOUT_TIMEOUT_MS = 5000;

/** Error code for input rejected before any request is made. */
export const INVALID_INPUT = 'INVALID_INPUT';

/** Server codes and statuses that mean "an account with this email already exists" on register. */
const DUPLICATE_ACCOUNT_CODES = new Set(['AUTH_FAILED', 'CONFLICT']);
const DUPLICATE_ACCOUNT_STATUSES = new Set([401, 409]);
const DUPLICATE_ACCOUNT_MESSAGE = 'An account with this email address already exists. Please log in.';

/** Fragment set after a Google redirect so App opens the right view. */
const VIEW_HASH = Object.freeze({ DASHBOARD: '#dashboard', AUTH: '#auth' });

function invalidInput(message) {
  return new ApiError({ status: NO_RESPONSE_STATUS, code: INVALID_INPUT, message });
}

/**
 * Trims and lower-cases an email address.
 * @param {unknown} value Raw input.
 * @returns {string} Normalized address, or '' for non-strings. Does not check the format.
 */
export function normalizeEmail(value) {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase();
}

/**
 * Checks a phone number after removing spaces, dashes and brackets.
 * @param {unknown} phone Raw input.
 * @returns {boolean} True for 10 to 15 digits with an optional leading "+"; false for empty or non-strings.
 */
export function validatePhone(phone) {
  if (!phone || typeof phone !== 'string') return false;
  return PHONE_PATTERN.test(phone.replace(PHONE_SEPARATORS, ''));
}

/**
 * Checks a display name's trimmed length.
 * @param {unknown} name Raw input.
 * @returns {boolean} True for 2 to 60 characters after trimming; whitespace-only names fail.
 */
export function validateDisplayName(name) {
  if (!name || typeof name !== 'string') return false;
  const length = name.trim().length;
  return length >= DISPLAY_NAME_LIMITS.MIN && length <= DISPLAY_NAME_LIMITS.MAX;
}

/**
 * Checks the minimum password length (the API may still refuse a weak password).
 * @param {unknown} password Raw input.
 * @returns {boolean} True for strings of at least MIN_PASSWORD_LENGTH characters.
 */
export function validatePassword(password) {
  return typeof password === 'string' && password.length >= MIN_PASSWORD_LENGTH;
}

/**
 * Returns the in-memory session (kept for existing callers; nothing is read from storage).
 * @returns {object|null} `{ accessToken, refreshToken, expiresIn, user }` or null when signed out.
 */
export function getStoredSession() {
  return getSession();
}

/**
 * Sets the in-memory session (kept for existing callers; nothing is written to storage).
 * @param {object} session Session returned by the API.
 * @returns {void} Invalid values (no access token or user id) are ignored.
 */
export function saveSession(session) {
  setSession(session);
}

/**
 * Forgets the in-memory session without calling the API.
 * @returns {void} Safe to call when already signed out.
 */
export function clearStoredSession() {
  clearSession(SESSION_END_REASON.LOGOUT);
}

/**
 * Rotates the refresh token held in memory.
 * @returns {Promise<object>} The renewed session; rejects with SESSION_EXPIRED (and signs out) when refused.
 */
export function refreshSession() {
  return refreshAccessToken();
}

/**
 * Calls an endpoint that needs a signed-in user.
 * @param {string} path API path such as '/api/me'.
 * @param {object} [options] Same options as request(); `auth` is forced to REQUIRED.
 * @returns {Promise<any>} Parsed JSON or null for 204. Rejects with 401 UNAUTHORIZED before any
 *   network call when signed out; a refused token is refreshed once, then the session is cleared.
 */
export function authenticatedFetch(path, options = {}) {
  return request(path, { ...options, auth: AUTH.REQUIRED });
}

/**
 * Creates a password account and signs in.
 * @param {{email:string, password:string, displayName:string, phone?:string}} details `phone` stays in
 *   this tab's memory only; the API does not receive it.
 * @returns {Promise<object>} The new session. Rejects with INVALID_INPUT before any request, with a
 *   friendly duplicate-account message for 401/409, or with the API's ApiError (e.g. 429 + retryAfter).
 */
export async function registerUser({ email, password, displayName, phone = '' }) {
  const normEmail = normalizeEmail(email);
  if (!normEmail) throw invalidInput('Please enter a valid email address.');
  if (!validateDisplayName(displayName)) throw invalidInput('Full name must be between 2 and 60 characters.');
  if (phone && !validatePhone(phone)) throw invalidInput('Please enter a valid phone number (e.g. +91 98765 43210).');
  if (!validatePassword(password)) throw invalidInput('Password must be at least 8 characters long.');
  let data;
  try {
    data = await request(AUTH_PATHS.REGISTER, { method: 'POST', auth: AUTH.NONE,
      body: { email: normEmail, password, displayName: displayName.trim() } });
  } catch (error) {
    if (DUPLICATE_ACCOUNT_CODES.has(error.code) || DUPLICATE_ACCOUNT_STATUSES.has(error.status)) {
      throw new ApiError({ ...error, message: DUPLICATE_ACCOUNT_MESSAGE });
    }
    throw error;
  }
  const session = { ...data, phone: phone.trim() };
  setSession(session);
  return session;
}

/**
 * Signs in with email and password.
 * @param {{email:string, password:string}} credentials Email is normalized first.
 * @returns {Promise<object>} The session. Rejects with INVALID_INPUT before any request, or the API's
 *   ApiError (401 AUTH_FAILED, 403 ACCOUNT_SUSPENDED, 429 RATE_LIMITED with retryAfter, network errors).
 */
export async function loginUser({ email, password }) {
  const normEmail = normalizeEmail(email);
  if (!normEmail) throw invalidInput('Please enter a valid email address.');
  if (!password) throw invalidInput('Please enter your password.');
  const session = await request(AUTH_PATHS.LOGIN, { method: 'POST', auth: AUTH.NONE, body: { email: normEmail, password } });
  setSession(session);
  return session;
}

/**
 * Starts the Google redirect: stores a fresh state and nonce, then leaves the page.
 * @param {{navigate?:(url:string)=>void}} [options] Navigation function (injectable for tests); other
 *   options are passed to beginGoogleSignIn.
 * @returns {Promise<{authorizationUrl:string}>} Resolves after navigation starts. Rejects with
 *   GOOGLE_NOT_CONFIGURED when VITE_GOOGLE_CLIENT_ID is empty.
 */
export async function startGoogleSignIn({ navigate = (url) => window.location.assign(url), ...options } = {}) {
  const { authorizationUrl } = await beginGoogleSignIn(options);
  navigate(authorizationUrl);
  return { authorizationUrl };
}

/**
 * Finishes Google sign-in: verifies the returned state, then sends the ID token and nonce to the API.
 * @param {{idToken:string, state:string}} result Values from Google's redirect.
 * @param {object} [options] Storage/time overrides passed to takePendingSignIn (tests).
 * @returns {Promise<object>} The session. Rejects with a GOOGLE_STATE_* error before any request when the
 *   state is missing, different or older than 10 minutes, or with the API's ApiError.
 */
export async function completeGoogleSignIn({ idToken, state }, options) {
  const nonce = takePendingSignIn(state, options);
  if (!idToken) throw googleError(GOOGLE_ERROR_CODES.STATE_MISMATCH);
  const session = await request(AUTH_PATHS.GOOGLE, { method: 'POST', auth: AUTH.NONE, body: { idToken, state: nonce } });
  setSession(session);
  return session;
}

/**
 * Google sign-in entry point used by useAuth (signature kept for the existing UI).
 * @param {string} idToken ID token from Google; only used together with `returnedState`.
 * @param {string} [phone=''] Kept in memory with the session, never sent to the API.
 * @param {string} [returnedState] State from Google's redirect. When absent the redirect flow starts
 *   instead, because an ID token that did not come back through the state check is not accepted.
 * @returns {Promise<object>} The session. When the redirect starts, the promise never settles because
 *   the page is navigating away. Rejects with GOOGLE_NOT_CONFIGURED when no client ID is set.
 */
export async function googleLoginUser(idToken, phone = '', returnedState) {
  if (returnedState === undefined) {
    await startGoogleSignIn();
    return new Promise(() => {});
  }
  const session = await completeGoogleSignIn({ idToken, state: returnedState });
  if (!phone) return session;
  const withPhone = { ...session, phone: phone.trim() };
  setSession(withPhone);
  return withPhone;
}

let redirectError = null;

/**
 * Completes a Google redirect (called once by main.jsx before rendering).
 * Removes the ID token from the URL first, then sets the hash to #dashboard or #auth.
 * @param {string} [hash=window.location.hash] Fragment Google returned; main.jsx strips it from the address bar
 *   before loading this module and passes it in.
 * @returns {Promise<boolean>|null} Null when the fragment holds no Google response; otherwise resolves true when
 *   signed in and false on failure (the error is kept for takeRedirectError).
 */
export function completeGoogleRedirect(hash = window.location.hash) {
  const result = readGoogleRedirect(hash);
  if (!result) return null;
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  return (async () => {
    try {
      if (result.error) {
        try { window.sessionStorage.removeItem(PENDING_SIGN_IN_KEY); } catch { /* storage blocked: nothing stored */ }
        throw googleError(GOOGLE_ERROR_CODES.CANCELLED);
      }
      await completeGoogleSignIn(result);
      window.history.replaceState(null, '', VIEW_HASH.DASHBOARD);
      return true;
    } catch (error) {
      redirectError = error;
      log.warn('Google sign-in failed:', error.code);
      window.history.replaceState(null, '', VIEW_HASH.AUTH);
      return false;
    }
  })();
}

/**
 * Returns, once, the error from the last Google redirect.
 * @returns {ApiError|null} The error, then null on later calls.
 */
export function takeRedirectError() {
  const error = redirectError;
  redirectError = null;
  return error;
}

/**
 * Signs out: revokes the refresh-token family on the API, then forgets the session.
 * @returns {Promise<void>} Always resolves; a failed or slow revoke (5 s limit) still signs out locally.
 */
export async function logoutUser() {
  const session = getSession();
  try {
    if (session?.refreshToken) {
      await request(AUTH_PATHS.LOGOUT, { method: 'POST', auth: AUTH.NONE, body: { refreshToken: session.refreshToken },
        timeoutMs: LOGOUT_TIMEOUT_MS });
    }
  } catch (error) {
    log.warn('Logout could not reach the API:', error.code);
  } finally {
    clearSession(SESSION_END_REASON.LOGOUT);
  }
}

/**
 * Loads the signed-in user and their profile.
 * @returns {Promise<{user:object, profile:object|null, regions:Array}>} A failed profile request yields
 *   `profile: null`; a failed /api/me rejects (401 also clears the session).
 */
export async function fetchCurrentUser() {
  const [user, profileData] = await Promise.all([
    authenticatedFetch(AUTH_PATHS.ME),
    authenticatedFetch(AUTH_PATHS.PROFILE).catch(() => null),
  ]);
  return { user, profile: profileData?.profile || null, regions: profileData?.regions || [] };
}

/**
 * Checks whether a submitted verification or password-reset token matches the 43-character base64url shape.
 * @param {unknown} token Candidate token string.
 * @returns {boolean} True when valid 43-char base64url; false otherwise.
 */
export function validateActionToken(token) {
  return typeof token === 'string' && ACTION_TOKEN_PATTERN.test(token.trim());
}

/**
 * Formats an auth error with actionable retry-after timing and friendly guidance.
 * @param {unknown} error Caught error or ApiError.
 * @param {string} [fallbackMessage='Authentication failed. Please try again.'] Fallback message when missing.
 * @returns {string} Clear user-facing message.
 */
export function formatAuthErrorMessage(error, fallbackMessage = 'Authentication failed. Please try again.') {
  if (!error) return fallbackMessage;
  if (typeof error === 'string') return error || fallbackMessage;
  const base = error.message || fallbackMessage;
  if (error.code === 'RATE_LIMITED' && Number.isFinite(error.retryAfter) && error.retryAfter > 0) {
    return `${base} Please wait ${Math.ceil(error.retryAfter)}s before retrying.`;
  }
  return base;
}

/**
 * Requests a password reset email for the given account address.
 * @param {string} email Account email address.
 * @returns {Promise<{message:string}>} Generic API confirmation response. Rejects with INVALID_INPUT on bad email.
 */
export async function requestPasswordReset(email) {
  const normEmail = normalizeEmail(email);
  if (!normEmail || !normEmail.includes('@')) throw invalidInput('Please enter a valid email address.');
  return request(AUTH_PATHS.FORGOT_PASSWORD, {
    method: 'POST',
    auth: AUTH.NONE,
    body: { email: normEmail },
  });
}

/**
 * Completes a password reset using a verification token and a new password.
 * @param {{token:string, newPassword:string}} details Token from reset email and new password (min 8 chars).
 * @returns {Promise<object>} Confirmation payload from API. Rejects with INVALID_INPUT before requesting if invalid.
 */
export async function confirmPasswordReset({ token, newPassword }) {
  const trimmed = typeof token === 'string' ? token.trim() : '';
  if (!validateActionToken(trimmed)) {
    throw invalidInput('Please enter a valid 43-character password reset token.');
  }
  if (!validatePassword(newPassword)) {
    throw invalidInput('New password must be at least 8 characters long.');
  }
  return request(AUTH_PATHS.RESET_PASSWORD, {
    method: 'POST',
    auth: AUTH.OPTIONAL,
    body: { token: trimmed, newPassword },
  });
}

/**
 * Changes the signed-in user's password after confirming their current password.
 * @param {{currentPassword:string, newPassword:string}} details Current and replacement passwords.
 * @returns {Promise<object>} Confirmation payload from API. Rejects with INVALID_INPUT when invalid.
 */
export async function changePassword({ currentPassword, newPassword }) {
  if (!currentPassword) throw invalidInput('Please enter your current password.');
  if (!validatePassword(newPassword)) {
    throw invalidInput('New password must be at least 8 characters long.');
  }
  if (currentPassword === newPassword) {
    throw invalidInput('New password must differ from your current password.');
  }
  return request(AUTH_PATHS.CHANGE_PASSWORD, {
    method: 'POST',
    auth: AUTH.REQUIRED,
    body: { currentPassword, newPassword },
  });
}

/**
 * Requests a fresh email verification message for the signed-in account.
 * @returns {Promise<{message:string}>} Accepted confirmation message.
 */
export async function requestEmailVerification() {
  return request(AUTH_PATHS.VERIFY_EMAIL_REQUEST, {
    method: 'POST',
    auth: AUTH.REQUIRED,
    body: {},
  });
}

/**
 * Confirms an email address using the verification token delivered by email.
 * @param {string} token 43-character verification token.
 * @returns {Promise<object>} Verification confirmation response.
 */
export async function confirmEmailVerification(token) {
  const trimmed = typeof token === 'string' ? token.trim() : '';
  if (!validateActionToken(trimmed)) {
    throw invalidInput('Please enter a valid 43-character verification token.');
  }
  return request(AUTH_PATHS.VERIFY_EMAIL_CONFIRM, {
    method: 'POST',
    auth: AUTH.OPTIONAL,
    body: { token: trimmed },
  });
}

/**
 * Lists active refresh-token session families for the signed-in runner.
 * @returns {Promise<{sessions:Array<object>}>} Active device sessions list with `deviceLabel` and `current`.
 */
export async function listActiveSessions() {
  return request(AUTH_PATHS.SESSIONS, { auth: AUTH.REQUIRED });
}

/**
 * Revokes an active session family by ID, signing out that device.
 * @param {string} sessionId UUID of the session family to revoke.
 * @returns {Promise<null>} Resolves null on 204 No Content.
 */
export async function revokeActiveSession(sessionId) {
  const cleanId = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!cleanId) throw invalidInput('Session ID is required.');
  return request(`${AUTH_PATHS.SESSIONS}/${encodeURIComponent(cleanId)}`, {
    method: 'DELETE',
    auth: AUTH.REQUIRED,
  });
}

/**
 * Lists linked authentication methods (Google & password identities) for the signed-in runner.
 * @returns {Promise<{identities:Array<object>}>} Identities array from `/api/auth/identities`.
 */
export async function listAuthIdentities() {
  return request(AUTH_PATHS.IDENTITIES, { auth: AUTH.REQUIRED });
}

/**
 * Links an unused Google identity to the signed-in account after checking client OAuth state.
 * @param {{idToken:string, state:string}} result Verified Google ID token and returned state.
 * @param {object} [options] Optional storage/clock overrides passed to takePendingSignIn.
 * @returns {Promise<{identities:Array<object>}>} Updated linked identities list.
 */
export async function linkGoogleAccount({ idToken, state }, options) {
  const nonce = takePendingSignIn(state, options);
  if (!idToken) throw googleError(GOOGLE_ERROR_CODES.STATE_MISMATCH);
  return request(AUTH_PATHS.GOOGLE_LINK, {
    method: 'POST',
    auth: AUTH.REQUIRED,
    body: { idToken, state: nonce },
  });
}
