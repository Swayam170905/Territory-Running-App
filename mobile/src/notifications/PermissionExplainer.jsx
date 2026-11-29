import { useState, useEffect } from 'react';
import { useAuth } from '../auth/context.jsx';
import { Button, Dialog, Section } from '../ui/index.jsx';
import { requestPermission, registerForPush } from './push.js';
import { setupPushNotifications } from './service.js';

export function PushPermissionExplainer({ onClose }) {
  useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleAllow() {
    setBusy(true);
    setError('');
    try {
      const perm = await requestPermission();
      if (perm.receive !== 'granted') {
        setError('Permission was not granted. You can enable it later in Settings / Notifications.');
        return;
      }
      await registerForPush();
      // Re-setup to register token with server
      await setupPushNotifications();
      onClose(true);
    } catch {
      setError('Could not enable push notifications. Try again later.');
    } finally {
      setBusy(false);
    }
  }

  async function handleNotNow() {
    onClose(false);
  }

  return (
    <Dialog title="Get notified when it matters" onClose={handleNotNow}>
      <p className="dialog-text">
        Enable push notifications to get real-time updates when someone gives you kudos, comments on your run,
        or follows you even when the app is closed.
      </p>
      <p className="dialog-text small">
        You can change this anytime in Settings / Notifications. Your in-app notification feed always works.
      </p>
      {error && <p className="dialog-error">{error}</p>}
      <div className="dialog-actions">
        <Button variant="secondary" disabled={busy} onClick={handleNotNow}>Not now</Button>
        <Button disabled={busy} onClick={handleAllow}>{busy ? 'Enabling...' : 'Allow notifications'}</Button>
      </div>
    </Dialog>
  );
}

// Hook to show the explainer after first run
export function usePushPermissionExplainer() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    // Check if we should show it
    checkAndShow();
  }, []);

  async function checkAndShow() {
    const { shouldShowPermissionExplainer } = await import('./service.js');
    if (await shouldShowPermissionExplainer()) {
      setShow(true);
    }
  }

  return { show, setShow };
}