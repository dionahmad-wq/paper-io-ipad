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
export const PATTERNS = [['solid', 'Einfarbig'], ['stripes', 'Streifen'], ['dots', 'Punkte'], ['checks', 'Karo'], ['zigzag', 'Zickzack'], ['waves', 'Wellen'], ['flag', 'Ganze Flagge']];

const FLOOR = '#1b3a66', WAVE = '#264b80', OUTSIDE = '#10233f', FOAM = '#cfeeff', INK = '#1c2340';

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

function starPath(g, r, n = 5, inner = 0.45) { g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = (i * Math.PI) / n - Math.PI / 2, k = i & 1 ? r * inner : r; g.lineTo(Math.cos(a) * k, Math.sin(a) * k); } g.closePath(); }
function heartPath(g, r) { g.beginPath(); g.moveTo(0, r * 0.9); g.bezierCurveTo(-r * 1.5, -r * 0.1, -r * 0.8, -r * 1.15, 0, -r * 0.4); g.bezierCurveTo(r * 0.8, -r * 1.15, r * 1.5, -r * 0.1, 0, r * 0.9); g.closePath(); }

const FX = { stars: ['#ffc931', '#ffe28a', '#ffffff', '#ff9f1c'], hearts: ['#ff4d79', '#ff8fab', '#e11d5a', '#ffc2d1'], coins: ['#ffc931', '#f2a900', '#ffe28a', '#ffc931'] };
function bitShape(g, shape, s) {
  if (shape === 'stars') starPath(g, s * 0.85); else if (shape === 'hearts') heartPath(g, s * 0.75); else { g.beginPath(); g.arc(0, 0, s * 0.62, 0, 7); }
  g.fill();
  if (shape === 'coins') { g.strokeStyle = '#a86a00'; g.lineWidth = s * 0.16; g.stroke(); }
}

