'use strict';

const crypto = require('node:crypto');
const { HTTP_STATUS } = require('./status');

const REQUEST_ID_HEADER = 'X-Request-Id';
/** Route label for requests that matched no route (keeps URLs out of logs). */
const UNMATCHED_ROUTE = 'unmatched';

/**
 * Gives the request a random id (once) and echoes it in X-Request-Id.
 * Idempotent, so the error handler can call it for requests rejected before
 * the request-context middleware ran (for example by CORS).
 * @param {import('express').Request} req Request.
 * @param {import('express').Response} res Response.
 * @returns {string} The request id. Client-supplied ids are ignored on purpose.
 */
function assignRequestId(req, res) {
  if (!req.id) {
    req.id = crypto.randomUUID();
    if (!res.headersSent) res.set(REQUEST_ID_HEADER, req.id);
  }
  return req.id;
}

/**
 * Middleware: request id + one access-log line per request + req.log (a
 * logger bound to the request id). Logs only the method, the matched route
 * pattern, status and duration — never URLs, query strings, headers, bodies,
 * cookies or IP addresses.
 * @param {{info:Function,error:Function,child:Function}} logger Structured logger.
 * @returns {import('express').RequestHandler} Middleware.
 */
function requestContext(logger) {
  return function requestContextMiddleware(req, res, next) {
    const requestId = assignRequestId(req, res);
    req.log = logger.child({ requestId });
    const start = performance.now();
    res.once('finish', () => {
      const level = res.statusCode >= HTTP_STATUS.INTERNAL_SERVER_ERROR ? 'error' : 'info';
      req.log[level]({ method: req.method, route: req.route?.path ?? UNMATCHED_ROUTE,
        status: res.statusCode, durationMs: Math.round(performance.now() - start) });
    });
    next();
  };
}

module.exports = { assignRequestId, requestContext, REQUEST_ID_HEADER };
