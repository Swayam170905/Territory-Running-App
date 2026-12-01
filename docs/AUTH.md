# Authentication and sessions

This document explains how Territory Run signs people in, keeps them signed in, and signs them out.
All code lives in `server/src/auth/`. Every behaviour described here has a test in
`server/api-tests/` (the test ids are given in brackets).

## Overview

| Concern | Choice | Where |
| --- | --- | --- |
| Password hashing | scrypt (N = 2^15, r = 8, p = 3, 16-byte salt, 32-byte key) | `passwords.js` |
| Access token | JWT, HS256, 15 minutes, claims `sub` (user) and `sid` (session family) | `tokens.js` |
| Refresh token | 32 random bytes, stored only as SHA-256, 30 days, rotated on every use | `tokens.js`, `service.js` |
| Session | A *refresh-token family*: every rotation stays in one family; revoking the family ends the session | `session-core.js` |
| Browser session (optional) | Signed `HttpOnly; Secure; SameSite=Lax` cookie holding the refresh token, plus CSRF defence | `cookies.js`, `csrf.js` |
| Email verification | Single-use 32-byte token, 24 hours | `actions.js` |
| Password reset | Single-use 32-byte token, 30 minutes | `actions.js` |
| Google sign-in | Native ID-token flow, verified with `google-auth-library`; optional signed `state` nonce | `google.js`, `google-service.js` |
| Rate limits | 10 attempts per account and 50 per IP per 15 minutes; 5 email actions per 15 minutes | `routes.js`, `config.js` |

## The life of a session

```mermaid
stateDiagram-v2
    [*] --> Anonymous
    Anonymous --> SignedInUnverified: POST /api/auth/register (201)
    Anonymous --> SignedIn: POST /api/auth/login or /session (200/201)
    Anonymous --> SignedIn: POST /api/auth/google (verified Google email)

    SignedInUnverified --> SignedInUnverified: POST /verify-email/request (202, email sent)
    SignedInUnverified --> SignedIn: POST /verify-email/confirm (token ≤ 24 h, single use)

    state SignedIn {
        [*] --> AccessValid
        AccessValid --> AccessExpired: 15 minutes pass
        AccessExpired --> AccessValid: POST /refresh (rotate: old token used, new token in same family)
        AccessValid --> AccessValid: POST /refresh
    }

    SignedIn --> Revoked: POST /logout or DELETE /session (whole family revoked)
    SignedIn --> Revoked: DELETE /sessions/:id from another device
    SignedIn --> Revoked: old refresh token replayed after the 10 s grace (reuse detected)
    SignedIn --> Revoked: password reset (all families) / password change (all other families)
    SignedIn --> Revoked: account deleted or suspended
    Revoked --> Anonymous: client discards tokens / cookies cleared
    Anonymous --> Anonymous: POST /password/forgot (always 202) → POST /password/reset (token ≤ 30 min)
```

Unverified accounts can sign in and use the app; in production (`REQUIRE_VERIFIED_EMAIL_FOR_RUNS=true`)
recording a run needs a verified address (`403 EMAIL_VERIFICATION_REQUIRED`).

## Passwords

- **Policy:** 10–128 characters (counted as Unicode code points), not on a short denylist of common
  passwords. No composition rules, following NIST SP 800-63B.
- **Hashing:** `scrypt$32768$8$3$<salt>$<key>` with Node's built-in `crypto.scrypt`. The parameters are
  one of OWASP's recommended scrypt settings. Hashing runs off the event loop (libuv thread pool).
- **Legacy hashes:** accounts created before scrypt have bcrypt (cost 12) hashes. They are verified
  with bcrypt once and **re-hashed with scrypt on the next successful login** [AUTH tests].
  Legacy passwords longer than 72 bytes are refused because bcrypt silently truncates them.
- **Unknown accounts cost the same:** when no account exists, `verifyPassword` still derives a scrypt
  key against a dummy salt, so response time does not reveal whether an email is registered.
