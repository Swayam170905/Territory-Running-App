'use strict';

/**
 * Runs EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) on the API's hot queries against a seeded, disposable
 * database and writes docs/EXPLAIN.md.
 *
 *   cd server && node scripts/explain-hot-queries.js            # rebuild scratch DB, seed, explain, write docs/EXPLAIN.md
 *   cd server && node scripts/explain-hot-queries.js --keep     # keep the scratch database afterwards
 *   cd server && node scripts/explain-hot-queries.js --no-docs  # print instead of writing docs/EXPLAIN.md
 *
 * Safety: it only ever touches the database `territory_explain_test`, created on the same server as
 * DATABASE_URL_TEST. It never connects to DATABASE_URL, DIRECT_URL or a production database.
 * Scale knobs (environment): EXPLAIN_USERS (default 2000), EXPLAIN_RUNS_PER_USER (15), EXPLAIN_HEX_RING (183 ≈ 101k cells).
 */

require('dotenv').config({ path: require('node:path').resolve(__dirname, '../.env') });
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const h3 = require('h3-js');
const { runPrisma } = require('../db-tests/helpers');

const SCRATCH_DB = 'territory_explain_test';
const USERS = Number(process.env.EXPLAIN_USERS || 2000);
const RUNS_PER_USER = Number(process.env.EXPLAIN_RUNS_PER_USER || 15);
const HEX_RING = Number(process.env.EXPLAIN_HEX_RING || 183);
const DOCS_PATH = path.resolve(__dirname, '../../docs/EXPLAIN.md');
const args = new Set(process.argv.slice(2));

function scratchUrls() {
  if (!process.env.DATABASE_URL_TEST) throw new Error('Set DATABASE_URL_TEST (its server is used for the scratch database).');
  const admin = new URL(process.env.DATABASE_URL_TEST);
  const target = new URL(process.env.DATABASE_URL_TEST);
  admin.pathname = '/postgres';
  target.pathname = `/${SCRATCH_DB}`;
  for (const url of [admin, target]) url.searchParams.delete('schema');
  if (!/^[a-z_]+_test$/.test(SCRATCH_DB)) throw new Error('Scratch database name must end in _test.');
  return { admin: admin.toString(), target: target.toString() };
}

async function recreateDatabase(adminUrl) {
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${SCRATCH_DB}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${SCRATCH_DB}"`);
  } finally { await admin.end(); }
}

async function dropDatabase(adminUrl) {
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  try { await admin.query(`DROP DATABASE IF EXISTS "${SCRATCH_DB}" WITH (FORCE)`); } finally { await admin.end(); }
}

