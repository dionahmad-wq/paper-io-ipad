/**
 * Baut die englische CrazyGames-Fassung nach dist/crazygames/ und packt sie als dist/wimpelo-crazygames.zip.
 *   node tools/build-crazygames.mjs
 * Der Quelltext bleibt deutsch und unverändert. Fehlt eine Übersetzung oder passt eine nicht mehr, bricht der Bau ab.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { FLAG, TEXT } from './crazygames/en.mjs';

const root = path.resolve(import.meta.dirname, '..'), dist = path.join(root, 'dist'), out = path.join(dist, 'crazygames'), zip = path.join(dist, 'wimpelo-crazygames.zip');
const files = { 'vendor/peerjs.min.js': null, 'icons/icon-180.png': null, 'THIRD_PARTY.md': null, 'src/styles.css': null, 'index.html': null };
for (const f of fs.readdirSync(path.join(root, 'src'))) files['src/' + f] = null;
const text = (f) => fs.readFileSync(path.join(root, f), 'utf8');
/** Schneidet genau ein Stück heraus. */
const cut = (s, re, by = '') => { const m = s.match(new RegExp(re.source, re.flags + 'g')); if (m?.length !== 1) throw new Error(`${m?.length || 0} Treffer für ${re}`); return s.replace(re, by); };

for (const f of Object.keys(files)) {
  if (/\.png$|vendor|\.md$/.test(f)) { files[f] = fs.readFileSync(path.join(root, f)); continue; }
  let s = f === 'src/platform.js' || f === 'src/ads.js' ? text('tools/crazygames/' + path.basename(f)) : text(f);
  if (f === 'index.html') {
    s = cut(s, /<link rel="manifest"[^>]*>\n/); s = cut(s, /<link rel="apple-touch-icon"[^>]*>\n/);
    s = s.replace(/<meta name="(apple-)?mobile-web-app[^>]*>\n/g, '');
    s = cut(s, / *<button class="btn soft" id="account"><\/button>\n/); s = cut(s, / *<button[^>]*id="pLogin">.*\n/); s = cut(s, / *<div class="row version">.*\n/);
    s = cut(s, /<div class="veil" id="dlgAccount"[\s\S]*?\n<\/div><\/div>\n/); s = cut(s, /<div class="veil" id="dlgAdmin"[\s\S]*?\n<\/div><\/div>\n/); s = cut(s, /<div class="veil" id="dlgAd"[\s\S]*?\n<\/div><\/div>\n/);
    s = s.replace(/<!--.*?-->\n/g, '');
    s = cut(s, /(?=<link rel="stylesheet")/, '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>\n');
  }
  if (f === 'src/ui.js') { // Konto und Update-Knopf gibt es dort nicht
    s = cut(s, /\/\*\* Holt garantiert[\s\S]*?\n}\n/); s = cut(s, /  if \(!platform\.portal\) initUpdate\(\);\n/); s = cut(s, /  if \(!platform\.portal\) \$\('pLogin'\).*\n|(?<=\.hidden = first;) if \(!platform\.portal\) \$\('pLogin'\).*(?=\n)/);
    s = cut(s, /function syncAccount\([\s\S]*?\n}\n/, 'function syncAccount() {}\n'); s = cut(s, /function initAccount\(\) {[\s\S]*?\n}\n/, 'function initAccount() {}\n'); s = cut(s, /import \* as account.*\n/);
    s = cut(s, /import \* as admin.*\n/); s = cut(s, /function initAdmin\(\) {[\s\S]*?\n}\n/, 'function initAdmin() {}\n'); s = cut(s, /(?<=import { )ADMIN_HAT, /);
  }
  for (const [de, en] of TEXT[f] || []) { if (!s.includes(de)) throw new Error(`${f}: Text nicht gefunden: ${de}`); s = s.replaceAll(de, en); }
  if (f === 'src/flags.js') {
    const names = new Intl.DisplayNames('en', { type: 'region' }), start = s.indexOf('const DATA = [\n') + 15, end = s.indexOf('\n];', start);
    const rows = s.slice(start, end).trim().split('\n').map((l) => JSON.parse(l.replace(/,$/, '')));
    for (const r of rows) {
      const en = FLAG[r[0]] || (/^[a-z]{2}$/.test(r[0]) ? names.of(r[0].toUpperCase()) : null);
      if (!en || (en.toLowerCase() === r[0] && !FLAG[r[0]])) throw new Error('Flagge ohne englischen Namen: ' + r[0]);
      r[3] = `${r[1]} ${r[3]}`.trim(); r[1] = en; // der deutsche Name bleibt Suchbegriff
    }
    rows.sort((a, b) => a[1].localeCompare(b[1], 'en'));
    s = s.slice(0, start) + rows.map((r) => JSON.stringify(r) + ',').join('\n') + s.slice(end);
  }
  files[f] = s;
}
delete files['src/account.js']; delete files['src/admin.js'];

// Kein deutscher Text darf übrig bleiben: Zeichenketten und HTML-Text ohne Kommentare prüfen
const GERMAN = /[äöüßÄÖÜ]|\b(der|die|das|und|nicht|ist|dein|deine|du|mit|für|noch|kein|keine|wird|zum|zur|ein|eine|von)\b/i;
for (const [f, s] of Object.entries(files)) {
  if (typeof s !== 'string' || f.endsWith('.css')) continue;
  const bare = f.endsWith('.html') ? s : s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/(^|[^:'"])\/\/ .*$/gm, '$1');
  bare.split('\n').forEach((l) => {
    if (f === 'src/flags.js' && l.startsWith('["')) return;
    for (const m of f.endsWith('.html') ? [l] : l.match(/'(?:[^'\\]|\\.)*'|`[^`]*`/g) || []) if (GERMAN.test(m) && !/^'(de|die)'$/.test(m)) throw new Error(`Noch deutsch in ${f}: ${m.slice(0, 160)}`);
  });
}

fs.rmSync(out, { recursive: true, force: true }); fs.rmSync(zip, { force: true });
for (const [f, s] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true }); fs.writeFileSync(path.join(out, f), s); }
execFileSync('zip', ['-qr', zip, '.'], { cwd: out });
const total = Object.values(files).reduce((a, s) => a + Buffer.byteLength(s), 0);
console.log(`${Object.keys(files).length} Dateien, ${(total / 1e6).toFixed(1)} MB (ZIP ${(fs.statSync(zip).size / 1e6).toFixed(1)} MB) -> ${path.relative(root, zip)}`);
