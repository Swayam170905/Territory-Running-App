import { useEffect, useState } from 'react';

/** Scroll offset (px) beyond which the page counts as scrolled. */
export const SCROLLED_AFTER_PX = 0;

/**
 * Tracks whether the window has scrolled away from the top.
 * @returns {boolean} True once `scrollY` exceeds SCROLLED_AFTER_PX; the listener is passive and removed on unmount.
 */
export default function useScrolled() {
  const [scrolled, setScrolled] = useState(() => window.scrollY > SCROLLED_AFTER_PX);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > SCROLLED_AFTER_PX);
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  return scrolled;
}
