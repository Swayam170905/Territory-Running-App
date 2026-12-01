# Deployment guide

Target: a managed Node host (Render, Railway, Fly.io, a VPS with Docker, etc.) plus a managed
PostgreSQL 16 database. The phone app talks to the API over **HTTPS only**. Cleartext HTTP exists
only in debug Android builds (`android/app/src/debug`); the release manifest sets
`usesCleartextTraffic="false"`.

Placeholders below look like `YOUR_...`. Never commit real values; `.env*` files are gitignored.

## 1. Database (managed PostgreSQL 16)
1. Create a PostgreSQL 16 instance and a database/user for the app. Enable automatic backups.
2. Build the connection string. Most providers require TLS: append `?sslmode=require`.
3. Use the same string for `DATABASE_URL` and `DIRECT_URL` (use the provider's *direct*, non-pooled
   endpoint for `DIRECT_URL` if it offers a pooler).
4. Apply migrations from your machine or the release step: `cd server && npx prisma migrate deploy`.
   Never use `db push`. Seed once (`ADMIN_EMAIL`, `ADMIN_PASSWORD` set): `npm run db:seed`.

## 2. API on a managed Node host
Either run the container (`server/Dockerfile`; see `docker-compose.production.example.yml`) or use
the host's Node 22 runtime with build command `cd server && npm ci --omit=dev && npx prisma generate`
and start command `cd server && npm start`.

Required environment variables (see `server/.env.example`, placeholders only):

| Variable | Production value |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` / `PORT` | `0.0.0.0` / the port the host expects |
| `DATABASE_URL`, `DIRECT_URL` | managed PostgreSQL URLs |
| `JWT_ACCESS_SECRET`, `REFRESH_TOKEN_DERIVATION_SECRET` | two different random strings, 32+ bytes (`openssl rand -base64 48`) |
| `CORS_ORIGINS` | exact HTTPS origins: your website, `https://localhost`, `capacitor://localhost` (no `http:` in production) |
| `WEB_BASE_URL` | the website origin, HTTPS |
| `MAIL_TRANSPORT=smtp`, `SMTP_*` | real transactional mail account (verification and reset emails) |
| `GOOGLE_WEB_CLIENT_ID` | see section 4 |
| `TRUST_PROXY` | **Required in production** (startup fails if unset). Number of reverse proxies in front of the API: `1` behind one load balancer (Render, Railway, Fly, Caddy, nginx), `0` only when clients connect directly. A wrong `0` behind a proxy puts every user in one rate-limit bucket |
| `MIN_APP_VERSION` | lowest accepted `versionCode` (default `6`) |

Optional variables and safe defaults (all validated at startup):

| Variable | Default | Meaning |
| --- | --- | --- |
| `API_RATE_LIMIT_MAX` / `API_RATE_LIMIT_WINDOW_MS` | `100` / `60000` | general API limit per client IP per window |
| `RUN_WRITE_LIMIT` | `1200` | run writes per account per 15 min |
| `PROFILE_WRITE_LIMIT`, `EXPORT_REQUEST_LIMIT` | `30`, `3` | profile writes / data-export requests |
| `KUDOS_WRITE_LIMIT`, `COMMENT_WRITE_LIMIT`, `REPORT_WRITE_LIMIT` | `120`, `30`, `10` | per account per 15 minutes: kudos give/remove, comment create/delete, content reports |
| `FEATURE_READ_LIMIT` | `300` | per account per 15 min: `GET /territory/live-losses` (the Run screen polls every 30 s), `GET /teams/me/territory`, `GET /me/seasons*` |
| `ROUTE_PLAN_LIMIT` | `60` | per account per 15 min: `POST /territory/route-plan` previews |
| `POINT_RETENTION_DAYS` | `365` | raw GPS points kept before purge |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | grace period on SIGTERM (1000-120000) |
| `REQUIRE_VERIFIED_EMAIL_FOR_RUNS` | `true` in production | `true` or `false` |
| `LOCATION_CONSENT_VERSION`, `TERMS_VERSION`, `PRIVACY_POLICY_VERSION` | dated defaults | bump when the legal text changes |
| `SMTP_PORT` | `587` | STARTTLS; `465` uses implicit TLS |
| `ALLOW_LOOPBACK_HOST` | unset | `true` to bind 127.0.0.1 behind a local proxy |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | none | seed script only, not read by the running API |
| `SESSION_SECRET` | derived from `REFRESH_TOKEN_DERIVATION_SECRET` | signs browser session cookies and CSRF tokens; if set, 32+ bytes and different from the other secrets |

