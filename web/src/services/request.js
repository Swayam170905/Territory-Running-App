/**
 * The one place the website calls fetch().
 *
 * - Adds `Authorization: Bearer <access token>` when a session exists, and only
 *   for URLs on the API origin (a token is never sent to a third party).
 * - Turns every failure into an ApiError `{ status, code, message, retryAfter, requestId }`,
 *   reading the API's `{ error: { code, message } }` envelope when there is one.
 * - On 401 it rotates the refresh token once (single-flight) and retries; if the
 *   session is still refused it clears the session (logout cleanup).
 * - On 429 it reports how long to wait in `retryAfter` (seconds) when the server says.
 * - Applies a deadline to every request and honours a caller's AbortSignal.
 */
import { API_ORIGIN } from './config.js';
import { clearSession, getSession, setSession, SESSION_END_REASON } from './sessionStore.js';

/** HTTP statuses the client branches on. */
export const HTTP_STATUS = Object.freeze({
  NO_CONTENT: 204,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  TOO_MANY_REQUESTS: 429,
  SERVER_ERROR: 500,
});

/** `status` of an ApiError for failures that never got an HTTP response (offline, timeout, aborted). */
export const NO_RESPONSE_STATUS = 0;

/** Default request deadline. */
export const DEFAULT_TIMEOUT_MS = 15_000;

/** Endpoint that rotates a refresh token. */
export const REFRESH_PATH = '/api/auth/refresh';

/** Response header carrying the API's request id (exposed to browsers by the API's CORS config). */
export const REQUEST_ID_HEADER = 'X-Request-Id';

/** How a request uses the signed-in session. */
export const AUTH = Object.freeze({
  /** Attach the token when there is one (the default). */
  OPTIONAL: 'optional',
  /** Fail with 401 before any network call when signed out. */
  REQUIRED: 'required',
  /** Never attach a token, never refresh, never clear the session (sign-in endpoints). */
  NONE: 'none',
});

/** Error codes produced by the client itself (server codes are passed through unchanged). */
export const CLIENT_ERROR_CODES = Object.freeze({
  NETWORK_ERROR: 'NETWORK_ERROR',
  TIMEOUT: 'TIMEOUT',
  ABORTED: 'ABORTED',
  UNAUTHORIZED: 'UNAUTHORIZED',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  RATE_LIMITED: 'RATE_LIMITED',
  NOT_FOUND: 'NOT_FOUND',
  FORBIDDEN: 'FORBIDDEN',
  REQUEST_FAILED: 'REQUEST_FAILED',
});

/** Plain-English messages used when the server sent no usable message. */
export const CLIENT_ERROR_MESSAGES = Object.freeze({
  NETWORK_ERROR: 'The site could not reach the server. Check your connection and try again.',
  TIMEOUT: 'The server took too long to answer. Try again in a moment.',
  ABORTED: 'The request was cancelled.',
  UNAUTHORIZED: 'Please sign in to continue.',
  SESSION_EXPIRED: 'Your session has expired. Please sign in again.',
  RATE_LIMITED: 'Too many requests. Please wait a moment and try again.',
  NOT_FOUND: 'The requested resource was not found.',
  FORBIDDEN: 'You do not have permission to do that.',
  REQUEST_FAILED: 'The server could not complete this request. Try again in a moment.',
});

const MS_PER_SECOND = 1000;
const JSON_TYPE = 'application/json';
const RATE_LIMIT_RESET = /(?:^|[;,\s])t=(\d+)/;

/** Error thrown for every failed request. */
export class ApiError extends Error {
  /**
   * @param {{status:number, code:string, message:string, retryAfter?:number|null, requestId?:string|null, data?:unknown}} fields
   *   `status` is 0 when there was no HTTP response; `retryAfter` is in seconds (429 only).
   */
  constructor({ status, code, message, retryAfter = null, requestId = null, data = null }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
    this.requestId = requestId;
    this.data = data;
  }
}

