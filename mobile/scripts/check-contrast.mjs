// Verifies WCAG contrast of the Clay & Pine tokens in src/styles.css, both themes.
// Text pairs need 4.5:1, UI/graphic pairs 3:1. Exits 1 on any failure.
// Tokens may point at other tokens (var(--x)) through any depth; translucent fills (chips, badges, notices,
// danger buttons) are composited over the surface they sit on. Decorative art (--illo-2) is exempt.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import process from 'node:process';
import console from 'node:console';
import { checkPair, themesFrom } from './contrast-lib.mjs';


// Grounds: page, raised (cards/sections/inputs), raised-2 (sheets/dialogs) and raised-pressed, which is also
// the dark depth step for anything nested in a sheet or dialog (Mist 3). Old names resolve to the same.
const grounds = ['--bg', '--raised', '--raised-2', '--raised-pressed', '--surface-raised-2', '--surface-raised'];
const text = ['--text', '--text-2', '--text-3', '--hero-ink', '--accent', '--warn', '--danger-text', '--ember-text'];
const solid = ['--bg', '--raised', '--raised-2'];
export const checks = [
  ...grounds.flatMap(g => text.map(t => [t, [g], 4.5])),
  ['--on-accent', ['--accent'], 4.5],
  ['--on-accent', ['--accent-bright'], 4.5],
  // Translucent component fills, on each surface they appear on.
  ...solid.flatMap(g => [
    ['--accent', [g, '--accent-dim'], 4.5],          // selected chip, delta chip, my leaderboard row
    ['--text', [g, '--accent-dim'], 4.5],            // text on the accent-dim row and goal celebration
    ['--danger-ink', [g, '--danger-dim'], 4.5],      // danger button
    ['--danger-text', [g, '--danger-dim'], 4.5],     // error notice and error banner
    ['--text', [g, '--ember-dim'], 4.5],             // record-moment block
    ['--text', [g, '--fill-3'], 4.5],                // secondary button, segmented track
    ['--text-2', [g, '--fill-3'], 4.5],              // unselected segment
    ['--text-2', [g, '--fill-2'], 4.5],              // inline notice
  ]),
  ['--text', ['--bg', '--toast-bg'], 4.5],
  ['--text-2', ['--bg', '--toast-bg'], 4.5],
  ['--on-accent', ['--danger'], 4.5],                // unread count on the tab bar
  ['--text-3', ['--bg', '--bg-glass'], 4.5],         // inactive tab label on the glass tab bar
  // Ember as a ring, stroke or icon on the page and on cards.
  ['--ember', ['--bg'], 3],
  ['--ember', ['--raised'], 3],
  // Pine and Clay as UI strokes (focus is ochre, checked switch track is pine).
  ['--focus', ['--bg'], 3],
  ['--focus', ['--raised-2'], 3],
  ['--accent', ['--raised-pressed'], 3],
  // Cream is hero text on dark surfaces (the media screens and the dark theme).
  ['--cream', ['--bg'], 4.5, 'dark'],
  ['--cream', ['--raised'], 4.5, 'dark'],
  ['--cream', ['--raised-2'], 4.5, 'dark'],
  ['--cream', ['--mist-3'], 4.5, 'dark'],
  ['--cream', ['--media-bg'], 4.5],
  ['--map-other', ['--map-bg'], 3],
  ['--map-mine', ['--map-bg'], 3],
  ['--map-cooldown', ['--map-bg'], 3],
  ['--map-restricted', ['--map-bg'], 3],
];

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const themes = themesFrom(readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8'));
  let failed = 0, passed = 0;
  for (const [name, tokens] of Object.entries(themes)) {
    for (const pair of checks) {
      if (pair[3] && pair[3] !== name) continue;
      const result = checkPair(tokens, pair), label = `${pair[0]} on ${pair[1].join(' + ')}`;
      if (result.unresolved) { failed++; console.log(`UNRESOLVED ${name}: ${label}`); }
      else if (!result.ok) { failed++; console.log(`FAIL ${name}: ${label} = ${result.value.toFixed(2)} (< ${pair[2]})`); }
      else passed++;
    }
  }
  console.log(failed ? `${failed} contrast failure(s)` : `contrast OK (dark + light, ${passed} pairs)`);
  process.exit(failed ? 1 : 0);
}
