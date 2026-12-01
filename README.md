# Territory Run

Territory Run turns running into a map game. The Android app records your run with GPS, the server
checks that it is a real run, and every hexagonal map cell (H3 resolution 11, about 25 m across) your
route crosses becomes yours until another runner passes through it. Runners compete on leaderboards,
in teams, in seasons and in challenges, follow each other, give kudos and comment on runs.

| Folder | Contents |
| --- | --- |
| `server/` | Node.js + Express REST API, Prisma schema and migrations, test suites |
| `mobile/` | React app packaged for Android with Capacitor (the APK) |
| `web/` | Static download page for the APK |
| `docs/` | API, database, auth, code-practice and deployment documentation |
| `scripts/` | Local PostgreSQL helper, one-command local setup, debug APK build, phone test |

## Documentation

| Document | What it covers |
| --- | --- |
| [docs/API.md](docs/API.md) · [docs/openapi.yaml](docs/openapi.yaml) | Every route, grouped by module, generated from the routers' own zod schemas |
| [docs/DATABASE.md](docs/DATABASE.md) | ER diagram, tables, constraints, indexes, foreign-key delete rules, design decisions |
| [docs/AUTH.md](docs/AUTH.md) | Passwords, JWT, refresh rotation, verification, reset, Google, cookie session, CSRF, auth state machine |
| [docs/CODE_PRACTICES.md](docs/CODE_PRACTICES.md) | REST conventions, status codes, errors, validation, pagination, logging, tests, naming, environment variables |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Production hosting, secrets, Google, signing, push, operations checklist |
| [CURRICULUM_REVIEW.md](CURRICULUM_REVIEW.md) | Advanced Programming curriculum review: what was already in place, what was added, and the evidence |

## Stack

| Layer | Technology |
| --- | --- |
| API | Node.js 22, Express 5, zod 4 (validation), helmet, cors, express-rate-limit |
| Data | PostgreSQL 16, Prisma 6.19 (client + migrations), h3-js (hex grid) |
| Auth | scrypt passwords, JWT access tokens (jose, HS256), rotating refresh tokens, Google ID tokens, optional cookie session with CSRF protection |
| Mobile | React 19, Vite, Capacitor 8 (Android), Leaflet map |
| Tests | `node:test` + supertest against real PostgreSQL; Vitest + Testing Library for the app |
| Hosting | Fly.io (API), Neon (PostgreSQL), Vercel (download page) |

## Architecture

The API follows **MVC**. Each feature module (`auth`, `runs`, `territory`, `social`, `community`,
`profile`, `stats`, `notifications`, `goals`, `gear`, `challenges`, `seasons`, `system`) has a
**router** (controller: HTTP, validation, status codes), a **service** (model: business rules and
Prisma queries, no `req`/`res`) and zod **schemas**. The Android app is the view and only ever sees
JSON. Shared HTTP concerns live in `server/src/http/`.

```mermaid
flowchart LR
    App([Android app<br/>React + Capacitor]) -- HTTPS JSON --> MW
    subgraph API [Express API]
        MW[helmet → CORS → rate limit → JSON parser → request id + log] --> R[Router<br/>auth · zod validation · per-user limit]
        R --> S[Service<br/>business rules]
        S --> P[Prisma]
        R -. errors .-> EH[Global error handler<br/>error envelope]
        S -. ApiError / Prisma error .-> EH
    end
    P --> DB[(PostgreSQL 16)]
```

