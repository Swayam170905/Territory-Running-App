# Code practices

How the Territory Run API (`server/`) is structured and the rules every change follows. Each rule
names the file that implements it and the test that enforces it.

## Architecture (MVC)

```
server/src/
  app.js                 builds the Express app: middleware order, mounts each router once
  index.js               process entry: config, Prisma, listen, graceful shutdown
  config.js              reads and validates every environment variable
  http/                  cross-cutting HTTP layer (no business logic)
    status.js            HTTP_STATUS named constants
    errors.js            ApiError, error codes/messages, envelope, Prisma error mapping
    error-handler.js     404 handler + global error handler
    async-handler.js     forwards async errors to the error handler
    validate.js          zod validation middleware
    rate-limit.js        429 limiters (global, per user)
    pagination.js        opaque keyset cursors
    logger.js            structured JSON logger
    request-context.js   request id + one log line per request
    actor.js             req → plain "actor" object for services
    middleware.js        JSON body parser, no-store, Date header
  <module>/              auth, profile, runs, territory, social, community, stats,
    routes.js            notifications, goals, gear, challenges, seasons, system
    validation.js        (the "controller" layer: routes + zod schemas)
    service.js           business logic + Prisma queries (the "model" layer)
```

| Layer | Knows about | Never touches |
| --- | --- | --- |
| **Routes** (controller) | Express `req`/`res`, status codes, validation, rate limits, auth middleware | Prisma |
| **Services** (model) | Prisma, transactions, business rules, `ApiError` | `req`, `res`, headers, cookies |
| **Views** | JSON responses; the React/Capacitor app in `mobile/` renders them | — |

Routes turn the request into an **actor** (`actorFrom(req)`: user id, session id, role, install id,
If-Match, user agent, IP) and pass that plain object to the service. Services can therefore be called
from jobs and tests without Express. No route file imports `@prisma/client` or calls `prisma.*`
[`ITEM-8` in `curriculum-unit.test.js`; `DOCS-01` checks the route table].

## Request lifecycle

```mermaid
flowchart TD
    C([Client: Android app / browser]) --> H[helmet<br/>security headers]
    H --> D[Date header]
    D --> CO{CORS<br/>origin allowed?}
    CO -- no --> E403[403 CORS_ORIGIN_DENIED]
    CO -- yes --> RL{Global rate limit<br/>per IP, /api only}
    RL -- exceeded --> E429[429 RATE_LIMITED]
    RL -- ok --> J{JSON body parser<br/>16 KiB / 512 KiB for runs}
    J -- invalid / too big --> E400[400 INVALID_INPUT / 413 BODY_TOO_LARGE]
    J -- ok --> RC[Request context<br/>X-Request-Id + child logger]
    RC --> M{Router matched?}
    M -- no --> NF[404 handler]
    M -- yes --> A{requireAuth<br/>Bearer JWT or session cookie}
    A -- missing / revoked --> E401[401 UNAUTHORIZED]
    A -- cookie write without CSRF --> E403c[403 CSRF_REJECTED]
    A -- ok --> V{validate zod<br/>params, query, body}
    V -- unknown field / too long --> E400v[400 INVALID_INPUT]
    V -- ok --> UL{Per-user limiter}
    UL -- exceeded --> E429u[429 RATE_LIMITED]
    UL -- ok --> R[Route handler<br/>asyncHandler]
    R --> S[Service<br/>business rules]
    S --> P[(Prisma → PostgreSQL<br/>$transaction)]
    P --> S
    S -- result --> R
    R --> OK([2xx JSON + one log line])
    S -- throws ApiError / Prisma error --> EH[Global error handler]
    NF --> EH
    E403 --> EH
    EH --> ERR(["{ error: { code, message } } + log line"])
```

The order is fixed in `app.js` and asserted by `ITEM-5` (`app.router.stack` must read
helmet → Date → CORS → rate limit → JSON parser → request context → routers → 404 → error handler).
Rate limiting runs before body parsing so a flood is refused before it costs any parsing. Requests
refused before the request-context middleware (429, CORS) are still given an `X-Request-Id`.

## REST conventions

- **Resources are nouns, plural, kebab-case:** `/api/runs`, `/api/me/notification-preferences`,
  `/api/runs/{id}/comments`. `me` is the signed-in user.
- **Methods:** `GET` read, `POST` create (201) or action, `PATCH` partial update, `PUT` idempotent
  set of a sub-resource (`PUT /users/{id}/follow`, `PUT /runs/{id}/kudos`), `DELETE` remove.
- **Functional endpoints are deliberate verbs** where the operation is a state transition rather than
  CRUD: `/auth/login`, `/auth/refresh`, `/auth/logout`, `/verify-email/*`, `/password/*`, run
  `/pause`, `/resume`, `/finish`, `/end-stale`, `/teams/join`, `/teams/leave`, gear `/retire`/`/restore`.
  They are all `POST` and documented as such in [API.md](API.md).
