'use strict';

function integer(value, fallback, name, min, max) {
  const raw = value ?? String(fallback);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < min || Number(raw) > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}.`);
  }
  return Number(raw);
}

// Optional Firebase Cloud Messaging service account. Unset means push is off (the API still works).
// FCM_SERVICE_ACCOUNT_FILE points at the downloaded key file; FCM_SERVICE_ACCOUNT_JSON holds its content for hosts without files.
// Neither value is ever logged; the private key is a non-enumerable property so it cannot leak through JSON or inspection.
function readFcm(env) {
  const file = env.FCM_SERVICE_ACCOUNT_FILE, inline = env.FCM_SERVICE_ACCOUNT_JSON;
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

function readConfig(env = process.env) {
  let database;
  try { database = new URL(env.DATABASE_URL); } catch { throw new Error('DATABASE_URL must be a PostgreSQL connection URL.'); }
  if (!['postgres:', 'postgresql:'].includes(database.protocol) || !database.hostname || database.pathname.length < 2) {
    throw new Error('DATABASE_URL must be a PostgreSQL connection URL with an explicit database.');
  }
  const host = env.HOST ?? '127.0.0.1';
  if (!/^(?:[a-zA-Z0-9.-]+|\[?[a-fA-F0-9:]+\]?)$/.test(host)) throw new Error('HOST must be a hostname or IP address.');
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
  if (env.NODE_ENV === 'production') {
    // Cleartext origins are only for debug builds and local development.
    if (origins.some((origin) => origin.startsWith('http:'))) throw new Error('CORS_ORIGINS must not contain http: origins in production.');
    if (['127.0.0.1', 'localhost'].includes(env.HOST ?? '127.0.0.1') && env.ALLOW_LOOPBACK_HOST !== 'true') {
      throw new Error('HOST must be 0.0.0.0 (or a public interface) in production, or set ALLOW_LOOPBACK_HOST=true behind a local proxy.');
    }
  }
  // Behind a proxy with TRUST_PROXY=0 every client shares the proxy's IP, so one
  // campus-wide rate-limit bucket locks everybody out. Make the choice explicit.
  if (env.NODE_ENV === 'production' && env.TRUST_PROXY === undefined) {
    throw new Error('TRUST_PROXY must be set in production (number of reverse proxies; 0 only when clients connect directly).');
  }
  const trustProxyRaw = env.TRUST_PROXY ?? '0';
  if (!/^\d{1,2}$/.test(trustProxyRaw)) throw new Error('TRUST_PROXY must be the number of reverse proxies in front of the API (0-99).');
  for (const name of ['JWT_ACCESS_SECRET', 'REFRESH_TOKEN_DERIVATION_SECRET']) {
    if (typeof env[name] !== 'string' || Buffer.byteLength(env[name], 'utf8') < 32 ||
        /^REPLACE_|^YOUR_/.test(env[name])) throw new Error(`${name} must be an independent random secret of at least 32 bytes.`);
  }
  if (env.JWT_ACCESS_SECRET === env.REFRESH_TOKEN_DERIVATION_SECRET) {
    throw new Error('JWT_ACCESS_SECRET and REFRESH_TOKEN_DERIVATION_SECRET must be different.');
  }
  const production = env.NODE_ENV === 'production';
  const mailTransport = env.MAIL_TRANSPORT || (production ? 'smtp' : 'outbox');
  if (!['smtp', 'outbox'].includes(mailTransport) || (production && mailTransport === 'outbox')) throw new Error('MAIL_TRANSPORT must select SMTP in production.');
  const webBaseUrl = env.WEB_BASE_URL || (production ? '' : 'http://localhost:5173');
  let web;
  try { web = new URL(webBaseUrl); } catch { throw new Error('WEB_BASE_URL must be an explicit HTTP(S) origin.'); }
  if (!['http:', 'https:'].includes(web.protocol) || web.username || web.password || web.search || web.hash ||
      web.pathname !== '/' || (production && web.protocol !== 'https:')) throw new Error('WEB_BASE_URL must be an origin; production requires HTTPS.');
  const googleWebClientId = env.GOOGLE_WEB_CLIENT_ID || null;
  if (googleWebClientId && !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(googleWebClientId)) throw new Error('GOOGLE_WEB_CLIENT_ID must be a Web OAuth client identifier.');
  let smtp = null;
  if (mailTransport === 'smtp') {
    for (const name of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM']) {
      if (!env[name] || /^YOUR_/.test(env[name]) || /[\r\n]/.test(env[name])) throw new Error(`${name} is required for SMTP.`);
    }
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(env.SMTP_FROM)) throw new Error('SMTP_FROM must be a single email address.');
    const port = integer(env.SMTP_PORT, 587, 'SMTP_PORT', 1, 65535);
    smtp = { host: env.SMTP_HOST, port, secure: port === 465, requireTLS: true,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }, from: env.SMTP_FROM };
  }
  const verifiedFlag = env.REQUIRE_VERIFIED_EMAIL_FOR_RUNS ?? String(production);
  if (!['true', 'false'].includes(verifiedFlag)) throw new Error('REQUIRE_VERIFIED_EMAIL_FOR_RUNS must be true or false.');
  const consentVersions = {};
  for (const [type,name] of Object.entries({LOCATION:'LOCATION_CONSENT_VERSION',TERMS:'TERMS_VERSION',PRIVACY:'PRIVACY_POLICY_VERSION'})) {
    const version=env[name] ?? (type==='LOCATION'?'2026-11-13-run-v1':'2026-11-13');
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/.test(version)) throw new Error(`${name} must be a policy version of 1–32 characters.`);
    consentVersions[type]=version;
  }
  return {
    consentVersions,
    minAppVersion:integer(env.MIN_APP_VERSION,6,'MIN_APP_VERSION',1,2100000000),
    pointRetentionDays:integer(env.POINT_RETENTION_DAYS,365,'POINT_RETENTION_DAYS',1,3650),
    runWriteLimit:integer(env.RUN_WRITE_LIMIT,1200,'RUN_WRITE_LIMIT',1,10000),
    profileWriteLimit:integer(env.PROFILE_WRITE_LIMIT,30,'PROFILE_WRITE_LIMIT',1,10000),
    kudosWriteLimit:integer(env.KUDOS_WRITE_LIMIT,120,'KUDOS_WRITE_LIMIT',1,10000),
    commentWriteLimit:integer(env.COMMENT_WRITE_LIMIT,30,'COMMENT_WRITE_LIMIT',1,10000),
    reportWriteLimit:integer(env.REPORT_WRITE_LIMIT,10,'REPORT_WRITE_LIMIT',1,1000),
    challengeWriteLimit:integer(env.CHALLENGE_WRITE_LIMIT,30,'CHALLENGE_WRITE_LIMIT',1,10000),
    gearWriteLimit:integer(env.GEAR_WRITE_LIMIT,60,'GEAR_WRITE_LIMIT',1,10000),
    goalWriteLimit:integer(env.GOAL_WRITE_LIMIT,30,'GOAL_WRITE_LIMIT',1,10000),
    exportRequestLimit:integer(env.EXPORT_REQUEST_LIMIT,3,'EXPORT_REQUEST_LIMIT',1,1000),
    featureReadLimit:integer(env.FEATURE_READ_LIMIT,300,'FEATURE_READ_LIMIT',1,100000),
    routePlanLimit:integer(env.ROUTE_PLAN_LIMIT,60,'ROUTE_PLAN_LIMIT',1,10000),
    fcm: readFcm(env),
    host,
    trustProxy: Number(trustProxyRaw),
    shutdownTimeoutMs: integer(env.SHUTDOWN_TIMEOUT_MS, 10000, 'SHUTDOWN_TIMEOUT_MS', 1000, 120000),
    port: integer(env.PORT, 4000, 'PORT', 1, 65535),
    origins,
    rateLimitMax: integer(env.API_RATE_LIMIT_MAX, 100, 'API_RATE_LIMIT_MAX', 1, 100000),
    rateLimitWindowMs: integer(env.API_RATE_LIMIT_WINDOW_MS, 60000, 'API_RATE_LIMIT_WINDOW_MS', 1000, 3600000),
    jwtAccessSecret: env.JWT_ACCESS_SECRET,
    refreshDerivationSecret: env.REFRESH_TOKEN_DERIVATION_SECRET,
    authRateLimitMax: 10,
    authIpRateLimitMax: 50,
    authRateLimitWindowMs: 15 * 60 * 1000,
    authActionRateLimitMax: 5,
    googleWebClientId,
    mailTransport, smtp, webBaseUrl: web.origin,
    requireVerifiedEmailForRuns: verifiedFlag === 'true',
    forgotResponseMs: 250,
  };
}

module.exports = { readConfig, readFcm };
