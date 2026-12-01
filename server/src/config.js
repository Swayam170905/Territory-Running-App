'use strict';

const { createHmac } = require('node:crypto');

/** Minimum secret length in bytes for JWT_ACCESS_SECRET, REFRESH_TOKEN_DERIVATION_SECRET and SESSION_SECRET. */
const MIN_SECRET_BYTES = 32;
const MAX_PORT = 65535;
const DEFAULT_PORT = 4000;
const DEFAULT_SMTP_PORT = 587;
const SMTPS_PORT = 465;
const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const LOCAL_WEB_ORIGIN = 'http://localhost:5173';
const LOOPBACK_HOSTS = Object.freeze(['127.0.0.1', 'localhost']);
const POLICY_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/;
const DEFAULT_POLICY_VERSIONS = Object.freeze({ LOCATION: '2026-11-13-run-v1', TERMS: '2026-11-13', PRIVACY: '2026-11-13' });
const POLICY_VERSION_VARIABLES = Object.freeze({ LOCATION: 'LOCATION_CONSENT_VERSION', TERMS: 'TERMS_VERSION', PRIVACY: 'PRIVACY_POLICY_VERSION' });
/** Domain label used when SESSION_SECRET is not set and the key is derived. */
const SESSION_KEY_LABEL = 'territory-session-cookie-key-v1';

/** Fixed authentication limits (per 15 minutes) and timing. */
const AUTH_LIMITS = Object.freeze({
  PER_ACCOUNT: 10,
  PER_IP: 50,
  PER_ACTION: 5,
  WINDOW_MS: 15 * MS_PER_MINUTE,
  FORGOT_RESPONSE_MS: 250,
});

/**
 * Tunable integer settings: [env name, config key, default, min, max].
 * Write limits are per account per 15 minutes.
 */
const INTEGER_SETTINGS = Object.freeze([
  ['MIN_APP_VERSION', 'minAppVersion', 6, 1, 2100000000],
  ['POINT_RETENTION_DAYS', 'pointRetentionDays', 365, 1, 3650],
  ['RUN_WRITE_LIMIT', 'runWriteLimit', 1200, 1, 10000],
  ['PROFILE_WRITE_LIMIT', 'profileWriteLimit', 30, 1, 10000],
  ['KUDOS_WRITE_LIMIT', 'kudosWriteLimit', 120, 1, 10000],
  ['COMMENT_WRITE_LIMIT', 'commentWriteLimit', 30, 1, 10000],
  ['REPORT_WRITE_LIMIT', 'reportWriteLimit', 10, 1, 1000],
  ['CHALLENGE_WRITE_LIMIT', 'challengeWriteLimit', 30, 1, 10000],
  ['GEAR_WRITE_LIMIT', 'gearWriteLimit', 60, 1, 10000],
  ['GOAL_WRITE_LIMIT', 'goalWriteLimit', 30, 1, 10000],
  ['EXPORT_REQUEST_LIMIT', 'exportRequestLimit', 3, 1, 1000],
  ['FEATURE_READ_LIMIT', 'featureReadLimit', 300, 1, 100000],
  ['ROUTE_PLAN_LIMIT', 'routePlanLimit', 60, 1, 10000],
  ['SHUTDOWN_TIMEOUT_MS', 'shutdownTimeoutMs', 10 * MS_PER_SECOND, MS_PER_SECOND, 2 * MS_PER_MINUTE],
  ['PORT', 'port', DEFAULT_PORT, 1, MAX_PORT],
  ['API_RATE_LIMIT_MAX', 'rateLimitMax', 100, 1, 100000],
  ['API_RATE_LIMIT_WINDOW_MS', 'rateLimitWindowMs', MS_PER_MINUTE, MS_PER_SECOND, MS_PER_HOUR],
]);

/**
 * Parses a bounded integer environment variable.
 * @param {string|undefined} value Raw value.
 * @param {number} fallback Default when unset.
 * @param {string} name Variable name (for the error message only; the value is never echoed).
 * @param {number} min Inclusive minimum.
 * @param {number} max Inclusive maximum.
 * @returns {number} The integer. Throws on non-digits, unsafe integers or out-of-range values.
 */
