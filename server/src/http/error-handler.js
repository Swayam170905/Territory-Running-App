'use strict';

const { HTTP_STATUS, isClientErrorStatus } = require('./status');
const { ERROR_CODES, ERROR_MESSAGES, sendError, prismaErrorToApiError } = require('./errors');
const { assignRequestId } = require('./request-context');
const { describeError } = require('./logger');

/** body-parser error types and the client error each one maps to. */
const BODY_PARSER_ERRORS = Object.freeze({
  'entity.too.large': [HTTP_STATUS.PAYLOAD_TOO_LARGE, ERROR_CODES.BODY_TOO_LARGE, ERROR_MESSAGES.BODY_TOO_LARGE],
  'entity.parse.failed': [HTTP_STATUS.BAD_REQUEST, ERROR_CODES.INVALID_INPUT, ERROR_MESSAGES.BAD_JSON],
  'request.aborted': [HTTP_STATUS.BAD_REQUEST, ERROR_CODES.INVALID_INPUT, ERROR_MESSAGES.BAD_JSON],
  'encoding.unsupported': [HTTP_STATUS.UNSUPPORTED_MEDIA_TYPE, ERROR_CODES.UNSUPPORTED_ENCODING, ERROR_MESSAGES.UNSUPPORTED_ENCODING],
  'charset.unsupported': [HTTP_STATUS.UNSUPPORTED_MEDIA_TYPE, ERROR_CODES.UNSUPPORTED_ENCODING, ERROR_MESSAGES.UNSUPPORTED_ENCODING],
});
/** Statuses that a static-file failure collapses to 404, so probing reveals nothing. */
const DOWNLOAD_HIDDEN_STATUSES = Object.freeze([HTTP_STATUS.BAD_REQUEST, HTTP_STATUS.FORBIDDEN, HTTP_STATUS.NOT_FOUND]);
const DOWNLOADS_PREFIX = '/downloads';

/**
 * Final catch-all for unmatched routes: 404 in the standard envelope.
 * @param {import('express').Request} req Request.
 * @param {import('express').Response} res Response.
 * @returns {import('express').Response} The 404 response.
 */
function notFoundHandler(req, res) {
  assignRequestId(req, res);
  return sendError(res, HTTP_STATUS.NOT_FOUND, ERROR_CODES.NOT_FOUND, ERROR_MESSAGES.NOT_FOUND);
}

/**
 * Global error handler. Every error leaves as { error: { code, message } }.
 * Known client errors keep their status; Prisma P2002/P2003 become 409 and
 * P2025 becomes 404; anything else is a 500 whose log line holds only the
 * error class, its code and the request id (never the message, stack or SQL).
 * @param {{error:Function}} logger Structured logger.
 * @returns {import('express').ErrorRequestHandler} Four-argument Express error middleware.
 */
function createErrorHandler(logger) {
  // Express recognises error handlers by their four parameters.
  return function handleError(error, req, res, next) {
    if (res.headersSent) return next(error);
    const requestId = assignRequestId(req, res);
    if (error?.publicCode && isClientErrorStatus(error.statusCode)) {
      return sendError(res, error.statusCode, error.publicCode, error.message);
    }
    const parserError = BODY_PARSER_ERRORS[error?.type];
    if (parserError) return sendError(res, ...parserError);
    if (req.originalUrl.startsWith(DOWNLOADS_PREFIX) && (error instanceof URIError || DOWNLOAD_HIDDEN_STATUSES.includes(error?.status))) {
      return sendError(res, HTTP_STATUS.NOT_FOUND, ERROR_CODES.NOT_FOUND, ERROR_MESSAGES.NOT_FOUND);
    }
    const translated = prismaErrorToApiError(error);
    if (translated) return sendError(res, translated.statusCode, translated.publicCode, translated.message);
    logger.error({ requestId, event: 'unhandled_error', ...describeError(error) });
    return sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR, ERROR_CODES.INTERNAL_ERROR, ERROR_MESSAGES.INTERNAL_ERROR);
  };
}

module.exports = { notFoundHandler, createErrorHandler };
