# API client

How the website talks to the Territory Run API on Fly.io. Every HTTP call in the site goes through
one helper, `src/services/request.js` (`QUAL-03` fails the tests if any other module calls `fetch`).

## Configuration

| Variable | Used in | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `src/services/config.js` → `API_ORIGIN` | API origin, e.g. `https://territory-run.fly.dev`. Validated at build time (HTTP(S), no path, no credentials). The API's `CORS_ORIGINS` must list the site's origin. |
| `VITE_GOOGLE_CLIENT_ID` | `config.js` → `GOOGLE_CLIENT_ID` | Google sign-in (see `AUTH_CLIENT.md`). |

Paths are written as `/api/...` and resolved against `API_ORIGIN`. Absolute URLs (the optional
geocoding and IP-location providers) go through the same helper but **never** receive the
`Authorization` header, whatever the `auth` option says.

## The request helper

```js
import { request, AUTH } from './services/request.js';

const me = await request('/api/me', { auth: AUTH.REQUIRED });
await request('/api/runs/123/kudos', { method: 'PUT' });
await request('/api/auth/login', { method: 'POST', body: { email, password }, auth: AUTH.NONE });
```

| Option | Default | Meaning |
| --- | --- | --- |
| `method` | `GET` | HTTP method |
| `body` | — | Objects are JSON-encoded; `Content-Type: application/json` is added |
| `headers` | `{}` | Extra headers (added after the defaults) |
| `auth` | `AUTH.OPTIONAL` | `OPTIONAL`: attach the token if signed in. `REQUIRED`: fail with 401 before any network call when signed out. `NONE`: never attach, refresh or clear (sign-in endpoints) |
| `signal` | — | Caller's `AbortSignal` (e.g. on unmount) |
| `timeoutMs` | `15000` | Deadline; `0` disables it. The release check uses 10 s, logout 5 s |

It returns the parsed JSON body (or `null` for 204 / empty bodies) and rejects with `ApiError` for
everything else.

### Lifecycle of one request

```mermaid
flowchart TD
    A[request path, options] --> B{auth REQUIRED and signed out?}
    B -- yes --> E1[ApiError 401 UNAUTHORIZED<br/>no network call]
    B -- no --> C[fetch with Accept JSON,<br/>Bearer token if API origin and signed in,<br/>deadline + caller signal]
    C -- network error / timeout / abort --> E2[ApiError status 0<br/>NETWORK_ERROR / TIMEOUT / ABORTED]
    C --> D{401 on a signed-in request?}
    D -- yes --> R[refreshAccessToken<br/>single flight, POST /api/auth/refresh]
    R -- refused 401/403 --> X[clear session → UI signs out<br/>ApiError 401 SESSION_EXPIRED]
    R -- ok --> C2[retry once with new token]
    C2 -- 401 again --> X2[clear session]
    D -- no --> F{2xx?}
    C2 --> F
    X2 --> F
    F -- yes --> OK[parsed JSON or null]
    F -- no --> E3[ApiError from envelope<br/>status, code, message, requestId,<br/>retryAfter on 429]
```

## Error contract

The API answers every error with one envelope:

```json
{ "error": { "code": "RUN_FINISHED", "message": "This run is already finished." } }
```

`request()` turns it into:

```js
class ApiError extends Error {
  status;      // HTTP status, or 0 when there was no response
  code;        // server code (RUN_FINISHED, AUTH_FAILED, RATE_LIMITED, …) or a client code
  message;     // server message, or a plain-English fallback — never HTML or a stack trace
  retryAfter;  // seconds to wait, 429 only, null when unknown
  requestId;   // X-Request-Id from the API, for support and server logs
  data;        // parsed body (null if not JSON)
}
```

