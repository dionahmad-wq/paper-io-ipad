/**
 * RENDERER  –  zeichnet den Zustand der Engine, verändert ihn aber nie.
 *
 * Statisches wird zwischengespeichert:
 *   - Flächenumrisse als Path2D, neu berechnet nur wenn sich `player.contour` ändert
 *   - Musterkacheln und Flaggen-Badges als Offscreen-Canvas
 *   - Mini-Karte als kleines Pixelbild
 */
import { HEAD_R, TRAIL_W } from './engine.js';
import { flagCanvas } from './flags.js';

export const COLORS = ['#ff5a5f', '#ff8736', '#f7b11d', '#8fc53a', '#2fb36c', '#12ada0', '#22aee3', '#3a7bf0', '#5c5ce8', '#9254e6', '#cf49c2', '#fb669d', '#a8704a', '#586a86'];
export const PATTERNS = [['solid', 'Einfarbig'], ['stripes', 'Streifen'], ['dots', 'Punkte'], ['checks', 'Karo'], ['zigzag', 'Zickzack'], ['waves', 'Wellen'], ['flag', 'Flaggen-Akzent']];

const FLOOR = '#f3f5fa', FLOOR_LINE = '#e4e8f1', OUTSIDE = '#c9d1e0', INK = '#1c2340';

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const toneCache = new Map();
/** Haupt-, Rand- und Spurton einer Spielerfarbe. */
export function tones(c) {
  if (!toneCache.has(c)) toneCache.set(c, { main: c, dark: mix(c, INK, 0.34), trail: mix(c, '#ffffff', 0.42), light: mix(c, '#ffffff', 0.2) });
  return toneCache.get(c);
}

// ------------------------------------------------------------------ Umrisse

let outBits = null, bitSize = 0;

/**
 * Wandelt Rasterzellen in glatte Umrisse um. Läuft die Zellkanten im Uhrzeigersinn ab, nimmt die
 * Kantenmitten (aus Treppen werden so Schrägen) und glättet dreimal mit [1 2 1]/4. Benachbarte
 * Gebiete teilen dieselben Kanten und erhalten daher deckungsgleiche Kurven ohne Spalt.
 */
