'use strict';
// Firebase Cloud Messaging sender (HTTP v1) using only built-in modules (node:crypto, global fetch).
// Off unless config.fcm is set; then it sends nothing and the app works without push.
// Never logs tokens, titles, bodies, names or service-account data: only fixed event labels and status codes.
const crypto = require('node:crypto');
const { inQuietHours } = require('./preferences');
const { splitBody } = require('./refs');

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const MAX_PUSH_PER_HOUR = 30;
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

function createPushService({ prisma, config, logger = console.info, fetchImpl = globalThis.fetch, clock = () => new Date(), delaysMs = [300, 1500, 5000], sendUrl, tokenUrl = TOKEN_URL }) {
  const fcm = config.fcm || null;
  const enabled = Boolean(fcm);
  const inflight = new Set();
  const recent = new Map(); // userId -> push timestamps within the last hour (in-memory flood guard)
  let cached = null;
  const log = (event, extra = {}) => logger(JSON.stringify({ level: 'info', time: clock().toISOString(), event, ...extra }));

  async function accessToken() {
    const now = Math.floor(clock().getTime() / 1000);
    if (cached && cached.exp - 60 > now) return cached.value;
    const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: fcm.clientEmail, scope: SCOPE, aud: tokenUrl, iat: now, exp: now + 3600 })}`;
    const signature = crypto.sign('RSA-SHA256', Buffer.from(unsigned), fcm.privateKey).toString('base64url');
    const res = await fetchImpl(tokenUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }), signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw Object.assign(new Error('auth'), { stage: 'auth', status: res.status });
    const json = await res.json();
    if (typeof json.access_token !== 'string') throw Object.assign(new Error('auth'), { stage: 'auth', status: 0 });
    cached = { value: json.access_token, exp: now + Math.min(Number(json.expires_in) || 3600, 3600) };
    return cached.value;
  }

  const isDeadToken = (status, body) => {
    const err = body?.error;
    if (status === 404 || err?.status === 'NOT_FOUND') return true;
    const codes = (err?.details || []).map((d) => d?.errorCode);
    if (codes.includes('UNREGISTERED')) return true;
    return status === 400 && err?.status === 'INVALID_ARGUMENT' &&
      (err.details || []).some((d) => (d?.fieldViolations || []).some((v) => /token/i.test(v?.field || '')));
  };

  // Returns 'sent' | 'dead' | 'failed'.
  async function sendOne(deviceToken, message) {
    const url = sendUrl || `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(fcm.projectId)}/messages:send`;
    const res = await fetchImpl(url, { method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${await accessToken()}` },
      body: JSON.stringify({ message: { token: deviceToken, ...message } }) });
    if (res.ok) return 'sent';
    let body = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    if (isDeadToken(res.status, body)) return 'dead';
    if (res.status === 401 || res.status === 403) cached = null;
    log('push_send_failed', { status: res.status });
    return 'failed';
  }

  function underFloodCap(userId) {
    const now = clock().getTime(), list = (recent.get(userId) || []).filter((t) => now - t < 3600000);
    if (list.length >= MAX_PUSH_PER_HOUR) { recent.set(userId, list); return false; }
    list.push(now); recent.set(userId, list);
    if (recent.size > 5000) for (const [k, v] of recent) if (!v.some((t) => now - t < 3600000)) recent.delete(k);
    return true;
  }

  // Delivers one stored notification. Returns a short status string (used by tests); never throws.
  async function deliver(notificationId) {
    if (!enabled) return 'off';
    try {
      const n = await prisma.notification.findUnique({ where: { id: notificationId }, select: { id: true, userId: true, type: true, title: true, body: true, readAt: true,
        user: { select: { deletionAt: true, suspendedAt: true, notificationPreferences: true } } } });
      if (!n) return 'missing';
      if (n.readAt || n.user.deletionAt || n.user.suspendedAt) return 'skipped';
      const prefs = n.user.notificationPreferences;
      if (prefs?.pushEnabled === false) return 'push_off';
      if (inQuietHours(prefs, clock())) return 'quiet';
      const devices = await prisma.device.findMany({ where: { userId: n.userId }, select: { fcmToken: true } });
      if (!devices.length) return 'no_device';
      if (!underFloodCap(n.userId)) return 'capped';
      const { text, target } = splitBody(n.body);
      // A live overtake ping (HEX_LOST row targeting the map) is announced to the app as HEX_LOST_LIVE.
      const type = n.type === 'HEX_LOST' && target?.kind === 'map' ? 'HEX_LOST_LIVE' : n.type;
      const data = { type, notificationId: n.id, ...(target ? { targetKind: target.kind, targetId: target.id } : {}) };
      const message = { notification: { title: n.title, ...(text ? { body: text } : {}) }, data, android: { priority: 'NORMAL', notification: { channel_id: 'default' } } };
      let sent = 0;
      for (const device of devices) {
        const result = await sendOne(device.fcmToken, message);
        if (result === 'sent') sent += 1;
        else if (result === 'dead') await prisma.device.deleteMany({ where: { fcmToken: device.fcmToken } });
      }
      return sent ? 'sent' : 'failed';
    } catch (e) {
      log('push_error', { stage: e?.stage || 'unknown', status: e?.status ?? null });
      return 'failed';
    }
  }

  // Called while the request transaction may still be open: wait until the row is visible (committed) before sending.
  // A rolled-back notification never appears and is dropped after the last attempt.
  function schedule(notificationId) {
    if (!enabled) return;
    const task = (async () => {
      for (const delay of delaysMs) {
        await new Promise((resolve) => setTimeout(resolve, delay));
        const status = await deliver(notificationId);
        if (status !== 'missing') return;
      }
    })().finally(() => inflight.delete(task));
    inflight.add(task);
  }
  const drain = async () => { while (inflight.size) await Promise.allSettled([...inflight]); };
  return { enabled, deliver, schedule, drain };
}
module.exports = { createPushService };
