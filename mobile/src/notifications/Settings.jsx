import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/context.jsx';
import { Button, EmptyState, ErrorState, InlineNotice, Section, Skeleton, Switch, Segmented } from '../ui/index.jsx';
import { useResource } from '../pages/use-resource.js';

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

export function NotificationSettingsPage() {
  const { auth } = useAuth();
  const load = useCallback(() => auth.api.request('/api/me/notification-preferences'), [auth]);
  const data = useResource(load);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [pushAvailable, setPushAvailable] = useState(null);

  useEffect(() => {
    if (data.phase === 'ready') {
      // Check if push is available by trying to register a dummy token
      // The actual check is done via the push notifications plugin
      import('@capacitor/push-notifications').then(() => setPushAvailable(true)).catch(() => setPushAvailable(false));
    }
  }, [data.phase]);

  const update = useCallback(async (patch) => {
    setSaving(true); setError('');
    try {
      const r = await auth.api.request('/api/me/notification-preferences', {
        method: 'PATCH',
        body: patch,
      });
      data.setValue(r);
    } catch (e) {
      setError(e?.message || 'Could not save preferences. Try again.');
      data.reload();
    } finally {
      setSaving(false);
    }
  }, [auth, data]);

  const updateQuietHours = useCallback((start, end) => {
    if ((start === null) !== (end === null)) return;
    update({ quietStartMin: start, quietEndMin: end });
  }, [update]);

  if (data.phase === 'loading') {
    return <section><h1>Notifications</h1><Skeleton shape="card" label="Loading notification settings…"/></section>;
  }
  if (data.phase === 'error') {
    return <section><h1>Notifications</h1><ErrorState onRetry={data.reload} label="Try again">{data.error}</ErrorState></section>;
  }

  const prefs = data.value;

  return (
    <section className="notification-settings-page">
      <h1>Notifications</h1>

      {pushAvailable === false && (
        <InlineNotice>
          Push notifications are not available in this build. In-app notifications still work.
        </InlineNotice>
      )}

      <Section title="Push notifications">
        <Switch
          label={pushAvailable ? 'Allow push notifications' : 'Push not available'}
          checked={prefs.pushEnabled === true}
          onChange={(e) => update({ pushEnabled: e.target.checked })}
          disabled={!pushAvailable || saving}
        />
        <p className="small">
          {pushAvailable
            ? 'Receive notifications even when the app is closed. You can change this in system settings too.'
            : 'This build was not configured with Firebase. In-app notifications still arrive while the app is open.'}
        </p>
      </Section>

      <Section title="Notification types">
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

      <Section title="Quiet hours">
        <p className="small">No push notifications will be sent during this window. In-app notifications are still delivered.</p>
        <div className="quiet-hours-row">
          <label>
            <span className="label">From</span>
            <input
              type="time"
              value={prefs.quietStartMin != null ? formatMin(prefs.quietStartMin).slice(0, 5) : ''}
              onChange={(e) => {
                const [h, m] = e.target.value.split(':').map(Number);
                if (Number.isFinite(h) && Number.isFinite(m)) {
                  updateQuietHours(h * 60 + m, prefs.quietEndMin);
                }
              }}
              onBlur={(e) => {
                if (!e.target.value && prefs.quietStartMin != null) {
                  updateQuietHours(null, null);
                }
              }}
            />
          </label>
          <label>
            <span className="label">To</span>
            <input
              type="time"
              value={prefs.quietEndMin != null ? formatMin(prefs.quietEndMin).slice(0, 5) : ''}
              onChange={(e) => {
                const [h, m] = e.target.value.split(':').map(Number);
                if (Number.isFinite(h) && Number.isFinite(m)) {
                  updateQuietHours(prefs.quietStartMin, h * 60 + m);
                }
              }}
              onBlur={(e) => {
                if (!e.target.value && prefs.quietEndMin != null) {
                  updateQuietHours(null, null);
                }
              }}
            />
          </label>
        </div>
        {prefs.quietStartMin != null && prefs.quietEndMin != null && (
          <p className="small">Quiet: {formatMin(prefs.quietStartMin)} – {formatMin(prefs.quietEndMin)} (your time, UTC{prefs.utcOffsetMin >= 0 ? '+' : ''}{prefs.utcOffsetMin / 60})</p>
        )}

        <label className="utc-offset-label">
          <span className="label">Your UTC offset</span>
          <select
            value={prefs.utcOffsetMin}
            onChange={(e) => update({ utcOffsetMin: Number(e.target.value) })}
            disabled={saving}
          >
            {UTC_OFFSETS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <p className="small">Used to calculate quiet hours. Change if your phone's time zone differs from your location.</p>
        </label>
      </Section>

      {error && <InlineNotice error>{error}</InlineNotice>}
      {saving && <InlineNotice>Saving…</InlineNotice>}
    </section>
  );
}