/**
 * Builds an ApiError from one of the client's own codes.
 * @param {string} code A key of CLIENT_ERROR_CODES.
 * @param {number} [status=NO_RESPONSE_STATUS] HTTP status, 0 when there was no response.
 * @returns {ApiError} Error with the matching plain-English message.
 */
export function clientError(code, status = NO_RESPONSE_STATUS) {
  return new ApiError({ status, code, message: CLIENT_ERROR_MESSAGES[code] });
}

/**
 * Reads how long to wait after a 429, from `Retry-After` or the draft-8 `RateLimit` header.
 * @param {Headers|undefined} headers Response headers (may be missing in test doubles).
 * @param {number} [now=Date.now()] Current time in ms, for HTTP-date values.
 * @returns {number|null} Whole seconds, or null when the server sent nothing readable. Cross-origin
 *   browsers only expose these headers if the API lists them in Access-Control-Expose-Headers.
 */
export function parseRetryAfter(headers, now = Date.now()) {
  const value = headers?.get?.('Retry-After');
  if (value) {
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
    const date = Date.parse(value);
    if (!Number.isNaN(date)) return Math.max(0, Math.ceil((date - now) / MS_PER_SECOND));
  }
  const reset = RATE_LIMIT_RESET.exec(headers?.get?.('RateLimit') || '');
  return reset ? Number(reset[1]) : null;
}

function fallbackCode(status) {
  if (status === HTTP_STATUS.UNAUTHORIZED) return CLIENT_ERROR_CODES.UNAUTHORIZED;
  if (status === HTTP_STATUS.FORBIDDEN) return CLIENT_ERROR_CODES.FORBIDDEN;
  if (status === HTTP_STATUS.NOT_FOUND) return CLIENT_ERROR_CODES.NOT_FOUND;
  if (status === HTTP_STATUS.TOO_MANY_REQUESTS) return CLIENT_ERROR_CODES.RATE_LIMITED;
  return CLIENT_ERROR_CODES.REQUEST_FAILED;
}

/**
 * Converts a non-2xx response into an ApiError using the API's error envelope.
 * @param {Response} response The failed response.
 * @param {unknown} data Parsed JSON body, or null when the body was empty or not JSON.
 * @returns {ApiError} Server code and message when present; otherwise a code and message derived from the status.
 */
export function errorFromResponse(response, data) {
  const envelope = data && typeof data === 'object' ? data.error : null;
  const fallback = fallbackCode(response.status);
  return new ApiError({
    status: response.status,
    code: typeof envelope?.code === 'string' ? envelope.code : fallback,
    message: typeof envelope?.message === 'string' && envelope.message ? envelope.message : CLIENT_ERROR_MESSAGES[fallback],
    retryAfter: response.status === HTTP_STATUS.TOO_MANY_REQUESTS ? parseRetryAfter(response.headers) : null,
    requestId: response.headers?.get?.(REQUEST_ID_HEADER) ?? null,
    data,
  });
}

/**
 * Resolves a path against the API origin.
 * @param {string} target `/api/...` path, or an absolute https URL for a third-party service.
 * @returns {URL} Parsed URL. Throws TypeError for anything that is neither.
 */
export function resolveUrl(target) {
  return new URL(target, `${API_ORIGIN}/`);
}

