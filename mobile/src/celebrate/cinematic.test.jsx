// Integration: each takeover opened through the host, in both themes, closed by every dismiss path.
// The real sound player runs against a stub AudioContext, so these also prove when a cue really starts.
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeTopOverlay } from '../ui/index.jsx';
import { writeFeedbackPrefs } from '../ui/feedback-prefs.js';
import { canShare, shareSummary } from '../stats/share.js';
import { shareRecap } from '../recap/share.js';
import CelebrationHost from './host.jsx';
import { createCelebrationManager } from './manager.js';

vi.mock('../stats/share.js', () => ({ canShare: vi.fn(async () => true), shareSummary: vi.fn(async () => true) }));
vi.mock('../recap/card.js', () => ({ renderRecapPng: vi.fn(async () => 'UE5H') }));
vi.mock('../recap/share.js', () => ({ shareRecap: vi.fn(async () => true) }));

// Polyline encoding (the server's routeSegments format) for a short run east along one street.
function encode(points) {
  let out = '', pLat = 0, pLng = 0;
  const num = v => { let s = v < 0 ? ~(v << 1) : v << 1, r = ''; while (s >= 0x20) { r += String.fromCharCode((0x20 | (s & 0x1f)) + 63); s >>= 5; } return r + String.fromCharCode(s + 63); };
  for (const [lng, lat] of points) { const a = Math.round(lat * 1e5), b = Math.round(lng * 1e5); out += num(a - pLat) + num(b - pLng); pLat = a; pLng = b; }
  return out;
}
const route = [encode(Array.from({ length: 4 }, (_, i) => [4.89 + i * 0.0007, 52.37]))];
const season = { season: { name: 'Autumn 2026' }, participants: 40, me: { finalRank: 3, hexesHeld: 120, distanceM: 42000, runs: 9 }, placements: [{ metric: 'hexes', scope: 'global', rank: 3 }] };
const EVENTS = {
  hexes: { kind: 'hexes', key: 'hexes:r1', runId: 'r1', claimed: 47 },
  pb: { kind: 'pb', key: 'pb:r1', runId: 'r1', units: 'km', records: [{ kind: 'fastest5k', distanceM: 5000, durationS: 1490, first: false }, { kind: 'longest', distanceM: 5000, first: false }] },
  season: { kind: 'season', key: 'season:s1', seasonId: 's1' },
};
const EXPECT = {
  hexes: { title: 'Territory captured', cue: 'whoosh', announce: 'Territory captured: 47 hexes on this run.' },
  pb: { title: 'Fastest 5 km or more', cue: 'chime', announce: 'New personal best: fastest 5 km or more: 5.00 kilometres in 24 minutes 50 seconds, average pace 4 minutes 58 seconds per kilometre. Also 1 more best on this run.' },
  season: { title: 'Season ended', cue: 'swell', announce: 'Season ended: Autumn 2026. You finished number 3 for territory overall. Territory held: 120 hexes.' },
};

