# Website authentication (client side)

How the website signs people in, where it keeps credentials, and why. The server side
(password hashing, token rotation, Google claim checks, cookie session, CSRF) is described in the
repository's `docs/AUTH.md`. Code: `src/services/authService.js`, `sessionStore.js`, `request.js`,
`googleAuth.js`, and `src/hooks/useAuth.js`.

## Token storage audit

### What the code did before this review

`authService.js` saved the whole API session (access token, **refresh token**, user) in
`localStorage` under `run_conquer_auth_session_v1`. It also **invented sessions**: when the API was
unreachable (or Google returned 502/503), login, register and Google sign-in stored fake tokens
(`dev_token_…`, `google_preview_…`) and a made-up user, so the UI showed a signed-in state with no
server account behind it.

### The risk

| Problem | Consequence |
| --- | --- |
| Refresh token in `localStorage` | Any script running on the page (an XSS bug, a compromised dependency or CDN script) can read it. A refresh token lives **30 days** and mints new access tokens, so one read gives an attacker a month-long session that outlives the bug, until rotation reuse detection happens to trigger. `localStorage` also survives browser restarts and is shared by every tab. |
| Fabricated sessions | A server outage looked like a successful sign-in; the dashboard showed an identity (including a sample phone number) the server never issued; every later API call failed. |

### The fix (web only, no server change)

1. **Tokens live in memory only.** `sessionStore.js` keeps the session in a module variable. Nothing
   auth-related is written to `localStorage` or `sessionStorage`
   (`QUAL-04` checks every `setItem` call in services/hooks).
2. **Old tokens are deleted.** `main.jsx` calls `purgeLegacySession()` at start-up, which removes
   `run_conquer_auth_session_v1` left by earlier builds.
3. **No invented sessions.** Every failure is a typed `ApiError`; sign-in either succeeds against the
   API or reports why it failed.
4. **The UI cannot see tokens.** `useAuth().session` is `{ user, expiresIn, phone }` only.
5. **One logout path.** Any 401 that survives one refresh attempt, or a refused refresh token,
   clears the store; `useAuth` subscribes to it (`useSyncExternalStore`), so the whole UI signs out.

**Trade-off:** a reload or a new tab starts signed out, because the tokens were only in that page's
memory. The access token (15 min) is still refreshed silently while the page stays open. A refresh
token lost on reload is never revoked by the client, but nothing on the client can use it any more,
and it expires on the server after 30 days (or when the user signs out elsewhere / changes password).

### The plan: cookie session for persistent sign-in

The API already offers an HttpOnly cookie session for browsers (`POST /api/auth/session`,
`POST /api/auth/session/refresh`, `DELETE /api/auth/session`), where the refresh token is in an
`HttpOnly; Secure; SameSite=Lax` `__Host-` cookie that JavaScript cannot read. It is **not used yet**
because, with the default deployment (site on `*.vercel.app`, API on `*.fly.dev`), the two are
different *sites*: `SameSite=Lax` cookies are not sent on cross-site `fetch`, and the page cannot
read the API's `__Host-tr_csrf` cookie after a reload. The switch, web-only plus hosting config:

1. Serve the API under the site's own origin with a Vercel rewrite (`/api/:path*` → Fly), so the
   cookies are first-party. Set `VITE_API_URL` to the site origin.
2. In `authService.loginUser`, call `POST /api/auth/session` with `credentials: 'include'`; keep the
   returned `csrfToken` in memory (or read the `__Host-tr_csrf` cookie, now same-origin).
3. In `request.js`, send `credentials: 'include'` and, on every non-GET request, the
   `X-CSRF-Token` header; on start-up call `POST /api/auth/session/refresh` to restore the session.
4. Sign out with `DELETE /api/auth/session`.

Register and Google sign-in currently return Bearer tokens only (the cookie endpoint takes
email + password), so those flows would keep the in-memory model until the API adds cookie variants.

## Password sign-in and registration

