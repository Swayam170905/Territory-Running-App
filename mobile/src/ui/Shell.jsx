import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import { closeTopOverlay, Screen, TabBar } from './index.jsx';
import { useUnread } from '../notifications/unread.jsx';
import { exitApp, parentRoute, ROOT_ROUTES, watchBack } from '../platform/navigation.js';

export const TABS = [
  { to: '/home', label: 'Home', icon: 'home' },
  { to: '/workout', label: 'Workout', icon: 'run' },
  { to: '/community', label: 'Community', icon: 'users' },
  { to: '/settings', label: 'Settings', icon: 'settings' },
  { to: '/you', label: 'You', icon: 'user' },
];
const TITLES = { '/': 'Territory Run', '/welcome': 'Territory Run', '/home': 'Territory Run', '/workout': 'Workout', '/workout/intervals': 'Interval workouts', '/workout/intervals/new': 'New workout', '/workout/routes': 'Planned routes', '/seasons': 'Season cards', '/community/team-territory': 'Team territory', '/settings/integrations': 'Integrations', '/community': 'Community', '/run': 'Run', '/map': 'Territory map', '/notifications': 'Notifications', '/run/history': 'Run history', '/recap': 'Recap', '/goals': 'Goals', '/you/gear': 'Gear', '/run/summary': 'Run summary', '/you': 'You', '/you/privacy': 'Privacy', '/you/consent': 'Consent',
  '/settings': 'Settings', '/settings/methods': 'Sign-in methods', '/settings/sessions': 'Active sessions',
  '/settings/password': 'Password', '/settings/export': 'Export data', '/settings/delete': 'Delete account', '/settings/notifications': 'Notifications', '/settings/sounds': 'Sounds and haptics',
  '/stats': 'Stats', '/community/requests': 'Follow requests', '/you/privacy/blocked': 'Blocked runners', '/you/privacy/home': 'Home area',
  '/login': 'Log in', '/signup': 'Create account', '/forgot': 'Password help', '/reset': 'Reset password', '/verify': 'Email verification' };
// Signed-in back never returns to an auth screen (it would redirect to Home and loop).
const AUTH_PATHS = new Set(['/', '/welcome', '/login', '/signup', '/forgot', '/reset', '/verify']);
const CACHEABLE = new Set(['/home', '/workout', '/community', '/you', '/you/privacy', '/you/consent', '/settings', '/settings/methods', '/settings/sessions', '/settings/export']);

export function Shell({ user, children, renderRoutes, footer, showFooter = true, nativeBack = watchBack, exit = exitApp }) {
  const location = useLocation(), navigate = useNavigate(), type = useNavigationType();
  const scroll = useRef(null), positions = useRef(new Map()), cache = useRef(new Map());
  const identity = user?.id || null, priorIdentity = useRef(identity), last = useRef(null), history = useRef([]);
  const [barError, setBarError] = useState(false), unread = useUnread().count;
  if (identity !== priorIdentity.current) { cache.current.clear(); positions.current.clear(); history.current = []; priorIdentity.current = identity; }
  if (last.current?.key !== location.key) {
    if (type === 'POP') { const index = history.current.findIndex(entry => entry.key === location.key); history.current = index < 0 ? [location] : history.current.slice(0, index + 1); }
    else if (type === 'REPLACE') history.current = [...history.current.slice(0, -1), location];
    else history.current.push(location);
    last.current = location;
  }
  const canCache = identity && CACHEABLE.has(location.pathname);
  if (canCache) cache.current.set(location.pathname, location);
  const activeTab = location.pathname.startsWith('/you') ? '/you' : location.pathname.startsWith('/settings') || location.pathname === '/verify' ? '/settings'
    : location.pathname.startsWith('/community') ? '/community' : location.pathname.startsWith('/workout') || location.pathname.startsWith('/run') ? '/workout' : '/home';
  const root = ROOT_ROUTES.has(location.pathname), backRef = useRef(null);
  backRef.current = (native = false) => {
    if (closeTopOverlay()) return;
    if (root) { if (native) exit(); return; }
    const previous = history.current.at(-2);
    // Tabs are roots. After logout/deep links the old account's history must
    // never cause a Protected -> login redirect loop.
    if (previous && (!identity || !AUTH_PATHS.has(previous.pathname))) navigate(-1);
    else navigate(parentRoute(location.pathname), { replace: true, state: { direction: 'back' } });
  };
  useEffect(() => {
    let cancelled = false, dispose;
    nativeBack({ onBack: () => backRef.current(true) }).then(stop => { if (cancelled) stop(); else dispose = stop; }).catch(() => setBarError(true));
    return () => { cancelled = true; dispose?.(); };
  }, [nativeBack]);
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = positions.current.get(location.pathname) || 0;
    const heading = scroll.current?.querySelector('[data-active=true] h1');
    heading?.setAttribute('tabindex', '-1'); heading?.focus({ preventScroll: true });
  }, [location.key, location.pathname]);
  const direction = type === 'POP' || location.state?.direction === 'back' ? 'back' : location.state?.tab ? 'tab' : 'forward';
  const title = TITLES[location.pathname] || (location.pathname.startsWith('/runners/') ? 'Runner' : location.pathname.startsWith('/challenges/') ? 'Challenge'
    : location.pathname.startsWith('/run/history/') ? 'Run detail' : location.pathname.startsWith('/workout/intervals/') ? 'Edit workout' : location.pathname.startsWith('/season/') ? 'Season card' : 'Territory Run');
  return <Screen title={title} onBack={!root ? () => backRef.current() : undefined}
    className={location.pathname === '/' || location.pathname === '/welcome' ? 'shell-welcome' : ''} scrollRef={scroll}
    onScroll={event => positions.current.set(location.pathname, event.currentTarget.scrollTop)}
    bottom={identity ? <TabBar tabs={TABS.map(tab => tab.to === '/home' && unread > 0 ? { ...tab, badge: unread } : tab)} active={activeTab} onSelect={(event, tab) => { event.preventDefault(); if (tab.to !== location.pathname) navigate(tab.to, { state: { tab: true } }); }}/>:null}>
    {barError && <p className="small" role="alert">System back is unavailable. Use the Back button above, or reopen the app.</p>}
    {children}
    {[...cache.current.entries()].map(([path, entry]) => <div key={`${identity}:${path}`} hidden={!canCache || path !== location.pathname} inert={!canCache || path !== location.pathname} aria-hidden={!canCache || path !== location.pathname} data-active={canCache && path === location.pathname} className="route-page" data-route={path} data-direction={direction}>{renderRoutes(entry)}</div>)}
    {!canCache && <div key={`${identity}:${location.pathname}`} className="route-page" data-active="true" data-route={location.pathname} data-direction={direction}>{renderRoutes(location)}</div>}
    {footer && <div className="screen-edition" hidden={!showFooter}>{footer}</div>}
  </Screen>;
}
