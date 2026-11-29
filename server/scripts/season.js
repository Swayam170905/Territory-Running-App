'use strict';
// Owner-only season administration. There is no public API for this.
//   node scripts/season.js list
//   node scripts/season.js create --name "Season 2" --starts 2026-12-01T00:00:00+05:30 --ends 2027-01-01T00:00:00+05:30
//   node scripts/season.js start --name "Season 2"     UPCOMING -> ACTIVE (one ACTIVE season at a time)
//   node scripts/season.js end --name "Season 2"       ACTIVE -> ENDED: freezes season_scores, notifies the top 10
// `end` is idempotent: running it again on an ENDED season changes nothing and sends nothing.
// Push for SEASON_ENDED is sent only when FCM_SERVICE_ACCOUNT_FILE|JSON is set; in-app notices always are.
// Add --dry-run to validate arguments without writing. Needs DATABASE_URL (server/.env).
const path = require('node:path');
const { parseArgs } = require('node:util');
const { z } = require('zod');

const name = z.string().trim().min(1).max(60);
const date = z.iso.datetime({ offset: true }).transform((v) => new Date(v));
const schemas = {
  list: z.strictObject({}),
  create: z.strictObject({ name, starts: date, ends: date }).refine((v) => v.ends > v.starts, { message: 'ends must be after starts' }),
  start: z.strictObject({ name }),
  end: z.strictObject({ name }),
};

function parse(args) {
  const [command, ...rest] = args;
  if (!schemas[command]) throw new Error('Use one of: list, create, start, end.');
  const { values } = parseArgs({ args: rest, allowPositionals: false, options: {
    name: { type: 'string' }, starts: { type: 'string' }, ends: { type: 'string' }, 'dry-run': { type: 'boolean' } } });
  const { 'dry-run': dryRun, ...data } = values;
  return { command, dryRun: Boolean(dryRun), data: schemas[command].parse(data) };
}

async function run(prisma, { command, data }, { closeSeason } = require('../src/seasons/service')) {
  if (command === 'list') return prisma.season.findMany({ orderBy: { startsAt: 'asc' }, select: { name: true, status: true, startsAt: true, endsAt: true } });
  if (command === 'create') return prisma.season.create({ data: { name: data.name, startsAt: data.starts, endsAt: data.ends, status: 'UPCOMING' }, select: { id: true, name: true, status: true } });
  const season = await prisma.season.findUnique({ where: { name: data.name } });
  if (!season) throw new Error('No season has that exact name.');
  if (command === 'start') {
    if (season.status !== 'UPCOMING') throw new Error(`Only an UPCOMING season can start (this one is ${season.status}).`);
    // The partial unique index on seasons(status) WHERE status='ACTIVE' rejects a second ACTIVE season.
    return prisma.season.update({ where: { id: season.id }, data: { status: 'ACTIVE' }, select: { id: true, name: true, status: true } });
  }
  const result = await closeSeason(prisma, { seasonId: season.id });
  return { name: result.season.name, status: result.season.status, alreadyEnded: result.alreadyEnded, participants: result.participants, notified: result.notified };
}

async function main() {
  require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
  let parsed;
  try { parsed = parse(process.argv.slice(2)); }
  catch (error) { console.error(`Invalid arguments: ${error.issues ? error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ') : error.message}`); process.exitCode = 1; return; }
  if (parsed.dryRun) { console.log('Arguments are valid (dry run, nothing written).'); return; }
  if (!process.env.DATABASE_URL) { console.error('Set DATABASE_URL before changing seasons.'); process.exitCode = 1; return; }
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient({ log: [] });
  let push = null;
  try {
    const { readFcm } = require('../src/config');
    const fcm = readFcm(process.env);
    if (fcm && parsed.command === 'end') {
      const { createPushService } = require('../src/notifications/push');
      const { setPushScheduler } = require('../src/notifications/dispatch');
      push = createPushService({ prisma, config: { fcm }, logger: () => {} });
      setPushScheduler(push.schedule);
    }
    console.log(JSON.stringify(await run(prisma, parsed)));
    await push?.drain();
  } catch (error) { console.error(`Season not changed: ${error.message}`); process.exitCode = 1; }
  finally { await prisma.$disconnect(); }
}
if (require.main === module) main();
module.exports = { parse, run };
