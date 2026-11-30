import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { AuthContext } from '../auth/context.jsx';
import { session } from '../auth/test-helpers.js';
import { App } from '../App.jsx';
import { setPushEnvironment, isPushAvailable, registerForPush, requestPermission, checkPermission } from './push.js';
import { ELIGIBLE_KEY, EXPLAINER_KEY, EXPLAINER_SNOOZE_MS, noteRunFinished, recordExplainerOutcome, resetPushServiceForTests, routeForNotification,
  setAuthController, setupPushNotifications, shouldShowPermissionExplainer, unregisterPushToken } from './service.js';
import { PushPermissionExplainer, PushPermissionExplainerHost } from './PermissionExplainer.jsx';
import { NotificationSettingsPage } from './Settings.jsx';

const PREFS = { pushEnabled: true, hexLost: true, kudos: true, comment: true, follower: true, team: true, challenge: true, goal: true, season: true, quietStartMin: null, quietEndMin: null, utcOffsetMin: 330 };
function fakePlugin(permission = 'prompt', afterRequest = 'granted') {
  let state = permission;
  return {
    checkPermissions: vi.fn(async () => ({ receive: state })),
    requestPermissions: vi.fn(async () => { state = afterRequest; return { receive: state }; }),
    register: vi.fn(async () => {}), unregister: vi.fn(async () => {}), createChannel: vi.fn(async () => {}),
    addListener: vi.fn(async () => ({ remove: () => {} })),
  };
}
function fakeAuth(handler = () => PREFS) {
  const snap = { status: 'authenticated', user: { ...session().user, emailVerified: true }, message: '' };
  return { getSnapshot: () => snap, subscribe: () => () => {}, start: vi.fn(async () => {}), loadMe: vi.fn(async () => {}), navigate: vi.fn(), pendingCount: vi.fn(async () => 0),
    api: { request: vi.fn(async (path, opts) => handler(path, opts)) } };
}
beforeEach(() => { localStorage.clear(); resetPushServiceForTests(); });
afterEach(() => { setPushEnvironment(null); setAuthController(null); });

it('BUG-02 push is unavailable without the build flag, so register() is never reached', async () => {
  const plugin = fakePlugin('granted');
  setPushEnvironment({ configured: false, platform: 'android', plugin });
  expect(isPushAvailable()).toBe(false);
  expect(await registerForPush()).toBe(false);
  expect(await requestPermission()).toEqual({ receive: 'denied' });
  expect(await checkPermission()).toBe('unavailable');
  setAuthController(fakeAuth());
  expect(await setupPushNotifications({ prompt: true, enable: true })).toBe(false);
  expect(plugin.register).not.toHaveBeenCalled();
  expect(plugin.requestPermissions).not.toHaveBeenCalled();
});

it('BUG-02 the default test build (no google-services.json) reports push as unavailable', () => {
  expect(isPushAvailable()).toBe(false);
});

it('BUG-02 web preview never touches the plugin even if configured', async () => {
  const plugin = fakePlugin('granted');
  setPushEnvironment({ configured: true, platform: 'web', plugin });
  expect(await registerForPush()).toBe(false);
  expect(plugin.register).not.toHaveBeenCalled();
});

it('BUG-02 a rejected native register() is contained', async () => {
  const plugin = fakePlugin('granted'); plugin.register.mockRejectedValue(new Error('Push notifications are not configured in this build.'));
  setPushEnvironment({ configured: true, platform: 'android', plugin });
  expect(await registerForPush()).toBe(false);
});

it('BUG-02 sign-in setup never shows the system prompt; it only registers when already granted', async () => {
  const plugin = fakePlugin('prompt');
  setPushEnvironment({ configured: true, platform: 'android', plugin });
  setAuthController(fakeAuth());
  expect(await setupPushNotifications()).toBe(false);
  expect(plugin.requestPermissions).not.toHaveBeenCalled();
  expect(plugin.register).not.toHaveBeenCalled();
  const granted = fakePlugin('granted');
  setPushEnvironment({ configured: true, platform: 'android', plugin: granted });
  expect(await setupPushNotifications()).toBe(true);
  expect(granted.addListener).toHaveBeenCalledWith('registration', expect.any(Function));
  expect(granted.register).toHaveBeenCalledOnce();
  expect(granted.createChannel).toHaveBeenCalledWith(expect.objectContaining({ id: 'default' }));
});

