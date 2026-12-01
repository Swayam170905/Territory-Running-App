'use strict';

// Structural quality gates for the schema (docs/DATABASE.md, "Database quality gates").
// Every rule has an explicit, reasoned exemption list; an exemption that is no longer needed fails the test
// so the lists cannot rot ("ratchet").

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MIGRATIONS = path.join(__dirname, '../prisma/migrations');
const SCHEMA = path.join(__dirname, '../prisma/schema.prisma');

// Tables without created_at, and what they have instead. Join/ledger rows carry a more specific timestamp,
// lookup/config tables have none because their rows are static or defined by their key.
const NO_CREATED_AT = {
  app_releases: 'published_at is the creation time',
  badges: 'static catalogue seeded by migration/seed',
  challenge_participants: 'joined_at is the creation time',
  display_name_history: 'changed_at is the creation time',
  game_settings: 'static tuning knobs; updated_at tracks changes',
  hex_ownership: 'claimed_at is the creation/claim time and changes on capture',
  notification_preferences: '1:1 extension of users; users.created_at applies',
  region_cells: 'pure join table',
  restricted_zone_hexes: 'pure join table',
  run_points: 'recorded_at is the device sample time; created_at would add 8 bytes to the largest table',
  season_scores: 'frozen snapshot; the season row dates it',
  seasons: 'starts_at / ends_at define the row lifetime',
  team_members: 'joined_at is the creation time',
  user_badges: 'awarded_at is the creation time',
  user_privacy_settings: '1:1 extension of users; users.created_at applies',
  user_stats: '1:1 derived cache of users; updated_at tracks changes',
};

// Mutable tables that should record their last change. users, user_stats and game_settings have it.
// The others are KNOWN GAPS: adding a column plus a touch trigger is a separate, reviewed migration
// (backlog item "updated_at on mutable tables" in docs/DATABASE.md). When one is added, move it to HAS_UPDATED_AT.
const HAS_UPDATED_AT = ['users', 'user_stats', 'game_settings'];
const KNOWN_UPDATED_AT_GAPS = {
  teams: 'name/colour edits are not timestamped',
  runs: 'status/title edits are not timestamped (status transitions are reconstructable from run_flags and run_hexes)',
  goals: 'archived_at covers the only lifecycle change',
  gear: 'retired_at covers the only lifecycle change',
  challenges: 'rows are immutable after creation in the current API',
};

// Columns whose values come from a closed vocabulary but are not a Postgres enum.
const OPEN_VOCABULARY = {
  'admin_actions.action': 'open vocabulary: new admin actions must not need a migration; non-blank CHECK only',
  'admin_actions.target_type': 'open vocabulary mirroring the audited table names',
  'restricted_zones.reason': 'free text shown to users, not a code',
};
const ENUM_LIKE_NAME = /^(status|kind|type|role|platform|provider|outcome|reason|metric|period|criteria|visibility|preferred_units|target_type|action)$/;

// Names that mean "this value always exists". A nullable column with one of these names is a design smell.
const MANDATORY_NAMES = new Set(['id', 'created_at', 'updated_at', 'user_id', 'run_id', 'owner_id', 'season_id', 'badge_id',
  'email', 'username', 'display_name', 'name', 'status', 'kind', 'type', 'role', 'token_hash', 'h3_index']);

/** Reads schema.prisma into { table, columns: { field: column }, indexes: [{ columns, map }] } records. */
function parsePrismaIndexes() {
  const source = fs.readFileSync(SCHEMA, 'utf8');
  const models = [];
  for (const match of source.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const body = match[2];
    const table = (body.match(/@@map\("([^"]+)"\)/) || [])[1];
    const fields = {};
    for (const line of body.split('\n')) {
      const field = line.match(/^\s+(\w+)\s+\S+/);
      if (!field || line.trim().startsWith('@@') || line.trim().startsWith('//')) continue;
      fields[field[1]] = (line.match(/@map\("([^"]+)"\)/) || [])[1] || field[1];
    }
    const indexes = [...body.matchAll(/@@index\(\[([^\]]+)\](?:,\s*map:\s*"([^"]+)")?[^)]*\)/g)].map((m) => ({
      columns: m[1].split(',').map((c) => c.trim().replace(/\(.*\)$/, '')).map((c) => fields[c]),
      map: m[2] || null,
    }));
    models.push({ model: match[1], table, fields, indexes });
  }
  return models;
}

