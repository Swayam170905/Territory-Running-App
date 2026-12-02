import { useCallback, useEffect, useRef, useState } from 'react';
import { API_ORIGIN } from '../services/config.js';
import { AUTH, HTTP_STATUS, request } from '../services/request.js';

/** API origin; re-exported here because components build download links from it. */
export const apiOrigin = API_ORIGIN;

/** Message shown in every download placement when the release cannot be loaded. */
export const releaseErrorMessage = 'The site could not reach the server. Try again in a moment.';

/** Endpoint returning the latest published APK. */
export const RELEASE_PATH = '/api/releases/latest';

/** The release request is abandoned (and Retry offered) after this long. */
export const RELEASE_TIMEOUT_MS = 10_000;

/** Server code for "no APK has been published yet" (404). */
export const NO_RELEASE_CODE = 'NO_RELEASE';

/** Values of `state.kind`. */
export const RELEASE_STATE = Object.freeze({ LOADING: 'loading', RELEASE: 'release', EMPTY: 'empty', ERROR: 'error' });

const SHA256_HEX = /^[a-fA-F0-9]{64}$/;
// Accept either /downloads/<file>.apk or legacy /api/download/<file>.apk paths.
const SAFE_APK_PATH = /^\/(?:downloads|api\/download)\/([A-Za-z0-9._-]+\.apk)$/;

/**
 * Normalizes a validated APK path so legacy `/api/download/` URLs resolve to `/downloads/`.
 * @param {string} apkUrl Validated APK path from `/api/releases/latest`.
 * @returns {string} Canonical `/downloads/<file>.apk` path.
 */
export function normalizeApkUrl(apkUrl) {
  const match = SAFE_APK_PATH.exec(String(apkUrl || ''));
  return match ? `/downloads/${match[1]}` : '';
}

/**
 * Returns the full direct APK download URL when a release has loaded.
 * @param {{kind:string, release?:object}} state Release hook state.
 * @returns {string|null} Direct download URL or null when unavailable.
 */
export function releaseDownloadUrl(state) {
  return state?.kind === RELEASE_STATE.RELEASE && state.release?.apkUrl
    ? `${API_ORIGIN}${state.release.apkUrl}`
    : null;
}

/**
 * Checks the shape of a release before any field reaches the page.
 * @param {unknown} value Parsed API response.
 * @returns {boolean} False for unsafe APK paths, bad checksums, unparsable dates or a non-string changelog.
 */
export function validRelease(value) {
  return Boolean(value) && typeof value.versionName === 'string' && value.versionName.length > 0 &&
    SHA256_HEX.test(value.sha256) &&
    SAFE_APK_PATH.test(value.apkUrl) &&
    typeof value.publishedAt === 'string' && !Number.isNaN(Date.parse(value.publishedAt)) &&
    (value.changelog === null || typeof value.changelog === 'string');
}

/**
 * Loads the latest release once on mount, with a 10-second deadline.
 * @returns {{state:{kind:string, release?:object}, retry:() => Promise<void>}} `retry` is ignored while a
 *   request is in flight, so several Retry buttons share one request; unmount aborts it.
 */
export default function useRelease() {
  const [state, setState] = useState({ kind: RELEASE_STATE.LOADING });
  const active = useRef(null);
  const load = useCallback(async () => {
    if (active.current) return; // All Retry controls share one request.
    const controller = new AbortController();
    active.current = controller;
    setState({ kind: RELEASE_STATE.LOADING });
    const current = () => active.current === controller;
    try {
      const rawRelease = await request(RELEASE_PATH, { auth: AUTH.NONE, signal: controller.signal, timeoutMs: RELEASE_TIMEOUT_MS });
      if (!validRelease(rawRelease)) throw new Error('Invalid release');
      const release = { ...rawRelease, apkUrl: normalizeApkUrl(rawRelease.apkUrl) };
      if (current()) setState({ kind: RELEASE_STATE.RELEASE, release });
    } catch (error) {
      const empty = error.status === HTTP_STATUS.NOT_FOUND && error.code === NO_RELEASE_CODE;
      if (current()) setState({ kind: empty ? RELEASE_STATE.EMPTY : RELEASE_STATE.ERROR });
    } finally {
      if (current()) active.current = null;
    }
  }, []);
  useEffect(() => {
    load();
    return () => {
      const controller = active.current;
      active.current = null;
      controller?.abort();
    };
  }, [load]);
  return { state, retry: load };
}

/**
 * Formats a release date for display, e.g. "11 Nov 2026".
 * @param {string} value ISO timestamp.
 * @returns {string} Day, short month and year in UTC (so every visitor sees the same date).
 */
export function releaseDate(value) {
  return new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(value));
}
