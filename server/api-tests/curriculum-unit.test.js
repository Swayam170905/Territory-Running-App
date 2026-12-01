'use strict';

// Unit tests for the curriculum review fixes (no database needed).
require('dotenv').config({ path: require('node:path').resolve(__dirname, '../.env') });
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const express = require('express');
const request = require('supertest');
const { z } = require('zod');
const { Prisma } = require('@prisma/client');
const { createApp } = require('../src/app');
const { readConfig } = require('../src/config');
const { asyncHandler } = require('../src/http/async-handler');
const { validate } = require('../src/http/validate');
const { createErrorHandler, notFoundHandler } = require('../src/http/error-handler');
const { ApiError, prismaErrorToApiError, errorBody } = require('../src/http/errors');
const { HTTP_STATUS, isClientErrorStatus } = require('../src/http/status');
const { createLogger, describeError } = require('../src/http/logger');
const { requestContext } = require('../src/http/request-context');
const { actorFrom } = require('../src/http/actor');
const { issueGoogleState, verifyGoogleState, STATE_TTL_SECONDS } = require('../src/auth/google');
const { signValue, unsignValue, parseCookies, csrfTokenFor } = require('../src/auth/cookies');
const { hasTrustedOrigin } = require('../src/auth/csrf');
const { createGoogleService } = require('../src/auth/google-service');
const { createSystemService } = require('../src/system/service');
const { encodeCursor, decodeCursor, pageOf } = require('../src/http/pagination');

const env = { ...process.env, NODE_ENV: 'test', CORS_ORIGINS: 'http://localhost:5173,capacitor://localhost',
  JWT_ACCESS_SECRET: 'unit-access-secret-0123456789012345678901', REFRESH_TOKEN_DERIVATION_SECRET: 'unit-derivation-secret-98765432109876543210' };
const config = readConfig(env);

/** A tiny app that mounts a handler between the real request context and error handler. */
function harness(handler, lines = []) {
  const log = createLogger((line) => lines.push(line));
  const app = express();
  app.use(express.json());
  app.use(requestContext(log));
  app.post('/t', handler);
  app.get('/t', handler);
  app.use(notFoundHandler);
  app.use(createErrorHandler(log));
  return app;
}

test('RULE-21 asyncHandler forwards rejected promises and synchronous throws to the error handler', async () => {
  const rejected = await request(harness(asyncHandler(async () => { throw new TypeError('boom'); }))).get('/t');
  assert.equal(rejected.status, 500);
  assert.deepEqual(rejected.body, errorBody('INTERNAL_ERROR', 'The request could not be completed.'));
  const sync = await request(harness(asyncHandler(() => { throw new ApiError(409, 'X_CONFLICT', 'Plain message.'); }))).get('/t');
  assert.equal(sync.status, 409);
  assert.deepEqual(sync.body, errorBody('X_CONFLICT', 'Plain message.'));
});

test('ITEM-6 validate rejects unknown fields, over-long strings and stores parsed input', async () => {
  const schema = z.strictObject({ name: z.string().max(5) });
  const app = harness([validate(schema), (req, res) => res.json(req.bodyInput)]);
  assert.deepEqual((await request(app).post('/t').send({ name: 'abc' })).body, { name: 'abc' });
  for (const body of [{ name: 'abc', extra: 1 }, { name: 'toolong' }, {}]) {
    const response = await request(app).post('/t').send(body);
    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'INVALID_INPUT');
  }
  assert.throws(() => validate(schema, 'headers'));
});

test('ITEM-3 Prisma P2002/P2003 become 409 and P2025 becomes 404 without leaking column names', async () => {
  const known = (code) => new Prisma.PrismaClientKnownRequestError(`Unique constraint failed on the fields: (\`email\`)`, { code, clientVersion: '6.19.3', meta: { target: ['email'] } });
  for (const [code, status, publicCode] of [['P2002', 409, 'CONFLICT'], ['P2003', 409, 'CONFLICT'], ['P2025', 404, 'NOT_FOUND']]) {
    const response = await request(harness(asyncHandler(async () => { throw known(code); }))).get('/t');
    assert.equal(response.status, status, code);
    assert.equal(response.body.error.code, publicCode);
    assert.equal(JSON.stringify(response.body).includes('email'), false);
  }
  assert.equal(prismaErrorToApiError(known('P2000')), null);
  assert.equal(prismaErrorToApiError(new Error('x')), null);
});

