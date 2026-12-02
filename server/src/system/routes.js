'use strict';

const express = require('express');
const { createSystemService } = require('./service');
const { asyncHandler } = require('../http/async-handler');
const { HTTP_STATUS } = require('../http/status');
const { ERROR_CODES, ERROR_MESSAGES, sendError } = require('../http/errors');
const { noStore } = require('../http/middleware');

const APK_CONTENT_TYPE = 'application/vnd.android.package-archive';
/** Probe paths exempt from the API rate limit (orchestrators poll them). */
const PROBE_PATHS = Object.freeze(['/api/live', '/api/ready']);

/**
 * Operational routes: liveness/readiness probes, health, latest release and
 * the static APK download. These are functional endpoints, not resources.
 * @param {{prisma:object,downloadDir:string,isShuttingDown:()=>boolean}} deps Prisma, APK folder and shutdown flag.
 * @returns {import('express').Router} Router mounted at the application root.
 */
function createSystemRouter({ prisma, downloadDir, isShuttingDown }) {
  const router = express.Router();
  const service = createSystemService({ prisma, downloadDir });

  router.get('/api/live', noStore, (_req, res) => res.json({ status: 'ok' }));

  router.get('/api/ready', noStore, asyncHandler(async (_req, res) => {
    if (isShuttingDown()) return res.status(HTTP_STATUS.SERVICE_UNAVAILABLE).json({ status: 'shutting_down' });
    if (!(await service.databaseIsUp())) return res.status(HTTP_STATUS.SERVICE_UNAVAILABLE).json({ status: 'not_ready' });
    return res.json({ status: 'ready' });
  }));

  // The health endpoint deliberately uses its own documented status envelope.
  router.get('/api/health', noStore, asyncHandler(async (_req, res) => {
    const up = await service.databaseIsUp();
    const time = new Date().toISOString();
    if (!up) return res.status(HTTP_STATUS.SERVICE_UNAVAILABLE).json({ status: 'degraded', db: 'down', time });
    return res.json({ status: 'ok', db: 'up', time });
  }));

  router.get('/api/releases/latest', noStore, asyncHandler(async (_req, res) => {
    const release = await service.latestRelease();
    if (!release) return sendError(res, HTTP_STATUS.NOT_FOUND, 'NO_RELEASE', 'The first version is coming soon.');
    return res.json(release);
  }));

  // Static file serving: only real .apk files directly inside storage/apk.
  const serveApk = asyncHandler(async (req, res, next) => {
    const found = await service.resolveDownload(req.params.file);
    if (!found) return sendError(res, HTTP_STATUS.NOT_FOUND, ERROR_CODES.NOT_FOUND, ERROR_MESSAGES.NOT_FOUND);
    res.type(APK_CONTENT_TYPE);
    res.attachment(req.params.file);
    return res.sendFile(found.file, { root: found.root, dotfiles: 'deny' }, (error) => { if (error) next(error); });
  });
  router.get('/downloads/:file', serveApk);
  router.get('/api/download/:file', serveApk);

  return router;
}

module.exports = { createSystemRouter, PROBE_PATHS };
