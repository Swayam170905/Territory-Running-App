import { expect, it, vi } from 'vitest';
import { BANNER_GAP_MS, createLiveLossWatcher, lossText } from './live-loss.js';

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
function setup() {
  let clock = 1_000_000; const storage = memory();
  const w = createLiveLossWatcher({ storage, now: () => clock });
  return { w, storage, tick: ms => { clock += ms; }, make: () => createLiveLossWatcher({ storage, now: () => clock }) };
}

it('LIVELOSS-01 polls with since, advances since to latestAt and shows one banner per burst', async () => {
  const { w } = setup();
  w.start('run-1', '2026-11-29T06:00:00.000Z');
  const request = vi.fn(async () => ({ lost: 3, region: 'Jayanagar', latestAt: '2026-11-29T06:01:00.000Z', muted: false }));
  expect(await w.poll({ request, online: () => true })).toBe('banner');
  expect(request).toHaveBeenCalledWith('/api/territory/live-losses?since=2026-11-29T06%3A00%3A00.000Z');
  expect(w.getSnapshot().banner).toMatchObject({ count: 3, region: 'Jayanagar' });
  expect(lossText(w.getSnapshot().banner)).toBe('3 hexes just lost in Jayanagar');
  expect(lossText({ count: 1, region: null })).toBe('1 hex just lost near you');
  await w.poll({ request, online: () => true });
  expect(request).toHaveBeenLastCalledWith('/api/territory/live-losses?since=2026-11-29T06%3A01%3A00.000Z');
});

it('LIVELOSS-DEBOUNCE at most one new banner every 60 s; losses in between are added to the next one', () => {
  const { w, tick } = setup();
  w.start('run-1', '2026-11-29T06:00:00.000Z');
  expect(w.apply({ lost: 2, region: 'A', latestAt: null })).toBe(true);
  w.dismiss();
  tick(20000); expect(w.apply({ lost: 1, region: 'B' })).toBe(false); expect(w.getSnapshot().banner).toBeNull();
  tick(20000); expect(w.apply({ lost: 4, region: 'B' })).toBe(false);
  tick(BANNER_GAP_MS - 40000); expect(w.apply({ lost: 0 })).toBe(true);
  expect(w.getSnapshot().banner).toMatchObject({ count: 5, region: 'B' });
});

it('LIVELOSS-OFFLINE offline and failed polls change nothing and never throw; muted replies never show a banner', async () => {
  const { w } = setup();
  const request = vi.fn(async () => { throw new Error('NETWORK_UNAVAILABLE'); });
  expect(await w.poll({ request, online: () => true })).toBe('idle');
  w.start('run-1', '2026-11-29T06:00:00.000Z');
  expect(await w.poll({ request, online: () => false })).toBe('offline'); expect(request).not.toHaveBeenCalled();
  expect(await w.poll({ request, online: () => true })).toBe('error');
  expect(w.getSnapshot()).toMatchObject({ since: '2026-11-29T06:00:00.000Z', pending: 0, banner: null });
  expect(w.apply({ lost: 5, region: 'X', muted: true })).toBe(false); expect(w.getSnapshot().pending).toBe(0);
  expect(w.apply(null)).toBe(false); expect(w.apply({ lost: 'many' })).toBe(false);
});

it('LIVELOSS-RESTORE survives an app restart for the same run, resets for a new run, and ignores stale replies', async () => {
  const { w, make } = setup();
  w.start('run-1', '2026-11-29T06:00:00.000Z');
  w.apply({ lost: 2, region: 'A', latestAt: '2026-11-29T06:05:00.000Z' });
  const again = make(); again.start('run-1', '2026-11-29T07:00:00.000Z');
  expect(again.getSnapshot()).toMatchObject({ since: '2026-11-29T06:05:00.000Z' });
  const other = make(); other.start('run-2', '2026-11-29T08:00:00.000Z');
  expect(other.getSnapshot()).toMatchObject({ since: '2026-11-29T08:00:00.000Z', pending: 0 });
  let release; const slow = vi.fn(() => new Promise(r => { release = r; }));
  const pending = other.poll({ request: slow, online: () => true });
  other.stop(); release({ lost: 9, region: 'Z' });
  expect(await pending).toBe('stale'); expect(other.getSnapshot().banner).toBeNull();
});

it('keeps the lost cell for the overtake mini-map, across a restart, and clears it once shown', () => {
  const mem = new Map(), storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
  let t = 5_000_000; const w = createLiveLossWatcher({ storage, now: () => t });
  w.start('r9', '2026-11-29T06:00:00.000Z');
  expect(w.apply({ lost: 2, region: 'A', cell: '8b1f1d48906cfff' })).toBe(true);
  expect(w.getSnapshot().banner.cell).toBe('8b1f1d48906cfff'); expect(w.getSnapshot().cell).toBeNull();
  w.dismiss(); t += 1000; w.apply({ lost: 1, cell: '8b1f1d48906dfff' });
  expect(w.getSnapshot().cell).toBe('8b1f1d48906dfff');
  const again = createLiveLossWatcher({ storage, now: () => t + BANNER_GAP_MS }); again.start('r9', '2026-11-29T06:00:00.000Z');
  expect(again.getSnapshot().cell).toBe('8b1f1d48906dfff');
  expect(again.apply({ lost: 0, cell: 42 })).toBe(true); expect(again.getSnapshot().banner.cell).toBe('8b1f1d48906dfff');
});
