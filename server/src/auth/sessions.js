'use strict';
const {HTTP_STATUS}=require('../http/status');
const { failure, accountFailure, databaseNow, lockUser, revokeFamily } = require('./session-core');
/**
 * Coarse "OS / browser" label for the sessions screen; never the raw user agent.
 * @param {string|null} agent Stored user agent.
 * @returns {string} Label such as "Android / Chrome", or "Unknown device".
 */
function deviceLabel(agent) {
  const text = agent || '';
  if (/TerritoryRunApp|Capacitor|; wv\)/i.test(text)) return 'Android App';
  const os = /Android/i.test(text) ? 'Android' : /iPhone|iPad/i.test(text) ? 'iOS' : /Macintosh|Mac OS/i.test(text) ? 'Mac' : /Windows/i.test(text) ? 'Windows' : 'Device';
  const browser = /Edg\//.test(text) ? 'Edge' : /Chrome\//.test(text) ? 'Chrome' : /Firefox\//.test(text) ? 'Firefox' : /Safari\//.test(text) ? 'Safari' : 'Browser';
  return text ? `${os} / ${browser}` : 'Unknown device';
}
/**
 * Lists and revokes the signed-in user's sessions (refresh-token families).
 * @param {object} prisma Prisma client.
 * @returns {{list:Function,revoke:Function}} Service; revoke returns a 404 failure for another user's family.
 */
function createSessionService(prisma) {
  async function list(actor) {
    const rows = await prisma.$queryRaw`
      SELECT family_id AS id, min(created_at) AS "createdAt",
        max(COALESCE(used_at, created_at)) AS "lastUsedAt",
        (array_agg(user_agent ORDER BY created_at DESC, id DESC))[1] AS agent
      FROM auth_tokens WHERE user_id = ${actor.authUser.id}::uuid AND kind = 'REFRESH'
      GROUP BY family_id
      HAVING bool_or(used_at IS NULL AND revoked_at IS NULL AND expires_at > clock_timestamp())
      ORDER BY min(created_at) DESC`;
    return { sessions: rows.map(({ agent, ...row }) => ({ ...row, deviceLabel: deviceLabel(agent), current: row.id === actor.authSessionId })) };
  }
  async function revoke(id, actor) {
    return prisma.$transaction(async tx => {
      const user = await lockUser(tx, actor.authUser.id);
      const unavailable = accountFailure(user); if (unavailable) return unavailable;
      const row = await tx.authToken.findFirst({ where: { userId: user.id, familyId: id, kind: 'REFRESH' } });
      if (!row) return failure(HTTP_STATUS.NOT_FOUND, 'SESSION_NOT_FOUND', 'The session was not found.');
      await revokeFamily(tx, id, await databaseNow(tx));
      return null;
    });
  }
  return { list, revoke };
}
module.exports = { createSessionService, deviceLabel };
