'use strict';

const { createHmac, timingSafeEqual } = require('node:crypto');
const { REFRESH_MS } = require('./tokens');

/**
 * Cookie-based sessions (optional; Bearer JWT remains the primary path).
 * The session cookie holds the refresh token of an ordinary refresh-token
 * family, signed with the session secret. The __Host- prefix forces Secure,
 * Path=/ and no Domain attribute, so a sibling subdomain cannot set it.
 */
const SESSION_COOKIE = '__Host-tr_session';
/** Double-submit CSRF cookie: readable by same-origin JavaScript, not HttpOnly. */
const CSRF_COOKIE = '__Host-tr_csrf';
const CSRF_HEADER = 'x-csrf-token';
const COOKIE_PATH = '/';
const SAME_SITE = 'lax';
/** Domain labels keep the cookie signature and CSRF token keys separate. */
const SIGNATURE_LABEL = 'session-cookie-v1';
const CSRF_LABEL = 'csrf-v1';
/** Longest Cookie header we parse; anything longer is ignored. */
const MAX_COOKIE_HEADER_LENGTH = 8192;

/**
 * HMAC-SHA256 of a labelled value, base64url encoded.
 * @param {string} secret Session secret.
 * @param {string} label Domain label.
 * @param {string} value Value to authenticate.
 * @returns {string} 43-character base64url digest.
 */
function mac(secret, label, value) {
  return createHmac('sha256', secret).update(JSON.stringify([label, value])).digest('base64url');
}

/**
 * Constant-time string comparison.
 * @param {unknown} first First value.
 * @param {unknown} second Second value.
 * @returns {boolean} True only for equal, non-empty strings of the same length.
 */
function safeEqual(first, second) {
  if (typeof first !== 'string' || typeof second !== 'string' || !first || first.length !== second.length) return false;
  return timingSafeEqual(Buffer.from(first), Buffer.from(second));
}

/**
 * Signs a cookie value as `value.signature`.
 * @param {string} value Raw value (base64url; contains no dot).
 * @param {string} secret Session secret.
 * @returns {string} Signed value.
 */
function signValue(value, secret) {
  return `${value}.${mac(secret, SIGNATURE_LABEL, value)}`;
}

/**
 * Verifies a signed cookie value.
 * @param {unknown} signed Value from the Cookie header.
 * @param {string} secret Session secret.
 * @returns {string|null} The raw value, or null when missing, malformed or tampered with.
 */
function unsignValue(signed, secret) {
  if (typeof signed !== 'string') return null;
  const dot = signed.lastIndexOf('.');
  if (dot <= 0) return null;
  const value = signed.slice(0, dot);
  return safeEqual(signed.slice(dot + 1), mac(secret, SIGNATURE_LABEL, value)) ? value : null;
}

/**
 * Parses the Cookie header (no cookie-parser dependency needed).
 * @param {string|undefined} header Raw Cookie header.
 * @returns {Record<string,string>} Name → value; malformed pairs and oversize headers are skipped.
 */
function parseCookies(header) {
  const cookies = {};
  if (typeof header !== 'string' || header.length > MAX_COOKIE_HEADER_LENGTH) return cookies;
  for (const pair of header.split(';')) {
    const index = pair.indexOf('=');
    if (index <= 0) continue;
    const name = pair.slice(0, index).trim();
    try { cookies[name] = decodeURIComponent(pair.slice(index + 1).trim()); } catch { /* skip undecodable values */ }
  }
  return cookies;
}

/**
 * CSRF token bound to one session (refresh family). An attacker who can
 * plant a cookie still cannot compute the token for the victim's session.
 * @param {string} familyId Refresh-token family id.
 * @param {string} secret Session secret.
 * @returns {string} Token the client echoes in the X-CSRF-Token header.
 */
function csrfTokenFor(familyId, secret) {
  return mac(secret, CSRF_LABEL, familyId);
}

/**
 * Reads and verifies the session cookie.
 * @param {import('express').Request} req Request.
 * @param {{sessionSecret:string}} config Config with the session secret.
 * @returns {string|null} Raw refresh token, or null when absent or invalid.
 */
function readSessionToken(req, config) {
  return unsignValue(parseCookies(req.get('cookie'))[SESSION_COOKIE], config.sessionSecret);
}

/**
 * Tells whether the request carries a session cookie at all (valid or not).
 * @param {import('express').Request} req Request.
 * @returns {boolean} True when the session cookie name is present.
 */
function hasSessionCookie(req) {
  return SESSION_COOKIE in parseCookies(req.get('cookie'));
}

/**
 * Sets the HttpOnly session cookie and the readable CSRF cookie.
 * @param {import('express').Response} res Response.
 * @param {{refreshToken:string,familyId:string}} session New refresh token and its family.
 * @param {{sessionSecret:string}} config Config with the session secret.
 * @returns {string} The CSRF token (also returned in the JSON body for cross-origin clients).
 */
function setSessionCookies(res, { refreshToken, familyId }, config) {
  const csrfToken = csrfTokenFor(familyId, config.sessionSecret);
  const common = { secure: true, sameSite: SAME_SITE, path: COOKIE_PATH, maxAge: REFRESH_MS };
  res.cookie(SESSION_COOKIE, signValue(refreshToken, config.sessionSecret), { ...common, httpOnly: true });
  res.cookie(CSRF_COOKIE, csrfToken, { ...common, httpOnly: false });
  return csrfToken;
}

/**
 * Expires both session cookies.
 * @param {import('express').Response} res Response.
 * @returns {void}
 */
function clearSessionCookies(res) {
  const common = { secure: true, sameSite: SAME_SITE, path: COOKIE_PATH };
  res.clearCookie(SESSION_COOKIE, { ...common, httpOnly: true });
  res.clearCookie(CSRF_COOKIE, { ...common, httpOnly: false });
}

module.exports = {
  SESSION_COOKIE, CSRF_COOKIE, CSRF_HEADER,
  signValue, unsignValue, parseCookies, csrfTokenFor, safeEqual,
  readSessionToken, hasSessionCookie, setSessionCookies, clearSessionCookies,
};
