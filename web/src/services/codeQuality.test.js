import { describe, expect, it } from 'vitest';

// Raw source of every non-test module in the service and hook layers.
const sources = Object.fromEntries(Object.entries({
  ...import.meta.glob('/src/services/**/*.js', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob('/src/hooks/**/*.js', { query: '?raw', import: 'default', eager: true }),
}).filter(([path]) => !path.endsWith('.test.js')));

const EXPORTED_FUNCTION = /^export (?:default )?(?:async )?(?:function|class)\b.*$/gm;

/** Exported functions and classes that are not directly preceded by a JSDoc block. */
function undocumented(source) {
  const missing = [];
  for (const match of source.matchAll(EXPORTED_FUNCTION)) {
    const before = source.slice(0, match.index).trimEnd();
    if (!before.endsWith('*/') || before.lastIndexOf('/**') < before.lastIndexOf('*/', before.length - 3)) missing.push(match[0]);
  }
  return missing;
}

describe('service and hook layer code-quality rules', () => {
  it('QUAL-01 every exported function and class has a JSDoc block', () => {
    const missing = Object.entries(sources).flatMap(([path, source]) => undocumented(source).map((line) => `${path}: ${line}`));
    expect(missing).toEqual([]);
    const total = Object.values(sources).reduce((sum, source) => sum + [...source.matchAll(EXPORTED_FUNCTION)].length, 0);
    expect(total).toBeGreaterThan(50);
  });

  it('QUAL-02 only logger.js touches the console', () => {
    const offenders = Object.entries(sources).filter(([path, source]) => !path.endsWith('/logger.js') && /\bconsole\./.test(source));
    expect(offenders.map(([path]) => path)).toEqual([]);
  });

  it('QUAL-03 only request.js calls fetch()', () => {
    const offenders = Object.entries(sources).filter(([path, source]) => !path.endsWith('/request.js') && /\bfetch\(/.test(source));
    expect(offenders.map(([path]) => path)).toEqual([]);
  });

  it('QUAL-04 no token is ever written to Web Storage', () => {
    for (const [path, source] of Object.entries(sources)) {
      for (const [call] of source.matchAll(/(?:localStorage|sessionStorage|storage)\.setItem\([^;]*\);/g)) {
        expect(`${path}: ${call}`).not.toMatch(/token|session(?!Storage)/i);
      }
    }
  });
});