export function traceCells(inside, w, h) {
  const vw = w + 1, size = vw * (h + 1);
  if (bitSize < size) { outBits = new Uint8Array(size); bitSize = size; }
  const starts = [];
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0, c = 0; y < h; y++) for (let x = 0; x < w; x++, c++) {
    if (!inside(c)) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    const v = y * vw + x;
    if (y === 0 || !inside(c - w)) { outBits[v] |= 1; starts.push(v); }
    if (x === w - 1 || !inside(c + 1)) outBits[v + 1] |= 2;
    if (y === h - 1 || !inside(c + w)) outBits[v + vw + 1] |= 4;
    if (x === 0 || !inside(c - 1)) outBits[v + vw] |= 8;
  }
  const step = [1, vw, -1, -vw], path = new Path2D();
  for (const s of starts) {
    if (!(outBits[s] & 1)) continue;
    let v = s, d = 0, xs = [], ys = [];
    const pin = new Set();
    do {
      outBits[v] &= ~(1 << d);
      const vx = v % vw, vy = (v / vw) | 0;
      xs.push(vx + (d === 0 ? 0.5 : d === 2 ? -0.5 : 0)); ys.push(vy + (d === 1 ? 0.5 : d === 3 ? -0.5 : 0));
      v += step[d];
      // Rechts abbiegen zuerst: diagonal berührende Zellen bleiben getrennte Umrisse (4er-Nachbarschaft)
      const b = outBits[v];
      const nd = b & (1 << ((d + 1) & 3)) ? (d + 1) & 3 : b & (1 << d) ? d : (d + 3) & 3;
      const nx = v % vw, ny = (v / vw) | 0;
      if (nd !== d && (nx === 0 || nx === w) && (ny === 0 || ny === h)) { pin.add(xs.length); xs.push(nx); ys.push(ny); } // Arena-Ecke bleibt eckig
      d = nd;
    } while (outBits[v] & (1 << d));
    const n = xs.length;
    for (let pass = 0; pass < 3; pass++) {
      const ax = new Array(n), ay = new Array(n);
      for (let i = 0; i < n; i++) {
        const a = i ? i - 1 : n - 1, b = i < n - 1 ? i + 1 : 0;
        if (pin.has(i)) { ax[i] = xs[i]; ay[i] = ys[i]; continue; }
        ax[i] = (xs[a] + 2 * xs[i] + xs[b]) / 4; ay[i] = (ys[a] + 2 * ys[i] + ys[b]) / 4;
      }
      xs = ax; ys = ay;
    }
    let first = true;
    for (let i = 0; i < n; i++) {
      const a = i ? i - 1 : n - 1, b = i < n - 1 ? i + 1 : 0;
      if (!pin.has(i) && Math.abs((xs[i] - xs[a]) * (ys[b] - ys[i]) - (ys[i] - ys[a]) * (xs[b] - xs[i])) < 1e-4) continue; // Gerade ausdünnen
      if (first) { path.moveTo(xs[i], ys[i]); first = false; } else path.lineTo(xs[i], ys[i]);
    }
    path.closePath();
  }
  return { path, x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

// ------------------------------------------------------------------ Kacheln & Badges

const newCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const roundRect = (g, x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };

const PX = 24; // Kachelpixel pro Welteinheit
const tileCache = new Map();
/** Musterkachel; null, solange die Flagge noch lädt (dann wird einfarbig gezeichnet). */
export function patternTile(pattern, color, flag) {
  if (pattern === 'solid' || !pattern) return null;
  const key = pattern + color + (pattern === 'flag' ? flag : '');
  if (tileCache.has(key)) return tileCache.get(key);
  const U = pattern === 'flag' ? [13, 11] : [6, 6], c = newCanvas(U[0] * PX, U[1] * PX), g = c.getContext('2d');
  const W = c.width, H = c.height;
  g.fillStyle = color; g.fillRect(0, 0, W, H);
  g.fillStyle = g.strokeStyle = mix(color, '#ffffff', 0.24);
  if (pattern === 'stripes') { g.lineWidth = W * 0.354; for (const o of [-W, 0, W]) { g.beginPath(); g.moveTo(o - 20, H + 20); g.lineTo(o + W + 20, -20); g.stroke(); } }
  if (pattern === 'dots') for (const [x, y] of [[0.25, 0.25], [0.75, 0.75]]) { g.beginPath(); g.arc(x * W, y * H, W * 0.14, 0, 7); g.fill(); }
  if (pattern === 'checks') { g.fillRect(0, 0, W / 2, H / 2); g.fillRect(W / 2, H / 2, W / 2, H / 2); }
  if (pattern === 'zigzag') { g.lineWidth = H * 0.16; g.lineJoin = 'miter'; for (const y of [0.25, 0.75]) { g.beginPath(); for (let i = -1; i <= 5; i++) g.lineTo((i * W) / 4, (y + (i & 1 ? 0.12 : -0.12)) * H); g.stroke(); } }
  if (pattern === 'waves') { g.lineWidth = H * 0.13; for (const y of [0.25, 0.75]) { g.beginPath(); for (let i = -4; i <= 100; i += 2) g.lineTo((i / 96) * W, (y + 0.1 * Math.sin((i / 96) * Math.PI * 4)) * H); g.stroke(); } }
  if (pattern === 'flag') {
    const f = flagCanvas(flag, 128);
    if (!f) return null;
    for (const [x, y] of [[0.9, 1], [7.4, 6.5]]) {
      g.save(); roundRect(g, x * PX, y * PX, 4.7 * PX, 3.52 * PX, 0.5 * PX); g.save(); g.clip(); g.drawImage(f, x * PX, y * PX, 4.7 * PX, 3.52 * PX); g.restore();
      g.lineWidth = 5; g.strokeStyle = 'rgba(255,255,255,.75)'; g.stroke(); g.restore();
    }
  }
  const tile = { canvas: c, scale: 1 / PX };
  tileCache.set(key, tile);
  return tile;
}

const badgeCache = new Map();
/** Kreisrundes Flaggen-Badge, zentrierter Ausschnitt der Flagge. */
export function flagBadge(flag, px) {
  const s = px <= 48 ? 48 : px <= 96 ? 96 : 192, key = flag + s;
  if (badgeCache.has(key)) return badgeCache.get(key);
  const f = flagCanvas(flag, s);
  if (!f) return null;
  const c = newCanvas(s, s), g = c.getContext('2d');
  g.beginPath(); g.arc(s / 2, s / 2, s / 2, 0, 7); g.clip();
  g.drawImage(f, (s - (s * 4) / 3) / 2, 0, (s * 4) / 3, s);
  badgeCache.set(key, c);
  return c;
}

// ------------------------------------------------------------------ Renderer

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d', { alpha: false });
    this.cam = { x: 0, y: 0, view: 60, ready: false };
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.maxDpr = 2;
    this.fills = new WeakMap(); // Kachel -> CanvasPattern
    this.reset();
    this.resize();
  }

  reset() {
    this.shapes = new Map(); this.bits = []; this.flashes = []; this.rings = []; this.texts = [];
    this.shake = 0; this.cam.ready = false; this.miniVersion = -1;
  }

  resize() {
    this.cw = innerWidth; this.ch = innerHeight;
    this.dpr = Math.min(devicePixelRatio || 1, this.maxDpr);
    this.canvas.width = Math.round(this.cw * this.dpr);
    this.canvas.height = Math.round(this.ch * this.dpr);
  }

  // ---------------------------------------------------------------- Effekte

  addFlash(e, cells, color, life = 0.55) {
    const set = new Uint8Array(e.n);
    for (const c of cells) set[c] = 1;
    this.flashes.push({ ...traceCells((c) => set[c] === 1, e.w, e.h), color, life, t: 0 });
  }

  /** Papierschnipsel: kleine rotierende Rechtecke in den Tönen des Spielers. */
  burst(x, y, color, n, spread = 1, force = 16) {
    const t = tones(color), cols = [t.main, t.dark, t.trail, '#ffffff'];
    for (let i = 0; i < n && this.bits.length < 420; i++) {
      const a = Math.random() * 6.283, v = force * (0.25 + Math.random());
      this.bits.push({ x: x + (Math.random() - 0.5) * spread, y: y + (Math.random() - 0.5) * spread, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * 6, vr: (Math.random() - 0.5) * 14,
        s: 0.4 + Math.random() * 0.75, t: 0, life: 0.6 + Math.random() * 0.7, c: cols[i & 3] });
    }
  }

  ring(x, y, color, size) { this.rings.push({ x, y, color, size, t: 0 }); }
  float(x, y, text, color) { this.texts.push({ x, y, text, color, t: 0 }); }
  kick(v) { if (!this.calm) this.shake = Math.min(1, Math.max(this.shake, v)); }

  // ---------------------------------------------------------------- Kamera

  /** Weiches Nachführen; mit wachsender Fläche zoomt die Ansicht leicht heraus. */
  follow(e, x, y, share, dt, wide = 1) {
    const cam = this.cam, view = (46 + 46 * Math.sqrt(share)) * wide;
    const k = cam.ready ? 1 - Math.exp(-dt * 9) : 1, kz = cam.ready ? 1 - Math.exp(-dt * 1.6) : 1;
    cam.view += (view - cam.view) * kz;
    cam.scale = Math.min(this.ch / cam.view, this.cw / (cam.view * 1.2));
    const hw = this.cw / cam.scale / 2, hh = this.ch / cam.scale / 2;
    // Rand der Ansicht in Pixeln: In Arena-Ecken bleibt der Kopf so neben Rangliste und Mini-Karte sichtbar
    const mx = Math.min(350 / cam.scale, hw * 0.8), my = Math.min(200 / cam.scale, hh * 0.6);
    const lim = (v, half, size, m) => (half * 2 > size + 2 * m ? size / 2 : Math.min(size - half + m, Math.max(half - m, v)));
    cam.x += (lim(x, hw, e.w, mx) - cam.x) * k; cam.y += (lim(y, hh, e.h, my) - cam.y) * k;
    cam.ready = true;
  }

  toScreen(x, y) { return { x: (x - this.cam.x) * this.cam.scale + this.cw / 2, y: (y - this.cam.y) * this.cam.scale + this.ch / 2 }; }

  // ---------------------------------------------------------------- Frame

  fill(tile, color) {
    if (!tile) return color;
    let p = this.fills.get(tile);
    if (!p) { p = this.g.createPattern(tile.canvas, 'repeat'); p.setTransform(new DOMMatrix().scale(tile.scale)); this.fills.set(tile, p); }
    return p;
  }

  draw(e, me, alpha, dt) {
    const { g, cam } = this, s = cam.scale * this.dpr;
    let ox = 0, oy = 0;
    if (this.shake > 0) { const a = this.shake * this.shake * 14 * this.dpr; ox = (Math.random() - 0.5) * a; oy = (Math.random() - 0.5) * a; this.shake = Math.max(0, this.shake - dt * 2.4); }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = OUTSIDE; g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    g.setTransform(s, 0, 0, s, this.canvas.width / 2 - cam.x * s + ox, this.canvas.height / 2 - cam.y * s + oy);
    const hw = this.cw / cam.scale / 2 + 3, hh = this.ch / cam.scale / 2 + 3;
    const vis = (b) => b.x1 > cam.x - hw && b.x0 < cam.x + hw && b.y1 > cam.y - hh && b.y0 < cam.y + hh;
    this.floor(e);

    // Flächen: erst alle dunklen Seitenkanten, dann alle Oberseiten
    const shown = [];
    for (const p of e.players) {
      if (!p || !p.alive || !p.cells) continue;
      let sh = this.shapes.get(p.id);
      if (!sh || sh.v !== p.contour) { sh = traceCells((c) => e.owner[c] === p.id, e.w, e.h); sh.v = p.contour; this.shapes.set(p.id, sh); }
      if (vis(sh)) shown.push([p, sh]);
    }
    g.save(); g.translate(0, 0.75);
    for (const [p, sh] of shown) { g.fillStyle = tones(p.color).dark; g.fill(sh.path); }
    g.restore();
    for (const [p, sh] of shown) { g.fillStyle = this.fill(patternTile(p.pattern, p.color, p.flag), p.color); g.fill(sh.path); }

    this.flashes = this.flashes.filter((f) => {
      f.t += dt; const k = 1 - f.t / f.life; if (k <= 0) return false;
      if (vis(f)) { g.globalAlpha = k * k * 0.85; g.fillStyle = f.color; g.fill(f.path); g.globalAlpha = 1; }
      return true;
    });

    const live = e.players.filter((p) => p && p.alive);
    for (const p of live) {
      p.ix = p.px + (p.x - p.px) * alpha; p.iy = p.py + (p.y - p.py) * alpha;
      if (p.trail.length) this.trail(p);
    }
    for (const p of live) if (p.ix > cam.x - hw - 4 && p.ix < cam.x + hw + 4 && p.iy > cam.y - hh - 4 && p.iy < cam.y + hh + 4) this.head(e, p, p === me);

    this.effects(dt);
  }

  floor(e) {
    const { g } = this;
    g.fillStyle = 'rgba(60,72,110,.22)'; roundRect(g, -1.2, -0.2, e.w + 2.4, e.h + 3, 1.6); g.fill();
    g.fillStyle = '#ffffff'; roundRect(g, -1.2, -1.2, e.w + 2.4, e.h + 2.4, 1.6); g.fill();
    if (!this.floorTile) {
      const c = newCanvas(100, 100), t = c.getContext('2d');
      t.fillStyle = FLOOR; t.fillRect(0, 0, 100, 100); t.fillStyle = FLOOR_LINE; t.fillRect(0, 0, 100, 3); t.fillRect(0, 0, 3, 100);
      this.floorTile = { canvas: c, scale: 0.05 };
    }
    g.fillStyle = this.fill(this.floorTile); g.fillRect(0, 0, e.w, e.h);
  }

  trail(p) {
    const { g } = this, t = p.path, c = tones(p.color);
    g.beginPath(); g.moveTo(t[0], t[1]);
    for (let i = 2; i < t.length - 2; i += 2) g.lineTo(t[i], t[i + 1]); // letzter Punkt kann vor dem interpolierten Kopf liegen
    g.lineTo(p.ix, p.iy);
    g.lineJoin = g.lineCap = 'round';
    g.lineWidth = TRAIL_W; g.strokeStyle = c.main; g.globalAlpha = 0.9; g.stroke();
    g.lineWidth = TRAIL_W - 0.7; g.strokeStyle = c.trail; g.globalAlpha = 1; g.stroke();
  }

  head(e, p, mine) {
    const { g, cam } = this, r = HEAD_R * (mine ? 1.12 : 1), c = tones(p.color);
    const pop = Math.min(1, (e.time - p.bornAt) * 4 + 0.2);
    g.save(); g.translate(p.ix, p.iy); g.scale(pop, pop);
    g.fillStyle = 'rgba(28,35,64,.2)'; g.beginPath(); g.ellipse(0, r * 0.75, r * 1.05, r * 0.72, 0, 0, 7); g.fill();
    const body = (dy, col, nose = col) => { g.save(); g.translate(0, dy); g.rotate(p.angle); g.fillStyle = nose; g.beginPath(); g.moveTo(r * 1.62, 0); g.lineTo(r * 0.72, -r * 0.62); g.lineTo(r * 0.72, r * 0.62); g.closePath(); g.fill(); g.fillStyle = col; roundRect(g, -r, -r, r * 2, r * 2, r * 0.62); g.fill(); g.restore(); };
    body(0.42, c.dark); body(-0.1, mine ? '#ffffff' : c.light, mine ? c.dark : c.light);
    if (mine) { g.save(); g.translate(0, -0.1); g.rotate(p.angle); g.fillStyle = c.main; roundRect(g, -r * 0.88, -r * 0.88, r * 1.76, r * 1.76, r * 0.52); g.fill(); g.restore(); }
    const b = flagBadge(p.flag, r * 1.5 * cam.scale * this.dpr);
    g.fillStyle = '#fff'; g.beginPath(); g.arc(0, -0.1, r * 0.77, 0, 7); g.fill();
    if (b) g.drawImage(b, -r * 0.69, -0.1 - r * 0.69, r * 1.38, r * 1.38);
    if (e.leader === p) this.crown(0, -r * 1.12, r * 1.05, p.flag);
    g.restore();
    const px = 13 / cam.scale;
    g.font = `700 ${px}px ui-rounded, "SF Pro Rounded", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = px * 0.3; g.strokeStyle = 'rgba(255,255,255,.92)'; g.lineJoin = 'round';
    const y = p.iy + r + 0.75 + px * 0.65;
    g.strokeText(p.name, p.ix, y); g.fillStyle = INK; g.fillText(p.name, p.ix, y);
  }

  /** Krone des Führenden mit seiner Flagge als Juwel. */
  crown(x, y, s, flag) {
    const { g, cam } = this;
    g.save(); g.translate(x, y);
    g.beginPath(); g.moveTo(-s, 0); g.lineTo(-s * 1.14, -s * 1.02); g.lineTo(-s * 0.48, -s * 0.55); g.lineTo(0, -s * 1.4); g.lineTo(s * 0.48, -s * 0.55); g.lineTo(s * 1.14, -s * 1.02); g.lineTo(s, 0); g.closePath();
    g.lineJoin = 'round'; g.lineWidth = s * 0.28; g.strokeStyle = '#a86a00'; g.stroke(); g.fillStyle = '#ffc931'; g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(0, -s * 0.42, s * 0.4, 0, 7); g.fill();
    const b = flagBadge(flag, s * 0.7 * cam.scale * this.dpr);
    if (b) g.drawImage(b, -s * 0.34, -s * 0.76, s * 0.68, s * 0.68);
    g.restore();
  }

  effects(dt) {
    const { g, cam } = this, drag = Math.exp(-dt * 2.6);
    this.rings = this.rings.filter((o) => {
      o.t += dt / 0.5; if (o.t >= 1) return false;
      g.globalAlpha = 1 - o.t; g.strokeStyle = o.color; g.lineWidth = 0.9 * (1 - o.t) + 0.1; g.beginPath(); g.arc(o.x, o.y, o.size * (0.2 + 0.8 * Math.sqrt(o.t)), 0, 7); g.stroke(); return true;
    });
    this.bits = this.bits.filter((b) => {
      b.t += dt; if (b.t >= b.life) return false;
      b.vx *= drag; b.vy *= drag; b.x += b.vx * dt; b.y += b.vy * dt; b.r += b.vr * dt;
      g.globalAlpha = Math.min(1, (1 - b.t / b.life) * 2); g.fillStyle = b.c;
      g.save(); g.translate(b.x, b.y); g.rotate(b.r); g.fillRect(-b.s / 2, (-b.s / 2) * Math.cos(b.r * 1.7), b.s, b.s * Math.cos(b.r * 1.7)); g.restore(); return true;
    });
    this.texts = this.texts.filter((o) => {
      o.t += dt / 1.1; if (o.t >= 1) return false;
      const px = 22 / cam.scale; g.globalAlpha = Math.min(1, (1 - o.t) * 2.5);
      g.font = `800 ${px}px ui-rounded, "SF Pro Rounded", system-ui, sans-serif`; g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = px * 0.24; g.strokeStyle = '#fff';
      const y = o.y - 3 - o.t * 4; g.strokeText(o.text, o.x, y); g.fillStyle = o.color; g.fillText(o.text, o.x, y); return true;
    });
    g.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- Mini-Karte

  mini(canvas, e, me) {
    const w = e.w >> 1, h = e.h >> 1;
    if (!this.miniImg || this.miniImg.width !== w) { this.miniImg = new ImageData(w, h); this.miniBuf = newCanvas(w, h); }
    if (this.miniVersion !== e.version) {
      this.miniVersion = e.version;
      const lut = new Uint32Array(e.players.length); // ABGR, little-endian
      lut[0] = 0xfffaf5f3;
      e.players.forEach((p) => { if (p) { const [r, gg, b] = rgb(p.color); lut[p.id] = 0xff000000 | (b << 16) | (gg << 8) | r; } });
      const d = new Uint32Array(this.miniImg.data.buffer);
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++) d[i++] = lut[e.owner[y * 2 * e.w + x * 2]];
      this.miniBuf.getContext('2d').putImageData(this.miniImg, 0, 0);
    }
    const g = canvas.getContext('2d'), k = canvas.width / e.w;
    g.drawImage(this.miniBuf, 0, 0, canvas.width, canvas.height);
    for (const p of e.players) {
      if (!p || !p.alive) continue;
      g.beginPath(); g.arc(p.x * k, p.y * k, p === me ? 9 : 5, 0, 7);
      g.fillStyle = p === me ? '#fff' : tones(p.color).dark; g.fill();
      if (p === me) { g.lineWidth = 5; g.strokeStyle = INK; g.stroke(); }
    }
    const hw = this.cw / this.cam.scale / 2, hh = this.ch / this.cam.scale / 2;
    g.lineWidth = 3; g.strokeStyle = 'rgba(28,35,64,.4)'; g.strokeRect((this.cam.x - hw) * k, (this.cam.y - hh) * k, hw * 2 * k, hh * 2 * k);
  }
}
