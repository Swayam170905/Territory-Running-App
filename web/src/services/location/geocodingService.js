/**
 * RUN & CONQUER — Replaceable Geocoding Service Abstraction
 *
 * Implements reverse geocoding with caching, request throttling, and safe fallback.
 * Strictly avoids unsolicited requests to public OSM/Nominatim endpoints.
 * Allows explicitly configured self-hosted or commercial endpoints to be connected.
 */

import { AUTH, request } from '../request.js';

/** Minimum gap between two provider requests (Nominatim's usage policy allows one per second). */
export const DEFAULT_THROTTLE_MS = 1000;

/** Most recent lookups kept in memory; the oldest is evicted first. */
export const DEFAULT_CACHE_SIZE = 100;

/** Cache key precision: 4 decimal places is about 11 metres. */
export const CACHE_KEY_DECIMALS = 4;

/** Decimal places in `coordinatesText`. */
export const DISPLAY_DECIMALS = 5;

/** Default User-Agent sent to a configured Nominatim endpoint (browsers may ignore it). */
export const DEFAULT_GEOCODER_USER_AGENT = 'TerritoryRunningApp/1.0';

/** Note shown when no geocoding provider is configured. */
export const UNCONFIGURED_NOTE = 'Address lookup is not configured. Coordinates displayed.';

/**
 * Result used when no address can be produced: coordinates only, no invented place names.
 * @param {number} lat Latitude.
 * @param {number} lon Longitude.
 * @param {string} [note] Why no address is available.
 * @returns {object} Normalized geocode result with every address field null and `isConfigured: false`.
 */
export function createEmptyGeocodeResult(lat, lon, note = UNCONFIGURED_NOTE) {
  return {
    formattedAddress: null,
    locality: null,
    city: null,
    state: null,
    country: null,
    postalCode: null,
    coordinatesText: `${lat.toFixed(DISPLAY_DECIMALS)}, ${lon.toFixed(DISPLAY_DECIMALS)}`,
    providerName: 'None (Unconfigured)',
    isConfigured: false,
    note,
  };
}

/**
 * Null provider used by default when no explicit external provider is configured.
 */
export class NullGeocodingProvider {
  name = 'NullGeocodingProvider';
  isConfigured = false;

  /**
   * @param {number} lat Latitude.
   * @param {number} lon Longitude.
   * @returns {Promise<object>} Always the empty, coordinates-only result.
   */
  async reverseGeocode(lat, lon) {
    return createEmptyGeocodeResult(lat, lon);
  }
}

/**
 * Configurable provider for explicitly supplied self-hosted Nominatim or compliant endpoints.
 * Requires explicit endpoint URL and complies with rate limiting and User-Agent headers.
 */
export class ConfiguredNominatimProvider {
  name = 'ConfiguredNominatimProvider';
  isConfigured = true;

  /**
   * @param {{endpointUrl?:string, userAgent?:string, customHeaders?:object}} [options={}] An empty endpoint
   *   makes every lookup return the empty result.
   */
  constructor(options = {}) {
    this.endpointUrl = options.endpointUrl || '';
    this.userAgent = options.userAgent || DEFAULT_GEOCODER_USER_AGENT;
    this.customHeaders = options.customHeaders || {};
  }

  /**
   * Looks up an address through the configured endpoint (via the shared request helper; no API token is sent).
   * @param {number} lat Latitude.
   * @param {number} lon Longitude.
   * @returns {Promise<object>} Normalized result; network, HTTP and parsing failures resolve to the empty result
   *   with a note instead of rejecting.
   */
  async reverseGeocode(lat, lon) {
    if (!this.endpointUrl) {
      return createEmptyGeocodeResult(lat, lon, 'Custom geocoding endpoint URL is empty.');
    }

    try {
      const url = new URL(this.endpointUrl);
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('lat', String(lat));
      url.searchParams.set('lon', String(lon));
      url.searchParams.set('addressdetails', '1');

      const data = await request(url.href, {
        auth: AUTH.NONE,
        headers: { 'User-Agent': this.userAgent, ...this.customHeaders },
      });
      if (!data || !data.address) {
        return createEmptyGeocodeResult(lat, lon, 'No address details found for coordinates.');
      }

      const a = data.address;
      return {
        formattedAddress: data.display_name || null,
        locality: a.suburb || a.neighbourhood || a.quarter || a.road || null,
        city: a.city || a.town || a.municipality || a.village || a.county || null,
        state: a.state || a.province || a.region || null,
        country: a.country || null,
        postalCode: a.postcode || null,
        coordinatesText: `${lat.toFixed(DISPLAY_DECIMALS)}, ${lon.toFixed(DISPLAY_DECIMALS)}`,
        providerName: this.name,
        isConfigured: true,
        note: null,
      };
    } catch (err) {
      return createEmptyGeocodeResult(
        lat,
        lon,
        `Address lookup failed: ${err.message || 'Network error'}`
      );
    }
  }
}

/**
 * Reverse geocoding with an in-memory cache and request throttling in front of a replaceable provider.
 */
export class GeocodingService {
  /**
   * @param {{isConfigured:boolean, reverseGeocode:Function}} [provider=new NullGeocodingProvider()] Address source.
   * @param {{throttleMs?:number, maxCacheSize?:number}} [options={}] Defaults: 1000 ms and 100 entries.
   */
  constructor(provider = new NullGeocodingProvider(), options = {}) {
    this.provider = provider;
    this.throttleMs = options.throttleMs ?? DEFAULT_THROTTLE_MS;
    this.lastRequestTime = 0;
    this.cache = new Map(); // Key: "lat,lon" rounded to ~11m
    this.maxCacheSize = options.maxCacheSize ?? DEFAULT_CACHE_SIZE;
  }

  /**
   * Replaces the provider and empties the cache.
   * @param {object|null} provider New provider; null or undefined restores the null provider.
   * @returns {void}
   */
  setProvider(provider) {
    this.provider = provider || new NullGeocodingProvider();
    this.cache.clear();
  }

  /**
   * Cache key for a position.
   * @param {number} lat Latitude.
   * @param {number} lon Longitude.
   * @returns {string} "lat,lon" rounded to 4 decimals (~11 m), so nearby fixes share a lookup.
   */
  getCacheKey(lat, lon) {
    return `${lat.toFixed(CACHE_KEY_DECIMALS)},${lon.toFixed(CACHE_KEY_DECIMALS)}`;
  }

  /**
   * Looks up an address, from the cache when possible.
   * @param {number} lat Latitude.
   * @param {number} lon Longitude.
   * @returns {Promise<object>} Normalized result. Unconfigured providers are neither throttled nor cached;
   *   configured ones wait so that requests are at least `throttleMs` apart.
   */
  async reverseGeocode(lat, lon) {
    const key = this.getCacheKey(lat, lon);
    if (this.cache.has(key)) {
      return this.cache.get(key);
    }

    if (!this.provider.isConfigured) {
      const result = await this.provider.reverseGeocode(lat, lon);
      return result;
    }

    // Throttling to respect provider policies
    const now = Date.now();
    const elapsed = now - this.lastRequestTime;
    if (elapsed < this.throttleMs) {
      await new Promise((resolve) => setTimeout(resolve, this.throttleMs - elapsed));
    }
    this.lastRequestTime = Date.now();

    const result = await this.provider.reverseGeocode(lat, lon);

    // Cache the result
    if (this.cache.size >= this.maxCacheSize) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(key, result);

    return result;
  }
}

// Global default singleton service instance
export const defaultGeocodingService = new GeocodingService();
