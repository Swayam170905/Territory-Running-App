'use strict';
// A notification row has only title and body, so the screen it opens is stored as a trailing machine marker
// in body ("\n§run:<uuid>"). The marker never reaches clients as text: dto() strips it and returns `target`.
// Rule: a runner's id is attached only when that runner is not PRIVATE.
const KINDS = ['run', 'user', 'team', 'goal', 'challenge', 'gear', 'map', 'season'];
const TAIL = /\n§(run|user|team|challenge|goal|gear|map|season):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const marker = (ref) => (ref && KINDS.includes(ref.kind) ? `\n§${ref.kind}:${ref.id}` : '');
function splitBody(body) {
  if (typeof body !== 'string') return { text: body ?? null, target: null };
  const m = TAIL.exec(body);
  return m ? { text: body.slice(0, m.index) || null, target: { kind: m[1], id: m[2] } } : { text: body, target: null };
}
module.exports = { marker, splitBody };
