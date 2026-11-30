import { useCallback, useEffect, useState } from 'react';
import { Button, InlineNotice, Section, Skeleton, Switch } from '../ui/index.jsx';
import { healthConnect, healthPrefs, useHealthPrefs } from './health-connect.js';

const REASONS = {
  platform: 'Health Connect works in the Android app only.',
  plugin: 'This build of the app does not include Health Connect.',
  'android-version': 'Health Connect sync needs Android 14 or newer.',
  'not-installed': 'Health Connect is not available on this phone.',
  error: 'Could not check Health Connect. Try again.',
};

// Settings > Integrations. Off by default. Turning it on checks availability, then asks for the two write
// permissions (exercise and distance). A denial keeps it off and explains how to allow it later.
export function IntegrationsPage({ hc = healthConnect, prefs = healthPrefs }) {
  const p = useHealthPrefs(prefs);
  const [state, setState] = useState({ phase: 'loading', available: false, reason: null, permission: 'prompt', notice: '' });
  const check = useCallback(async () => {
    setState(s => ({ ...s, phase: 'loading', notice: '' }));
    const a = await hc.availability();
    const permission = a.available ? await hc.permission() : 'denied';
    setState({ phase: 'ready', available: a.available, reason: a.reason, permission, notice: '' });
  }, [hc]);
  useEffect(() => { check(); }, [check]);
  async function toggle(on) {
    if (!on) { prefs.update({ enabled: false }); return; }
    setState(s => ({ ...s, phase: 'asking', notice: '' }));
    const permission = state.permission === 'granted' ? 'granted' : await hc.request();
    if (permission === 'granted') { prefs.update({ enabled: true, enabledAt: new Date().toISOString() }); setState(s => ({ ...s, phase: 'ready', permission, notice: '' })); }
    else { prefs.update({ enabled: false }); setState(s => ({ ...s, phase: 'ready', permission, notice: 'Permission was not given, so runs are not written. Allow exercise and distance for Territory Run in Health Connect, then turn this on again.' })); }
  }
  return <section className="integrations-page"><h1>Integrations</h1>
    <Section title="Google Health Connect">
      {state.phase === 'loading' ? <Skeleton label="Checking Health Connect…" lines={2}/> : <div className="stack">
        <Switch label="Write runs to Health Connect" checked={p.enabled && state.available} disabled={!state.available || state.phase === 'asking'} onChange={e => toggle(e.target.checked)}/>
        <p className="small">After each validated run, Territory Run adds a running session with its distance, duration, start and end time. Nothing is read from Health Connect. Off unless you turn it on.</p>
        {!state.available && <InlineNotice error={state.reason === 'error'} action={state.reason === 'error' ? 'Retry' : undefined} onAction={check}>{REASONS[state.reason] || REASONS['not-installed']}</InlineNotice>}
        {state.notice && <InlineNotice error>{state.notice}</InlineNotice>}
        {state.available && state.permission === 'denied' && <Button variant="secondary" onClick={() => hc.openSettings().catch(() => {})}>Open Health Connect settings</Button>}
        {p.enabled && state.available && state.permission === 'granted' && <p className="small" role="status">On. Runs that already finished are not added; new validated runs are.</p>}
      </div>}
    </Section>
  </section>;
}
