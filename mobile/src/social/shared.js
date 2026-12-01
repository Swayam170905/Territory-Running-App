import { useEffect, useState } from 'react';
import { isConnectionError } from '../auth/errors.js';

export const errText = error => isConnectionError(error) ? 'You appear to be offline. Check your connection and try again.'
  : error?.message || 'That didn’t go through. Check your connection and try again.';

export function useOnline() {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

export const countLabel = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const NO_SOCIAL = { kudosCount: 0, gaveKudos: false, commentCount: 0 };