- **One router per module, mounted once** in `app.js`. Every route is listed in [API.md](API.md) and
  [openapi.yaml](openapi.yaml), generated from one table (`server/scripts/api-docs.js`); `DOCS-01`
  fails if a route is added without documenting it.

## Status codes

| Code | Used for |
| --- | --- |
| 200 | Successful read or update; idempotent replays (`POST /runs` with a known `clientRunId`) |
| 201 | Something new was created (register, run, comment, team, goal, gear, report, cookie session) |
| 202 | Accepted for background work (email requests, data export) |
| 204 | Success with no body (logout, revoke session, delete account/run/gear) |
| 400 | Input failed validation, unknown field, bad cursor |
| 401 | Not signed in, bad credentials, revoked or expired session |
| 403 | Signed in but not allowed (suspended, unverified email for runs, CSRF, CORS, not admin) |
| 404 | Not found **or not visible to you** (a blocked or private resource is 404, never 403, so its existence is not revealed) |
| 409 | Conflicts with current state (duplicate, already finished, limit reached, Prisma P2002/P2003) |
| 410 | Gone (expired one-time link) |
| 413 / 415 | Body too large / compressed body |
| 426 | App build too old to record runs |
| 429 | Rate limited |
| 500 / 503 | Unexpected error / dependency (database, Google) unavailable |

`422` is not used: validation errors are `400 INVALID_INPUT`, the convention the mobile client was
built against. All codes are named constants (`HTTP_STATUS.CONFLICT`) — no numeric literals in
routes or services.

## Error envelope

Every error, from every layer, has one shape:

```json
{ "error": { "code": "RUN_FINISHED", "message": "This run is already finished." } }
```

- `code` is `UPPER_SNAKE_CASE`, stable, and what clients switch on.
- `message` is plain English for people. It never contains stack traces, SQL, column or constraint
  names, or other users' data (`ITEM-3`, `ITEM-4` assert this for Prisma errors and 500s).
- Services throw `new ApiError(status, code, message)`; the global handler (`http/error-handler.js`)
  converts it. Prisma `P2002`/`P2003` become `409 CONFLICT`, `P2025` becomes `404 NOT_FOUND`, and
  anything unexpected becomes `500 INTERNAL_ERROR` with only the error class and code logged.

## Validation

- Every route validates `params`, `query` **and** `body` with zod (`validate(schema, source)`).
  Routes that take no input still validate an empty object, so stray parameters are refused
  (`ITEM-6`). The only exceptions are the health probes, which ignore query strings from load
  balancers, and `/downloads/{file}`, whose file name is checked against a strict pattern.
- Schemas are `z.strictObject` — **unknown fields are rejected** — and every string has a maximum
  length (names 24, bios 140, comments 500, cursors 300, tokens 2048…). Arrays have maximum sizes
  (500 points per batch, 25 waypoints).
- Text is normalised (NFKC, trimmed) and control/bidirectional-override characters are refused.
- The parsed value is stored on `req.bodyInput` / `req.queryInput` / `req.paramsInput`; handlers never
  read raw `req.body`.

## Pagination

| Kind | Used by | Contract |
| --- | --- | --- |
| **Cursor** (keyset) | runs, notifications, comments, feed, followers/following/requests, team activity, blocks, goals, my territory, challenges, season archive | `?limit=&cursor=` → `{ items…, nextCursor }`; `nextCursor` is `null` on the last page; a tampered cursor is `400 INVALID_CURSOR` |
| **Offset** (rank window) | community and challenge leaderboards | `?limit=&offset=` → `{ entries, total, me }`; ranks are positions, so offset is the natural key |
| **Whole collection** | gear (≤ 50), team members (≤ 50), sessions, identities, consents, badges | bounded by a database or service limit |

Cursors are opaque base64url JSON of the sort key plus the id as a tiebreaker
(`http/pagination.js`), so pages never skip or repeat rows when new rows arrive (`PAGE-01`, `PAGE-02`).

## Logging

- One JSON object per line: `{ level, time, requestId, … }` (`http/logger.js`).
- Every request logs exactly `{ level, time, requestId, method, route, status, durationMs }`, where
  `route` is the route **pattern** (`/api/runs/:id`), never the URL, so ids and query strings are not
  logged. 5xx responses log at `error`.
- Events add an `event` name and safe fields only: `auth_failure` + `reason`, `mail_failure` + `reason`,
  `unhandled_error` + `errorName`/`errorCode`. Never logged: emails, passwords, tokens, cookies,
  request bodies, IPs, user agents, push tokens, error messages (they can contain user data).
