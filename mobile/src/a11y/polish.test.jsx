// Polish pass guards: empty-state illustrations, the VIBRATE permission and contrast over the final token set.
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { describe, expect, it } from 'vitest';
import { ART, Illustration, NoChallengesArt, NoFriendsArt, NoGearArt, NoGoalsArt, NoHistoryArt, NoNotificationsArt, NoRecordsArt, NoResultsArt, NoRunsArt, NoTeamsArt, OfflineArt } from '../ui/illustrations.jsx';
import { ActionBar, Button, EmptyState, ErrorState, Hero } from '../ui/index.jsx';
import { checkPair, themesFrom } from '../../scripts/contrast-lib.mjs';
import { checks } from '../../scripts/check-contrast.mjs';

const src = join(process.cwd(), 'src');
const walk = dir => readdirSync(dir).flatMap(name => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : [path]; });

describe('empty-state illustrations', () => {
  const components = { runs: NoRunsArt, friends: NoFriendsArt, teams: NoTeamsArt, goals: NoGoalsArt, gear: NoGearArt, challenges: NoChallengesArt,
    notifications: NoNotificationsArt, records: NoRecordsArt, history: NoHistoryArt, search: NoResultsArt, offline: OfflineArt };
  it('there are exactly the eleven requested illustrations, each with its own component', () => {
    expect(Object.keys(ART).sort()).toEqual(Object.keys(components).sort());
  });
  it.each(Object.keys(components))('%s: one decorative SVG, max 120 x 120, flat 2-colour line art (snapshot)', name => {
    const Art = components[name], { container } = render(<Art/>), svg = container.firstChild;
    expect(container.children).toHaveLength(1);
    expect(svg.tagName).toBe('svg'); expect(svg).toHaveAttribute('aria-hidden', 'true'); expect(svg).toHaveAttribute('focusable', 'false');
    expect(svg).toHaveAttribute('viewBox', '0 0 120 120'); expect(Number(svg.getAttribute('width'))).toBeLessThanOrEqual(120);
    expect(svg.querySelector('linearGradient, radialGradient, filter, text, image')).toBeNull();
    expect(svg).toHaveAttribute('fill', 'none'); expect(svg).toHaveAttribute('stroke', 'currentColor');
    expect(svg.querySelectorAll('.ui-illo-2')).toHaveLength(1); // the only other colour: --illo-2
    expect(container.innerHTML).toMatchSnapshot();
  });
  it('a size above 120 is still capped by CSS; EmptyState and offline ErrorState use the shared art', () => {
    const css = readFileSync(join(src, 'ui/ui.css'), 'utf8');
    expect(css).toMatch(/\.ui-illo \{[^}]*max-width: 120px; max-height: 120px;/);
    const { container, rerender } = render(<EmptyState art="gear" title="No shoes">Add a pair.</EmptyState>);
    expect(container.querySelector('svg[data-illo="gear"]')).not.toBeNull();
    rerender(<ErrorState onRetry={() => {}}>Cannot reach the server. Check your connection and try again.</ErrorState>);
    expect(container.querySelector('svg[data-illo="offline"]')).not.toBeNull();
    rerender(<ErrorState compact>Cannot reach the server. Check your connection and try again.</ErrorState>);
    expect(container.querySelector('.ui-illo')).toBeNull();
    rerender(<ErrorState>The server had a problem.</ErrorState>);
    expect(container.querySelector('.ui-illo')).toBeNull();
    rerender(<Illustration name="offline" size={64}/>);
    expect(container.querySelector('svg')).toHaveAttribute('width', '64');
  });
  it('every EmptyState in the app names its illustration (no exceptions)', () => {
    const missing = walk(src).filter(f => f.endsWith('.jsx') && !f.includes('.test.')).flatMap(file =>
      (readFileSync(file, 'utf8').match(/<EmptyState\b[^>]*>/g) || []).filter(tag => !/\bart="(\w+)"/.test(tag)).map(tag => `${file}: ${tag}`));
    expect(missing).toEqual([]);
  });
});

