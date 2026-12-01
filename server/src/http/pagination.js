'use strict';

const { z } = require('zod');
const { HTTP_STATUS } = require('./status');
const { ApiError } = require('./errors');

/** Opaque cursors are short base64url JSON; anything longer is refused by validation. */
const MAX_CURSOR_LENGTH = 300;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVALID_CURSOR = { code: 'INVALID_CURSOR', message: 'Refresh and try again.' };

/** Zod field for an optional cursor query parameter. */
const cursorField = z.string().min(1).max(MAX_CURSOR_LENGTH).optional();

/**
 * Encodes a keyset position (sort timestamp + id tiebreaker) as an opaque cursor.
 * @param {{t:Date|string,id:string}} position Last row's sort key and id.
 * @returns {string} base64url cursor.
 */
function encodeCursor({ t, id }) {
  return Buffer.from(JSON.stringify({ t: new Date(t).toISOString(), id })).toString('base64url');
}

/**
 * Decodes a cursor made by encodeCursor.
 * @param {string|undefined} cursor Cursor from the query string.
 * @returns {{t:Date,id:string}|null} Position, or null when no cursor was sent. Throws 400 INVALID_CURSOR when malformed.
 */
function decodeCursor(cursor) {
  if (!cursor) return null;
  try {
    const raw = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    const t = new Date(raw.t);
    if (typeof raw.t !== 'string' || Number.isNaN(t.getTime()) || !UUID_PATTERN.test(raw.id)) throw new Error('bad');
    return { t, id: raw.id };
  } catch {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, INVALID_CURSOR.code, INVALID_CURSOR.message);
  }
}

/**
 * Splits a "limit + 1" query result into one page and the next cursor.
 * @param {object[]} rows Rows fetched with take = limit + 1.
 * @param {number} limit Page size.
 * @param {(row:object)=>{t:Date,id:string}} positionOf Sort key of a row.
 * @returns {{items:object[],nextCursor:string|null}} Page; nextCursor is null on the last page.
 */
function pageOf(rows, limit, positionOf) {
  const items = rows.slice(0, limit);
  const more = rows.length > limit;
  return { items, nextCursor: more && items.length ? encodeCursor(positionOf(items.at(-1))) : null };
}

module.exports = { cursorField, encodeCursor, decodeCursor, pageOf, MAX_CURSOR_LENGTH };
