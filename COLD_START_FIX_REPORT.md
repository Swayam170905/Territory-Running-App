# Cold-start fix report — mobile 1.0.2 (versionCode 8)

Branch `feat/pre-launch`. Nothing committed. No changes to `server/`, `web/` or the schema.

## Files changed
- `mobile/src/auth/api-client.js`
  - `REQUEST_TIMEOUT_MS = 45000` (was 15000 inline). One deadline covers all attempts and backoff waits.
  - `MAX_RETRIES = 2` (3 attempts total), `RETRY_DELAYS_MS = [0, 1000, 3000]`, `JITTER_MS = {min:100, max:300}`.
  - Retries only network errors (fetch rejected, not aborted) and 502/503/504. Never 4xx or 500. A timeout or caller abort is never retried.
  - Each retry waits its delay plus 100-300 ms jitter from `crypto.getRandomValues` (`jitterMs()`). The wait aborts with the deadline.
  - The 401 refresh-and-replay logic is unchanged and sits on top of this.
- `mobile/src/auth/api-client.test.js`: 16 new tests, and the version-header test now expects `'8'`.
- `mobile/app-version.json`: 1.0.1/7 → **1.0.2/8**.

## Tests
| Command | Result |
| --- | --- |
| `cd mobile && npm test` | 689 pass (61 files), up from 673 |
| `npm run lint` | clean |
| `npm run check` | palette OK, contrast OK |

New tests cover: 503→200 after 1 retry; 502 and 504 retried; 3 network errors → 3 attempts; persistent 503 → 3 attempts;
400/404/409/429/500 not retried; 10 s cold start succeeds under 45 s; retries share the 45 s deadline; timeout not
retried; retry gaps are 1000/3000 ms plus 100-300 ms; jitter range and `getRandomValues` use.

## APK
`mobile/android/app/build/outputs/apk/release/app-release.apk`, 2.7 MB, versionCode 8 / versionName 1.0.2 (confirmed with aapt).

**SHA-256: `84d831414449163be2b64eab13a6c41c49881ae8e3d5bf81f78e179ea1dfbc3a`**

## Owner: upload and register (not run by me)
```bash
cd mobile/android/app/build/outputs/apk/release
fly ssh sftp shell -a territory-api-aksh
#   put app-release.apk /tmp/territory-1.0.2.apk
fly ssh console -a territory-api-aksh -C "node scripts/register-release.js --file /tmp/territory-1.0.2.apk --version-name 1.0.2 --version-code 8"
```

## Caveat
Retrying a POST after a network error can repeat a request the server already processed, if only the response was lost.
That follows the brief. If any write endpoint is not idempotent, consider `Idempotency-Key` support later.
