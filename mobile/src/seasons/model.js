import { distanceLabel } from '../runs/format.js';

// Season card in the Recap card shape ({period, title, hero, stats}) so RecapCard and renderRecapPng draw it.
const METRIC = { hexes: 'territory', distance: 'distance', runs: 'runs' };
export const placementLabel = p => `${METRIC[p.metric]} ${p.scope === 'global' ? 'overall' : `in ${p.regionName}`}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export function seasonCardModel(result, units = 'km') {
  const best = result.placements?.[0], me = result.me;
  return {
    period: result.season.name,
    title: best ? 'Season badge' : 'Season done',
    hero: best ? { value: `#${best.rank}`, label: placementLabel(best) } : { value: `#${me.finalRank}`, label: 'final rank' },
    stats: [
      { key: 'hexes', label: 'Territory held', value: plural(me.hexesHeld, 'hex', 'hexes') },
      { key: 'distance', label: 'Distance', value: distanceLabel(me.distanceM, units) },
      { key: 'runs', label: 'Runs', value: String(me.runs) },
      { key: 'boards', label: 'Top 10 places', value: String(result.placements?.length || 0) },
    ],
  };
}
export function seasonShareText(result, units = 'km') {
  const best = result.placements?.[0], me = result.me;
  return best ? `${result.season.name}: #${best.rank} for ${placementLabel(best)} on Territory. ${plural(me.hexesHeld, 'hex', 'hexes')} held, ${distanceLabel(me.distanceM, units)} run.`
    : `${result.season.name} on Territory: ${plural(me.hexesHeld, 'hex', 'hexes')} held, ${distanceLabel(me.distanceM, units)} run.`;
}
