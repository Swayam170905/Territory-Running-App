// Words for the celebration moments: what the screen shows and the sentence a screen reader announces.
import { distanceLabel, paceLabel, timeLabel } from '../runs/format.js';

const MILE = 1609.344;
const FASTEST = { fastest1k: '1 km', fastest5k: '5 km', fastest10k: '10 km' };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// 1490 -> "24 minutes 50 seconds"; 3725 -> "1 hour 2 minutes 5 seconds".
export function spokenDuration(seconds) {
  const s = Math.max(0, Math.round(seconds || 0)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = s % 60;
  const parts = [h && plural(h, 'hour', 'hours'), m && plural(m, 'minute', 'minutes'), (r || !(h || m)) && plural(r, 'second', 'seconds')];
  return parts.filter(Boolean).join(' ');
}
const spokenDistance = (metres, units) => { const [n] = distanceLabel(metres, units).split(' '); return `${n} ${units === 'mi' ? 'miles' : 'kilometres'}`; };

// The record the takeover leads with: { label, value, unit, lead, spoken }.
export function pbHeadline(rec, units = 'km') {
  if (FASTEST[rec.kind]) {
    const [value, unit] = paceLabel(rec.distanceM, rec.durationS, units).split(' ');
    const perUnit = Math.round(rec.durationS * (units === 'mi' ? MILE : 1000) / rec.distanceM);
    const label = `Fastest ${FASTEST[rec.kind]} or more`;
    return { label, value, unit, lead: `${distanceLabel(rec.distanceM, units)} in ${timeLabel(rec.durationS)}`,
      spoken: `${label.toLowerCase()}: ${spokenDistance(rec.distanceM, units)} in ${spokenDuration(rec.durationS)}, average pace ${spokenDuration(perUnit)} per ${units === 'mi' ? 'mile' : 'kilometre'}` };
  }
  if (rec.kind === 'longest') {
    const [value, unit] = distanceLabel(rec.distanceM, units).split(' ');
    return { label: 'Longest run', value, unit, lead: null, spoken: `longest run, ${spokenDistance(rec.distanceM, units)}` };
  }
  return { label: 'Most hexes in one run', value: String(rec.cells), unit: rec.cells === 1 ? 'hex' : 'hexes', lead: null, spoken: `most hexes in one run, ${plural(rec.cells, 'hex', 'hexes')}` };
}
export const pbAnnouncement = (records, units) => {
  const [first, ...rest] = records;
  return `New personal best: ${pbHeadline(first, units).spoken}.${rest.length ? ` Also ${plural(rest.length, 'more best', 'more bests')} on this run.` : ''}`;
};
export const hexAnnouncement = claimed => `Territory captured: ${plural(claimed, 'hex', 'hexes')} on this run.`;
export const hexShareText = claimed => `I captured ${plural(claimed, 'hex', 'hexes')} on my run with Territory.`;
export const pbShareText = (records, units) => { const h = pbHeadline(records[0], units); return `New personal best on Territory: ${h.label.toLowerCase()}, ${h.value}${h.unit ? ` ${h.unit}` : ''}.`; };
