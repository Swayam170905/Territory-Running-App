'use strict';
const express = require('express');
const { ipKeyGenerator } = require('express-rate-limit');
const { setTimeout: delay } = require('node:timers/promises');
const { createHash } = require('node:crypto');
const schemas = require('./validation');
const { tokenHash } = require('./tokens');
const { createAuthService } = require('./service');
const { createActionService } = require('./actions');
const { createGoogleService } = require('./google-service');
const { createSessionService } = require('./sessions');
const { createMailer, createMailJobs } = require('./mailer');
const { requireAuth, hasCredentials } = require('./middleware');
const { issueGoogleState, STATE_TTL_SECONDS } = require('./google');
const { readSessionToken, setSessionCookies, clearSessionCookies } = require('./cookies');
const { csrfVerified, requireTrustedOrigin } = require('./csrf');
const { asyncHandler } = require('../http/async-handler');
const { validate } = require('../http/validate');
const { createRateLimiter } = require('../http/rate-limit');
const { noStore } = require('../http/middleware');
const { actorFrom } = require('../http/actor');
const { HTTP_STATUS } = require('../http/status');
const { ERROR_CODES, ERROR_MESSAGES, sendError } = require('../http/errors');
const { createLogger } = require('../http/logger');

/** Message for every auth validation failure (does not say which field). */
const AUTH_INPUT_MESSAGE = 'Check the supplied account details.';
const VERIFY_REQUESTED_MESSAGE = 'If verification is needed, an email will arrive shortly.';
const RESET_REQUESTED_MESSAGE = 'If an account exists, a password reset email will arrive shortly.';
/** Rate-limit budget names. Login and cookie login share one budget per account. */
const LIMIT_LABELS = Object.freeze({
  REGISTER: 'register', LOGIN: 'login', REFRESH: 'refresh', LOGOUT: 'logout', GOOGLE: 'google', GOOGLE_LINK: 'google-link',
  SESSION_REVOKE: 'session-revoke', VERIFY_REQUEST: 'verify-request', VERIFY_CONFIRM: 'verify-confirm',
  PASSWORD_FORGOT: 'password-forgot', PASSWORD_RESET: 'password-reset', PASSWORD_CHANGE: 'password-change',
});

/**
 * Authentication routes, mounted at /api/auth. Most are operational
 * (functional) endpoints such as /login and /refresh; sessions are a resource.
 * @param {{prisma:object,config:object,logger:object|Function,clock:()=>Date,mailer?:object,verifyGoogle?:Function,mailJobs?:object}} deps Dependencies.
 * @returns {import('express').Router} Router.
 */