describe('Android manifest', () => {
  it('declares the VIBRATE permission so haptics work on real phones', () => {
    const manifest = readFileSync(join(process.cwd(), 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    expect(manifest).toMatch(/<uses-permission\s+android:name="android\.permission\.VIBRATE"\s*\/>/);
  });
});

describe('contrast over the final token set', () => {
  const themes = themesFrom(readFileSync(join(src, 'styles.css'), 'utf8'));
  it.each(['dark', 'light'])('%s: every text pair is AA (4.5:1) and every UI pair 3:1', theme => {
    const failures = checks.filter(pair => !pair[3] || pair[3] === theme).map(pair => ({ pair, result: checkPair(themes[theme], pair) }))
      .filter(({ result }) => !result.ok).map(({ pair, result }) => `${pair[0]} on ${pair[1].join(' + ')}: ${result.value?.toFixed(2)}`);
    expect(failures).toEqual([]);
    expect(checks.length).toBeGreaterThan(80);
  });
  it('the guard catches a real failure (the old dark --text-3 on Mist 3) and composites translucent fills', () => {
    expect(checkPair({ ...themes.dark, '--text-3': '#9a9488' }, ['--text-3', ['--mist-3'], 4.5]).ok).toBe(false);
    expect(checkPair(themes.dark, ['--accent', ['--bg', '--accent-dim'], 4.5]).value).toBeLessThan(checkPair(themes.dark, ['--accent', ['--bg'], 4.5]).value);
  });
  it('dark depth: nested surfaces lift one Mist step; light carries the 4% / 2 px / 1 px shadow', () => {
    const ui = readFileSync(join(src, 'ui/ui.css'), 'utf8'), styles = readFileSync(join(src, 'styles.css'), 'utf8');
    expect(ui).toMatch(/:root:not\(\[data-theme="light"\]\) :is\(\.ui-section-body, \.ui-card[^{]*\{\s*--raised: var\(--mist-2\)/);
    expect(ui).toMatch(/:root:not\(\[data-theme="light"\]\) :is\(\.ui-sheet, \.ui-dialog\) > \*[^{]*\{\s*--raised: var\(--mist-3\)/);
    expect(styles).toMatch(/--shadow-raised: 0 1px 2px rgba\(31, 36, 33, \.04\);/);
    expect(ui).not.toMatch(/gradient\([^)]*var\(--mist/);
  });
});

describe('keyboard order', () => {
  it('after the hero, the first Tab stop skips to the primary action at the bottom edge; reading order is unchanged', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><main id="main"><section><Hero title="Home" value={12} label="Hexes held"/><a href="/feed">Feed</a></section>
      <ActionBar><Button variant="secondary">Territory map</Button><Button>Start run</Button></ActionBar></main></MemoryRouter>);
    const skip = await screen.findByRole('link', { name: 'Skip to Start run' });
    await user.tab(); expect(skip).toHaveFocus();
    await user.keyboard('{Enter}'); expect(screen.getByRole('button', { name: 'Start run' })).toHaveFocus();
    // Without the skip, Tab still walks top to bottom, left to right.
    skip.focus(); await user.tab(); expect(screen.getByRole('link', { name: 'Feed' })).toHaveFocus();
    await user.tab(); expect(screen.getByRole('button', { name: 'Territory map' })).toHaveFocus();
  });
  it('no skip link when the screen has no enabled action; no positive tabindex or CSS reordering of controls anywhere', async () => {
    render(<main><Hero title="Settings"/><ActionBar><Button disabled>Save</Button></ActionBar></main>);
    await waitFor(() => expect(screen.queryByRole('link', { name: /Skip to/ })).toBeNull());
    const files = walk(src).filter(f => /\.(jsx|css)$/.test(f) && !f.includes('.test.'));
    expect(files.filter(f => /tabIndex=\{?["']?[1-9]/.test(readFileSync(f, 'utf8')))).toEqual([]);
    expect(files.filter(f => /(^|[;{\s])order:\s*-?\d|flex-direction:\s*row-reverse/.test(readFileSync(f, 'utf8')))).toEqual([]);
  });
});

describe('Dynamic Type on Android', () => {
  const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
  const boot = html.match(/<script>(\(function\(\)\{try\{var t=window\.TerritoryDisplay[^<]*)<\/script>/)?.[1];
  const run = scale => { document.documentElement.style.fontSize = ''; delete document.documentElement.dataset.fontScale;
    if (scale === undefined) delete window.TerritoryDisplay; else window.TerritoryDisplay = { fontScale: () => scale };
    new Function(boot)(); const out = [document.documentElement.style.fontSize, document.documentElement.dataset.fontScale]; delete window.TerritoryDisplay; document.documentElement.style.fontSize = ''; return out; };
  it('the boot script turns the phone font scale into the root font size before first paint (clamped 0.8–3)', () => {
    expect(boot).toBeTruthy();
    expect(run(2)).toEqual(['200%', '2']); expect(run(1.3)).toEqual(['130%', '1.3']); expect(run(9)).toEqual(['300%', '3']);
    expect(run(undefined)).toEqual(['', '1']); // browser / tests: no bridge, no change
  });
  it('MainActivity pins WebView text zoom to 100 and exposes only the font scale', () => {
    const java = readFileSync(join(process.cwd(), 'android/app/src/main/java/com/territoryrunning/app/MainActivity.java'), 'utf8');
    expect(java).toMatch(/setTextZoom\(100\)/);
    expect(java).toMatch(/addJavascriptInterface\(new DisplayScale\(getResources\(\)\.getConfiguration\(\)\.fontScale\), "TerritoryDisplay"\)/);
    expect(java.match(/@android\.webkit\.JavascriptInterface/g)).toHaveLength(1);
  });
});

it('the skip link only targets the visible screen, never a kept-alive hidden tab', async () => {
  render(<MemoryRouter><main><div className="route-page" hidden><ActionBar><Button>Start run</Button></ActionBar></div>
    <div className="route-page"><Hero title="You"/></div></main></MemoryRouter>);
  await new Promise(r => setTimeout(r, 0));
  expect(screen.queryByRole('link', { name: /Skip to/ })).toBeNull();
});
