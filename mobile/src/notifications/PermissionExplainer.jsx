import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { Button, InlineNotice, Sheet } from '../ui/index.jsx';
import { checkPermission, isPushAvailable } from './push.js';
import { recordExplainerOutcome, setupPushNotifications, shouldShowPermissionExplainer, subscribeExplainer } from './service.js';

// Shown once, after the first finished run, and only in builds that have push (see push.js).
export function PushPermissionExplainer({ onClose }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [denied, setDenied] = useState(false);
  const mounted = useRef(true), working = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const dismiss = useCallback(() => {
    if (working.current) return;
    if (!denied) recordExplainerOutcome('dismissed');
    onClose(false);
  }, [denied, onClose]);

  async function allow() {
    if (working.current) return;
    working.current = true; setBusy(true); setError('');
    try {
      const ok = await setupPushNotifications({ prompt: true, enable: true });
      const permission = await checkPermission();
      if (!mounted.current) return;
      if (permission === 'granted' && ok) { recordExplainerOutcome('allowed'); onClose(true); return; }
      if (permission === 'denied') {
        recordExplainerOutcome('denied'); setDenied(true);
        setError('Notifications are off. You can turn them on later in your phone’s settings for Territory Run.');
        return;
      }
      setError('Couldn’t turn on notifications. Check your connection and try again.');
    } catch {
      if (mounted.current) setError('Couldn’t turn on notifications. Try again later.');
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <Sheet title="Get notified when it matters" onClose={dismiss}>
    <div className="stack">
      <p>Hear about kudos, comments, new followers and lost territory, even when the app is closed.</p>
      <p className="small">You can change this any time in Settings &gt; Notifications. Your in-app notifications always work.</p>
      {error && <InlineNotice error>{error}</InlineNotice>}
      {!denied && <Button block loading={busy} disabled={busy} onClick={allow}>{busy ? 'Turning on…' : 'Allow notifications'}</Button>}
      <Button block variant={denied ? 'primary' : 'secondary'} disabled={busy} onClick={dismiss}>{denied ? 'Close' : 'Not now'}</Button>
    </div>
  </Sheet>;
}

// Decides when the explainer is visible: re-checked on mount and whenever a run finishes or an outcome is saved.
export function usePushPermissionExplainer({ enabled = true } = {}) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!enabled || !isPushAvailable()) { setShow(false); return undefined; }
    let active = true, check = 0;
    const evaluate = () => {
      const current = ++check;
      shouldShowPermissionExplainer().then(value => { if (active && current === check) setShow(value); }).catch(() => { if (active) setShow(false); });
    };
    evaluate();
    const stop = subscribeExplainer(evaluate);
    return () => { active = false; stop(); };
  }, [enabled]);
  return { show, close: useCallback(() => setShow(false), []) };
}

// Mounted by App while signed in. Never interrupts the live recorder or the run summary.
export function PushPermissionExplainerHost() {
  const location = useLocation();
  const { show, close } = usePushPermissionExplainer();
  if (!show || location.pathname === '/run' || location.pathname === '/run/summary') return null;
  return <PushPermissionExplainer onClose={close}/>;
}
