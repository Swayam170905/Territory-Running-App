'use strict';

require('dotenv').config({ path: require('node:path').resolve(__dirname, '../.env') });
const { PrismaClient } = require('@prisma/client');
const { readConfig } = require('./config');
const { createApp } = require('./app');
const { createLogger, describeError } = require('./http/logger');

/** Node HTTP server limits: whole request 60 s, headers 20 s, keep-alive above common proxy idle timeouts (60 s). */
const REQUEST_TIMEOUT_MS = 60000;
const HEADERS_TIMEOUT_MS = 20000;
const KEEP_ALIVE_TIMEOUT_MS = 65000;

const log = createLogger();

/**
 * Starts the API: reads config, opens Prisma, starts background jobs, listens on HOST:PORT
 * and wires graceful shutdown.
 * @returns {Promise<void>} Resolves once listening has been requested; rejects on bad config or failed job start.
 */
async function main() {
  const config = readConfig();
  const prisma = new PrismaClient({ log: [] });
  const app = createApp({ prisma, config });
  // Startup banner: plain console output is allowed here only.
  console.info(config.fcm ? 'Push notifications: FCM configured.' : 'Push notifications are off: FCM credentials are not configured.');
  let stopCleanup, stopRunCleanup;
  try { stopCleanup = await app.locals.profileJobs.start(); stopRunCleanup = await app.locals.runRetention.start(); }
  catch { stopCleanup?.(); await prisma.$disconnect(); throw new Error('Cleanup could not initialize. Check database migrations and private storage permissions.'); }
  const server = app.listen(config.port, config.host, () => console.info(`API listening at http://${config.host}:${config.port}`));
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  server.headersTimeout = HEADERS_TIMEOUT_MS;
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
  server.on('error', async (error) => {
    log.fatal({ event: 'listen_failed', ...describeError(error), hint: 'Check HOST, PORT and whether the port is already in use.' });
    stopCleanup();
    stopRunCleanup();
    await prisma.$disconnect();
    process.exitCode = 1;
  });
  let stopping = false;
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    app.locals.setShuttingDown();
    log.info({ event: 'shutdown_started' });
    stopCleanup();
    stopRunCleanup();
    const deadline = setTimeout(() => { server.closeAllConnections(); process.exitCode = 1; }, config.shutdownTimeoutMs);
    deadline.unref();
    server.close(async () => {
      await app.locals.profileJobs.drain();
      await app.locals.authJobs.drain();
      await app.locals.push.drain();
      await prisma.$disconnect();
      clearTimeout(deadline);
    });
    server.closeIdleConnections();
  }
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  // Log the error class and code only; messages can contain user data or SQL.
  process.on('unhandledRejection', (reason) => log.error({ event: 'unhandled_rejection', ...describeError(reason) }));
  process.on('uncaughtException', (error) => {
    log.fatal({ event: 'uncaught_exception', ...describeError(error) });
    process.exitCode = 1;
    shutdown();
  });
}

main().catch((error) => {
  // Configuration errors contain variable names only, never their values.
  log.fatal({ event: 'startup_failed', reason: error.message });
  process.exitCode = 1;
});