The server refuses to start on weak or missing secrets, `http:` CORS origins, loopback `HOST`, or
non-SMTP mail in production. Startup errors name the variable, never its value.

Probes: `GET /api/live` (process up), `GET /api/ready` (database reachable, 503 while shutting
down), `GET /api/health` (legacy, database status). Point the platform health check at `/api/ready`.
On SIGTERM the server stops accepting work, finishes in-flight requests (up to
`SHUTDOWN_TIMEOUT_MS`), drains background jobs and closes the database. Retention jobs (run-point
purge, export cleanup, mail jobs) start with the process, are idempotent and row-locked, and do not
overlap themselves, so running two instances is safe.

APK downloads are served from `server/storage/apk`; mount a persistent volume there, or host the file
on object storage and register that URL. Register a release:
`cd server && npm run release:register -- --file <apk> --version-name X --version-code N`.

### Campus networks and the auth IP limit
Login/register/reset are limited per account (10 per 15 min) and per client IP (50 per 15 min, fixed
in code). A campus or hostel network often puts hundreds of students behind one NAT address, so
launch events can hit the IP limit and show "Too many requests" to many people at once. Mitigations:
set `TRUST_PROXY` correctly (otherwise the limit is shared by everyone), ask students to stay signed
in (refresh tokens avoid repeated logins), and raise `AUTH_LIMITS.PER_IP` in `server/src/config.js`
if a venue needs it. The limiter is per process; with several instances the effective limit multiplies.