| Step | Client | API |
| --- | --- | --- |
| Register | `registerUser` checks email, name (2–60), optional phone, password (≥ 8) **before** any request | `POST /api/auth/register` → `201 { accessToken, refreshToken, expiresIn, user }` |
| Login | `loginUser` normalizes the email | `POST /api/auth/login` → `200` same shape |
| Duplicate email on register | 401/409 (`AUTH_FAILED`/`CONFLICT`) is shown as "An account with this email address already exists. Please log in." | The API uses one generic `AUTH_FAILED` so it does not reveal accounts |
| Rate limited | `ApiError` `429 RATE_LIMITED` with `retryAfter` | 10 attempts per account, 50 per IP per 15 minutes |
| Logout | `logoutUser` revokes the family (5 s limit), then clears memory even if offline | `POST /api/auth/logout { refreshToken }` → `204` |

The phone number collected by the registration form is kept in memory with the session only; the
API does not accept it and it is never stored.

## Google sign-in: state and nonce

The website uses Google's OpenID Connect **redirect** flow with `response_type=id_token`. Two values
protect it:

| Value | Created by | Stored | Protects against |
| --- | --- | --- | --- |
| `state` | the browser, `crypto.getRandomValues` (32 bytes, base64url) | `sessionStorage` (this tab only) | **Login CSRF / forged redirects**: an attacker sending the victim to `/#id_token=<attacker token>` |
| `nonce` | the API, `GET /api/auth/google/state` (HMAC-signed, 10 min) | `sessionStorage` with the state | **Token replay**: Google copies it into the ID token; the API checks `nonce` = its own signed value |

```mermaid
sequenceDiagram
    participant U as Browser
    participant W as Website (JS)
    participant A as API
    participant G as Google
    U->>W: Continue with Google
    W->>A: GET /api/auth/google/state
    A-->>W: { state: signedNonce, expiresIn: 600 }
    W->>W: state = random 32 bytes; sessionStorage = { state, nonce, expiresAt }
    W->>G: redirect ?response_type=id_token&state&nonce&client_id&redirect_uri
    G-->>U: redirect back to site #id_token=…&state=…
    U->>W: main.jsx: strip fragment from URL, load authService
    W->>W: returned state == stored state? (constant-time, single use, ≤ 10 min)
    W->>A: POST /api/auth/google { idToken, state: signedNonce }
    A->>A: verify token signature, aud, iss, exp, email_verified, nonce
    A-->>W: { accessToken, refreshToken, expiresIn, user }
    W->>U: #dashboard
```

Details (`src/services/googleAuth.js`):

- The stored entry is removed on every check, success or failure, so a replayed redirect fails.
- A missing entry (`GOOGLE_STATE_MISSING`), a different state (`GOOGLE_STATE_MISMATCH`) or an entry
  older than 10 minutes (`GOOGLE_STATE_EXPIRED`) is refused **before** the ID token is sent anywhere.
- `main.jsx` removes `#id_token=…` from the address bar with `history.replaceState` before the auth
  module even loads, so the token never stays in history or gets copied with the URL.
- The API field is named `state` but carries the server **nonce**; the client state never leaves the
  browser except in the round trip through Google.
- Without `VITE_GOOGLE_CLIENT_ID` the button fails with `GOOGLE_NOT_CONFIGURED` and no request is made.
- `googleLoginUser(idToken, phone, state)` keeps the signature the current UI calls. When no returned
  state is given it **starts** the redirect rather than accepting a bare ID token.

Setup: create a *Web application* OAuth client, add the site URL (exact origin + path, e.g.
`https://territory-run.vercel.app/`) as an authorised redirect URI, enable the implicit ID-token flow
for that client, and set the same client ID as `VITE_GOOGLE_CLIENT_ID` (web) and
`GOOGLE_WEB_CLIENT_ID` (API).

## Known gaps

- The API still accepts a Google sign-in **without** `state` (the Android app does not send it yet).
  The website always sends it; making it mandatory is a server change.
- `useAuth().error` holds the last failure message, but the current auth page shows its own local
  error text; a failed Google redirect lands on `#auth` and the message is available from
  `takeRedirectError()` for the UI to display (UI change, out of scope here).
