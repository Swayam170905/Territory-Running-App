# Curriculum review — Advanced Programming

Review of `server/` on branch `feat/pre-launch` against the Advanced Programming curriculum.
Constraints followed: **no new npm dependencies, no schema change, `web/` untouched, nothing committed.**

Legend: **Had** = already in place before the review · **Added** = new or changed in this review ·
**Partial** = what remains is stated honestly.

## Results

| Check | Before | After |
| --- | --- | --- |
| `npm test` (database suite) | 55 pass | **55 pass** |
| `npm run test:api` (API + unit tests) | 268 pass | **297 pass** (+29 new tests) |
| `npm run e2e:smoke` | pass | **pass** (20 checks) |
| mobile `npm test` | — | **672 pass** |
| mobile `npm run lint`, `npm run check`, `npm run build` | — | **pass** |
| mobile `npm run apk:debug` | — | **BUILD SUCCESSFUL** (APK up to date; no mobile source changed) |
| Server on `HOST=0.0.0.0 PORT=4000` | — | **`API listening at http://0.0.0.0:4000`**, `/api/ready` → `{"status":"ready"}` |
| Exported functions with JSDoc | 64 / 181 | **184 / 184** |

New test files: `api-tests/curriculum-unit.test.js` (14), `api-tests/session-cookie-cases.js` (9),
`api-tests/pagination-cases.js` (3), `api-tests/api-docs-unit.test.js` (3).

## Curriculum items