- The request id comes from `crypto.randomUUID()` and is returned in `X-Request-Id`.
- `console.*` appears in `src/` only in the startup banner in `index.js` and as the default *sink*
  of the logger; everything else goes through the structured logger.

## Testing strategy

| Suite | Command | Database | What it proves |
| --- | --- | --- | --- |
| Database | `npm test` | `DATABASE_URL_TEST` (empty, migrated by the runner) | Schema contract (every column, type, default, FK delete rule, index), CHECK constraints, triggers, concurrency of hex claims, seed idempotency |
| API | `npm run test:api` | `DATABASE_URL_API_TEST` | Every route through supertest against a real PostgreSQL: auth, cookies/CSRF, runs, territory, social, privacy, pagination, errors; plus unit tests of the HTTP layer, config, tokens and docs |
| Smoke | `npm run e2e:smoke` | `DATABASE_URL_API_TEST` | One end-to-end story: register → run → claim → leaderboard → export → delete |
| Mobile | `npm test`, `npm run lint`, `npm run check` in `mobile/` | none | React components and API client (Vitest) |

The runners refuse to touch a database that is not empty or that matches the development URL, so a
test can never wipe real data. Reset them with `node scripts/reset-test-databases.js all`.
Test ids (`COOKIE-01`, `CSRF-02`, `PAGE-01`, `ITEM-5`, `DOCS-01`…) are referenced from these docs.

## Migrations

Schema changes only through Prisma migrations (`prisma migrate dev --name …` to author, reviewed SQL
committed, `prisma migrate deploy` everywhere else). `prisma db push` is never used. Fly.io runs
`prisma migrate deploy` as its `release_command` before new machines start. See [DATABASE.md](DATABASE.md).

### Database design rules (enforced by `db-tests/db-quality-cases.js`)

- **Every new table** needs: a `COMMENT ON TABLE`, a `created_at TIMESTAMPTZ(6) NOT NULL` (or a reasoned entry in `NO_CREATED_AT` in the test), a Prisma model with `@@map`, and an index on every foreign key (a *partial* unique index does not count).
- **Every nullable column** needs a `COMMENT ON COLUMN` that says what `NULL` means; never make a column nullable if its name implies it always exists (`id`, `user_id`, `status`, `email`, `name`…).
- **Closed vocabularies** are Postgres enums (`ALTER TYPE … ADD VALUE` in its own migration) or a `CHECK (col IN (…))`; open vocabularies must be listed in `OPEN_VOCABULARY` with a reason.
- **Rules go in the database first.** If the API validates a range, length, format or state machine, add the matching `CHECK`. Add it with the *guarded* `DO` block pattern from `20261202000100_schema_checks` when the table may already hold data (skip + `RAISE NOTICE` instead of failing the deploy).
- **Migrations are additive and re-runnable**: `IF NOT EXISTS`, guarded `DO` blocks, `COMMENT ON`. Destructive or type-changing migrations need a separate, reviewed plan (see partitioning in DATABASE.md).
- **Denormalize only with an invariant**: write the invariant (which code path, which lock/transaction, which CHECK) in DATABASE.md next to the normal-form table, and keep the table BCNF otherwise.
- **After changing a hot query or index**, run `node scripts/explain-hot-queries.js` and commit the regenerated `docs/EXPLAIN.md`.
- **Isolation**: use the default READ COMMITTED with explicit locks (`lockAccountWork`, `FOR UPDATE` in ascending key order); do not rely on `SERIALIZABLE`.

## Naming

| Thing | Convention | Example |
| --- | --- | --- |
| Variables, functions | camelCase | `createRunService`, `nextCursor` |
| Classes | PascalCase | `ApiError`, `PlanError` |
| Constants | UPPER_SNAKE_CASE | `MAX_RUN_POINTS`, `HTTP_STATUS` |
| Files | kebab-case | `async-handler.js`, `session-core.js` |
| URL segments | kebab-case | `/notification-preferences`, `/end-stale` |
| JSON fields, query params | camelCase | `distanceM`, `minDistanceM` |
| Error codes | UPPER_SNAKE_CASE | `RUN_STILL_MOVING` |
| Database tables/columns | snake_case (mapped in Prisma) | `hex_ownership.cooldown_until` |

Units are part of numeric names: `distanceM`, `durationS`, `windowMs`, `hideRadiusM`.

## JSDoc policy

Every exported function in `server/src` has a JSDoc block: a one-line summary, `@param` for each
argument, `@returns`, and one line on edge cases (what it throws, returns for missing data, or
refuses). Terse; no restating the code. Checked with a small script during this review
(184 / 184 exported functions documented).

## No magic numbers

Numbers with meaning are named constants at the top of the file, with units in the name and a
one-line comment when the value is a policy decision:

```js
/** A run may last at most 24 hours; 8 hours or more is flagged for information. */
const MAX_RUN_MS = 24 * MS_PER_HOUR, LONG_RUN_MS = 8 * MS_PER_HOUR;
```

Shared values live in one place: `HTTP_STATUS`, `ERROR_CODES`, transaction timeouts
(`TX_TIMEOUT_MS`, `WRITE_TX_TIMEOUT_MS` in `profile/common.js`), auth limits (`AUTH_LIMITS` in
`config.js`). Literal `0`, `1`, `-1` and array indexes are allowed.

## Async errors

Every async route handler is wrapped in `asyncHandler`, which forwards rejected promises and
synchronous throws to the error handler (`RULE-21`). Background jobs catch and log their own errors,
and `index.js` logs `unhandledRejection` / `uncaughtException` (class and code only) before shutting
down cleanly.

## Environment variables

All are listed with safe placeholders in [`server/.env.example`](../server/.env.example) and validated
at startup by `config.js`; a bad value stops the server with a message that names the variable but
never prints its value.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `NODE_ENV` | no | `development` | `production` enforces HTTPS origins, SMTP, `TRUST_PROXY` |
| `PORT` | no | `4000` | Listen port |
| `HOST` | no | `127.0.0.1` | Listen address; `0.0.0.0` for phones/containers (required in production unless `ALLOW_LOOPBACK_HOST=true`) |
| `TRUST_PROXY` | production | `0` | Number of reverse proxies (client IP for rate limits) |
| `SHUTDOWN_TIMEOUT_MS` | no | `10000` | Grace period on SIGTERM |
| `DATABASE_URL` | **yes** | — | PostgreSQL URL used by the API |
| `DIRECT_URL` | **yes** (migrations) | — | Non-pooled URL used by `prisma migrate` |
| `DATABASE_URL_TEST`, `DATABASE_URL_API_TEST` | tests | — | Disposable test databases |
| `JWT_ACCESS_SECRET` | **yes** | — | Signs access JWTs (32+ random bytes) |
| `REFRESH_TOKEN_DERIVATION_SECRET` | **yes** | — | Derives refresh successors, hashes IPs (32+ bytes, different) |
| `SESSION_SECRET` | no | derived | Signs session cookies and CSRF tokens |
| `CORS_ORIGINS` | **yes** | — | Exact allowed origins, comma separated |
| `WEB_BASE_URL` | production | `http://localhost:5173` | Origin used in email links |
| `API_RATE_LIMIT_MAX`, `API_RATE_LIMIT_WINDOW_MS` | no | `100`, `60000` | Global limit per IP |
| `GOOGLE_WEB_CLIENT_ID` | no | unset (Google off) | Expected ID-token audience |
| `MAIL_TRANSPORT` | no | `outbox` (dev) / `smtp` (prod) | Email transport |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | with SMTP | port `587` | SMTP account |
| `REQUIRE_VERIFIED_EMAIL_FOR_RUNS` | no | `true` in production | Gate run recording on a verified email |
| `LOCATION_CONSENT_VERSION`, `TERMS_VERSION`, `PRIVACY_POLICY_VERSION` | no | dated defaults | Current policy versions |
| `MIN_APP_VERSION` | no | `6` | Oldest app build allowed to record |
| `POINT_RETENTION_DAYS` | no | `365` | Raw GPS retention |
| `RUN_WRITE_LIMIT`, `PROFILE_WRITE_LIMIT`, `EXPORT_REQUEST_LIMIT`, `KUDOS_WRITE_LIMIT`, `COMMENT_WRITE_LIMIT`, `REPORT_WRITE_LIMIT`, `CHALLENGE_WRITE_LIMIT`, `GEAR_WRITE_LIMIT`, `GOAL_WRITE_LIMIT`, `FEATURE_READ_LIMIT`, `ROUTE_PLAN_LIMIT` | no | see `.env.example` | Per-account limits per 15 minutes |
| `FCM_SERVICE_ACCOUNT_FILE` / `FCM_SERVICE_ACCOUNT_JSON`, `FCM_PROJECT_ID` | no | unset (push off) | Firebase Cloud Messaging |
| `ALLOW_LOOPBACK_HOST` | no | unset | Allow `127.0.0.1` in production behind a local proxy |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | seed only | — | Admin account created by `npm run db:seed` |
| `POSTGRES_*` | Docker only | — | Local Postgres container |

## Dependencies

No npm dependency was added during the curriculum review. Cookie parsing, cookie signing, CSRF
tokens, cursors and the OpenAPI YAML writer use Node built-ins (`node:crypto`) and small in-house
functions instead of `cookie-parser`, `csurf` (deprecated) or `js-yaml`.
