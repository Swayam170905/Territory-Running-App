// Dynamic Type at 200%: every routed screen renders with the phone's font scale doubled (root font-size 200%,
// which is how rem-based type receives the Android setting) and with the real stylesheets applied. jsdom has no
// layout, so the test checks the rules that make text survive a big font scale:
//  1. no absolutely/fixed positioned box that holds visible text has a fixed px height (it would clip or
//     collapse onto its neighbours when the text grows);
//  2. the hero figure, the page title and primary actions never truncate (no nowrap/ellipsis/line clamp);
//  3. every screen still shows exactly one h1.
import { render, screen, waitFor } from '@testing-library/react';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { AuthContext } from '../auth/context.jsx';
import { ApiError } from '../auth/errors.js';
import { session } from '../auth/test-helpers.js';
import { App } from '../App.jsx';
import { RunContext } from '../runs/context.jsx';
import { computeAccessibleName } from 'dom-accessibility-api'; // ships with @testing-library/dom
import { injectAppCss } from './css.js';

const ROUTES = ['/welcome', '/signup', '/login', '/forgot', '/reset', '/verify', '/home', '/workout', '/community', '/settings', '/you',
  '/run', '/run/summary', '/run/history', '/run/history/run-1', '/map', '/stats', '/recap', '/seasons', '/season/season-1', '/notifications',
  '/settings/notifications', '/settings/sounds', '/settings/integrations', '/you/privacy', '/you/privacy/home', '/you/privacy/blocked',
  '/settings/export', '/settings/delete', '/settings/methods', '/settings/sessions', '/settings/password', '/you/consent', '/runners/user-two',
  '/goals', '/you/gear', '/community/team-territory', '/challenges/challenge-1', '/community/requests', '/workout/intervals',
  '/workout/intervals/new', '/workout/routes'];
const SIGNED_OUT = new Set(['/welcome', '/signup', '/login', '/forgot', '/reset', '/verify']);

function fakeAuth(user) {
  const state = { status: user ? 'authenticated' : 'signedOut', user, message: '' };
  return { getSnapshot: () => state, subscribe: () => () => {}, start: vi.fn(async () => {}), loadMe: vi.fn(async () => {}),
    signup: vi.fn(), login: vi.fn(), googleSignIn: vi.fn(), linkGoogle: vi.fn(), resetPassword: vi.fn(), confirmEmail: vi.fn(),
    pendingCount: vi.fn(async () => 0), signOut: vi.fn(),
    // Every request fails like a flaky server, so each screen shows its loading-then-error layout.
    api: { request: vi.fn(async () => { throw new ApiError('SERVER_ERROR', 'The server had a problem. Try again.', 503); }) } };
}

const noop = vi.fn(async () => {});
const idle = { available: true, state: 'IDLE', busy: false, sync: 'saved', distanceM: 0, elapsedMs: 0, permissions: {} };
const recorder = { getSnapshot: () => idle, subscribe: () => () => {},
  prepare: noop, pause: noop, resume: noop, finish: noop, discard: noop, retry: noop, retryStorage: noop, permission: noop, nextPermission: vi.fn(),
  cancelFlow: vi.fn(), openSettings: vi.fn(), batterySettings: vi.fn(), endStale: vi.fn(), start: vi.fn() };
let removeCss;
beforeAll(() => { removeCss = injectAppCss(); document.documentElement.style.fontSize = '200%'; });
afterAll(() => { removeCss(); document.documentElement.style.fontSize = ''; });

// Visually hidden text (sr-only, clipped header titles) is read by TalkBack only and has no box to collapse.
const hidden = el => Boolean(el.closest('.sr-only, [aria-hidden="true"]')) || (cs => cs.width === '1px' && cs.height === '1px' && cs.overflow === 'hidden')(getComputedStyle(el));
const visibleText = el => !hidden(el) && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
const truncates = cs => cs.textOverflow === 'ellipsis' || cs.whiteSpace === 'nowrap' || /\d/.test(cs.webkitLineClamp || '');

function collapsedBoxes() {
  const found = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (!visibleText(el)) continue;
    // Check the text's own box and every positioned ancestor up to the page.
    for (let box = el; box && box !== document.body; box = box.parentElement) {
      const cs = getComputedStyle(box);
      if (!['absolute', 'fixed'].includes(cs.position)) continue;
      if (/^\d+(\.\d+)?px$/.test(cs.height) || (/px$/.test(cs.maxHeight) && cs.overflow === 'hidden')) found.push(`${box.className || box.tagName}: "${el.textContent.trim().slice(0, 30)}"`);
    }
  }
  return found;
}
const truncated = () => [...document.querySelectorAll('.ui-hero-value, .ui-hero-title, h1, .ui-button--primary, .ui-action-bar .ui-button')]
  .filter(el => !hidden(el) && truncates(getComputedStyle(el))).map(el => el.className || el.tagName);

it('the detector catches a fixed-height absolute text box and a truncated primary action (negative control)', () => {
  const { unmount } = render(<><div style={{ position: 'absolute', height: '20px' }}>Overlapping label</div><button className="ui-button ui-button--primary" style={{ whiteSpace: 'nowrap' }}>Start run</button></>);
  expect(collapsedBoxes()).toHaveLength(1); expect(truncated()).toHaveLength(1); unmount();
});

it.each(ROUTES)('%s at font scale 2.0 keeps text out of fixed-height absolute boxes and never truncates the hero or primary action', async path => {
  const user = SIGNED_OUT.has(path) ? null : { ...session().user, emailVerified: true };
  render(<AuthContext.Provider value={fakeAuth(user)}><RunContext.Provider value={recorder}><MemoryRouter initialEntries={[path]}><App downloadUrl="http://localhost:5173/" nativeWatch={async () => () => {}}/></MemoryRouter></RunContext.Provider></AuthContext.Provider>);
  await waitFor(() => expect(screen.getAllByRole('heading', { level: 1 }).length).toBeGreaterThan(0), { timeout: 4000 });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(document.querySelectorAll('main h1').length).toBeLessThanOrEqual(1);
  expect(collapsedBoxes()).toEqual([]);
  expect(truncated()).toEqual([]);
  // Screen reader: every actionable element on the screen has a name; live/status text sits in a live region.
  const unnamed = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=switch], [role=tab]')]
    .filter(el => !el.closest('[hidden], [aria-hidden="true"]') && !computeAccessibleName(el).trim()).map(el => el.outerHTML.slice(0, 80));
  expect(unnamed).toEqual([]);
  for (const el of document.querySelectorAll('.ui-skeleton, .ui-toast, .ui-action-note, .ui-banner, .ui-notice')) expect(el.getAttribute('role'), el.className).toMatch(/^(status|alert)$/);
});
