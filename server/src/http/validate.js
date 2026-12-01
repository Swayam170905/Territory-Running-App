'use strict';

const { HTTP_STATUS } = require('./status');
const { ERROR_CODES, ERROR_MESSAGES, sendError } = require('./errors');

/** Request parts a zod schema can validate. */
const REQUEST_SOURCES = Object.freeze(['body', 'query', 'params']);

/**
 * Validates one part of the request with a zod schema. Every schema in this
 * codebase is a strictObject, so unknown fields are rejected, and every string
 * has a maximum length. The parsed (and normalised) value is stored on
 * req[`${source}Input`] (or req[target] when given) for the route to use.
 * @param {import('zod').ZodType} schema Zod schema.
 * @param {'body'|'query'|'params'} [source='body'] Request part to validate.
 * @param {{message?:string,target?:string}} [options] Custom 400 message and destination key.
 * @returns {import('express').RequestHandler} Middleware that answers 400 INVALID_INPUT on failure; a missing part is treated as {}.
 */
function validate(schema, source = 'body', { message = ERROR_MESSAGES.INVALID_INPUT, target } = {}) {
  if (!REQUEST_SOURCES.includes(source)) throw new Error(`Unknown request source: ${source}`);
  const destination = target ?? `${source}Input`;
  return function validateRequest(req, res, next) {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) return sendError(res, HTTP_STATUS.BAD_REQUEST, ERROR_CODES.INVALID_INPUT, message);
    req[destination] = result.data;
    return next();
  };
}

module.exports = { validate, REQUEST_SOURCES };
