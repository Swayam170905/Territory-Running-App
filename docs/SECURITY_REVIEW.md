# Security review (pre-deploy)

Date: 2026-11-27. Branch: `feat/pre-launch`. Scope: `server/src`, `mobile/src`, Android manifests, config, `npm audit`. No schema changes. `web/` not touched. Changes are uncommitted.

Method: manual read of every server route and service, the mobile auth/storage/API client and Android manifests, a secrets grep, and `npm audit`. Not verified: on-device behaviour, production Google OAuth, hosting, SMTP, a live proxy setup. Not run: `server npm test` (DB suite), mobile tests (no mobile code changed).

Tests: `npm run test:api` passes 167/167 with the fixes below. I did not run the two new regression assertions against the unfixed code, so their red state is unconfirmed. To run the API suite I dropped and recreated `territory_api_test` (the disposable API test database, distinct from `territory`), as AGENTS.md prescribes.

## Summary

| # | Severity | Status | Finding |
| - | - | - | - |
| 1 | High | Fixed | Uppercase UUIDs bypass self-target checks (self-follow, captain self-removal) |
| 2 | High | Fixed | Refresh rate limit keyed by IP: users sharing an IP lock each other out |
| 3 | High | Open (deploy) | `TRUST_PROXY` defaults to 0: behind a proxy every user shares one rate-limit bucket |
| 4 | High | Open | Anti-cheat: average-speed check only, client-reported mock flag, 8.5 m/s ceiling |
| 5 | Medium | Open | Auth IP backstop (50 per 15 min) is low for campus NAT |
| 6 | Medium | Open | No API sets `home_hex`, so home-adjacent hiding never applies to real users |
| 7 | Medium | Open | "Followers only" profiles can be followed by anyone without approval |
| 8 | Medium | Open | Per-email login/forgot limits allow targeted lockout |
| 9 | Medium | Open | `territoryrun://` custom-scheme links carry reset/verify tokens |
| 10 | Medium | Open | `npm audit`: server 3 high (Prisma CLI chain), mobile 3 moderate (ESLint chain) |
| 11 | Low | Open | Team join/leave notifications name PRIVATE users |
| 12 | Low | Open | Removed team members can rejoin with the same invite code |
| 13 | Low | Open | Run JSON blob is rewritten in full on every point batch |
| 14 | Low | Open | `X-App-Version-Code` is self-asserted |

## Findings

### 1. High, fixed: uppercase UUID bypasses self-target checks
`server/src/community/routes.js` validated `:id` with `z.uuid()` and no lowercasing. The service compares `id === user.id` as strings, so an uppercase copy of your own ID skipped the check:
- `PUT /users/:id/follow` passed the "cannot follow yourself" guard. The DB `follows_no_self_follow_check` would reject the insert, which most likely surfaces as a 500 instead of 400 (not verified).
- `DELETE /teams/me/members/:id` let a captain remove themselves, leaving a team with no captain (nobody can then remove members).

Fix: `idParams` now lowercases the UUID, as the stats, notification and run routes already do. Tests added to `api-tests/community-cases.js` (COMM-03, COMM-04).

### 2. High, fixed: refresh limiter keyed by IP
`/auth/refresh` and `/auth/logout` carry no email, so `limit()` keyed them by IP at 10 per 15 min. Access tokens last 15 min, so about 10 users on one campus Wi-Fi (or behind one proxy) would hit 429 on routine renewal. The client keeps the session on 429, but the user is then stuck with an expired access token.

Fix: key by SHA-256 of the refresh token (`server/src/auth/routes.js`). Tokens are 256-bit random, so this does not weaken brute-force protection, and the router-level IP limiter still applies. Test added in `api-tests/auth-cases.js`.

### 3. High, open (deploy checklist): proxy trust
`config.trustProxy` defaults to 0. Behind a reverse proxy (Render, Fly, Nginx), `req.ip` is the proxy, so the global limiter (100 per minute), the auth IP backstop and `ipHash` all collapse onto one address. Set `TRUST_PROXY` to the real proxy count in production (documented in `.env.example` but not enforced). Consider a startup warning when `NODE_ENV=production` and `TRUST_PROXY=0`.

### 4. High, open: anti-cheat gaps
Checked in `runs/math.js`, `territory/claim.js` and `territory/cells.js`.
- Validation is average speed over the whole run (`distance / duration`) plus an outlier count. Outliers are only jumps over 100 m at over 8.5 m/s. Moves under 100 m per sample have no speed limit, so fast driving mixed with idle time can average below 8.5 m/s and be marked VALID.
- `isMock`, `emulator`, `mockAppSelected` and the signing hash are client-reported. A modified client or a replayed stream can set them to false. There is no Play Integrity or server-side attestation.
- 8.5 m/s (30 km/h) is cycling speed. Human running tops out near 6 m/s sustained. `max_speed_mps` is a `game_settings` row, so lowering it needs no code change.
- A fabricated run is still bounded by real elapsed time (`startedAt` within 5 min of creation, timestamps not in the future) and by the average-speed cap.

Suggested fixes: a rolling-window speed check (for example over 10 to 30 s) in `evaluateRun`, a lower default `max_speed_mps` (about 6.5), and an `emulator` or `debugger` flag as a review reason. I did not change this: it alters validation of real runs and needs product sign-off.

