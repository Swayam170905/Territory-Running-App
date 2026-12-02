/**
 * Build-time configuration read from VITE_* variables.
 *
 * Every value here is compiled into the public JavaScript bundle, so none of
 * them may be a secret. See web/.env.example and web/docs/API_CLIENT.md.
 */

/** API origin used when VITE_API_URL is not set (the API's default local port). */
export const DEFAULT_API_URL = 'http://localhost:4000';

/** Origin of the Territory Run API, for example https://territory-run.fly.dev. */
export const API_ORIGIN = new URL(import.meta.env.VITE_API_URL || DEFAULT_API_URL).origin;

/**
 * Google OAuth web client ID (public). Empty disables the Google redirect flow.
 * Accepts either VITE_GOOGLE_CLIENT_ID or VITE_GOOGLE_WEB_CLIENT_ID (used by the mobile app),
 * ignoring placeholder values. Must match the API server's GOOGLE_WEB_CLIENT_ID.
 */
const rawGoogleClientId = (
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID ||
  ''
).trim();
export const GOOGLE_CLIENT_ID =
  rawGoogleClientId && !rawGoogleClientId.startsWith('REPLACE_WITH_') ? rawGoogleClientId : '';