test('ITEM-4/15 every error uses the envelope; 500s log only class, code and request id', async () => {
  const lines = [];
  const app = harness(asyncHandler(async () => { throw Object.assign(new Error('secret runner@example.test'), { code: 'ECONNRESET' }); }), lines);
  const response = await request(app).get('/t');
  assert.equal(response.status, 500);
  assert.match(response.headers['x-request-id'], /^[0-9a-f-]{36}$/);
  const entry = lines.map(JSON.parse).find((line) => line.event === 'unhandled_error');
  assert.deepEqual(Object.keys(entry).sort(), ['errorCode', 'errorName', 'event', 'level', 'requestId', 'time']);
  assert.equal(entry.requestId, response.headers['x-request-id']);
  assert.equal(lines.join('').includes('example.test'), false);
  const missing = await request(app).get('/nope');
  assert.equal(missing.status, 404);
  assert.deepEqual(Object.keys(missing.body.error).sort(), ['code', 'message']);
  const badJson = await request(app).post('/t').set('Content-Type', 'application/json').send('{bad');
  assert.equal(badJson.status, 400);
  assert.equal(badJson.body.error.code, 'INVALID_INPUT');
  assert.deepEqual(describeError(new RangeError('x')), { errorName: 'RangeError', errorCode: undefined });
});

test('ITEM-5 app.js mounts middleware in the documented order', () => {
  const app = createApp({ prisma: {}, config, logger: () => {} });
  const names = app.router.stack.map((layer) => layer.name);
  const order = ['helmetMiddleware', 'corsMiddleware', 'rateLimitMiddleware', 'parseJsonBody', 'requestContextMiddleware', 'router', 'notFoundHandler', 'handleError'];
  const positions = order.map((name) => names.indexOf(name));
  assert.ok(positions.every((position) => position >= 0), names.join(','));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  assert.equal(names.at(-1), 'handleError');
  assert.equal(names.at(-2), 'notFoundHandler');
});

test('ITEM-5 rate-limited and CORS-rejected responses still carry security headers and the error envelope', async () => {
  const app = createApp({ prisma: { $queryRaw: async () => [1] }, config: { ...config, rateLimitMax: 1 }, logger: () => {} });
  await request(app).get('/api/health');
  const limited = await request(app).get('/api/health');
  assert.equal(limited.status, 429);
  assert.ok(limited.headers['x-content-type-options']);
  assert.match(limited.headers['x-request-id'], /^[0-9a-f-]{36}$/);
  const denied = await request(app).get('/api/live').set('Origin', 'https://evil.example');
  assert.equal(denied.status, 403);
  assert.ok(denied.headers['x-content-type-options']);
  assert.match(denied.headers['x-request-id'], /^[0-9a-f-]{36}$/);
});

test('ITEM-12 Google state is signed, short-lived and bound to the ID token nonce', async () => {
  const now = new Date('2026-12-01T10:00:00Z');
  const state = issueGoogleState(config.sessionSecret, now);
  assert.ok(verifyGoogleState(state, config.sessionSecret, now));
  assert.ok(verifyGoogleState(state, config.sessionSecret, new Date(now.getTime() + STATE_TTL_SECONDS * 1000)));
  assert.equal(verifyGoogleState(state, config.sessionSecret, new Date(now.getTime() + (STATE_TTL_SECONDS + 1) * 1000)), false);
  assert.equal(verifyGoogleState(state, config.sessionSecret, new Date(now.getTime() - 1000)), false);
  assert.equal(verifyGoogleState(state, 'another-secret-another-secret-another', now), false);
  assert.equal(verifyGoogleState(`${state.slice(0, -1)}A`, config.sessionSecret, now), false);
  assert.equal(verifyGoogleState('garbage', config.sessionSecret, now), false);

  const claims = (nonce) => ({ aud: 'test-client.apps.googleusercontent.com', iss: 'https://accounts.google.com', exp: Math.floor(now / 1000) + 600,
    sub: '1234567890', email: 'runner@gmail.com', email_verified: true, name: 'Runner', nonce });
  const serviceFor = (payload) => createGoogleService({ prisma: {}, config: { ...config, googleWebClientId: 'test-client.apps.googleusercontent.com' },
    verifyGoogle: async () => payload, clock: () => now });
  const mismatch = await serviceFor(claims('other-nonce')).googleLogin({ idToken: 'x'.repeat(20), state }, actorFrom({ get: () => undefined }));
  assert.equal(mismatch.failure.code, 'INVALID_GOOGLE_TOKEN');
  const unverified = await serviceFor({ ...claims(state), email_verified: false }).googleLogin({ idToken: 'x'.repeat(20), state }, {});
  assert.equal(unverified.failure.code, 'GOOGLE_EMAIL_UNVERIFIED');
  const wrongAudience = await serviceFor({ ...claims(state), aud: 'someone-else' }).googleLogin({ idToken: 'x'.repeat(20), state }, {});
  assert.equal(wrongAudience.failure.code, 'INVALID_GOOGLE_TOKEN');
  const expired = await serviceFor({ ...claims(state), exp: Math.floor(now / 1000) - 1 }).googleLogin({ idToken: 'x'.repeat(20), state }, {});
  assert.equal(expired.failure.code, 'INVALID_GOOGLE_TOKEN');
});

