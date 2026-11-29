import { useCallback, useRef, useState } from 'react';
import { useAuth } from '../auth/context.jsx';
import { friendlyMessage } from '../auth/errors.js';
import { Button, ErrorState, InlineNotice, Section, Skeleton, Switch } from '../ui/index.jsx';
import { useResource } from '../pages/use-resource.js';
import { isPushAvailable } from './push.js';

const NOTIFICATION_TYPES = [
  { key: 'kudos', label: 'Kudos', description: 'When someone gives kudos to your run' },
  { key: 'comment', label: 'Comments', description: 'When someone comments on your run' },
  { key: 'follower', label: 'Followers & requests', description: 'New followers and follow requests' },
  { key: 'team', label: 'Team activity', description: 'Members joining or leaving your team' },
  { key: 'challenge', label: 'Challenges', description: 'Challenge invites, progress and results' },
  { key: 'goal', label: 'Goals', description: 'Goal progress and completion' },
  { key: 'season', label: 'Season updates', description: 'Season start, end and your ranking' },
  { key: 'hexLost', label: 'Territory changes', description: 'When another runner captures your cells' },
];

const UTC_OFFSETS = [
  { value: -720, label: 'UTC−12:00' }, { value: -660, label: 'UTC−11:00' }, { value: -600, label: 'UTC−10:00' },
  { value: -540, label: 'UTC−09:00' }, { value: -480, label: 'UTC−08:00' }, { value: -420, label: 'UTC−07:00' },
  { value: -360, label: 'UTC−06:00' }, { value: -300, label: 'UTC−05:00' }, { value: -240, label: 'UTC−04:00' },
  { value: -180, label: 'UTC−03:00' }, { value: -120, label: 'UTC−02:00' }, { value: -60, label: 'UTC−01:00' },
  { value: 0, label: 'UTC' }, { value: 60, label: 'UTC+01:00' }, { value: 120, label: 'UTC+02:00' },
  { value: 180, label: 'UTC+03:00' }, { value: 210, label: 'UTC+03:30' }, { value: 240, label: 'UTC+04:00' },
  { value: 270, label: 'UTC+04:30' }, { value: 300, label: 'UTC+05:00' }, { value: 330, label: 'UTC+05:30' },
  { value: 345, label: 'UTC+05:45' }, { value: 360, label: 'UTC+06:00' }, { value: 390, label: 'UTC+06:30' },
  { value: 420, label: 'UTC+07:00' }, { value: 480, label: 'UTC+08:00' }, { value: 540, label: 'UTC+09:00' },
  { value: 570, label: 'UTC+09:30' }, { value: 600, label: 'UTC+10:00' }, { value: 660, label: 'UTC+11:00' },
  { value: 720, label: 'UTC+12:00' }, { value: 765, label: 'UTC+12:45' }, { value: 780, label: 'UTC+13:00' },
  { value: 840, label: 'UTC+14:00' },
];