| # | Item | Status | What / evidence |
| --- | --- | --- | --- |
| 1 | One `express.Router` per module, mounted once; thin routes; no Prisma in routes | **Added** | Health/releases/downloads moved out of `app.js` into `src/system/` (router + service); `GET /api/me` moved into the profile router. Every router is mounted once in `app.js`. Routes pass a plain *actor* (`http/actor.js`) to services; no route touches Prisma. `DOCS-01` checks the router table, `ITEM-1`, `ITEM-8`. |
| 2 | RESTful URLs; functional endpoints flagged | **Had + documented** | Plural kebab-case nouns, `PUT`/`DELETE` for idempotent sub-resources. Functional verbs (`/login`, `/refresh`, `/logout`, `/verify-email/*`, `/password/*`, `/pause`, `/resume`, `/finish`, `/end-stale`, `/teams/join`, `/retire`…) listed and justified in `docs/API.md` and `docs/CODE_PRACTICES.md`. |
| 3 | Status-code audit; Prisma P2002→409, P2003→409, P2025→404 | **Added** | `http/status.js` constants everywhere; global Prisma mapping in `http/errors.js`. `ITEM-3` asserts the mapping and that column names never leak. 422 deliberately not used (400 `INVALID_INPUT`, documented). |
| 4 | Error envelope `{error:{code,message}}` + global handler | **Had → centralised** | One `ApiError`, `sendError`, `createErrorHandler`, `notFoundHandler` in `src/http/`; body-parser, CORS, rate-limit and 404 errors use the same envelope. `ITEM-4`. |
| 5 | Middleware order helmet → cors → rate limit → json → request id/log → routes → 404 → error | **Added** | `app.js` reordered (rate limit now runs before body parsing); per-router JSON parsers removed in favour of one parser with a 512 KiB limit only for `/api/runs`. `ITEM-5` asserts the order from `app.router.stack`; 429 and CORS refusals still carry security headers and `X-Request-Id`. |
| 6 | zod on body/params/query; unknown fields rejected; max lengths | **Had → completed** | Shared `http/validate.js`. Filled gaps: kudos/follow/block/comment-delete/member-remove now validate an empty body; `/runs/:id/claim` and `/me/stats/run-records/:id` validate an empty query. `ITEM-6` (unit + API). |
| 7 | Consistent cursor pagination on every list | **Added / Partial** | Shared `http/pagination.js`. `GET /api/challenges` and `GET /api/me/seasons` silently truncated — now cursor-paged with `nextCursor` (additive, defaults unchanged). `PAGE-01`, `PAGE-02`, `ITEM-7`. Ranked leaderboards keep offset (rank windows) and bounded collections (gear ≤ 50, team ≤ 50, sessions) return whole — both documented as deliberate. |
| 8 | MVC; no HTTP concerns in services | **Added** | Every service signature changed from `req` to `actor`; `If-Match`, `X-Install-Id`, user agent and IP are read in `actorFrom`. `ITEM-8`. |
| 9 | Constraints, FK rules, FK indexes, `$transaction`, idempotent seed | **Had / Partial** | CHECKs, partial/expression unique indexes, append-only triggers, explicit delete rules, transactions with timeouts and advisory locks, idempotent seed (tested in `db-tests/`). **12 foreign keys have no index** (catalogue query in `docs/DATABASE.md`); not fixed because of the no-schema-change rule — the exact migration is written in `docs/DATABASE.md`. |
| 10 | Migrations only; stated in docs | **Had + documented** | `prisma migrate deploy` only (Fly `release_command`); `README.md`, `docs/DATABASE.md`, `docs/CODE_PRACTICES.md`. |
| 11 | scrypt, rate-limited login, generic errors, verification, time-limited reset, logout invalidates family | **Had + documented** | scrypt N=2^15 r=8 p=3 with bcrypt upgrade, dummy derivation for unknown accounts, `AUTH_FAILED` for every credential failure, 24 h / 30 min single-use tokens, family revocation. Login rate-limit budget is now shared between Bearer and cookie login (`COOKIE-04` found and fixed a separate-store bug). `docs/AUTH.md`. |
| 12 | OAuth state, ID-token aud/iss/exp/email_verified | **Added / Partial** | Claims were already re-checked. Added `GET /api/auth/google/state` (HMAC-signed, 10-minute) and nonce binding: when `state` is sent it must verify and equal the token's `nonce`. Optional because the current Android build does not send it yet — documented in `docs/AUTH.md`. `ITEM-12`. |
| 13 | Optional cookie session alongside JWT | **Added** | `POST/DELETE /api/auth/session`, `POST /api/auth/session/refresh`; `__Host-` cookies, `HttpOnly; Secure; SameSite=Lax`, HMAC-signed with `SESSION_SECRET` (or a derived key); `requireAuth` accepts Bearer **or** cookie; same refresh families, rotation and reuse detection; logout clears cookies. `COOKIE-01`…`07`. |
| 14 | CSRF: origin/referer + double-submit token | **Added** | `auth/csrf.js`: trusted Origin (Referer fallback) plus `X-CSRF-Token` = cookie = HMAC(key, family). Login CSRF blocked. Bearer requests unaffected. `CSRF-01`, `CSRF-02`, `ITEM-14`. |
| 15 | Logging with requestId; no PII/tokens/passwords | **Added** | `http/logger.js` + `http/request-context.js`: one JSON line per request, every event line carries `requestId`; auth, mail and 500 logs carry only fixed fields (asserted key sets). `index.js` process-level errors now go through the logger. |
| 16 | Env vars documented with safe defaults | **Added** | `server/.env.example` rewritten: every variable grouped and commented, placeholders only, invalid `GOOGLE_WEB_CLIENT_ID` placeholder removed (it would have stopped startup), `SESSION_SECRET` added. Full table in `docs/CODE_PRACTICES.md`. `ITEM-16` covers `SESSION_SECRET` validation. |

## Strict rules