/** Synthetic but constraint-valid data. Every statement is set-based so 100k+ rows load in seconds. */
async function seed(db) {
  const t0 = Date.now();
  await db.query(`
    INSERT INTO users (id, username, email, password_hash, display_name, updated_at)
    SELECT gen_random_uuid(), 'u_' || lpad(to_hex(n), 28, '0'), 'runner' || n || '@explain.example', 'x',
           'Runner ' || n, now()
    FROM generate_series(1, $1) n`, [USERS]);
  await db.query(`
    INSERT INTO user_privacy_settings (user_id, profile_visibility, appear_on_leaderboards, hide_route)
    SELECT id, CASE WHEN random() < 0.7 THEN 'PUBLIC'::"ProfileVisibility" ELSE 'FOLLOWERS'::"ProfileVisibility" END,
           random() < 0.8, false FROM users`);
  await db.query(`
    INSERT INTO runs (id, user_id, client_run_id, started_at, ended_at, distance_m, duration_s, status, app_version, run_signals)
    SELECT gen_random_uuid(), u.id, gen_random_uuid(), s.at, s.at + interval '40 minutes',
           (2000 + random() * 12000)::int, 2400, 'VALID', '1.0.1', '{"summary":{"routeSegments":[]}}'::jsonb
    FROM users u CROSS JOIN generate_series(1, $1) g
    CROSS JOIN LATERAL (SELECT now() - (random() * interval '120 days') + g * interval '0 seconds' AS at) s`, [RUNS_PER_USER]);
  await db.query(`
    INSERT INTO follows (follower_id, followee_id, status)
    SELECT a.id, b.id, 'ACCEPTED'
    FROM (SELECT id, row_number() OVER () rn FROM users) a
    JOIN (SELECT id, row_number() OVER () rn FROM users) b
      ON b.rn <> a.rn AND (b.rn - a.rn + $1) % $1 BETWEEN 1 AND 40`, [USERS]);
  await db.query(`
    INSERT INTO run_kudos (run_id, user_id)
    SELECT r.id, u.id FROM (SELECT id FROM runs ORDER BY random() LIMIT 20000) r
    CROSS JOIN LATERAL (SELECT id FROM users ORDER BY random() LIMIT 2) u ON CONFLICT DO NOTHING`);
  await db.query(`
    INSERT INTO user_blocks (blocker_id, blocked_id)
    SELECT a.id, b.id FROM users a, LATERAL (SELECT id FROM users WHERE id <> a.id ORDER BY random() LIMIT 1) b
    WHERE random() < 0.05 ON CONFLICT DO NOTHING`);

  // Real res-11 H3 cells around a point (downtown Mumbai), so bbox ranges behave like production.
  const origin = h3.latLngToCell(19.076, 72.8777, 11);
  const cells = h3.gridDisk(origin, HEX_RING).map((c) => BigInt('0x' + c).toString());
  const CHUNK = 20000;
  for (let i = 0; i < cells.length; i += CHUNK) {
    await db.query(`
      INSERT INTO hex_ownership (h3_index, owner_id, run_id, claimed_at, cooldown_until)
      SELECT c::bigint, r.user_id, r.id, now() - interval '1 day', now() + interval '1 hour'
      FROM unnest($1::text[]) WITH ORDINALITY AS t(c, ord)
      JOIN (SELECT id, user_id, row_number() OVER (ORDER BY id) AS rn FROM runs) r
        ON r.rn = 1 + (ord * 7919) % (SELECT count(*) FROM runs)`, [cells.slice(i, i + CHUNK)]);
  }
  // One "whale" who owns 20,000 cells: the worst realistic case for "my territory" paging.
  await db.query(`
    UPDATE hex_ownership h SET owner_id = w.user_id, run_id = w.id
    FROM (SELECT id, user_id FROM runs ORDER BY id LIMIT 1) w
    WHERE h.h3_index IN (SELECT h3_index FROM hex_ownership ORDER BY h3_index LIMIT 20000)`);
  await db.query(`
    INSERT INTO run_hexes (run_id, h3_index, outcome)
    SELECT h.run_id, h.h3_index, 'CAPTURED' FROM hex_ownership h ORDER BY random() LIMIT 150000`);
  await db.query('ANALYZE');
  return { seconds: ((Date.now() - t0) / 1000).toFixed(1), cells: cells.length, origin };
}

async function counts(db) {
  const names = ['users', 'runs', 'follows', 'run_kudos', 'user_blocks', 'hex_ownership', 'run_hexes'];
  const out = {};
  for (const n of names) out[n] = Number((await db.query(`SELECT count(*) AS c FROM ${n}`)).rows[0].c);
  return out;
}

