import { isPushAvailable, checkPermission, requestPermission, registerForPush, unregisterPush, addListener, ensureDefaultChannel } from './push.js';

let _auth = null;
let pushSetup = null;
let listening = null;
let lastToken = null;
const subscribers = new Set();

export const EXPLAINER_KEY = 'tr.push.explainer';
export const ELIGIBLE_KEY = 'tr.push.eligible';
// "Not now" or the close button keeps the explainer away for about six months.
export const EXPLAINER_SNOOZE_MS = 180 * 24 * 60 * 60 * 1000;

export function setAuthController(auth) { _auth = auth; }
const signedIn = () => _auth?.getSnapshot?.().status === 'authenticated';

function read(key) { try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; } }
function write(key, value) { try { globalThis.localStorage?.setItem(key, value); } catch { /* storage blocked: the explainer may show again */ } }

export function explainerRecord() {
  try { const value = JSON.parse(read(EXPLAINER_KEY) || 'null'); return value && typeof value.at === 'number' ? value : null; } catch { return null; }
}

// outcome: 'dismissed' (Not now, close, back, scrim) | 'allowed' | 'denied'
export function recordExplainerOutcome(outcome, now = Date.now()) {
  write(EXPLAINER_KEY, JSON.stringify({ outcome, at: now }));
  for (const listener of subscribers) listener();
}

export function subscribeExplainer(listener) { subscribers.add(listener); return () => subscribers.delete(listener); }

// Called by the run controller after a run was finished on the server.
export function noteRunFinished() {
  if (!isPushAvailable()) return;
  write(ELIGIBLE_KEY, '1');
  for (const listener of subscribers) listener();
}

// The explainer shows once, after the first finished run, only when push exists in this build and the
// system would still show a prompt. A dismissal is remembered for EXPLAINER_SNOOZE_MS; allow/deny forever.
export async function shouldShowPermissionExplainer(now = Date.now()) {
  if (!isPushAvailable() || !signedIn()) return false;
  if (read(ELIGIBLE_KEY) !== '1') return false;
  const record = explainerRecord();
  if (record && (record.outcome !== 'dismissed' || now - record.at < EXPLAINER_SNOOZE_MS)) return false;
  const permission = await checkPermission();
  if (permission === 'granted') { setupPushNotifications().catch(() => {}); return false; }
  return permission === 'prompt' || permission === 'prompt-with-rationale';
}

// Kept for older callers: true when the explainer should appear now.
export async function maybeShowPermissionExplainer() { noteRunFinished(); return shouldShowPermissionExplainer(); }

async function listen() {
  if (listening) return listening;
  listening = Promise.all([
    addListener('registration', registration => { if (registration?.value) registerTokenWithServer(registration.value); }),
    addListener('registrationError', () => { pushSetup = null; }),
    addListener('pushNotificationActionPerformed', action => handleNotificationTap(action?.notification)),
  ]);
  return listening;
}

// Registers this install for push. Never shows the system prompt unless `prompt` is true (the explainer's
// Allow button). `enable` turns the account's push preference back on when the user just asked for push.
export async function setupPushNotifications({ prompt = false, enable = false } = {}) {
  if (!isPushAvailable() || !signedIn()) return false;
  if (pushSetup && !prompt) return pushSetup;
  const attempt = (async () => {
    let prefs;
    try { prefs = await _auth.api.request('/api/me/notification-preferences'); } catch { return false; }
    if (prefs?.pushEnabled !== true) {
      if (!enable) return false;
      try { await _auth.api.request('/api/me/notification-preferences', { method: 'PATCH', body: { pushEnabled: true } }); } catch { return false; }
    }
    const permission = prompt ? (await requestPermission()).receive : await checkPermission();
    if (permission !== 'granted') return false;
    await listen();
    await ensureDefaultChannel();
    return registerForPush();
  })();
  pushSetup = attempt;
  const ok = await attempt.catch(() => false);
  if (!ok && pushSetup === attempt) pushSetup = null;
  return ok;
}

async function registerTokenWithServer(token) {
  lastToken = token;
  if (!signedIn()) return;
  try {
    await _auth.api.request('/api/me/devices', { method: 'PUT', body: { token, platform: 'ANDROID', appVersion: __APP_VERSION__ } });
  } catch { /* retried on the next sign-in or app start */ }
}

export function routeForNotification(data = {}) {
  const { type, targetKind, targetId } = data;
  switch (type) {
    case 'KUDOS': case 'COMMENT': return targetKind === 'run' && targetId ? `/run/history/${targetId}` : '/notifications';
    case 'FOLLOWER': return targetKind === 'user' && targetId ? `/runners/${targetId}` : '/community';
    case 'FOLLOW_REQUEST': return '/community/requests';
    case 'TEAM': return '/community';
    case 'CHALLENGE': return targetKind === 'challenge' && targetId ? `/challenges/${targetId}` : '/community';
    case 'GOAL': return targetKind === 'gear' ? '/you/gear' : '/goals';
    case 'SEASON_ENDED': return targetKind === 'season' && targetId ? `/season/${targetId}` : '/seasons';
    case 'HEX_LOST': case 'HEX_LOST_LIVE': return '/map';
    default:
      if (targetId && targetKind === 'run') return `/run/history/${targetId}`;
      if (targetId && targetKind === 'user') return `/runners/${targetId}`;
      if (targetId && targetKind === 'challenge') return `/challenges/${targetId}`;
      if (targetKind === 'goal') return '/goals';
      if (targetKind === 'gear') return '/you/gear';
      return '/notifications';
  }
}

function handleNotificationTap(notification) {
  const target = routeForNotification(notification?.data || {});
  _auth?.navigate?.(signedIn() ? target : '/login');
}

// Sign-out: forget this install on the server while the session still exists, then drop the token.
// Bounded so an offline sign-out never waits on it.
export async function unregisterPushToken({ timeoutMs = 4000 } = {}) {
  pushSetup = null;
  if (!isPushAvailable()) return;
  const token = lastToken;
  lastToken = null;
  const work = (async () => {
    if (token && signedIn()) { try { await _auth.api.request('/api/me/devices/unregister', { method: 'POST', body: { token } }); } catch { /* server prunes stale tokens */ } }
    await unregisterPush();
  })();
  await Promise.race([work, new Promise(resolve => setTimeout(resolve, timeoutMs))]);
}

// Test helper: forget cached setup state between cases.
export function resetPushServiceForTests() { pushSetup = null; listening = null; lastToken = null; subscribers.clear(); }
