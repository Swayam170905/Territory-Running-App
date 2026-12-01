'use strict';
const {HTTP_STATUS}=require('../http/status');
const { randomUUID } = require('node:crypto');
const { ACCESS_SECONDS, REFRESH_MS, tokenHash, hashIp, initialRefreshToken, issueAccessToken } = require('./tokens');

/**
 * Builds a service failure (returned, not thrown, by auth services).
 * @param {number} status HTTP status.
 * @param {string} code Public error code.
 * @param {string} message Plain-English message.
 * @param {string} [reason] Log-only reason tag; defaults to the lower-cased code.
 * @returns {{failure:{status:number,code:string,message:string,reason:string}}} Failure object.
 */
function failure(status, code, message, reason = code.toLowerCase()) { return { failure: { status, code, message, reason } }; }
/**
 * Checks whether an account may act.
 * @param {object|null|undefined} user User row.
 * @returns {object|null} 403 ACCOUNT_DELETED (missing or pending deletion), 403 ACCOUNT_SUSPENDED, or null when usable.
 */
function accountFailure(user) {
  if (!user || user.deletionAt) return failure(HTTP_STATUS.FORBIDDEN, 'ACCOUNT_DELETED', 'This account has been deleted or is awaiting deletion.');
  if (user.suspendedAt) return failure(HTTP_STATUS.FORBIDDEN, 'ACCOUNT_SUSPENDED', 'This account is suspended.');
  return null;
}
/**
 * Public projection of a user (no hashes, role or timestamps beyond creation).
 * @param {object} user User row.
 * @returns {{id:string,email:string,displayName:string,createdAt:Date}} Safe fields.
 */
function publicUser(user) { return { id: user.id, email: user.email, displayName: user.displayName, createdAt: user.createdAt }; }
/**
 * Database clock (clock_timestamp()), so every expiry uses one time source.
 * @param {object} tx Prisma client or transaction.
 * @returns {Promise<Date>} Current database time.
 */
async function databaseNow(tx) { return (await tx.$queryRaw`SELECT clock_timestamp() AS now`)[0].now; }
/**
 * Locks a user row FOR UPDATE inside a transaction and reads it.
 * @param {object} tx Prisma transaction.
 * @param {string} id User id.
 * @returns {Promise<object|null>} The user, or null when it no longer exists.
 */
async function lockUser(tx, id) {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
  return tx.user.findUnique({ where: { id } });
}
/**
 * Revokes every refresh family of a user, optionally keeping one (the current session).
 * @param {object} tx Prisma transaction.
 * @param {string} userId User id.
 * @param {Date} now Revocation time.
 * @param {string|null} [keepFamily] Family id to keep.
 * @returns {Promise<void>} Resolves when all rows are marked revoked and used.
 */
async function revokeSessions(tx, userId, now, keepFamily = null) {
  const where = { userId, kind: 'REFRESH', ...(keepFamily ? { familyId: { not: keepFamily } } : {}) };
  await tx.authToken.updateMany({ where, data: { revokedAt: now } });
  await tx.authToken.updateMany({ where: { ...where, usedAt: null }, data: { usedAt: now } });
}
/**
 * Revokes one refresh-token family (logout, reuse detection, session revoke).
 * @param {object} tx Prisma transaction.
 * @param {string} familyId Family id.
 * @param {Date} now Revocation time.
 * @returns {Promise<void>} Resolves when done; unknown families are a no-op.
 */
async function revokeFamily(tx, familyId, now) {
  await tx.authToken.updateMany({ where: { kind: 'REFRESH', familyId }, data: { revokedAt: now } });
  await tx.authToken.updateMany({ where: { kind: 'REFRESH', familyId, usedAt: null }, data: { usedAt: now } });
}
/**
 * Helpers that create refresh families and build token responses.
 * @param {object} config Config with jwtAccessSecret and refreshDerivationSecret.
 * @returns {{metadata:Function,response:Function,newFamily:Function}} Tools.
 */
function createSessionTools(config) {
  /**
   * Session metadata stored with each refresh token (hashed IP, truncated user agent).
   * @param {{userAgent:string|null,ip:string}} actor Actor from actorFrom(actor).
   * @returns {{userAgent:string|null,ipHash:string}} Row fields; the raw IP is never stored.
   */
  function metadata(actor) { return { userAgent: actor.userAgent ?? null,
    ipHash: hashIp(actor.ip || 'unknown', config.refreshDerivationSecret) }; }
  async function response(user, refreshToken, now, familyId) {
    return { accessToken: await issueAccessToken(user.id, familyId, config.jwtAccessSecret, now),
      refreshToken, expiresIn: ACCESS_SECONDS, user: publicUser(user) };
  }
  async function newFamily(tx, user, actor, now) {
    const id = randomUUID(), raw = initialRefreshToken();
    await tx.authToken.create({ data: { id, userId: user.id, kind: 'REFRESH', familyId: id,
      tokenHash: tokenHash(raw), expiresAt: new Date(now.getTime() + REFRESH_MS), createdAt: now, ...metadata(actor) } });
    return response(user, raw, now, id);
  }
  return { metadata, response, newFamily };
}
module.exports = { failure, accountFailure, publicUser, databaseNow, lockUser, revokeSessions, revokeFamily, createSessionTools };
