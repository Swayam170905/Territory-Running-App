// Colour maths for the contrast guard (scripts/check-contrast.mjs) and its tests. No dependencies.
// Tokens come from src/styles.css: the dark :root block and the light [data-theme="light"] overrides.
// A token may be #rrggbb, var(--x), rgba(r, g, b, a) or rgba(var(--x-rgb), a); translucent colours are
// composited over the ground they sit on before the WCAG ratio is taken.
export function themesFrom(css) {
  const rootBlock = css.match(/^:root,[^{]*\{([\s\S]*?)\n\}/m)?.[1];
  const lightBlock = css.match(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\s*\}/)?.[1];
  if (!rootBlock || !lightBlock) throw Error('Could not find the dark (:root) or light theme token blocks in styles.css');
  const parse = block => Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
  const dark = parse(rootBlock);
  return { dark, light: { ...dark, ...parse(lightBlock) } };
}
// -> [r, g, b, a] (0–255, alpha 0–1) or undefined.
export function colour(tokens, value, seen = new Set()) {
  if (!value) return undefined;
  if (value.startsWith('--')) { if (seen.has(value)) return undefined; seen.add(value); return colour(tokens, tokens[value], seen); }
  let m = value.match(/^#([0-9a-f]{6})$/i);
  if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  m = value.match(/^var\((--[\w-]+)\)$/);
  if (m) return colour(tokens, m[1], seen);
  m = value.match(/^rgba?\(\s*var\((--[\w-]+)\)\s*,\s*([\d.]+)\s*\)$/);
  if (m) { const rgb = String(tokens[m[1]] || '').split(',').map(Number); return rgb.length === 3 && rgb.every(Number.isFinite) ? [...rgb, Number(m[2])] : undefined; }
  m = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\s*\)$/);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  return undefined;
}
// Layers listed bottom to top; each translucent layer is blended over the result so far.
export function flatten(layers) {
  return layers.reduce((under, top) => !under ? top : [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3])).concat(1), null);
}
const lum = ([r, g, b]) => { const [x, y, z] = [r, g, b].map(v => v / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * x + 0.7152 * y + 0.0722 * z; };
export function ratio(fg, bg) { const [x, y] = [lum(fg), lum(bg)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
// pair: [foreground token, [ground tokens bottom to top], minimum, only theme?]
export function checkPair(tokens, [fg, grounds, min]) {
  const layers = grounds.map(g => colour(tokens, g)), ground = layers.every(Boolean) ? flatten(layers) : undefined;
  const ink = colour(tokens, fg);
  if (!ink || !ground) return { ok: false, unresolved: true };
  const value = ratio(ink[3] < 1 ? flatten([ground, ink]) : ink, ground);
  return { ok: value >= min, value };
}