test('ITEM-13 cookie signing, parsing and CSRF token binding', () => {
  const signed = signValue('abc', config.sessionSecret);
  assert.equal(unsignValue(signed, config.sessionSecret), 'abc');
  assert.equal(unsignValue(signed.replace('abc', 'abd'), config.sessionSecret), null);
  assert.equal(unsignValue('abc', config.sessionSecret), null);
  assert.equal(unsignValue(undefined, config.sessionSecret), null);
  assert.deepEqual(parseCookies('a=1; b=%20x; bad; c=%E0'), { a: '1', b: ' x' });
  assert.deepEqual(parseCookies('x='.repeat(5000)), {});
  assert.notEqual(csrfTokenFor('family-a', config.sessionSecret), csrfTokenFor('family-b', config.sessionSecret));
});

test('ITEM-14 trusted origin uses Origin, falls back to Referer and refuses when both are absent', () => {
  const req = (headers) => ({ get: (name) => headers[name.toLowerCase()] });
  const origins = ['http://localhost:5173'];
  assert.ok(hasTrustedOrigin(req({ origin: 'http://localhost:5173' }), origins));
  assert.equal(hasTrustedOrigin(req({ origin: 'http://localhost:5173.evil.example' }), origins), false);
  assert.ok(hasTrustedOrigin(req({ referer: 'http://localhost:5173/settings?x=1' }), origins));
  assert.equal(hasTrustedOrigin(req({ referer: 'not a url' }), origins), false);
  assert.equal(hasTrustedOrigin(req({}), origins), false);
});

test('ITEM-16 SESSION_SECRET is optional, derived when unset, and validated when set', () => {
  assert.equal(readConfig(env).sessionSecret, readConfig(env).sessionSecret);
  assert.notEqual(readConfig(env).sessionSecret, env.REFRESH_TOKEN_DERIVATION_SECRET);
  assert.equal(readConfig({ ...env, SESSION_SECRET: 's'.repeat(40) }).sessionSecret, 's'.repeat(40));
  assert.throws(() => readConfig({ ...env, SESSION_SECRET: 'short' }), /SESSION_SECRET/);
  assert.throws(() => readConfig({ ...env, SESSION_SECRET: env.JWT_ACCESS_SECRET }), /SESSION_SECRET/);
  assert.throws(() => readConfig({ ...env, SESSION_SECRET: 'REPLACE_WITH_A_RANDOM_SECRET_AT_LEAST_32_BYTES' }), /SESSION_SECRET/);
});

test('ITEM-8 actorFrom gives services a plain object with no Express request or response', () => {
  const headers = { 'x-install-id': 'install', 'if-match': '"etag"', 'user-agent': 'u'.repeat(600) };
  const actor = actorFrom({ authUser: { id: 'u1' }, authSessionId: 'f1', authRole: 'RUNNER', ip: '10.0.0.1', get: (name) => headers[name] });
  assert.equal(actor.installId, 'install');
  assert.equal(actor.ifMatch, '"etag"');
  assert.equal(actor.userAgent.length, 512);
  assert.equal(actor.authDeleted, false);
  assert.equal(typeof actor.get, 'undefined');
});

test('ITEM-1 system service resolves only real .apk files inside storage', async () => {
  const dir = await fs.mkdtemp(path.resolve(__dirname, '../../.local/system-unit-'));
  try {
    await fs.writeFile(path.join(dir, 'app.apk'), 'x');
    await fs.mkdir(path.join(dir, 'folder.apk'));
    const service = createSystemService({ prisma: { $queryRaw: () => { throw new Error('down'); } }, downloadDir: dir });
    assert.deepEqual(await service.resolveDownload('app.apk'), { root: await fs.realpath(dir), file: 'app.apk' });
    for (const name of ['../app.apk', 'folder.apk', 'missing.apk', 'app.txt']) assert.equal(await service.resolveDownload(name), null);
    assert.equal(await service.databaseIsUp(), false);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('RULE-24 status helpers', () => {
  assert.equal(HTTP_STATUS.CREATED, 201);
  assert.ok(isClientErrorStatus(404));
  assert.equal(isClientErrorStatus(500), false);
  assert.equal(isClientErrorStatus('404'), false);
});

test('ITEM-7 cursor helpers round-trip, refuse tampering and only emit a cursor when more rows exist', () => {
  const position = { t: new Date('2026-01-02T03:04:05Z'), id: '6f1c1c51-1d3a-4a43-9b49-2a6a1a3e1b11' };
  assert.deepEqual(decodeCursor(encodeCursor(position)), position);
  assert.equal(decodeCursor(undefined), null);
  for (const bad of ['%%%', Buffer.from('{"t":"x","id":"y"}').toString('base64url'), Buffer.from('[]').toString('base64url')]) {
    assert.throws(() => decodeCursor(bad), (error) => error.statusCode === 400 && error.publicCode === 'INVALID_CURSOR');
  }
  const rows = [1, 2, 3].map((n) => ({ id: position.id, at: new Date(n) }));
  assert.equal(pageOf(rows.slice(0, 2), 2, (r) => ({ t: r.at, id: r.id })).nextCursor, null);
  const page = pageOf(rows, 2, (r) => ({ t: r.at, id: r.id }));
  assert.equal(page.items.length, 2);
  assert.deepEqual(decodeCursor(page.nextCursor), { t: new Date(2), id: position.id });
});