let started, contexts, vibrate, reduced;
class FakeAudioContext {
  constructor() { contexts.push(this); this.state = 'running'; this.destination = {}; }
  async resume() { this.state = 'running'; }
  async decodeAudioData(bytes) { return { name: bytes.name }; }
  createBufferSource() { const s = { connect() {}, start: () => started.push(s.buffer.name) }; return s; }
}
function api(extra = {}) {
  const routes = { '/api/runs/r1?pointLimit=1': { run: { id: 'r1', routeSegments: route } }, '/api/me/seasons/s1/result': season, '/api/me/profile': { profile: { preferredUnits: 'km' } },
    '/api/me/notifications?limit=20': { notifications: [] }, ...extra };
  return { request: vi.fn(async url => { if (url in routes) return routes[url]; throw Object.assign(new Error('not found'), { status: 404 }); }) };
}
function mount(event, { theme = 'dark', client = api() } = {}) {
  document.documentElement.dataset.theme = theme;
  const manager = createCelebrationManager({ storage: localStorage });
  const view = render(<><div className="app-shell"><button type="button">Behind</button></div><CelebrationHost api={client} manager={manager}/></>);
  screen.getByRole('button', { name: 'Behind' }).focus();
  if (event) act(() => { manager.request(event); });
  return { manager, client, view, user: userEvent.setup() };
}
beforeEach(() => {
  localStorage.clear(); started = []; contexts = []; reduced = false;
  vibrate = vi.fn(() => true); Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
  vi.stubGlobal('matchMedia', query => ({ matches: reduced && query.includes('reduce'), addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('fetch', vi.fn(async url => ({ ok: true, arrayBuffer: async () => ({ name: String(url).match(/(\w+)\.wav$/)[1] }) })));
  canShare.mockResolvedValue(true);
});
afterEach(() => { delete navigator.vibrate; vi.unstubAllGlobals(); delete document.documentElement.dataset.theme; });

const dismissals = {
  'Close button': async ({ user }) => user.click(screen.getByRole('button', { name: 'Close' })),
  'tap anywhere': async ({ user }) => user.click(screen.getByRole('heading', { level: 2 })),
  'Escape': async ({ user }) => user.keyboard('{Escape}'),
  'system back': async () => act(() => { expect(closeTopOverlay()).toBe(true); }),
};

describe.each(['dark', 'light'])('%s theme', theme => {
  describe.each(Object.keys(EVENTS))('%s moment', kind => {
    it('takes over the screen with Share focused first, announces the moment, plays its cue and gives a haptic', async () => {
      mount(EVENTS[kind], { theme });
      const dialog = await screen.findByRole('dialog', { name: EXPECT[kind].title });
      expect(dialog).toHaveClass(`cine--${kind}`); expect(dialog).toHaveAttribute('aria-modal', 'true');
      expect(document.documentElement.dataset.theme).toBe(theme);
      await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Share' })).toHaveFocus());
      expect(within(dialog).getByRole('button', { name: 'Close' })).toBeVisible();
      expect(document.querySelector('.app-shell').inert).toBe(true);
      expect(await within(dialog).findByText(EXPECT[kind].announce)).toHaveAttribute('role', 'status');
      await waitFor(() => expect(started).toEqual([EXPECT[kind].cue]));
      expect(vibrate).toHaveBeenCalled();
    });
    it.each(Object.keys(dismissals))('closes by %s, exactly once, and gives focus back', async path => {
      const ctx = mount(EVENTS[kind], { theme }), onChange = vi.fn();
      ctx.manager.subscribe(onChange);
      await screen.findByRole('dialog', { name: EXPECT[kind].title });
      await dismissals[path](ctx);
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(ctx.manager.getSnapshot().current).toBeNull(); expect(onChange).toHaveBeenCalledTimes(1);
      expect(document.querySelector('.app-shell').inert).toBe(false);
      expect(screen.getByRole('button', { name: 'Behind' })).toHaveFocus();
    });
  });
});

describe('hex capture', () => {
  it('stagger-renders the route hexes onto the thumbnail, counts up to +47, light haptic first and medium at the end', async () => {
    mount(EVENTS.hexes);
    const dialog = await screen.findByRole('dialog', { name: 'Territory captured' });
    await waitFor(() => expect(dialog.querySelectorAll('.cine-hex').length).toBeGreaterThan(2));
    const hexes = [...dialog.querySelectorAll('.cine-hex')];
    expect(hexes.map(h => h.style.animationDelay)).toEqual(hexes.map((_, i) => `${i * 120}ms`));
    expect(dialog.querySelector('.cine-route')).toBeTruthy();
    expect(dialog.querySelector('.cine-value .sr-only')).toHaveTextContent('47'); expect(dialog).toHaveTextContent('hexes');
    expect(vibrate.mock.calls[0][0]).toBe(8);
    await waitFor(() => expect(vibrate).toHaveBeenLastCalledWith(18), { timeout: 3000 });
  });
  it('Share sends the capture and does not close the takeover', async () => {
    const { user } = mount(EVENTS.hexes);
    await user.click(await screen.findByRole('button', { name: 'Share' }));
    expect(shareSummary).toHaveBeenCalledWith('I captured 47 hexes on my run with Territory.');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
  it('without a route it still shows the number', async () => {
    mount(EVENTS.hexes, { client: api({ '/api/runs/r1?pointLimit=1': { run: { id: 'r1', routeSegments: [] } } }) });
    const dialog = await screen.findByRole('dialog', { name: 'Territory captured' });
    expect(dialog.querySelector('.cine-hex')).toBeNull(); expect(dialog.querySelector('.cine-value .sr-only')).toHaveTextContent('47');
    await waitFor(() => expect(vibrate).toHaveBeenCalledWith(8)); expect(dialog.querySelector('.cine-hex')).toBeNull();
    await waitFor(() => expect(vibrate).toHaveBeenLastCalledWith(18), { timeout: 4000 });
  });
});

describe('reduced motion', () => {
  it.each(Object.keys(EVENTS))('%s: no animation and no sound; the end state shows at once', async kind => {
    reduced = true;
    mount(EVENTS[kind]);
    const dialog = await screen.findByRole('dialog', { name: EXPECT[kind].title });
    expect(dialog).toHaveClass('cine--still');
    if (kind === 'hexes') {
      await waitFor(() => expect(dialog.querySelectorAll('.cine-hex').length).toBeGreaterThan(2));
      expect([...dialog.querySelectorAll('.cine-hex')].every(h => !h.style.animationDelay)).toBe(true);
      expect(dialog.querySelector('.cine-value')).toHaveTextContent('+47');
    }
    await new Promise(r => setTimeout(r, 50));
    expect(started).toEqual([]); expect(contexts).toHaveLength(0); expect(vibrate).not.toHaveBeenCalled();
  });
});

it('reduced motion: the manager still queues the moment and the takeover opens still (cine--still), with its full announcement', async () => { reduced = true; const { manager } = mount(EVENTS.season); expect(manager.getSnapshot().current?.key).toBe(EVENTS.season.key); expect(await screen.findByRole('dialog', { name: EXPECT.season.title })).toHaveClass('cine--still'); await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(EXPECT.season.announce)); });

describe('sounds and haptics switches', () => {
  it('Celebration sounds off: the takeover still shows, silently; Haptic feedback off: no vibration', async () => {
    writeFeedbackPrefs({ sounds: false, haptics: false });
    mount(EVENTS.pb);
    await screen.findByRole('dialog', { name: 'Fastest 5 km or more' });
    await new Promise(r => setTimeout(r, 50));
    expect(started).toEqual([]); expect(vibrate).not.toHaveBeenCalled();
  });
});

describe('personal best', () => {
  it('drops the ribbon and leads with the best record, listing the others', async () => {
    mount(EVENTS.pb);
    const dialog = await screen.findByRole('dialog', { name: 'Fastest 5 km or more' });
    expect(dialog.querySelector('.cine-ribbon')).toHaveTextContent('New personal best');
    expect(dialog).toHaveTextContent('4:58'); expect(dialog).toHaveTextContent('5.00 km in 24:50'); expect(dialog).toHaveTextContent('Longest run: 5.00 km');
    expect(vibrate).toHaveBeenCalledWith([14, 40, 14]);
  });
  it('when this phone cannot share, Close is focused first and Share is not offered', async () => {
    canShare.mockResolvedValue(false);
    mount(EVENTS.pb);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Close' })).toHaveFocus());
    expect(within(dialog).queryByRole('button', { name: 'Share' })).toBeNull();
  });
});

describe('season end', () => {
  const ended = { '/api/me/notifications?limit=20': { notifications: [{ id: 'n1', type: 'SEASON_ENDED', target: { kind: 'season', id: 's1' } }] } };
  it('opens by itself on app open for an unseen season, once, and shares the badge card', async () => {
    const first = mount(null, { client: api(ended) });
    const dialog = await screen.findByRole('dialog', { name: 'Season ended' });
    expect(dialog).toHaveTextContent('#3'); expect(dialog).toHaveTextContent('territory overall'); expect(dialog).toHaveTextContent('120 hexes');
    await first.user.click(within(dialog).getByRole('button', { name: 'Share' }));
    expect(shareRecap).toHaveBeenCalledWith({ base64: 'UE5H', text: expect.stringContaining('Autumn 2026: #3 for territory overall') });
    await first.user.click(within(dialog).getByRole('button', { name: 'Close' }));
    first.view.unmount();
    const again = mount(null, { client: api(ended) });
    await waitFor(() => expect(again.client.request).toHaveBeenCalledWith('/api/me/notifications?limit=20'));
    expect(screen.queryByRole('dialog')).toBeNull(); expect(JSON.parse(localStorage.getItem('tr.celebrations.seen'))).toEqual(['season:s1']);
  });
  it('a season you did not run in closes quietly; a failed lookup changes nothing', async () => {
    const { manager } = mount(EVENTS.season, { client: api({ '/api/me/seasons/s1/result': { ...season, me: null } }) });
    await waitFor(() => expect(manager.getSnapshot().current).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull(); expect(started).toEqual([]);
  });
});
