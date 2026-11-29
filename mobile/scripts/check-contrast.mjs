// Verifies WCAG contrast of the Clay & Pine tokens in src/styles.css, both themes.
// Text pairs need 4.5:1, UI/graphic pairs 3:1. Exits 1 on any failure.
// Tokens may point at other tokens (var(--x)); they are resolved through any depth.
import { readFileSync } from 'node:fs';
import process from 'node:process';
import console from 'node:console';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const rootBlock = css.match(/^:root,[^{]*\{([\s\S]*?)\n\}/m)?.[1];
const lightBlock = css.match(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\s*\}/)?.[1];
if (!rootBlock || !lightBlock) { console.error('Could not find the dark (:root) or light theme token blocks in styles.css'); process.exit(1); }
const parse = block => Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6}|var\(--[\w-]+\))\s*;/g)].map(m => [m[1], m[2]]));
const dark = parse(rootBlock);
if (Object.keys(dark).length < 20) { console.error('Dark token block parsed too few tokens; check the selector'); process.exit(1); }
const themes = { dark, light: { ...dark, ...parse(lightBlock) } };

function resolve(tokens, name, seen = new Set()) {
  const value = tokens[name];
  if (!value || seen.has(name)) return undefined;
  if (value.startsWith('#')) return value;
  seen.add(name);
  return resolve(tokens, value.slice(4, -1), seen);
}
const lum = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// Grounds: page, raised (cards/sections/inputs), raised-2 (sheets/dialogs). Old names resolve to the same.
const grounds = ['--bg', '--raised', '--raised-2', '--surface-raised-2', '--surface-raised'];
const text = ['--text', '--text-2', '--text-3', '--hero-ink', '--accent', '--warn', '--danger-text', '--ember-text'];
const checks = [
  ...grounds.flatMap(g => text.map(t => [t, g, 4.5])),
  ['--on-accent', '--accent', 4.5],
  ['--on-accent', '--accent-bright', 4.5],
  // Ember as a ring, stroke or icon on the page and on cards.
  ['--ember', '--bg', 3],
  ['--ember', '--raised', 3],
  // Cream is hero text on dark surfaces (the media screens and the dark theme).
  ['--cream', '--bg', 4.5, 'dark'],
  ['--cream', '--raised', 4.5, 'dark'],
  ['--cream', '--raised-2', 4.5, 'dark'],
  ['--cream', '--media-bg', 4.5],
  ['--map-other', '--map-bg', 3],
  ['--map-mine', '--map-bg', 3],
  ['--map-cooldown', '--map-bg', 3],
  ['--map-restricted', '--map-bg', 3],
];

let failed = 0, passed = 0;
for (const [name, tokens] of Object.entries(themes)) {
  for (const [fg, bg, min, only] of checks) {
    if (only && only !== name) continue;
    const [f, b] = [resolve(tokens, fg), resolve(tokens, bg)];
    if (!f || !b) { failed++; console.log(`UNRESOLVED ${name}: ${fg} on ${bg}`); continue; }
    const r = ratio(f, b);
    if (r < min) { failed++; console.log(`FAIL ${name}: ${fg} ${f} on ${bg} ${b} = ${r.toFixed(2)} (< ${min})`); } else passed++;
  }
}
console.log(failed ? `${failed} contrast failure(s)` : `contrast OK (dark + light, ${passed} pairs)`);
process.exit(failed ? 1 : 0);
