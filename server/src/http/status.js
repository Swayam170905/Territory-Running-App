'use strict';

/**
 * Named HTTP status codes used by every router. Routes never write a bare
 * numeric status; they use these names so the intent is readable.
 */
const HTTP_STATUS = Object.freeze({
  OK: 200,
  CREATED: 201,
  ACCEPTED: 202,
  NO_CONTENT: 204,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  GONE: 410,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  UNPROCESSABLE_ENTITY: 422,
  UPGRADE_REQUIRED: 426,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_SERVER_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
});

/** Smallest and largest status codes that count as client errors (4xx). */
const CLIENT_ERROR_MIN = 400;
const CLIENT_ERROR_MAX = 499;

/**
 * Tells whether a status code is a client error (4xx).
 * @param {unknown} status Candidate status code.
 * @returns {boolean} True for integers 400–499; false for anything else, including strings.
 */
function isClientErrorStatus(status) {
  return Number.isInteger(status) && status >= CLIENT_ERROR_MIN && status <= CLIENT_ERROR_MAX;
}

module.exports = { HTTP_STATUS, isClientErrorStatus };
