// Test helper: inject the app's real stylesheets into jsdom so getComputedStyle sees the cascade
// (jsdom resolves selectors and declared values, but not layout, var() or rem).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

const root = join(process.cwd(), 'src'); // vitest runs from mobile/
const walk = dir => readdirSync(dir).flatMap(name => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : [path]; });
export const stylesheetFiles = () => walk(root).filter(path => path.endsWith('.css') && !path.includes('node_modules')).sort();
export function injectAppCss() {
  const style = document.createElement('style');
  style.dataset.appCss = '';
  style.textContent = stylesheetFiles().map(file => readFileSync(file, 'utf8').replace(/@import[^;]+;/g, '').replace(/@font-face\s*\{[^}]*\}/g, '')).join('\n');
  document.head.append(style);
  return () => style.remove();
}