## 3. HTTPS
Terminate TLS at the platform or a reverse proxy (Caddy, nginx, cloud load balancer) with a valid
certificate (Let's Encrypt is fine). Redirect HTTP to HTTPS. Verify with
`curl -fsS https://YOUR_API_ORIGIN/api/ready`. Android release builds will not connect to plain HTTP.

Verification and reset emails currently open the app through the custom schemes
`territoryrun://verify` and `territoryrun://reset`, which another installed app could claim. Once the
site is on HTTPS, switch to verified Android App Links: host `https://YOUR_WEBSITE_ORIGIN/.well-known/assetlinks.json`
(package `com.territoryrunning.app`, release SHA-256 fingerprint), add `android:autoVerify="true"`
https intent filters, and point the email links at `WEB_BASE_URL`. This is an owner step before a public launch.

## 4. Google sign-in (OAuth consent screen)
1. Google Cloud Console: create or choose a project.
2. *APIs & Services > OAuth consent screen*: user type External, app name, support email, developer
   contact, links to your privacy policy and terms (HTTPS URLs on your site). Scopes: `openid`,
   `email`, `profile` only. Add yourself as test user while in Testing; click *Publish app* to let
   everyone sign in (needs the privacy policy URL; basic scopes need no verification review).
3. *Credentials > Create credentials > OAuth client ID*: type **Web application**. Authorised
   JavaScript origins: your website origin. No redirect URI is needed for the native ID-token flow;
   if you add web sign-in, register `https://YOUR_WEBSITE_ORIGIN/` as a redirect URI.
4. Create a second client of type **Android** with package `com.territoryrunning.app` and the SHA-1
   of your **release** keystore (section 6; get it with `keytool -list -v -keystore YOUR.jks`). Add
   the debug SHA-1 as a separate Android client if you still test debug builds.
5. Set the Web client ID in `GOOGLE_WEB_CLIENT_ID` (server) and `VITE_GOOGLE_WEB_CLIENT_ID` (mobile build).

## 5. Pointing the clients at production
- Website (`web/`): build with `VITE_API_URL=https://YOUR_API_ORIGIN npm run build`; deploy `web/dist`
  to static hosting (HTTPS). Add that origin to `CORS_ORIGINS` and `WEB_BASE_URL`.
- Mobile: put these in `mobile/.env.production.local` (gitignored) or the shell:
  `VITE_API_URL=https://YOUR_API_ORIGIN`, `VITE_GOOGLE_WEB_CLIENT_ID=...`,
  `VITE_DOWNLOAD_URL=https://YOUR_WEBSITE_ORIGIN/#download`.
  Build with `TERRITORY_RELEASE_BUILD=true`, which makes the build fail unless the API URL is public HTTPS.

## Map tiles (before public launch)
The default tile source is `tile.openstreetmap.org`, whose usage policy forbids heavy or app-scale use. It is fine for development only. Before launch set, in the release build environment (never in git):
`VITE_TILE_URL=https://PROVIDER/.../{z}/{x}/{y}.png` (https, with `{z}`, `{x}`, `{y}`; invalid values fall back to OSM) and `VITE_TILE_ATTRIBUTION=Provider name` (plain text). The OpenStreetMap credit is always shown next to it.
Options (free-tier limits were NOT verified here; check each provider's own pricing page and terms before choosing):
- Self-hosted (OpenMapTiles/Protomaps behind your CDN): no per-request fees, full control, you run and update it. Best long-term.
- MapTiler: hosted, free tier exists with a monthly request cap and, usually, non-commercial limits. Needs an API key in the URL, which ships inside the app: restrict the key by origin/app and treat it as public.
- Stadia Maps: hosted, free tier exists but may be limited to non-commercial use. Check the terms; auth is by domain or key.
Exact free-tier limits were not verified (no web access overnight): check each provider's own pricing and terms pages before choosing.
If tiles fail the map shows "Map tiles unavailable, your territory still shows." Tiles use a wider in-memory buffer (`keepBuffer`), and the provider's HTTP cache headers handle the rest.

## 6. Signing the release APK (owner steps; nothing here creates a key for you)
Keep the keystore and passwords out of git and back them up: losing the key means users cannot update.
```
# one time, on your machine (you choose passwords; store them in a password manager)
keytool -genkeypair -v -keystore ~/territory-release.jks -alias territory -keyalg RSA -keysize 2048 -validity 10000

# each release: bump mobile/app-version.json (versionName/versionCode), then
cd mobile
export TERRITORY_RELEASE_BUILD=true VITE_API_URL=https://YOUR_API_ORIGIN VITE_GOOGLE_WEB_CLIENT_ID=... VITE_DOWNLOAD_URL=...
npm ci && npm run build && npx cap sync android
cd android && ./gradlew assembleRelease          # produces an unsigned APK
BT=$ANDROID_HOME/build-tools/35.0.0
$BT/zipalign -p -f 4 app/build/outputs/apk/release/app-release-unsigned.apk /tmp/app-aligned.apk
$BT/apksigner sign --ks ~/territory-release.jks --out /tmp/territory-0.0.0.apk /tmp/app-aligned.apk
$BT/apksigner verify --verbose /tmp/territory-0.0.0.apk
cd ../../server && npm run release:register -- --file /tmp/territory-0.0.0.apk --version-name X --version-code N
```
Never commit the APK or keystore. Use the same keystore for every release.

## 7. Push notifications (FCM)
Built and **off by default**. Without the steps below the API logs one line at startup
(`Push notifications are off: FCM credentials are not configured.`), sends nothing, and the app and APK build
and run normally (the Settings > Notifications screen then says push is not available in this build; in-app
notifications keep working). The app decides at build time: `vite.config.js` sets `__PUSH_CONFIGURED__` only when
`mobile/android/app/google-services.json` exists (`npm run apk:debug` prints which), and without it the app hides the
push explainer, the push switch and quiet hours, and never calls `PushNotifications.register()`. As a native backstop,
`MainActivity` replaces the stock push plugin with `PushUnavailablePlugin` (same JS name, rejects `register()` with
`UNAVAILABLE`) whenever the build has no Firebase config, because the stock plugin's register() crashes the app then.
The explainer appears once, after the first finished run, only while Android would still prompt; "Not now" and close
keep it away for 180 days. Owner steps, in order:
1. Firebase console: create a project; add an Android app with package `com.territoryrunning.app` (add the release SHA-1 and the debug SHA-1 you test with).
2. Download `google-services.json` into `mobile/android/app/` (gitignored; never commit it). The Gradle build applies the Google services plugin only when this file exists, so rebuild the APK after adding it (`npm run build && npx cap sync android` in `mobile/`, then Gradle).
3. Project settings > Service accounts > generate a new private key (JSON). The account needs the *Firebase Cloud Messaging API (V1)* permission (the default Firebase admin SDK account has it).
4. Give the API the key as a secret, never in git: `FCM_SERVICE_ACCOUNT_FILE=/run/secrets/fcm.json` (path to the file) or, on hosts without files, `FCM_SERVICE_ACCOUNT_JSON` (the file content). Optional `FCM_PROJECT_ID` overrides `project_id` from the key. Restart the API; the startup line now says FCM is configured. A malformed key stops the start with a message that never prints the key.
5. Verify on a real phone: sign in, finish a run, accept the notification explainer, then have another account give kudos while the app is in the background.
Behaviour to know: the server sends through `fcm.googleapis.com` (HTTP v1, OAuth token signed with the service-account key, cached); tokens Google reports as unregistered are deleted; at most 5 devices per account and 30 pushes per account per hour; quiet hours (per user, with the phone's UTC offset) drop the push but keep the in-app notification; repeated kudos on one run within an hour collapse into one notification and one push; PRIVATE runners are never named in text or payload. Push content: title and short body plus `data` (`type`, `notificationId`, `targetKind`, `targetId`); nothing else.

## 8. Operations
- Logs are one JSON line per request (`level, time, requestId, method, route, status, durationMs`);
  unexpected errors log only the error class, error code and request id (see docs/CODE_PRACTICES.md#logging). No URLs, bodies, tokens or emails are
  logged. Clients receive the request id in the `X-Request-Id` header for support.
- Rate limits: API per IP (`API_RATE_LIMIT_*`), auth per IP and account, run writes per account
  (`RUN_WRITE_LIMIT`), profile writes (`PROFILE_WRITE_LIMIT`), exports (`EXPORT_REQUEST_LIMIT`).
  Limits are held in memory per instance; use a shared store if you scale beyond a few instances.
- Back up the database daily and test a restore. Rotate secrets by redeploying (rotating the JWT
  secret signs everyone out).

## 9. Pre-release checklist
- [ ] Managed PostgreSQL 16 with backups; `prisma migrate deploy` ran; admin seeded; seed password changed
- [ ] All env vars set; no placeholder values; `NODE_ENV=production`; server starts cleanly
- [ ] HTTPS valid on API and website; `/api/ready` returns 200 through the public URL
- [ ] `CORS_ORIGINS` lists only HTTPS origins plus `https://localhost` and `capacitor://localhost`
- [ ] SMTP works (register a test account, receive verification email)
- [ ] Google consent screen published, Web + release Android clients created, IDs set
- [ ] Privacy policy and terms published; `*_VERSION` env values match the live text
- [ ] Release APK built with `TERRITORY_RELEASE_BUILD=true`, signed with your keystore, `apksigner verify` passes
- [ ] APK registered (`release:register`), checksum shown on the download page, download works over HTTPS
- [ ] `MIN_APP_VERSION` set correctly for the build being shipped
- [ ] On a real phone: sign up, record a short run, finish, see territory, delete the test account
- [ ] Keystore and passwords backed up offline; nothing secret in git (`git status`, `git log -p | grep -i secret`)
