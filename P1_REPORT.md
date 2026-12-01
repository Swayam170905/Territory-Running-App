# P1 Report — FK indexes, 1.0.1 APK, pre-flight

Branch `feat/pre-launch`. Nothing committed, nothing applied to Neon or Fly.

## Task 1 — Foreign-key indexes

**Migration:** `server/prisma/migrations/20261201000000_fk_indexes/migration.sql`
Plain btree, `CREATE INDEX IF NOT EXISTS`, additive only (safe on empty and populated databases).
No `CONCURRENTLY` (Prisma wraps each migration in a transaction).

**Index names (12):**

| Index | Table.column |
| --- | --- |
| `hex_ownership_run_id_idx` | hex_ownership.run_id |
| `run_flags_run_id_idx` | run_flags.run_id |
| `run_flags_reporter_id_idx` | run_flags.reporter_id |
| `run_flags_resolver_id_idx` | run_flags.resolver_id |
| `run_flags_zone_id_idx` | run_flags.zone_id |
| `run_comments_user_id_idx` | run_comments.user_id |
| `season_scores_user_id_idx` | season_scores.user_id |
| `user_badges_badge_id_idx` | user_badges.badge_id |
| `user_blocks_blocked_id_idx` | user_blocks.blocked_id |
| `content_reports_reporter_id_idx` | content_reports.reporter_id |
| `challenges_created_by_idx` | challenges.created_by |
| `auth_tokens_replaced_by_id_idx` | auth_tokens.replaced_by_id |

Names differ slightly from the proposal in `docs/DATABASE.md` (three renamed) so they equal Prisma's default
`<table>_<column>_idx` and `@@index([col])` needs no `map:`.

**Other files changed:** `server/prisma/schema.prisma` (`@@index` entries), `server/db-tests/schema-contract.js`
(12 entries in the exact-match index list), `server/db-tests/database.test.js` (new test asserting all 12 exist as
single-column btree indexes on the right column; migration-count expectations 17 → 18), `docs/DATABASE.md`.

**Test counts** (after `reset-test-databases.js all`):

| Suite | Before | After |
| --- | --- | --- |
| `npm test` (db) | 55 | 56 pass (new index test) |
| `npm run test:api` | 297 | 297 pass |
| `npm run e2e:smoke` | pass | pass (20 checks) |

Note: `curriculum-unit.test.js` "ITEM-12 Google state…" is a pre-existing flake (it replaces the last
character of a signed state with `A`; ~1/64 chance the char is already `A`). It failed once, passed on rerun.
Not touched.

### Owner: apply to Neon (not run by me)

```bash
cd server
export DATABASE_URL='<neon pooled url>'
export DIRECT_URL='<neon direct (non-pooled) url>'
npx prisma migrate status    # expect: 1 migration pending (20261201000000_fk_indexes)
npx prisma migrate deploy
npx prisma migrate status    # expect: Database schema is up to date
```

## Task 2 — Mobile 1.0.1

- `mobile/app-version.json`: `0.4.0 / 6` → `1.0.1 / 7`.
- `mobile/src/auth/api-client.js`: error parsing accepts both `{ error: { code, message } }` and legacy
  `{ error: "msg" }` (string becomes the message, code `SERVER_ERROR`). Test added in `api-client.test.js`;
  the version-header test updated from `'6'` to `'7'`.
- Build: `VITE_API_URL=https://territory-api-aksh.fly.dev npm run build`, `npx cap sync android`,
  `./gradlew assembleRelease` all succeeded.
- **APK:** `mobile/android/app/build/outputs/apk/release/app-release.apk` — **2.6 MB**,
  versionCode 7 / versionName 1.0.1, signed with the release keystore (cert SHA-256 `f579efeb…4c23`).
- APK SHA-256: `8f67f631677f79f2b879175b3b36e2023f586800d2a47b05028e995d37543d3b`

### Owner: upload and register (not run by me)

```bash
cd mobile/android/app/build/outputs/apk/release
fly ssh sftp shell -a territory-api-aksh
#   put app-release.apk /tmp/territory-1.0.1.apk
#   (or: fly ssh sftp put app-release.apk /tmp/territory-1.0.1.apk -a territory-api-aksh)

fly ssh console -a territory-api-aksh -C "node scripts/register-release.js --file /tmp/territory-1.0.1.apk --version-name 1.0.1 --version-code 7"
```

(`npm run release:register -- --file … --version-name 1.0.1 --version-code 7` is equivalent inside the machine.)
Run the Neon migration first, then register.

## Task 3 — Pre-flight

| Command | Result |
| --- | --- |
| `cd mobile && npm test` | 673 pass (61 files) |
| `cd mobile && npm run lint` | clean |
| `cd mobile && npm run check` | contrast OK, palette OK |

One intermediate mobile run showed 1 failure that did not reproduce (three later full runs passed 673/673); it
was run right after the version bump, before I'd confirmed the `'7'` header fix took effect.
