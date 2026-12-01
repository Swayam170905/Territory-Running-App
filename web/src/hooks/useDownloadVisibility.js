import { useEffect, useState } from 'react';

/** Device classes returned by getDevice(). */
export const DEVICE = Object.freeze({ IOS: 'ios', ANDROID: 'android', DESKTOP: 'desktop' });

/** Height (px) of the sticky header; the hero counts as passed once its bottom is above it. */
export const HEADER_HEIGHT_PX = 76;

const IOS_AGENT = /iPhone|iPad|iPod/i;
const ANDROID_AGENT = /Android/i;
// iPadOS 13+ reports itself as a Mac; a touch screen gives it away.
const IPAD_DESKTOP_PLATFORM = 'MacIntel';
const MIN_TOUCH_POINTS = 1;

/**
 * Classifies the visitor's device from the user agent.
 * @returns {'ios'|'android'|'desktop'} iPadOS desktop-mode Safari counts as iOS; anything unknown is desktop.
 */
export function getDevice() {
  const ua = navigator.userAgent;
  if (IOS_AGENT.test(ua) || (navigator.platform === IPAD_DESKTOP_PLATFORM && navigator.maxTouchPoints > MIN_TOUCH_POINTS)) return DEVICE.IOS;
  return ANDROID_AGENT.test(ua) ? DEVICE.ANDROID : DEVICE.DESKTOP;
}

/**
 * Shows the sticky download bar between the hero and the install section.
 * @param {{current: Element}} heroRef Hero section.
 * @param {{current: Element}} installRef Install section.
 * @param {boolean} enabled False disables the observers entirely.
 * @returns {boolean} True while the hero is behind the header and the install section is still below the
 *   viewport; always false without IntersectionObserver.
 */
export default function useDownloadVisibility(heroRef, installRef, enabled) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!enabled || !window.IntersectionObserver) return;
    let frame = null;
    const update = () => {
      const hero = heroRef.current.getBoundingClientRect();
      const install = installRef.current.getBoundingClientRect();
      setShow(hero.bottom <= HEADER_HEIGHT_PX && install.top > window.innerHeight);
    };
    const onScroll = () => {
      if (frame === null) frame = window.requestAnimationFrame(() => { frame = null; update(); });
    };
    const observer = new IntersectionObserver(update, { rootMargin: `-${HEADER_HEIGHT_PX}px 0px 0px 0px`, threshold: 0 });
    observer.observe(heroRef.current);
    observer.observe(installRef.current);
    // Anchor jumps can skip an entire section without changing its intersection state.
    // Re-read geometry once per rendered scroll frame, including jumps back from the footer.
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [heroRef, installRef, enabled]);
  return enabled && show;
}
