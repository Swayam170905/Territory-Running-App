'use strict';

const { Prisma } = require('@prisma/client');
const { HTTP_STATUS } = require('./status');

/**
 * Error codes shared by more than one module. Module-specific codes (for
 * example RUN_FINISHED) stay next to the service that raises them.
 */
const ERROR_CODES = Object.freeze({
  INVALID_INPUT: 'INVALID_INPUT',
  INVALID_CURSOR: 'INVALID_CURSOR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  BODY_TOO_LARGE: 'BODY_TOO_LARGE',
  UNSUPPORTED_ENCODING: 'UNSUPPORTED_ENCODING',
  CORS_ORIGIN_DENIED: 'CORS_ORIGIN_DENIED',
  CSRF_REJECTED: 'CSRF_REJECTED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
});

/** Plain-English messages for the shared codes. No column names, no stack traces. */
const ERROR_MESSAGES = Object.freeze({
  INVALID_INPUT: 'Check the supplied details.',
  UNAUTHORIZED: 'A valid access token is required.',
  SESSION_ENDED: 'This session has ended. Please sign in again.',
  NOT_FOUND: 'The requested resource was not found.',
  CONFLICT: 'This change conflicts with existing data. Refresh and try again.',
  RELATED_RECORD: 'This change refers to something that no longer exists. Refresh and try again.',
  RATE_LIMITED: 'Too many requests. Please try again later.',
  BODY_TOO_LARGE: 'The request body is too large.',
  BAD_JSON: 'Check the supplied account details.',
  UNSUPPORTED_ENCODING: 'Use an uncompressed UTF-8 JSON body.',
  CORS_ORIGIN_DENIED: 'This origin is not allowed.',
  CSRF_REJECTED: 'This request could not be verified. Refresh the page and try again.',
  INTERNAL_ERROR: 'The request could not be completed.',
});

/** Prisma "known request" error codes we translate to HTTP statuses. */
const PRISMA_CODES = Object.freeze({
  UNIQUE_VIOLATION: 'P2002',
  FOREIGN_KEY_VIOLATION: 'P2003',
  RECORD_NOT_FOUND: 'P2025',
});

/**
 * An error whose status, code and message are safe to show to the client.
 * Services throw it; the global error handler turns it into the envelope.
 */
class ApiError extends Error {
  /**
   * @param {number} status HTTP status (4xx).
   * @param {string} code Stable machine-readable error code.
   * @param {string} message Plain-English message for people.
   */
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    // statusCode/publicCode are the property names the error handler has always read.
    this.statusCode = status;
    this.publicCode = code;
  }
}

/**
 * Builds the single error envelope used by every response.
 * @param {string} code Machine-readable code.
 * @param {string} message Plain-English message.
 * @returns {{error:{code:string,message:string}}} The envelope; never includes a stack.
 */
function errorBody(code, message) {
  return { error: { code, message } };
}

/**
 * Writes an error envelope to the response.
 * @param {import('express').Response} res Express response.
 * @param {number} status HTTP status.
 * @param {string} code Machine-readable code.
 * @param {string} message Plain-English message.
 * @returns {import('express').Response} The response, for chaining.
 */
function sendError(res, status, code, message) {
  return res.status(status).json(errorBody(code, message));
}

/**
 * Creates an {@link ApiError}. Kept as a function because many services already call it.
 * @param {number} status HTTP status (4xx).
 * @param {string} code Machine-readable code.
 * @param {string} message Plain-English message.
 * @returns {ApiError} The error, ready to throw.
 */
function publicError(status, code, message) {
  return new ApiError(status, code, message);
}

/**
 * Translates a Prisma known-request error into a client-safe {@link ApiError}.
 * P2002 (unique) and P2003 (foreign key) become 409; P2025 (record missing) becomes 404.
 * @param {unknown} error Any thrown value.
 * @returns {ApiError|null} The translation, or null when the error is not one of those codes.
 */
function prismaErrorToApiError(error) {
  const isPrismaError = error instanceof Prisma.PrismaClientKnownRequestError ||
    error?.name === 'PrismaClientKnownRequestError';
  if (!isPrismaError) return null;
  switch (error.code) {
    case PRISMA_CODES.UNIQUE_VIOLATION:
      return new ApiError(HTTP_STATUS.CONFLICT, ERROR_CODES.CONFLICT, ERROR_MESSAGES.CONFLICT);
    case PRISMA_CODES.FOREIGN_KEY_VIOLATION:
      return new ApiError(HTTP_STATUS.CONFLICT, ERROR_CODES.CONFLICT, ERROR_MESSAGES.RELATED_RECORD);
    case PRISMA_CODES.RECORD_NOT_FOUND:
      return new ApiError(HTTP_STATUS.NOT_FOUND, ERROR_CODES.NOT_FOUND, ERROR_MESSAGES.NOT_FOUND);
    default:
      return null;
  }
}

module.exports = {
  ERROR_CODES, ERROR_MESSAGES, PRISMA_CODES, ApiError,
  errorBody, sendError, publicError, prismaErrorToApiError,
};
