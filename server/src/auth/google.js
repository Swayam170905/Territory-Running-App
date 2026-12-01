'use strict';
const { OAuth2Client } = require('google-auth-library');
const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');
const { normalizeEmail } = require('./validation');
const { normalizeGoogleName } = require('../profile/names');

/** Google ID-token issuers accepted (both spellings are documented by Google). */
const GOOGLE_ISSUERS = Object.freeze(['accounts.google.com', 'https://accounts.google.com']);
const MS_PER_SECOND = 1000;
/** A Google sign-in state value is valid for ten minutes. */
const STATE_TTL_SECONDS = 600;
const STATE_RANDOM_BYTES = 16;
const STATE_LABEL = 'google-oauth-state-v1';
const STATE_PATTERN = /^(\d{1,12})\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/;

/**
 * HMAC over the state's issue time and random part.
 * @param {string} secret Signing key.
 * @param {string} issued Issue time (Unix seconds, as text).
 * @param {string} random Random part.
 * @returns {string} base64url signature.
 */
function stateSignature(secret, issued, random) {
  return createHmac('sha256', secret).update(JSON.stringify([STATE_LABEL, issued, random])).digest('base64url');
}

/**
 * Issues a signed, short-lived OAuth state. The client passes it to Google as
 * the ID-token `nonce` and sends it back with the token; this is the ID-token
 * flow's equivalent of the redirect flow's `state` parameter.
 * @param {string} secret Signing key (session secret).
 * @param {Date} now Current time.
 * @returns {string} State value `issued.random.signature`.
 */
function issueGoogleState(secret, now) {
  const issued = String(Math.floor(now.getTime() / MS_PER_SECOND));
  const random = randomBytes(STATE_RANDOM_BYTES).toString('base64url');
  return `${issued}.${random}.${stateSignature(secret, issued, random)}`;
}

/**
 * Verifies a state value's signature and age.
 * @param {unknown} state Value supplied by the client.
 * @param {string} secret Signing key.
 * @param {Date} now Current time.
 * @returns {boolean} True when authentic and issued within the last ten minutes (not in the future).
 */
function verifyGoogleState(state, secret, now) {
  const match = typeof state === 'string' && STATE_PATTERN.exec(state);
  if (!match) return false;
  const expected = Buffer.from(stateSignature(secret, match[1], match[2]));
  if (!timingSafeEqual(expected, Buffer.from(match[3]))) return false;
  const age = Math.floor(now.getTime() / MS_PER_SECOND) - Number(match[1]);
  return age >= 0 && age <= STATE_TTL_SECONDS;
}

/**
 * Verifies a Google ID token with Google's library (signature, certificates, audience, issuer, expiry).
 * @param {string} idToken Google ID token.
 * @param {{googleWebClientId:string}} config Config with the Web OAuth client id (the expected audience).
 * @param {{client?:OAuth2Client}} [options] Injectable client for tests.
 * @returns {Promise<object>} Token payload. Rejects when the token is invalid.
 */
async function verifyGoogleIdToken(idToken, config, { client = new OAuth2Client(config.googleWebClientId) } = {}) {
  // Library verifies Google's signature/certificates, audience, issuer and time.
  const ticket = await client.verifyIdToken({ idToken, audience: config.googleWebClientId });
  return ticket.getPayload();
}
/**
 * Re-checks the claims we rely on, independently of the library: audience,
 * issuer, expiry, subject format and email_verified === true.
 * @param {object} payload Verified token payload.
 * @param {string} audience Expected audience (our Web OAuth client id).
 * @param {Date} now Current time.
 * @returns {{sub:string,email:string,name:string,authoritative:boolean}} Claims. Throws on any failed check; code GOOGLE_EMAIL_UNVERIFIED for unverified emails.
 */
function googleClaims(payload, audience, now) {
  if (!payload || payload.aud !== audience || !GOOGLE_ISSUERS.includes(payload.iss) ||
      !Number.isInteger(payload.exp) || payload.exp <= Math.floor(now.getTime() / MS_PER_SECOND) ||
      typeof payload.sub !== 'string' || !/^[A-Za-z0-9_-]{1,255}$/.test(payload.sub)) throw new Error('Invalid Google identity.');
  if (payload.email_verified !== true) throw Object.assign(new Error('Unverified Google email.'), { code: 'GOOGLE_EMAIL_UNVERIFIED' });
  const email = normalizeEmail(payload.email);
  if (!email) throw new Error('Invalid Google identity.');
  return { sub: payload.sub, email, name: normalizeGoogleName(payload.name),
    authoritative: email.endsWith('@gmail.com') || (typeof payload.hd === 'string' && payload.hd.length > 0) };
}
module.exports = { verifyGoogleIdToken, googleClaims, issueGoogleState, verifyGoogleState, STATE_TTL_SECONDS, GOOGLE_ISSUERS };
