/**
 * RUN & CONQUER — Location & GPS Mathematics Utilities
 * Provides high-precision distance, pace, bearing, formatting, and Slippy Map calculations.
 */

export const EARTH_RADIUS_METRES = 6371000;

/** Valid latitude and longitude ranges in degrees. */
export const MAX_LATITUDE = 90;
export const MAX_LONGITUDE = 180;

/** GPS accuracy (metres) at or below which a fix is rated high / moderate; anything worse is low. */
export const ACCURACY_THRESHOLDS_M = Object.freeze({ HIGH: 15, MODERATE: 45 });

/** Paces slower than this (seconds per km, i.e. one hour) are shown as unknown. */
export const MAX_DISPLAY_PACE_SEC_PER_KM = 3600;

/** Unit conversions. */
export const METRES_PER_KM = 1000;
export const SECONDS_PER_MINUTE = 60;
export const SECONDS_PER_HOUR = 3600;
export const MPS_TO_KMH = 3.6;

/** Default decimal places: 5 (about 1 m) for directional text, 6 for plain decimals. */
export const DEFAULT_COORDINATE_PRECISION = 5;
export const DEFAULT_DECIMAL_PRECISION = 6;

/** OpenStreetMap tile server; the URL pattern is {zoom}/{x}/{y}.png. */
export const OSM_TILE_ORIGIN = 'https://tile.openstreetmap.org';

const HALF_TURN_DEGREES = 180;
const FULL_TURN_DEGREES = 360;
const TWO_DIGITS = 2;

function pad(value) {
  return value.toString().padStart(TWO_DIGITS, '0');
}

/**
 * Converts degrees to radians.
 * @param {number} degrees Angle in degrees.
 * @returns {number} Angle in radians (NaN in, NaN out).
 */
export function toRadians(degrees) {
  return (degrees * Math.PI) / HALF_TURN_DEGREES;
}

/**
 * Converts radians to degrees.
 * @param {number} radians Angle in radians.
 * @returns {number} Angle in degrees (NaN in, NaN out).
 */
export function toDegrees(radians) {
  return (radians * HALF_TURN_DEGREES) / Math.PI;
}

/**
 * Checks that a latitude/longitude pair is a real position.
 * @param {unknown} lat Latitude in degrees.
 * @param {unknown} lon Longitude in degrees.
 * @returns {boolean} False for non-numbers (including numeric strings), NaN or out-of-range values.
 */
export function isValidCoordinate(lat, lon) {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    !Number.isNaN(lat) &&
    !Number.isNaN(lon) &&
    lat >= -MAX_LATITUDE &&
    lat <= MAX_LATITUDE &&
    lon >= -MAX_LONGITUDE &&
    lon <= MAX_LONGITUDE
  );
}

/**
 * Great-circle distance between two coordinates (Haversine formula).
 * @param {number} lat1 Start latitude.
 * @param {number} lon1 Start longitude.
 * @param {number} lat2 End latitude.
 * @param {number} lon2 End longitude.
 * @returns {number} Distance in metres; 0 when either point is invalid.
 */
export function haversineDistance(lat1, lon1, lat2, lon2) {
  if (!isValidCoordinate(lat1, lon1) || !isValidCoordinate(lat2, lon2)) {
    return 0;
  }
  const phi1 = toRadians(lat1);
  const phi2 = toRadians(lat2);
  const deltaPhi = toRadians(lat2 - lat1);
  const deltaLambda = toRadians(lon2 - lon1);

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METRES * c;
}

/**
 * Initial compass bearing from one coordinate to another.
 * @param {number} lat1 Start latitude.
 * @param {number} lon1 Start longitude.
 * @param {number} lat2 End latitude.
 * @param {number} lon2 End longitude.
 * @returns {number} Degrees in [0, 360), 0 = north; 0 when either point is invalid.
 */
export function calculateBearing(lat1, lon1, lat2, lon2) {
  if (!isValidCoordinate(lat1, lon1) || !isValidCoordinate(lat2, lon2)) {
    return 0;
  }
  const phi1 = toRadians(lat1);
  const phi2 = toRadians(lat2);
  const deltaLambda = toRadians(lon2 - lon1);

  const y = Math.sin(deltaLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);

  const theta = Math.atan2(y, x);
  return (toDegrees(theta) + FULL_TURN_DEGREES) % FULL_TURN_DEGREES;
}

/**
 * Formats coordinates with hemisphere letters, e.g. "12.97160° N, 77.59457° E".
 * @param {number} lat Latitude.
 * @param {number} lon Longitude.
 * @param {number} [precision=5] Decimal places.
 * @returns {string} Formatted text, or "Coordinates unavailable" for an invalid pair.
 */
