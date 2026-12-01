# Web curriculum review — service and hook layer

This review applies the Advanced Programming code-quality bar (see `CURRICULUM_REVIEW.md` and
`docs/CODE_PRACTICES.md`) to `web/src/services/**` and `web/src/hooks/**` on branch `feat/pre-launch`.

Constraints followed:
- Only non-UI files under `web/` were changed: no component `.jsx` (except the `main.jsx` bootstrap), `App.jsx`, CSS, public asset, `server/`, `mobile/` or repo-root file, apart from this one.
- No npm dependencies were added.
- Nothing was committed.

(`AGENTS.md` does not exist, and the brief's `server/CURRICULUM_REVIEW.md` and `server/docs/CODE_PRACTICES.md` are at the repo root: `CURRICULUM_REVIEW.md` and `docs/CODE_PRACTICES.md`.)

## Results

| Check | Before | After |
| --- | --- | --- |
| `npm test` | 90 tests, 15 files, all pass | **124 tests, 20 files, all pass** |
| `npm run lint` | clean | **clean** (plus a new `no-console` rule for services and hooks) |
| `npm run build` | passes | **passes** |
| JavaScript a phone downloads (gzip) | 84,741 B | **85,436 B (+0.82 %)**, budget 90,000 |
| All JavaScript, including lazy chunks (gzip) | 121,758 B | 125,690 B (+3.2 %), see the note below |
| CSS (gzip) | 14,976 B | 14,908 B (−0.5 %; no CSS edited; Tailwind rescans the class names in the source) |
| Exported functions/classes with JSDoc (`@param`/`@returns`) | 37 / 56 had a comment, mostly one-liners without tags | **83 / 83** with tags, enforced by `QUAL-01` |
| `console.*` in services/hooks | 1 | **0** (only `logger.js`, enforced by ESLint and `QUAL-02`) |
| Direct `fetch()` calls in services/hooks | 9 | **0** (enforced by `QUAL-03`) |

**Bundle note:** the 2 % bar is met for the budgeted figure, the JavaScript every visitor downloads. To get there, the auth service and Google sign-in are now loaded on demand (`useAuth` and `main.jsx` use dynamic `import()`). The first attempt put them in the entry chunk at +3.7 %. The total across all chunks is 3.2 % higher. The extra code sits in a 2.7 kB chunk that is only fetched when someone signs in, opens the auth page, or returns from Google.

## Tasks

| # | Task | What was done |
| --- | --- | --- |
| 1 | JSDoc on every export | Each export has a one-line summary, `@param`, `@returns` and its edge case. This covers every exported function, class, constructor and public method in services/ and hooks/. `QUAL-01` fails the build on a missing block. |
| 2 | Named constants | See the full list below. |
| 3 | Logger | `services/logger.js`: `createLogger(scope)` forwards to the console only when `import.meta.env.DEV`; it is silent in production. The GPS subscriber error, logout failure and Google redirect failure use it. ESLint `no-console` covers `src/services/**` and `src/hooks/**`, except `logger.js`. |
| 4 | Shared request helper | See "Request helper" below. |
| 5 | Token storage | Audit, risk, fix and plan are in `web/docs/AUTH_CLIENT.md`. Summary under "Decisions". |
| 6 | OAuth state | See "Google sign-in" below. |
| 7 | Environment variables | `VITE_API_URL`, `VITE_GOOGLE_CLIENT_ID` (new) and `VITE_GOOGLE_MAPS_API_KEY` are listed with purpose and safe default in `web/.env.example` and the README. The bundle check is under "Bundle secrets check". |
| 8 | README | Rewritten for a new reader: what it is, stack, layout, local setup (Node 22.12+, `npm ci`, `VITE_API_URL`), tests, build, Vercel deploy. It contains no UI/UX description. |
| 9 | API client doc | `web/docs/API_CLIENT.md` covers config, helper options, a mermaid request lifecycle, the error contract table, 429/`retryAfter` (with the CORS caveat), auth flows, the token decision, CSRF, logging and tests. |
| 10 | Green checks | `npm test && npm run lint && npm run build` all pass (numbers above). |

**Task 2 — constants added:**
- **HTTP layer:** `HTTP_STATUS`, `AUTH`, `CLIENT_ERROR_CODES`, `CLIENT_ERROR_MESSAGES`, `DEFAULT_TIMEOUT_MS`, `REFRESH_PATH`, `REQUEST_ID_HEADER`.
- **Auth:** `AUTH_PATHS`, `DISPLAY_NAME_LIMITS`, `MIN_PASSWORD_LENGTH`, `PHONE_PATTERN`, `LOGOUT_TIMEOUT_MS`, `AUTH_STATUS`.
- **Google:** `GOOGLE_*`, `STATE_BYTES`, `STATE_MAX_AGE_MS`, `PENDING_SIGN_IN_KEY`.
- **Release:** `RELEASE_PATH`, `RELEASE_TIMEOUT_MS`, `NO_RELEASE_CODE`, `RELEASE_STATE`.
- **Theme and layout:** `THEMES`, `DEFAULT_THEME`, `LEGACY_THEME_KEY`, `DEVICE`, `HEADER_HEIGHT_PX`, `STICKY_EXIT_MS`, `DESKTOP_MEDIA_QUERY`, `REDUCED_MOTION_QUERY`, `SCROLLED_AFTER_PX`.
- **Location:** `LOCATION_STATUS`, `LOCATION_SOURCE`, `LOCATION_ERROR_CODES`, `LOCATION_STORAGE_KEY`, `POSITION_ERROR` (W3C codes 1/2/3).
- **GPS pace and timing:** `MIN_*_PACE` thresholds, `JITTER_WINDOW_MS`, `TICK_MS`.
- **Units and formatting:** `ACCURACY_THRESHOLDS_M`, the unit conversions, `MAX_DISPLAY_PACE_SEC_PER_KM`, `OSM_TILE_ORIGIN`.
- **Geocoding and IP lookup:** the throttle, cache and precision values, `IP_ACCURACY_M`, `IP_LOCATION_WARNING`.

Remaining literals are 0/1, array indexes and option values inside the documented default objects.

**Task 4 — request helper:** `services/request.js` is the only `fetch` call in the site.
- **Token:** adds the Bearer token from the session store, and only for the API origin; third-party URLs never get it.
- **Errors:** maps non-2xx responses into `ApiError { status, code, message, retryAfter, requestId, data }` using the server envelope, with plain-English fallbacks for non-JSON bodies.
- **401:** does one single-flight refresh and a retry. If the refresh token is refused, or the retry is still 401, it clears the session (logout cleanup), and `useAuth` signs the UI out through `useSyncExternalStore`.
- **429:** sets `retryAfter` from `Retry-After` or the draft-8 `RateLimit` header.
- **Deadlines and cancelling:** applies a deadline and honours the caller's `AbortSignal`.
- **Callers moved onto it:** `useRelease`, `authService`, and the geocoding and IP-location providers.

**Task 6 — Google sign-in:**
- `googleAuth.js` creates a 32-byte `state` with `crypto.getRandomValues` and stores `{state, nonce, expiresAt}` in `sessionStorage`.
- The nonce is the API's signed value from `GET /api/auth/google/state`.
- It redirects to Google with both values. On return, `main.jsx` strips `#id_token` from the URL before anything else runs.
- The returned state is then checked: constant-time comparison, single use, 10-minute limit. Only then does it send `{ idToken, state: nonce }` to `POST /api/auth/google`. A forged or replayed redirect never reaches the API.
- Documented with a sequence diagram in `docs/AUTH_CLIENT.md`.

**Task 7 — bundle secrets check:**
- **Scan:** a scan of `dist/` for secret patterns (keys, JWT/refresh/session secrets, database URLs, private keys) found nothing. The only environment value in the bundle is the API origin.
- **New build guard:** `vite.config.js` now refuses to build if a `VITE_` variable name contains SECRET/PASSWORD/PRIVATE/TOKEN/DATABASE, and validates the Google client ID format. Both guards were checked by running the build with bad values.

## Decisions

1. **Tokens are in memory only, never in Web Storage.**
   - **What happened before:** the old code kept the 30-day refresh token in `localStorage`, readable by any XSS.
   - **What happens now:** `sessionStore.js` holds the session in a module variable, and `main.jsx` deletes the old `run_conquer_auth_session_v1` key at start-up.
   - **Cost:** a reload signs the user out.
   - **Why not the cookie session:** the API's HttpOnly cookie session was not adopted, because it needs the site and API on the same site (e.g. a Vercel `/api` rewrite) and that would be a deployment change. The steps are planned in `AUTH_CLIENT.md`.
2. **Fabricated sessions removed.**
   - **What happened before:** login, register and Google sign-in created fake tokens and a made-up user (including a sample phone number) whenever the API was unreachable. Google always did this, because the UI passes the placeholder token `google_preview_token`.
   - **What happens now:** they fail with a typed error.
   - **Visible effect:** the "Continue with Google" button now shows "Google sign-in is not set up on this site yet. Please use email and password." until `VITE_GOOGLE_CLIENT_ID` is set. Then it starts the real redirect, with no component change needed.
3. **`googleLoginUser(idToken, phone, state)` keeps the signature the UI calls.** Without a returned state it starts the redirect instead of trusting a bare ID token.
4. **Lazy auth code.** `useAuth` and `main.jsx` load `authService` with dynamic `import()` to keep the landing-page JavaScript within the 2 % bar.
5. **Kept for existing callers:** `getStoredSession`, `saveSession`, `clearStoredSession`, `authenticatedFetch`, `refreshSession` and `AUTH_SESSION_KEY` still exist; they now wrap the in-memory store and the request helper.

## Bugs fixed along the way

- `fetchCurrentUser` requested `/me/profile` instead of `/api/me/profile`, so the profile was always `null`.
- `useAuth().session` exposed the access and refresh tokens to every component; it now holds no tokens.
- A logout during an in-flight refresh could bring the session back; the helper now checks that the session is unchanged before storing renewed tokens.

## Tests added (34)

| File | Tests |
| --- | --- |
| `src/services/request.test.js` | REQ-01 token only to API origin · REQ-02 envelope → ApiError with requestId · REQ-03 non-JSON 502 fallback · REQ-04 429 `retryAfter` (Retry-After seconds/date, RateLimit `t=`) · REQ-05 single-flight refresh + retry · REQ-06 refused refresh clears session and notifies · REQ-07 network error during refresh keeps session · REQ-08 sign-in 401 never touches session · REQ-09 `auth: required` fails offline-first · REQ-10 network/timeout/abort, no leftover timers · REQ-11 JSON body and 204 |
| `src/services/googleAuth.test.js` | OAUTH-01 `getRandomValues` 256-bit state · OAUTH-02 state + nonce stored in sessionStorage and sent to Google · OAUTH-03 no client ID → no request · OAUTH-04 mismatch / single use / expiry · OAUTH-05 fragment parsing · OAUTH-06 start navigates · OAUTH-07 bootstrap completes redirect, strips token, opens dashboard · OAUTH-08 forged redirect refused without an API call |
| `src/services/authService.test.js` (rewritten parts) | memory-only session, nothing in Web Storage · invalid sessions ignored · legacy localStorage purge · Google login requires matching state and sends the server nonce · state mismatch makes no request · no invented session when Google is unconfigured · no invented session when the API is down · 429 `retryAfter` on login · `fetchCurrentUser` paths |
| `src/services/logger.test.js` | LOG-01 enabled/disabled forwarding · SESS-01 frozen session, subscriber end reasons |
| `src/hooks/useAuth.test.js` | AUTH-HOOK-01 login/profile/logout, no tokens exposed · AUTH-HOOK-02 any 401 signs the UI out · AUTH-HOOK-03 typed error and message on failed login |
| `src/services/codeQuality.test.js` | QUAL-01 JSDoc on every export · QUAL-02 console only in logger · QUAL-03 fetch only in request.js · QUAL-04 no token written to Web Storage |

Two old tests changed meaning on purpose:
- "saves and retrieves valid sessions" now asserts that nothing reaches `localStorage`.
- "authenticates user with Google ID token" now requires a matching state.

The existing `useRelease` and `App` tests pass unchanged against the new helper: 10-second deadline, single Retry request, abort on unmount, and `NO_RELEASE`.

## Files touched (all under `web/`)

| Type | Files |
| --- | --- |
| New | `src/services/config.js`, `logger.js`, `sessionStore.js`, `request.js`, `googleAuth.js`; tests `request.test.js`, `googleAuth.test.js`, `logger.test.js`, `codeQuality.test.js`, `src/hooks/useAuth.test.js`; `docs/API_CLIENT.md`, `docs/AUTH_CLIENT.md` |
| Rewritten | `src/services/authService.js`, `src/hooks/useAuth.js`, `src/hooks/useRelease.js`, `README.md`, `.env.example` |
| Edited | `src/services/authService.test.js`; `src/services/location/{geocodingService,geolocationService,gpsTrackingService,ipLocationService,locationUtils}.js`; `src/hooks/{useDownloadVisibility,useGpsTracker,useLocation,usePresentationMotion,useScrolled,useStickyPresence,useTheme}.js`; `src/main.jsx` (bootstrap: legacy purge, Google redirect completion before first render, no visual change); `eslint.config.js` (`no-console` for services/hooks); `vite.config.js` (secret-name and Google client ID guards) |

Plus this file at the repo root.

## Deferred

1. **Persistent sign-in through the HttpOnly cookie session.** This needs a same-site deployment (Vercel `/api` rewrite) and the steps in `AUTH_CLIENT.md`. Register and Google would need cookie variants on the API.
2. **Server follow-ups (not made; the server is out of scope):**
   - Add `Retry-After` and `RateLimit` to CORS `exposedHeaders`. Until then `retryAfter` is `null` cross-origin.
   - Make Google `state` mandatory once the Android app sends it.
3. **UI wiring (needs `.jsx` changes):**
   - Show `takeRedirectError()` / `useAuth().error` on the auth page after a failed Google redirect.
   - Replace the `google_preview_token` placeholder call with a plain "start Google sign-in" action.
   - Show `retryAfter` in rate-limit messages.
4. **Google Cloud setup:** register the site URL as a redirect URI and enable the ID-token implicit flow for the web client.
5. **Not re-verified in a real browser:** the end-to-end Google redirect against real Google. It is covered by unit tests with stubbed `fetch` and URL fragments only.