it('BUG-01 explainer eligibility: only after a finished run, only while the system would prompt, dismissal snoozed', async () => {
  const plugin = fakePlugin('prompt');
  setPushEnvironment({ configured: true, platform: 'android', plugin });
  setAuthController(fakeAuth());
  expect(await shouldShowPermissionExplainer()).toBe(false); // no finished run yet
  noteRunFinished();
  expect(localStorage.getItem(ELIGIBLE_KEY)).toBe('1');
  expect(await shouldShowPermissionExplainer()).toBe(true);
  const now = Date.now();
  recordExplainerOutcome('dismissed', now);
  expect(await shouldShowPermissionExplainer(now + 24 * 3600 * 1000)).toBe(false);
  expect(await shouldShowPermissionExplainer(now + EXPLAINER_SNOOZE_MS + 1)).toBe(true);
  recordExplainerOutcome('denied', now);
  expect(await shouldShowPermissionExplainer(now + EXPLAINER_SNOOZE_MS * 10)).toBe(false);
});

it('BUG-01 never eligible when push is unavailable, and never when permission is already granted', async () => {
  setPushEnvironment({ configured: false, platform: 'android', plugin: fakePlugin('prompt') });
  setAuthController(fakeAuth());
  noteRunFinished(); localStorage.setItem(ELIGIBLE_KEY, '1');
  expect(await shouldShowPermissionExplainer()).toBe(false);
  setPushEnvironment({ configured: true, platform: 'android', plugin: fakePlugin('granted') });
  expect(await shouldShowPermissionExplainer()).toBe(false);
});

function renderExplainer(onClose = vi.fn()) {
  render(<MemoryRouter><PushPermissionExplainer onClose={onClose}/></MemoryRouter>);
  return { onClose, user: userEvent.setup() };
}
it.each([
  ['Not now', async user => user.click(screen.getByRole('button', { name: 'Not now' }))],
  ['the close button', async user => user.click(screen.getByRole('button', { name: 'Close' }))],
  ['Escape / Android back', async user => user.keyboard('{Escape}')],
  ['the scrim', async () => fireEvent.click(document.querySelector('.ui-scrim'))],
])('BUG-01 %s closes the explainer and remembers the dismissal', async (_name, close) => {
  setPushEnvironment({ configured: true, platform: 'android', plugin: fakePlugin('prompt') });
  const { onClose, user } = renderExplainer();
  await close(user);
  expect(onClose).toHaveBeenCalledWith(false);
  expect(JSON.parse(localStorage.getItem(EXPLAINER_KEY)).outcome).toBe('dismissed');
});

