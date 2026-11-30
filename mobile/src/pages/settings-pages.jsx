import { useCallback, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../auth/context.jsx';
import { friendlyMessage } from '../auth/errors.js';
import { DISCARD_CONFIRMATION } from '../auth/pending-work.js';
import { AuthForm, Notice, newPasswordField } from '../components/forms.jsx';
import { GoogleButton } from './auth-pages.jsx';
import { useResource } from './use-resource.js';
import { Avatar, Button, Dialog, EmptyState, ErrorState, ListRow, Section, SegmentedControl, Skeleton, Switch } from '../ui/index.jsx';
import { saveRunPrefs } from '../runs/prefs.js';
import { FEEDBACK_KEY, readFeedbackPrefs, subscribeFeedbackPrefs, writeFeedbackPrefs } from '../ui/feedback-prefs.js';
import { voiceAvailable } from '../runs/live.js';
import { useRunPrefs } from '../runs/live-effects.jsx';
import { readTheme, saveTheme } from '../platform/theme.js';
import { syncSystemBars } from '../platform/android.js';

const THEME_OPTIONS = [{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }];

export function ThemeSetting() {
  const [choice, setChoice] = useState(() => readTheme());
  const change = next => { setChoice(next); syncSystemBars(saveTheme(next)); };
  return <Section title="Appearance">
    <SegmentedControl label="Theme" options={THEME_OPTIONS} value={choice} onChange={change}/>
    <p className="small">System follows your phone’s light or dark setting.</p>
  </Section>;
}

const RUN_OPTIONS = [
  ['keepAwake', 'Keep screen on while recording', 'Stops the screen from sleeping during a run. Uses more battery.'],
  ['autoPause', 'Auto-pause when stopped', 'Pauses after about 20 seconds without moving and resumes when you move. Applies from your next run.'],
  ['audioCues', 'Voice cue every distance unit', 'Speaks your time and pace at each km or mile.'],
  ['liveSplits', 'Live splits and laps', 'Shows each km or mile and a Lap button on the Run screen.'],
];
export function RunSettings() {
  const prefs = useRunPrefs(), voice = voiceAvailable();
  return <Section title="Recording">
    {RUN_OPTIONS.map(([key, label, help]) => <div key={key}>
      <Switch label={label} checked={prefs[key]} onChange={event => saveRunPrefs({ [key]: event.target.checked })}/>
      <p className="small">{help}{key === 'audioCues' && !voice ? ' Voice is not available on this phone.' : ''}</p>
    </div>)}
    <p className="small">These apply to this phone only. Recording and Finish work the same with all of them off.</p>
  </Section>;
}

export function SignOutControl() {
  const { auth } = useAuth(), navigate = useNavigate();
  const [stage, setStage] = useState('idle'), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function finish(mode, confirmation) {
    setBusy(true); setError('');
    try { await auth.signOut({ mode, confirmation }); navigate('/login', { replace: true }); }
    catch (failure) { setError(friendlyMessage(failure)); }
    finally { setBusy(false); }
  }
  async function check() {
    setBusy(true); setError('');
    try { if (await auth.pendingCount()) setStage('warn'); else await finish('keep'); }
    catch (failure) { setError(friendlyMessage(failure)); }
    finally { setBusy(false); }
  }
  return <div className="sign-out">
    <Button variant="secondary" disabled={busy} onClick={check}>{busy ? 'Working…' : 'Sign out'}</Button>
    {stage !== 'idle' && <Dialog title={stage === 'warn' ? 'Keep your unsent data?' : 'Discard the saved data?'} onClose={() => { setStage('idle'); setError(''); }}>
      {stage === 'warn' ? <><p>There is unsent data on this phone. You can upload first, or sign out and keep it encrypted for this account.</p>
        <Button disabled={busy} onClick={() => finish('upload')}>Upload first, then sign out</Button>
        <Button variant="secondary" disabled={busy} onClick={() => finish('keep')}>Sign out and keep data</Button>
        <Button variant="danger" disabled={busy} onClick={() => setStage('discard')}>Discard data…</Button></> :
        <><p>This permanently removes this account’s unsent data from this phone. It cannot be recovered.</p>
          <Button variant="danger" disabled={busy} onClick={() => finish('discard', DISCARD_CONFIRMATION)}>Yes, discard data and sign out</Button></>}
      <Button variant="secondary" disabled={busy} onClick={() => { setStage('idle'); setError(''); }}>Cancel</Button><Notice error>{error}</Notice>
    </Dialog>}
    {stage === 'idle' && <Notice error>{error}</Notice>}
  </div>;
}

export function SettingsPage() {
  const { state } = useAuth();
  return <section><h1>Settings</h1>
    <div className="account-summary"><Avatar id={state.user.avatarId || 0} color={state.user.avatarColor} size={48}/><div><strong dir="auto">{state.user.displayName}</strong><p className="copyable" dir="auto">{state.user.email}</p></div></div>
    <nav aria-label="Account settings"><Section title="Account">
      <ListRow to="/you" label="Edit profile" value="Name, avatar, units"/>
      <ListRow to="/settings/methods" label="Sign-in methods"/>
      <ListRow to="/settings/password" label="Change password"/>
      <ListRow to="/settings/sessions" label="Active sessions"/>
      <ListRow to="/verify" label="Email verification" value={state.user.emailVerified ? 'Verified' : 'Needed'}/>
    </Section><Section title="Privacy & data">
      <ListRow to="/you/privacy" label="Privacy" value="Visibility and location"/>
      <ListRow to="/settings/notifications" label="Notifications" value="What you hear about"/>
      <ListRow to="/settings/sounds" label="Sounds and haptics" value="Celebrations, vibration"/>
      <ListRow to="/settings/integrations" label="Integrations" value="Health Connect"/>
      <ListRow to="/settings/export" label="Export my data"/>
    </Section></nav>
    <RunSettings/>
    <ThemeSetting/>
    <SignOutControl/>
    <Section title="Danger zone" className="danger">
      <ListRow to="/settings/delete" label="Delete account" value="Permanent"/>
    </Section>
  </section>;
}

// Settings > Sounds and haptics. Per-device switches read by the celebration sounds and by every haptic.
const feedbackSnapshot = () => { try { return globalThis.localStorage?.getItem(FEEDBACK_KEY) || ''; } catch { return ''; } };
export function SoundsHapticsPage() {
  useSyncExternalStore(subscribeFeedbackPrefs, feedbackSnapshot);
  const prefs = readFeedbackPrefs();
  return <section><h1>Sounds and haptics</h1>
    <Section title="Celebrations">
      <Switch label="Celebration sounds" checked={prefs.sounds} onChange={event => writeFeedbackPrefs({ sounds: event.target.checked })}/>
      <p className="small">A short sound when you capture hexes, set a personal best or a season ends. Never during a run, never over music, and off when your phone asks for reduced motion.</p>
    </Section>
    <Section title="Vibration">
      <Switch label="Haptic feedback" checked={prefs.haptics} onChange={event => writeFeedbackPrefs({ haptics: event.target.checked })}/>
      <p className="small">Light taps for buttons, celebrations and when a hex is taken from you during a run.</p>
    </Section>
  </section>;
}

export function MethodsPage() {
  const { auth } = useAuth();
  const load = useCallback(() => auth.api.request('/api/auth/identities'), [auth]);
  const data = useResource(load), [linked, setLinked] = useState(false);
  return <section><h1>Sign-in methods</h1>
    {data.phase === 'loading' && <Skeleton label="Loading sign-in methods…"/>}
    {data.phase === 'error' && <ErrorState onRetry={data.reload} label="Try again">{data.error}</ErrorState>}
    {data.phase === 'ready' && <>
      {data.value.identities.length ? <ul className="resource-list">{data.value.identities.map(identity => <li key={identity.id}><strong>{identity.provider === 'PASSWORD' ? 'Password' : 'Google'}</strong><span>Linked to your account</span></li>)}</ul> : <EmptyState art="search" title="No sign-in methods found">Go back and open this screen again. If it stays empty, sign out and sign in again.</EmptyState>}
      {data.value.identities.length === 1 && <p className="small">Only one sign-in method is linked. Keep access to that method, or add another.</p>}
      {!data.value.identities.some(identity => identity.provider === 'GOOGLE') && <GoogleButton link onLinked={() => { setLinked(true); data.reload(); }} />}
      <Notice>{linked ? 'Google is linked to your account.' : ''}</Notice>
    </>}

  </section>;
}

export function SessionsPage() {
  const { auth } = useAuth(), load = useCallback(() => auth.api.request('/api/auth/sessions'), [auth]);
  const data = useResource(load), [revoking, setRevoking] = useState(null), [error, setError] = useState(''), [message, setMessage] = useState('');
  async function revoke(id) {
    setRevoking(id); setError(''); setMessage('');
    try { await auth.api.request(`/api/auth/sessions/${id}`, { method: 'DELETE' }); setMessage('Session revoked. That device must sign in again.'); await data.reload(); }
    catch (failure) { setError(friendlyMessage(failure)); }
    finally { setRevoking(null); }
  }
  return <section><h1>Active sessions</h1>
    {data.phase === 'loading' && <Skeleton shape="card" label="Loading sessions…"/>}
    {data.phase === 'error' && <ErrorState onRetry={data.reload} label="Try again">{data.error}</ErrorState>}
    {data.phase === 'ready' && (data.value.sessions.length ? <ul className="resource-list">{data.value.sessions.map(session => <li key={session.id}>
      <strong>{session.deviceLabel}</strong><span>{session.current ? 'This device' : 'Another signed-in device'}</span>
      <span className="small">Started {new Date(session.createdAt).toLocaleString()}<br />Last used {new Date(session.lastUsedAt).toLocaleString()}</span>
      {!session.current && <Button variant="secondary" size="sm" disabled={Boolean(revoking)} onClick={() => revoke(session.id)}>{revoking === session.id ? 'Revoking…' : 'Revoke'}</Button>}
    </li>)}</ul> : <EmptyState art="search" title="No sessions found">Sign out and sign in again to refresh this list.</EmptyState>)}
    <Notice error>{error}</Notice><Notice>{message}</Notice>
  </section>;
}

export function ChangePasswordPage() {
  const { auth } = useAuth(), load = useCallback(() => auth.api.request('/api/auth/identities'), [auth]);
  const methods = useResource(load);
  return <section><h1>Change password</h1>
    {methods.phase === 'loading' && <Skeleton label="Checking your sign-in methods…"/>}
    {methods.phase === 'error' && <ErrorState onRetry={methods.reload} label="Try again">{methods.error}</ErrorState>}
    {methods.phase === 'ready' && (methods.value.identities.some(identity => identity.provider === 'PASSWORD') ? <>
      <p>Your current session stays signed in. Other sessions end immediately.</p>
      <AuthForm kind="change" fields={[{ name: 'currentPassword', label: 'Current password', type: 'password', autoComplete: 'current-password' }, newPasswordField]}
        submitLabel="Change password" busyLabel="Changing password…" onSubmit={body => auth.api.request('/api/auth/password/change', { method: 'POST', body })} />
    </> : <><p>You sign in with Google. To set your first password, request a password reset link and confirm it from your email.</p><Button variant="secondary" to="/forgot">Set a password</Button></>)}

  </section>;
}

export { useResource };
