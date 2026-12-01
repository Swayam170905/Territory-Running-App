'use strict';

// Curriculum items 6 and 7: inputs that were not validated, and lists that used to truncate silently.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../src/app');

const DAY_MS = 86400000;

module.exports = function paginationCases({ prisma, config }) {
  const app = createApp({ prisma, config: { ...config, rateLimitMax: 10000, featureReadLimit: 10000 }, logger: () => {} });
  async function runner() {
    const response = await request(app).post('/api/auth/register')
      .send({ email: `${randomUUID()}@example.test`, password: 'Cedar!HillTrail2026', displayName: 'Page Runner' });
    assert.equal(response.status, 201);
    return { Authorization: `Bearer ${response.body.accessToken}` };
  }
  /** Follows nextCursor until it is null and returns every item, failing on a repeated id. */
  async function collect(path, key, headers, limit) {
    const seen = [];
    let cursor = null;
    for (let page = 0; page < 1000; page += 1) {
      const query = { limit, ...(cursor ? { cursor } : {}) };
      const response = await request(app).get(path).query(query).set(headers);
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.ok(response.body[key].length <= limit);
      seen.push(...response.body[key]);
      cursor = response.body.nextCursor;
      if (!cursor) break;
    }
    assert.equal(new Set(seen.map((item) => item.id)).size, seen.length, 'no item appears twice');
    return seen;
  }

  test('PAGE-01 the season archive pages by cursor in (endsAt DESC, id) order without gaps or repeats', async () => {
    const headers = await runner();
    const base = Date.UTC(2001, 0, 1);
    const mine = [];
    for (let i = 0; i < 3; i += 1) {
      // Two seasons share an end time so the id tiebreaker is exercised.
      const endsAt = new Date(base + (i === 2 ? 1 : i) * DAY_MS);
      mine.push(await prisma.season.create({ data: { name: `Archive ${randomUUID().slice(0, 8)}`, startsAt: new Date(endsAt - DAY_MS), endsAt, status: 'ENDED' } }));
    }
    const all = await collect('/api/me/seasons', 'seasons', headers, 2);
    assert.equal(all.length, await prisma.season.count({ where: { status: 'ENDED' } }));
    const sorted = [...all].sort((a, b) => (+new Date(b.endsAt) - +new Date(a.endsAt)) || a.id.localeCompare(b.id));
    assert.deepEqual(all.map((s) => s.id), sorted.map((s) => s.id));
    for (const season of mine) assert.ok(all.some((s) => s.id === season.id));
    const bad = await request(app).get('/api/me/seasons').query({ cursor: 'not-a-cursor' }).set(headers);
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error.code, 'INVALID_CURSOR');
    const extra = await request(app).get('/api/me/seasons').query({ page: 2 }).set(headers);
    assert.equal(extra.status, 400);
  });

  test('PAGE-02 the challenge list pages by cursor and keeps the default response shape', async () => {
    const headers = await runner();
    const startsAt = new Date(Date.now() + 30 * DAY_MS);
    const created = [];
    for (let i = 0; i < 3; i += 1) {
      created.push(await prisma.challenge.create({ data: { title: `Paged ${randomUUID().slice(0, 8)}`, metric: 'DISTANCE', targetValue: 5000,
        startsAt, endsAt: new Date(+startsAt + 7 * DAY_MS) } }));
    }
    const first = await request(app).get('/api/challenges').set(headers);
    assert.equal(first.status, 200);
    assert.deepEqual(Object.keys(first.body).sort(), ['challenges', 'nextCursor']);
    const all = await collect('/api/challenges', 'challenges', headers, 2);
    for (const challenge of created) assert.ok(all.some((c) => c.id === challenge.id), 'every challenge is reachable');
    const past = await request(app).get('/api/challenges').query({ status: 'past', limit: 1 }).set(headers);
    assert.equal(past.status, 200);
    assert.equal(past.body.nextCursor, null);
  });

  test('ITEM-6 sub-resource writes refuse a body and reads refuse unknown query parameters', async () => {
    const headers = await runner();
    const other = await request(app).post('/api/auth/register')
      .send({ email: `${randomUUID()}@example.test`, password: 'Cedar!HillTrail2026', displayName: 'Other Runner' });
    const otherId = other.body.user.id;
    const writes = [['put', `/api/users/${otherId}/follow`], ['delete', `/api/users/${otherId}/follow`], ['put', `/api/users/${otherId}/block`],
      ['delete', `/api/users/${otherId}/block`], ['put', `/api/runs/${randomUUID()}/kudos`], ['delete', `/api/runs/${randomUUID()}/kudos`],
      ['delete', `/api/runs/${randomUUID()}/comments/${randomUUID()}`], ['delete', `/api/teams/me/members/${otherId}`]];
    for (const [method, url] of writes) {
      const response = await request(app)[method](url).set(headers).send({ unexpected: true });
      assert.equal(response.status, 400, `${method} ${url}`);
      assert.equal(response.body.error.code, 'INVALID_INPUT');
    }
    // Without a body the same requests pass validation (the mobile app sends none).
    assert.equal((await request(app).put(`/api/users/${otherId}/block`).set(headers)).status, 200);
    for (const url of [`/api/runs/${randomUUID()}/claim`, `/api/me/stats/run-records/${randomUUID()}`]) {
      const response = await request(app).get(url).query({ extra: 1 }).set(headers);
      assert.equal(response.status, 400, url);
    }
  });
};
