import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { useAuth } from './auth/context.jsx';
import { parseAuthLink, watchNativeAuth } from './auth/deep-links.js';
import { Notice } from './components/forms.jsx';
import { SplashPage, WelcomePage, SignupPage, LoginPage, ForgotPage, ResetPage, VerifyPage } from './pages/auth-pages.jsx';
const HomePage = lazy(() => import('./pages/feed-pages.jsx').then(m => ({ default: m.HomePage })));

import { UnreadProvider } from './notifications/unread.jsx';
import { UIProvider, Skeleton, InlineNotice, Banner } from './ui/index.jsx';
import { Shell } from './ui/Shell.jsx';
const PendingNotice = lazy(() => import('./ui/PendingNotice.jsx').then(m => ({ default: m.PendingNotice })));
const FirstRunIntro = lazy(() => import('./ui/FirstRunIntro.jsx').then(m => ({ default: m.FirstRunIntro })));
import { firstScreenReady } from './platform/splash.js';
import { isPushAvailable } from './notifications/push.js';
const CelebrationHost = lazy(() => import('./celebrate/host.jsx'));
const SoundsHapticsPage=lazy(()=>import('./pages/settings-pages.jsx').then(m=>({default:m.SoundsHapticsPage})));
const PushPermissionExplainerHost = lazy(() => import('./notifications/PermissionExplainer.jsx').then(m => ({ default: m.PushPermissionExplainerHost })));
const StatsPage=lazy(()=>import('./stats/pages.jsx').then(m=>({default:m.StatsPage})));
const GearPage=lazy(()=>import('./gear/pages.jsx').then(m=>({default:m.GearPage})));
const GoalsPage=lazy(()=>import('./goals/pages.jsx').then(m=>({default:m.GoalsPage})));
const RecapPage=lazy(()=>import('./recap/pages.jsx').then(m=>({default:m.RecapPage})));
const SettingsPage=lazy(()=>import('./pages/settings-pages.jsx').then(m=>({default:m.SettingsPage})));
const MethodsPage=lazy(()=>import('./pages/settings-pages.jsx').then(m=>({default:m.MethodsPage})));
const SessionsPage=lazy(()=>import('./pages/settings-pages.jsx').then(m=>({default:m.SessionsPage})));
const ChangePasswordPage=lazy(()=>import('./pages/settings-pages.jsx').then(m=>({default:m.ChangePasswordPage})));
const SignOutControl=lazy(()=>import('./pages/settings-pages.jsx').then(m=>({default:m.SignOutControl})));
const IntervalsPage=lazy(()=>import('./workouts/pages.jsx').then(m=>({default:m.IntervalsPage})));
const IntervalBuilderPage=lazy(()=>import('./workouts/pages.jsx').then(m=>({default:m.IntervalBuilderPage})));
const RoutesPage=lazy(()=>import('./routes/pages.jsx').then(m=>({default:m.RoutesPage})));
const SeasonsPage=lazy(()=>import('./seasons/pages.jsx').then(m=>({default:m.SeasonsPage})));
const SeasonResultPage=lazy(()=>import('./seasons/pages.jsx').then(m=>({default:m.SeasonResultPage})));
const TeamTerritoryPage=lazy(()=>import('./pages/team-territory-page.jsx').then(m=>({default:m.TeamTerritoryPage})));
const IntegrationsPage=lazy(()=>import('./health/pages.jsx').then(m=>({default:m.IntegrationsPage})));
const WorkoutPage=lazy(()=>import('./pages/workout-pages.jsx').then(m=>({default:m.WorkoutPage})));
const CommunityPage=lazy(()=>import('./pages/community-pages.jsx').then(m=>({default:m.CommunityPage})));
const RunPage=lazy(()=>import('./runs/pages.jsx').then(m=>({default:m.RunPage})));
const RunSummaryPage=lazy(()=>import('./runs/pages.jsx').then(m=>({default:m.RunSummaryPage})));
const RunHistoryPage=lazy(()=>import('./runs/pages.jsx').then(m=>({default:m.RunHistoryPage})));
const RunDetailPage=lazy(()=>import('./runs/pages.jsx').then(m=>({default:m.RunDetailPage})));
const NotificationsPage=lazy(()=>import('./notifications/pages.jsx').then(m=>({default:m.NotificationsPage})));
const NotificationSettingsPage=lazy(()=>import('./notifications/Settings.jsx').then(m=>({default:m.NotificationSettingsPage})));
const TerritoryMapPage=lazy(()=>import('./map/TerritoryMapPage.jsx').then(m=>({default:m.TerritoryMapPage})));
const ProfilePage = lazy(() => import('./pages/profile-pages.jsx').then(m => ({ default: m.ProfilePage })));
const HomeAreaPage = lazy(() => import('./pages/home-area-page.jsx').then(m => ({ default: m.HomeAreaPage })));
const ChallengeDetailPage = lazy(() => import('./challenges/pages.jsx').then(m => ({ default: m.ChallengeDetailPage })));
const BlockedPage = lazy(() => import('./social/blocks.jsx').then(m => ({ default: m.BlockedPage })));
const RunnerPage = lazy(() => import('./social/runner.jsx').then(m => ({ default: m.RunnerPage })));
const RequestsPage = lazy(() => import('./social/requests.jsx').then(m => ({ default: m.RequestsPage })));
const PrivacyPage = lazy(() => import('./pages/profile-pages.jsx').then(m => ({ default: m.PrivacyPage })));
const ConsentPage = lazy(() => import('./pages/data-pages.jsx').then(m => ({ default: m.ConsentPage })));
const ExportPage = lazy(() => import('./pages/data-pages.jsx').then(m => ({ default: m.ExportPage })));
const DeletePage = lazy(() => import('./pages/data-pages.jsx').then(m => ({ default: m.DeletePage })));