### 5. Medium, open: auth IP backstop
`authIpRateLimitMax` is a fixed 50 per 15 min across all `/api/auth/*` routes per IP. Logins plus the first refresh of more than 50 users on one NAT in 15 min will 429. Raise it (it is hard-coded in `config.js`) or make it an env setting before a campus launch.

### 6. Medium, open: home-adjacent hiding is not reachable
`territory/service.js` hides hexes within `hide_radius_m` (default 200 m) of `user_privacy_settings.home_hex` from everyone else. `grep` shows nothing in `server/src` ever writes `home_hex`; the only readers are the map and the export. Real users therefore have no hidden zone, and their runs near home appear on the map for others (named if the profile is PUBLIC). Needs an endpoint or a client flow to set it (no schema change needed, so this is feature work). Until then, do not advertise the feature.

### 7. Medium, open: followers-only is self-service
`community/service.js` `target()` allows following any non-PRIVATE account. A FOLLOWERS profile therefore shows its name, feed runs and profile to anyone who taps follow. Likely intended as "visible to people who follow you", but there is no approval. Either document it or add follow requests (needs schema, so owner decision).

### 8. Medium, open: targeted lockout
Login (10 per 15 min) and password-forgot (5 per 15 min) are keyed by target email, and failed and successful attempts both count. Anyone can lock a known victim out of login for 15 min, or burn their reset quota. Common trade-off. Mitigation if wanted: count only failures, or key on email plus IP.

### 9. Medium, open: custom URL scheme
`AndroidManifest.xml` registers `territoryrun://verify` and `territoryrun://reset`. Another installed app can register the same scheme and receive reset tokens. The token is single-use and expires in 30 min, but a captured reset link allows account takeover. Move to verified HTTPS App Links (`assetlinks.json`) once hosting exists; the manifest already notes this.

### 10. Medium, open: `npm audit`
- Server (`npm audit --omit=dev`): 3 high. `prisma` (devDependency CLI) to `@prisma/config` to `effect` (ReDoS in `Schema.TemplateLiteral`). It is build/migrate tooling and not on a request path. `npm audit fix --force` proposes Prisma 6.12.0, a breaking downgrade; not applied. Re-check when Prisma 6 ships a fixed `effect`.
- Mobile: 0 production vulnerabilities. Dev only: 3 moderate (ESLint to `@eslint/config-array` to `minimatch` DoS). Not applied.

### 11. Low, open: names in team notifications
`joinTeam` / `leaveTeam` notify the captain with `user.displayName` even when that member is PRIVATE, while the team list masks them as "Runner". Use "A runner" when the member's profile is PRIVATE (as `follow` does).

### 12. Low, open: invite code reuse
`removeMember` deletes the row but the invite code is permanent and visible to every member, so a removed member can rejoin. Rotate the code on removal or make it captain-only (needs a write to `teams.invite_code`, which is an existing column).

### 13. Low, open: write amplification
`runs/service.js` stores `pointMeta`, `batches`, `events` and `segments` in `run_signals` JSON and rewrites the whole value for every batch. A run at the 100,000-point cap makes each write several MB. Bounded by `RUN_WRITE_LIMIT` (1200 per 15 min per user), but still a cheap resource drain for one account.

### 14. Low, open: version gate
`x-app-version-code` / `device.versionCode` are client-supplied, so `MIN_APP_VERSION` is a courtesy, not a control.

## Checked and found sound

- **Refresh rotation:** hashed tokens (SHA-256) at rest; HMAC-derived successors; one 10 s grace replay persisted (`graceReplayedAt`); reuse outside grace revokes the whole family; user row lock serialises concurrent refreshes; password reset and change revoke other sessions; deleted or suspended accounts revoke the family. Access tokens: HS256 only, strict claim set, 15 min, session checked in the DB on every request.
- **Authorization:** every runs, stats, notification, export and session route filters by `req.authUser.id` (`owned()`, `findFirst({id, userId})`). Cross-user reads return 404. Admin is limited to `/admin/users/:id/name-history` with a role check. Team and follow mutations are scoped to the caller's team.
- **Privacy:** `canView` is used on profile, map, leaderboards, feed, search and relations. PRIVATE owners appear as "Runner" with null ID. `HEX_LOST` says "captured by another runner" and never names the capturer (also in the data export, where previous owners are "You"/"Runner"). The claim summary returns counts only. Feed and leaderboard honour `appear_on_leaderboards` and visibility. Route polylines are not in any social endpoint.
- **Input validation:** strict zod schemas with body limits (4 to 512 KB), no mass assignment, parameterised SQL (`$queryRaw` tagged templates, `Prisma.join`), cursor and LIKE escaping, map box span limit.
- **Other:** CORS explicit origins, production rejects `http:` origins; helmet; error handler never leaks messages or stacks; logs hold route labels and error class names only; export files AES-256-GCM with per-export key; `/downloads` is regex plus realpath confined. No secrets in git (`.env` ignored, examples are placeholders, no keystores). Android: `allowBackup=false`, cleartext only in the debug manifest, release builds require an HTTPS API URL (`vite.config.js`), tokens in encrypted secure storage (web preview keeps them in memory), no `innerHTML`/`eval`, FileProvider not exported, only INTERNET plus location and activity permissions.
- **Not a finding, by design:** any signed-in user can read the territory map for any area up to 0.1 degrees across (names only for PUBLIC owners).