/** Hüte in Kopfgrößen: (0, 0) ist die Oberkante des Kopfes, 1 = halbe Kopfbreite. `line` zieht die dunkle Kontur. */
const poly = (g, ...p) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); };
const paint = (g, col) => { g.stroke(); g.fillStyle = col; g.fill(); };
const HAT_ART = {
  cap(g) { roundRect(g, 0.1, -0.2, 1.25, 0.28, 0.13); paint(g, '#b3202c'); g.beginPath(); g.moveTo(-0.78, 0.08); g.arc(0, 0, 0.78, Math.PI, 0); g.lineTo(0.78, 0.08); g.closePath(); paint(g, '#e8404d'); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, -0.8, 0.1, 0, 7); g.fill(); },
  party(g) { poly(g, -0.62, 0.08, 0.62, 0.08, 0, -1.4); paint(g, '#2fc4b2'); g.save(); g.clip(); g.fillStyle = '#ffd23f'; for (const y of [-0.12, -0.62, -1.12]) { g.save(); g.translate(0, y); g.rotate(-0.3); g.fillRect(-1, -0.12, 2, 0.22); g.restore(); } g.restore(); g.beginPath(); g.arc(0, -1.4, 0.22, 0, 7); paint(g, '#ff5a8a'); },
  cat(g) { for (const m of [-1, 1]) { poly(g, m * 0.95, 0.35, m * 0.88, -0.78, m * 0.12, 0); paint(g, '#4b4f66'); poly(g, m * 0.8, 0.1, m * 0.77, -0.45, m * 0.38, 0); g.fillStyle = '#ff9db5'; g.fill(); } },
  top(g) { roundRect(g, -0.62, -1.3, 1.24, 1.3, 0.1); paint(g, '#2c3150'); g.fillStyle = '#e8404d'; g.fillRect(-0.62, -0.42, 1.24, 0.24); roundRect(g, -1.02, -0.16, 2.04, 0.26, 0.13); paint(g, '#2c3150'); },
  phones(g) { g.save(); g.lineWidth = 0.34; g.beginPath(); g.arc(0, 0.72, 1.13, Math.PI, 0); g.stroke(); g.lineWidth = 0.18; g.strokeStyle = '#f4f6fb'; g.stroke(); g.restore(); for (const m of [-1, 1]) { roundRect(g, m * 1.13 - 0.24, 0.48, 0.48, 0.86, 0.2); paint(g, '#7a5cff'); } },
  cowboy(g) { g.beginPath(); g.moveTo(-0.6, 0); g.quadraticCurveTo(-0.62, -1.15, -0.25, -0.98); g.quadraticCurveTo(0, -0.78, 0.25, -0.98); g.quadraticCurveTo(0.62, -1.15, 0.6, 0); g.closePath(); paint(g, '#a8693a'); g.fillStyle = '#5e3518'; g.fillRect(-0.6, -0.36, 1.2, 0.2); g.beginPath(); g.moveTo(-1.35, -0.3); g.quadraticCurveTo(-0.8, 0.02, 0, -0.04); g.quadraticCurveTo(0.8, 0.02, 1.35, -0.3); g.quadraticCurveTo(0.9, 0.26, 0, 0.24); g.quadraticCurveTo(-0.9, 0.26, -1.35, -0.3); g.closePath(); paint(g, '#c17f4a'); },
  viking(g) { for (const m of [-1, 1]) { g.beginPath(); g.moveTo(m * 0.62, -0.42); g.quadraticCurveTo(m * 1.35, -0.4, m * 1.25, -1.15); g.quadraticCurveTo(m * 1.8, -0.2, m * 0.72, 0); g.closePath(); paint(g, '#fff4d8'); } g.beginPath(); g.moveTo(-0.84, 0.05); g.arc(0, -0.02, 0.84, Math.PI, 0); g.lineTo(0.84, 0.05); g.closePath(); paint(g, '#9aa5bd'); g.fillStyle = '#d9a441'; g.fillRect(-0.84, -0.16, 1.68, 0.24); g.fillRect(-0.12, -0.85, 0.24, 0.8); },
  wizard(g) { g.beginPath(); g.moveTo(-0.7, 0); g.quadraticCurveTo(-0.25, -0.9, 0.2, -1.65); g.quadraticCurveTo(0.42, -1.5, 0.7, -1.2); g.quadraticCurveTo(0.35, -1.15, 0.7, 0); g.closePath(); paint(g, '#5b3fc4'); g.fillStyle = '#ffd23f'; for (const [x, y, r] of [[-0.02, -0.62, 0.24], [0.32, -0.3, 0.12]]) { g.save(); g.translate(x, y); starPath(g, r); g.fill(); g.restore(); } g.beginPath(); g.ellipse(0, 0.02, 1.15, 0.2, 0, 0, 7); paint(g, '#4a31a8'); },
  admin(g) { // Kronreif in Violett und Silber mit Stern, deutlich anders als die goldene Krone des Führenden
    poly(g, -0.86, 0.06, -1.02, -0.92, -0.5, -0.5, 0, -1.3, 0.5, -0.5, 1.02, -0.92, 0.86, 0.06); paint(g, '#8b3dff'); roundRect(g, -0.9, -0.2, 1.8, 0.32, 0.14); paint(g, '#eef1fb');
    g.fillStyle = '#5ff2ff'; for (const [x, y] of [[-1.02, -0.98], [0, -1.38], [1.02, -0.98]]) { g.beginPath(); g.arc(x, y, 0.17, 0, 7); g.save(); g.lineWidth = 0.14; g.stroke(); g.restore(); g.fill(); }
    g.fillStyle = '#fff'; g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? 0.12 : 0.28; g.lineTo(q * Math.cos(a), -0.53 + q * Math.sin(a)); } g.fill();
  },
  halo(g) { g.save(); g.beginPath(); g.ellipse(0, -0.45, 0.82, 0.26, 0, 0, 7); g.lineWidth = 0.34; g.strokeStyle = '#d99a00'; g.stroke(); g.lineWidth = 0.18; g.strokeStyle = '#ffe680'; g.stroke(); g.restore(); },
};

