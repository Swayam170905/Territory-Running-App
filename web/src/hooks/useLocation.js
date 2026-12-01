/**
 * RUN & CONQUER — Location Management React Hook
 *
 * Coordinates browser GPS detection, reverse geocoding, manual location selection,
 * and optional IP-based fallback with strict integrity validation.
 */

import { useState, useCallback } from 'react';
import { detectCurrentPosition } from '../services/location/geolocationService.js';
import { defaultGeocodingService } from '../services/location/geocodingService.js';
import { defaultIpLocationService } from '../services/location/ipLocationService.js';
import { isValidCoordinate } from '../services/location/locationUtils.js';

/** localStorage key for the location the user confirmed (coordinates and place names, no account data). */
export const LOCATION_STORAGE_KEY = 'run_conquer_selected_location';

/** Values of `status`. */
export const LOCATION_STATUS = Object.freeze({ IDLE: 'idle', DETECTING: 'detecting', SUCCESS: 'success', ERROR: 'error' });

/** Where a location came from; only GPS is precise enough for runs and territory. */
export const LOCATION_SOURCE = Object.freeze({ GPS: 'gps', MANUAL: 'manual', IP: 'ip' });

/** Error codes set by this hook (GPS errors keep the geolocation service's codes). */
export const LOCATION_ERROR_CODES = Object.freeze({
  UNKNOWN: 'UNKNOWN',
  INVALID_COORDINATES: 'INVALID_COORDINATES',
  IP_LOCATION_FAILED: 'IP_LOCATION_FAILED',
});

function placeLabel(city, country) {
  return city ? `${city}, ${country || ''}`.trim() : null;
}

/**
 * Location picker state: GPS detection with reverse geocoding, manual choice and optional IP fallback.
 * @param {object|null} [initialLocation=null] Location to start with; otherwise the confirmed one from localStorage.
 * @returns {object} `{ location, status, error, isDetecting, reverseGeocodeInfo, isIpFallbackAvailable,
 *   detectLocation, retry, setManualLocation, tryIpFallback, confirmLocation, clearError }`. Only
 *   confirmLocation() writes to storage; detection results stay unconfirmed until then. Storage errors are ignored.
 */
export function useLocation(initialLocation = null) {
  const [location, setLocation] = useState(() => {
    if (initialLocation) return initialLocation;
    try {
      const saved = localStorage.getItem(LOCATION_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // Ignore localStorage access failures
    }
    // Default location label without hardcoding coordinates
    return null;
  });

  const [status, setStatus] = useState(LOCATION_STATUS.IDLE)
  const [error, setError] = useState(null);
  const [reverseGeocodeInfo, setReverseGeocodeInfo] = useState(null);
  const [isIpFallbackAvailable] = useState(() => defaultIpLocationService.isConfigured);

  // Sync to localStorage when confirmed
  const persistLocation = useCallback((newLoc) => {
    setLocation(newLoc);
    try {
      if (newLoc) {
        localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(newLoc));
      } else {
        localStorage.removeItem(LOCATION_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  /**
   * Detect current location using high-accuracy browser GPS.
   */
  const detectLocation = useCallback(async () => {
    setStatus(LOCATION_STATUS.DETECTING);
    setError(null);

    try {
      const gpsResult = await detectCurrentPosition();
      const { latitude, longitude, accuracy } = gpsResult.coords;

      // Attempt reverse geocoding through the abstraction
      let geocodeData = null;
      try {
        geocodeData = await defaultGeocodingService.reverseGeocode(latitude, longitude);
        setReverseGeocodeInfo(geocodeData);
      } catch {
        // Geocoding failure does not invalidate valid GPS coordinates
        geocodeData = null;
      }

      const detectedLocation = {
        coords: {
          latitude,
          longitude,
          accuracy,
        },
        address: geocodeData?.formattedAddress || null,
        city: geocodeData?.city || null,
        state: geocodeData?.state || null,
        country: geocodeData?.country || null,
        postalCode: geocodeData?.postalCode || null,
        source: LOCATION_SOURCE.GPS,
        isVerifiedGps: true,
        isApproximate: false,
        timestamp: gpsResult.timestamp,
      };

      setLocation(detectedLocation);
      setStatus(LOCATION_STATUS.SUCCESS);
      return detectedLocation;
    } catch (err) {
      setError({
        code: err.code || LOCATION_ERROR_CODES.UNKNOWN,
        message: err.message || 'Location detection failed.',
      });
      setStatus(LOCATION_STATUS.ERROR);
      return null;
    }
  }, []);

  /**
   * Manually select or override location.
   */
  const setManualLocation = useCallback(
    async (manualData) => {
      const { latitude, longitude, city, state, country, postalCode, label } = manualData;
      if (!isValidCoordinate(latitude, longitude)) {
        const err = { code: LOCATION_ERROR_CODES.INVALID_COORDINATES, message: 'Selected coordinates are invalid.' };
        setError(err);
        setStatus(LOCATION_STATUS.ERROR);
        return;
      }

      const manualLocation = {
        coords: {
          latitude,
          longitude,
          accuracy: null, // Manual picks don't have GPS error radius
        },
        address: label || placeLabel(city, country),
        city: city || null,
        state: state || null,
        country: country || null,
        postalCode: postalCode || null,
        source: LOCATION_SOURCE.MANUAL,
        isVerifiedGps: false,
        isApproximate: false,
        timestamp: Date.now(),
      };

      setLocation(manualLocation);
      setStatus(LOCATION_STATUS.SUCCESS);
      setError(null);
      return manualLocation;
    },
    []
  );

  /**
   * Fallback to IP Geolocation if configured and requested.
   */
  const tryIpFallback = useCallback(async () => {
    setStatus(LOCATION_STATUS.DETECTING);
    setError(null);

    try {
      const ipResult = await defaultIpLocationService.detectLocation();
      if (!ipResult.isConfigured || !ipResult.coords) {
        throw new Error(ipResult.note || 'IP geolocation provider is not configured.');
      }

      const ipLocation = {
        coords: ipResult.coords,
        address: placeLabel(ipResult.city, ipResult.country),
        city: ipResult.city,
        state: ipResult.region,
        country: ipResult.country,
        postalCode: null,
        source: LOCATION_SOURCE.IP,
        isVerifiedGps: false,
        isApproximate: true,
        timestamp: Date.now(),
        warning: ipResult.warning,
      };

      setLocation(ipLocation);
      setStatus(LOCATION_STATUS.SUCCESS);
      return ipLocation;
    } catch (err) {
      setError({
        code: LOCATION_ERROR_CODES.IP_LOCATION_FAILED,
        message: err.message || 'IP location detection unavailable.',
      });
      setStatus(LOCATION_STATUS.ERROR);
      return null;
    }
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    if (status === LOCATION_STATUS.ERROR) setStatus(LOCATION_STATUS.IDLE);
  }, [status]);

  return {
    location,
    status,
    error,
    isDetecting: status === LOCATION_STATUS.DETECTING,
    reverseGeocodeInfo,
    isIpFallbackAvailable,
    detectLocation,
    retry: detectLocation,
    setManualLocation,
    tryIpFallback,
    confirmLocation: persistLocation,
    clearError,
  };
}
