'use strict';

const express = require('express');

const KIB = 1024;
/** Body size limits. The default fits every JSON request except run uploads. */
const BODY_LIMITS = Object.freeze({
  DEFAULT_BYTES: 16 * KIB,
  RUN_UPLOAD_BYTES: 512 * KIB,
});
/** Path prefixes that need a larger JSON body (GPS point batches). */
const LARGE_BODY_PREFIXES = Object.freeze(['/api/runs']);

/**
 * Marks the response as not cacheable. Used for every authenticated read.
 * @param {import('express').Request} _req Request (unused).
 * @param {import('express').Response} res Response.
 * @param {Function} next Next middleware.
 * @returns {void}
 */
function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

/**
 * Single JSON body parser for the whole API, mounted once in app.js. Strict
 * JSON (objects/arrays only), no compressed bodies, and a size limit chosen by
 * path so only run uploads may send up to 512 KiB.
 * @returns {import('express').RequestHandler} Middleware; oversize bodies reach the error handler as 413.
 */
function jsonBodyParser() {
  const standard = express.json({ limit: BODY_LIMITS.DEFAULT_BYTES, strict: true, inflate: false });
  const large = express.json({ limit: BODY_LIMITS.RUN_UPLOAD_BYTES, strict: true, inflate: false });
  return function parseJsonBody(req, res, next) {
    const needsLarge = LARGE_BODY_PREFIXES.some((prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`));
    return (needsLarge ? large : standard)(req, res, next);
  };
}

/**
 * Sets the Date header from an injectable clock so tests can control time.
 * @param {() => Date} clock Clock.
 * @returns {import('express').RequestHandler} Middleware.
 */
function dateHeader(clock) {
  return function setDateHeader(_req, res, next) {
    res.set('Date', clock().toUTCString());
    next();
  };
}

module.exports = { noStore, jsonBodyParser, dateHeader, BODY_LIMITS };
