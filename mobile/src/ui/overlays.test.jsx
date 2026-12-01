import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Dialog, Sheet, closeTopOverlay } from './index.jsx';

// Every Dialog and Sheet in the app is the shared Modal, so these close paths apply to all of them.
it.each([['Dialog', Dialog], ['Sheet', Sheet]])('%s closes with X, scrim, Escape and Android back, but not from a tap inside', (_name, Overlay) => {
  const paths = {
    x: () => fireEvent.click(screen.getByRole('button', { name: 'Close' })),
    scrim: () => fireEvent.click(document.querySelector('.ui-scrim')),
    escape: () => fireEvent.keyDown(document, { key: 'Escape' }),
    back: () => act(() => { expect(closeTopOverlay()).toBe(true); }),
  };
  for (const [path, run] of Object.entries(paths)) {
    const close = vi.fn(), view = render(<Overlay title={`Test ${path}`} onClose={close}><p>Body text</p></Overlay>);
    fireEvent.click(screen.getByText('Body text'));
    expect(close).not.toHaveBeenCalled();
    run();
    expect(close, path).toHaveBeenCalledOnce();
    view.unmount();
  }
  expect(closeTopOverlay()).toBe(false);
});

it('Android back closes only the top overlay when two are stacked, and the app is interactive again after', () => {
  const shell = document.createElement('div'); shell.className = 'app-shell'; document.body.append(shell);
  const lower = vi.fn(), upper = vi.fn();
  const first = render(<Sheet title="Lower" onClose={lower}>A</Sheet>), second = render(<Dialog title="Upper" onClose={upper}>B</Dialog>);
  expect(shell.inert).toBe(true);
  act(() => { closeTopOverlay(); });
  expect(upper).toHaveBeenCalledOnce(); expect(lower).not.toHaveBeenCalled();
  second.unmount(); first.unmount();
  expect(shell.inert).toBe(false);
  shell.remove();
});

it('closing stacked overlays out of order never leaves the app inert', () => {
  const shell = document.createElement('div'); shell.className = 'app-shell'; document.body.append(shell);
  const first = render(<Sheet title="Lower" onClose={() => {}}>A</Sheet>), second = render(<Dialog title="Upper" onClose={() => {}}>B</Dialog>);
  first.unmount();
  expect(shell.inert).toBe(true);
  second.unmount();
  expect(shell.inert).toBe(false);
  shell.remove();
});

// Static guard for the class of bug that shipped on a phone: an overlay whose onClose does nothing.
function sources(dir) {
  return readdirSync(dir).flatMap(name => { const path = join(dir, name); return statSync(path).isDirectory() ? sources(path) : /\.jsx$/.test(name) && !/\.test\./.test(name) ? [path] : []; });
}
function openingTag(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === '{') depth++; else if (text[i] === '}') depth--; else if (text[i] === '>' && depth === 0) return text.slice(start, i);
  }
  return text.slice(start);
}
it('every Dialog, Sheet and permission explainer in the app has a working onClose (never a no-op)', () => {
  const root = join(process.cwd(), 'src'), found = [];
  for (const file of sources(root)) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/<(Sheet|Dialog|PushPermissionExplainer)\b/g)) {
      const tag = openingTag(text, match.index), where = `${file.slice(root.length + 1)}: ${tag.slice(0, 60)}`;
      found.push(where);
      expect(tag, where).toMatch(/onClose=\{/);
      expect(tag, where).not.toMatch(/onClose=\{\s*\(\s*\)\s*=>\s*\{\s*\}\s*\}/);
      expect(tag, where).not.toMatch(/onClose=\{\s*(undefined|null)\s*\}/);
    }
  }
  expect(found.length).toBeGreaterThan(20);
});

it('maps are their own stacking context so Leaflet z-indexes can never cover sheets, dialogs or toasts', () => {
  const css = readFileSync(join(process.cwd(), 'src/map/map.css'), 'utf8');
  expect(css).toMatch(/\.map-page\s*\{[^}]*isolation:\s*isolate/);
  expect(css).toMatch(/\.route-map\s*\{[^}]*isolation:\s*isolate/);
});
