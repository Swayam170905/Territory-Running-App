'use strict';
const { publicError: createApiError } = require('../http/errors');
const {HTTP_STATUS}=require('../http/status');
const { lockUser, accountFailure, databaseNow } = require('../auth/session-core');

/**
 * Re-export of http/errors publicError for older imports.
 * @param {number} statusCode HTTP status.
 * @param {string} publicCode Public error code.
 * @param {string} message Plain-English message.
 * @returns {Error} ApiError ready to throw.
 */
function publicError(statusCode, publicCode, message) {
  return createApiError(statusCode, publicCode, message);
}
/**
 * Locks and returns the acting account inside a transaction, re-checking that it is usable and that its session is still active.
 * @param {object} tx Prisma transaction.
 * @param {object} actor Actor (authUser, authSessionId).
 * @param {{allowMissing?:boolean}} [options] Return null instead of throwing when the row is gone.
 * @returns {Promise<object|null>} User row. Throws 403 for deleted/suspended accounts and 401 for an ended session.
 */
async function currentAccount(tx, actor, { allowMissing = false } = {}) {
  const user = await lockUser(tx, actor.authUser.id);
  if (!user && allowMissing) return null;
  const unavailable = accountFailure(user);
  if (unavailable) throw publicError(unavailable.failure.status, unavailable.failure.code, unavailable.failure.message);
  const active = await tx.authToken.findFirst({ where: { userId:user.id, familyId:actor.authSessionId,
    kind:'REFRESH', usedAt:null, revokedAt:null, expiresAt:{gt:await databaseNow(tx)} }, select:{id:true} });
  if (!active) throw publicError(HTTP_STATUS.UNAUTHORIZED,'UNAUTHORIZED','This session has ended. Please sign in again.');
  return user;
}
/**
 * Transaction-scoped advisory lock serialising all work on one account (recording, exports, deletion).
 * @param {object} tx Prisma transaction.
 * @param {string} userId User id.
 * @returns {Promise<void>} Resolves once the lock is held; released at commit/rollback.
 */
async function lockAccountWork(tx,userId) {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('account-work:' || ${userId},0))`;
}
/** Shared interactive-transaction limits: reads 20 s, locked writes 30 s, waiting for a pool slot 15 s. */
const TX_TIMEOUT_MS = 20000;
const WRITE_TX_TIMEOUT_MS = 30000;
const TX_MAX_WAIT_MS = 15000;

module.exports = { publicError, currentAccount, lockAccountWork, TX_TIMEOUT_MS, WRITE_TX_TIMEOUT_MS, TX_MAX_WAIT_MS };
