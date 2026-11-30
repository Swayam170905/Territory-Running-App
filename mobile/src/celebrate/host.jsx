// Mounted once for a signed-in runner (lazy). Shows whatever the celebration manager has queued, loading the
// takeover chunk only then, and checks once per app open whether a season ended since this phone last showed it.
import { lazy, Suspense, useCallback, useEffect, useSyncExternalStore } from 'react';
import { isRunActive } from '../ui/feedback-prefs.js';
import { celebrations, seasonEndEvent } from './manager.js';

const Cinematic = lazy(() => import('./Cinematic.jsx'));

export function useSeasonEndCheck(api, manager = celebrations, runActive = isRunActive) {
  useEffect(() => {
    // Never over a recording run; it will be checked on the next app open.
    if (!api || runActive()) return undefined;
    let live = true;
    api.request('/api/me/notifications?limit=20').then(r => { const e = live && seasonEndEvent(r?.notifications); if (e) manager.request(e); }).catch(() => {});
    return () => { live = false; };
  }, [api, manager, runActive]);
}

export default function CelebrationHost({ api, manager = celebrations }) {
  useSeasonEndCheck(api, manager);
  const { current } = useSyncExternalStore(manager.subscribe, manager.getSnapshot), key = current?.key;
  const dismiss = useCallback(() => manager.dismiss(key), [manager, key]);
  if (!current) return null;
  return <Suspense fallback={null}><Cinematic key={key} event={current} api={api} onDismiss={dismiss}/></Suspense>;
}