function formatMin(m) {
  if (m == null) return 'Not set';
  const sign = m < 0 ? '−' : '';
  const h = Math.floor(Math.abs(m) / 60);
  const mm = Math.abs(m) % 60;
  return `${sign}${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

const toMinutes = value => { const [h, m] = String(value || '').split(':').map(Number); return Number.isInteger(h) && Number.isInteger(m) ? h * 60 + m : null; };
const toClock = m => m == null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const offsetLabel = m => UTC_OFFSETS.find(o => o.value === m)?.label || `UTC${m >= 0 ? '+' : '−'}${formatMin(Math.abs(m))}`;

export function NotificationSettingsPage({ pushAvailable = isPushAvailable() }) {
  const { auth } = useAuth();
  const load = useCallback(() => auth.api.request('/api/me/notification-preferences'), [auth]);
  const data = useResource(load);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Quiet hours need both ends; keep a local draft until both are chosen (the server rejects half a window).
  const [draft, setDraft] = useState(null);
  const busy = useRef(false);

  const update = useCallback(async (patch) => {
    if (busy.current) return false;
    busy.current = true; setSaving(true); setError('');
    try {
      const r = await auth.api.request('/api/me/notification-preferences', { method: 'PATCH', body: patch });
      data.setValue(r);
      return true;
    } catch (e) {
      setError(friendlyMessage(e) || 'Couldn’t save your notification settings. Try again.');
      return false;
    } finally {
      busy.current = false; setSaving(false);
    }
  }, [auth, data]);

  if (data.phase === 'loading') {
    return <section><h1>Notifications</h1><Skeleton shape="card" label="Loading notification settings…"/></section>;
  }
  if (data.phase === 'error') {
    return <section><h1>Notifications</h1><ErrorState onRetry={data.reload} label="Try again">{data.error}</ErrorState></section>;
  }

  const prefs = data.value;
  const start = draft ? draft.start : prefs.quietStartMin, end = draft ? draft.end : prefs.quietEndMin;
  function changeQuiet(which, value) {
    const minutes = toMinutes(value), next = { start, end, [which]: minutes };
    if (next.start == null && next.end == null) { setDraft(null); update({ quietStartMin: null, quietEndMin: null }); return; }
    if (next.start == null || next.end == null) { setDraft(next); return; }
    if (next.start === next.end) { setDraft(next); setError('Quiet hours need a different start and end time.'); return; }
    setDraft(next);
    update({ quietStartMin: next.start, quietEndMin: next.end }).then(ok => { if (ok) setDraft(null); });
  }

  return (
    <section className="notification-settings-page">
      <h1>Notifications</h1>

      {pushAvailable ? <Section title="Push notifications">
        <Switch
          label="Allow push notifications"
          checked={prefs.pushEnabled === true}
          onChange={(e) => update({ pushEnabled: e.target.checked })}
          disabled={saving}
        />
        <p className="small">Get notified even when the app is closed. Your phone’s settings can also turn these off.</p>
      </Section> : <InlineNotice>Push notifications aren’t available in this version of the app. You’ll still see every notification inside the app.</InlineNotice>}

      <Section title="What to notify me about">
        {NOTIFICATION_TYPES.map(({ key, label, description }) => (
          <div key={key}>
            <Switch
              label={label}
              checked={prefs[key] === true}
              onChange={(e) => update({ [key]: e.target.checked })}
              disabled={saving}
            />
            <p className="small">{description}</p>
          </div>
        ))}
      </Section>

      {pushAvailable && <Section title="Quiet hours">
        <p className="small">No push notifications during this window. You still see them in the app.</p>
        <div className="quiet-hours-row">
          <label>
            <span className="label">From</span>
            <input type="time" aria-label="Quiet hours start" value={toClock(start)} disabled={saving} onChange={(e) => changeQuiet('start', e.target.value)}/>
          </label>
          <label>
            <span className="label">To</span>
            <input type="time" aria-label="Quiet hours end" value={toClock(end)} disabled={saving} onChange={(e) => changeQuiet('end', e.target.value)}/>
          </label>
        </div>
        {draft && (draft.start == null || draft.end == null) && <p className="small">Choose both times to turn on quiet hours.</p>}
        {!draft && prefs.quietStartMin != null && prefs.quietEndMin != null && <>
          <p className="small">Quiet from {toClock(prefs.quietStartMin)} to {toClock(prefs.quietEndMin)} ({offsetLabel(prefs.utcOffsetMin)}).</p>
          <Button variant="ghost" size="sm" disabled={saving} onClick={() => update({ quietStartMin: null, quietEndMin: null })}>Turn off quiet hours</Button>
        </>}

        <label className="utc-offset-label">
          <span className="label">Your time zone</span>
          <select
            value={prefs.utcOffsetMin}
            onChange={(e) => update({ utcOffsetMin: Number(e.target.value) })}
            disabled={saving}
          >
            {!UTC_OFFSETS.some(o => o.value === prefs.utcOffsetMin) && <option value={prefs.utcOffsetMin}>{offsetLabel(prefs.utcOffsetMin)}</option>}
            {UTC_OFFSETS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
        <p className="small">Used to work out your quiet hours.</p>
      </Section>}

      {error && <InlineNotice error>{error}</InlineNotice>}
      {saving && <p className="small" role="status">Saving…</p>}
    </section>
  );
}
