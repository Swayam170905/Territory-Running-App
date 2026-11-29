import { Capacitor } from '@capacitor/core';

let pushNotifications = null;
let isInitialized = false;

export async function initPush() {
  if (isInitialized) return true;
  if (Capacitor.getPlatform() !== 'android') return false;
  try {
    pushNotifications = (await import('@capacitor/push-notifications')).PushNotifications;
    isInitialized = true;
    return true;
  } catch {
    // Plugin not available (no google-services.json)
    return false;
  }
}

export async function requestPermission() {
  if (!isInitialized) await initPush();
  if (!pushNotifications) return { receive: 'denied' };
  try {
    return await pushNotifications.requestPermissions();
  } catch {
    return { receive: 'denied' };
  }
}

export async function registerForPush() {
  if (!isInitialized) await initPush();
  if (!pushNotifications) return null;
  try {
    await pushNotifications.register();
    return true;
  } catch {
    return false;
  }
}

export function addListener(eventName, callback) {
  if (!pushNotifications) return { remove: () => {} };
  return pushNotifications.addListener(eventName, callback);
}

export async function getDeliveredNotifications() {
  if (!isInitialized) await initPush();
  if (!pushNotifications) return [];
  try {
    return await pushNotifications.getDeliveredNotifications();
  } catch {
    return [];
  }
}

export async function removeAllDeliveredNotifications() {
  if (!isInitialized) await initPush();
  if (!pushNotifications) return;
  try {
    await pushNotifications.removeAllDeliveredNotifications();
  } catch {
    // ignore
  }
}