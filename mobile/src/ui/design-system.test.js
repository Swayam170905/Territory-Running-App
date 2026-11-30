// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HAPTICS, haptic, hapticPattern } from './haptics.js';
import { writeFeedbackPrefs } from './feedback-prefs.js';
import { checkNamedTokens, emberOnButtons, scanText } from '../../scripts/check-palette.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const styles = read('../styles.css'), motion = read('./motion.css'), ui = read('./ui.css');
const root = styles.match(/^:root,[^{]*\{([\s\S]*?)\n\}/m)[1];
const light = styles.match(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\s*\}/)[1];
const token = (block, name) => block.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();

describe('design tokens (styles.css)', () => {
  it('locks the spacing scale 4/8/12/16/20/24/32/40/48/64', () => {
    expect([1, 2, 3, 4, 5, 6, 8, 10, 12, 16].map(n => token(root, `--sp-${n}`))).toEqual(['4px', '8px', '12px', '16px', '20px', '24px', '32px', '40px', '48px', '64px']);
  });
  it('locks the radius scale: 8 chips, 12 controls, 16 cards, 24 sheets; old names alias it', () => {
    expect(['--r-chip', '--r-control', '--r-card', '--r-sheet'].map(n => token(root, n))).toEqual(['8px', '12px', '16px', '24px']);
    expect(token(root, '--r-lg')).toBe('var(--r-card)'); expect(token(root, '--r-xl')).toBe('var(--r-sheet)');
  });
  it('defines the type scale in rem, capping display and title near 130%', () => {
    expect(token(root, '--fs-display-1')).toBe('min(2.5rem, 52px)');
    expect(token(root, '--fs-display-2')).toBe('min(2rem, 42px)');
    expect(token(root, '--fs-title-1')).toBe('min(1.5rem, 32px)');
    expect(token(root, '--fs-title-2')).toBe('min(1.25rem, 26px)');
    expect(token(root, '--fs-body')).toBe('1rem'); expect(token(root, '--fs-body-2')).toBe('.875rem'); expect(token(root, '--fs-caption')).toBe('.75rem');
    expect(token(root, '--font-body')).toMatch(/^'Barlow',/); expect(token(root, '--font-display')).toMatch(/^'Barlow Condensed',/); expect(token(root, '--font-heading')).toBe('var(--font-display)');
  });
  it('no component stylesheet sets a px font size (Dynamic Type must apply)', () => {
    for (const css of [ui, styles.replace(root, '')]) expect(css).not.toMatch(/font(-size)?:[^;]*\b\d+px\s*\/|font-size:\s*\d+px/);
  });
  it('defines elevation: Mist steps in dark, subtle shadows in light', () => {
    expect(token(root, '--raised')).toBe('var(--mist-1)'); expect(token(root, '--raised-2')).toBe('var(--mist-2)'); expect(token(root, '--shadow-raised')).toBe('none');
    expect(token(light, '--raised')).toBe('#fbf8f1'); expect(token(light, '--shadow-raised')).toMatch(/rgba\(31, 36, 33/);
    expect(token(root, '--surface-raised-2')).toBe('var(--raised)'); expect(token(root, '--surface-raised')).toBe('var(--raised-2)');
  });
  it('adds the named palette: Ember, Cream, Mist (earth tones)', () => {
    expect(token(root, '--ember')).toBe('#ac5540'); expect(token(light, '--ember')).toBe('#9e4530');
    expect(token(root, '--cream')).toBe('#ede4d3'); expect(token(light, '--bg')).toMatch(/^#ede4d3/);
    expect(['--mist-1', '--mist-2', '--mist-3'].map(n => token(root, n))).toEqual(['#2a2420', '#322a26', '#3a3230']);
  });
  it('keeps Ember off every button rule and pine as the primary fill', () => {
    expect(emberOnButtons(ui)).toEqual([]); expect(ui).toMatch(/\.ui-button--primary \{ background: var\(--accent\)/);
  });
  it('touch targets: chips, small buttons and segments are 48 px', () => {
    expect(token(root, '--touch')).toBe('48px');
    expect(ui).toMatch(/\.ui-chip \{[^}]*min-height: var\(--touch\)/); expect(ui).toMatch(/\.ui-button--sm \{[^}]*min-height: var\(--touch\)/);
    expect(ui).toMatch(/\.ui-segmented button \{[^}]*min-height: var\(--touch\)/); expect(ui).toMatch(/\.ui-tab \{[^}]*min-height: var\(--touch\)/);
  });
  it('the button press is a 2 px move, not a scale', () => {
    expect(ui).toMatch(/\.ui-button:active:not\(:disabled\) \{ transform: translateY\(2px\); \}/);
  });
});

describe('token graph', () => {
  // jsdom does not resolve custom properties, so a token that points at itself (directly or
  // through others) would silently fall back to inherited values on the phone. Guard it here.
  const all = styles + motion;
  const defs = {};
  for (const [, name, value] of all.matchAll(/(--[\w-]+):\s*([^;]+);/g)) (defs[name] ??= []).push(value);
  const refs = value => [...value.matchAll(/var\((--[\w-]+)/g)].map(m => m[1]);
  it('has no reference cycles', () => {
    const cycle = (name, path) => path.includes(name) ? [...path, name] : (defs[name] || []).flatMap(refs).map(r => cycle(r, [...path, name])).find(Boolean);
    expect(Object.keys(defs).map(n => cycle(n, [])).filter(Boolean)).toEqual([]);
  });
  it('every token a stylesheet reads is defined (or is a local, component-set variable)', () => {
    const local = new Set(['--i', '--team', '--hold-ms', '--progress', '--main-pb', '--safe-area-inset-top', '--safe-area-inset-right', '--safe-area-inset-bottom', '--safe-area-inset-left']);
    const sheets = import.meta.glob('../**/*.css', { query: '?raw', import: 'default', eager: true });
    expect(Object.keys(sheets).length).toBeGreaterThan(8);
    const missing = new Set();
    for (const css of [...Object.values(sheets), styles]) for (const [, name] of css.matchAll(/var\((--[\w-]+)/g)) if (!defs[name] && !local.has(name)) missing.add(name);
    expect([...missing]).toEqual([]);
  });
});

describe('motion tokens (motion.css)', () => {
  it('defines 120/180/240/320/480 ms and the three easings', () => {
    expect([1, 2, 3, 4, 5].map(n => token(motion, `--dur-${n}`))).toEqual(['120ms', '180ms', '240ms', '320ms', '480ms']);
    expect(token(motion, '--ease-standard')).toBeTruthy(); expect(token(motion, '--ease-accelerate')).toBeTruthy(); expect(token(motion, '--ease-decelerate')).toBeTruthy();
  });
  it('reduced motion collapses every duration to instant', () => {
    const reduced = motion.match(/@media \(prefers-reduced-motion: reduce\) \{\s*:root \{([^}]*)\}/)[1];
    expect([1, 2, 3, 4, 5].map(n => token(reduced, `--dur-${n}`))).toEqual(['0ms', '0ms', '0ms', '0ms', '0ms']);
  });
  it('old motion names resolve to the new scale', () => {
    expect(token(motion, '--motion-press')).toBe('var(--dur-1)'); expect(token(motion, '--motion-sheet')).toBe('var(--dur-4)'); expect(token(motion, '--ease-enter')).toBe('var(--ease-decelerate)');
  });
});

describe('haptic tokens (haptics.js)', () => {
  afterEach(() => { delete navigator.vibrate; vi.unstubAllGlobals(); });
  it('maps light, medium, success, warning and the overtake thwump; confirm is an alias of success', () => {
    expect(Object.keys(HAPTICS)).toEqual(['light', 'medium', 'success', 'warning', 'thwump']);
    expect(hapticPattern('confirm')).toEqual(HAPTICS.success); expect(hapticPattern('nope')).toBe(HAPTICS.light);
  });
  it('wraps navigator.vibrate and never throws', () => {
    const vibrate = vi.fn(() => true); Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    expect(haptic('warning')).toBe(true); expect(vibrate).toHaveBeenCalledWith(HAPTICS.warning);
    vibrate.mockImplementation(() => { throw new Error('denied'); }); expect(haptic('medium')).toBe(false);
  });
  it('the Haptic feedback switch turns every haptic off', () => {
    const vibrate = vi.fn(() => true); Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    const store = new Map(); vi.stubGlobal('localStorage', { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) });
    expect(haptic('thwump')).toBe(true); expect(vibrate).toHaveBeenLastCalledWith([32, 50, 14]);
    writeFeedbackPrefs({ haptics: false }); vibrate.mockClear();
    for (const kind of Object.keys(HAPTICS)) expect(haptic(kind)).toBe(false);
    expect(vibrate).not.toHaveBeenCalled();
    writeFeedbackPrefs({ haptics: true }); expect(haptic('light')).toBe(true);
  });
  it('is a no-op without vibration support or under reduced motion', () => {
    expect(haptic('light')).toBe(false);
    const vibrate = vi.fn(); Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    vi.stubGlobal('matchMedia', query => ({ matches: query.includes('reduce') }));
    expect(haptic('success')).toBe(false); expect(vibrate).not.toHaveBeenCalled();
  });
});

describe('palette and contrast guards', () => {
  it('named tokens must exist, be literals and stay earth tones', () => {
    const good = ':root, .x {\n  --accent: #6fb59a;\n  --danger: #e58a72;\n  --ember: #ac5540;\n  --cream: #ede4d3;\n  --mist-1: #2a2420;\n  --mist-2: #322a26;\n  --mist-3: #3a3230;\n}';
    expect(checkNamedTokens(good)).toEqual([]);
    expect(checkNamedTokens(good.replace('#ac5540', '#ff2a00')).join()).toMatch(/too saturated/);
    expect(checkNamedTokens(good.replace('#6fb59a', ['#b5', 'ff14'].join(''))).join()).toMatch(/banned lime/);
    expect(checkNamedTokens(good.replace('  --cream: #ede4d3;\n', '')).join()).toMatch(/--cream is missing/);
  });
  it('fails Ember on a button and passes it on a record', () => {
    expect(emberOnButtons('.ui-button--primary { background: var(--ember); }')).toHaveLength(1);
    expect(emberOnButtons('.record-moment { border-color: var(--ember-ring); }')).toEqual([]);
    expect(scanText('a { color: #ac5540; }', false)[0]).toMatch(/outside the token files/);
  });
  it('both scripts pass on the real sources', () => {
    const cwd = fileURLToPath(new URL('../..', import.meta.url));
    expect(execFileSync(process.execPath, ['scripts/check-palette.mjs'], { cwd, encoding: 'utf8' })).toMatch(/Palette guard passed/);
    expect(execFileSync(process.execPath, ['scripts/check-contrast.mjs'], { cwd, encoding: 'utf8' })).toMatch(/contrast OK \(dark \+ light/);
  });
});
