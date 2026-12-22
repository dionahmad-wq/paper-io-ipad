/**
 * Erzeugt src/flags.js aus MIT-lizenzierten SVG-Paketen plus eigenen Geometrien.
 * Nur nötig, wenn Flaggen ergänzt oder geändert werden; das Spiel selbst hat keinen Build-Schritt.
 *
 *   npm i --no-save flag-icons circle-flags svgo
 *   node tools/build-flags.mjs [Pfad/zu/node_modules]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const NM = path.resolve(process.argv[2] || 'node_modules');
const require = createRequire(path.join(NM, 'x.js'));
const { optimize } = require('svgo');
const iso = JSON.parse(fs.readFileSync(path.join(NM, 'flag-icons/country.json')));
const W = 640, H = 480;

// ---------- Hilfen für selbst gezeichnete Flaggen ----------
const svg = (b) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${b}</svg>`;
const rect = (x, y, w, h, f) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"/>`;
const hs = (...c) => c.map((f, i) => rect(0, (i * H) / c.length, W, H / c.length + (i < c.length - 1 ? 1 : 0), f)).join('');
const hw = (list) => { const sum = list.reduce((a, [, n]) => a + n, 0); let y = 0;
  return list.map(([f, n]) => { const h = (n / sum) * H, r = rect(0, y, W, h + 0.5, f); y += h; return r; }).join(''); };
const star = (cx, cy, r, f, extra = '', n = 5, inner = 0.382, rot = -90) => { const p = [];
  for (let i = 0; i < n * 2; i++) { const a = ((rot + (i * 180) / n) * Math.PI) / 180, q = i % 2 ? r * inner : r;
    p.push(`${(cx + q * Math.cos(a)).toFixed(1)},${(cy + q * Math.sin(a)).toFixed(1)}`); }
  return `<polygon points="${p.join(' ')}" fill="${f}" ${extra}/>`; };

// Rauten: blaue Rhomben auf dem Gitter, die weißen Zwischenräume ergeben automatisch das Gegenmuster
const bavaria = () => { let s = ''; for (let j = -1; j < 6; j++) for (let i = -1; i < 12; i++) { const x = i * 92, y = j * 124; s += `M${x} ${y - 62}l46 62-46 62-46-62z`; }
  return rect(0, 0, W, H, '#fff') + `<path transform="skewX(12)translate(-110 20)" fill="#0098d4" d="${s}"/>`; };
const checker = () => { let s = rect(0, 0, W, H, '#fff'); for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2 === 0) s += rect(x * 80, y * 80, 80, 80, '#111'); return s; };
const roma = () => { let s = hs('#0057b8', '#009a44') + `<g fill="none" stroke="#d50032"><circle cx="320" cy="240" r="92" stroke-width="16"/>`;
  for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8; s += `<path stroke-width="7" d="M320 240L${(320 + 88 * Math.cos(a)).toFixed(1)} ${(240 + 88 * Math.sin(a)).toFixed(1)}"/>`; }
  return s + '</g><circle cx="320" cy="240" r="16" fill="#d50032"/>'; };
const westPapua = () => { let s = ''; for (let i = 0; i < 13; i++) s += rect(0, (i * H) / 13, W, H / 13 + 0.5, i % 2 ? '#fff' : '#0a3a8c'); return s + rect(0, 0, 213, H, '#c8102e') + star(106, 240, 88, '#fff'); };
const estelada = () => { let s = rect(0, 0, W, H, '#fcdd09'); for (let i = 0; i < 4; i++) s += rect(0, ((i * 2 + 1) * H) / 9, W, H / 9, '#da121a'); return s + '<path fill="#0f47af" d="M0 0l370 240L0 480z"/>' + star(125, 240, 78, '#fff'); };
const pirate = () => rect(0, 0, W, H, '#111') + `<g stroke="#fff" stroke-width="30" stroke-linecap="round"><path d="M190 300l260 110M450 300L190 410"/></g>
<g fill="#fff"><circle cx="186" cy="288" r="19"/><circle cx="174" cy="312" r="19"/><circle cx="454" cy="288" r="19"/><circle cx="466" cy="312" r="19"/><circle cx="186" cy="422" r="19"/><circle cx="174" cy="398" r="19"/><circle cx="454" cy="422" r="19"/><circle cx="466" cy="398" r="19"/>
<path d="M320 60c-78 0-122 50-122 116 0 44 20 70 50 86v44c0 14 10 24 24 24h96c14 0 24-10 24-24v-44c30-16 50-42 50-86 0-66-44-116-122-116z"/></g>
<g fill="#111"><circle cx="272" cy="190" r="31"/><circle cx="368" cy="190" r="31"/><path d="M320 222l18 36h-36z"/><path d="M290 290h8v40h-8zM316 290h8v40h-8zM342 290h8v40h-8z"/></g>`;
const peace = () => rect(0, 0, W, H, '#2f7de1') + '<g fill="none" stroke="#fff" stroke-width="30"><circle cx="320" cy="240" r="150"/><path d="M320 90v300M320 240L214 346M320 240l106 106"/></g>';
const crescent = (cx, cy, r, bg, fg) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fg}"/><circle cx="${cx + r * 0.26}" cy="${cy}" r="${r * 0.8}" fill="${bg}"/>`;

// Schriftzug aus der saudischen Flagge (flag-icons), ohne Schwert: Ausschnitt oberhalb von y = 250, vergrößert und zentriert
const schahada = () => { const src = fs.readFileSync(path.join(NM, 'flag-icons/flags/4x3/sa.svg'), 'utf8');
  const script = src.match(/<path fill="#[^>]*\/>/g).slice(1).join('').replaceAll('#165d31', '#0b7a3b'); // [0] ist der Hintergrund
  return rect(0, 0, W, H, '#0b7a3b') + `<clipPath id="k"><path d="M100 90h440v160H100z"/></clipPath><g transform="translate(320 240)scale(1.5)translate(-318 -178)"><g clip-path="url(#k)"><g fill-rule="evenodd" transform="translate(80)scale(.9375)">${script}</g></g></g>`; };

// Kategorien: europa asien afrika amerika ozeanien regional community
const OWN = [
  ['rojava', 'Rojava', 'regional asien', 'Kurdistan Westkurdistan Nordsyrien', hs('#fcdd09', '#e31e24', '#00963f')],
  ['amazigh', 'Amazigh (Berber)', 'regional afrika', 'Berber Kabylei Tamazgha Rif', hs('#0090da', '#8fd400', '#ffe000') +
    '<g fill="none" stroke="#e4002b" stroke-width="30"><path d="M320 78v324"/><path d="M218 96c0 78 42 116 102 116s102-38 102-116"/><path d="M218 384c0-78 42-116 102-116s102 38 102 116"/></g>'],
  ['azawad', 'Azawad', 'regional afrika', 'Tuareg Mali', hs('#00a651', '#ed1c24', '#111') + '<path fill="#ffde00" d="M0 0l260 240L0 480z"/>'],
  ['roma', 'Roma', 'regional community', 'Sinti Romani', roma()],
  ['west-papua', 'Westpapua', 'regional ozeanien', 'Morgenstern Papua', westPapua()],
  ['estelada', 'Katalonien (Estelada)', 'regional europa', 'Catalunya', estelada()],
  ['bayern', 'Bayern', 'regional europa', 'Deutschland Bundesland Freistaat', bavaria()],
  ['bw', 'Baden-Württemberg', 'regional europa', 'Deutschland Bundesland Schwaben', hs('#111', '#ffcc00')],
  ['hessen', 'Hessen', 'regional europa', 'Deutschland Bundesland', hs('#e4002b', '#fff')],
  ['nrw', 'Nordrhein-Westfalen', 'regional europa', 'Deutschland Bundesland NRW', hs('#009036', '#fff', '#e4002b')],
  ['sachsen', 'Sachsen', 'regional europa', 'Deutschland Bundesland Freistaat', hs('#fff', '#008a3e')],
  ['sh-de', 'Schleswig-Holstein', 'regional europa', 'Deutschland Bundesland', hs('#003d8f', '#fff', '#d4213d')],
  ['thueringen', 'Thüringen', 'regional europa', 'Deutschland Bundesland Freistaat', hs('#fff', '#e4002b')],
  ['schonen', 'Schonen', 'regional europa', 'Skåne Schweden', rect(0, 0, W, H, '#d21034') + rect(185, 0, 88, H, '#fecc02') + rect(0, 196, W, 88, '#fecc02')],
  ['suedossetien', 'Südossetien', 'regional asien', 'Nordossetien Alanien', hs('#fff', '#e4002b', '#ffd500')],
  ['yugoslavia', 'Jugoslawien (1946–1992)', 'regional europa', 'historisch SFRJ', hs('#003893', '#fff', '#de0000') + star(320, 240, 150, '#de0000', 'stroke="#fcd115" stroke-width="13"')],
  ['syria-1980', 'Syrien (1980–2024)', 'regional asien', 'historisch', hs('#ce1126', '#fff', '#000') + star(200, 246, 62, '#007a3d') + star(440, 246, 62, '#007a3d')],
  ['south-vietnam', 'Südvietnam (1949–1975)', 'regional asien', 'historisch Vietnam', rect(0, 0, W, H, '#ffdd00') + rect(0, 156, W, 34, '#e4002b') + rect(0, 223, W, 34, '#e4002b') + rect(0, 290, W, 34, '#e4002b')],
  ['ottoman', 'Osmanisches Reich', 'regional asien europa', 'historisch Türkei', rect(0, 0, W, H, '#c8102e') + crescent(250, 240, 130, '#c8102e', '#fff') + star(400, 240, 62, '#fff', '', 5, 0.382, 180)],
  ['schahada', 'Schahada', 'regional community', 'Shahada Islam Kalima Tauhid Muslim Glaubensbekenntnis', schahada()],
  ['pride', 'Regenbogen', 'community', 'Pride LGBTQ queer', hs('#e40303', '#ff8c00', '#ffed00', '#008026', '#24408e', '#732982')],
  ['trans', 'Transgender', 'community', 'Pride LGBTQ', hs('#5bcefa', '#f5a9b8', '#fff', '#f5a9b8', '#5bcefa')],
  ['bi', 'Bisexuell', 'community', 'Pride LGBTQ', hw([['#d60270', 2], ['#9b4f96', 1], ['#0038a8', 2]])],
  ['pan', 'Pansexuell', 'community', 'Pride LGBTQ', hs('#ff218c', '#ffd800', '#21b1ff')],
  ['lesbian', 'Lesbisch', 'community', 'Pride LGBTQ', hs('#d52d00', '#ff9a56', '#fff', '#d362a4', '#a30262')],
  ['nonbinary', 'Nichtbinär', 'community', 'Pride LGBTQ enby', hs('#fcf434', '#fff', '#9c59d1', '#2c2c2c')],
  ['ace', 'Asexuell', 'community', 'Pride LGBTQ', hs('#000', '#a3a3a3', '#fff', '#800080')],
  ['peace', 'Frieden', 'community', 'Peace', peace()],
  ['esperanto', 'Esperanto', 'community', 'Sprache', rect(0, 0, W, H, '#009a00') + rect(0, 0, 240, 240, '#fff') + star(120, 124, 92, '#009a00')],
  ['pirate', 'Piratenflagge', 'community', 'Jolly Roger Totenkopf', pirate()],
  ['checker', 'Zielflagge', 'community', 'Rennen Racing', checker()],
];

// circle-flags: s = auf 4:3 strecken (Streifen/Felder), c = zuschneiden (Embleme),
// f / l = ganz einpassen auf rotem Grund, zentriert bzw. links
const CIRCLE = [
  ['artsakh', 'Arzach (Bergkarabach)', 'regional asien', 's', 'Artsakh Karabach Armenien'], ['ge-ab', 'Abchasien', 'regional asien', 's', ''],
  ['northern_cyprus', 'Nordzypern', 'regional europa asien', 's', 'KKTC Türkei'], ['transnistria', 'Transnistrien', 'regional europa', 's', ''],
  ['somaliland', 'Somaliland', 'regional afrika', 's', ''], ['tz-zanzibar', 'Sansibar', 'regional afrika', 's', 'Tansania'],
  ['cn-xz', 'Tibet', 'regional asien', 's', ''], ['cn-xj', 'Ostturkestan (Uiguren)', 'regional asien', 'c', 'Uyghur Xinjiang'],
  ['ru-ce', 'Tschetschenien', 'regional europa', 's', 'Russland Kaukasus'], ['ru-da', 'Dagestan', 'regional europa', 's', 'Russland Kaukasus'],
  ['ru-ta', 'Tatarstan', 'regional europa', 's', 'Russland Tataren'], ['by-historical', 'Belarus (Weiß-Rot-Weiß)', 'regional europa', 's', 'historisch Opposition'],
  ['fr-bre', 'Bretagne', 'regional europa', 's', 'Frankreich'], ['fr-20r', 'Korsika', 'regional europa', 'c', 'Frankreich'], ['occitania', 'Okzitanien', 'regional europa', 'f', 'Frankreich'],
  ['it-82', 'Sizilien', 'regional europa', 'c', 'Italien Sicilia'], ['it-88', 'Sardinien', 'regional europa', 's', 'Italien Sardegna'], ['it-25', 'Lombardei', 'regional europa', 'c', 'Italien'],
  ['es-vc', 'Valencia', 'regional europa', 's', 'Spanien'], ['es-ib', 'Balearen', 'regional europa', 's', 'Spanien Mallorca Ibiza'], ['es-ar', 'Aragonien', 'regional europa', 's', 'Spanien'],
  ['gb-con', 'Cornwall', 'regional europa', 'c', 'Großbritannien'], ['gb-ork', 'Orkney', 'regional europa', 's', 'Schottland'], ['nl-fr', 'Friesland', 'regional europa', 'c', 'Niederlande'],
  ['sami', 'Sápmi (Samen)', 'regional europa', 'c', 'Lappland'], ['ca-qc', 'Québec', 'regional amerika', 's', 'Kanada'], ['ca-bc', 'British Columbia', 'regional amerika', 's', 'Kanada'],
  ['us-ca', 'Kalifornien', 'regional amerika', 's', 'USA California'], ['us-tx', 'Texas', 'regional amerika', 's', 'USA'], ['us-hi', 'Hawaii', 'regional amerika ozeanien', 's', 'USA'],
  ['us-nm', 'New Mexico', 'regional amerika', 'c', 'USA'], ['wiphala', 'Wiphala (Anden)', 'regional amerika', 's', 'Indigene Aymara Bolivien Peru'],
  ['au-aboriginal', 'Aborigines', 'regional ozeanien', 'c', 'Australien Indigene'], ['au-torres_strait_islands', 'Torres-Strait-Inseln', 'regional ozeanien', 'c', 'Australien'],
  ['maori', 'Māori (Tino Rangatiratanga)', 'regional ozeanien', 'c', 'Neuseeland'],
  ['et-ti', 'Tigray', 'regional afrika', 's', 'Äthiopien'], ['et-or', 'Oromia', 'regional afrika', 's', 'Äthiopien Oromo'], ['et-am', 'Amhara', 'regional afrika', 's', 'Äthiopien'],
  ['soviet_union', 'Sowjetunion', 'regional europa asien', 'l', 'historisch UdSSR'], ['sealand', 'Sealand', 'regional europa', 's', 'Mikronation'],
];

// Nicht-ISO-Einträge aus flag-icons
const EXTRA = {
  'iq-kr': ['Kurdistan', 'asien regional', 'Ala Kurdistan Kurdistana Kurden Kurdish Hewlêr Erbil'],
  xk: ['Kosovo', 'europa', 'Kosova'], 'gb-eng': ['England', 'europa regional', 'Großbritannien'], 'gb-sct': ['Schottland', 'europa regional', 'Großbritannien Scotland'],
  'gb-wls': ['Wales', 'europa regional', 'Großbritannien'], 'gb-nir': ['Nordirland', 'europa regional', 'Großbritannien'],
  'es-ct': ['Katalonien', 'europa regional', 'Spanien Catalunya'], 'es-pv': ['Baskenland', 'europa regional', 'Spanien Euskadi'], 'es-ga': ['Galicien', 'europa regional', 'Spanien'],
  ic: ['Kanarische Inseln', 'afrika europa regional', 'Spanien Teneriffa'], 'pt-20': ['Azoren', 'europa regional', 'Portugal'], 'pt-30': ['Madeira', 'europa regional', 'Portugal'],
  'bq-bo': ['Bonaire', 'amerika regional', ''], 'bq-se': ['Sint Eustatius', 'amerika regional', ''], 'sh-ac': ['Ascension', 'afrika regional', ''], 'sh-ta': ['Tristan da Cunha', 'afrika regional', ''], 'sh-hl': ['St. Helena (Insel)', 'afrika regional', ''],
  eu: ['Europäische Union', 'community europa', 'EU'], un: ['Vereinte Nationen', 'community', 'UN UNO'], arab: ['Arabische Liga', 'community asien afrika', ''],
  afu: ['Afrikanische Union', 'community afrika', 'AU'], asean: ['ASEAN', 'community asien', ''], nato: ['NATO', 'community', ''], eac: ['Ostafrikanische Gemeinschaft', 'community afrika', 'EAC'],
  cefta: ['CEFTA', 'community europa', ''], pc: ['Pazifische Gemeinschaft', 'community ozeanien', ''],
};
const CONT = { Europe: 'europa', Asia: 'asien', Africa: 'afrika', Oceania: 'ozeanien', 'North America': 'amerika', 'South America': 'amerika', Antarctica: 'regional' };
const BOTH = { tr: 'europa asien', ru: 'europa asien', cy: 'europa asien', ge: 'asien europa', am: 'asien europa', az: 'asien europa', kz: 'asien europa', eg: 'afrika asien' };
const NAMES = { ps: 'Palästina', cd: 'DR Kongo', cg: 'Republik Kongo', hk: 'Hongkong', mo: 'Macau' };
const ALIAS = { ps: 'Palestine Falastin Filistin Gaza Westjordanland', us: 'USA Amerika America', gb: 'Großbritannien England UK Britain', nl: 'Holland', ch: 'Schweiz Suisse', tr: 'Türkiye Turkey', ae: 'VAE Emirate Dubai',
  cz: 'Tschechei', mm: 'Burma', ir: 'Persien', by: 'Weißrussland', ci: 'Elfenbeinküste', kr: 'Korea', cd: 'Kongo', cg: 'Kongo', mk: 'Mazedonien', al: 'Shqipëria', ba: 'Bosna', eh: 'Sahraui' };
const de = new Intl.DisplayNames(['de'], { type: 'region' }), en = new Intl.DisplayNames(['en'], { type: 'region' });

const out = [];
const add = (id, name, reg, alias, src) => {
  // svgo kürzt Pfade; schwere Wappen vertragen eine Nachkommastelle, ohne bei Badge-Größe sichtbar zu leiden.
  let data = src;
  for (const p of src.length > 14000 ? [1] : [2]) data = optimize(data, { multipass: true, floatPrecision: p, plugins: [{ name: 'preset-default', params: { overrides: { convertPathData: { floatPrecision: p }, convertTransform: { floatPrecision: 5, transformPrecision: 7 }, cleanupNumericValues: { floatPrecision: p === 1 ? 2 : p } } } }] }).data;
  // Explizite width/height: Safari liefert sonst für SVG-Bilder die Größe 0 und drawImage zeichnet nichts.
  data = data.replace(/^<svg([^>]*)>/, (m, a) => `<svg${a.replace(/ (width|height|id|class)="[^"]*"/g, '')} width="${W}" height="${H}">`);
  out.push([id, name, reg, alias, data]);
};

for (const c of iso) {
  if (c.code === 'xx' || c.code === 'cp' || c.code === 'dg') continue;
  const file = fs.readFileSync(path.join(NM, `flag-icons/flags/4x3/${c.code}.svg`), 'utf8');
  if (EXTRA[c.code]) { const [n, r, a] = EXTRA[c.code]; add(c.code === 'iq-kr' ? 'kurdistan' : c.code, n, r, a, file); continue; }
  if (!c.iso) throw new Error('Nicht zugeordnet: ' + c.code);
  const cc = c.code.toUpperCase();
  add(c.code, NAMES[c.code] || de.of(cc), BOTH[c.code] || CONT[c.continent] || 'regional', [en.of(cc), ALIAS[c.code] || ''].join(' ').trim(), file);
}
for (const [f, name, reg, mode, alias] of CIRCLE) {
  let s = fs.readFileSync(path.join(NM, `circle-flags/flags/${f}.svg`), 'utf8');
  // Kreis-Maske entfernen, Rest auf 4:3 bringen
  const inner = s.replace(/<mask id="a">[\s\S]*?<\/mask>/, '').replace(/ mask="url\(#a\)"/, '').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const t = { s: 'scale(1.25 .9375)', c: 'translate(0 -80)scale(1.25)', f: 'translate(80)scale(.9375)', l: 'scale(.9375)' }[mode];
  add('r-' + f.replace(/_/g, '-'), name, reg, alias, svg((/[fl]/.test(mode) ? rect(0, 0, W, H, '#d80027') : '') + `<g transform="${t}">${inner}</g>`));
}
for (const [id, name, reg, alias, body] of OWN) add('x-' + id, name, reg, alias, svg(body));

const ids = new Set(out.map((o) => o[0]));
if (ids.size !== out.length) throw new Error('Doppelte Flaggen-ID');
for (const id of ['ps', 'kurdistan']) if (!ids.has(id)) throw new Error('Pflichtflagge fehlt: ' + id);
const isoN = iso.filter((c) => c.iso).length;
out.sort((a, b) => a[1].localeCompare(b[1], 'de'));
const tpl = fs.readFileSync(new URL('./flags.template.js', import.meta.url), 'utf8');
const data = out.map((o) => JSON.stringify(o)).join(',\n');
fs.writeFileSync(new URL('../src/flags.js', import.meta.url), tpl.replace('/*__DATA__*/', () => data));
console.log(`${out.length} Flaggen (${isoN} ISO), ${(data.length / 1024).toFixed(0)} KB; größte: ` + [...out].sort((a, b) => b[4].length - a[4].length).slice(0, 6).map((o) => o[0] + ' ' + (o[4].length >> 10) + 'K').join(', '));
if (process.env.DUMP) for (const o of out) fs.writeFileSync(path.join(process.env.DUMP, o[0] + '.svg'), o[4]);
