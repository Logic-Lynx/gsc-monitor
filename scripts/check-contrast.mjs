// Checks WCAG 2.2 AA contrast (4.5:1 text, 3:1 UI) for the token pairs the UI
// actually uses, in light and dark mode. Run: node scripts/check-contrast.mjs
import { readFileSync } from 'node:fs';
import { contrast, oklchToSrgb } from './oklch.mjs';

const css = readFileSync(new URL('../src/ui/tokens.css', import.meta.url), 'utf8');
function tokens(block) {
  const out = {};
  for (const m of block.matchAll(/--([\w-]+):\s*oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)/g)) out[m[1]] = oklchToSrgb(+m[2], +m[3], +m[4]);
  return out;
}
const light = tokens(css.slice(0, css.indexOf('@media (prefers-color-scheme: dark)')));
const dark = { ...light, ...tokens(css.slice(css.indexOf('@media (prefers-color-scheme: dark)'))) };

const pairs = [
  ['text', 'bg', 4.5], ['text', 'surface', 4.5], ['text-muted', 'bg', 4.5], ['text-muted', 'surface', 4.5], ['text-muted', 'surface-2', 4.5],
  ['accent', 'surface', 4.5], ['accent', 'bg', 4.5], ['on-accent', 'accent', 4.5], ['on-accent', 'accent-strong', 4.5],
  ['gain', 'surface', 4.5], ['gain', 'gain-soft', 4.5], ['drop-text', 'surface', 4.5], ['drop-text', 'drop-soft', 4.5],
  ['warn-text', 'warn-soft', 4.5], ['warn-text', 'surface', 4.5], ['drop-text', 'surface-2', 4.5], ['gain', 'surface-2', 4.5], ['text', 'accent-soft', 4.5], ['text', 'drop-soft', 4.5],
  ['drop', 'surface', 3], ['focus', 'bg', 3], ['accent', 'surface-2', 3],
];
let failed = 0;
for (const [name, t] of [['light', light], ['dark', dark]]) {
  for (const [fg, bg, min] of pairs) {
    const r = contrast(t[fg], t[bg]);
    const ok = r >= min;
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(5)} ${fg} on ${bg}: ${r.toFixed(2)} (min ${min})`);
  }
}
process.exit(failed ? 1 : 0);
