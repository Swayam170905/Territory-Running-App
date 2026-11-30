'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { user, run, rejectsSql } = require('./helpers');

// Migration A: social basics. Fixtures run in a transaction that is rolled back.
module.exports = function socialCases({ pool, legacy }) {
  async function fixture(task) {
    const db = await pool.connect();
    try { await db.query('BEGIN'); await task(db); } finally { await db.query('ROLLBACK'); db.release(); }
  }
  async function rejected(db, sql, values, code, constraint) {
    await db.query('SAVEPOINT expected');
    try { await rejectsSql(() => db.query(sql, values), code, constraint); }
    finally { await db.query('ROLLBACK TO SAVEPOINT expected'); await db.query('RELEASE SAVEPOINT expected'); }
  }

  test('SOCIAL-01 pre-existing follows stay ACCEPTED and pre-existing runs get safe defaults', async () => {
    const { follow, run: before } = legacy();
    const { rows: [edge] } = await pool.query('SELECT status FROM follows WHERE follower_id=$1 AND followee_id=$2', follow);
    assert.equal(edge.status, 'ACCEPTED');
    const { rows: [row] } = await pool.query('SELECT title,description,perceived_effort,hidden_from_feed,distance_m FROM runs WHERE id=$1', [before.id]);
    assert.deepEqual(row, { title: null, description: null, perceived_effort: null, hidden_from_feed: false, distance_m: before.distance_m });
  });

  test('SOCIAL-02 run metadata CHECKs: effort 1..10, title 1..80, description <= 500', () => fixture(async db => {
    const owner = await user(db), r = await run(db, owner.id);
    const set = (col, val) => db.query(`UPDATE runs SET ${col}=$2 WHERE id=$1`, [r.id, val]);
    await set('perceived_effort', 1); await set('perceived_effort', 10); await set('perceived_effort', null);
    for (const bad of [0, 11, -1]) { await rejected(db, 'UPDATE runs SET perceived_effort=$2 WHERE id=$1', [r.id, bad], '23514', 'runs_perceived_effort_check'); }
    await set('title', 'x'.repeat(80));
    await rejected(db, 'UPDATE runs SET title=$2 WHERE id=$1', [r.id, '   '], '23514', 'runs_title_length_check');
    await rejected(db, 'UPDATE runs SET title=$2 WHERE id=$1', [r.id, 'x'.repeat(81)], '22001');
    await set('description', 'd'.repeat(500));
    await rejected(db, 'UPDATE runs SET description=$2 WHERE id=$1', [r.id, 'd'.repeat(501)], '23514', 'runs_description_length_check');
  }));

  test('SOCIAL-03 kudos are unique per runner and run, and cascade with run or runner', () => fixture(async db => {
    const [a, b] = [await user(db), await user(db)], r = await run(db, a.id);
    await db.query('INSERT INTO run_kudos (run_id,user_id) VALUES ($1,$2)', [r.id, b.id]);
    await rejected(db, 'INSERT INTO run_kudos (run_id,user_id) VALUES ($1,$2)', [r.id, b.id], '23505');
    await rejected(db, 'INSERT INTO run_kudos (run_id,user_id) VALUES ($1,$2)', [randomUUID(), b.id], '23503');
    await db.query('DELETE FROM users WHERE id=$1', [b.id]);
    assert.equal((await db.query('SELECT 1 FROM run_kudos WHERE run_id=$1', [r.id])).rowCount, 0);
    await db.query('INSERT INTO run_kudos (run_id,user_id) VALUES ($1,$2)', [r.id, a.id]);
    await db.query('DELETE FROM runs WHERE id=$1', [r.id]);
    assert.equal((await db.query('SELECT 1 FROM run_kudos')).rowCount, 0);
  }));

  test('SOCIAL-04 comment body CHECK (1..500, not blank) and cascade with author or run', () => fixture(async db => {
    const [a, b] = [await user(db), await user(db)], r = await run(db, a.id);
    const add = body => db.query('INSERT INTO run_comments (run_id,user_id,body) VALUES ($1,$2,$3) RETURNING *', [r.id, b.id, body]);
    assert.equal((await add('x'.repeat(500))).rows[0].deleted_at, null);
    await rejected(db, 'INSERT INTO run_comments (run_id,user_id,body) VALUES ($1,$2,$3)', [r.id, b.id, '  \n '], '23514', 'run_comments_body_length_check');
    await rejected(db, 'INSERT INTO run_comments (run_id,user_id,body) VALUES ($1,$2,$3)', [r.id, b.id, ''], '23514', 'run_comments_body_length_check');
    await rejected(db, 'INSERT INTO run_comments (run_id,user_id,body) VALUES ($1,$2,$3)', [r.id, b.id, 'x'.repeat(501)], '22001');
    await db.query('DELETE FROM users WHERE id=$1', [b.id]);
    assert.equal((await db.query('SELECT 1 FROM run_comments')).rowCount, 0);
  }));

  test('SOCIAL-05 blocks reject self blocks and duplicates and cascade with either account', () => fixture(async db => {
    const [a, b] = [await user(db), await user(db)];
    await rejected(db, 'INSERT INTO user_blocks (blocker_id,blocked_id) VALUES ($1,$1)', [a.id], '23514', 'user_blocks_no_self_block_check');
    await db.query('INSERT INTO user_blocks (blocker_id,blocked_id) VALUES ($1,$2)', [a.id, b.id]);
    await rejected(db, 'INSERT INTO user_blocks (blocker_id,blocked_id) VALUES ($1,$2)', [a.id, b.id], '23505');
    await db.query('INSERT INTO user_blocks (blocker_id,blocked_id) VALUES ($1,$2)', [b.id, a.id]);
    await db.query('DELETE FROM users WHERE id=$1', [b.id]);
    assert.equal((await db.query('SELECT 1 FROM user_blocks')).rowCount, 0);
  }));

  test('SOCIAL-06 content reports: enums enforced, defaults OPEN, reporter SET NULL, target has no FK', () => fixture(async db => {
    const [a, b] = [await user(db), await user(db)];
    const add = (type, reason) => db.query('INSERT INTO content_reports (reporter_id,target_type,target_id,reason,note) VALUES ($1,$2,$3,$4,$5) RETURNING *', [a.id, type, b.id, reason, 'n']);
    const { rows: [rep] } = await add('USER', 'SPAM');
    assert.equal(rep.status, 'OPEN');
    await rejected(db, "INSERT INTO content_reports (reporter_id,target_type,target_id,reason) VALUES ($1,'USER',$2,'NOPE')", [a.id, b.id], '22P02');
    await rejected(db, "INSERT INTO content_reports (reporter_id,target_type,target_id,reason) VALUES ($1,'TEAM',$2,'SPAM')", [a.id, b.id], '22P02');
    await rejected(db, "INSERT INTO content_reports (reporter_id,target_type,target_id,reason,note) VALUES ($1,'USER',$2,'SPAM',$3)", [a.id, b.id, 'x'.repeat(301)], '22001');
    await add('COMMENT', 'OTHER'); // a comment id that no longer exists is still a valid report target
    await db.query('DELETE FROM users WHERE id=$1', [a.id]);
    const { rows } = await db.query('SELECT reporter_id FROM content_reports');
    assert.equal(rows.length, 2); assert.ok(rows.every(row => row.reporter_id === null));
  }));

  test('SOCIAL-07 follows.status accepts only ACCEPTED/PENDING; display-name search index exists', () => fixture(async db => {
    const [a, b] = [await user(db), await user(db)];
    await db.query("INSERT INTO follows (follower_id,followee_id,status) VALUES ($1,$2,'PENDING')", [a.id, b.id]);
    await rejected(db, "UPDATE follows SET status='DECLINED'", [], '22P02');
    const { rows } = await db.query("SELECT indexdef FROM pg_indexes WHERE indexname='users_display_name_lower_idx'");
    assert.match(rows[0].indexdef, /lower\(\(display_name\)::text\) text_pattern_ops/);
  }));

  // Migration B: notification preferences and the new NotificationType values.
  test('NOTIF-01 new notification types are usable and old notifications are untouched', () => fixture(async db => {
    const a = await user(db);
    await db.query("INSERT INTO notifications (user_id,type,title) VALUES ($1,'SYSTEM','old')", [a.id]);
    for (const t of ['KUDOS', 'COMMENT', 'FOLLOWER', 'FOLLOW_REQUEST', 'TEAM', 'CHALLENGE', 'GOAL'])
      await db.query('INSERT INTO notifications (user_id,type,title) VALUES ($1,$2,$3)', [a.id, t, 'x']);
    assert.equal((await db.query('SELECT 1 FROM notifications WHERE user_id=$1', [a.id])).rowCount, 8);
  }));

  test('NOTIF-02 notification_preferences defaults, CHECKs and cascade', () => fixture(async db => {
    const a = await user(db);
    await db.query('INSERT INTO notification_preferences (user_id) VALUES ($1)', [a.id]);
    const { rows: [p] } = await db.query('SELECT * FROM notification_preferences WHERE user_id=$1', [a.id]);
    assert.equal(p.push_enabled, true); assert.equal(p.utc_offset_min, 330);
    for (const k of ['hex_lost', 'kudos', 'comment', 'follower', 'team', 'challenge', 'goal', 'season']) assert.equal(p[k], true);
    assert.equal(p.quiet_start_min, null); assert.equal(p.quiet_end_min, null);
    const set = (sql) => db.query(`UPDATE notification_preferences SET ${sql}`);
    await set('quiet_start_min=1320, quiet_end_min=420');
    await rejected(db, 'UPDATE notification_preferences SET quiet_start_min=60, quiet_end_min=NULL', [], '23514');
    await rejected(db, 'UPDATE notification_preferences SET quiet_start_min=NULL, quiet_end_min=60', [], '23514');
    await rejected(db, 'UPDATE notification_preferences SET quiet_start_min=60, quiet_end_min=60', [], '23514');
    await rejected(db, 'UPDATE notification_preferences SET quiet_start_min=1440, quiet_end_min=60', [], '23514');
    await rejected(db, 'UPDATE notification_preferences SET quiet_start_min=-1, quiet_end_min=60', [], '23514');
    await rejected(db, 'UPDATE notification_preferences SET utc_offset_min=841', [], '23514');
    await rejected(db, 'INSERT INTO notification_preferences (user_id) VALUES ($1)', [a.id], '23505');
    await rejected(db, 'INSERT INTO notification_preferences (user_id) VALUES ($1)', [randomUUID()], '23503');
    await db.query('DELETE FROM users WHERE id=$1', [a.id]);
    assert.equal((await db.query('SELECT 1 FROM notification_preferences')).rowCount, 0);
  }));

  test('CHALLENGE-01 challenges: CHECKs, composite key, cascades, creator cleared and team deletion removes team challenges', () => fixture(async db => {
    const a = await user(db), b = await user(db);
    const ins = (title, extra = {}) => db.query(
      `INSERT INTO challenges (title,metric,target_value,starts_at,ends_at,team_id,created_by,description)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [title, extra.metric ?? 'DISTANCE', extra.target ?? 1000, extra.starts ?? '2026-12-01', extra.ends ?? '2026-12-08', extra.team ?? null, extra.by ?? null, extra.description ?? null]);
    const { rows: [c] } = await ins('Ok', { by: a.id });
    await rejected(db, 'INSERT INTO challenges (title,metric,target_value,starts_at,ends_at) VALUES ($1,$2,1,$3,$4)', ['', 'RUNS', '2026-12-01', '2026-12-02'], '23514', 'challenges_title_check');
    await rejected(db, 'INSERT INTO challenges (title,metric,target_value,starts_at,ends_at) VALUES ($1,$2,1,$3,$4)', ['x'.repeat(81), 'RUNS', '2026-12-01', '2026-12-02'], '22001');
    await rejected(db, 'INSERT INTO challenges (title,metric,target_value,starts_at,ends_at) VALUES ($1,$2,0,$3,$4)', ['t', 'RUNS', '2026-12-01', '2026-12-02'], '23514', 'challenges_target_value_check');
    await rejected(db, 'INSERT INTO challenges (title,metric,target_value,starts_at,ends_at) VALUES ($1,$2,1,$3,$3)', ['t', 'RUNS', '2026-12-01'], '23514', 'challenges_window_check');
    await rejected(db, 'INSERT INTO challenges (title,metric,target_value,starts_at,ends_at) VALUES ($1,$2,1,$3,$4)', ['t', 'BOGUS', '2026-12-01', '2026-12-02'], '22P02');
    await rejected(db, 'INSERT INTO challenges (title,metric,target_value,starts_at,ends_at,description) VALUES ($1,$2,1,$3,$4,$5)', ['t', 'RUNS', '2026-12-01', '2026-12-02', 'd'.repeat(501)], '22001');
    await rejected(db, 'INSERT INTO challenges (title,metric,target_value,starts_at,ends_at,team_id) VALUES ($1,$2,1,$3,$4,$5)', ['t', 'RUNS', '2026-12-01', '2026-12-02', randomUUID()], '23503');
    await db.query('INSERT INTO challenge_participants (challenge_id,user_id) VALUES ($1,$2)', [c.id, b.id]);
    await rejected(db, 'INSERT INTO challenge_participants (challenge_id,user_id) VALUES ($1,$2)', [c.id, b.id], '23505');
    await rejected(db, 'INSERT INTO challenge_participants (challenge_id,user_id) VALUES ($1,$2)', [randomUUID(), b.id], '23503');
    await db.query('DELETE FROM users WHERE id=$1', [a.id]);
    assert.equal((await db.query('SELECT created_by FROM challenges WHERE id=$1', [c.id])).rows[0].created_by, null, 'creator deletion keeps the challenge');
    await db.query('DELETE FROM users WHERE id=$1', [b.id]);
    assert.equal((await db.query('SELECT 1 FROM challenge_participants')).rowCount, 0, 'participations cascade with the account');
    await db.query('DELETE FROM challenges WHERE id=$1', [c.id]);
  }));
};
