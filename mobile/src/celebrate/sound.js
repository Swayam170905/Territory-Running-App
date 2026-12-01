// Celebration sound player. Lives in the lazy celebration chunk, so the main bundle never carries it.
// One AudioContext for the whole app (created on first play), each file fetched and decoded once.
// A cue is skipped when: the "Celebration sounds" switch is off, the phone asks for reduced motion, a run is
// recording (celebrations never sound during a run; the overtake pulse is silent anyway), or other media is
// playing. The web platform has no Do Not Disturb signal: navigator.mediaSession.playbackState === 'playing'
// (music or a podcast in this WebView) is the closest available hint, so we never talk over it. Without
// mediaSession only the switch applies. Every failure is silent: sound is decoration.
import { isRunActive, readFeedbackPrefs } from '../ui/feedback-prefs.js';
import { prefersReducedMotion } from '../ui/motion.jsx';

export const SOUNDS = Object.freeze({ whoosh: 'sounds/whoosh.wav', chime: 'sounds/chime.wav', swell: 'sounds/swell.wav' });

export function otherMediaPlaying(nav = globalThis.navigator) {
  try { return nav?.mediaSession?.playbackState === 'playing'; } catch { return false; }
}
const defaultContext = () => { const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext; return Ctx ? new Ctx() : null; };
const defaultLoad = async url => { const r = await fetch(url); if (!r.ok) throw new Error(`sound ${r.status}`); return r.arrayBuffer(); };

export function createSoundPlayer({ createContext = defaultContext, load = defaultLoad, prefs = readFeedbackPrefs, reducedMotion = prefersReducedMotion,
  runActive = isRunActive, dnd = otherMediaPlaying, base = import.meta.env?.BASE_URL || '/' } = {}) {
  let ctx = null;
  const buffers = new Map();
  const context = () => { if (!ctx) ctx = createContext(); return ctx; };
  // Why a cue would be skipped right now, or null when it may play.
  function blocked() {
    if (!prefs().sounds) return 'off';
    if (reducedMotion()) return 'reduced-motion';
    if (runActive()) return 'run';
    if (dnd()) return 'dnd';
    return null;
  }
  function buffer(name) {
    if (!buffers.has(name)) {
      buffers.set(name, load(base + SOUNDS[name]).then(bytes => context().decodeAudioData(bytes)).catch(error => { buffers.delete(name); throw error; }));
    }
    return buffers.get(name);
  }
  return {
    blocked,
    get context() { return ctx; },
    // Resolves true when the cue started, false when it was skipped or failed.
    async play(name) {
      if (!SOUNDS[name] || blocked()) return false;
      try {
        const c = context(); if (!c) return false;
        if (c.state === 'suspended') await c.resume();
        const data = await buffer(name);
        if (blocked()) return false; // the switch or a run may have changed while loading
        const source = c.createBufferSource();
        source.buffer = data; source.connect(c.destination); source.start();
        return true;
      } catch { return false; }
    },
  };
}
export const soundPlayer = createSoundPlayer();
