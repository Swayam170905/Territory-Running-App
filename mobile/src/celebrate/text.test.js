import { expect, it } from 'vitest';
import { hexAnnouncement, pbAnnouncement, pbHeadline, pbShareText, spokenDuration } from './text.js';

it('speaks durations in words', () => {
  expect(spokenDuration(1490)).toBe('24 minutes 50 seconds'); expect(spokenDuration(3725)).toBe('1 hour 2 minutes 5 seconds');
  expect(spokenDuration(60)).toBe('1 minute'); expect(spokenDuration(0)).toBe('0 seconds');
});
it('a fastest record leads with pace and is announced as distance, time and pace', () => {
  const rec = { kind: 'fastest5k', distanceM: 5000, durationS: 1490 };
  expect(pbHeadline(rec)).toMatchObject({ label: 'Fastest 5 km or more', value: '4:58', unit: '/km', lead: '5.00 km in 24:50' });
  expect(pbAnnouncement([rec], 'km')).toBe('New personal best: fastest 5 km or more: 5.00 kilometres in 24 minutes 50 seconds, average pace 4 minutes 58 seconds per kilometre.');
  expect(pbHeadline(rec, 'mi')).toMatchObject({ value: '8:00', unit: '/mi' });
  expect(pbAnnouncement([rec, { kind: 'longest', distanceM: 5000 }], 'km')).toMatch(/Also 1 more best on this run\.$/);
});
it('longest run and most hexes read naturally', () => {
  expect(pbHeadline({ kind: 'longest', distanceM: 12400 })).toMatchObject({ label: 'Longest run', value: '12.40', unit: 'km' });
  expect(pbAnnouncement([{ kind: 'longest', distanceM: 12400 }], 'mi')).toBe('New personal best: longest run, 7.71 miles.');
  expect(pbHeadline({ kind: 'mostCells', cells: 1 })).toMatchObject({ value: '1', unit: 'hex' });
  expect(pbShareText([{ kind: 'mostCells', cells: 52 }])).toBe('New personal best on Territory: most hexes in one run, 52 hexes.');
  expect(hexAnnouncement(47)).toBe('Territory captured: 47 hexes on this run.'); expect(hexAnnouncement(1)).toBe('Territory captured: 1 hex on this run.');
});
