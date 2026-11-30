'use strict';
const { z } = require('zod');
const { currentAccount } = require('../profile/common');

const MAX_DEVICES = 5;
const token = z.string().regex(/^[A-Za-z0-9_:.-]{20,255}$/);
const registerSchema = z.strictObject({ token, platform: z.literal('ANDROID').optional(), appVersion: z.string().regex(/^[0-9A-Za-z._-]{1,20}$/) });
const unregisterSchema = z.strictObject({ token });

function createDeviceService({ prisma, clock = () => new Date() }) {
  const tx = (req, task) => prisma.$transaction(async (t) => task(t, await currentAccount(t, req)), { timeout: 20000 });
  async function upsert(t, userId, input, now) {
    const data = { userId, platform: input.platform || 'ANDROID', appVersion: input.appVersion, lastSeenAt: now };
    return t.device.upsert({ where: { fcmToken: input.token }, create: { fcmToken: input.token, ...data }, update: data });
  }
  // A token identifies one app install. If it was registered by someone else (shared phone, account switch) it moves to this account.
  const register = (req, input) => tx(req, async (t, user) => {
    const now = clock();
    try { await upsert(t, user.id, input, now); }
    catch (e) {
      if (e.code !== 'P2002') throw e;
      await t.device.updateMany({ where: { fcmToken: input.token }, data: { userId: user.id, appVersion: input.appVersion, lastSeenAt: now } });
    }
    const all = await t.device.findMany({ where: { userId: user.id }, orderBy: [{ lastSeenAt: 'desc' }, { createdAt: 'desc' }], select: { id: true } });
    if (all.length > MAX_DEVICES) await t.device.deleteMany({ where: { id: { in: all.slice(MAX_DEVICES).map((d) => d.id) } } });
    return { registered: true };
  });
  // Only the owner's own row can be removed; an unknown or foreign token is reported the same way (nothing to do).
  const unregister = (req, input) => tx(req, async (t, user) => {
    await t.device.deleteMany({ where: { fcmToken: input.token, userId: user.id } });
    return { registered: false };
  });
  return { register, unregister };
}
module.exports = { createDeviceService, registerSchema, unregisterSchema, MAX_DEVICES };
