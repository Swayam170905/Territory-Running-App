import { ApiError, isAccountError } from './errors.js';

// One overall deadline per request, covering every attempt and backoff wait.
// Sized for a Fly machine wake-up plus a Neon compute resume.
export const REQUEST_TIMEOUT_MS = 45000;
// Retries after the first attempt: 3 attempts in total.
export const MAX_RETRIES = 2;
// Wait before attempt 1, 2, 3 (the first is immediate); retries also get JITTER_MS on top.
export const RETRY_DELAYS_MS = [0, 1000, 3000];
export const JITTER_MS = { min: 100, max: 300 };
// Only transient gateway failures are retried. 4xx and 500 are never retried.
const RETRYABLE_STATUSES = new Set([502, 503, 504]);

/** Random whole milliseconds in [min, max], from crypto.getRandomValues (rejection-free via modulo of 32 bits is fine at this range). */
export function jitterMs({ min, max } = JITTER_MS) {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return min + (buf[0] % (max - min + 1));
}

const sleep = (ms, signal) => new Promise(resolve => {
  if (signal.aborted) return resolve();
  const done = () => { clearTimeout(t); signal.removeEventListener('abort', done); resolve(); };
  const t = setTimeout(done, ms);
  signal.addEventListener('abort', done, { once: true });
});

export function createApiClient({ origin, vault, fetchImpl = globalThis.fetch, timeoutMs = REQUEST_TIMEOUT_MS,
  onSessionLost = () => {}, onAccountBlocked = () => {}, onReauthenticationRequired = () => {} }) {
  const url = new URL(origin);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw Error('Invalid API origin.');
  let refreshing = null, installId = null, clockOffset = 0;
  const isCurrent = expected => {
    const live = vault.snapshot().session;
    return Boolean(live && expected && live.user.id === expected.user.id && live.accessToken === expected.accessToken);
  };
  async function send(path, { method = 'GET', body, accessToken, signal, ifMatch } = {}) {
    if (typeof path !== 'string' || !/^\/api\/[a-zA-Z0-9/_-]+(?:\?[A-Za-z0-9%=&._:-]*)?$/.test(path) || /%(?![a-fA-F0-9]{2})/.test(path)) throw Error('Invalid API path.');
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, timeoutMs);
    const attempt = async () => {
      const response = await fetchImpl(`${url.origin}${path}`, {
        method, signal: controller.signal, credentials: 'omit', cache: 'no-store', redirect: 'error',
        headers: { Accept: 'application/json',
          'X-App-Version-Code':String(typeof __APP_VERSION_CODE__==='number'?__APP_VERSION_CODE__:6),
          ...(installId?{'X-Install-Id':installId}:{}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(ifMatch ? { 'If-Match':ifMatch } : {}),
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const date = Date.parse(response.headers?.get?.('Date') || '');
      if (Number.isFinite(date)) clockOffset = date - Date.now();
      const payload = response.status === 204 ? null : await response.json().catch(() => null);
      if (controller.signal.aborted) throw new ApiError('REQUEST_TIMEOUT', 'The request took too long. Check your connection and try again.');
      if (!response.ok) {
        // Accept both { error: { code, message } } and the legacy { error: "message" }.
        const err = payload?.error;
        const code = typeof err?.code === 'string' ? err.code : 'SERVER_ERROR';
        const raw = typeof err === 'string' ? err : err?.message;
        const message = typeof raw === 'string' && raw ? raw.slice(0, 500) : 'The server could not complete this request. Try again.';
        const seconds = Number(response.headers.get('Retry-After'));
        throw new ApiError(code, message, response.status, seconds > 0 ? Math.ceil(seconds) : null);
      }
      if (response.status !== 204 && !payload) throw new ApiError('INVALID_RESPONSE', 'The server sent an unreadable response. Try again.');
      return payload;
    };
    try {
      for (let n = 0; ; n++) {
        if (n > 0) await sleep(RETRY_DELAYS_MS[n] + jitterMs(), controller.signal);
        try { return await attempt(); }
        catch (error) {
          const aborted = controller.signal.aborted;
          const retryable = !aborted && n < MAX_RETRIES &&
            (error instanceof ApiError ? RETRYABLE_STATUSES.has(error.status) : true);
          if (retryable) continue;
          if (error instanceof ApiError) throw error;
          if (aborted) throw new ApiError('REQUEST_TIMEOUT', 'The request took too long. Check your connection and try again.');
          throw new ApiError('NETWORK_UNAVAILABLE', 'Cannot reach the server. Check your connection and try again.');
        }
      }
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  }
  async function refresh() {
    if (refreshing) return refreshing;
    const start = vault.snapshot();
    if (!start.session) throw new ApiError('UNAUTHORIZED', 'Please sign in again.', 401);
    refreshing = (async () => {
      try {
        const next = await send('/api/auth/refresh', { method: 'POST', body: { refreshToken: start.session.refreshToken } });
        if (next?.user?.id !== start.session.user.id) throw new ApiError('INVALID_RESPONSE', 'The server returned a different account. Please sign in again.');
        if (!await vault.rotate(next, start.revision)) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Please try again.');
        return next;
      } catch (error) {
        if (vault.snapshot().revision === start.revision) {
          if (error.status === 401) { await vault.clear(); onSessionLost(); }
          else if (isAccountError(error)) onAccountBlocked(error);
        }
        // Offline, timeout, 429 and 5xx keep the existing encrypted session.
        throw error;
      } finally { refreshing = null; }
    })();
    return refreshing;
  }
  async function request(path, { auth = true, ...options } = {}) {
    const start = vault.snapshot();
    if (auth && !start.session) throw new ApiError('UNAUTHORIZED', 'Please sign in to continue.', 401);
    try { return await send(path, { ...options, accessToken: auth ? start.session.accessToken : undefined }); }
    catch (error) {
      if (!auth) throw error;
      if (isAccountError(error)) { if (isCurrent(start.session)) onAccountBlocked(error); throw error; }
      if (error.status !== 401 || error.code !== 'UNAUTHORIZED') throw error;
      const current = vault.snapshot();
      if (!current.session || current.session.user.id !== start.session.user.id) throw error;
      // A late 401 can arrive after another caller has already rotated tokens.
      if (current.session.accessToken === start.session.accessToken) await refresh();
      const latest = vault.snapshot().session;
      if (!latest || latest.user.id !== start.session.user.id) throw error;
      // Exactly one replay. Never recursively refresh a second 401.
      try { return await send(path, { ...options, accessToken: latest.accessToken }); }
      catch (retryError) {
        if (isCurrent(latest)) {
          if (isAccountError(retryError)) onAccountBlocked(retryError);
          else if (retryError.status === 401 && retryError.code === 'UNAUTHORIZED') onReauthenticationRequired();
        }
        throw retryError;
      }
    }
  }
  return { request, refresh, setInstallId(value) { if (value!==null&&!/^[0-9a-f-]{36}$/i.test(value)) throw Error('Invalid install ID.');installId=value; },serverNow:()=>new Date(Date.now()+clockOffset) };
}