// Parameters are inlined as literals by `lit` because EXPLAIN of a prepared statement would hide the
// generic-vs-custom plan difference; production Prisma uses protocol-level parameters but Postgres
// plans them with the same statistics for these shapes.
function buildQueries(ctx) {
  const { viewerId, ownerId, runnerId, box } = ctx;
  const blocked = (col) => `EXISTS(SELECT 1 FROM user_blocks bl WHERE (bl.blocker_id='${viewerId}'::uuid AND bl.blocked_id=${col}) OR (bl.blocker_id=${col} AND bl.blocked_id='${viewerId}'::uuid))`;
  const ranges = ctx.ranges.map((r) => `(h.h3_index BETWEEN ${r.min}::bigint AND ${r.max}::bigint)`).join(' OR ');
  return [
    {
      id: 'profile-lookup', title: 'User profile lookup (every authenticated request: lock the account row, then check the session)',
      source: 'src/auth/session-core.js lockUser + src/profile/common.js currentAccount',
      sql: [`SELECT id FROM users WHERE id = '${runnerId}'::uuid FOR UPDATE`,
        `SELECT u.*, p.profile_visibility, p.appear_on_leaderboards FROM users u LEFT JOIN user_privacy_settings p ON p.user_id = u.id WHERE u.id = '${runnerId}'::uuid`,
        `SELECT id FROM auth_tokens WHERE user_id = '${runnerId}'::uuid AND family_id = '${ctx.familyId}'::uuid AND kind = 'REFRESH' AND used_at IS NULL AND revoked_at IS NULL AND expires_at > clock_timestamp() LIMIT 1`],
      rollback: true,
    },
    {
      id: 'feed', title: 'Following feed (first page)', source: 'src/community/service.js feed',
      sql: [`SELECT r.id::text AS run_id, r.started_at, r.distance_m, r.duration_s, r.title, u.id::text AS id, u.display_name,
        (SELECT count(*)::int FROM run_hexes x WHERE x.run_id=r.id AND x.outcome IN ('CAPTURED','REFRESHED')) AS cells,
        (SELECT count(*)::int FROM run_kudos k WHERE k.run_id=r.id AND NOT ${blocked('k.user_id')}) AS kudos_count,
        (SELECT count(*)::int FROM run_comments c WHERE c.run_id=r.id AND c.deleted_at IS NULL AND NOT ${blocked('c.user_id')}) AS comment_count
      FROM follows f JOIN users u ON u.id=f.followee_id JOIN user_privacy_settings p ON p.user_id=u.id
      JOIN runs r ON r.user_id=u.id
      WHERE f.follower_id='${viewerId}'::uuid AND f.status='ACCEPTED' AND r.status='VALID' AND r.deleted_at IS NULL AND r.ended_at IS NOT NULL AND NOT r.hidden_from_feed
        AND u.deletion_at IS NULL AND u.suspended_at IS NULL AND p.profile_visibility IN ('PUBLIC','FOLLOWERS') AND NOT ${blocked('u.id')}
      ORDER BY r.started_at DESC, r.id DESC LIMIT 21`],
    },
    {
      id: 'leaderboard-hexes', title: 'Leaderboard, metric = hexes held (all-time; first page + total)', source: 'src/community/service.js ranked / valueSql',
      sql: [`WITH v AS (SELECT owner_id AS user_id, count(*)::bigint AS value FROM hex_ownership GROUP BY owner_id),
      board AS (SELECT u.id, u.display_name, v.value, RANK() OVER (ORDER BY v.value DESC) AS rank
        FROM v JOIN users u ON u.id=v.user_id JOIN user_privacy_settings p ON p.user_id=u.id
        WHERE p.appear_on_leaderboards AND u.deletion_at IS NULL AND u.suspended_at IS NULL AND v.value>0)
      SELECT *, (SELECT count(*) FROM board)::int AS total FROM board ORDER BY value DESC, id ASC LIMIT 20 OFFSET 0`],
    },
    {
      id: 'leaderboard-distance-week', title: 'Leaderboard, metric = distance, period = week', source: 'src/community/service.js ranked / valueSql',
      sql: [`WITH v AS (SELECT user_id, COALESCE(sum(distance_m),0)::bigint AS value FROM runs WHERE status='VALID' AND deleted_at IS NULL AND started_at >= now() - interval '7 days' GROUP BY user_id),
      board AS (SELECT u.id, u.display_name, v.value, RANK() OVER (ORDER BY v.value DESC) AS rank
        FROM v JOIN users u ON u.id=v.user_id JOIN user_privacy_settings p ON p.user_id=u.id
        WHERE p.appear_on_leaderboards AND u.deletion_at IS NULL AND u.suspended_at IS NULL AND v.value>0)
      SELECT *, (SELECT count(*) FROM board)::int AS total FROM board ORDER BY value DESC, id ASC LIMIT 20 OFFSET 0`],
    },
    {
      id: 'hex-bbox', title: 'Hex ownership in a map viewport (bounding box → res-7 parent index ranges)', source: 'src/territory/service.js map + src/territory/bbox.js',
      sql: [`SELECT h.h3_index::text AS h3, h.owner_id::text AS owner_id, h.claimed_at, h.cooldown_until, u.display_name, p.profile_visibility, p.home_hex::text AS home_hex, p.hide_radius_m
      FROM hex_ownership h JOIN users u ON u.id=h.owner_id LEFT JOIN user_privacy_settings p ON p.user_id=h.owner_id
      WHERE ${ranges} ORDER BY h.h3_index LIMIT 6000`],
    },
    {
      id: 'territory-count', title: 'Territory of one user: total count', source: 'src/territory/service.js mine',
      sql: [`SELECT count(*) FROM hex_ownership WHERE owner_id = '${ownerId}'::uuid`],
    },
    {
      id: 'territory-page', title: 'Territory of one user: first page (ordered by h3_index desc)', source: 'src/territory/service.js mine',
      sql: [`SELECT * FROM hex_ownership WHERE owner_id = '${ownerId}'::uuid ORDER BY h3_index DESC LIMIT 51`],
    },
    {
      id: 'run-history', title: 'Run history list (first page)', source: 'src/runs/service.js list',
      sql: [`SELECT id, client_run_id, started_at, ended_at, distance_m, duration_s, status, mock_gps, created_at, title, description, perceived_effort, hidden_from_feed, gear_id
      FROM runs WHERE user_id='${runnerId}'::uuid AND deleted_at IS NULL ORDER BY started_at DESC, id DESC LIMIT 21`],
    },
    {
      id: 'run-history-cursor', title: 'Run history list (second page, keyset cursor)', source: 'src/runs/service.js list',
      sql: [`SELECT id, started_at, distance_m FROM runs WHERE user_id='${runnerId}'::uuid AND deleted_at IS NULL
      AND (started_at < now() - interval '30 days' OR (started_at = now() - interval '30 days' AND id < gen_random_uuid()))
      ORDER BY started_at DESC, id DESC LIMIT 21`],
    },
  ];
}