function integer(value, fallback, name, min, max) {
  const raw = value ?? String(fallback);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < min || Number(raw) > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}.`);
  }
  return Number(raw);
}

/**
 * Reads the optional Firebase Cloud Messaging service account. Unset means push is off (the API still works).
 * FCM_SERVICE_ACCOUNT_FILE points at the key file; FCM_SERVICE_ACCOUNT_JSON holds its content for hosts without files.
 * Neither value is ever logged; the private key is non-enumerable so it cannot leak through JSON or inspection.
 * @param {NodeJS.ProcessEnv} env Environment.
 * @returns {{projectId:string,clientEmail:string,privateKey:string}|null} Credentials, or null when not configured. Throws on an unreadable key.
 */
function readFcm(env) {
  const file = env.FCM_SERVICE_ACCOUNT_FILE;
  const inline = env.FCM_SERVICE_ACCOUNT_JSON;
  if (!file && !inline) return null;
  let key;
  try { key = JSON.parse(inline || require('node:fs').readFileSync(file, 'utf8')); }
  catch { throw new Error('FCM_SERVICE_ACCOUNT_FILE or FCM_SERVICE_ACCOUNT_JSON could not be read as a Firebase service account key.'); }
  const projectId = env.FCM_PROJECT_ID || key?.project_id;
  if (typeof key?.client_email !== 'string' || typeof key?.private_key !== 'string' || !/^[a-z][a-z0-9-]{4,60}$/.test(projectId || '')) {
    throw new Error('The Firebase service account key needs client_email, private_key and a valid project id.');
  }
  const fcm = { projectId, clientEmail: key.client_email };
  Object.defineProperty(fcm, 'privateKey', { value: key.private_key, enumerable: false });
  return fcm;
}

/**
 * Checks that a value looks like a real random secret, not a placeholder.
 * @param {unknown} value Candidate secret.
 * @returns {boolean} True for strings of at least 32 bytes that do not start with REPLACE_ or YOUR_.
 */
function isStrongSecret(value) {
  return typeof value === 'string' && Buffer.byteLength(value, 'utf8') >= MIN_SECRET_BYTES && !/^REPLACE_|^YOUR_/.test(value);
}

/**
 * Session-cookie signing key. SESSION_SECRET is optional: when unset, a key is
 * derived from REFRESH_TOKEN_DERIVATION_SECRET with HMAC and a fixed domain
 * label, so existing deployments keep working without a new variable.
 * @param {NodeJS.ProcessEnv} env Environment (secrets already validated).
 * @returns {string} Signing key. Throws when SESSION_SECRET is weak or reused.
 */
function readSessionSecret(env) {
  if (env.SESSION_SECRET === undefined || env.SESSION_SECRET === '') {
    return createHmac('sha256', env.REFRESH_TOKEN_DERIVATION_SECRET).update(SESSION_KEY_LABEL).digest('base64url');
  }
  if (!isStrongSecret(env.SESSION_SECRET)) throw new Error(`SESSION_SECRET must be an independent random secret of at least ${MIN_SECRET_BYTES} bytes.`);
  if ([env.JWT_ACCESS_SECRET, env.REFRESH_TOKEN_DERIVATION_SECRET].includes(env.SESSION_SECRET)) {
    throw new Error('SESSION_SECRET must differ from the JWT and refresh secrets.');
  }
  return env.SESSION_SECRET;
}

/**
 * Validates CORS_ORIGINS: exact http(s)/capacitor origins, no wildcards, paths or credentials.
 * @param {NodeJS.ProcessEnv} env Environment.
 * @param {boolean} production Whether NODE_ENV is production (http: is refused there).
 * @returns {string[]} Allowed origins. Throws on any invalid entry.
 */
function readOrigins(env, production) {
  const origins = (env.CORS_ORIGINS ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  if (!origins.length) throw new Error('CORS_ORIGINS must contain at least one explicit allowed origin.');
  for (const origin of origins) {
    let parsed;
    try { parsed = new URL(origin); } catch { throw new Error('CORS_ORIGINS contains an invalid origin.'); }
    if (!['http:', 'https:', 'capacitor:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password ||
        parsed.search || parsed.hash || !['', '/'].includes(parsed.pathname) || origin.endsWith('/')) {
      throw new Error('CORS_ORIGINS must contain exact origins without paths, wildcards or credentials.');
    }
  }
  // Cleartext origins are only for debug builds and local development.
  if (production && origins.some((origin) => origin.startsWith('http:'))) throw new Error('CORS_ORIGINS must not contain http: origins in production.');
  return origins;
}

/**
 * Reads SMTP settings when mail goes over SMTP.
 * @param {NodeJS.ProcessEnv} env Environment.
 * @returns {object} Nodemailer transport options plus `from`. Throws on missing or placeholder values.
 */
function readSmtp(env) {
  for (const name of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM']) {
    if (!env[name] || /^YOUR_/.test(env[name]) || /[\r\n]/.test(env[name])) throw new Error(`${name} is required for SMTP.`);
  }
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(env.SMTP_FROM)) throw new Error('SMTP_FROM must be a single email address.');
  const port = integer(env.SMTP_PORT, DEFAULT_SMTP_PORT, 'SMTP_PORT', 1, MAX_PORT);
  return { host: env.SMTP_HOST, port, secure: port === SMTPS_PORT, requireTLS: true,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }, from: env.SMTP_FROM };
}

/**
 * Reads and validates the whole configuration from the environment.
 * Fails fast at startup with a message naming the variable, never its value.
 * @param {NodeJS.ProcessEnv} [env=process.env] Environment.
 * @returns {object} Frozen-shape configuration object used by createApp.
 */
function readConfig(env = process.env) {
  let database;
  try { database = new URL(env.DATABASE_URL); } catch { throw new Error('DATABASE_URL must be a PostgreSQL connection URL.'); }
  if (!['postgres:', 'postgresql:'].includes(database.protocol) || !database.hostname || database.pathname.length < 2) {
    throw new Error('DATABASE_URL must be a PostgreSQL connection URL with an explicit database.');
  }
  const production = env.NODE_ENV === 'production';
  const host = env.HOST ?? LOOPBACK_HOSTS[0];
  if (!/^(?:[a-zA-Z0-9.-]+|\[?[a-fA-F0-9:]+\]?)$/.test(host)) throw new Error('HOST must be a hostname or IP address.');
  const origins = readOrigins(env, production);
  if (production && LOOPBACK_HOSTS.includes(host) && env.ALLOW_LOOPBACK_HOST !== 'true') {
    throw new Error('HOST must be 0.0.0.0 (or a public interface) in production, or set ALLOW_LOOPBACK_HOST=true behind a local proxy.');
  }
  // Behind a proxy with TRUST_PROXY=0 every client shares the proxy's IP, so one
  // campus-wide rate-limit bucket locks everybody out. Make the choice explicit.
  if (production && env.TRUST_PROXY === undefined) {
    throw new Error('TRUST_PROXY must be set in production (number of reverse proxies; 0 only when clients connect directly).');
  }
  const trustProxyRaw = env.TRUST_PROXY ?? '0';
  if (!/^\d{1,2}$/.test(trustProxyRaw)) throw new Error('TRUST_PROXY must be the number of reverse proxies in front of the API (0-99).');
  for (const name of ['JWT_ACCESS_SECRET', 'REFRESH_TOKEN_DERIVATION_SECRET']) {
    if (!isStrongSecret(env[name])) throw new Error(`${name} must be an independent random secret of at least ${MIN_SECRET_BYTES} bytes.`);
  }
  if (env.JWT_ACCESS_SECRET === env.REFRESH_TOKEN_DERIVATION_SECRET) {
    throw new Error('JWT_ACCESS_SECRET and REFRESH_TOKEN_DERIVATION_SECRET must be different.');
  }
  const mailTransport = env.MAIL_TRANSPORT || (production ? 'smtp' : 'outbox');
  if (!['smtp', 'outbox'].includes(mailTransport) || (production && mailTransport === 'outbox')) throw new Error('MAIL_TRANSPORT must select SMTP in production.');
  const webBaseUrl = env.WEB_BASE_URL || (production ? '' : LOCAL_WEB_ORIGIN);
  let web;
  try { web = new URL(webBaseUrl); } catch { throw new Error('WEB_BASE_URL must be an explicit HTTP(S) origin.'); }
  if (!['http:', 'https:'].includes(web.protocol) || web.username || web.password || web.search || web.hash ||
      web.pathname !== '/' || (production && web.protocol !== 'https:')) throw new Error('WEB_BASE_URL must be an origin; production requires HTTPS.');
  const googleWebClientId = env.GOOGLE_WEB_CLIENT_ID || null;
  if (googleWebClientId && !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(googleWebClientId)) throw new Error('GOOGLE_WEB_CLIENT_ID must be a Web OAuth client identifier.');
  const verifiedFlag = env.REQUIRE_VERIFIED_EMAIL_FOR_RUNS ?? String(production);
  if (!['true', 'false'].includes(verifiedFlag)) throw new Error('REQUIRE_VERIFIED_EMAIL_FOR_RUNS must be true or false.');
  const consentVersions = {};
  for (const [type, name] of Object.entries(POLICY_VERSION_VARIABLES)) {
    const version = env[name] ?? DEFAULT_POLICY_VERSIONS[type];
    if (!POLICY_VERSION_PATTERN.test(version)) throw new Error(`${name} must be a policy version of 1–32 characters.`);
    consentVersions[type] = version;
  }
  const tunables = Object.fromEntries(INTEGER_SETTINGS.map(([name, key, fallback, min, max]) => [key, integer(env[name], fallback, name, min, max)]));
  return {
    ...tunables,
    consentVersions,
    fcm: readFcm(env),
    host,
    trustProxy: Number(trustProxyRaw),
    origins,
    jwtAccessSecret: env.JWT_ACCESS_SECRET,
    refreshDerivationSecret: env.REFRESH_TOKEN_DERIVATION_SECRET,
    sessionSecret: readSessionSecret(env),
    authRateLimitMax: AUTH_LIMITS.PER_ACCOUNT,
    authIpRateLimitMax: AUTH_LIMITS.PER_IP,
    authRateLimitWindowMs: AUTH_LIMITS.WINDOW_MS,
    authActionRateLimitMax: AUTH_LIMITS.PER_ACTION,
    googleWebClientId,
    mailTransport,
    smtp: mailTransport === 'smtp' ? readSmtp(env) : null,
    webBaseUrl: web.origin,
    requireVerifiedEmailForRuns: verifiedFlag === 'true',
    forgotResponseMs: AUTH_LIMITS.FORGOT_RESPONSE_MS,
  };
}

module.exports = { readConfig, readFcm, MIN_SECRET_BYTES, AUTH_LIMITS };
