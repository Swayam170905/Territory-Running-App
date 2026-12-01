'use strict';
const { HTTP_STATUS } = require('../http/status');

const { randomUUID, randomBytes } = require('node:crypto');
const { hashPassword, verifyPassword } = require('./passwords');
const { REFRESH_MS, GRACE_MS, tokenHash, equalHashes,
  successorToken } = require('./tokens');

const MS_PER_SECOND = 1000;
/** Refresh-token lifetime in seconds (cookie Max-Age is the same span). */
const REFRESH_SECONDS = REFRESH_MS / MS_PER_SECOND;
/** Random bytes in the internal username (u_ + 28 hex characters). */
const USERNAME_RANDOM_BYTES = 14;
/** Interactive transaction timeout for auth writes. */
const AUTH_TX_TIMEOUT_MS = 10000;

const credentialsFailure = (reason) => ({ failure: {
  status: HTTP_STATUS.UNAUTHORIZED, code: 'AUTH_FAILED', message: 'Cannot register or sign in with these details.', reason,
} });
const refreshFailure = (reason, code = 'INVALID_REFRESH_TOKEN') => ({ failure: {
  status: HTTP_STATUS.UNAUTHORIZED, code, message: 'This session cannot be renewed. Please sign in again.', reason,
} });
const { accountFailure, publicUser, databaseNow, lockUser, revokeFamily, createSessionTools } = require('./session-core');
const { allocateDisplayName } = require('../profile/names');

/**
 * Password registration/login, refresh-token rotation with reuse detection, logout, and the cookie-session variants.
 * @param {{prisma:object,config:object}} deps Dependencies.
 * @returns {object} register, login, refresh, logout, familyOf, cookieLogin, cookieRefresh. Credential failures are generic (AUTH_FAILED) and returned, not thrown.
 */