export function UpdateBanner({ api, versionCode, downloadUrl }) {
  const [attempt, setAttempt] = useState(0), [state, setState] = useState({ phase: 'loading' });
  useEffect(() => {
    let active = true; setState({ phase: 'loading' });
    api.request('/api/releases/latest', { auth: false }).then(release => {
      if (active) setState({ phase: release.versionCode > versionCode ? 'newer' : release.versionCode < versionCode ? 'preview' : 'current' });
    }).catch(error => { if (active) setState({ phase: error.code === 'NO_RELEASE' ? 'empty' : 'error' }); });
    return () => { active = false; };
  }, [api, versionCode, attempt]);
  if (state.phase === 'newer') return <p className="small update-check"><span>Update available. </span><a href={downloadUrl} target="_blank" rel="noreferrer">Open download page</a></p>;
  if (state.phase === 'error') return <aside className="small update-check"><span>Couldn’t check for updates.</span><button className="text-link" onClick={() => setAttempt(attempt + 1)}>Retry update check</button></aside>;
  return <p className="small update-check" role="status">{state.phase === 'loading' ? 'Checking for updates…' : state.phase === 'empty' ? 'No published update yet.' : state.phase === 'preview' ? 'Preview build · newer than the published APK.' : 'You have the latest published build.'}</p>;
}

function Protected({ children }) {
  const { state } = useAuth();
  return state.user ? children : <Navigate to="/login" replace />;
}

