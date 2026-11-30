import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/context.jsx';
import { Icon, useToast } from '../ui/index.jsx';
import { haptic } from '../ui/haptics.js';
import { countLabel, errText } from './shared.js';
import './social.css';

// Optimistic kudos: the heart flips at once, the request follows, a failure rolls the heart back.
// `own` runs cannot be given kudos (the server answers 400), so they show a plain count, not a button.
export function KudosButton({ runId, social, own = false, onChange }) {
  const { auth } = useAuth(), show = useToast(), busy = useRef(false), alive = useRef(true);
  const [view, setView] = useState({ gave: !!social?.gaveKudos, count: social?.kudosCount || 0 });
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setView({ gave: !!social?.gaveKudos, count: social?.kudosCount || 0 }); }, [social?.gaveKudos, social?.kudosCount]);
  if (own || !runId) return <span className="social-count"><Icon name="heart"/>{countLabel(view.count, 'kudos', 'kudos')}</span>;
  const toggle = async () => {
    if (busy.current) return;
    busy.current = true; haptic('light');
    const before = view, next = { gave: !before.gave, count: Math.max(0, before.count + (before.gave ? -1 : 1)) };
    setView(next);
    try {
      const r = await auth.api.request(`/api/runs/${runId}/kudos`, { method: before.gave ? 'DELETE' : 'PUT' });
      if (alive.current) { const settled = { gave: !!r.gaveKudos, count: r.kudosCount }; setView(settled); onChange?.({ ...social, kudosCount: r.kudosCount, gaveKudos: !!r.gaveKudos }); }
    } catch (error) { if (alive.current) setView(before); show?.(errText(error)); }
    finally { busy.current = false; }
  };
  return <button type="button" className="social-action" aria-pressed={view.gave} onClick={toggle}
    aria-label={`${view.gave ? 'Remove kudos' : 'Give kudos'}, ${countLabel(view.count, 'kudos', 'kudos')}`}>
    <Icon name="heart"/><span aria-hidden="true">{view.count}</span></button>;
}
