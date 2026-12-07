import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../src');
const css = readFileSync(resolve(root, 'brand.css'), 'utf8');
const palette = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(#[\da-f]{6});/g)].map(match => [match[1], match[2]]));

function luminance(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(part => {
    const value = parseInt(part, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}
function contrast(first, second) {
  const values = [luminance(palette[first]), luminance(palette[second])].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test('logo colors have one shared definition and primary text pairs retain readable contrast', () => {
  assert.equal(palette['brand-green'], '#37720a');
  assert.equal(palette['brand-lime'], '#9ec325');
  assert.equal(palette['brand-wine'], '#800124');
  for (const pair of [['brand-green', 'neutral-white'], ['brand-green-500', 'neutral-white'], ['brand-wine', 'neutral-white'],
    ['brand-lime', 'neutral-900'], ['neutral-400', 'neutral-white'], ['neutral-300', 'neutral-900']]) {
    assert.ok(contrast(...pair) >= 4.5, `Insufficient text contrast: ${pair.join(' / ')}`);
  }
});

test('interface components reuse brand tokens instead of introducing local color literals', () => {
  const entries = readdirSync(root, { recursive: true, withFileTypes: true });
  const declared = new Set([...css.matchAll(/--([\w-]+):/g)].map(match => match[1]));
  for (const entry of entries) {
    if (!entry.isFile() || !/\.(tsx?|css)$/.test(entry.name) || entry.name === 'brand.css') continue;
    const path = resolve(entry.parentPath, entry.name);
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /#[\da-f]{3,8}\b|rgba?\(\s*\d/i, `Local color literal in ${path}`);
    assert.doesNotMatch(source, /\$\{[^}]*\b(?:GREEN|UNI|color)\b[^}]*\}[\da-f]{2}\b|\.color\s*\+\s*['"][\da-f]{2}['"]/i,
      `Hex opacity suffix is incompatible with palette variables in ${path}`);
    for (const match of source.matchAll(/var\(--((?:brand|neutral)-[\w-]+)\)/g)) {
      assert.ok(declared.has(match[1]), `Undefined palette token ${match[1]} in ${path}`);
    }
  }
});