export function App(props) { return <UIProvider><AppContent {...props}/></UIProvider>; }
function AppContent({ downloadUrl, nativeWatch = watchNativeAuth }) {
  const { auth, state } = useAuth(), navigate = useNavigate(), location = useLocation();
  const [{ link, generation }, setLinkState] = useState({ link: null, generation: 0 }), [linkError, setLinkError] = useState('');
  const clearLink = expected => setLinkState(current => current.link === expected ? { ...current, link: null } : current);
  const navigateRef = useRef(navigate);
  useEffect(() => { navigateRef.current = navigate; }, [navigate]);
  useEffect(() => { if (auth.setNavigate) auth.setNavigate(navigate); }, [navigate]);
  useEffect(() => { auth.start(); }, [auth]);
  useEffect(() => firstScreenReady(), []);
  useEffect(() => {
    let cancelled = false, dispose;
    const receive = raw => {
      if (cancelled) return;
      const parsed = parseAuthLink(raw, new URL(downloadUrl).origin);
      if (parsed) { setLinkState(current => ({ link: parsed, generation: current.generation + 1 })); navigateRef.current(`/${parsed.action}`, { replace: true }); }
    };
    nativeWatch({ onLink: receive, onResume: () => auth.loadMe().catch(() => {}) }).then(cleanup => {
      if (cancelled) cleanup(); else dispose = cleanup;
    }).catch(() => { if (!cancelled) setLinkError('App links are unavailable. Close and reopen the app, then open the email link again.'); });
    const online = () => auth.loadMe().catch(() => {});
    window.addEventListener('online', online);
    return () => { cancelled = true; dispose?.(); window.removeEventListener('online', online); };
  }, [auth, downloadUrl, nativeWatch]);
  useEffect(() => {
    // Scrub preview query tokens from browser history; native tokens also live
    // only in component memory, never in router state or browser storage.
    if (['/verify', '/reset'].includes(location.pathname) && location.search) {
      const parsed = parseAuthLink(`territoryrun:/${location.pathname}${location.search}`);
      if (parsed) setLinkState(current => ({ link: parsed, generation: current.generation + 1 }));
      navigate(location.pathname, { replace: true });
    }
  }, [location.pathname, location.search, navigate]);
  const pageRoutes = routeLocation => <Suspense fallback={<Skeleton label="Loading screen…"/>}><Routes location={routeLocation}>
    <Route path="/" element={state.user ? <Navigate to="/home" replace /> : <SplashPage />} />
    <Route path="/welcome" element={state.user ? <Navigate to="/home" replace /> : <WelcomePage notice={state.authOutcome?.kind === 'error' ? state.authOutcome.message : linkError} />} />
    <Route path="/signup" element={<SignupPage />} /><Route path="/login" element={<LoginPage />} /><Route path="/forgot" element={<ForgotPage />} />
    <Route path="/reset" element={<ResetPage key={generation} link={link} clearLink={clearLink} />} /><Route path="/verify" element={<VerifyPage key={generation} link={link} clearLink={clearLink} />} />
    <Route path="/run" element={<Protected><RunPage/></Protected>}/><Route path="/run/summary" element={<Protected><RunSummaryPage/></Protected>}/><Route path="/run/history" element={<Protected><RunHistoryPage/></Protected>}/><Route path="/run/history/:id" element={<Protected><RunDetailPage/></Protected>}/>
    <Route path="/notifications" element={<Protected><NotificationsPage/></Protected>}/>
      <Route path="/settings/notifications" element={<Protected><NotificationSettingsPage/></Protected>}/><Route path="/settings/sounds" element={<Protected><SoundsHapticsPage/></Protected>}/><Route path="/settings/integrations" element={<Protected><IntegrationsPage/></Protected>}/>
    <Route path="/stats" element={<Protected><StatsPage/></Protected>}/><Route path="/recap" element={<Protected><RecapPage/></Protected>}/><Route path="/seasons" element={<Protected><SeasonsPage/></Protected>}/><Route path="/season/:id" element={<Protected><SeasonResultPage/></Protected>}/><Route path="/goals" element={<Protected><GoalsPage/></Protected>}/><Route path="/you/gear" element={<Protected><GearPage/></Protected>}/>
    <Route path="/map" element={<Protected><TerritoryMapPage/></Protected>}/>
    <Route path="/home" element={<Protected><HomePage /></Protected>} />
    <Route path="/workout" element={<Protected><WorkoutPage /></Protected>} />
    <Route path="/workout/intervals" element={<Protected><IntervalsPage /></Protected>} /><Route path="/workout/intervals/new" element={<Protected><IntervalBuilderPage /></Protected>} /><Route path="/workout/intervals/:id" element={<Protected><IntervalBuilderPage /></Protected>} /><Route path="/workout/routes" element={<Protected><RoutesPage /></Protected>} />
    <Route path="/community" element={<Protected><CommunityPage /></Protected>} /><Route path="/challenges/:id" element={<Protected><ChallengeDetailPage /></Protected>} />
    <Route path="/settings" element={<Protected><SettingsPage /></Protected>} />
    <Route path="/settings/methods" element={<Protected><MethodsPage /></Protected>} /><Route path="/settings/sessions" element={<Protected><SessionsPage /></Protected>} />
    <Route path="/you" element={<Protected><ProfilePage /></Protected>} /><Route path="/you/privacy" element={<Protected><PrivacyPage /></Protected>} /><Route path="/you/privacy/blocked" element={<Protected><BlockedPage /></Protected>} /><Route path="/runners/:id" element={<Protected><RunnerPage /></Protected>} /><Route path="/community/requests" element={<Protected><RequestsPage /></Protected>} /><Route path="/community/team-territory" element={<Protected><TeamTerritoryPage /></Protected>} /><Route path="/you/privacy/home" element={<Protected><HomeAreaPage /></Protected>} />
    <Route path="/you/consent" element={<Protected><ConsentPage /></Protected>} /><Route path="/settings/export" element={<Protected><ExportPage /></Protected>} />
    <Route path="/settings/delete" element={<Protected><DeletePage /></Protected>} /><Route path="/settings/password" element={<Protected><ChangePasswordPage /></Protected>} />
    <Route path="/settings/profile" element={<Navigate to="/you" replace/>}/><Route path="/settings/privacy" element={<Navigate to="/you/privacy" replace/>}/><Route path="/settings/consent" element={<Navigate to="/you/consent" replace/>}/>
    <Route path="*" element={<section><h1>Page not found</h1><p>This screen does not exist. It may have moved.</p><Link className="ui-button ui-button--secondary" to="/">Go home</Link></section>} />
  </Routes></Suspense>;
  const ready = !['restoring', 'storageError', 'blocked'].includes(state.status) &&
    !(state.status === 'reauthRequired' && !['/login', '/signup', '/forgot', '/verify', '/reset'].includes(location.pathname));
  return <UnreadProvider api={auth.api} userId={state.user?.id}><Shell user={state.user} renderRoutes={ready ? pageRoutes : () => null}
    showFooter={!state.user && location.pathname !== '/' || location.pathname === '/settings'}
    footer={<><UpdateBanner api={auth.api} versionCode={__APP_VERSION_CODE__} downloadUrl={downloadUrl}/><p className="small">Territory Run · Android {__APP_VERSION__}</p></>}>
      {ready && location.pathname !== '/' && location.pathname !== '/welcome' && state.authOutcome?.code !== 'ACCOUNT_LINK_REQUIRED' && state.authOutcome?.kind !== 'progress' && state.authOutcome && <Notice error={state.authOutcome.kind === 'error'}>{state.authOutcome.message}</Notice>}
      {location.pathname !== '/' && location.pathname !== '/welcome' && !state.authOutcome && linkError && <InlineNotice error>{linkError}</InlineNotice>}
      {state.status === 'restoring' ? <section className="status-screen"><h1>Getting ready</h1><Skeleton label="Restoring your sign-in securely…"/></section> :
        state.status === 'storageError' ? <section className="status-screen"><h1>Sign-in storage unavailable</h1><Notice error>{state.message}</Notice><p>Saved data is kept on this phone.</p><button className="primary" onClick={() => auth.start()}>Try again</button></section> :
          state.status === 'blocked' ? <section className="status-screen"><h1>Account unavailable</h1><Notice error>{state.message}</Notice><Suspense fallback={null}><SignOutControl /></Suspense></section> :
            state.status === 'reauthRequired' && !['/login', '/signup', '/forgot', '/verify', '/reset'].includes(location.pathname) ? <section className="status-screen"><h1>Sign in again</h1><InlineNotice>{state.message}</InlineNotice><Link className="button primary" to="/login">Go to login</Link></section> : <>
            {['offline', 'unavailable'].includes(state.status) && <Banner className="connection-notice" tone="error" action="Retry" onAction={() => auth.loadMe().catch(() => {})}>{state.message} Uploads are paused until the connection and sign-in are confirmed.</Banner>}
            {state.status === 'signedOut' && state.message && <Notice>{state.message}</Notice>}
            {location.pathname !== '/' && location.pathname !== '/welcome' && <Suspense fallback={null}><PendingNotice/></Suspense>}
            {location.pathname === '/home' && <Suspense fallback={null}><FirstRunIntro/></Suspense>}
            {state.status === 'authenticated' && isPushAvailable() && <Suspense fallback={null}><PushPermissionExplainerHost/></Suspense>}
            {state.status === 'authenticated' && <Suspense fallback={null}><CelebrationHost api={auth.api}/></Suspense>}
          </>}
  </Shell></UnreadProvider>;
}
