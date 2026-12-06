'use strict';
// Kopiuje biblioteki przeglądarkowe do src/renderer/vendor, żeby aplikacja
// (Electron i Android) działała lokalnie – bez pobierania czegokolwiek z CDN.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const nm = (...p) => path.join(root, 'node_modules', ...p);
const out = path.join(root, 'src', 'renderer', 'vendor');

const files = [
  [nm('@capacitor', 'core', 'dist', 'capacitor.js'), 'capacitor/capacitor.js'],
  [nm('@fontsource-variable', 'inter', 'files', 'inter-latin-ext-wght-normal.woff2'), 'fonts/inter-latin-ext.woff2'],
  [nm('@fontsource-variable', 'inter', 'files', 'inter-latin-wght-normal.woff2'), 'fonts/inter-latin.woff2'],
  [nm('@fontsource-variable', 'geist', 'files', 'geist-latin-ext-wght-normal.woff2'), 'fonts/geist-latin-ext.woff2'],
  [nm('@fontsource-variable', 'geist', 'files', 'geist-latin-wght-normal.woff2'), 'fonts/geist-latin.woff2'],
  [nm('@fontsource-variable', 'doto', 'files', 'doto-latin-ext-wght-normal.woff2'), 'fonts/doto-latin-ext.woff2'],
  [nm('@fontsource-variable', 'doto', 'files', 'doto-latin-wght-normal.woff2'), 'fonts/doto-latin.woff2'],
  [nm('@fontsource', 'space-mono', 'files', 'space-mono-latin-ext-400-normal.woff2'), 'fonts/space-mono-latin-ext.woff2'],
  [nm('@fontsource', 'space-mono', 'files', 'space-mono-latin-400-normal.woff2'), 'fonts/space-mono-latin.woff2']
];

let copied = 0;
const missing = [];
for (const [src, rel] of files) {
  const dst = path.join(out, rel);
  if (!fs.existsSync(src)) { missing.push(path.relative(root, src)); continue; }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  copied++;
}
console.log(`[copy-vendor] skopiowano ${copied} plików do src/renderer/vendor`);
if (missing.length) {
  console.warn('[copy-vendor] brak plików (uruchom npm install):\n  ' + missing.join('\n  '));
  if (process.env.CI) process.exit(1);
}