module.exports = ({ pool }) => {
  const tables = async () => (await pool.query(`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY 1`)).rows.map((r) => r.table_name);
  const columns = async () => (await pool.query(`
    SELECT table_name AS "table", column_name AS "column", data_type AS type, udt_name AS udt, is_nullable = 'YES' AS nullable
    FROM information_schema.columns WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'`)).rows;

  test('QUALITY every foreign key is covered by an index whose leading columns are the FK columns', async () => {
    const { rows: fks } = await pool.query(`
      SELECT c.conrelid::regclass::text AS "table", c.conname,
             (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS cols
      FROM pg_constraint c WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace`);
    const { rows: indexes } = await pool.query(`
      SELECT i.indrelid::regclass::text AS "table",
             (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(i.indkey::int2[]) WITH ORDINALITY k(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum) AS cols
      FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid WHERE c.relnamespace = 'public'::regnamespace AND i.indpred IS NULL`);
    assert.ok(fks.length >= 40, `expected the full FK set, saw ${fks.length}`);
    const unindexed = fks.filter((fk) => !indexes.some((ix) => ix.table === fk.table && ix.cols
      && fk.cols.length <= ix.cols.length && fk.cols.every((col, n) => ix.cols[n] === col)));
    assert.deepEqual(unindexed.map((fk) => `${fk.table}.${fk.cols.join(',')} (${fk.conname})`), []);
  });

  test('QUALITY every table has created_at, or is a documented exemption that really lacks it', async () => {
    const cols = await columns();
    const withCreated = new Set(cols.filter((c) => c.column === 'created_at').map((c) => c.table));
    const missing = (await tables()).filter((t) => !withCreated.has(t));
    assert.deepEqual(missing.sort(), Object.keys(NO_CREATED_AT).sort(),
      'a table lost/gained created_at: update NO_CREATED_AT (with a reason) in db-quality-cases.js');
    for (const c of cols.filter((x) => x.column === 'created_at')) {
      assert.equal(c.type, 'timestamp with time zone', `${c.table}.created_at must be timestamptz`);
      assert.equal(c.nullable, false, `${c.table}.created_at must be NOT NULL`);
    }
  });

  test('QUALITY mutable tables have updated_at; the gaps are explicit and ratcheted', async () => {
    const cols = await columns();
    const hasUpdated = (t) => cols.some((c) => c.table === t && c.column === 'updated_at');
    for (const t of HAS_UPDATED_AT) assert.ok(hasUpdated(t), `${t} must have updated_at`);
    for (const [t, reason] of Object.entries(KNOWN_UPDATED_AT_GAPS)) {
      assert.equal(hasUpdated(t), false, `${t} now has updated_at: move it from KNOWN_UPDATED_AT_GAPS to HAS_UPDATED_AT (${reason})`);
    }
    for (const c of cols.filter((x) => x.column === 'updated_at')) {
      assert.equal(c.type, 'timestamp with time zone');
      assert.equal(c.nullable, false);
    }
  });

  test('QUALITY every enum-like column is a Postgres enum or has a CHECK that mentions it', async () => {
    const cols = await columns();
    const { rows: checks } = await pool.query(`
      SELECT conrelid::regclass::text AS "table", pg_get_constraintdef(oid) AS def
      FROM pg_constraint WHERE contype = 'c' AND connamespace = 'public'::regnamespace`);
    const { rows: enumTypes } = await pool.query(`SELECT typname FROM pg_type WHERE typtype = 'e' AND typnamespace = 'public'::regnamespace`);
    const enumNames = new Set(enumTypes.map((e) => e.typname));
    const unguarded = cols.filter((c) => ENUM_LIKE_NAME.test(c.column))
      .filter((c) => !enumNames.has(c.udt))
      .filter((c) => !OPEN_VOCABULARY[`${c.table}.${c.column}`])
      .filter((c) => !checks.some((k) => k.table === c.table && new RegExp(`\\b${c.column}\\b`).test(k.def)));
    assert.deepEqual(unguarded.map((c) => `${c.table}.${c.column}`), []);
    // Exemptions must still be real: the column exists and has no enum/CHECK that would make the entry stale.
    for (const key of Object.keys(OPEN_VOCABULARY)) {
      const [table, column] = key.split('.');
      const col = cols.find((c) => c.table === table && c.column === column);
      assert.ok(col, `${key} no longer exists: remove it from OPEN_VOCABULARY`);
      assert.ok(!enumNames.has(col.udt), `${key} is now an enum: remove it from OPEN_VOCABULARY`);
    }
  });

  test('QUALITY no column has a "this always exists" name and is nullable', async () => {
    const nullable = (await columns()).filter((c) => c.nullable && MANDATORY_NAMES.has(c.column));
    assert.deepEqual(nullable.map((c) => `${c.table}.${c.column}`), []);
  });

  test('QUALITY every @@index in schema.prisma exists in the database with the same columns', async () => {
    const { rows } = await pool.query(`
      SELECT c.relname AS "table", ic.relname AS name,
             (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(i.indkey::int2[]) WITH ORDINALITY k(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum) AS cols
      FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_class ic ON ic.oid = i.indexrelid
      WHERE c.relnamespace = 'public'::regnamespace`);
    const models = parsePrismaIndexes();
    assert.equal(models.length, (await tables()).length, 'every table must have a Prisma model');
    let checked = 0;
    for (const m of models) {
      for (const ix of m.indexes) {
        assert.ok(ix.columns.every(Boolean), `${m.model}: could not resolve index columns`);
        const found = rows.filter((r) => r.table === m.table && r.cols && r.cols.length === ix.columns.length && r.cols.every((c, n) => c === ix.columns[n]));
        assert.ok(found.length >= 1, `${m.table}(${ix.columns}) declared in schema.prisma but missing in the database`);
        if (ix.map) assert.ok(found.some((r) => r.name === ix.map), `${m.table}: index ${ix.map} missing`);
        checked += 1;
      }
    }
    assert.ok(checked >= 30, `parsed only ${checked} @@index entries`);
  });

  test('QUALITY every table has a COMMENT and every nullable column explains its NULL', async () => {
    const { rows: noTable } = await pool.query(`
      SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
        AND c.relname <> '_prisma_migrations' AND coalesce(obj_description(c.oid, 'pg_class'), '') = '' ORDER BY 1`);
    assert.deepEqual(noTable.map((r) => r.relname), []);
    const { rows: noColumn } = await pool.query(`
      SELECT c.relname || '.' || a.attname AS name FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname <> '_prisma_migrations'
        AND a.attnum > 0 AND NOT a.attisdropped AND NOT a.attnotnull
        AND coalesce(col_description(c.oid, a.attnum), '') = '' ORDER BY 1`);
    assert.deepEqual(noColumn.map((r) => r.name), []);
  });

  test('QUALITY schema_comments and schema_checks migrations are idempotent', async () => {
    const count = async () => Number((await pool.query(`SELECT count(*) AS n FROM pg_constraint WHERE connamespace = 'public'::regnamespace`)).rows[0].n);
    const before = await count();
    for (const dir of ['20261202000000_schema_comments', '20261202000100_schema_checks']) {
      await pool.query(fs.readFileSync(path.join(MIGRATIONS, dir, 'migration.sql'), 'utf8'));
    }
    assert.equal(await count(), before);
  });

  test('QUALITY a guarded CHECK is skipped, not failed, when existing rows violate it', async () => {
    const sql = fs.readFileSync(path.join(MIGRATIONS, '20261202000100_schema_checks', 'migration.sql'), 'utf8');
    const block = sql.match(/DO \$\$[\s\S]*?teams_color_hex_check[\s\S]*?\n\$\$;/)[0];
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('ALTER TABLE teams DROP CONSTRAINT teams_color_hex_check');
      await client.query(`INSERT INTO teams (name, color_hex, invite_code) VALUES ('legacy-lowercase', '#aabbcc', 'ABCDEF')`);
      await client.query(block); // must not throw
      const skipped = await client.query(`SELECT 1 FROM pg_constraint WHERE conname = 'teams_color_hex_check'`);
      assert.equal(skipped.rowCount, 0);
      await client.query(`DELETE FROM teams WHERE name = 'legacy-lowercase'`);
      await client.query(block);
      const added = await client.query(`SELECT 1 FROM pg_constraint WHERE conname = 'teams_color_hex_check'`);
      assert.equal(added.rowCount, 1);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  test('QUALITY the new CHECKs reject representative bad rows', async () => {
    const reject = async (sql, params, constraint) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await assert.rejects(client.query(sql, params), (error) => error.constraint === constraint);
      } finally { await client.query('ROLLBACK'); client.release(); }
    };
    await reject(`INSERT INTO teams (name, color_hex, invite_code) VALUES ('t', 'red', 'ABCDEF')`, [], 'teams_color_hex_check');
    await reject(`INSERT INTO teams (name, color_hex, invite_code) VALUES ('t', '#112233', 'abc')`, [], 'teams_invite_code_check');
    await reject(`INSERT INTO app_releases (version_code, version_name, apk_url, sha256) VALUES (1, '1.0.0', '/x.apk', 'nothex')`, [], 'app_releases_sha256_check');
    await reject(`INSERT INTO app_releases (version_code, version_name, apk_url, sha256) VALUES (0, '1.0.0', '/x.apk', repeat('a', 64))`, [], 'app_releases_version_code_check');
  });
};
