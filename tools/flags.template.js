/**
 * FLAGGEN-REGISTRY  –  generiert von tools/build-flags.mjs, Daten nicht von Hand ändern.
 *
 * Jede Flagge ist ein vollständiges, eingebettetes 4:3-SVG. Es gibt bewusst keine Emoji-Flaggen:
 * iOS kennt für Kurdistan & viele Regionen keine Glyphen und zeigt dann leere Kästchen.
 *
 * Zwei Ausgabewege:
 *   flagUrl(id)            -> data:-URL für <img> in der Oberfläche (der Browser rastert selbst scharf)
 *   flagCanvas(id, höhe)   -> gerastertes Canvas für das Spielfeld, je Größenstufe einmal erzeugt und
 *                             danach nur noch kopiert (SVG pro Frame zu zeichnen wäre auf dem iPad zu teuer)
 *
 * Quellen: flag-icons (MIT, P. Lipiridis), circle-flags (MIT, HatScripts), eigene Geometrien.
 */

// [id, Name, Regionen, Suchbegriffe, SVG]
const DATA = [
/*__DATA__*/
];

export const REGIONS = [
  ['beliebt', 'Beliebt'], ['alle', 'Alle'], ['europa', 'Europa'], ['asien', 'Asien'], ['afrika', 'Afrika'],
  ['amerika', 'Amerika'], ['ozeanien', 'Ozeanien'], ['regional', 'Regional & Besondere'], ['community', 'Community'],
];

const POPULAR = ['de', 'at', 'ch', 'kurdistan', 'ps', 'tr', 'sy', 'iq', 'ir', 'lb', 'af', 'ma', 'dz', 'tn', 'eg', 'al', 'xk', 'ba', 'rs',
  'hr', 'mk', 'gr', 'it', 'es', 'pt', 'fr', 'gb', 'nl', 'pl', 'ro', 'ua', 'se', 'us', 'ca', 'mx', 'br', 'ar', 'in', 'pk', 'jp', 'kr', 'vn', 'ng', 'gh', 'so', 'er', 'au'];

/** Kleinschreibung ohne Akzente, damit „kurdistan“, „Québec“ und „turkei“ gleichermaßen gefunden werden. */
const norm = (s) => s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export const FLAGS = DATA.map(([id, name, regions, alias, svg]) => ({
  id, name, regions: regions.split(' '), svg, search: norm(`${name} ${alias} ${id}`), nameKey: norm(name),
}));
const BY_ID = new Map(FLAGS.map((f) => [f.id, f]));

export const hasFlag = (id) => BY_ID.has(id);
export const getFlag = (id) => BY_ID.get(id) || BY_ID.get('un');

/** Filtert nach Region und Suchtext. Eine Suche geht immer über alle Regionen. */
export function findFlags(query, region = 'alle') {
  const q = norm(query.trim());
  if (q) {
    const rank = (f) => (f.nameKey.startsWith(q) ? 0 : f.nameKey.includes(q) ? 1 : 2);
    return FLAGS.filter((f) => f.search.includes(q)).sort((a, b) => rank(a) - rank(b));
  }
  if (region === 'beliebt') return POPULAR.map(getFlag);
  return region === 'alle' ? FLAGS : FLAGS.filter((f) => f.regions.includes(region));
}

const urls = new Map();
export function flagUrl(id) {
  const f = getFlag(id);
  if (!urls.has(f.id)) urls.set(f.id, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(f.svg));
  return urls.get(f.id);
}

const images = new Map(); // id -> { img, ready }
const rasters = new Map(); // id@höhe -> canvas
const STEPS = [32, 64, 128, 256, 512, 1024];

/** Lädt das SVG einmal als Bild; das Promise ist erfüllt, sobald es gezeichnet werden kann. */
export function preloadFlag(id) {
  const f = getFlag(id);
  let e = images.get(f.id);
  if (!e) {
    e = { img: new Image(), ready: false };
    e.promise = new Promise((res) => {
      e.img.onload = () => { e.ready = true; res(true); };
      e.img.onerror = () => res(false);
    });
    e.img.src = flagUrl(f.id);
    images.set(f.id, e);
  }
  return e.promise;
}

/**
 * Liefert ein fertig gerastertes Canvas (4:3), dessen Höhe mindestens `px` Gerätepixel beträgt,
 * oder null, solange das SVG noch lädt. Aufrufer zeichnen dann einfach die Spielerfarbe.
 */
export function flagCanvas(id, px) {
  const f = getFlag(id);
  const h = STEPS.find((s) => s >= px) || STEPS[STEPS.length - 1];
  const key = f.id + '@' + h;
  const hit = rasters.get(key);
  if (hit) return hit;
  const e = images.get(f.id);
  if (!e || !e.ready) { preloadFlag(f.id); return null; }
  const c = document.createElement('canvas');
  c.height = h; c.width = Math.round((h * 4) / 3);
  c.getContext('2d').drawImage(e.img, 0, 0, c.width, c.height);
  rasters.set(key, c);
  return c;
}