export function formatCoordinates(lat, lon, precision = DEFAULT_COORDINATE_PRECISION) {
  if (!isValidCoordinate(lat, lon)) return 'Coordinates unavailable';
  const latDir = lat >= 0 ? 'N' : 'S';
  const lonDir = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(precision)}° ${latDir}, ${Math.abs(lon).toFixed(precision)}° ${lonDir}`;
}

/**
 * Formats coordinates as signed decimals, e.g. "12.971599, 77.594566".
 * @param {number} lat Latitude.
 * @param {number} lon Longitude.
 * @param {number} [precision=6] Decimal places.
 * @returns {string} Formatted text, or "--, --" for an invalid pair.
 */
export function formatDecimalCoords(lat, lon, precision = DEFAULT_DECIMAL_PRECISION) {
  if (!isValidCoordinate(lat, lon)) return '--, --';
  return `${lat.toFixed(precision)}, ${lon.toFixed(precision)}`;
}

/**
 * Rates and formats a GPS accuracy radius.
 * @param {number|null} meters Accuracy radius in metres.
 * @returns {{level:'high'|'moderate'|'low'|'unknown', label:string, text:string}} 'unknown' for null, NaN or negative values.
 */
export function formatAccuracy(meters) {
  if (meters == null || Number.isNaN(meters) || meters < 0) {
    return { level: 'unknown', label: 'Unknown accuracy', text: 'Accuracy unavailable' };
  }
  const rounded = Math.round(meters);
  if (meters <= ACCURACY_THRESHOLDS_M.HIGH) {
    return { level: 'high', label: 'High accuracy', text: `±${rounded} m (High accuracy)` };
  }
  if (meters <= ACCURACY_THRESHOLDS_M.MODERATE) {
    return { level: 'moderate', label: 'Moderate accuracy', text: `±${rounded} m (Moderate accuracy)` };
  }
  return { level: 'low', label: 'Low accuracy', text: `±${rounded} m (Low accuracy)` };
}

/**
 * Formats a distance, in metres below 1 km and in kilometres (2 decimals) above.
 * @param {number|null} meters Distance in metres.
 * @returns {string} e.g. "850 m" or "2.35 km"; "0.00 km" for null, NaN, zero or negative values.
 */
export function formatDistance(meters) {
  if (meters == null || Number.isNaN(meters) || meters <= 0) return '0.00 km';
  if (meters < METRES_PER_KM) return `${Math.round(meters)} m`;
  return `${(meters / METRES_PER_KM).toFixed(2)} km`;
}

/**
 * Formats a pace as M:SS per kilometre.
 * @param {number|null} secondsPerKm Pace in seconds per km.
 * @returns {string} e.g. "4:18 /km"; "--:-- /km" for missing, non-finite, non-positive or slower-than-1-hour values.
 */
export function formatPace(secondsPerKm) {
  if (
    secondsPerKm == null ||
    Number.isNaN(secondsPerKm) ||
    !Number.isFinite(secondsPerKm) ||
    secondsPerKm <= 0 ||
    secondsPerKm > MAX_DISPLAY_PACE_SEC_PER_KM
  ) {
    return '--:-- /km';
  }
  const minutes = Math.floor(secondsPerKm / SECONDS_PER_MINUTE);
  const seconds = Math.floor(secondsPerKm % SECONDS_PER_MINUTE);
  return `${minutes}:${pad(seconds)} /km`;
}

/**
 * Formats a speed in km/h with one decimal.
 * @param {number|null} mps Speed in metres per second.
 * @returns {string} e.g. "18.0 km/h"; "-- km/h" for null, NaN or negative values.
 */
export function formatSpeed(mps) {
  if (mps == null || Number.isNaN(mps) || mps < 0) return '-- km/h';
  const kmh = mps * MPS_TO_KMH;
  return `${kmh.toFixed(1)} km/h`;
}

/**
 * Formats an elapsed time as MM:SS, or HH:MM:SS from one hour.
 * @param {number} totalSeconds Elapsed seconds.
 * @returns {string} "00:00" for zero, negative or missing values.
 */
export function formatDuration(totalSeconds) {
  if (!totalSeconds || totalSeconds <= 0) return '00:00';
  const hrs = Math.floor(totalSeconds / SECONDS_PER_HOUR);
  const mins = Math.floor((totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const secs = Math.floor(totalSeconds % SECONDS_PER_MINUTE);

  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

/**
 * Slippy-map tile column containing a longitude.
 * @param {number} lon Longitude in degrees.
 * @param {number} zoom Zoom level.
 * @returns {number} Tile x index (not wrapped; see getOsmTileUrl).
 */
export function lonToTileX(lon, zoom) {
  return Math.floor(((lon + HALF_TURN_DEGREES) / FULL_TURN_DEGREES) * Math.pow(2, zoom));
}

/**
 * Slippy-map tile row containing a latitude (Web Mercator).
 * @param {number} lat Latitude in degrees.
 * @param {number} zoom Zoom level.
 * @returns {number} Tile y index; not clamped, so latitudes beyond about ±85° give out-of-range rows.
 */
export function latToTileY(lat, zoom) {
  const rad = toRadians(lat);
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, zoom)
  );
}

/**
 * OpenStreetMap tile URL for a tile index.
 * @param {number} x Tile column (wrapped around the antimeridian).
 * @param {number} y Tile row (clamped to the valid range).
 * @param {number} zoom Zoom level.
 * @returns {string} Absolute tile URL.
 */
export function getOsmTileUrl(x, y, zoom) {
  const tiles = Math.pow(2, zoom);
  const wrappedX = ((x % tiles) + tiles) % tiles;
  return `${OSM_TILE_ORIGIN}/${zoom}/${wrappedX}/${Math.max(0, Math.min(tiles - 1, y))}.png`;
}
