// Haptic tokens. One small util wraps the platform haptic (navigator.vibrate in the
// Capacitor WebView). It is a silent no-op where the WebView or the manifest does not
// allow vibration (the app declares no VIBRATE permission), under reduced motion, and
// in tests, so it never throws and never blocks an action.
// Use: light = primary button, toggle; medium = run start/pause; success = finish,
// goal or record reached; warning = destructive confirm. Never on scroll or list taps.
export const HAPTICS = Object.freeze({ light: 8, medium: 18, success: [14, 40, 14], warning: [24, 60, 24, 60, 24] });
const ALIASES = { confirm: 'success' };

export function hapticPattern(kind = 'light') { return HAPTICS[ALIASES[kind] || kind] ?? HAPTICS.light; }

export function haptic(kind = 'light') {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
    return navigator.vibrate(hapticPattern(kind)) !== false;
  } catch { return false; /* feedback is optional */ }
}
