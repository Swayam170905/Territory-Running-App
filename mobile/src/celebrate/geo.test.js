import { expect, it } from 'vitest';
import { latLngToCell } from '../map/hexes.js';
import { STAGGER_CAP, STAGGER_MS, miniMap, project, routeCells, staggerDelays, staggerEndMs } from './geo.js';

// A short straight run (about 600 m east) and a second segment after a pause.
const line = Array.from({ length: 13 }, (_, i) => [4.89 + i * 0.0007, 52.37]);
it('turns a route into continuous, unique cells in route order and never joins separate segments', () => {
  const cells = routeCells([line]);
  expect(cells.length).toBeGreaterThan(5); expect(new Set(cells).size).toBe(cells.length);
  expect(cells[0]).toBe(latLngToCell(52.37, 4.89, 11)); expect(cells.at(-1)).toBe(latLngToCell(52.37, line.at(-1)[0], 11));
  expect(routeCells([line], { max: 4 })).toHaveLength(4);
  expect(routeCells([[[4.89, 52.37]], [[4.95, 52.37]]])).toHaveLength(2);
  expect(routeCells(null)).toEqual([]); expect(routeCells([[[Number.NaN, Number.NaN]]])).toEqual([]);
});
it('staggers 120 ms apart for the first 30 hexes, then snaps the rest in together', () => {
  expect(staggerDelays(3)).toEqual([0, 120, 240]);
  const many = staggerDelays(45);
  expect(many[29]).toBe(29 * STAGGER_MS); expect(new Set(many.slice(30))).toEqual(new Set([STAGGER_CAP * STAGGER_MS]));
  expect(staggerEndMs(0)).toBe(0); expect(staggerEndMs(1)).toBe(240); expect(staggerEndMs(10)).toBe(9 * 120 + 240); expect(staggerEndMs(45)).toBe(30 * 120 + 240);
});
it('projects cells and the route into the SVG box and builds a mini-map with the lost cell first', () => {
  const view = project(routeCells([line]), { lines: [line], width: 300, height: 220 });
  const coords = [...view.hexes.flatMap(h => h.points.split(' ')), ...view.lines[0].split(' ')].map(p => p.split(',').map(Number));
  for (const [x, y] of coords) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(300); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(220); }
  const cell = latLngToCell(52.37, 4.89, 11), mini = miniMap(cell);
  expect(mini.hexes[0].cell).toBe(cell); expect(mini.hexes).toHaveLength(19);
  expect(miniMap('not-a-cell')).toBeNull(); expect(project([])).toBeNull();
});
