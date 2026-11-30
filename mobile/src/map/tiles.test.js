import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_TILE_URL, OSM_ATTRIBUTION, resolveTileConfig, watchTiles } from './tiles.js';

describe('tile config', () => {
  it('defaults to OpenStreetMap with its credit', () => {
    const c = resolveTileConfig({});
    expect(c).toEqual({ url: DEFAULT_TILE_URL, attribution: OSM_ATTRIBUTION, custom: false });
  });
  it('uses a valid custom URL and keeps the OSM credit next to the provider credit', () => {
    const c = resolveTileConfig({ VITE_TILE_URL: 'https://tiles.example.com/{z}/{x}/{y}.png', VITE_TILE_ATTRIBUTION: 'Tiles <b>by</b> Example' });
    expect(c.custom).toBe(true); expect(c.url).toContain('tiles.example.com');
    expect(c.attribution).toContain('Tiles &lt;b&gt;by&lt;/b&gt; Example'); expect(c.attribution).toContain('OpenStreetMap');
  });
  it('rejects insecure, malformed or placeholder-less URLs', () => {
    for (const u of ['http://tiles.example.com/{z}/{x}/{y}.png', 'https://tiles.example.com/tile.png', 'javascript:{z}{x}{y}', 'not a url {z}{x}{y}'])
      expect(resolveTileConfig({ VITE_TILE_URL: u }).custom).toBe(false);
    expect(resolveTileConfig({ VITE_TILE_URL: 'http://localhost:8080/{z}/{x}/{y}.png' }).custom).toBe(true);
  });
});

describe('tile error state', () => {
  const fake = () => { const h = {}; return { on: (e, f) => { h[e] = f; }, off: vi.fn(), fire: e => h[e]() }; };
  it('flags failure after repeated errors and clears when a tile loads', () => {
    const l = fake(), seen = []; watchTiles(l, v => seen.push(v), 3);
    l.fire('tileerror'); l.fire('tileerror'); expect(seen).toEqual([]);
    l.fire('tileerror'); l.fire('tileerror'); expect(seen).toEqual([true]);
    l.fire('tileload'); expect(seen).toEqual([true, false]);
  });
  it('a loaded tile resets the failure count', () => {
    const l = fake(), seen = []; watchTiles(l, v => seen.push(v), 3);
    l.fire('tileerror'); l.fire('tileerror'); l.fire('tileload'); l.fire('tileerror'); l.fire('tileerror');
    expect(seen).toEqual([]);
  });
});