const PX = 24; // Kachelpixel pro Welteinheit
const tileCache = new Map();
/** Musterkachel; null = einfarbig. „flag“ ist keine Kachel, siehe Renderer.land(). */
export function patternTile(pattern, color) {
  if (pattern === 'solid' || pattern === 'flag' || !pattern) return null;
  const key = pattern + color;
  if (tileCache.has(key)) return tileCache.get(key);
  const c = newCanvas(6 * PX, 6 * PX), g = c.getContext('2d');
  const W = c.width, H = c.height;
  g.fillStyle = color; g.fillRect(0, 0, W, H);
  g.fillStyle = g.strokeStyle = mix(color, '#ffffff', 0.24);
  if (pattern === 'stripes') { g.lineWidth = W * 0.354; for (const o of [-W, 0, W]) { g.beginPath(); g.moveTo(o - 20, H + 20); g.lineTo(o + W + 20, -20); g.stroke(); } }
  if (pattern === 'dots') for (const [x, y] of [[0.25, 0.25], [0.75, 0.75]]) { g.beginPath(); g.arc(x * W, y * H, W * 0.14, 0, 7); g.fill(); }
  if (pattern === 'checks') { g.fillRect(0, 0, W / 2, H / 2); g.fillRect(W / 2, H / 2, W / 2, H / 2); }
  if (pattern === 'zigzag') { g.lineWidth = H * 0.16; g.lineJoin = 'miter'; for (const y of [0.25, 0.75]) { g.beginPath(); for (let i = -1; i <= 5; i++) g.lineTo((i * W) / 4, (y + (i & 1 ? 0.12 : -0.12)) * H); g.stroke(); } }
  if (pattern === 'waves') { g.lineWidth = H * 0.13; for (const y of [0.25, 0.75]) { g.beginPath(); for (let i = -4; i <= 100; i += 2) g.lineTo((i / 96) * W, (y + 0.1 * Math.sin((i / 96) * Math.PI * 4)) * H); g.stroke(); } }
  if (pattern === 'bricks') { g.lineWidth = W * 0.035; for (let r = 0; r < 4; r++) { const y = (r * H) / 4; g.strokeRect(-5, y, W + 10, H / 4); for (const x of r & 1 ? [0, 0.5, 1] : [0.25, 0.75]) { g.beginPath(); g.moveTo(x * W, y); g.lineTo(x * W, y + H / 4); g.stroke(); } } }
  if (pattern === 'stars' || pattern === 'hearts') for (const [x, y, a] of [[0.27, 0.27, -0.2], [0.75, 0.75, 0.2]]) { g.save(); g.translate(x * W, y * H); g.rotate(a); (pattern === 'stars' ? starPath : heartPath)(g, W * 0.19); g.fill(); g.restore(); }
  if (pattern === 'camo') for (const [col, list] of [[mix(color, INK, 0.24), [[0.2, 0.25, 0.2, 0.11], [0.36, 0.34, 0.13, 0.12], [0.72, 0.8, 0.17, 0.1], [0.6, 0.7, 0.1, 0.12]]], [mix(color, '#ffffff', 0.24), [[0.74, 0.27, 0.17, 0.1], [0.62, 0.36, 0.11, 0.1], [0.24, 0.72, 0.15, 0.12], [0.35, 0.82, 0.12, 0.08]]]]) { g.fillStyle = col; for (const [x, y, a, b] of list) { g.beginPath(); g.ellipse(x * W, y * H, a * W, b * H, 0.4, 0, 7); g.fill(); } }
  if (pattern === 'gems') for (const [x, y] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) [0.34, 0.14, -0.05, -0.2].forEach((k, i) => { // vier Facetten je Stein
    const a = (i * Math.PI) / 2 + Math.PI, R = W * 0.25, cx = x * W, cy = y * H;
    g.fillStyle = mix(color, k > 0 ? '#ffffff' : INK, Math.abs(k)); g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.lineTo(cx + Math.cos(a + Math.PI / 2) * R, cy + Math.sin(a + Math.PI / 2) * R); g.fill(); });
  if (pattern === 'galaxy') {
    g.fillStyle = mix(color, '#120c33', 0.42); g.fillRect(0, 0, W, H);
    for (const [x, y, r, col] of [[0.3, 0.35, 0.29, color], [0.68, 0.66, 0.3, mix(color, '#ff7ae0', 0.35)]]) { const n = g.createRadialGradient(x * W, y * H, 0, x * W, y * H, r * W); n.addColorStop(0, col); n.addColorStop(1, col + '00'); g.fillStyle = n; g.fillRect(0, 0, W, H); }
    g.fillStyle = '#fff'; for (const [x, y, r] of [[0.12, 0.16, 2.6], [0.42, 0.1, 1.7], [0.8, 0.2, 3.4], [0.56, 0.42, 1.8], [0.2, 0.62, 3], [0.9, 0.52, 1.6], [0.4, 0.86, 2.4], [0.76, 0.9, 1.8]]) { g.beginPath(); g.arc(x * W, y * H, r, 0, 7); g.fill(); }
    g.translate(0.8 * W, 0.2 * H); starPath(g, 9, 4, 0.25); g.fill();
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

  /** Konfetti: kleine rotierende Rechtecke in den Tönen des Spielers. */
  burst(x, y, color, n, spread = 1, force = 16, shape = '') {
    const t = tones(color), cols = FX[shape] || [t.main, t.dark, t.trail, '#ffffff'];
    for (let i = 0; i < n && this.bits.length < 420; i++) {
      const a = Math.random() * 6.283, v = force * (0.25 + Math.random());
      this.bits.push({ x: x + (Math.random() - 0.5) * spread, y: y + (Math.random() - 0.5) * spread, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * 6, vr: (Math.random() - 0.5) * 14,
        s: (0.4 + Math.random() * 0.75) * (FX[shape] ? 1.5 : 1), shape, t: 0, life: 0.6 + Math.random() * 0.7, c: cols[i & 3] });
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
    // Hochformat zeigt weniger Breite, Handys rücken etwas näher heran: Boote bleiben so groß genug
    const upright = this.ch > this.cw, near = !upright && this.ch < 460 ? 0.85 : 1;
    cam.scale = Math.min(this.ch / (cam.view * near), this.cw / (cam.view * (upright ? 0.8 : 1.2 * near)));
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

    // Inseln: erst die Brandung, dann alle dunklen Seitenkanten, dann alle Oberseiten
    const shown = [];
    for (const p of e.players) {
      if (!p || !p.alive || !p.cells) continue;
      let sh = this.shapes.get(p.id);
      if (!sh || sh.v !== p.contour) { sh = traceCells((c) => e.owner[c] === p.id, e.w, e.h); sh.v = p.contour; this.shapes.set(p.id, sh); }
      if (vis(sh)) shown.push([p, sh]);
    }
    g.lineJoin = 'round';
    for (const [w, a] of [[2.6, 0.16], [1.2, 0.6]]) { g.globalAlpha = a; g.strokeStyle = FOAM; g.lineWidth = w; g.save(); g.translate(0, 0.4); for (const [, sh] of shown) g.stroke(sh.path); g.restore(); }
    g.globalAlpha = 1;
    g.save(); g.translate(0, 0.75);
    for (const [p, sh] of shown) { g.fillStyle = tones(p.color).dark; g.fill(sh.path); }
    g.restore();
    for (const [p, sh] of shown) this.land(p, sh);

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

  /** Oberseite eines Gebiets. Beim Muster „flag“ ist die ganze Insel eine einzige Flagge, die mitwächst. */
  land(p, sh) {
    const { g } = this;
    g.fillStyle = this.fill(patternTile(p.pattern, p.color), p.color); g.fill(sh.path);
    if (p.pattern !== 'flag') return;
    const w = sh.x1 - sh.x0, h = sh.y1 - sh.y0, ratio = Math.min(1.9, Math.max(1, w / h)); // passt sich der Form an, damit die Flagge möglichst ganz zu sehen ist
    const H = Math.max(h, w / ratio), W = H * ratio;
    const f = flagCanvas(p.flag, H * this.cam.scale * this.dpr);
    if (!f) return; // lädt noch: solange einfarbig
    g.save(); g.clip(sh.path); g.drawImage(f, sh.x0 + (w - W) / 2, sh.y0 + (h - H) / 2, W, H); g.restore();
  }

  floor(e) {
    const { g } = this;
    g.fillStyle = 'rgba(207,238,255,.16)'; roundRect(g, -2.4, -2.4, e.w + 4.8, e.h + 4.8, 2.8); g.fill();
    g.fillStyle = FOAM; roundRect(g, -0.9, -0.9, e.w + 1.8, e.h + 1.8, 1.3); g.fill();
    if (!this.floorTile) {
      const c = newCanvas(320, 320), t = c.getContext('2d'); // Meer mit kleinen Wellen
      t.fillStyle = FLOOR; t.fillRect(0, 0, 320, 320); t.strokeStyle = WAVE; t.lineWidth = 6; t.lineCap = 'round';
      for (const [x, y] of [[40, 60], [200, 140], [70, 230], [225, 285]]) { t.beginPath(); t.moveTo(x, y); t.quadraticCurveTo(x + 14, y - 15, x + 28, y); t.quadraticCurveTo(x + 42, y + 15, x + 56, y); t.stroke(); }
      this.floorTile = { canvas: c, scale: 0.04 };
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
    if (!p.line) return;
    if (p.line === 'rainbow') { // kurze Stücke mit wanderndem Farbton; die Außenlinie bleibt in der Spielerfarbe
      g.lineWidth = TRAIL_W - 0.7;
      const n = 16;
      for (let i = 0; i < t.length - 2; i += n) {
        g.beginPath(); g.moveTo(t[i], t[i + 1]);
        for (let j = i + 2; j <= i + n && j < t.length - 2; j += 2) g.lineTo(t[j], t[j + 1]);
        if (i + n >= t.length - 2) g.lineTo(p.ix, p.iy);
        g.strokeStyle = `hsl(${((i / n) * 24) % 360} 95% 62%)`; g.stroke();
      }
      return;
    }
    if (p.line === 'neon') { g.lineWidth = TRAIL_W + 1.5; g.strokeStyle = c.main; g.globalAlpha = 0.25; g.stroke(); g.globalAlpha = 1; g.lineWidth = 0.55; g.strokeStyle = '#fff'; g.stroke(); return; }
    if (p.line === 'pearls') { g.setLineDash([0, 2]); g.lineWidth = 1.15; g.strokeStyle = '#fff'; }
    else if (p.line === 'dash') { g.lineCap = 'butt'; g.lineWidth = TRAIL_W - 0.7; g.strokeStyle = c.dark; g.stroke(); g.setLineDash([1.6, 1.3]); g.lineWidth = 0.4; g.strokeStyle = '#fff'; }
    else { g.lineCap = 'butt'; g.lineWidth = TRAIL_W - 0.7; g.strokeStyle = '#fff'; g.stroke(); g.setLineDash([1.2, 1.2]); g.strokeStyle = c.main; }
    g.stroke(); g.setLineDash([]);
  }

  hat(id, r) {
    const { g } = this;
    if (!HAT_ART[id]) return;
    g.save(); g.translate(0, -0.1 - r * 0.8); g.scale(r, r); g.lineWidth = 0.2; g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = INK; HAT_ART[id](g); g.restore();
  }

  head(e, p, mine) {
    const { g, cam } = this, r = HEAD_R * (mine ? 1.12 : 1), c = tones(p.color);
    const pop = Math.min(1, (e.time - p.bornAt) * 4 + 0.2);
    g.save(); g.translate(p.ix, p.iy); g.scale(pop, pop);
    g.fillStyle = 'rgba(8,20,40,.28)'; g.beginPath(); g.ellipse(0, r * 0.75, r * 1.2, r * 0.8, 0, 0, 7); g.fill();
    // Boot von oben: Bug zeigt in Fahrtrichtung, die runde Flagge ist das Segel
    const hull = (dy, k, col) => {
      g.save(); g.translate(0, dy); g.rotate(p.angle); g.scale(r * k, r * k); g.fillStyle = col;
      g.beginPath(); g.moveTo(1.9, 0); g.quadraticCurveTo(1.25, -0.98, 0.3, -1.04); g.lineTo(-0.9, -0.88); g.quadraticCurveTo(-1.3, -0.8, -1.3, 0); g.quadraticCurveTo(-1.3, 0.8, -0.9, 0.88); g.lineTo(0.3, 1.04); g.quadraticCurveTo(1.25, 0.98, 1.9, 0);
      g.fill(); g.restore();
    };
    hull(0.42, 1, c.dark); hull(-0.1, 1, mine ? '#ffffff' : c.light); hull(-0.1, 0.84, mine ? c.main : c.dark);
    const b = flagBadge(p.flag, r * 1.5 * cam.scale * this.dpr);
    g.fillStyle = '#fff'; g.beginPath(); g.arc(0, -0.1, r * 0.77, 0, 7); g.fill();
    if (b) g.drawImage(b, -r * 0.69, -0.1 - r * 0.69, r * 1.38, r * 1.38);
    if (e.leader === p) this.crown(0, -r * 1.12, r * 1.05, p.flag); else this.hat(p.hat, r);
    g.restore();
    const px = 13 / cam.scale;
    g.font = `700 ${px}px ui-rounded, "SF Pro Rounded", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = px * 0.3; g.strokeStyle = 'rgba(16,35,63,.85)'; g.lineJoin = 'round';
    const y = p.iy + r + 0.75 + px * 0.65;
    g.strokeText(p.name, p.ix, y); g.fillStyle = '#fff'; g.fillText(p.name, p.ix, y);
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
      g.save(); g.translate(b.x, b.y); g.rotate(b.shape ? b.r * 0.3 : b.r); if (b.shape) bitShape(g, b.shape, b.s); else g.fillRect(-b.s / 2, (-b.s / 2) * Math.cos(b.r * 1.7), b.s, b.s * Math.cos(b.r * 1.7)); g.restore(); return true;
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
      lut[0] = 0xff663a1b; // FLOOR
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
    g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.55)'; g.strokeRect((this.cam.x - hw) * k, (this.cam.y - hh) * k, hw * 2 * k, hh * 2 * k);
  }
}

/**
 * Vorschaubild für den Shop, mit denselben Zeichenroutinen wie im Spiel.
 * @param kind '' = ganze Figur, sonst nur das Teil dieser Art (Kachel)
 */
export function preview(canvas, look, kind = '') {
  const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height, r = Object.create(Renderer.prototype);
  const setup = (units) => { const s = W / units; g.setTransform(s, 0, 0, s, W / 2, H / 2); Object.assign(r, { g, cam: { scale: s }, dpr: 1, fills: new WeakMap() }); };
  const rain = (n, w, h) => { for (let i = 0; i < n; i++) { g.save(); g.translate((((i * 0.7549 + 0.3) % 1) - 0.5) * w, (((i * 0.5698 + 0.2) % 1) - 0.5) * h); g.rotate(((i * 1.7) % 1.2) - 0.6); g.fillStyle = FX[look.fx][i & 3]; bitShape(g, look.fx, 0.65 + ((i * 0.43) % 0.5)); g.restore(); } };
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.fillStyle = FLOOR; g.fillRect(0, 0, W, H);
  if (kind === 'pattern') { setup(11); g.fillStyle = r.fill(patternTile(look.pattern, look.color), look.color); g.fillRect(-20, -20, 40, 40); return; }
  if (kind === 'line') { setup(13); r.trail({ ...look, path: wave(-9, 9, 0, 1.3), ix: 9, iy: 1.3 * Math.sin(9 * 0.7) }); return; }
  if (kind === 'fx') { setup(9); rain(9, 8, 6); return; }
  const p = { ...look, name: '', angle: 0, bornAt: -9, ix: 0, iy: 0 };
  if (kind === 'hat') { setup(8.6); g.translate(0, 1.25); r.head({ time: 0 }, p, true); return; }
  setup(21); g.translate(-0.5, 0.6);
  g.beginPath(); g.ellipse(-8, 6.75, 11, 7.5, 0, 0, 7); g.fillStyle = tones(look.color).dark; g.fill();
  const isle = new Path2D(); isle.ellipse(-8, 6, 11, 7.5, 0, 0, 7); r.land(look, { path: isle, x0: -19, y0: -1.5, x1: 3, y1: 13.5 });
  p.ix = 7; p.iy = -1.6; p.path = [-5, 1]; for (let i = 1; i <= 40; i++) p.path.push(-5 + i * 0.3, 1 - 5.2 * Math.sin((i / 40) * Math.PI * 0.82)); p.path.push(7, -1.6);
  r.trail(p); if (look.fx) { g.save(); g.translate(8, 5.2); rain(8, 8, 5); g.restore(); }
  p.angle = 0.7; r.head({ time: 0 }, p, true);
}
const wave = (x0, x1, y, a) => { const out = []; for (let x = x0; x <= x1; x += 0.25) out.push(x, y + a * Math.sin(x * 0.7)); return out; };
