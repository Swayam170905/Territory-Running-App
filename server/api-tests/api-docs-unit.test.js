'use strict';

// Keeps docs/API.md and docs/openapi.yaml in step with the routers (no database needed).
require('dotenv').config({ path: require('node:path').resolve(__dirname, '../.env') });
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const { createApp } = require('../src/app');
const { readConfig } = require('../src/config');
const { ROUTES, outputs } = require('../scripts/api-docs');

const SRC = path.resolve(__dirname, '../src');
/** Where each router is mounted in app.js. */
const MOUNTS = { auth: '/api/auth', runs: '/api/runs', territory: '/api/territory', system: '' };
/** Values of the template-literal route loops (`/:id/${action}` etc.). */
const TEMPLATE_VALUES = { gear: ['retire', 'restore'], runs: ['pause', 'resume'], profile: ['profile', 'privacy'] };
const SAMPLE_ID = '00000000-0000-4000-8000-000000000001';

/** Every (method, path) declared in src/<module>/routes.js, in OpenAPI {param} form. */
function declaredRoutes() {
  const found = [];
  for (const module of fs.readdirSync(SRC)) {
    const file = path.join(SRC, module, 'routes.js');
    if (!fs.existsSync(file)) continue;
    const source = fs.readFileSync(file, 'utf8');
    const prefix = MOUNTS[module] ?? '/api';
    for (const match of source.matchAll(/\.(get|post|put|patch|delete)\(\s*(['`])([^'`]+)\2/g)) {
      const [, method, , raw] = match;
      const paths = raw.includes('${') ? TEMPLATE_VALUES[module].map((value) => raw.replace(/\$\{\w+\}/, value)) : [raw];
      for (const routePath of paths) {
        const full = `${prefix}${routePath === '/' ? '' : routePath}`.replace(/:(\w+)/g, '{$1}');
        found.push(`${method.toUpperCase()} ${full}`);
      }
    }
  }
  return found.sort();
}

test('DOCS-01 the API route table lists exactly the routes the routers declare', () => {
  const documented = ROUTES.map((route) => `${route.method} ${route.path}`).sort();
  assert.equal(new Set(documented).size, documented.length, 'no duplicate documentation rows');
  assert.deepEqual(documented, declaredRoutes());
});

test('DOCS-02 every documented route is mounted (never answered by the 404 handler)', async () => {
  const config = readConfig({ ...process.env, NODE_ENV: 'test', CORS_ORIGINS: 'http://localhost:5173',
    JWT_ACCESS_SECRET: 'docs-access-secret-0123456789012345678901', REFRESH_TOKEN_DERIVATION_SECRET: 'docs-derivation-secret-98765432109876543210' });
  const unreachable = () => { throw new Error('database not used in this test'); };
  const prisma = new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : new Proxy(unreachable, { get: () => unreachable })) });
  const app = createApp({ prisma, config: { ...config, rateLimitMax: 100000 }, logger: () => {} });
  for (const route of ROUTES) {
    if (route.path.startsWith('/downloads/')) continue; // a missing file is a deliberate 404
    const url = route.path.replace(/\{\w+\}/g, SAMPLE_ID);
    const response = await request(app)[route.method.toLowerCase()](url).send(route.method === 'GET' ? undefined : {});
    const hitNotFoundHandler = response.status === 404 && response.body?.error?.message === 'The requested resource was not found.';
    assert.equal(hitNotFoundHandler, false, `${route.method} ${route.path} is not mounted`);
  }
});

test('DOCS-03 docs/API.md and docs/openapi.yaml are regenerated from the current table', () => {
  for (const [file, content] of Object.entries(outputs())) {
    assert.equal(fs.readFileSync(file, 'utf8'), content, `${path.basename(file)} is stale: run node scripts/api-docs.js`);
  }
});
