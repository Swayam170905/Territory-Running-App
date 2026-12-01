/**
 * RUN & CONQUER — Browser Geolocation Detection Service
 * Encapsulates high-accuracy single-shot GPS location detection with comprehensive
 * error normalization and human-understandable messaging.
 */

/** Single-shot GPS request: high accuracy, 15-second limit, never a cached fix. */
export const GEOLOCATION_CONFIG = {
  enableHighAccuracy: true,
  timeout: 15_000,
  maximumAge: 0,
};

/** Numeric codes of the W3C GeolocationPositionError. */
export const POSITION_ERROR = Object.freeze({ PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });

const LOCAL_HOSTS = Object.freeze(['localhost', '127.0.0.1']);

/** Normalized error codes thrown by detectCurrentPosition(). */
export const GEOLOCATION_ERROR_CODES = {
  UNSUPPORTED: 'UNSUPPORTED',
  INSECURE_CONTEXT: 'INSECURE_CONTEXT',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  POSITION_UNAVAILABLE: 'POSITION_UNAVAILABLE',
  TIMEOUT: 'TIMEOUT',
  UNKNOWN: 'UNKNOWN',
};

/**
 * Checks for the Geolocation API.
 * @returns {boolean} False outside a browser or when `navigator.geolocation` is missing.
 */
export function isGeolocationSupported() {
  return (
    typeof navigator !== 'undefined' &&
    'geolocation' in navigator &&
    navigator.geolocation != null
  );
}

/**
 * Checks for a secure context, which browsers require for geolocation.
 * @returns {boolean} `window.isSecureContext` when available; otherwise true for https and localhost.
 */
export function isSecureLocationContext() {
  if (typeof window === 'undefined') return false;
  if (typeof window.isSecureContext === 'boolean') {
    return window.isSecureContext;
  }
  // Fallback check for protocol
  const protocol = window.location?.protocol;
  const hostname = window.location?.hostname;
  return protocol === 'https:' || LOCAL_HOSTS.includes(hostname);
}

/**
 * Turns a GeolocationPositionError or a pre-flight failure into a code and plain-English guidance.
 * @param {{code?: number|string, message?: string}|null} error Browser error or `{ code }` from a pre-flight check.
 * @returns {{code: string, message: string}} A GEOLOCATION_ERROR_CODES value; unknown inputs give UNKNOWN.
 */
export function normalizeGeolocationError(error) {
  if (!error) {
    return {
      code: GEOLOCATION_ERROR_CODES.UNKNOWN,
      message: 'An unexpected location detection error occurred. Please try again.',
    };
  }

  // Pre-flight errors
  if (error.code === GEOLOCATION_ERROR_CODES.UNSUPPORTED) {
    return {
      code: GEOLOCATION_ERROR_CODES.UNSUPPORTED,
      message: 'Your browser does not support GPS location detection. Please use an updated modern browser.',
    };
  }

  if (error.code === GEOLOCATION_ERROR_CODES.INSECURE_CONTEXT) {
    return {
      code: GEOLOCATION_ERROR_CODES.INSECURE_CONTEXT,
      message: 'Location access requires a secure connection (HTTPS). Please open this site over HTTPS or localhost.',
    };
  }

  // W3C GeolocationPositionError codes
  switch (error.code) {
    case POSITION_ERROR.PERMISSION_DENIED:
      return {
        code: GEOLOCATION_ERROR_CODES.PERMISSION_DENIED,
        message: 'Location permission was denied. Please allow location access in your browser address bar settings to detect your position.',
      };
    case POSITION_ERROR.POSITION_UNAVAILABLE:
      return {
        code: GEOLOCATION_ERROR_CODES.POSITION_UNAVAILABLE,
        message: 'GPS location is currently unavailable. Please verify that your device has location services enabled and a clear GPS signal.',
      };
    case POSITION_ERROR.TIMEOUT:
      return {
        code: GEOLOCATION_ERROR_CODES.TIMEOUT,
        message: 'GPS location request timed out. Please check your signal and click "Retry Detection".',
      };
    default:
      return {
        code: GEOLOCATION_ERROR_CODES.UNKNOWN,
        message: error.message || 'Unable to determine your GPS position. Please try again.',
      };
  }
}

/**
 * Asks the browser for one high-accuracy GPS fix (only when called, never on import or load).
 * @param {PositionOptions} [customOptions] Overrides for GEOLOCATION_CONFIG.
 * @returns {Promise<{coords: object, timestamp: number, source: 'gps', isVerifiedGps: true}>} Missing speed stays
 *   null (never 0). Rejects with a normalized `{ code, message }` when unsupported, insecure, denied, unavailable or timed out.
 */
export async function detectCurrentPosition(customOptions = {}) {
  if (!isGeolocationSupported()) {
    const err = { code: GEOLOCATION_ERROR_CODES.UNSUPPORTED };
    throw normalizeGeolocationError(err);
  }

  if (!isSecureLocationContext()) {
    const err = { code: GEOLOCATION_ERROR_CODES.INSECURE_CONTEXT };
    throw normalizeGeolocationError(err);
  }

  const options = {
    ...GEOLOCATION_CONFIG,
    ...customOptions,
  };

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, accuracy, altitude, altitudeAccuracy, heading, speed } = position.coords;
        resolve({
          coords: {
            latitude,
            longitude,
            accuracy,
            altitude: altitude ?? null,
            altitudeAccuracy: altitudeAccuracy ?? null,
            heading: heading ?? null,
            // Preserve speed as null if not provided; do NOT interpret missing speed as 0
            speed: typeof speed === 'number' && !Number.isNaN(speed) ? speed : null,
          },
          timestamp: position.timestamp || Date.now(),
          source: 'gps',
          isVerifiedGps: true,
        });
      },
      (error) => {
        reject(normalizeGeolocationError(error));
      },
      options
    );
  });
}
