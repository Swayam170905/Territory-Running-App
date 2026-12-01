'use strict';

const { CSRF_COOKIE, CSRF_HEADER, parseCookies, csrfTokenFor, safeEqual } = require('./cookies');
const { HTTP_STATUS } = require('../http/status');
const { ERROR_CODES, ERROR_MESSAGES, sendError } = require('../http/errors');

/** Methods that never change state and so need no CSRF proof. */
const SAFE_METHODS = Object.freeze(['GET', 'HEAD', 'OPTIONS']);

/**
 * Origin/Referer check. Browsers always send Origin on cross-site POST,
 * PUT, PATCH and DELETE; when it is missing we fall back to Referer, and when
 * both are missing the request is refused (cookie path only).
 * @param {import('express').Request} req Request.
 * @param {string[]} allowedOrigins Exact origins from CORS_ORIGINS.
 * @returns {boolean} True when the request provably comes from an allowed origin.
 */
function hasTrustedOrigin(req, allowedOrigins) {
  const origin = req.get('origin');
  if (origin) return allowedOrigins.includes(origin);
  const referer = req.get('referer');
  if (!referer) return false;
  try { return allowedOrigins.includes(new URL(referer).origin); } catch { return false; }
}

/**
 * Full CSRF verification for a cookie-authenticated, state-changing request:
 * trusted Origin/Referer, then a double-submit token — the X-CSRF-Token header
 * must equal the CSRF cookie and the session-bound HMAC for this family.
 * @param {import('express').Request} req Request.
 * @param {{origins:string[],sessionSecret:string}} config Config.
 * @param {string} familyId Session (refresh family) id.
 * @returns {boolean} True for safe methods or a verified request.
 */
function csrfVerified(req, config, familyId) {
  if (SAFE_METHODS.includes(req.method)) return true;
  if (!hasTrustedOrigin(req, config.origins)) return false;
  const header = req.get(CSRF_HEADER);
  const cookie = parseCookies(req.get('cookie'))[CSRF_COOKIE];
  return safeEqual(header, cookie) && safeEqual(header, csrfTokenFor(familyId, config.sessionSecret));
}

/**
 * Middleware for cookie-session endpoints that run before a session exists
 * (login) or must work without one (logout): rejects untrusted origins.
 * @param {{origins:string[]}} config Config.
 * @returns {import('express').RequestHandler} Middleware answering 403 CSRF_REJECTED on failure.
 */
function requireTrustedOrigin(config) {
  return function trustedOriginOnly(req, res, next) {
    if (SAFE_METHODS.includes(req.method) || hasTrustedOrigin(req, config.origins)) return next();
    return sendError(res, HTTP_STATUS.FORBIDDEN, ERROR_CODES.CSRF_REJECTED, ERROR_MESSAGES.CSRF_REJECTED);
  };
}

module.exports = { hasTrustedOrigin, csrfVerified, requireTrustedOrigin, SAFE_METHODS };