function readPlan(planText) {
  const indexes = [...new Set([...planText.matchAll(/(?:Index(?: Only)? Scan(?: Backward)? using|Bitmap Index Scan on) (\S+)/g)].map((m) => m[1]))];
  const seq = [...new Set([...planText.matchAll(/Seq Scan on (\S+)/g)].map((m) => m[1]))];
  const exec = Number((planText.match(/Execution Time: ([\d.]+) ms/) || [])[1]);
  return { indexes, seq, exec };
}

function sentence(plan, rows) {
  const via = plan.indexes.length ? `uses ${plan.indexes.map((i) => `\`${i}\``).join(', ')}` : 'uses no index';
  const seq = plan.seq.length ? `; sequential scan on ${plan.seq.map((s) => `\`${s}\``).join(', ')}` : '';
  return `${via}${seq}, ${plan.exec} ms on ${rows}.`;
}

async function main() {
  const urls = scratchUrls();
  console.log(`Recreating scratch database ${SCRATCH_DB} ...`);
  await recreateDatabase(urls.admin);
  runPrisma(['migrate', 'deploy'], urls.target);
  const db = new Client({ connectionString: urls.target });
  await db.connect();
  try {
    const info = await seed(db);
    const size = await counts(db);
    console.log('Seeded', size, `in ${info.seconds}s`);
    const version = (await db.query('SHOW server_version')).rows[0].server_version;

    const pick = async (sql) => (await db.query(sql)).rows[0];
    const viewer = await pick(`SELECT follower_id AS id FROM follows GROUP BY follower_id ORDER BY count(*) DESC LIMIT 1`);
    const owner = await pick(`SELECT owner_id AS id FROM hex_ownership GROUP BY owner_id ORDER BY count(*) DESC LIMIT 1`);
    const runner = await pick(`SELECT user_id AS id FROM runs GROUP BY user_id ORDER BY count(*) DESC LIMIT 1`);
    // A refresh-token family for the profile-lookup session check.
    const family = (await pick(`SELECT gen_random_uuid() AS id`)).id;
    await db.query(`INSERT INTO auth_tokens (user_id, kind, token_hash, expires_at, family_id)
      SELECT '${runner.id}', 'REFRESH', md5(random()::text) || md5(random()::text), now() + interval '30 days', '${family}'`);
    await db.query(`INSERT INTO auth_tokens (user_id, kind, token_hash, expires_at, family_id)
      SELECT id, 'REFRESH', md5(random()::text) || md5(random()::text), now() + interval '30 days', gen_random_uuid() FROM users`);
    await db.query('ANALYZE auth_tokens');

    // Viewport: ~2 km x 2 km around the origin.
    const [lat, lng] = h3.cellToLatLng(info.origin);
    const { coveringRanges } = require('../src/territory/bbox');
    const box = { minLat: lat - 0.01, maxLat: lat + 0.01, minLng: lng - 0.01, maxLng: lng + 0.01 };
    const ranges = coveringRanges(box).map((r) => ({ min: r.min.toString(), max: r.max.toString() }));

    const queries = buildQueries({ viewerId: viewer.id, ownerId: owner.id, runnerId: runner.id, familyId: family, box, ranges });
    const md = [];
    md.push('# EXPLAIN ANALYZE of the hot queries', '',
      '> Generated by `server/scripts/explain-hot-queries.js` — do not edit by hand. Re-run the script after a schema or query change.', '',
      `- PostgreSQL ${version}, scratch database \`${SCRATCH_DB}\` (disposable, rebuilt from the migrations on every run).`,
      `- Seed: ${Object.entries(size).map(([k, v]) => `${k} ${v.toLocaleString('en')}`).join(', ')}.`,
      `- Plans are from one run on a laptop: absolute times vary by machine; the *shape* (index vs sequential scan) is what to read.`,
      '- Parameters are inlined as literals; the viewport query uses the real `coveringRanges()` output for a ~2 km box.', '',
      '| # | Query | Read |', '|---|---|---|');
    const sections = [];
    let n = 0;
    for (const q of queries) {
      n += 1;
      const plans = [];
      for (const statement of q.sql) {
        await db.query('BEGIN');
        const rows = (await db.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${statement}`)).rows.map((r) => r['QUERY PLAN']);
        await db.query('ROLLBACK');
        plans.push({ statement: statement.trim().replace(/\n\s+/g, '\n'), text: rows.join('\n'), read: readPlan(rows.join('\n')) });
      }
      const worst = plans.reduce((a, b) => (b.read.exec > a.read.exec ? b : a));
      const allIdx = [...new Set(plans.flatMap((p) => p.read.indexes))];
      const allSeq = [...new Set(plans.flatMap((p) => p.read.seq))];
      const total = plans.reduce((s, p) => s + p.read.exec, 0).toFixed(3);
      const rowsNote = q.id.startsWith('territory') || q.id === 'hex-bbox' || q.id.startsWith('leaderboard-hexes')
        ? `${size.hex_ownership.toLocaleString('en')} hex_ownership rows` : q.id.includes('leaderboard') ? `${size.runs.toLocaleString('en')} runs` : q.id === 'feed' || q.id.startsWith('run-history') ? `${size.runs.toLocaleString('en')} runs` : `${size.users.toLocaleString('en')} users`;
      const read = sentence({ indexes: allIdx, seq: allSeq, exec: total }, rowsNote);
      md.push(`| ${n} | [${q.title}](#q${n}) | ${read} |`);
      sections.push({ n, q, plans, read });
      console.log(`${q.id}: ${read}`);
      void worst;
    }
    md.push('');
    for (const s of sections) {
      md.push(`## <a id="q${s.n}"></a>${s.n}. ${s.q.title}`, '', `Source: \`${s.q.source}\``, '', `**Read:** ${s.read}`, '');
      for (const p of s.plans) md.push('```sql', p.statement, '```', '', '```text', p.text, '```', '');
    }
    const out = md.join('\n');
    if (args.has('--no-docs')) console.log(out); else { fs.writeFileSync(DOCS_PATH, out); console.log(`Wrote ${DOCS_PATH}`); }
  } finally {
    await db.end();
    if (!args.has('--keep')) await dropDatabase(urls.admin);
  }
}

main().catch((error) => { console.error(error.message); process.exit(1); });
