import { useEffect, useState } from 'react';
import { useReducedMotion } from 'motion/react';

/** How long the exit transition runs before the element unmounts; matches the 200ms CSS transition. */
export const STICKY_EXIT_MS = 200;

/**
 * Mount/enter state for an element that fades in and out.
 * @param {boolean} show Whether the element should be visible.
 * @returns {{present:boolean, entered:boolean}} `present` stays true for STICKY_EXIT_MS after `show` turns
 *   false so the exit can play; with reduced motion both switch immediately.
 */
export default function useStickyPresence(show) {
  const reduced = useReducedMotion();
  const [present, setPresent] = useState(false);
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    let frame, timer;
    if (show) {
      setPresent(true);
      if (reduced) setEntered(true);
      else frame = requestAnimationFrame(() => setEntered(true));
    } else {
      setEntered(false);
      if (reduced) setPresent(false);
      else timer = setTimeout(() => setPresent(false), STICKY_EXIT_MS);
    }
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [show, reduced]);
  return { present, entered: show && entered };
}
