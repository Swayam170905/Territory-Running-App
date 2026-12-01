# Territory Run — website

The public website for Territory Run, a running game where the streets you cover on a GPS-recorded
run become your territory on a hexagon map. The site explains the game, offers the latest Android
APK for download (fetched live from the API, with its SHA-256 checksum), and has a sign-in area that
uses the same accounts as the Android app.

It is a static single-page app: it builds to plain files, and everything dynamic comes from the
Territory Run API (Node.js on Fly.io).

## Stack

| Part | Choice |
| --- | --- |
| UI library | React 19 |
| Build tool / dev server | Vite 8 |
| Styling | Tailwind CSS 4 (via `@tailwindcss/vite`) |
| Animation | motion 12 (desktop only, loaded on demand) |
| Tests | Vitest 5 + Testing Library + jsdom |
| Lint | ESLint 10 (flat config) |
| Hosting | Vercel (static) |

Code layout:

| Folder | Contents |
| --- | --- |
| `src/services/` | Everything that is not UI: the shared HTTP helper (`request.js`), auth, in-memory session, Google sign-in, logger, configuration, location services |
| `src/hooks/` | React hooks that connect services to components (`useAuth`, `useRelease`, …) |
| `src/components/`, `src/App.jsx` | UI |
| `docs/` | [API_CLIENT.md](docs/API_CLIENT.md) (how the site calls the API, error contract) and [AUTH_CLIENT.md](docs/AUTH_CLIENT.md) (sign-in, token storage, Google state) |
| `scripts/` | Bundle-size report run after every build |

## Local setup

Requirements: **Node.js 22.12 or newer** and npm. To sign in or download an APK locally you also
need the API running (see the repository root README); the page itself works without it and shows
a "could not reach the server" message.

```sh
cd web
npm ci
cp .env.example .env.local     # then edit if your API is not on http://localhost:4000
npm run dev                    # http://127.0.0.1:5173
```

Environment variables (all optional, all **public**: they are compiled into the JavaScript bundle,
so never put a secret in them — the build refuses names containing SECRET, PASSWORD, PRIVATE, TOKEN
or DATABASE):

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:4000` | API origin (scheme + host + port, no path). The API's `CORS_ORIGINS` must include the site's origin (`http://127.0.0.1:5173` locally). |
| `VITE_GOOGLE_CLIENT_ID` | empty (Google sign-in disabled) | Google OAuth web client ID; must match the API's `GOOGLE_WEB_CLIENT_ID`. |
| `VITE_GOOGLE_MAPS_API_KEY` | empty (fallback map) | Browser key for the dashboard map; restrict it to the site's referrers in Google Cloud. |

## Run the tests

```sh
npm test          # Vitest, single run (no network: fetch is stubbed)
npm run lint      # ESLint
```

The tests cover the request helper (errors, 401 refresh, 429, timeouts), Google state checks,
in-memory sessions, the release download states, and code-quality rules for the service layer
(JSDoc on every export, no `console`, no direct `fetch`, no tokens in Web Storage).

## Build

```sh
npm run build     # → dist/
npm run preview   # serve dist/ on http://127.0.0.1:4173
```

`npm run build` runs `vite build` and then prints the gzip size of every emitted file. The build
fails if `VITE_API_URL` is not a plain HTTP(S) origin or `VITE_GOOGLE_CLIENT_ID` is malformed; the
size report states the budgets: 90 kB gzip for the JavaScript a phone downloads, 15 kB for CSS.

## Deploy to Vercel

1. Import the repository in Vercel and set **Root Directory** to `web`.
2. Framework preset **Vite**; build command `npm run build`; output directory `dist`.
3. Add `VITE_API_URL=https://<your-fly-app>.fly.dev` (and optionally `VITE_GOOGLE_CLIENT_ID`) for
   Production. Variables are read at build time, so redeploy after changing them.
4. On the API, add the Vercel URL to `CORS_ORIGINS` and `WEB_BASE_URL`
   (`fly secrets set …`). For Google sign-in, add the Vercel URL as an authorised redirect URI.

Third-party font licences are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
