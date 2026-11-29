import { initPush, requestPermission, registerForPush, addListener } from './push.js';
import { createVault } from '../auth/vault.js';

let pushSetup = null;
let permissionExplainerShown = false;
let _auth = null;

export function setAuthController(auth) { _auth = auth; }

function getAuth() {
  if (!_auth) throw Error('Auth controller not initialized. Call setAuthController first.');
  return _auth;
}

// Check if we should show the permission explainer (after first finished run)
export async function shouldShowPermissionExplainer() {
  const auth = getAuth();
  const vault = createVault(auth.storage);
  const session = await vault.restore();
  if (!session) return false;

  // Check if we've already shown it
  if (permissionExplainerShown) return false;

  // Check if the user has any completed runs
  try {
    const runs = await auth.api.request('/api/me/runs?limit=1&status=VALID');
    return runs.runs && runs.runs.length > 0;
  } catch {
    return false;
  }
}

export function markPermissionExplainerShown() {
  permissionExplainerShown = true;
}

// Set up push notifications: request permission, get token, register with server
export async function setupPushNotifications() {
  if (pushSetup) return pushSetup;

  pushSetup = (async () => {
    const auth = getAuth();
    const vault = createVault(auth.storage);
    const session = await vault.restore();
    if (!session) return false;

    // Check if push is enabled in preferences
    let prefs;
    try {
      prefs = await auth.api.request('/api/me/notification-preferences');
    } catch {
      // If we can't get preferences, don't register
      return false;
    }

    if (!prefs || prefs.pushEnabled !== true) return false;

    const initialized = await initPush();
    if (!initialized) return false;

    // Request permission
    const perm = await requestPermission();
    if (perm.receive !== 'granted') return false;

    // Register for push
    await registerForPush();

    // Listen for token registration
    addListener('registration', async (registration) => {
      const token = registration.value;
      if (token) {
        await registerTokenWithServer(token);
      }
    });

    // Listen for push received
    addListener('pushNotificationReceived', (notification) => {
      // Handle foreground notification - could show in-app banner
      console.log('Push received:', notification);
    });

    // Listen for push opened
    addListener('pushNotificationActionPerformed', async (action) => {
      // Handle tap on notification - navigate to relevant screen
      await handleNotificationTap(action.notification);
    });

    return true;
  })();

  return pushSetup;
}

async function registerTokenWithServer(token) {
  try {
    const auth = getAuth();
    await auth.api.request('/api/me/devices', {
      method: 'PUT',
      body: {
        token,
        platform: 'ANDROID',
        appVersion: __APP_VERSION__,
      },
    });
  } catch (error) {
    console.error('Failed to register push token:', error);
  }
}

async function handleNotificationTap(notification) {
  const data = notification.data || {};
  const type = data.type;
  const targetKind = data.targetKind;
  const targetId = data.targetId;

  // Navigate based on notification type
  const auth = getAuth();
  switch (type) {
    case 'KUDOS':
    case 'COMMENT':
      if (targetKind === 'run' && targetId) {
        auth.navigate(`/run/history/${targetId}`);
      } else {
        auth.navigate('/notifications');
      }
      break;
    case 'FOLLOWER':
      if (targetKind === 'user' && targetId) {
        auth.navigate(`/runners/${targetId}`);
      } else {
        auth.navigate('/community');
      }
      break;
    case 'FOLLOW_REQUEST':
      auth.navigate('/community/requests');
      break;
    case 'TEAM':
      if (targetKind === 'team' && targetId) {
        auth.navigate(`/team/${targetId}`);
      } else {
        auth.navigate('/community');
      }
      break;
    case 'CHALLENGE':
      if (targetKind === 'challenge' && targetId) {
        auth.navigate(`/challenges/${targetId}`);
      } else {
        auth.navigate('/community');
      }
      break;
    case 'GOAL':
      auth.navigate(targetKind === 'gear' ? '/you/gear' : '/goals');
      break;
    case 'SEASON_ENDED':
      auth.navigate('/stats');
      break;
    case 'HEX_LOST':
      auth.navigate('/map');
      break;
    default:
      auth.navigate('/notifications');
  }
}

// Unregister push token on sign out
export async function unregisterPushToken() {
  const auth = getAuth();
  const vault = createVault(auth.storage);
  const session = await vault.restore();
  if (!session) return;

  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    await PushNotifications.unregister();
  } catch {
    // Ignore errors
  }
}

// Call this when user finishes their first run
export async function maybeShowPermissionExplainer() {
  if (await shouldShowPermissionExplainer()) {
    markPermissionExplainerShown();
    return true;
  }
  return false;
}