'use strict';

const { scrypt, randomBytes, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const bcrypt = require('bcrypt'); // Existing dependency: legacy hashes only (upgraded to scrypt on next login).

const derive = promisify(scrypt);
const MIB = 1024 * 1024;
/**
 * scrypt cost: N=2^15, r=8, p=3 — one of OWASP's recommended equivalent
 * settings (about 32 MiB and ~100 ms per derivation); 64 MiB memory ceiling.
 */
const PARAMETERS = Object.freeze({ N: 32768, r: 8, p: 3, maxmem: 64 * MIB });
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 128;
/** bcrypt silently ignores bytes after 72; longer legacy passwords are refused. */
const BCRYPT_MAX_BYTES = 72;
const SCRYPT_PREFIX = 'scrypt$';
const SCRYPT_PATTERN = /^scrypt\$32768\$8\$3\$([\w-]{22})\$([\w-]{43})$/;
const LEGACY_BCRYPT_PATTERN = /^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/;
const DENYLIST = new Set([
  'password', 'password1', 'password12', 'password123', 'password1234',
  '1234567890', '12345678901', '123456789012', 'qwerty12345',
  'qwertyuiop', 'letmein1234', 'welcome123', 'welcome1234', 'iloveyou123',
]);

/**
 * Password policy for new passwords: 10–128 characters (code points) and not on the denylist.
 * @param {unknown} value Candidate password.
 * @returns {boolean} True when acceptable. Passwords are never trimmed or normalised.
 */
function acceptablePassword(value) {
  return typeof value === 'string' && [...value].length >= MIN_PASSWORD_LENGTH && [...value].length <= MAX_PASSWORD_LENGTH &&
    !DENYLIST.has(value.toLowerCase());
}

/**
 * Hashes a password with scrypt and a random 16-byte salt.
 * @param {string} password Plain password.
 * @returns {Promise<string>} Self-describing hash `scrypt$N$r$p$salt$key`.
 */
async function hashPassword(password) {
  const salt = randomBytes(SALT_BYTES);
  const key = await derive(password, salt, KEY_BYTES, PARAMETERS);
  return `${SCRYPT_PREFIX}${PARAMETERS.N}$${PARAMETERS.r}$${PARAMETERS.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

const dummySalt = randomBytes(SALT_BYTES);
const dummyKey = randomBytes(KEY_BYTES);

/**
 * Verifies a password in constant time. Unknown accounts and unusable hashes
 * still pay for one scrypt derivation, so timing does not reveal whether an
 * account exists.
 * @param {string} password Plain password.
 * @param {string|null|undefined} encoded Stored hash (scrypt, or legacy bcrypt cost 12).
 * @returns {Promise<boolean>} True on a match; false for a mismatch, missing hash or unknown format.
 */
async function verifyPassword(password, encoded) {
  const match = typeof encoded === 'string' && SCRYPT_PATTERN.exec(encoded);
  if (match) {
    const actual = await derive(password, Buffer.from(match[1], 'base64url'), KEY_BYTES, PARAMETERS);
    return timingSafeEqual(actual, Buffer.from(match[2], 'base64url'));
  }
  if (typeof encoded === 'string' && LEGACY_BCRYPT_PATTERN.test(encoded)) {
    if (Buffer.byteLength(password, 'utf8') <= BCRYPT_MAX_BYTES) return bcrypt.compare(password, encoded);
  }
  const actual = await derive(password, dummySalt, KEY_BYTES, PARAMETERS);
  timingSafeEqual(actual, dummyKey);
  return false;
}

module.exports = { PARAMETERS, SCRYPT_PREFIX, MAX_PASSWORD_LENGTH, acceptablePassword, hashPassword, verifyPassword };
