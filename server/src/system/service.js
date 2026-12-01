'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

/** Download names: letters, digits, dot, dash, underscore, ending in .apk. */
const APK_FILE_PATTERN = /^[A-Za-z0-9._-]+\.apk$/;
/** Columns of app_releases exposed by GET /api/releases/latest. */
const RELEASE_FIELDS = Object.freeze({ versionCode: true, versionName: true, apkUrl: true, sha256: true, changelog: true, publishedAt: true });

/**
 * Service for operational endpoints: database probes, the latest APK release
 * and safe resolution of APK download files. No HTTP objects reach it.
 * @param {{prisma:import('@prisma/client').PrismaClient,downloadDir:string}} deps Prisma client and APK storage folder.
 * @returns {{databaseIsUp:Function,latestRelease:Function,resolveDownload:Function}} Service.
 */
function createSystemService({ prisma, downloadDir }) {
  /**
   * Runs SELECT 1.
   * @returns {Promise<boolean>} True when the database answered; false on any error (never throws).
   */
  async function databaseIsUp() {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Highest active release by version code.
   * @returns {Promise<object|null>} Public release fields, or null when nothing is published.
   */
  function latestRelease() {
    return prisma.appRelease.findFirst({ where: { isActive: true }, orderBy: { versionCode: 'desc' }, select: RELEASE_FIELDS });
  }

  /**
   * Resolves a requested APK name to a real file inside the storage folder.
   * Rejects bad names, traversal, symlinks that escape storage and directories.
   * @param {string} name Requested file name.
   * @returns {Promise<{root:string,file:string}|null>} Real root and base name, or null when unavailable.
   */
  async function resolveDownload(name) {
    if (!APK_FILE_PATTERN.test(name)) return null;
    try {
      const root = await fs.realpath(downloadDir);
      const file = await fs.realpath(path.join(root, name));
      if (path.dirname(file) !== root || !(await fs.stat(file)).isFile()) return null;
      return { root, file: path.basename(file) };
    } catch {
      return null;
    }
  }

  return { databaseIsUp, latestRelease, resolveDownload };
}

module.exports = { createSystemService, APK_FILE_PATTERN };