it('BUG-02 Allow asks the system, enables push and registers once, then closes', async () => {
  const plugin = fakePlugin('prompt', 'granted');
  setPushEnvironment({ configured: true, platform: 'android', plugin });
  const auth = fakeAuth(path => path.endsWith('notification-preferences') ? { ...PREFS, pushEnabled: false } : {});
  setAuthController(auth);
  const { onClose, user } = renderExplainer();
  await user.click(screen.getByRole('button', { name: 'Allow notifications' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledWith(true));
  expect(auth.api.request).toHaveBeenCalledWith('/api/me/notification-preferences', { method: 'PATCH', body: { pushEnabled: true } });
  expect(plugin.requestPermissions).toHaveBeenCalledOnce();
  expect(plugin.register).toHaveBeenCalledOnce();
  expect(JSON.parse(localStorage.getItem(EXPLAINER_KEY)).outcome).toBe('allowed');
});

it('BUG-02 Allow then deny explains how to turn it on later and can be closed', async () => {
  const plugin = fakePlugin('prompt', 'denied');
  setPushEnvironment({ configured: true, platform: 'android', plugin });
  setAuthController(fakeAuth());
  const { onClose, user } = renderExplainer();
  await user.click(screen.getByRole('button', { name: 'Allow notifications' }));
  expect(await screen.findByText(/Notifications are off/)).toBeVisible();
  expect(plugin.register).not.toHaveBeenCalled();
  await user.click(screen.getAllByRole('button', { name: 'Close' }).at(-1));
  expect(onClose).toHaveBeenCalledWith(false);
  expect(JSON.parse(localStorage.getItem(EXPLAINER_KEY)).outcome).toBe('denied');
});

it('BUG-01 host shows after a finished run, closes on X and stays away after remount', async () => {
  setPushEnvironment({ configured: true, platform: 'android', plugin: fakePlugin('prompt') });
  setAuthController(fakeAuth());
  const first = render(<MemoryRouter initialEntries={['/home']}><PushPermissionExplainerHost/></MemoryRouter>);
  await act(async () => {});
  expect(screen.queryByRole('dialog')).toBeNull();
  await act(async () => { noteRunFinished(); });
  expect(await screen.findByRole('dialog', { name: 'Get notified when it matters' })).toBeVisible();
  await userEvent.setup().click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  first.unmount();
  render(<MemoryRouter initialEntries={['/home']}><PushPermissionExplainerHost/></MemoryRouter>);
  await act(async () => {});
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('BUG-01 host never covers the live recorder or the run summary', async () => {
  setPushEnvironment({ configured: true, platform: 'android', plugin: fakePlugin('prompt') });
  setAuthController(fakeAuth());
  localStorage.setItem(ELIGIBLE_KEY, '1');
  render(<MemoryRouter initialEntries={['/run/summary']}><PushPermissionExplainerHost/></MemoryRouter>);
  await act(async () => {});
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('BUG-01 a signed-in app without push never renders the explainer and the app stays interactive', async () => {
  const auth = fakeAuth(path => path.includes('releases') ? { versionCode: 1 } : path.includes('unread') ? { unreadCount: 0 } : {});
  localStorage.setItem(ELIGIBLE_KEY, '1');
  render(<AuthContext.Provider value={auth}><MemoryRouter initialEntries={['/settings']}><App downloadUrl="http://localhost:5173/" nativeWatch={async () => () => {}}/></MemoryRouter></AuthContext.Provider>);
  expect(await screen.findByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await act(async () => {});
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.querySelector('.app-shell')?.inert ?? false).toBe(false);
});

it('notification taps route to screens that exist (team notices go to Community)', () => {
  expect(routeForNotification({ type: 'TEAM', targetKind: 'team', targetId: 'abc' })).toBe('/community');
  expect(routeForNotification({ type: 'KUDOS', targetKind: 'run', targetId: 'r1' })).toBe('/run/history/r1');
  expect(routeForNotification({ type: 'UNKNOWN' })).toBe('/notifications');
});

it('sign-out unregisters the device token on the server while the session still exists', async () => {
  const plugin = fakePlugin('granted'); let onRegistration;
  plugin.addListener.mockImplementation(async (name, callback) => { if (name === 'registration') onRegistration = callback; return { remove: () => {} }; });
  setPushEnvironment({ configured: true, platform: 'android', plugin });
  const auth = fakeAuth(); setAuthController(auth);
  await setupPushNotifications();
  await act(async () => onRegistration({ value: 'token_'.padEnd(40, 'x') }));
  expect(auth.api.request).toHaveBeenCalledWith('/api/me/devices', expect.objectContaining({ method: 'PUT' }));
  await unregisterPushToken();
  expect(auth.api.request).toHaveBeenCalledWith('/api/me/devices/unregister', { method: 'POST', body: { token: 'token_'.padEnd(40, 'x') } });
  expect(plugin.unregister).toHaveBeenCalledOnce();
});

function renderSettings(handler, pushAvailable = false) {
  const auth = fakeAuth(handler);
  render(<AuthContext.Provider value={auth}><MemoryRouter><NotificationSettingsPage pushAvailable={pushAvailable}/></MemoryRouter></AuthContext.Provider>);
  return { auth, user: userEvent.setup() };
}
it('BUG-02 settings hide push controls and quiet hours when push is not in the build', async () => {
  renderSettings(() => PREFS, false);
  expect(await screen.findByText(/aren’t available in this version/)).toBeVisible();
  expect(screen.queryByRole('switch', { name: /push/i })).toBeNull();
  expect(screen.queryByLabelText('Quiet hours start')).toBeNull();
  expect(screen.getByRole('switch', { name: 'Kudos' })).toBeEnabled();
});

it('notification type switches save without a client error (useResource.setValue)', async () => {
  const { auth, user } = renderSettings((path, opts) => opts?.method === 'PATCH' ? { ...PREFS, ...opts.body } : PREFS);
  await user.click(await screen.findByRole('switch', { name: 'Kudos' }));
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Kudos' })).not.toBeChecked());
  expect(auth.api.request).toHaveBeenCalledWith('/api/me/notification-preferences', { method: 'PATCH', body: { kudos: false } });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText(/not a function/)).toBeNull();
});

it('quiet hours can be set: one PATCH once both times are chosen', async () => {
  const { auth } = renderSettings((path, opts) => opts?.method === 'PATCH' ? { ...PREFS, ...opts.body } : PREFS, true);
  fireEvent.change(await screen.findByLabelText('Quiet hours start'), { target: { value: '22:00' } });
  expect(auth.api.request).not.toHaveBeenCalledWith('/api/me/notification-preferences', expect.objectContaining({ method: 'PATCH' }));
  expect(screen.getByText('Choose both times to turn on quiet hours.')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Quiet hours end'), { target: { value: '06:30' } });
  await waitFor(() => expect(auth.api.request).toHaveBeenCalledWith('/api/me/notification-preferences', { method: 'PATCH', body: { quietStartMin: 1320, quietEndMin: 390 } }));
  expect(await screen.findByText(/Quiet from 22:00 to 06:30 \(UTC\+05:30\)/)).toBeVisible();
});