function createAuthRouter({ prisma, config, logger, clock, mailer = createMailer(config), verifyGoogle, mailJobs }) {
  const router = express.Router();
  const log = createLogger(logger);
  const jobs = mailJobs || createMailJobs(log);
  const service = createAuthService({ prisma, config });
  const actions = createActionService({ prisma, config, mailer });
  const google = createGoogleService({ prisma, config, verifyGoogle, clock });
  const sessions = createSessionService(prisma);
  const auth = requireAuth({ prisma, config, clock });
  const optionalAuth = (req, res, next) => (hasCredentials(req) ? auth(req, res, next) : next());
  const trustedOrigin = requireTrustedOrigin(config);
  const body = (schema) => validate(schema, 'body', { message: AUTH_INPUT_MESSAGE, target: 'input' });
  const query = (schema) => validate(schema, 'query', { message: AUTH_INPUT_MESSAGE, target: 'queryInput' });

  router.use(noStore);
  router.use(createRateLimiter({ windowMs: config.authRateLimitWindowMs, limit: config.authIpRateLimitMax }));

  /**
   * Per-account limiter. Requests without an email are keyed by token digest
   * (not IP) so people sharing campus Wi-Fi do not lock each other out.
   * @param {string} label Budget name.
   * @param {number} [count] Requests per window.
   * @returns {import('express').RequestHandler} Limiter.
   */
  function limit(label, count = config.authActionRateLimitMax) {
    return createRateLimiter({
      windowMs: config.authRateLimitWindowMs, limit: count,
      async keyGenerator(req) {
        let account = req.authUser?.email || schemas.normalizeEmail(req.input?.email);
        const refresh = req.input?.refreshToken || req.sessionToken;
        if (!account && refresh) account = `rt:${tokenHash(refresh)}`;
        if (!account && req.input?.token) {
          const row = await prisma.authToken.findUnique({ where: { tokenHash: tokenHash(req.input.token) }, select: { userId: true } });
          account = row?.userId;
        }
        return createHash('sha256').update(JSON.stringify([label, account || ipKeyGenerator(req.ip)])).digest('hex');
      },
    });
  }

  /**
   * Sends a service failure as the error envelope and logs only its reason tag.
   * @param {import('express').Request} req Request (for the request-scoped logger).
   * @param {import('express').Response} res Response.
   * @param {{status:number,code:string,message:string,reason:string}} failure Failure from a service.
   * @returns {import('express').Response} Response.
   */
  function sendFailure(req, res, { status, code, message, reason }) {
    (req.log || log).warn({ event: 'auth_failure', reason });
    return sendError(res, status, code, message);
  }

  /**
   * Adapts a service call into a thin route handler.
   * @param {(input:object, actor:object, params:object)=>Promise<object>} action Service function.
   * @param {number} [status=200] Success status.
   * @returns {import('express').RequestHandler} Handler.
   */
  function handle(action, status = HTTP_STATUS.OK) {
    return asyncHandler(async (req, res) => {
      const result = await action(req.input, actorFrom(req), req.paramsInput);
      if (result?.failure) return sendFailure(req, res, result.failure);
      return status === HTTP_STATUS.NO_CONTENT ? res.status(status).end() : res.status(status).json(result);
    });
  }

  /**
   * Queues an email job after the response is sent, tagged with the request id.
   * @param {import('express').Request} req Request.
   * @param {import('express').Response} res Response.
   * @param {object} task Arguments for actions.requestAction.
   * @returns {void}
   */
  function enqueueAfterResponse(req, res, task) {
    res.once('finish', () => jobs.enqueue(() => actions.requestAction(task), { requestId: req.id }));
  }

  /**
   * Reads the session cookie into req.sessionToken (for the limiter and handler).
   * @param {import('express').Request} req Request.
   * @param {import('express').Response} _res Response (unused).
   * @param {Function} next Next middleware.
   * @returns {void}
   */
  function readSessionCookie(req, _res, next) {
    req.sessionToken = readSessionToken(req, config);
    next();
  }

  // One limiter instance (one store) per shared budget: password login via
  // Bearer and via cookie draw from the same per-account allowance.
  const loginLimit = limit(LIMIT_LABELS.LOGIN, config.authRateLimitMax);
  const refreshLimit = limit(LIMIT_LABELS.REFRESH, config.authRateLimitMax);
  const logoutLimit = limit(LIMIT_LABELS.LOGOUT, config.authRateLimitMax);

  // --- Bearer (JWT) path ---------------------------------------------------
  router.post('/register', body(schemas.registerBody), limit(LIMIT_LABELS.REGISTER, config.authRateLimitMax), handle(service.register, HTTP_STATUS.CREATED));
  router.post('/login', body(schemas.loginBody), loginLimit, handle(service.login));
  router.post('/refresh', body(schemas.refreshBody), refreshLimit, handle(({ refreshToken }, actor) => service.refresh(refreshToken, actor)));
  router.post('/logout', body(schemas.refreshBody), logoutLimit, asyncHandler(async (req, res) => {
    await service.logout(req.input.refreshToken);
    clearSessionCookies(res);
    return res.status(HTTP_STATUS.NO_CONTENT).end();
  }));

  // --- Google OAuth (ID-token flow) -----------------------------------------
  router.get('/google/state', query(schemas.emptyBody), (_req, res) =>
    res.json({ state: issueGoogleState(config.sessionSecret, clock()), expiresIn: STATE_TTL_SECONDS }));
  router.post('/google', body(schemas.googleBody), limit(LIMIT_LABELS.GOOGLE, config.authRateLimitMax), handle(google.googleLogin));
  router.post('/google/link', auth, body(schemas.googleBody), limit(LIMIT_LABELS.GOOGLE_LINK), handle(google.link));
  router.get('/identities', auth, query(schemas.emptyBody), handle((_input, actor) => google.identities(actor)));

  // --- Sessions (refresh-token families) as a resource -----------------------
  router.get('/sessions', auth, query(schemas.emptyBody), handle((_input, actor) => sessions.list(actor)));
  router.delete('/sessions/:id', auth, body(schemas.emptyBody), validate(schemas.sessionParams, 'params', { message: AUTH_INPUT_MESSAGE }),
    limit(LIMIT_LABELS.SESSION_REVOKE), handle((_input, actor, params) => sessions.revoke(params.id, actor), HTTP_STATUS.NO_CONTENT));

  // --- Optional cookie session (browser clients) ----------------------------
  router.post('/session', trustedOrigin, body(schemas.loginBody), loginLimit, asyncHandler(async (req, res) => {
    const result = await service.cookieLogin(req.input, actorFrom(req));
    if (result.failure) return sendFailure(req, res, result.failure);
    const csrfToken = setSessionCookies(res, result, config);
    return res.status(HTTP_STATUS.CREATED).json({ user: result.user, csrfToken, expiresIn: result.expiresIn });
  }));
  router.post('/session/refresh', trustedOrigin, readSessionCookie, body(schemas.emptyBody), refreshLimit, asyncHandler(async (req, res) => {
    const familyId = req.sessionToken && await service.familyOf(req.sessionToken);
    if (!familyId) return sendError(res, HTTP_STATUS.UNAUTHORIZED, ERROR_CODES.UNAUTHORIZED, ERROR_MESSAGES.SESSION_ENDED);
    if (!csrfVerified(req, config, familyId)) return sendError(res, HTTP_STATUS.FORBIDDEN, ERROR_CODES.CSRF_REJECTED, ERROR_MESSAGES.CSRF_REJECTED);
    const result = await service.cookieRefresh(req.sessionToken, actorFrom(req));
    if (result.failure) {
      clearSessionCookies(res);
      return sendFailure(req, res, result.failure);
    }
    const csrfToken = setSessionCookies(res, result, config);
    return res.json({ user: result.user, csrfToken, expiresIn: result.expiresIn });
  }));
  router.delete('/session', trustedOrigin, readSessionCookie, logoutLimit, asyncHandler(async (req, res) => {
    const familyId = req.sessionToken && await service.familyOf(req.sessionToken);
    if (familyId && !csrfVerified(req, config, familyId)) return sendError(res, HTTP_STATUS.FORBIDDEN, ERROR_CODES.CSRF_REJECTED, ERROR_MESSAGES.CSRF_REJECTED);
    if (familyId) await service.logout(req.sessionToken);
    clearSessionCookies(res);
    return res.status(HTTP_STATUS.NO_CONTENT).end();
  }));

  // --- Email verification and password reset --------------------------------
  router.post('/verify-email/request', auth, body(schemas.emptyBody), limit(LIMIT_LABELS.VERIFY_REQUEST), (req, res) => {
    enqueueAfterResponse(req, res, { userId: req.authUser.id, kind: 'EMAIL_VERIFY', ip: req.ip });
    res.status(HTTP_STATUS.ACCEPTED).json({ message: VERIFY_REQUESTED_MESSAGE });
  });
  router.post('/verify-email/confirm', optionalAuth, body(schemas.actionBody), limit(LIMIT_LABELS.VERIFY_CONFIRM),
    handle(({ token }, actor) => actions.confirm({ token, kind: 'EMAIL_VERIFY', actorId: actor.authUser?.id })));
  router.post('/password/forgot', body(schemas.forgotBody), limit(LIMIT_LABELS.PASSWORD_FORGOT), asyncHandler(async (req, res) => {
    // No account lookup happens before this response: both branches do the
    // same work and delay; lookup, token issue and SMTP happen afterwards.
    await delay(config.forgotResponseMs);
    enqueueAfterResponse(req, res, { email: req.input.email, kind: 'PASSWORD_RESET', ip: req.ip });
    res.status(HTTP_STATUS.ACCEPTED).json({ message: RESET_REQUESTED_MESSAGE });
  }));
  router.post('/password/reset', optionalAuth, body(schemas.resetBody), limit(LIMIT_LABELS.PASSWORD_RESET),
    handle(({ token, newPassword }, actor) => actions.confirm({ token, newPassword, kind: 'PASSWORD_RESET', actorId: actor.authUser?.id })));
  router.post('/password/change', auth, body(schemas.changeBody), limit(LIMIT_LABELS.PASSWORD_CHANGE), handle(actions.changePassword));
  return router;
}

module.exports = { createAuthRouter, LIMIT_LABELS };
