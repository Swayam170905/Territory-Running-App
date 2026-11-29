import { Capacitor } from '@capacitor/core';

// Push needs the owner's Firebase file (android/app/google-services.json). vite.config.js decides at build
// time whether it was present (__PUSH_CONFIGURED__). Without it Firebase is never initialised and the native
// PushNotifications.register() would throw and kill the app, so nothing here may reach the plugin unless the
// build says push is configured. MainActivity also swaps in a safe stub plugin as a native backstop.
const BUILD_CONFIGURED = typeof __PUSH_CONFIGURED__ !== 'undefined' && __PUSH_CONFIGURED__ === true;
let override = null;
let plugin = null;

// Test seam: { configured, platform, plugin }. Pass null to restore the build defaults.
export function setPushEnvironment(next) { override = next; plugin = null; }

export function isPushAvailable() {
  const configured = override?.configured ?? BUILD_CONFIGURED;
  const platform = override?.platform ?? Capacitor.getPlatform();
  return configured === true && platform === 'android';
}

async function loadPlugin() {
  if (!isPushAvailable()) return null;
  if (plugin) return plugin;
  try {
    plugin = override?.plugin ?? (await import('@capacitor/push-notifications')).PushNotifications;
  } catch {
    plugin = null;
  }
  return plugin;
}

export async function initPush() { return Boolean(await loadPlugin()); }

// Never prompts. 'granted' | 'denied' | 'prompt' | 'unavailable'.
export async function checkPermission() {
  const push = await loadPlugin();
  if (!push) return 'unavailable';
  try { return (await push.checkPermissions()).receive || 'denied'; } catch { return 'denied'; }
}

export async function requestPermission() {
  const push = await loadPlugin();
  if (!push) return { receive: 'denied' };
  try { return await push.requestPermissions(); } catch { return { receive: 'denied' }; }
}

export async function registerForPush() {
  const push = await loadPlugin();
  if (!push) return false;
  try { await push.register(); return true; } catch { return false; }
}

// The server sends with android.notification.channel_id 'default'; without this channel Android files every
// push under "Miscellaneous".
export async function ensureDefaultChannel() {
  const push = await loadPlugin();
  if (!push?.createChannel) return false;
  try { await push.createChannel({ id: 'default', name: 'Territory Run', description: 'Kudos, comments, followers and territory', importance: 3, visibility: 0 }); return true; } catch { return false; }
}

export async function unregisterPush() {
  const push = await loadPlugin();
  if (!push) return false;
  try { await push.unregister(); return true; } catch { return false; }
}

export async function addListener(eventName, callback) {
  const push = await loadPlugin();
  if (!push) return { remove: () => {} };
  try { return await push.addListener(eventName, callback); } catch { return { remove: () => {} }; }
}

export async function getDeliveredNotifications() {
  const push = await loadPlugin();
  if (!push) return [];
  try { return (await push.getDeliveredNotifications()).notifications || []; } catch { return []; }
}

export async function removeAllDeliveredNotifications() {
  const push = await loadPlugin();
  if (!push) return;
  try { await push.removeAllDeliveredNotifications(); } catch { /* nothing to clear */ }
}
