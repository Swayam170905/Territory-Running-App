'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const path = require('node:path');
const { createAuthRouter } = require('./auth/routes');
const { createProfileRouter } = require('./profile/routes');
const { createRunRouter } = require('./runs/routes');
const { createTerritoryRouter } = require('./territory/routes');
const { createCommunityRouter } = require('./community/routes');
const { createStatsRouter } = require('./stats/routes');
const { createNotificationRouter } = require('./notifications/routes');
const { createSocialRouter } = require('./social/routes');
const { createSocialHooks } = require('./social/hooks');
const { createNotificationHooks } = require('./notifications/social-hooks');
const { createGoalsRouter } = require('./goals/routes');
const { createGearRouter } = require('./gear/routes');
const { createChallengesRouter } = require('./challenges/routes');
const { createSeasonRouter } = require('./seasons/routes');
const { createSystemRouter, PROBE_PATHS } = require('./system/routes');
const { createPushService } = require('./notifications/push');
const { setPushScheduler } = require('./notifications/dispatch');
const { createMailJobs, createMailer } = require('./auth/mailer');
const { createLogger } = require('./http/logger');
const { createRateLimiter } = require('./http/rate-limit');
const { jsonBodyParser, dateHeader } = require('./http/middleware');
const { requestContext, REQUEST_ID_HEADER } = require('./http/request-context');
const { notFoundHandler, createErrorHandler } = require('./http/error-handler');
const { ApiError, ERROR_CODES, ERROR_MESSAGES, errorBody } = require('./http/errors');
const { HTTP_STATUS } = require('./http/status');

const ALLOWED_METHODS = Object.freeze(['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE']);
const DEFAULT_DOWNLOAD_DIR = path.resolve(__dirname, '../storage/apk');

/**
 * Builds the Express application. Middleware order (see docs/CODE_PRACTICES.md):
 *   helmet → cors → rate limit → JSON parser → request id + logging →
 *   routers → 404 → error handler.
 * Each feature module contributes one express.Router(), mounted once here.
 * @param {object} deps Dependencies: prisma, config, and optional exportDir, downloadDir, logger (line sink or logger), clock, mailer, verifyGoogle, socialHookOverrides, pushOptions.
 * @returns {import('express').Express} The app; app.locals exposes background jobs for index.js and tests.
 */
function createApp({ prisma, config, exportDir, downloadDir = DEFAULT_DOWNLOAD_DIR, logger = console.info, clock = () => new Date(),
  mailer, verifyGoogle, socialHookOverrides, pushOptions }) {
  const app = express();
  const log = createLogger(logger);
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy ?? 0);
  let shuttingDown = false;
  app.locals.setShuttingDown = () => { shuttingDown = true; };

  // 1. Security headers.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(dateHeader(clock));
  // 2. CORS: an explicit allow-list; credentials allowed for the optional cookie session.
  app.use(cors({
    origin(origin, callback) {
      if (!origin || config.origins.includes(origin)) return callback(null, true);
      return callback(new ApiError(HTTP_STATUS.FORBIDDEN, ERROR_CODES.CORS_ORIGIN_DENIED, ERROR_MESSAGES.CORS_ORIGIN_DENIED));
    },
    methods: ALLOWED_METHODS,
    credentials: true,
    exposedHeaders: ['Date', REQUEST_ID_HEADER],
  }));
  // 3. Global API rate limit (probes are exempt: orchestrators poll them).
  app.use('/api', createRateLimiter({ windowMs: config.rateLimitWindowMs, limit: config.rateLimitMax,
    skip: (req) => PROBE_PATHS.includes(req.originalUrl.split('?')[0]) }));
  // 4. One JSON body parser for every route.
  app.use(jsonBodyParser());
  // 5. Request id + structured access log.
  app.use(requestContext(log));

  // 6. Routers.
  const mailJobs = createMailJobs(log);
  const delivery = mailer || createMailer(config);
  app.locals.authJobs = mailJobs;
  app.use(createSystemRouter({ prisma, downloadDir, isShuttingDown: () => shuttingDown }));
  app.use('/api/auth', createAuthRouter({ prisma, config, logger: log, clock, mailer: delivery, verifyGoogle, mailJobs }));
  const profiles = createProfileRouter({ prisma, config, clock, verifyGoogle, logger: log, exportDir, mailer: delivery });
  app.locals.profileJobs = profiles.jobs;
  app.use('/api', profiles.router);
  const recording = createRunRouter({ prisma, config, clock });
  app.locals.runRetention = recording.retention;
  app.use('/api/runs', recording.router);
  app.use('/api/territory', createTerritoryRouter({ prisma, config, clock }).router);
  // Push sender: inert unless FCM credentials are configured. Notifications queue a push after their transaction commits.
  const push = createPushService({ prisma, config, logger: log, clock, ...pushOptions });
  setPushScheduler(push.schedule);
  app.locals.push = push;
  const socialHooks = createSocialHooks({ ...createNotificationHooks({ clock }), ...socialHookOverrides });
  app.use('/api', createSocialRouter({ prisma, config, clock, hooks: socialHooks }).router);
  app.use('/api', createCommunityRouter({ prisma, config, clock, hooks: socialHooks }).router);
  app.use('/api', createStatsRouter({ prisma, config, clock }).router);
  app.use('/api', createNotificationRouter({ prisma, config, clock }).router);
  app.use('/api', createGoalsRouter({ prisma, config, clock }).router);
  app.use('/api', createGearRouter({ prisma, config, clock }).router);
  app.use('/api', createChallengesRouter({ prisma, config, clock }).router);
  app.use('/api', createSeasonRouter({ prisma, config, clock }).router);

  // 7. 404, then 8. the global error handler.
  app.use(notFoundHandler);
  app.use(createErrorHandler(log));
  return app;
}

module.exports = { createApp, errorBody };