/** fetch() with a deadline and an optional caller signal; resolves with the Response or rejects with ApiError. */
function send(url, { method, body, headers, token, signal, timeoutMs }) {
  const controller = new AbortController();
  return new Promise((resolve, reject) => {
    let timer = null;
    let settled = false;
    const finish = (settle, value, abort) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (abort) controller.abort();
      settle(value);
    };
    const onAbort = () => finish(reject, clientError(CLIENT_ERROR_CODES.ABORTED), true);
    if (signal?.aborted) return onAbort();
    signal?.addEventListener('abort', onAbort, { once: true });
    if (timeoutMs > 0) timer = setTimeout(() => finish(reject, clientError(CLIENT_ERROR_CODES.TIMEOUT), true), timeoutMs);
    const hasBody = body !== undefined && body !== null;
    fetch(url.href, {
      method,
      headers: {
        Accept: JSON_TYPE,
        ...(hasBody ? { 'Content-Type': JSON_TYPE } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: hasBody ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
      signal: controller.signal,
    }).then((response) => finish(resolve, response), () => finish(reject, clientError(CLIENT_ERROR_CODES.NETWORK_ERROR)));
  });
}

async function readBody(response) {
  if (response.status === HTTP_STATUS.NO_CONTENT || typeof response.json !== 'function') return null;
  return response.json().catch(() => null);
}

let refreshing = null;

async function rotate() {
  const session = getSession();
  if (!session?.refreshToken) {
    if (session) clearSession(SESSION_END_REASON.EXPIRED);
    throw clientError(CLIENT_ERROR_CODES.SESSION_EXPIRED, HTTP_STATUS.UNAUTHORIZED);
  }
  let renewed;
  try {
    renewed = await request(REFRESH_PATH, { method: 'POST', body: { refreshToken: session.refreshToken }, auth: AUTH.NONE });
  } catch (error) {
    // A refused refresh token ends the session; a network error or 429 keeps it for a later retry.
    if (error.status === HTTP_STATUS.UNAUTHORIZED || error.status === HTTP_STATUS.FORBIDDEN) {
      if (getSession() === session) clearSession(SESSION_END_REASON.EXPIRED);
      throw clientError(CLIENT_ERROR_CODES.SESSION_EXPIRED, HTTP_STATUS.UNAUTHORIZED);
    }
    throw error;
  }
  // Signed out (or signed in as someone else) while the refresh was in flight: do not resurrect.
  if (getSession() !== session) throw clientError(CLIENT_ERROR_CODES.SESSION_EXPIRED, HTTP_STATUS.UNAUTHORIZED);
  setSession({ ...session, ...renewed });
  return getSession();
}

/**
 * Rotates the refresh token held in memory. Concurrent callers share one network request.
 * @returns {Promise<object>} The renewed session. Rejects with SESSION_EXPIRED (and clears the session)
 *   when the API refuses the token; network errors and 429 reject without clearing it.
 */
export function refreshAccessToken() {
  if (!refreshing) refreshing = rotate().finally(() => { refreshing = null; });
  return refreshing;
}

/**
 * Sends a request and returns the parsed JSON body.
 * @param {string} target `/api/...` path or absolute third-party URL.
 * @param {{method?:string, body?:object|string, headers?:object, auth?:string, signal?:AbortSignal, timeoutMs?:number}} [options]
 *   `body` objects are JSON-encoded; `auth` is one of AUTH (default OPTIONAL); `timeoutMs` 0 disables the deadline.
 * @returns {Promise<any>} Parsed JSON, or null for 204 / an empty body. Rejects with ApiError for every
 *   non-2xx status, network failure, timeout or abort; a 401 on a signed-in request clears the session.
 */
export async function request(target, { method = 'GET', body, headers = {}, auth = AUTH.OPTIONAL, signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const url = resolveUrl(target);
  const usesSession = auth !== AUTH.NONE && url.origin === API_ORIGIN;
  const session = usesSession ? getSession() : null;
  if (auth === AUTH.REQUIRED && !session) throw clientError(CLIENT_ERROR_CODES.UNAUTHORIZED, HTTP_STATUS.UNAUTHORIZED);
  const options = { method, body, headers, signal, timeoutMs };
  let response = await send(url, { ...options, token: session?.accessToken });
  if (session && response.status === HTTP_STATUS.UNAUTHORIZED) {
    const renewed = await refreshAccessToken();
    response = await send(url, { ...options, token: renewed.accessToken });
    if (response.status === HTTP_STATUS.UNAUTHORIZED) clearSession(SESSION_END_REASON.UNAUTHORIZED);
  }
  const data = await readBody(response);
  if (!response.ok) throw errorFromResponse(response, data);
  return data;
}