- **Generic errors:** wrong password, unknown email and a registration conflict all answer
  `401 AUTH_FAILED` with the same message, *"Cannot register or sign in with these details."*
  The specific reason (`password_mismatch`, `identity_not_found`, `registration_conflict`) is written
  only to the server log, with the request id, never the email.

## Access and refresh tokens

- `POST /api/auth/login` returns `{ accessToken, refreshToken, expiresIn: 900, user }`.
- The **access token** is an HS256 JWT signed with `JWT_ACCESS_SECRET`. Verification accepts only HS256,
  requires exactly the claims `sub`, `sid`, `iat`, `exp`, and an exact 15-minute lifetime. The
  `requireAuth` middleware then loads the user and checks that the session family (`sid`) is still
  active, so a revoked session stops working immediately, not after 15 minutes.
- The **refresh token** is a random 32-byte value. The database stores only its SHA-256
  (`auth_tokens.token_hash`); the raw value never touches disk or logs.
- **Rotation:** every `POST /api/auth/refresh` marks the presented token used and issues a successor
  in the same family (`family_id`). The successor's value is an HMAC of the parent token and the
  successor id under `REFRESH_TOKEN_DERIVATION_SECRET`. This lets the server answer one retried
  refresh (lost response on a flaky mobile network) **within 10 seconds** with the same successor.
- **Reuse detection:** presenting an already-used token after the grace window, or a second replay,
  revokes the entire family. Both the attacker and the victim are signed out and must sign in again.

## Logout and session management

| Action | Effect |
| --- | --- |
| `POST /api/auth/logout` `{ refreshToken }` | Revokes that token's whole family. Always `204`, even for unknown tokens (idempotent, no oracle). |
| `DELETE /api/auth/session` (cookie) | Same, for the cookie session, and clears both cookies. |
| `GET /api/auth/sessions` | Lists the user's active families with a coarse device label ("Android / Chrome"), never the raw user agent or IP. |
| `DELETE /api/auth/sessions/:id` | Revokes another of the user's sessions. Another user's id is `404`. |
| `POST /api/auth/password/change` | Requires the current password; revokes **every other** family and keeps the current one. |
| `POST /api/auth/password/reset` | Revokes **every** family of the account. |

## Email verification and password reset

- Tokens are 32 random bytes, stored as SHA-256 in `auth_tokens` with `kind` `EMAIL_VERIFY` or
  `PASSWORD_RESET`, an `expires_at`, and `used_at`. Confirming marks the token used inside the same
  transaction that applies the change, so a token works once.
- Lifetimes: **24 hours** for verification, **30 minutes** for password reset.
- Requesting a new token invalidates older unused tokens of the same kind; a successful reset or
  verification invalidates every outstanding email token of the account.
- `POST /api/auth/password/forgot` always answers **`202`** after a fixed minimum delay (250 ms),
  whether or not the email exists, and the email is sent by a background job queued when the response
  finishes,
  so neither the status nor the timing reveals registered addresses.
- Mail goes through SMTP in production; in development it is written to `server/.local/outbox`.
  Mail failures are logged as `{ event: "mail_failure", reason, requestId }` only.

## Google sign-in

The app uses Google's **ID-token flow**: the Android app obtains an ID token from Google Sign-In and
posts it to `POST /api/auth/google`. The server verifies it with `google-auth-library` and then
re-checks every claim it relies on independently (`googleClaims` in `google.js`):

| Check | How |
| --- | --- |
| Signature | Google's published keys (fetched and cached by the library) |
| `aud` | must equal `GOOGLE_WEB_CLIENT_ID` |
| `iss` | must be `accounts.google.com` or `https://accounts.google.com` |
| `exp` | must be in the future |
| `email_verified` | must be `true`, else `403 GOOGLE_EMAIL_UNVERIFIED` |
| `state` / `nonce` | **optional:** when the client sends `state`, it must be a server-issued value (`GET /api/auth/google/state`), signed with HMAC, at most 10 minutes old, and equal to the token's `nonce` claim |

