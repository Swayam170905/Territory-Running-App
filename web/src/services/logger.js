/**
 * Development-only logger for the service and hook layer.
 *
 * Production builds stay silent: messages are forwarded to the console only
 * when `import.meta.env.DEV` is true (the Vite dev server and tests). This is
 * the only module in services/ and hooks/ allowed to touch `console`.
 */

/** Log levels, in increasing severity; each maps to the console method of the same name. */
export const LOG_LEVELS = Object.freeze(['debug', 'info', 'warn', 'error']);

const DEV_BUILD = Boolean(import.meta.env?.DEV);

/**
 * Creates a logger whose lines are prefixed with a scope, e.g. "[auth]".
 * @param {string} scope Short module name shown in front of every message.
 * @param {{enabled?: boolean, sink?: Pick<Console, 'debug'|'info'|'warn'|'error'>}} [options]
 *   `enabled` defaults to the DEV flag; `sink` defaults to the global console (injectable for tests).
 * @returns {{debug: Function, info: Function, warn: Function, error: Function}} Level methods;
 *   when disabled every method is a no-op, so call sites never need their own DEV checks.
 */
export function createLogger(scope, { enabled = DEV_BUILD, sink = globalThis.console } = {}) {
  const prefix = `[${scope}]`;
  const logger = {};
  for (const level of LOG_LEVELS) {
    logger[level] = enabled && sink ? (...args) => sink[level](prefix, ...args) : () => {};
  }
  return Object.freeze(logger);
}

/** Shared logger for code that does not need its own scope. */
export const logger = createLogger('web');
