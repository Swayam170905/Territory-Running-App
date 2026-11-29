import { describe, expect, it } from 'vitest';
import { SEEN_KEY, createCelebrationManager, hexCaptureEvent, personalBestEvent, seasonEndEvent } from './manager.js';

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const hex = id => ({ kind: 'hexes', key: `hexes:${id}`, runId: id, claimed: 3 });

describe('celebration manager', () => {
  it('shows each moment once per phone, even after a restart', () => {
    const storage = memory(), first = createCelebrationManager({ storage });
    expect(first.request(hex('r1'))).toBe(true); expect(first.getSnapshot().current.key).toBe('hexes:r1');
    expect(first.request(hex('r1'))).toBe(false);
    first.dismiss('hexes:r1');
    expect(first.request(hex('r1'))).toBe(false);
    const again = createCelebrationManager({ storage });
    expect(again.hasSeen('hexes:r1')).toBe(true); expect(again.request(hex('r1'))).toBe(false); expect(again.getSnapshot().current).toBeNull();
    expect(JSON.parse(storage.getItem(SEEN_KEY))).toEqual(['hexes:r1']);
  });
  it('queues moments one at a time in request order; dismiss shows the next', () => {
    const m = createCelebrationManager({ storage: memory() }), seen = [];
    m.subscribe(() => seen.push(m.getSnapshot().current?.key ?? null));
    m.request(hex('a')); m.request({ kind: 'pb', key: 'pb:a', records: [] }); m.request({ kind: 'season', key: 'season:s1' });
    expect(m.getSnapshot().queue.map(e => e.key)).toEqual(['pb:a', 'season:s1']);
    expect(m.dismiss('pb:a')).toBe(false); // a stale handler can never close a different moment
    expect(m.dismiss('hexes:a')).toBe(true); expect(m.dismiss('pb:a')).toBe(true); expect(m.dismiss()).toBe(true);
    expect(m.dismiss()).toBe(false); expect(m.getSnapshot()).toEqual({ current: null, queue: [] });
    expect(seen).toEqual(['hexes:a', 'hexes:a', 'hexes:a', 'pb:a', 'season:s1', null]);
  });
  it('rejects malformed events and survives blocked storage', () => {
    const m = createCelebrationManager({ storage: { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } } });
    expect(m.request(null)).toBe(false); expect(m.request({ kind: 'hexes' })).toBe(false);
    expect(m.request(hex('x'))).toBe(true); m.clear(); expect(m.getSnapshot().current).toBeNull();
  });
});

describe('moment triggers', () => {
  it('hex capture: only a validated run with at least one claimed hex (zero hexes keeps the normal summary)', () => {
    expect(hexCaptureEvent('r1', { status: 'VALID', claim: { claimed: 47 } })).toEqual({ kind: 'hexes', key: 'hexes:r1', runId: 'r1', claimed: 47 });
    expect(hexCaptureEvent('r1', { status: 'VALID', claim: { claimed: 0 } })).toBeNull();
    expect(hexCaptureEvent('r1', { status: 'FLAGGED', claim: { claimed: 9 } })).toBeNull();
    expect(hexCaptureEvent('r1', null)).toBeNull(); expect(hexCaptureEvent(null, { status: 'VALID', claim: { claimed: 2 } })).toBeNull();
  });
  it('personal best: only records this run beat, the fastest distance first; firsts never count', () => {
    const records = [{ kind: 'longest', distanceM: 12000 }, { kind: 'fastest1k', first: false }, { kind: 'fastest10k', first: true }, { kind: 'fastest5k' }, { kind: 'weird' }];
    expect(personalBestEvent('r1', records).records.map(r => r.kind)).toEqual(['fastest5k', 'fastest1k', 'longest']);
    expect(personalBestEvent('r1', [{ kind: 'fastest5k', first: true }])).toBeNull();
    expect(personalBestEvent('r1', undefined)).toBeNull();
  });
  it('season end: the newest SEASON_ENDED notification that points at a season, keyed per season', () => {
    const list = [{ type: 'KUDOS' }, { type: 'SEASON_ENDED', target: null }, { type: 'SEASON_ENDED', target: { kind: 'season', id: 's2' } }, { type: 'SEASON_ENDED', target: { kind: 'season', id: 's1' } }];
    expect(seasonEndEvent(list)).toEqual({ kind: 'season', key: 'season:s2', seasonId: 's2' });
    expect(seasonEndEvent([])).toBeNull(); expect(seasonEndEvent(undefined)).toBeNull();
  });
});
