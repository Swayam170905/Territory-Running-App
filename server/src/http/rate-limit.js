'use strict';

const { rateLimit } = require('express-rate-limit');
const { HTTP_STATUS } = require('./status');
const { ERROR_CODES, ERROR_MESSAGES, sendError } = require('./errors');
const { assignRequestId } = require('./request-context');

const MS_PER_MINUTE = 60 * 1000;
/** Default window for per-account write limits. */
const WRITE_WINDOW_MS = 15 * MS_PER_MINUTE;

/**
 * Creates a rate limiter that answers with the standard 429 error envelope.
 * @param {{limit:number,windowMs?:number,keyGenerator?:Function,skip?:Function,message?:string}} options Limiter options.
 * @returns {import('express').RequestHandler} express-rate-limit middleware (draft-8 RateLimit headers, no legacy headers).
 */
function createRateLimiter({ limit, windowMs = WRITE_WINDOW_MS, keyGenerator, skip, message = ERROR_MESSAGES.RATE_LIMITED }) {
  const limiter = rateLimit({
    windowMs, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    ...(skip ? { skip } : {}),
    handler(req, res) {
      // The global limiter runs before the request-context middleware, so tag the 429 here.
      assignRequestId(req, res);
      sendError(res, HTTP_STATUS.TOO_MANY_REQUESTS, ERROR_CODES.RATE_LIMITED, message);
    },
  });
  // A stable name makes the middleware order visible in app.router.stack (and testable).
  return Object.defineProperty(limiter, 'name', { value: 'rateLimitMiddleware' });
}

/**
 * Creates a limiter keyed by the signed-in account and a label, so each
 * feature has its own budget per user.
 * @param {string} label Budget name, for example "kudos".
 * @param {number} limit Requests allowed per window.
 * @param {{windowMs?:number,message?:string}} [options] Optional window and message.
 * @returns {import('express').RequestHandler} Limiter; must run after requireAuth because it reads req.authUser.id.
 */
function perUserLimiter(label, limit, options = {}) {
  return createRateLimiter({ limit, ...options, keyGenerator: (req) => `${label}:${req.authUser.id}` });
}

module.exports = { createRateLimiter, perUserLimiter, WRITE_WINDOW_MS, MS_PER_MINUTE };
