/**
 * Google sign-in for the website: OpenID Connect redirect with a client `state`
 * and a server-issued `nonce`.
 *
 * 1. beginGoogleSignIn() asks the API for a signed nonce (GET /api/auth/google/state),
 *    creates a random `state` with crypto.getRandomValues, and keeps both in
 *    sessionStorage (this tab only).
 * 2. The browser goes to Google with `state` and `nonce`. Google sends the user back
 *    to this page with `#id_token=...&state=...`.
 * 3. takePendingSignIn() checks the returned `state` against the stored one (single use,
 *    10-minute limit) before anything is sent to the API. The API then checks that the
 *    ID token's `nonce` claim equals the nonce it signed.
 *
 * `state` stops a forged redirect (login CSRF); `nonce` binds the ID token to this attempt.
 * See docs/AUTH_CLIENT.md.
 */
import { GOOGLE_CLIENT_ID } from './config.js';
import { ApiError, AUTH, request } from './request.js';

/** API endpoint that issues the signed nonce. */
export const GOOGLE_STATE_PATH = '/api/auth/google/state';

/** Google's OAuth 2.0 / OpenID Connect authorization endpoint. */
export const GOOGLE_AUTHORIZATION_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';

/** Scopes requested: an ID token with the email address and name. */
export const GOOGLE_SCOPES = 'openid email profile';

/** sessionStorage key holding the pending `{ state, nonce, expiresAt }`. */
export const PENDING_SIGN_IN_KEY = 'territory-run.google-sign-in';

/** Random bytes in a state value (256 bits). */
export const STATE_BYTES = 32;

/** A pending sign-in older than this is refused; matches the API's 10-minute nonce lifetime. */
export const STATE_MAX_AGE_MS = 10 * 60 * 1000;

const MS_PER_SECOND = 1000;

/** Error codes for the client-side state check. */
export const GOOGLE_ERROR_CODES = Object.freeze({
  NOT_CONFIGURED: 'GOOGLE_NOT_CONFIGURED',
  STATE_MISSING: 'GOOGLE_STATE_MISSING',
  STATE_MISMATCH: 'GOOGLE_STATE_MISMATCH',
  STATE_EXPIRED: 'GOOGLE_STATE_EXPIRED',
  STORAGE_UNAVAILABLE: 'GOOGLE_STORAGE_UNAVAILABLE',
  CANCELLED: 'GOOGLE_CANCELLED',
});

const MESSAGES = Object.freeze({
  GOOGLE_NOT_CONFIGURED: 'Google sign-in is not set up on this site yet. Please use email and password.',
  GOOGLE_STATE_MISSING: 'This Google sign-in was not started from this tab. Please try again.',
  GOOGLE_STATE_MISMATCH: 'Google sign-in could not be verified. Please try again.',
  GOOGLE_STATE_EXPIRED: 'Google sign-in took too long. Please try again.',
  GOOGLE_STORAGE_UNAVAILABLE: 'Your browser blocked the storage Google sign-in needs. Allow site data and try again.',
  GOOGLE_CANCELLED: 'Google sign-in was cancelled.',
});

/**
 * Builds a client-side Google sign-in error.
 * @param {string} code A value of GOOGLE_ERROR_CODES.
 * @returns {ApiError} Error with status 0 (no API response involved).
 */
export function googleError(code) {
  return new ApiError({ status: 0, code, message: MESSAGES[code] });
}

/**
 * Creates a URL-safe random value with the Web Crypto API.
 * @param {number} [bytes=STATE_BYTES] Number of random bytes.
 * @param {Crypto} [cryptoImpl=globalThis.crypto] Source of randomness (injectable for tests).
 * @returns {string} base64url text without padding (43 characters for 32 bytes).
 */
