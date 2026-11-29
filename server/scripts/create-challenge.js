'use strict';
// Owner-only: creates one challenge. There is no public API for this.
//   node scripts/create-challenge.js --title "November 100 km" --metric DISTANCE --target 100000 \
//     --starts 2026-11-01T00:00:00+05:30 --ends 2026-12-01T00:00:00+05:30 \
//     [--description "..."] [--team-name "Team name"] [--created-by owner@example.com]
// --metric DISTANCE (target in metres) | RUNS (count) | HEXES (distinct cells captured or refreshed).
// Add --dry-run to validate without writing. Needs DATABASE_URL (server/.env).
const path = require('node:path');
const { parseArgs } = require('node:util');
const { z } = require('zod');

const input = z.strictObject({
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional(),
  metric: z.enum(['DISTANCE', 'RUNS', 'HEXES']),
  target: z.coerce.number().int().min(1).max(2000000000),
  starts: z.iso.datetime({ offset: true }).transform((v) => new Date(v)),
  ends: z.iso.datetime({ offset: true }).transform((v) => new Date(v)),
  teamName: z.string().trim().min(1).max(50).optional(),
  createdBy: z.string().trim().toLowerCase().max(255).optional(),
}).refine((v) => v.ends > v.starts, { message: 'ends must be after starts' });

function parse(args) {
  const { values } = parseArgs({ args, allowPositionals: false, options: {
    title: { type: 'string' }, description: { type: 'string' }, metric: { type: 'string' }, target: { type: 'string' },
    starts: { type: 'string' }, ends: { type: 'string' }, 'team-name': { type: 'string' }, 'created-by': { type: 'string' }, 'dry-run': { type: 'boolean' },
  } });
  const { 'dry-run': dryRun, 'team-name': teamName, 'created-by': createdBy, ...rest } = values;
  return { dryRun: Boolean(dryRun), data: input.parse({ ...rest, teamName, createdBy }) };
}

async function createChallenge(prisma, data) {
  let teamId = null, createdBy = null;
  if (data.teamName) {
    const team = await prisma.team.findUnique({ where: { name: data.teamName }, select: { id: true } });
    if (!team) throw new Error('No team has that exact name.');
    teamId = team.id;
  }
  if (data.createdBy) {
    const admin = await prisma.user.findUnique({ where: { email: data.createdBy }, select: { id: true, role: true } });
    if (!admin || admin.role !== 'ADMIN') throw new Error('--created-by must be the email of an ADMIN account.');
    createdBy = admin.id;
  }
  return prisma.challenge.create({ data: { title: data.title, description: data.description ?? null, metric: data.metric,
    targetValue: data.target, startsAt: data.starts, endsAt: data.ends, teamId, createdBy }, select: { id: true } });
}

async function main() {
  require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
  let parsed;
  try { parsed = parse(process.argv.slice(2)); }
  catch (error) { console.error(`Invalid arguments: ${error.issues ? error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ') : error.message}`); process.exitCode = 1; return; }
  if (parsed.dryRun) { console.log('Arguments are valid (dry run, nothing written).'); return; }
  if (!process.env.DATABASE_URL) { console.error('Set DATABASE_URL before creating a challenge.'); process.exitCode = 1; return; }
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient({ log: [] });
  try { console.log(JSON.stringify(await createChallenge(prisma, parsed.data))); }
  catch (error) { console.error(`Challenge not created: ${error.message}`); process.exitCode = 1; }
  finally { await prisma.$disconnect(); }
}
if (require.main === module) main();
module.exports = { parse, createChallenge };
