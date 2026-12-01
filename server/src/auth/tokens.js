'use strict';

const { createHash, createHmac, randomBytes, timingSafeEqual } = require('node:crypto');
const { isRefreshToken } = require('./validation');

const ACCESS_SECONDS = 15 * 60;
const MS_PER_SECOND = 1000;
const MS_PER_DAY = 24 * 60 * 60 * MS_PER_SECOND;
/** Refresh tokens last 30 days. */
const REFRESH_MS = 30 * MS_PER_DAY;
/** One retried rotation is accepted within 10 seconds (flaky mobile networks). */
const GRACE_MS = 10 * MS_PER_SECOND;
const TOKEN_BYTES = 32;
const MAX_ACCESS_TOKEN_LENGTH = 2048;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const jose = import('jose');

/**
 * SHA-256 of a token; only hashes are stored.
 * @param {string} value Raw token.
 * @returns {string} 64-character hex digest.
 */
function tokenHash(value) { return createHash('sha256').update(value).digest('hex'); }
/**
 * Constant-time comparison of two hex SHA-256 digests.
 * @param {unknown} first First digest.
 * @param {unknown} second Second digest.
 * @returns {boolean} False for anything that is not two valid 64-hex strings.
 */
function equalHashes(first, second) {
  return typeof first === 'string' && typeof second === 'string' &&
    /^[a-f0-9]{64}$/.test(first) && /^[a-f0-9]{64}$/.test(second) &&
    timingSafeEqual(Buffer.from(first, 'hex'), Buffer.from(second, 'hex'));
}
/**
 * New random refresh/action token.
 * @returns {string} 32 random bytes as base64url (43 characters).
 */
function initialRefreshToken() { return randomBytes(TOKEN_BYTES).toString('base64url'); }
/**
 * Deterministic successor of a refresh token, so a lost rotation response can be replayed once within the grace window.
 * @param {string} parentToken Current refresh token.
 * @param {string} successorId UUID of the successor row.
 * @param {string} secret REFRESH_TOKEN_DERIVATION_SECRET.
 * @returns {string} base64url HMAC. Throws on malformed input.
 */
function successorToken(parentToken, successorId, secret) {
  if (!isRefreshToken(parentToken) || !UUID.test(successorId)) throw new Error('Invalid internal rotation input.');
  // The fresh successor row UUID is persisted as parent.replaced_by_id.
  // JSON array encoding is unambiguous, with a fixed version/domain label.
  return createHmac('sha256', secret)
    .update(JSON.stringify(['refresh-successor-v1', parentToken, successorId]))
    .digest('base64url');
}
/**
 * Keyed hash of an IP address; raw IPs are never stored.
 * @param {string} ip IP address.
 * @param {string} secret Derivation secret.
 * @returns {string} Hex HMAC.
 */
function hashIp(ip, secret) {
  return createHmac('sha256', secret).update(JSON.stringify(['ip-hash-v1', ip])).digest('hex');
}
/**
 * Signs a 15-minute HS256 access JWT with claims sub (user) and sid (refresh family).
 * @param {string} userId User UUID.
 * @param {string} familyId Refresh family UUID.
 * @param {string} secret JWT_ACCESS_SECRET.
 * @param {Date} now Issue time.
 * @returns {Promise<string>} Compact JWT. Throws on non-UUID ids.
 */
async function issueAccessToken(userId, familyId, secret, now) {
  const { SignJWT } = await jose;
  const issued = Math.floor(now.getTime() / MS_PER_SECOND);
  if (!UUID.test(userId) || !UUID.test(familyId)) throw new Error('Invalid session identifiers.');
  return new SignJWT({ sid: familyId }).setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId).setIssuedAt(issued).setExpirationTime(issued + ACCESS_SECONDS)
    .sign(new TextEncoder().encode(secret));
}
/**
 * Verifies an access JWT: HS256 only, exact claim set, exact 15-minute lifetime.
 * @param {string} token Compact JWT.
 * @param {string} secret JWT_ACCESS_SECRET.
 * @param {Date} now Current time.
 * @returns {Promise<{userId:string,familyId:string}>} Claims. Rejects on any failure (caller answers 401).
 */
async function verifyAccessToken(token, secret, now) {
  if (typeof token !== 'string' || token.length > MAX_ACCESS_TOKEN_LENGTH) throw new Error('Invalid access token.');
  const { jwtVerify } = await jose;
  const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
    algorithms: ['HS256'], typ: 'JWT', requiredClaims: ['sub', 'sid', 'iat', 'exp'],
    currentDate: now, maxTokenAge: ACCESS_SECONDS,
  });
  if (Object.keys(payload).sort().join(',') !== 'exp,iat,sid,sub' || !UUID.test(payload.sub) || !UUID.test(payload.sid) ||
      !Number.isInteger(payload.iat) || !Number.isInteger(payload.exp) || payload.exp - payload.iat !== ACCESS_SECONDS) {
    throw new Error('Invalid access claims.');
  }
  return { userId: payload.sub, familyId: payload.sid };
}

module.exports = { ACCESS_SECONDS, REFRESH_MS, GRACE_MS, tokenHash, equalHashes,
  initialRefreshToken, successorToken, hashIp, issueAccessToken, verifyAccessToken };
