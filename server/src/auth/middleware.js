'use strict';

const { verifyAccessToken, tokenHash } = require('./tokens');
const { accountFailure, publicUser } = require('./session-core');
const { readSessionToken, hasSessionCookie } = require('./cookies');
const { csrfVerified } = require('./csrf');
const { HTTP_STATUS } = require('../http/status');
const { ERROR_CODES, ERROR_MESSAGES, sendError } = require('../http/errors');
const { asyncHandler } = require('../http/async-handler');

const BEARER_PATTERN = /^Bearer ([A-Za-z0-9_.-]+)$/i;
/** How the request authenticated; stored on req.authMethod. */
const AUTH_METHODS = Object.freeze({ BEARER: 'bearer', COOKIE: 'cookie' });

/**
 * Loads the user and whether the access token's refresh family is still
 * active, in one query (uses the auth_tokens.family_id index).
 * @param {object} prisma Prisma client.
 * @param {{userId:string,familyId:string}} session Verified access-token claims.
 * @returns {Promise<object|undefined>} User row with sessionActive, or undefined.
 */
async function loadBearerUser(prisma, session) {
  const [user] = await prisma.$queryRaw`
    SELECT u.id, u.role, u.email, u.display_name AS "displayName", u.created_at AS "createdAt",
      u.verified_at AS "verifiedAt", u.deletion_at AS "deletionAt", u.suspended_at AS "suspendedAt",
      EXISTS (SELECT 1 FROM auth_tokens t WHERE t.family_id = ${session.familyId}::uuid
        AND t.user_id = u.id AND t.kind = 'REFRESH' AND t.used_at IS NULL
        AND t.revoked_at IS NULL AND t.expires_at > clock_timestamp()) AS "sessionActive"
    FROM users u WHERE u.id = ${session.userId}::uuid`;
  return user;
}

/**
 * Loads the user behind a session cookie's refresh token, with its family id
 * and whether that exact token is still the live one (unique token_hash index).
 * @param {object} prisma Prisma client.
 * @param {string} refreshToken Raw refresh token from the verified cookie.
 * @returns {Promise<object|undefined>} User row with familyId and sessionActive, or undefined.
 */
async function loadCookieUser(prisma, refreshToken) {
  const [user] = await prisma.$queryRaw`
    SELECT u.id, u.role, u.email, u.display_name AS "displayName", u.created_at AS "createdAt",
      u.verified_at AS "verifiedAt", u.deletion_at AS "deletionAt", u.suspended_at AS "suspendedAt",
      t.family_id::text AS "familyId",
      (t.kind = 'REFRESH' AND t.used_at IS NULL AND t.revoked_at IS NULL
        AND t.expires_at > clock_timestamp()) AS "sessionActive"
    FROM auth_tokens t JOIN users u ON u.id = t.user_id
    WHERE t.token_hash = ${tokenHash(refreshToken)}`;
  return user;
}

/**
 * Authentication middleware. Accepts either
 *   - Authorization: Bearer <access JWT>  (mobile app; no CSRF exposure), or
 *   - the signed HttpOnly session cookie (optional browser path), in which
 *     case state-changing methods must also pass the CSRF check.
 * When an Authorization header is present it always wins.
 * @param {{prisma:object,config:object,clock?:()=>Date,allowMissingUser?:boolean}} options Dependencies; allowMissingUser lets DELETE /me finish after the row is gone.
 * @returns {import('express').RequestHandler} Middleware setting req.authUser, authSessionId, authRole, authEmailVerified and authMethod.
 */
function requireAuth({ prisma, config, clock = () => new Date(), allowMissingUser = false }) {
  const unauthorized = (res, message = ERROR_MESSAGES.UNAUTHORIZED) =>
    sendError(res, HTTP_STATUS.UNAUTHORIZED, ERROR_CODES.UNAUTHORIZED, message);

  async function authenticate(req, res, next) {
    res.set('Cache-Control', 'no-store');
    const header = req.get('authorization');
    let user;
    let familyId;
    if (header || !hasSessionCookie(req)) {
      const match = BEARER_PATTERN.exec(header || '');
      let session;
      try {
        if (!match) throw new Error('Missing access token.');
        session = await verifyAccessToken(match[1], config.jwtAccessSecret, clock());
      } catch {
        return unauthorized(res);
      }
      user = await loadBearerUser(prisma, session);
      familyId = session.familyId;
      if (!user && allowMissingUser) {
        req.authUser = { id: session.userId };
        req.authSessionId = familyId;
        req.authDeleted = true;
        req.authMethod = AUTH_METHODS.BEARER;
        return next();
      }
      req.authMethod = AUTH_METHODS.BEARER;
    } else {
      const refreshToken = readSessionToken(req, config);
      if (!refreshToken) return unauthorized(res);
      user = await loadCookieUser(prisma, refreshToken);
      if (!user) return unauthorized(res);
      familyId = user.familyId;
      if (!csrfVerified(req, config, familyId)) {
        return sendError(res, HTTP_STATUS.FORBIDDEN, ERROR_CODES.CSRF_REJECTED, ERROR_MESSAGES.CSRF_REJECTED);
      }
      req.authMethod = AUTH_METHODS.COOKIE;
    }
    const unavailable = accountFailure(user);
    if (unavailable) {
      const { status, code, message } = unavailable.failure;
      return sendError(res, status, code, message);
    }
    if (!user.sessionActive) return unauthorized(res, ERROR_MESSAGES.SESSION_ENDED);
    req.authUser = publicUser(user);
    req.authSessionId = familyId;
    req.authRole = user.role;
    req.authEmailVerified = user.verifiedAt !== null;
    return next();
  }
  return asyncHandler(authenticate);
}

/**
 * Tells whether the request carries any credential (header or session cookie).
 * Used by routes where signing in is optional.
 * @param {import('express').Request} req Request.
 * @returns {boolean} True when an Authorization header or session cookie is present.
 */
function hasCredentials(req) {
  return Boolean(req.get('authorization')) || hasSessionCookie(req);
}

module.exports = { requireAuth, hasCredentials, AUTH_METHODS };
