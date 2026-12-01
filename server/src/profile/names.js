'use strict';
const { HTTP_STATUS } = require('../http/status');

const { randomBytes } = require('node:crypto');
const MIN_NAME_LENGTH = 3, MAX_NAME_LENGTH = 24;
/** Raw input longer than this is rejected before normalising. */
const MAX_RAW_NAME_LENGTH = 240;
/** Suffix attempts: " 2"…" 8" first, then random hex, at most 128 tries. */
const MAX_NAME_ATTEMPTS = 128, NUMERIC_SUFFIX_ATTEMPTS = 8, RANDOM_SUFFIX_BYTES = 4;

const reserved = new Set(['admin', 'administrator', 'support', 'territoryrun']);
// Whole-word matching avoids rejecting names such as Scunthorpe.
const profanity = new Set(['fuck', 'shit', 'bitch', 'cunt', 'nigger', 'nazi']);
function canonicalName(value) {
  if (typeof value !== 'string' || value.length > MAX_RAW_NAME_LENGTH || /[\p{C}\p{Extended_Pictographic}]/u.test(value)) return null;
  const result = value.normalize('NFKC').trim().replace(/ +/g, ' ');
  if (!/^[\p{L}\p{M}\p{N} .'-]+$/u.test(result)) return null;
  if (reserved.has(result.toLowerCase().replace(/[ .'-]/g, ''))) return null;
  if (result.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).some(word => profanity.has(word))) return null;
  return result;
}

/**
 * Strict display-name rule for profile edits: canonical (NFKC, single spaces, letters/digits/space . ' -), 3–24 characters, not reserved or profane.
 * @param {unknown} value Raw name.
 * @returns {string|null} Canonical name, or null when invalid.
 */
function normalizeDisplayName(value) {
  const result = canonicalName(value);
  return result && [...result].length >= MIN_NAME_LENGTH && [...result].length <= MAX_NAME_LENGTH ? result : null;
}

// Older signup clients allowed longer names. Keep those requests usable while
// storing a canonical 3–24-character name. Profile edits will use the strict rule.
/**
 * Lenient rule for sign-up: longer names are truncated to 24 characters instead of rejected.
 * @param {unknown} value Raw name.
 * @returns {string|null} Canonical 3–24 character name, or null.
 */
function normalizeRegistrationName(value) {
  const result = canonicalName(value);
  if (!result || [...result].length < MIN_NAME_LENGTH) return null;
  return normalizeDisplayName([...result].slice(0, MAX_NAME_LENGTH).join('').trimEnd());
}
/**
 * Display name from a Google profile, falling back to "Runner".
 * @param {unknown} value Google name claim.
 * @returns {string} Valid display name.
 */
const normalizeGoogleName = value => normalizeRegistrationName(value) || 'Runner';

/**
 * Reserves a unique display name inside a transaction, adding a numeric then random suffix when taken.
 * @param {object} tx Prisma transaction.
 * @param {string} raw Requested name.
 * @param {string|null} [userId] Owner (their own current/reserved names do not conflict).
 * @param {boolean} [autoSuffix=true] False for profile edits: throw 409 instead of suffixing.
 * @returns {Promise<string>} Available name. Throws 409 DISPLAY_NAME_UNAVAILABLE or NAME_ALLOCATION_BUSY.
 */
async function allocateDisplayName(tx, raw, userId = null, autoSuffix = true) {
  const base = normalizeRegistrationName(raw);
  if (!base) throw Error('A valid normalized display name is required.');
  for (let attempt = 0; attempt < (autoSuffix ? MAX_NAME_ATTEMPTS : 1); attempt++) {
    // Small numeric suffixes stay readable. Random suffixes bound the work for
    // popular names rather than scanning an unbounded list of existing runners.
    const suffix = attempt === 0 ? '' : attempt < NUMERIC_SUFFIX_ATTEMPTS ? ` ${attempt + 1}` : ` ${randomBytes(RANDOM_SUFFIX_BYTES).toString('hex')}`;
    const candidate = [...base].slice(0, MAX_NAME_LENGTH - suffix.length).join('').trimEnd() + suffix;
    const [{ key }] = await tx.$queryRaw`SELECT profile_name_key(${candidate}) AS key`;
    // Nonblocking transaction locks avoid multi-candidate deadlocks. Another
    // in-flight claim makes this candidate unavailable even before its INSERT.
    const [{ locked }] = await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(hashtextextended('display-name:' || ${key}, 0)) AS locked`;
    if (!locked) continue;
    const [{ unavailable }] = await tx.$queryRaw`SELECT
      EXISTS(SELECT 1 FROM users WHERE profile_name_key(display_name) = ${key}
        AND id IS DISTINCT FROM ${userId}::uuid)
      OR EXISTS(SELECT 1 FROM display_name_history WHERE name_key = ${key}
        AND user_id IS DISTINCT FROM ${userId}::uuid AND reserved_until > clock_timestamp()) AS unavailable`;
    if (!unavailable) return candidate;
  }
  if (!autoSuffix) throw Object.assign(Error('That display name is unavailable. Choose another.'), { statusCode:HTTP_STATUS.CONFLICT, publicCode:'DISPLAY_NAME_UNAVAILABLE' });
  throw Object.assign(Error('Display-name allocation is busy. Please try again.'), { code: 'NAME_ALLOCATION_BUSY' });
}

/**
 * Keeps the old name reserved for 30 days (display_name_history) when it changes.
 * @param {object} tx Prisma transaction.
 * @param {{id:string,displayName:string}} user Current user.
 * @param {string} nextName New name.
 * @returns {Promise<void>} No-op when unchanged.
 */
async function recordDisplayNameChange(tx, user, nextName) {
  if (user.displayName === nextName) return;
  await tx.$executeRaw`INSERT INTO display_name_history(user_id,display_name,name_key)
    VALUES(${user.id}::uuid,${user.displayName},profile_name_key(${user.displayName}))`;
}

module.exports = { normalizeDisplayName, normalizeRegistrationName, normalizeGoogleName,
  allocateDisplayName, recordDisplayNameChange };
