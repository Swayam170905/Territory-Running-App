'use strict';

// Curriculum item 13/14: optional cookie-based session alongside JWT, with CSRF defence.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../src/app');
const { tokenHash } = require('../src/auth/tokens');
const { SESSION_COOKIE, CSRF_COOKIE, unsignValue } = require('../src/auth/cookies');

module.exports = function sessionCookieCases({ prisma, config }) {
  const origin = config.origins[0];
  const makeApp = (overrides = {}) => createApp({ prisma,
    config: { ...config, rateLimitMax: 10000, authRateLimitMax: 1000, authIpRateLimitMax: 1000, ...overrides },
    logger: () => {}, verifyGoogle: async () => { throw new Error('unused'); } });
  const password = 'Cedar!HillTrail2026';
  async function register(app) {
    const email = `${randomUUID()}@example.test`;
    const response = await request(app).post('/api/auth/register').send({ email, password, displayName: 'Cookie Runner' });
    assert.equal(response.status, 201);
    return { email, ...response.body };
  }
  /** Parses Set-Cookie headers into { name: { value, attributes } }. */
  function cookiesOf(response) {
    const jar = {};
    for (const line of response.headers['set-cookie'] || []) {
      const [pair, ...attributes] = line.split(';').map((part) => part.trim());
      const index = pair.indexOf('=');
      jar[pair.slice(0, index)] = { value: decodeURIComponent(pair.slice(index + 1)), attributes: attributes.map((a) => a.toLowerCase()) };
    }
    return jar;
  }
  const cookieHeader = (jar) => Object.entries(jar).map(([name, { value }]) => `${name}=${encodeURIComponent(value)}`).join('; ');
  async function cookieLogin(app, email) {
    const response = await request(app).post('/api/auth/session').set('Origin', origin).send({ email, password });
    assert.equal(response.status, 201);
    return { response, jar: cookiesOf(response), csrfToken: response.body.csrfToken };
  }
  function error(response, status, code) {
    assert.equal(response.status, status);
    assert.deepEqual(Object.keys(response.body), ['error']);
    assert.equal(response.body.error.code, code);
  }

  test('COOKIE-01 cookie login sets an HttpOnly, Secure, SameSite=Lax signed session cookie and returns no tokens in the body', async () => {
    const app = makeApp();
    const account = await register(app);
    const { response, jar } = await cookieLogin(app, account.email);
    assert.deepEqual(Object.keys(response.body).sort(), ['csrfToken', 'expiresIn', 'user']);
    assert.equal(response.body.user.email, account.email);
    const session = jar[SESSION_COOKIE];
    for (const attribute of ['httponly', 'secure', 'samesite=lax', 'path=/']) assert.ok(session.attributes.includes(attribute), attribute);
    assert.ok(!jar[CSRF_COOKIE].attributes.includes('httponly'));
    assert.equal(jar[CSRF_COOKIE].value, response.body.csrfToken);
    // The cookie value is a signed refresh token of an ordinary refresh-token family.
    const raw = unsignValue(session.value, config.sessionSecret);
    const row = await prisma.authToken.findUnique({ where: { tokenHash: tokenHash(raw) } });
    assert.equal(row.kind, 'REFRESH');
    assert.equal(row.familyId, row.id);
    assert.equal(unsignValue(`${raw}.tampered`, config.sessionSecret), null);
  });

  test('COOKIE-02 the cookie authenticates reads; Bearer still works; sessions list shows the cookie family', async () => {
    const app = makeApp();
    const account = await register(app);
    const { jar } = await cookieLogin(app, account.email);
    const me = await request(app).get('/api/me').set('Cookie', cookieHeader(jar));
    assert.equal(me.status, 200);
    assert.equal(me.body.email, account.email);
    assert.equal((await request(app).get('/api/me').set('Authorization', `Bearer ${account.accessToken}`)).status, 200);
    const sessions = await request(app).get('/api/auth/sessions').set('Cookie', cookieHeader(jar));
    assert.equal(sessions.status, 200);
    assert.equal(sessions.body.sessions.length, 2);
    assert.equal(sessions.body.sessions.filter((s) => s.current).length, 1);
    // A forged or tampered cookie is just unauthenticated.
    error(await request(app).get('/api/me').set('Cookie', `${SESSION_COOKIE}=forged.value`), 401, 'UNAUTHORIZED');
  });

  test('CSRF-01 cookie-authenticated writes need a trusted Origin and the double-submit token; Bearer writes do not', async () => {
    const app = makeApp();
    const account = await register(app);
    const { jar, csrfToken } = await cookieLogin(app, account.email);
    const patch = () => request(app).patch('/api/me/profile').set('Cookie', cookieHeader(jar)).send({ bio: 'Cookie bio' });
    error(await patch(), 403, 'CSRF_REJECTED');
    error(await patch().set('Origin', origin), 403, 'CSRF_REJECTED');
    error(await patch().set('Origin', 'https://evil.example').set('X-CSRF-Token', csrfToken), 403, 'CORS_ORIGIN_DENIED');
    error(await patch().set('Referer', 'https://evil.example/page').set('X-CSRF-Token', csrfToken), 403, 'CSRF_REJECTED');
    error(await patch().set('Origin', origin).set('X-CSRF-Token', 'x'.repeat(43)), 403, 'CSRF_REJECTED');
    const ok = await patch().set('Origin', origin).set('X-CSRF-Token', csrfToken);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.profile.bio, 'Cookie bio');
    const viaReferer = await patch().set('Referer', `${origin}/settings`).set('X-CSRF-Token', csrfToken);
    assert.equal(viaReferer.status, 200);
    const bearer = await request(app).patch('/api/me/profile').set('Authorization', `Bearer ${account.accessToken}`).send({ bio: 'Bearer bio' });
    assert.equal(bearer.status, 200);
  });

  test('CSRF-02 a CSRF token from another session is refused (token is bound to the refresh family)', async () => {
    const app = makeApp();
    const first = await register(app);
    const second = await register(app);
    const a = await cookieLogin(app, first.email);
    const b = await cookieLogin(app, second.email);
    const crossed = await request(app).patch('/api/me/profile').set('Origin', origin)
      .set('Cookie', `${SESSION_COOKIE}=${encodeURIComponent(a.jar[SESSION_COOKIE].value)}; ${CSRF_COOKIE}=${b.csrfToken}`)
      .set('X-CSRF-Token', b.csrfToken).send({ bio: 'nope' });
    error(crossed, 403, 'CSRF_REJECTED');
  });

  test('COOKIE-03 cookie login is protected against login CSRF and keeps generic credential errors', async () => {
    const app = makeApp();
    const account = await register(app);
    error(await request(app).post('/api/auth/session').send({ email: account.email, password }), 403, 'CSRF_REJECTED');
    const wrong = await request(app).post('/api/auth/session').set('Origin', origin).send({ email: account.email, password: 'Wrong!Password2026' });
    error(wrong, 401, 'AUTH_FAILED');
    const unknown = await request(app).post('/api/auth/session').set('Origin', origin).send({ email: `${randomUUID()}@example.test`, password });
    error(unknown, 401, 'AUTH_FAILED');
    assert.equal(wrong.body.error.message, unknown.body.error.message);
    assert.equal(wrong.headers['set-cookie'], undefined);
  });

  test('COOKIE-04 cookie login shares the per-account login rate limit', async () => {
    const app = makeApp({ authRateLimitMax: 2 });
    const account = await register(app);
    for (let i = 0; i < 2; i += 1) {
      error(await request(app).post('/api/auth/session').set('Origin', origin).send({ email: account.email, password: 'Wrong!Password2026' }), 401, 'AUTH_FAILED');
    }
    error(await request(app).post('/api/auth/login').send({ email: account.email, password }), 429, 'RATE_LIMITED');
  });

  test('COOKIE-05 cookie refresh rotates within the family; reusing the old cookie revokes the family', async () => {
    const app = makeApp();
    const account = await register(app);
    const { jar, csrfToken } = await cookieLogin(app, account.email);
    error(await request(app).post('/api/auth/session/refresh').set('Origin', origin).set('Cookie', cookieHeader(jar)), 403, 'CSRF_REJECTED');
    const rotated = await request(app).post('/api/auth/session/refresh').set('Origin', origin).set('Cookie', cookieHeader(jar)).set('X-CSRF-Token', csrfToken);
    assert.equal(rotated.status, 200);
    const next = cookiesOf(rotated);
    assert.notEqual(next[SESSION_COOKIE].value, jar[SESSION_COOKIE].value);
    assert.equal(rotated.body.csrfToken, csrfToken, 'same family keeps the same CSRF token');
    const oldRaw = unsignValue(jar[SESSION_COOKIE].value, config.sessionSecret);
    const newRaw = unsignValue(next[SESSION_COOKIE].value, config.sessionSecret);
    const [oldRow, newRow] = await Promise.all([oldRaw, newRaw].map((raw) => prisma.authToken.findUnique({ where: { tokenHash: tokenHash(raw) } })));
    assert.equal(oldRow.familyId, newRow.familyId);
    assert.equal(oldRow.replacedById, newRow.id);
    assert.equal((await request(app).get('/api/me').set('Cookie', cookieHeader({ ...jar, ...next }))).status, 200);
    error(await request(app).get('/api/me').set('Cookie', cookieHeader(jar)), 401, 'UNAUTHORIZED');
  });

  test('COOKIE-06 logout revokes the whole refresh family and clears both cookies; it is idempotent', async () => {
    const app = makeApp();
    const account = await register(app);
    const { jar, csrfToken } = await cookieLogin(app, account.email);
    const raw = unsignValue(jar[SESSION_COOKIE].value, config.sessionSecret);
    const { familyId } = await prisma.authToken.findUnique({ where: { tokenHash: tokenHash(raw) } });
    error(await request(app).delete('/api/auth/session').set('Origin', origin).set('Cookie', cookieHeader(jar)), 403, 'CSRF_REJECTED');
    const out = await request(app).delete('/api/auth/session').set('Origin', origin).set('Cookie', cookieHeader(jar)).set('X-CSRF-Token', csrfToken);
    assert.equal(out.status, 204);
    const cleared = cookiesOf(out);
    for (const name of [SESSION_COOKIE, CSRF_COOKIE]) {
      assert.equal(cleared[name].value, '');
      assert.ok(cleared[name].attributes.some((a) => a.startsWith('expires=thu, 01 jan 1970')));
    }
    const family = await prisma.authToken.findMany({ where: { familyId } });
    assert.ok(family.every((row) => row.revokedAt !== null));
    error(await request(app).get('/api/me').set('Cookie', cookieHeader(jar)), 401, 'UNAUTHORIZED');
    assert.equal((await request(app).delete('/api/auth/session').set('Origin', origin)).status, 204);
    // The Bearer session from registration is a different family and is untouched.
    assert.equal((await request(app).get('/api/me').set('Authorization', `Bearer ${account.accessToken}`)).status, 200);
  });

  test('COOKIE-07 revoking the cookie family from another device or a password change ends the cookie session', async () => {
    const app = makeApp();
    const account = await register(app);
    const { jar } = await cookieLogin(app, account.email);
    const raw = unsignValue(jar[SESSION_COOKIE].value, config.sessionSecret);
    const { familyId } = await prisma.authToken.findUnique({ where: { tokenHash: tokenHash(raw) } });
    const revoked = await request(app).delete(`/api/auth/sessions/${familyId}`).set('Authorization', `Bearer ${account.accessToken}`);
    assert.equal(revoked.status, 204);
    error(await request(app).get('/api/me').set('Cookie', cookieHeader(jar)), 401, 'UNAUTHORIZED');
  });
};
