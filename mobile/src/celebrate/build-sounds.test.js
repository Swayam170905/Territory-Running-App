// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { MAX_BYTES, PEAK, SAMPLE_RATE, buildSounds, chime, finish } from '../../scripts/build-sounds.mjs';

const dir = mkdtempSync(join(tmpdir(), 'sounds-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it('writes the three cues as 16 kHz mono 16-bit WAV, each under 24 000 bytes and under 1 second', () => {
  const built = buildSounds(dir);
  expect(built.map(s => s.name)).toEqual(['whoosh', 'chime', 'swell']);
  for (const s of built) {
    const bytes = readFileSync(s.file);
    expect(bytes.length).toBe(s.bytes); expect(bytes.length).toBeLessThan(MAX_BYTES); expect(s.seconds).toBeLessThan(1);
    expect(bytes.toString('ascii', 0, 4)).toBe('RIFF'); expect(bytes.toString('ascii', 8, 12)).toBe('WAVE');
    expect(bytes.readUInt16LE(20)).toBe(1); expect(bytes.readUInt16LE(22)).toBe(1); expect(bytes.readUInt32LE(24)).toBe(SAMPLE_RATE); expect(bytes.readUInt16LE(34)).toBe(16);
    expect(bytes.readUInt32LE(40)).toBe(bytes.length - 44);
  }
});
it('is deterministic, click-free at both ends and peak-normalised', () => {
  const a = buildSounds(dir).map(s => readFileSync(s.file).toString('base64')), b = buildSounds(dir).map(s => readFileSync(s.file).toString('base64'));
  expect(a).toEqual(b);
  const s = finish(chime());
  expect(Math.abs(s[0])).toBeLessThan(1e-9); expect(Math.abs(s.at(-1))).toBeLessThan(1e-9);
  expect(Math.max(...s.map(Math.abs))).toBeCloseTo(PEAK, 6);
});
it('runs before every build, so apk:debug always ships fresh sounds', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  expect(pkg.scripts.prebuild).toBe('node scripts/build-sounds.mjs');
});
