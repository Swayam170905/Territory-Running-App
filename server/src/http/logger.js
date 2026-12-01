'use strict';

/** Log levels in increasing severity. */
const LOG_LEVELS = Object.freeze({ INFO: 'info', WARN: 'warn', ERROR: 'error', FATAL: 'fatal' });
/** Longest error class name or error code copied into a log line. */
const MAX_ERROR_NAME_LENGTH = 60;
const MAX_ERROR_CODE_LENGTH = 40;

/**
 * Structured JSON logger. Every line is one JSON object with `level` and
 * `time`; request-scoped loggers (see child) add `requestId`.
 *
 * Privacy rule: callers pass fixed event names and short reason tags only —
 * never emails, tokens, passwords, hashes, URLs, query strings or bodies.
 * @param {(line:string)=>void|{info:Function}} [sink=console.info] Line writer, or an existing logger (returned unchanged).
 * @returns {{info:Function,warn:Function,error:Function,fatal:Function,child:Function}} Logger.
 */
function createLogger(sink = console.info) {
  if (sink && typeof sink === 'object' && typeof sink.info === 'function') return sink;
  return buildLogger(sink, {});
}

/**
 * Builds a logger that adds `bound` fields to every line.
 * @param {(line:string)=>void} sink Line writer.
 * @param {object} bound Fields added to each line (for example requestId).
 * @returns {object} Logger with info/warn/error/fatal/child.
 */
function buildLogger(sink, bound) {
  const write = (level) => (fields = {}) => sink(JSON.stringify({ level, time: new Date().toISOString(), ...bound, ...fields }));
  return {
    info: write(LOG_LEVELS.INFO),
    warn: write(LOG_LEVELS.WARN),
    error: write(LOG_LEVELS.ERROR),
    fatal: write(LOG_LEVELS.FATAL),
    child: (extra) => buildLogger(sink, { ...bound, ...extra }),
  };
}

/**
 * Describes a thrown value without its message, stack or SQL, which can contain user data.
 * @param {unknown} error Thrown value.
 * @returns {{errorName:string,errorCode:string|undefined}} Class name and (string) error code, truncated.
 */
function describeError(error) {
  return {
    errorName: String(error?.name ?? 'Error').slice(0, MAX_ERROR_NAME_LENGTH),
    errorCode: typeof error?.code === 'string' ? error.code.slice(0, MAX_ERROR_CODE_LENGTH) : undefined,
  };
}

module.exports = { createLogger, describeError, LOG_LEVELS };
