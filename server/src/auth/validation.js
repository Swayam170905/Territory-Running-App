'use strict';

const { z } = require('zod');
const { domainToASCII } = require('node:url');
const { acceptablePassword, MAX_PASSWORD_LENGTH } = require('./passwords');
const { normalizeDisplayName, normalizeRegistrationName } = require('../profile/names');

/** Longest raw email string we look at before normalising. */
const MAX_RAW_EMAIL_LENGTH = 1024;
/** RFC 5321 limits. */
const MAX_LOCAL_PART_LENGTH = 64;
const MAX_EMAIL_LENGTH = 254;
const MIN_DOMAIN_LABELS = 2;
/** Refresh and action tokens are 32 random bytes = 43 base64url characters. */
const REFRESH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const ID_TOKEN_MIN_LENGTH = 10;
const ID_TOKEN_MAX_LENGTH = 8192;
const STATE_MAX_LENGTH = 200;

/**
 * Canonical email: trimmed, lower-case, ASCII dot-atom local part, IDNA domain.
 * No alias stripping or provider-specific rules.
 * @param {unknown} value Raw input.
 * @returns {string|null} Normalised address, or null when invalid or too long.
 */
function normalizeEmail(value) {
  if (typeof value !== 'string' || value.length > MAX_RAW_EMAIL_LENGTH) return null;
  const text = value.trim().toLowerCase();
  if (/[\s\p{C}]/u.test(text)) return null;
  const parts = text.split('@');
  if (parts.length !== 2) return null;
  const [local, domain] = parts;
  if (!local || local.length > MAX_LOCAL_PART_LENGTH || !/^[a-z0-9!#$%&'*+\-/=?^_`{|}~.]+$/.test(local) ||
      local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
  const ascii = domainToASCII(domain);
  const labels = ascii.split('.');
  if (labels.length < MIN_DOMAIN_LABELS || labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  const result = `${local}@${ascii}`;
  return result.length <= MAX_EMAIL_LENGTH ? result : null;
}

/**
 * Checks the shape of a refresh/action token (canonical base64url of 32 bytes).
 * @param {unknown} value Candidate token.
 * @returns {boolean} True only for canonical 43-character base64url strings.
 */
function isRefreshToken(value) {
  return typeof value === 'string' && REFRESH_TOKEN_PATTERN.test(value) &&
    Buffer.from(value, 'base64url').toString('base64url') === value;
}

const email = z.string().transform(normalizeEmail).refine((value) => value !== null);
const displayName = z.string().transform(normalizeRegistrationName).refine((value) => value !== null);
const password = z.string().refine(acceptablePassword);
/** Login accepts any non-empty password up to the maximum, so old passwords still work. */
const anyPassword = z.string().min(1).refine((value) => [...value].length <= MAX_PASSWORD_LENGTH);
const refreshToken = z.string().refine(isRefreshToken);
const registerBody = z.strictObject({ email, password, displayName });
const loginBody = z.strictObject({ email, password: anyPassword });
const refreshBody = z.strictObject({ refreshToken });
const actionBody = z.strictObject({ token: refreshToken });
const resetBody = z.strictObject({ token: refreshToken, newPassword: password });
const forgotBody = z.strictObject({ email });
const changeBody = z.strictObject({ currentPassword: anyPassword, newPassword: password });
const googleBody = z.strictObject({ idToken: z.string().min(ID_TOKEN_MIN_LENGTH).max(ID_TOKEN_MAX_LENGTH), state: z.string().max(STATE_MAX_LENGTH).optional() });
const emptyBody = z.strictObject({});
const sessionParams = z.strictObject({ id: z.uuid() });

module.exports = { normalizeEmail, normalizeDisplayName, isRefreshToken, registerBody, loginBody, refreshBody,
  actionBody, resetBody, forgotBody, changeBody, googleBody, emptyBody, sessionParams, ID_TOKEN_MAX_LENGTH };