| Situation | `status` | `code` | Message (fallback) |
| --- | --- | --- | --- |
| Offline, DNS, CORS refusal | 0 | `NETWORK_ERROR` | The site could not reach the server. Check your connection and try again. |
| Deadline passed | 0 | `TIMEOUT` | The server took too long to answer. Try again in a moment. |
| Caller aborted | 0 | `ABORTED` | The request was cancelled. |
| Signed out on a `REQUIRED` call | 401 | `UNAUTHORIZED` | Please sign in to continue. |
| Refresh refused | 401 | `SESSION_EXPIRED` | Your session has expired. Please sign in again. |
| Any non-2xx with the envelope | as sent | server code | server message |
| Non-2xx without the envelope (e.g. a proxy's HTML 502) | as sent | `REQUEST_FAILED` / `NOT_FOUND` / `FORBIDDEN` / `RATE_LIMITED` / `UNAUTHORIZED` by status | plain-English text for that status |

Client-side validation and Google-state failures use the same class with `status: 0`
(`INVALID_INPUT`, `GOOGLE_STATE_MISMATCH`, …).

### 429 and `retryAfter`

`retryAfter` comes from `Retry-After` (seconds or HTTP date) or the draft-8 `RateLimit` header's
`t=` parameter. **Cross-origin caveat:** browsers hide response headers that the API does not list in
`Access-Control-Expose-Headers`. The API currently exposes only `Date` and `X-Request-Id`, so on the
deployed site `retryAfter` is `null` and the UI should fall back to "try again later". Adding
`Retry-After` and `RateLimit` to the API's `exposedHeaders` is a one-line server follow-up (not made
here: server behaviour unchanged by this review).

## Auth flows

| Flow | Endpoints | Details |
| --- | --- | --- |
| Register | `POST /api/auth/register` | `auth: NONE`; 401/409 mapped to a friendly duplicate-account message |
| Password login | `POST /api/auth/login` | `auth: NONE` |
| Current user | `GET /api/me`, `GET /api/me/profile` | `auth: REQUIRED`, run in parallel; a failed profile gives `profile: null` |
| Token refresh | `POST /api/auth/refresh` | Automatic on 401, one shared request for concurrent callers; network errors and 429 keep the session |
| Logout | `POST /api/auth/logout` | Best effort with a 5 s deadline; local session cleared regardless |
| Google | `GET /api/auth/google/state`, then `POST /api/auth/google` | Redirect flow with client `state` + server `nonce`, see `AUTH_CLIENT.md` |
| Release (public) | `GET /api/releases/latest` | `auth: NONE`, 10 s deadline, unmount aborts; `404 NO_RELEASE` means "coming soon" |

## Token storage decision

Access and refresh tokens are kept **in memory only** (`sessionStore.js`) and are never written to
Web Storage; tokens saved by earlier builds are deleted at start-up. Reloading the page signs the
user out. The reasoning, the risk of the previous `localStorage` approach and the plan for a
persistent HttpOnly-cookie session are in [AUTH_CLIENT.md](AUTH_CLIENT.md).

## CSRF

The site authenticates with an `Authorization: Bearer` header, which a third-party page cannot make
the browser attach, so Bearer requests need no CSRF token. `fetch` uses the default
`credentials: 'same-origin'`, so no API cookies are sent cross-origin.

If the cookie session is adopted (plan in `AUTH_CLIENT.md`), every state-changing request must send
`X-CSRF-Token` equal to the `__Host-tr_csrf` cookie (the API also checks `Origin`, and binds the
token to the session family). `request.js` is the single place that header would be added.

## Logging

Services and hooks log through `src/services/logger.js`, which prints only when
`import.meta.env.DEV` is true (dev server and tests). Production builds stay silent; ESLint's
`no-console` rule enforces this for `src/services/**` and `src/hooks/**`. Logged values are error
codes, never tokens, passwords or email addresses.

## Testing

`src/services/request.test.js` (REQ-01…11), `googleAuth.test.js` (OAUTH-01…08),
`authService.test.js`, `logger.test.js` (LOG-01, SESS-01), `src/hooks/useAuth.test.js`
(AUTH-HOOK-01…03) and `codeQuality.test.js` (QUAL-01…04) stub `fetch` with `vi.stubGlobal`; no
network is used.