| # | Rule | Status | What / evidence |
| --- | --- | --- | --- |
| 17 | JSDoc on every exported function | **Added** | 184 / 184 (was 64 / 181), terse summary + `@param` + `@returns` + edge case. |
| 18 | Naming conventions | **Had** | camelCase / PascalCase / UPPER_SNAKE / kebab-case files and URLs; table in `docs/CODE_PRACTICES.md`. |
| 19 | No magic numbers | **Added** | Status codes → `HTTP_STATUS` everywhere; transaction timeouts shared (`TX_TIMEOUT_MS`, `WRITE_TX_TIMEOUT_MS`, `TX_MAX_WAIT_MS`); named, commented constants in run, territory, stats, push, export, names, tokens, mailer, config. Remaining literals are inside SQL text or are 0/1/array indexes. |
| 20 | No `console.*` except startup banner | **Added** | Only the two banner lines in `index.js` and the logger's default sink remain. |
| 21 | All async handled; `asyncHandler` on routes | **Added** | Every async route wrapped; `RULE-21`. |
| 22 | Plain-English errors, no stacks or column names | **Had + enforced** | `ITEM-3`, `ITEM-4`. |
| 23 | Route handlers ≤ ~40 lines | **Had** | Longest route handler is the cookie-refresh handler (~11 lines); logic lives in services. |
| 24 | Named constants for repeated codes/keys | **Added** | `HTTP_STATUS`, `ERROR_CODES`, `ERROR_MESSAGES`, cookie/header names, `LIMIT_LABELS`, `PROBE_PATHS`. |
| 25 | Two mermaid diagrams | **Added** | Request lifecycle — `docs/CODE_PRACTICES.md` (summary in `README.md`); auth state machine — `docs/AUTH.md`; plus an ER diagram in `docs/DATABASE.md`. |

## Deliverables

| Deliverable | File |
| --- | --- |
| A — README | `README.md` (rewritten: what, stack, MVC + diagram, setup, tests, APK, Neon + Fly + Vercel deploy, screenshots) |
| B — API reference | `docs/API.md` + `docs/openapi.yaml` (OpenAPI 3.1, 110 operations), generated by `server/scripts/api-docs.js` from the real zod schemas; `DOCS-01..03` fail on drift |
| C — Database | `docs/DATABASE.md` |
| D — Auth | `docs/AUTH.md` |
| E — Code practices | `docs/CODE_PRACTICES.md` |
| F — Tests for every fix | the four new test files above |

## Files changed

**New:** `server/src/http/` (status, errors, error-handler, async-handler, validate, rate-limit,
pagination, logger, request-context, actor, middleware), `server/src/system/` (routes, service),
`server/src/auth/cookies.js`, `server/src/auth/csrf.js`, `server/scripts/api-docs.js`,
`server/api-tests/{curriculum-unit.test.js, session-cookie-cases.js, pagination-cases.js, api-docs-unit.test.js}`,
`docs/{API.md, openapi.yaml, DATABASE.md, AUTH.md, CODE_PRACTICES.md}`, `docs/screenshots/welcome.png`,
`CURRICULUM_REVIEW.md`.

**Modified:** `server/src/app.js`, `index.js`, `config.js`; every module's `routes.js`; services and
helpers in `auth/`, `profile/`, `runs/`, `territory/`, `social/`, `community/`, `stats/`,
`notifications/`, `goals/`, `gear/`, `challenges/`, `seasons/`; `server/.env.example`;
`server/api-tests/{api.test.js, auth-cases.js, auth-complete-unit.test.js}` (log-shape assertions
updated to the structured logger); `README.md`; `docs/DEPLOYMENT.md`.

**Not touched by this review** (already modified/untracked before it started): `mobile/android/app/build.gradle`,
`server/package.json`, `server/package-lock.json`, `server/fly.toml`. `web/` untouched.

**Dependencies:** none added (cookie signing, CSRF, cursors and YAML output use `node:crypto` and
in-house code).

## Open items

1. Add the 12 foreign-key indexes (migration SQL in `docs/DATABASE.md`) when a schema change is allowed.
2. Send `state` from the Android Google sign-in, then make the nonce check mandatory.
3. Screenshots: only the welcome screen was captured. The map and profile screens are still to do
   (steps in `README.md`).