The full request lifecycle (every middleware and every early exit) is drawn in
[docs/CODE_PRACTICES.md](docs/CODE_PRACTICES.md#request-lifecycle); the authentication state machine
is in [docs/AUTH.md](docs/AUTH.md#the-life-of-a-session).

Every error, from any layer, has the same shape:

```json
{ "error": { "code": "RUN_FINISHED", "message": "This run is already finished." } }
```

## Local setup

Prerequisites: Node **22.12+**, npm, PostgreSQL **16** (local or Docker), and for the APK a JDK 21
plus the Android SDK (platform 36, build-tools 35.0.0).

```sh
git clone https://github.com/akshwagle/Territory-Running-App.git
cd Territory-Running-App
npm ci --prefix server && npm ci --prefix mobile && npm ci --prefix web
cp server/.env.example server/.env     # then replace every YOUR_/REPLACE_ value
cp mobile/.env.example mobile/.env.local
cp web/.env.example web/.env.local
```

Start PostgreSQL, either with Docker:

```sh
docker compose --env-file server/.env up -d --wait
```

or with the bundled local-cluster helper (`./scripts/local-postgres.sh start`, port 55432).
Then create the databases and fill missing secrets in one step (safe to re-run; it never overwrites
a value that is already set):

```sh
./scripts/setup-local.sh            # add --dry-run to see the plan first
```

Or by hand, from `server/`:

```sh
npm run db:generate
npm run db:migrate                  # prisma migrate deploy — the only way the schema changes
npm run db:seed                     # idempotent: settings, badges, admin, a season, a demo region
npm start                           # API on http://127.0.0.1:4000
```

To reach the API from a phone or emulator, listen on all interfaces:

```sh
HOST=0.0.0.0 PORT=4000 npm start    # prints: API listening at http://0.0.0.0:4000
curl http://127.0.0.1:4000/api/ready
```

The mobile app's API origin is `VITE_API_URL` in `mobile/.env.local` (default
`http://localhost:4000`; on an emulator run `adb reverse tcp:4000 tcp:4000`).
`./scripts/phone-test.sh` does the whole LAN setup for a physical phone.

## Running the tests

The two server suites each need their own **empty** PostgreSQL database
(`DATABASE_URL_TEST`, `DATABASE_URL_API_TEST`); the runners refuse anything else so a test can never
touch development data. Recreate them before each run:

```sh
cd server
node scripts/reset-test-databases.js all
npm test                 # database suite: schema contract, constraints, triggers, concurrency
npm run test:api         # API suite: every route through supertest + unit tests
node scripts/reset-test-databases.js api && npm run e2e:smoke   # end-to-end story

cd ../mobile
npm test                 # Vitest
npm run lint
npm run check            # colour contrast and palette checks
npm run build
```

`node scripts/api-docs.js` regenerates `docs/API.md` and `docs/openapi.yaml`; the API suite fails if
they are out of date or if a route is not documented.

## Building the APK

```sh
cd mobile
npm run apk:debug
# → mobile/android/app/build/outputs/apk/debug/app-debug.apk
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

`mobile/app-version.json` is the single source of `versionName` / `versionCode`. A signed release
build is described in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#6-signing-the-release-apk-owner-steps-nothing-here-creates-a-key-for-you).
Register a build for the download page with
`npm run release:register --prefix server -- --file <apk> --version-name X --version-code N`.

## Deployment (Neon + Fly.io + Vercel)

1. **Database — Neon.** Create a PostgreSQL 16 project. Use the *pooled* connection string for
   `DATABASE_URL` and the *direct* one for `DIRECT_URL`, both with `?sslmode=require`.
2. **API — Fly.io.** `server/fly.toml` runs the Dockerfile on port 4000 with `force_https`, a volume
   for APK storage, and `release_command = "npx prisma migrate deploy"`, so migrations run before each
   new version starts. Set secrets with
   `fly secrets set DATABASE_URL=… DIRECT_URL=… JWT_ACCESS_SECRET=… REFRESH_TOKEN_DERIVATION_SECRET=… CORS_ORIGINS=… WEB_BASE_URL=… SMTP_…=…`,
   plus `NODE_ENV=production HOST=0.0.0.0 TRUST_PROXY=1`, then `fly deploy` from `server/`.
   Point the health check at `/api/ready`.
3. **Download page — Vercel.** Import the repository with root directory `web/`, build command
   `npm run build`, output `dist`, and environment variable `VITE_API_URL=https://<your-fly-app>.fly.dev`.
   Add the Vercel origin to `CORS_ORIGINS` and `WEB_BASE_URL` on Fly.
4. **App.** Build the release APK with `VITE_API_URL` set to the Fly origin
   (`TERRITORY_RELEASE_BUILD=true` refuses a non-HTTPS URL) and register it.

The production checklist (Google OAuth, SMTP, signing, push, backups) is in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Screenshots

Captured from the debug APK installed on an Android emulator (AVD "Medium Phone", API 37).

<img src="docs/screenshots/welcome.png" alt="Welcome screen: Turn your runs into territory" width="270">

To add the map and profile screens: start the API with `HOST=0.0.0.0 npm start`, run
`adb reverse tcp:4000 tcp:4000`, sign in on the emulator, then
`adb exec-out screencap -p > docs/screenshots/map.png` (and `profile.png`) and add them here.

## Project status

Built and tested: accounts (password and Google), run recording with anti-cheat checks, territory
claiming, map, leaderboards, teams, follows, kudos and comments, stats and records, goals, gear,
challenges, seasons, notifications and push, privacy controls, data export and account deletion.
Owner-only steps that cannot be verified from this repository (production Google OAuth, release
signing key, Firebase project, outdoor GPS runs on real phones) are listed in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#9-pre-release-checklist).
