'use strict';
const { z } = require('zod');
const { currentAccount, publicError } = require('../profile/common');

const TYPES = ['hexLost', 'kudos', 'comment', 'follower', 'team', 'challenge', 'goal', 'season'];
const DEFAULTS = { pushEnabled: true, hexLost: true, kudos: true, comment: true, follower: true, team: true, challenge: true, goal: true, season: true,
  quietStartMin: null, quietEndMin: null, utcOffsetMin: 330 };
const minute = z.number().int().min(0).max(1439);
const patchSchema = z.strictObject({
  pushEnabled: z.boolean().optional(), ...Object.fromEntries(TYPES.map((t) => [t, z.boolean().optional()])),
  quietStartMin: minute.nullable().optional(), quietEndMin: minute.nullable().optional(),
  utcOffsetMin: z.number().int().min(-840).max(840).optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'empty' });

const dto = (row) => ({ ...DEFAULTS, ...(row ? Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, row[k]])) : {}) });

// True when `now` falls inside the user's quiet window (their local clock = UTC + utcOffsetMin). Wraps midnight.
function inQuietHours(prefs, now) {
  const { quietStartMin: start, quietEndMin: end } = prefs || {};
  if (start == null || end == null) return false;
  const local = (((now.getUTCHours() * 60 + now.getUTCMinutes() + (prefs.utcOffsetMin ?? 330)) % 1440) + 1440) % 1440;
  return start < end ? local >= start && local < end : local >= start || local < end;
}

function createPreferenceService({ prisma }) {
  const tx = (req, task) => prisma.$transaction(async (t) => task(t, await currentAccount(t, req)), { timeout: 20000 });
  const get = (req) => tx(req, async (t, user) => dto(await t.notificationPreference.findUnique({ where: { userId: user.id } })));
  const patch = (req, input) => tx(req, async (t, user) => {
    const current = dto(await t.notificationPreference.findUnique({ where: { userId: user.id } }));
    const next = { ...current, ...input };
    // The window is either fully set or fully cleared, and an empty (start == end) window is meaningless.
    if ((next.quietStartMin === null) !== (next.quietEndMin === null) || (next.quietStartMin !== null && next.quietStartMin === next.quietEndMin)) {
      throw publicError(400, 'INVALID_INPUT', 'Quiet hours need a start and a different end time.');
    }
    const row = await t.notificationPreference.upsert({ where: { userId: user.id }, create: { userId: user.id, ...next }, update: input });
    return dto(row);
  });
  return { get, patch };
}
module.exports = { createPreferenceService, patchSchema, inQuietHours, DEFAULTS, TYPES };