function createAuthService({ prisma, config }) {
  const { metadata, response, newFamily } = createSessionTools(config);
  async function register(input, actor) {
    // No email pre-check: database uniqueness arbitrates simultaneous sign-ups.
    // Hash before the transaction for both new and existing email addresses.
    const passwordHash = await hashPassword(input.password);
    try {
      return await prisma.$transaction(async (tx) => {
        const now = await databaseNow(tx);
        const displayName = await allocateDisplayName(tx, input.displayName);
        const user = await tx.user.create({ data: {
          username: `u_${randomBytes(USERNAME_RANDOM_BYTES).toString('hex')}`, email: input.email,
          passwordHash, displayName,
          authIdentities: { create: { provider: 'PASSWORD', providerSubject: input.email,
            emailAtSignup: input.email, lastUsedAt: now } },
        } });
        return newFamily(tx, user, actor, now);
      }, { timeout: AUTH_TX_TIMEOUT_MS });
    } catch (error) {
      if (error.code === 'P2002') return credentialsFailure('registration_conflict');
      throw error;
    }
  }

  async function login(input, actor) {
    const identity = await prisma.authIdentity.findUnique({
      where: { provider_providerSubject: { provider: 'PASSWORD', providerSubject: input.email } },
      include: { user: true },
    });
    const observedHash = identity?.user.passwordHash;
    if (!await verifyPassword(input.password, observedHash)) {
      return credentialsFailure(identity ? 'password_mismatch' : 'identity_not_found');
    }
    const upgradedHash = observedHash.startsWith('scrypt$') ? null : await hashPassword(input.password);
    return prisma.$transaction(async (tx) => {
      const user = await lockUser(tx, identity.userId);
      const unavailable = accountFailure(user);
      if (unavailable) return unavailable;
      // Credentials may have been changed while password verification ran.
      if (user.passwordHash !== observedHash || !await tx.authIdentity.findFirst({
        where: { id: identity.id, userId: user.id, provider: 'PASSWORD', providerSubject: input.email },
      })) return credentialsFailure('credentials_changed');
      const now = await databaseNow(tx);
      if (upgradedHash) await tx.user.update({ where: { id: user.id }, data: { passwordHash: upgradedHash } });
      await tx.authIdentity.update({ where: { id: identity.id }, data: { lastUsedAt: now } });
      return newFamily(tx, user, actor, now);
    }, { timeout: AUTH_TX_TIMEOUT_MS });
  }

  async function refresh(raw, actor) {
    const digest = tokenHash(raw);
    const candidate = await prisma.authToken.findUnique({ where: { tokenHash: digest } });
    if (!candidate || candidate.kind !== 'REFRESH' || !equalHashes(digest, candidate.tokenHash)) {
      return refreshFailure('unknown_refresh');
    }
    return prisma.$transaction(async (tx) => {
      const user = await lockUser(tx, candidate.userId);
      const now = await databaseNow(tx);
      const parent = await tx.authToken.findUnique({ where: { id: candidate.id } });
      const unavailable = accountFailure(user);
      if (unavailable) {
        if (parent) await revokeFamily(tx, parent.familyId, now);
        return unavailable;
      }
      if (!parent || !equalHashes(digest, parent.tokenHash) || parent.revokedAt) return refreshFailure('revoked_refresh');
      if (parent.usedAt) {
        const age = now.getTime() - parent.usedAt.getTime();
        if (age < 0 || age > GRACE_MS || !parent.replacedById) {
          await revokeFamily(tx, parent.familyId, now);
          return refreshFailure('refresh_reuse', 'REFRESH_REUSED');
        }
        // One persisted grace redemption only. Further retries inside the window
        // fail without revoking a legitimate in-flight session.
        if (parent.graceReplayedAt) return refreshFailure('grace_already_consumed', 'REFRESH_RETRY_EXHAUSTED');
        const child = await tx.authToken.findUnique({ where: { id: parent.replacedById } });
        const recovered = successorToken(raw, parent.replacedById, config.refreshDerivationSecret);
        if (!child || child.kind !== 'REFRESH' || child.userId !== user.id ||
            child.familyId !== parent.familyId || !equalHashes(tokenHash(recovered), child.tokenHash)) {
          await revokeFamily(tx, parent.familyId, now);
          return refreshFailure('successor_integrity_failure');
        }
        if (child.revokedAt || child.usedAt || child.expiresAt <= now) return refreshFailure('successor_unavailable');
        await tx.authToken.update({ where: { id: parent.id }, data: { graceReplayedAt: now } });
        return response(user, recovered, now, parent.familyId);
      }
      if (parent.expiresAt <= now) {
        await revokeFamily(tx, parent.familyId, now);
        return refreshFailure('expired_refresh');
      }
      const successorId = randomUUID();
      const rawSuccessor = successorToken(raw, successorId, config.refreshDerivationSecret);
      await tx.authToken.create({ data: { id: successorId, userId: user.id, kind: 'REFRESH',
        tokenHash: tokenHash(rawSuccessor), familyId: parent.familyId,
        expiresAt: new Date(now.getTime() + REFRESH_MS), createdAt: now, ...metadata(actor) } });
      await tx.authToken.update({ where: { id: parent.id }, data: { usedAt: now, replacedById: successorId } });
      return response(user, rawSuccessor, now, parent.familyId);
    }, { timeout: AUTH_TX_TIMEOUT_MS });
  }

  async function logout(raw) {
    const digest = tokenHash(raw);
    const candidate = await prisma.authToken.findUnique({ where: { tokenHash: digest } });
    // Idempotent, even for unknown/expired tokens, with no account disclosure.
    if (!candidate || candidate.kind !== 'REFRESH' || !equalHashes(digest, candidate.tokenHash)) return;
    await prisma.$transaction(async (tx) => {
      await lockUser(tx, candidate.userId);
      await revokeFamily(tx, candidate.familyId, await databaseNow(tx));
    }, { timeout: AUTH_TX_TIMEOUT_MS });
  }
  /**
   * Family id of a refresh token (unique token_hash index).
   * @param {string} refreshToken Raw refresh token.
   * @returns {Promise<string|null>} Family id, or null when the token is unknown.
   */
  async function familyOf(refreshToken) {
    const row = await prisma.authToken.findUnique({ where: { tokenHash: tokenHash(refreshToken) }, select: { familyId: true, kind: true } });
    return row?.kind === 'REFRESH' ? row.familyId : null;
  }

  /**
   * Converts a login/refresh result into the cookie-session shape.
   * @param {object} result Result of login() or refresh().
   * @returns {Promise<object>} {user, refreshToken, familyId, expiresIn} or the unchanged failure.
   */
  async function toCookieSession(result) {
    if (result?.failure) return result;
    return { user: result.user, refreshToken: result.refreshToken, familyId: await familyOf(result.refreshToken), expiresIn: REFRESH_SECONDS };
  }

  /**
   * Password login for the cookie path; reuses login() so the session is an ordinary refresh family.
   * @param {{email:string,password:string}} input Validated credentials.
   * @param {object} actor Actor from actorFrom(actor).
   * @returns {Promise<object>} Cookie session or the generic AUTH_FAILED failure.
   */
  const cookieLogin = async (input, actor) => toCookieSession(await login(input, actor));

  /**
   * Rotates the refresh token held in the session cookie (same reuse detection as refresh()).
   * @param {string} raw Current refresh token from the cookie.
   * @param {object} actor Actor from actorFrom(actor).
   * @returns {Promise<object>} New cookie session or a refresh failure.
   */
  const cookieRefresh = async (raw, actor) => toCookieSession(await refresh(raw, actor));

  return { register, login, refresh, logout, familyOf, cookieLogin, cookieRefresh };
}

module.exports = { createAuthService, publicUser, accountFailure };