Why the `state` is optional: there is no browser redirect in the native flow, so the classic OAuth
`state` parameter (which protects the redirect back to the site) does not apply. The equivalent
protection for an ID token is the `nonce` claim, which binds the token to one sign-in attempt and
stops a captured token being replayed. The server now issues and checks this nonce
[`ITEM-12` in `curriculum-unit.test.js`]. The current Android build does not send it yet, so the check
is enforced only when `state` is present; making it mandatory is a one-line change once the app sends it.

Account linking never merges two Google subjects just because the email matches, and a Google email
links to an existing password account only when that address is verified.

## Optional cookie session (browser clients)

The mobile app keeps using Bearer tokens. For a browser client (for example a future web dashboard)
the API also supports a cookie session that **reuses the same refresh-token families**:

| Route | Behaviour |
| --- | --- |
| `POST /api/auth/session` `{ email, password }` | Same checks and rate limit as `/login`. Sets two cookies and returns `201 { user, csrfToken, expiresIn }` — no tokens in the body. |
| `POST /api/auth/session/refresh` | Rotates the refresh token inside the cookie (same family, same reuse detection). |
| `DELETE /api/auth/session` | Revokes the family and clears both cookies. Idempotent `204`. |

Cookies:

| Name | Value | Attributes |
| --- | --- | --- |
| `__Host-tr_session` | `refreshToken.HMAC` signed with the session key | `HttpOnly; Secure; SameSite=Lax; Path=/`, 30-day `Max-Age` |
| `__Host-tr_csrf` | CSRF token = HMAC(session key, family id) | `Secure; SameSite=Lax; Path=/` (readable by the page) |

The `__Host-` prefix makes browsers refuse the cookie unless it is `Secure`, has `Path=/` and no
`Domain`, so a sibling sub-domain cannot set or overwrite it. The session key is `SESSION_SECRET`
when set (validated: 32+ bytes and different from the other two secrets) or otherwise derived from
`REFRESH_TOKEN_DERIVATION_SECRET` with a fixed HMAC label, so existing deployments need no new variable.

`requireAuth` accepts **either** credential: an `Authorization: Bearer …` header wins; otherwise the
session cookie is looked up by its hash. `req.authMethod` records which one was used.

### CSRF defence

Cookies are sent automatically by browsers, so every **state-changing** request (anything other than
`GET`, `HEAD`, `OPTIONS`) authenticated by the cookie must pass two checks [`CSRF-01`, `CSRF-02`]:

1. **Origin check:** the `Origin` header (or, if absent, the origin of `Referer`) must be one of
   `CORS_ORIGINS`. Requests with neither header are refused.
2. **Double-submit token:** the `X-CSRF-Token` header must equal the `__Host-tr_csrf` cookie **and**
   equal HMAC(session key, family id). Binding the token to the family means a token from another
   session (or a cookie planted by an attacker) is useless.

`POST /api/auth/session` itself also requires a trusted origin, which blocks *login CSRF* (an attacker
signing the victim into the attacker's account). `SameSite=Lax` is a third layer: browsers do not send
the cookie on cross-site `POST`s at all. Bearer requests are not affected, because an attacker's page
cannot make the browser attach an `Authorization` header.

## Rate limits

| Limit | Default | Applies to |
| --- | --- | --- |
| Per account (email or user) | 10 per 15 min | register, login, cookie login (shared budget), refresh, logout, Google |
| Per IP | 50 per 15 min | all of the above |
| Per account, email actions | 5 per 15 min | verify-email request, password forgot |
| Global API | `API_RATE_LIMIT_MAX` per `API_RATE_LIMIT_WINDOW_MS` per IP | every `/api` route except `/api/live` and `/api/ready` |

All limited responses are `429 { error: { code: "RATE_LIMITED", … } }` with `RateLimit` (draft-8)
headers. The limiter stores are in memory per process (see docs/DEPLOYMENT.md for scaling notes).

## What is logged

Auth failures log `{ level: "warn", event: "auth_failure", reason, requestId, time }` and nothing
else: no email, password, token, IP or user agent [`auth-cases.js` asserts the exact key set].
