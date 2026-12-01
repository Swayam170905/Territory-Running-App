'use strict';

/**
 * Wraps an async route handler so a rejected promise reaches the global
 * error handler through next(error) instead of becoming an unhandled rejection.
 * Express 5 already does this, but the wrapper makes the contract explicit and
 * keeps handlers safe if they are ever mounted elsewhere.
 * @param {(req:import('express').Request,res:import('express').Response,next:Function)=>Promise<unknown>|unknown} handler Route handler.
 * @returns {import('express').RequestHandler} Handler that forwards any thrown or rejected error to next().
 */
function asyncHandler(handler) {
  return function asyncRoute(req, res, next) {
    try {
      return Promise.resolve(handler(req, res, next)).catch(next);
    } catch (error) {
      // A synchronous throw before the first await is forwarded too.
      return next(error);
    }
  };
}

module.exports = { asyncHandler };