export function createState(bytes = STATE_BYTES, cryptoImpl = globalThis.crypto) {
  const buffer = cryptoImpl.getRandomValues(new Uint8Array(bytes));
  let binary = '';
  for (const byte of buffer) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Compares two strings without returning early on the first difference.
 * @param {unknown} a First value.
 * @param {unknown} b Second value.
 * @returns {boolean} True only when both are equal non-empty strings.
 */
export function statesMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

/**
 * The page Google should send the user back to (must be registered in the Google console).
 * @returns {string} Current origin and path, without query or fragment.
 */
export function defaultRedirectUri() {
  return `${window.location.origin}${window.location.pathname}`;
}

/**
 * Builds Google's authorization URL for an ID-token redirect.
 * @param {{clientId:string, redirectUri:string, state:string, nonce:string}} params All required.
 * @returns {string} URL with response_type=id_token, the scopes, state and nonce.
 */
export function buildGoogleAuthorizationUrl({ clientId, redirectUri, state, nonce }) {
  const url = new URL(GOOGLE_AUTHORIZATION_ENDPOINT);
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'id_token',
    scope: GOOGLE_SCOPES, state, nonce, prompt: 'select_account' }).toString();
  return url.href;
}

/**
 * Starts a sign-in attempt: fetches the API nonce, creates and stores the state.
 * @param {{clientId?:string, redirectUri?:string, storage?:Storage, now?:number}} [options] Injectable for tests.
 * @returns {Promise<{state:string, nonce:string, authorizationUrl:string}>} Values to send to Google.
 *   Rejects with GOOGLE_NOT_CONFIGURED when no client ID is set (before any network call),
 *   GOOGLE_STORAGE_UNAVAILABLE when sessionStorage is blocked, or the API's ApiError.
 */
export async function beginGoogleSignIn({ clientId = GOOGLE_CLIENT_ID, redirectUri = defaultRedirectUri(),
  storage = globalThis.sessionStorage, now = Date.now() } = {}) {
  if (!clientId) throw googleError(GOOGLE_ERROR_CODES.NOT_CONFIGURED);
  const { state: nonce, expiresIn } = await request(GOOGLE_STATE_PATH, { auth: AUTH.NONE });
  const state = createState();
  const lifetime = Math.min(STATE_MAX_AGE_MS, (Number(expiresIn) || 0) * MS_PER_SECOND || STATE_MAX_AGE_MS);
  try {
    storage.setItem(PENDING_SIGN_IN_KEY, JSON.stringify({ state, nonce, expiresAt: now + lifetime }));
  } catch {
    throw googleError(GOOGLE_ERROR_CODES.STORAGE_UNAVAILABLE);
  }
  return { state, nonce, authorizationUrl: buildGoogleAuthorizationUrl({ clientId, redirectUri, state, nonce }) };
}

/**
 * Verifies the state Google returned and consumes the pending attempt (single use).
 * @param {string} returnedState The `state` from the redirect.
 * @param {{storage?:Storage, now?:number}} [options] Injectable for tests.
 * @returns {string} The API nonce to send as `state` in POST /api/auth/google.
 *   Throws GOOGLE_STATE_MISSING, GOOGLE_STATE_MISMATCH or GOOGLE_STATE_EXPIRED; the stored entry
 *   is removed in every case, so a replayed redirect always fails.
 */
export function takePendingSignIn(returnedState, { storage = globalThis.sessionStorage, now = Date.now() } = {}) {
  let pending;
  try {
    pending = JSON.parse(storage.getItem(PENDING_SIGN_IN_KEY) || 'null');
    storage.removeItem(PENDING_SIGN_IN_KEY);
  } catch {
    pending = null;
  }
  if (!pending?.state || !pending?.nonce) throw googleError(GOOGLE_ERROR_CODES.STATE_MISSING);
  if (!statesMatch(returnedState, pending.state)) throw googleError(GOOGLE_ERROR_CODES.STATE_MISMATCH);
  if (!(now < pending.expiresAt)) throw googleError(GOOGLE_ERROR_CODES.STATE_EXPIRED);
  return pending.nonce;
}

/**
 * Reads Google's redirect result from a URL fragment.
 * @param {string} [hash=window.location.hash] Fragment, with or without the leading "#".
 * @returns {{idToken:string|null, state:string|null, error:string|null}|null} Null when the fragment
 *   is not a Google response (no id_token and no error), so normal in-page anchors are ignored.
 */
export function readGoogleRedirect(hash = window.location.hash) {
  const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const idToken = params.get('id_token');
  const error = params.get('error');
  if (!idToken && !error) return null;
  return { idToken, state: params.get('state'), error };
}
