import { expect, it } from 'vitest';
import { createPaceCoach, formatPace, paceCueText, paceTargetFrom, parsePace, validPaceTarget } from './pace.js';

const target = { minSecPerKm: 300, maxSecPerKm: 360 };
// Steady running at `pace` s/km, one sample a second from `fromS`, returning every cue.
function run(coach, pace, fromS, toS, wall = s => s * 1000, startM = fromS * 1000 / pace) {
  const cues = [];
  for (let s = fromS; s <= toS; s++) { const c = coach.sample({ distanceM: startM + (s - fromS) * 1000 / pace, elapsedMs: s * 1000 }, wall(s)); if (c) cues.push([s, c]); }
  return cues;
}

it('PACE-PARSE accepts m:ss between 2:00 and 20:00 and orders the range', () => {
  expect(parsePace('5:30')).toBe(330); expect(parsePace('5.30')).toBe(330); expect(parsePace(' 12:05 ')).toBe(725);
  for (const bad of ['1:59', '20:01', '5:60', '5', 'abc', '', null]) expect(parsePace(bad)).toBeNull();
  expect(formatPace(330)).toBe('5:30');
  expect(paceTargetFrom('5:00', '6:00')).toEqual({ target });
  expect(paceTargetFrom('6:00', '5:00').error).toMatch(/quicker/); expect(paceTargetFrom('5:00', '5:00').error).toBeTruthy();
  expect(paceTargetFrom('x', '6:00').error).toMatch(/5:30/);
  expect(validPaceTarget(target)).toBe(true); expect(validPaceTarget({ minSecPerKm: 300.5, maxSecPerKm: 360 })).toBe(false);
  expect(paceCueText('fast', target)).toBe('Too fast. Target 5 minutes to 6 minutes per kilometre.');
  expect(paceCueText('slow', { minSecPerKm: 330, maxSecPerKm: 61 * 6 })).toBe('Too slow. Target 5 minutes 30 to 6 minutes 6 per kilometre.');
});

it('PACE-COACH says nothing during warm-up or inside the range', () => {
  expect(run(createPaceCoach(target), 330, 0, 600)).toEqual([]);
  // Too fast, but only from the first minute on.
  const cues = run(createPaceCoach(target), 240, 0, 70);
  expect(cues).toEqual([[60, 'fast']]);
});

it('PACE-COACH repeats each direction at most once every 60 s, independently', () => {
  const coach = createPaceCoach(target);
  const fast = run(coach, 240, 0, 200);
  expect(fast.map(c => c[0])).toEqual([60, 120, 180]);
  // Switching to slow speaks "too slow" as soon as the window shows it, even right after a "too fast".
  const slow = run(coach, 450, 201, 400, s => s * 1000, fast.length ? 200 * 1000 / 240 : 0);
  expect(slow[0][1]).toBe('slow');
  for (let i = 1; i < slow.length; i++) expect(slow[i][0] - slow[i - 1][0]).toBeGreaterThanOrEqual(60);
});

it('PACE-COACH ignores paused time (active time does not move) and too-short windows', () => {
  const coach = createPaceCoach(target);
  // Paused: same distance and active time for minutes of wall clock: no cue, no division by zero.
  for (let w = 0; w < 300; w++) expect(coach.sample({ distanceM: 0, elapsedMs: 0 }, w * 1000)).toBeNull();
  // GPS barely moving (under 40 m in the window) is not trusted.
  const crawl = createPaceCoach(target);
  for (let s = 0; s <= 200; s++) expect(crawl.sample({ distanceM: s * 0.1, elapsedMs: s * 1000 }, s * 1000)).toBeNull();
  // A reset (new run, counters dropped) starts a fresh window.
  coach.reset(); expect(coach.sample({ distanceM: 0, elapsedMs: 0 }, 0)).toBeNull();
  expect(createPaceCoach({ minSecPerKm: 400, maxSecPerKm: 300 }).sample({ distanceM: 1000, elapsedMs: 120000 })).toBeNull();
});
