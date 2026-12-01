import { useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { DEVICE, getDevice } from './useDownloadVisibility.js';

/** Viewport query for sessions that may load the desktop effect chunk. */
export const DESKTOP_MEDIA_QUERY = '(min-width: 768px)';

/** Viewport query for a reduced-motion preference. */
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Decides whether this session may load the desktop motion chunk.
 * @returns {boolean} True only for desktop user agents at 768px or wider without reduced motion;
 *   phones are refused even in landscape.
 */
export function shouldLoadMotion() {
  return getDevice() === DEVICE.DESKTOP && window.matchMedia(DESKTOP_MEDIA_QUERY).matches &&
    !window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * Feature loader for motion's LazyMotion.
 * @returns {Promise<object>} domAnimation features, or `{}` (no chunk requested) when shouldLoadMotion() is false.
 */
export function loadMotion() {
  // Cut headline/reveal effects on phones to keep their complete JS transfer below 90 kB.
  // Map progression is independent and still respects reduced motion and visibility.
  return shouldLoadMotion() ? import('../motion-features.js').then((module) => module.default) : Promise.resolve({});
}

/**
 * Whether presentation effects should run.
 * @returns {boolean} Decided once per session (resizing never loads the chunk later) and false whenever the
 *   user prefers reduced motion.
 */
export default function usePresentationMotion() {
  const reduced = useReducedMotion();
  // Keep a static session static on resize; it should never need the larger feature chunk.
  const [enabled] = useState(shouldLoadMotion);
  return enabled && !reduced;
}
