import { describe, expect, it, vi } from 'vitest';
import { SOUNDS, createSoundPlayer, otherMediaPlaying } from './sound.js';

function fakeAudio() {
  const sources = [];
  const ctx = { state: 'suspended', destination: {}, resume: vi.fn(async () => { ctx.state = 'running'; }),
    decodeAudioData: vi.fn(async bytes => ({ decoded: bytes })), createBufferSource: vi.fn(() => { const s = { connect: vi.fn(), start: vi.fn() }; sources.push(s); return s; }) };
  return { ctx, sources, createContext: vi.fn(() => ctx), load: vi.fn(async url => `bytes:${url}`) };
}
const player = (audio, over = {}) => createSoundPlayer({ createContext: audio.createContext, load: audio.load, base: '/', prefs: () => ({ sounds: true, haptics: true }),
  reducedMotion: () => false, runActive: () => false, dnd: () => false, ...over });

describe('sound player', () => {
  it('plays a cue through one shared AudioContext, resuming it once and decoding each file once', async () => {
    const audio = fakeAudio(), p = player(audio);
    expect(p.context).toBeNull(); // nothing is created before the first cue
    expect(await p.play('whoosh')).toBe(true);
    expect(await p.play('whoosh')).toBe(true);
    expect(await p.play('chime')).toBe(true);
    expect(audio.createContext).toHaveBeenCalledTimes(1); expect(p.context).toBe(audio.ctx);
    expect(audio.ctx.resume).toHaveBeenCalledTimes(1);
    expect(audio.load.mock.calls.map(c => c[0])).toEqual(['/sounds/whoosh.wav', '/sounds/chime.wav']);
    expect(audio.ctx.decodeAudioData).toHaveBeenCalledTimes(2);
    expect(audio.sources).toHaveLength(3); expect(audio.sources[0].start).toHaveBeenCalled(); expect(audio.sources[0].connect).toHaveBeenCalledWith(audio.ctx.destination);
  });
  it.each([
    ['the Celebration sounds switch is off', { prefs: () => ({ sounds: false, haptics: true }) }, 'off'],
    ['reduced motion is on', { reducedMotion: () => true }, 'reduced-motion'],
    ['a run is recording', { runActive: () => true }, 'run'],
    ['other media is playing (the Do Not Disturb hint)', { dnd: () => true }, 'dnd'],
  ])('stays silent when %s, without creating a context', async (_, over, reason) => {
    const audio = fakeAudio(), p = player(audio, over);
    expect(p.blocked()).toBe(reason);
    expect(await p.play('chime')).toBe(false);
    expect(audio.createContext).not.toHaveBeenCalled(); expect(audio.load).not.toHaveBeenCalled();
  });
  it('re-checks after loading, so switching sounds off mid-load stays silent', async () => {
    const audio = fakeAudio(); let on = true;
    audio.load.mockImplementation(async url => { on = false; return url; });
    const p = player(audio, { prefs: () => ({ sounds: on }) });
    expect(await p.play('swell')).toBe(false); expect(audio.sources).toHaveLength(0);
  });
  it('never throws: unknown cues, no Web Audio and failed loads resolve false, and a failed load is retried', async () => {
    const audio = fakeAudio(), p = player(audio);
    expect(await p.play('fanfare')).toBe(false);
    expect(await player(audio, { createContext: () => null }).play('chime')).toBe(false);
    audio.load.mockRejectedValueOnce(new Error('404'));
    expect(await p.play('chime')).toBe(false);
    expect(await p.play('chime')).toBe(true); expect(audio.load).toHaveBeenCalledTimes(2);
  });
  it('uses mediaSession playback as the Do Not Disturb hint and ignores phones without it', () => {
    expect(otherMediaPlaying({ mediaSession: { playbackState: 'playing' } })).toBe(true);
    expect(otherMediaPlaying({ mediaSession: { playbackState: 'paused' } })).toBe(false);
    expect(otherMediaPlaying({})).toBe(false); expect(otherMediaPlaying(undefined)).toBe(false);
  });
  it('knows exactly the three bundled cues', () => { expect(Object.keys(SOUNDS)).toEqual(['whoosh', 'chime', 'swell']); });
});
