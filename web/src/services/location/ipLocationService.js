/**
 * RUN & CONQUER — Replaceable IP Geolocation Fallback Service
 *
 * Provides an optional, replaceable IP geolocation fallback.
 * Strictly adheres to fitness/territory-conquest integrity rules:
 * - IP location is marked explicitly as approximate (isVerifiedGps = false).
 * - IP location is NEVER used silently.
 * - IP location is NEVER used for run recording or territory claiming.
 * - No hardcoded fallback cities (e.g. New Delhi).
 * - Pluggable provider interface without dependency on trials or hardcoded keys.
 */

import { AUTH, request } from '../request.js';

/** Accuracy radius (m) reported for IP locations: city level, about 25 km. */
export const IP_ACCURACY_M = 25_000;

/** Warning attached to every IP result. */
export const IP_LOCATION_WARNING = 'Approximate network location. Not valid for GPS running or territory conquest.';

/**
 * Result used when no IP location is available.
 * @param {string} [note] Why no location is available.
 * @returns {object} Approximate, unverified result with null place names and null coordinates.
 */
export function createEmptyIpLocationResult(note = 'No IP geolocation provider is configured.') {
  return {
    isConfigured: false,
    isApproximate: true,
    isVerifiedGps: false,
    source: 'ip',
    city: null,
    region: null,
    country: null,
    coords: null,
    note,
    warning: IP_LOCATION_WARNING,
  };
}

/**
 * Default Null IP Geolocation provider.
 */
export class NullIpLocationProvider {
  name = 'NullIpLocationProvider';
  isConfigured = false;

  /**
   * @returns {Promise<object>} Always the empty result.
   */
  async detectLocation() {
    return createEmptyIpLocationResult();
  }
}

/**
 * Configurable IP Geolocation Provider.
 * Allows connecting an explicitly configured corporate or compliant IP lookup endpoint.
 */
export class ConfiguredIpLocationProvider {
  name = 'ConfiguredIpLocationProvider';
  isConfigured = true;

  /**
   * @param {{endpointUrl?:string, customHeaders?:object, parseResponse?:(data:object)=>object|null}} [options={}]
   *   An empty endpoint makes every lookup return the empty result.
   */
  constructor(options = {}) {
    this.endpointUrl = options.endpointUrl || '';
    this.customHeaders = options.customHeaders || {};
    this.parseResponse = options.parseResponse || this.defaultParser;
  }

  /**
   * Reads common IP-lookup field names (latitude/lat, longitude/lon/lng, country_name/country...).
   * @param {object|null} data Provider response.
   * @returns {{city:string|null, region:string|null, country:string|null, coords:object|null}|null}
   *   `coords` is null when the numbers are missing or not numeric.
   */
  defaultParser(data) {
    if (!data) return null;
    const lat = Number(data.latitude || data.lat);
    const lon = Number(data.longitude || data.lon || data.lng);

    return {
      city: data.city || null,
      region: data.region || data.state || null,
      country: data.country_name || data.country || null,
      coords:
        !Number.isNaN(lat) && !Number.isNaN(lon)
          ? {
              latitude: lat,
              longitude: lon,
              accuracy: IP_ACCURACY_M,
            }
          : null,
    };
  }

  /**
   * Calls the configured endpoint (via the shared request helper; no API token is sent).
   * @returns {Promise<object>} Approximate result; every failure resolves to the empty result with a note.
   */
  async detectLocation() {
    if (!this.endpointUrl) {
      return createEmptyIpLocationResult('Custom IP geolocation endpoint URL is empty.');
    }

    try {
      const raw = await request(this.endpointUrl, { auth: AUTH.NONE, headers: this.customHeaders });
      const parsed = this.parseResponse(raw);

      if (!parsed || !parsed.coords) {
        return createEmptyIpLocationResult('IP geolocation response could not be parsed into coordinates.');
      }

      return {
        isConfigured: true,
        isApproximate: true,
        isVerifiedGps: false,
        source: 'ip',
        city: parsed.city,
        region: parsed.region,
        country: parsed.country,
        coords: parsed.coords,
        note: null,
        warning: IP_LOCATION_WARNING,
      };
    } catch (err) {
      return createEmptyIpLocationResult(`IP location request failed: ${err.message || 'Network error'}`);
    }
  }
}

/**
 * Service managing the IP location fallback provider.
 */
export class IpLocationService {
  /**
   * @param {object} [provider=new NullIpLocationProvider()] IP location source.
   */
  constructor(provider = new NullIpLocationProvider()) {
    this.provider = provider;
  }

  /**
   * Replaces the provider.
   * @param {object|null} provider New provider; null or undefined restores the null provider.
   * @returns {void}
   */
  setProvider(provider) {
    this.provider = provider || new NullIpLocationProvider();
  }

  /**
   * @returns {boolean} Whether a real provider is configured (the UI hides the IP option otherwise).
   */
  get isConfigured() {
    return this.provider.isConfigured;
  }

  /**
   * @returns {Promise<object>} The provider's result; never used for runs or territory.
   */
  async detectLocation() {
    return this.provider.detectLocation();
  }
}

// Global default singleton instance
export const defaultIpLocationService = new IpLocationService();
