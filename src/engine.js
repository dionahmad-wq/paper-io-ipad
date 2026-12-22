/**
 * SIMULATION  –  kennt weder DOM noch Canvas und läuft daher auch in Node (siehe tests/).
 *
 * Hybrides Flächensystem: Spieler bewegen sich stufenlos (Fließkomma), Besitz und Spuren liegen
 * auf einem Raster. 1 Welteinheit = 1 Zelle, Zelle (x, y) deckt [x, x+1) × [y, y+1) ab.
 */

export const GRID_W = 224; // 7:5, liegt zwischen iPad 4:3 und iPad Pro 11" (~1,43:1)
export const GRID_H = 160;
export const WIN_SHARE = 0.98; // ab hier fallen die letzten, kaum sichtbaren Reste von selbst zu
export const HEAD_R = 1.5;
export const TRAIL_W = 2.3;

const TAU = Math.PI * 2;
const SPEED = 19; // Zellen pro Sekunde
const START_R = 5; // Radius der Startfläche
const MARGIN = 0.5; // Kopfzentrum bleibt in der Mitte der Randzelle -> die Randzelle wird immer mitbelegt
const NB = [1, 0, -1, 0, 0, 1, 0, -1];

export const angleDiff = (a, b) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

let uid = 0;

export class Player {
  constructor(id, profile) {
    this.id = id;
    this.uid = ++uid;
    this.name = profile.name;
    this.flag = profile.flag;
    this.color = profile.color;
    this.pattern = profile.pattern;
    this.hat = profile.hat || ''; this.line = profile.line || ''; this.fx = profile.fx || ''; // nur Aussehen, siehe shop.js
    this.human = !!profile.human;
    this.turn = 7.5; // Drehrate in rad/s
    this.speedMul = 1;
    this.kills = 0;
    this.cells = 0;
    this.trailNo = 0; // zählt beendete Spuren, damit Online-Mitspieler alte und neue unterscheiden
    this.trail = []; // Zellindizes, lückenlos 4-verbunden
    this.path = []; // geglättete Mittellinie [x, y, x, y, …] nur fürs Zeichnen
    this.alive = false;
    this.respawnAt = 0;
    this.contour = 0; // Versionszähler: steigt, sobald sich die Fläche ändert
  }
}

export class Engine {
  /**
   * @param {object} o cutIslands: abgeschnittene Inseln der Bestohlenen verfallen
   *                   gentle: der Mensch scheidet nicht aus, sondern kehrt zur Basis zurück (Modus „Ruhig“)
   */
  constructor(o = {}) {
    this.w = o.w || GRID_W;
    this.h = o.h || GRID_H;
    this.n = this.w * this.h;
    this.cutIslands = o.cutIslands !== false;
    this.gentle = !!o.gentle;
    this.speed = SPEED * (o.speed || 1);
    this.rng = o.rng || Math.random;
    this.owner = new Uint8Array(this.n); // 0 = frei, sonst Spieler-ID
    this.trailOf = new Uint8Array(this.n);
    this.trailIdx = new Int32Array(this.n);
    this.comp = new Int32Array(this.n); // Arbeitspuffer: Komponentennummer
    this.queue = new Int32Array(this.n); // Arbeitspuffer: BFS-Warteschlange
    this.players = [null]; // Index = ID
    this.events = [];
    this.time = 0;
    this.version = 0;
    this.leader = null;
    this.pending = []; // im aktuellen Schritt festgestellte Eliminierungen
  }

  emit(type, data) { this.events.push({ type, ...data }); }
  drain() { const e = this.events; this.events = []; return e; }
  share(p) { return p.cells / this.n; }

  /** Verlassene Plätze werden wiederverwendet, damit die IDs auch bei langen Online-Runden in ein Byte passen. */
  addPlayer(profile) {
    const free = this.players.findIndex((q) => q && q.gone && !q.alive && !q.cells);
    const id = free > 0 ? free : this.players.length, p = new Player(id, profile);
    if (free > 0) { p.contour = this.players[id].contour + 1; p.trailNo = this.players[id].trailNo + 1; }
    this.players[id] = p;
    return p;
  }

  // ------------------------------------------------------------------ Start & Respawn

  /** Sucht einen freien Platz mit möglichst viel Abstand zu Köpfen und fremden Flächen. */
  findSpawn() {
    let best = null, bestD = -1;
    const m = START_R + 5;
    for (let k = 0; k < 60; k++) {
      const x = m + this.rng() * (this.w - 2 * m), y = m + this.rng() * (this.h - 2 * m);
      let free = true;
      for (let dy = -START_R - 2; free && dy <= START_R + 2; dy++)
        for (let dx = -START_R - 2; dx <= START_R + 2; dx++) {
          const c = (y + dy | 0) * this.w + (x + dx | 0);
          if (this.owner[c] || this.trailOf[c]) { free = false; break; }
        }
      if (!free) continue;
      let d = 1e9;
      for (const q of this.players) if (q && q.alive) d = Math.min(d, Math.hypot(q.x - x, q.y - y));
      if (d > bestD) { bestD = d; best = { x, y }; }
      if (d > 75) break;
    }
    return best || this.findGap() || this.findInvasion();
  }

  /** Zufall fand nichts: systematisch jede Lücke prüfen, in die eine Startfläche gerade noch passt. */
  findGap() {
    let best = null, bestD = 4;
    for (let y = START_R; y < this.h - START_R; y += 2) for (let x = START_R; x < this.w - START_R; x += 2) {
      let d = 1e9;
      for (const q of this.players) if (q && q.alive) d = Math.min(d, Math.hypot(q.x - x, q.y - y));
      if (d <= bestD) continue;
      let free = true;
      for (let dy = -START_R; free && dy <= START_R; dy++)
        for (let dx = -START_R; dx <= START_R; dx++) {
          const c = (y + dy) * this.w + x + dx;
          if (dx * dx + dy * dy <= START_R * START_R + 3 && (this.owner[c] || this.trailOf[c])) { free = false; break; }
        }
      if (free) { bestD = d; best = { x, y }; }
    }
    return best;
  }

  /**
   * Arena voll und der Größte ist ein BOT: Neueinsteiger stanzen dort ihre Startfläche heraus, sonst könnte
   * ein Bot alle anderen dauerhaft aussperren. Gebiet von Menschen ist tabu, dort startet nie jemand;
   * gibt es keinen freien Platz, wird alle zwei Sekunden erneut gesucht.
   */
  findInvasion() {
    const top = this.ranking()[0];
    if (!top || top.human || top.cells < this.n * 0.15) return null;
    let best = null, bestD = 14;
    const m = START_R + 2;
    for (let k = 0; k < 80; k++) {
      const x = m + this.rng() * (this.w - 2 * m), y = m + this.rng() * (this.h - 2 * m);
      let ok = true;
      for (let dy = -START_R - 1; ok && dy <= START_R + 1; dy++)
        for (let dx = -START_R - 1; dx <= START_R + 1; dx++) {
          const c = (y + dy | 0) * this.w + (x + dx | 0), o = this.owner[c];
          if ((o && o !== top.id) || this.trailOf[c]) { ok = false; break; }
        }
      if (!ok) continue;
      let d = 1e9;
      for (const q of this.players) if (q && q.alive) d = Math.min(d, Math.hypot(q.x - x, q.y - y));
      if (d > bestD) { bestD = d; best = { x, y }; }
    }
    return best;
  }

  spawn(p, at) {
    const s = at || this.findSpawn();
    if (!s) return false;
    p.x = p.px = (s.x | 0) + 0.5;
    p.y = p.py = (s.y | 0) + 0.5;
    p.angle = p.pangle = p.target = Math.atan2(this.h / 2 - p.y, this.w / 2 - p.x);
    p.homeX = p.x; p.homeY = p.y;
    p.cell = this.cellAt(p.x, p.y);
    p.trail.length = 0; p.path.length = 0;
    p.wall = false; p.latch = null; p.spin = 0;
    p.alive = true; p.bornAt = this.time;
    const cx = s.x | 0, cy = s.y | 0;
    for (let dy = -START_R; dy <= START_R; dy++)
      for (let dx = -START_R; dx <= START_R; dx++)
        if (dx * dx + dy * dy <= START_R * START_R + 3) {
          const x = cx + dx, y = cy + dy;
          if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.claim(y * this.w + x, p);
        }
    this.touch();
    this.emit('spawn', { p });
    return true;
  }

  cellAt(x, y) { return clamp(y | 0, 0, this.h - 1) * this.w + clamp(x | 0, 0, this.w - 1); }

  /** Überträgt eine Zelle und führt die Zähler nach, damit Prozentwerte nie neu gezählt werden müssen. */
  claim(c, p) {
    const o = this.owner[c];
    if (o === p.id) return;
    if (o) { const v = this.players[o]; v.cells--; v.dirty = true; }
    this.owner[c] = p.id;
    p.cells++; p.dirty = true;
  }

  touch() {
    this.version++;
    for (const p of this.players) if (p && p.dirty) { p.dirty = false; p.contour++; }
  }

  // ------------------------------------------------------------------ Simulationsschritt

  step(dt) {
    this.time += dt;
    for (const p of this.players) {
      if (!p) continue;
      if (p.alive) this.move(p, dt);
      else if (p.respawnAt && !p.gone && this.time >= p.respawnAt) { if (this.spawn(p)) p.respawnAt = 0; else p.respawnAt = this.time + 2; }
    }
    this.headContacts();
    this.resolve();
    this.updateLeader();
  }

  /**
   * Lenkung + RAND-CLAMPING. Der Rand ist nie tödlich.
   *
   * 1. Kontakt: Zeigt die Fahrtrichtung in eine Wand, bleibt nur der Anteil entlang der Wand übrig.
   *    Der Kopf wird auf die Mitte der Randzelle geklemmt und fährt weiter, anstatt stehenzubleiben.
   * 2. Ecke: Der Tangentialanteil läuft in die zweite Wand, dieselbe Regel biegt also automatisch ab.
   * 3. Latch: Wer den Finger weiter in die Ecke drückt, würde nach dem Abbiegen zurück in die eigene
   *    Spur gelenkt. Solange sich die gewünschte Richtung kaum ändert, wird daher geradeaus gefahren.
   * 4. Wenden an der Wand dreht immer durchs Feldinnere. Über die Wandseite würde der Kopf auf der
   *    Stelle umklappen.
   */
  steer(p, dt) {
    const L = p.x <= MARGIN + 1e-6, R = p.x >= this.w - MARGIN - 1e-6;
    const T = p.y <= MARGIN + 1e-6, B = p.y >= this.h - MARGIN - 1e-6;
    p.wall = L || R || T || B;
    if (!p.wall) p.latch = null;
    if (p.latch !== null) {
      if (Math.abs(angleDiff(p.latch, p.target)) < 0.45) return;
      p.latch = null;
    }
    let target = p.target;
    if (p.wall) {
      let tx = Math.cos(target), ty = Math.sin(target);
      if ((L && tx < 0) || (R && tx > 0)) tx = 0;
      if ((T && ty < 0) || (B && ty > 0)) ty = 0;
      if (Math.hypot(tx, ty) < 0.2) return; // Wunsch zeigt (fast) senkrecht in die Wand: weitergleiten
      target = Math.atan2(ty, tx);
    }
    let d = angleDiff(p.angle, target);
    if (p.spin && (Math.abs(d) < 0.6 || Math.abs(angleDiff(p.spinFor, p.target)) > 0.6)) p.spin = 0;
    if (p.spin) {
      if (Math.sign(d) !== p.spin) d += p.spin * TAU;
    } else if (p.wall && Math.abs(d) > 1.6) {
      // Drehsinn so wählen, dass die Zwischenrichtung ins Feld zeigt
      const inward = Math.atan2((T ? 1 : 0) - (B ? 1 : 0), (L ? 1 : 0) - (R ? 1 : 0));
      const s = Math.sign(angleDiff(p.angle, inward)) || 1;
      if (Math.sign(d) !== s) d += s * TAU;
      p.spin = s; p.spinFor = p.target; // beibehalten: nach dem ersten Schritt ist der Wandkontakt schon weg
    }
    const max = p.turn * dt;
    p.angle += clamp(d, -max, max);
  }

  move(p, dt) {
    p.px = p.x; p.py = p.y; p.pangle = p.angle;
    const wasWall = p.wall;
    this.steer(p, dt);
    const dist = this.speed * p.speedMul * dt;
    let vx = Math.cos(p.angle), vy = Math.sin(p.angle);
    let nx = p.x + vx * dist, ny = p.y + vy * dist;
    const loX = MARGIN, hiX = this.w - MARGIN, loY = MARGIN, hiY = this.h - MARGIN;
    const hitX = nx < loX || nx > hiX, hitY = ny < loY || ny > hiY;

    if (hitX || hitY) {
      const tx = Math.cos(p.target), ty = Math.sin(p.target);
      // Gleitrichtung: beim ersten Kontakt zählt der Wunsch des Spielers, danach die Fahrtrichtung.
      const pick = (wish, cur, pos, size) => {
        if (!wasWall && Math.abs(wish) > 0.3) return Math.sign(wish);
        if (Math.abs(cur) > 0.02) return Math.sign(cur);
        return pos < size / 2 ? 1 : -1; // exakt senkrecht: zur offeneren Seite
      };
      if (hitX && hitY) { // genau in die Ecke: entlang der Achse weiter, die ins Feld führt
        if (Math.abs(vx) > Math.abs(vy)) { vx = 0; vy = ny < loY ? 1 : -1; } else { vy = 0; vx = nx < loX ? 1 : -1; }
      } else if (hitX) {
        const atEnd = p.y <= loY + 1e-6 ? 1 : p.y >= hiY - 1e-6 ? -1 : 0;
        vx = 0; vy = atEnd || pick(ty, vy, p.y, this.h);
      } else {
        const atEnd = p.x <= loX + 1e-6 ? 1 : p.x >= hiX - 1e-6 ? -1 : 0;
        vy = 0; vx = atEnd || pick(tx, vx, p.x, this.w);
      }
      p.angle = Math.atan2(vy, vx);
      const outward = Math.max(hitX ? (nx < loX ? -tx : tx) : 0, hitY ? (ny < loY ? -ty : ty) : 0);
      if (outward > 0.12) p.latch = p.target;
      // Beim Aufprall leicht abbremsen, dann mit vollem Tempo gleiten
      const f = wasWall ? 1 : 0.6;
      nx = clamp(nx, loX, hiX) ; ny = clamp(ny, loY, hiY);
      if (hitX) ny = clamp(p.y + vy * dist * f, loY, hiY);
      if (hitY && !hitX) nx = clamp(p.x + vx * dist * f, loX, hiX);
    }
    this.walk(p, nx, ny);
  }

  /**
   * Geht alle berührten Zellen in Reihenfolge ab. Schritte wechseln immer nur über eine Kante
   * (4-verbunden), nie diagonal: dadurch ist jede Spur eine lückenlose Barriere für den Flood-Fill
   * und keine Spur kann „zwischen zwei Zellen“ übersprungen werden, egal wie groß der Zeitschritt ist.
   */
  walk(p, nx, ny) {
    const x0 = p.x, y0 = p.y;
    let cx = clamp(x0 | 0, 0, this.w - 1), cy = clamp(y0 | 0, 0, this.h - 1);
    const ex = clamp(nx | 0, 0, this.w - 1), ey = clamp(ny | 0, 0, this.h - 1);
    const dx = nx - x0, dy = ny - y0;
    p.x = nx; p.y = ny;
    // Gebiet unter dem Kopf weggeklaut: sofort ab hier eine Spur beginnen
    if (!p.trail.length && this.owner[cy * this.w + cx] !== p.id) this.enter(p, cy * this.w + cx);
    while (cx !== ex || cy !== ey) {
      const tx = cx === ex ? Infinity : ((ex > cx ? cx + 1 : cx) - x0) / dx;
      const ty = cy === ey ? Infinity : ((ey > cy ? cy + 1 : cy) - y0) / dy;
      if (tx < ty) cx += ex > cx ? 1 : -1; else cy += ey > cy ? 1 : -1;
      if (!this.enter(p, cy * this.w + cx)) return;
    }
    if (p.trail.length) {
      const t = p.path, k = t.length;
      if (!k || Math.hypot(t[k - 2] - nx, t[k - 1] - ny) > 0.55) t.push(nx, ny);
    }
  }

  /** Kopf betritt Zelle c. Liefert false, wenn der Zug damit endet. */
  enter(p, c) {
    p.cell = c;
    // Fremde Spur auf dieser oder einer Nachbarzelle (der Kopf ist breiter als eine Zelle)
    const x = c % this.w, y = (c / this.w) | 0;
    this.cut(p, c);
    if (x > 0) this.cut(p, c - 1);
    if (x < this.w - 1) this.cut(p, c + 1);
    if (y > 0) this.cut(p, c - this.w);
    if (y < this.h - 1) this.cut(p, c + this.w);

    if (this.owner[c] === p.id) {
      if (p.trail.length) this.capture(p);
      return true;
    }
    if (this.trailOf[c] === p.id) return true; // die eigene Spur ist ungefährlich, man fährt einfach darüber
    if (!p.trail.length) p.path.push(p.px, p.py);
    this.trailOf[c] = p.id;
    this.trailIdx[c] = p.trail.length;
    p.trail.push(c);
    return true;
  }

  cut(p, c) {
    const t = this.trailOf[c];
    if (t && t !== p.id) this.kill(this.players[t], p, 'cut');
  }

  // ------------------------------------------------------------------ Eroberung

  /**
   * FLOOD-FILL beim Schließen der Spur.
   *
   * Schritt 1: Spur plus direkte Nachbarzellen gehen an den Spieler (Strichbreite, keine Haarlinien).
   * Schritt 2: Ausgehend von allen Zellen entlang der neuen Spur werden die angrenzenden NICHT eigenen
   *   Bereiche per 4er-Nachbarschaft geflutet und nummeriert. Für jeden Bereich merken wir uns die
   *   Größe und ob er den Arenarand berührt. Die Randabfrage (x == 0, x == w-1, …) übernimmt die Rolle
   *   eines Padding-Rahmens: „berührt den Rand“ heißt „wäre mit dem Außenring verbunden“.
   * Schritt 3: Entscheidung je Bereich:
   *   - berührt den Rand nicht  -> vollständig umschlossen, wird gefüllt (auch mehrere Inseln/Hohlformen)
   *   - berührt den Rand        -> der Rand zählt als Mauer. Der größte dieser Bereiche ist „draußen“,
   *                                alle kleineren sind von Spur + Rand eingeschlossene Taschen und
   *                                werden gefüllt. So bleibt am Rand nie ein Streifen übrig.
   *   Ist die Restarena nicht der Spur benachbart, gibt es kein „draußen“ unter den Kandidaten; das
   *   kann nur bei Spuren innerhalb eines schon umschlossenen Lochs passieren, und dort berührt
   *   kein Bereich den Rand.
   *
   * `line` ist normalerweise die eigene Spur; bei einer Eliminierung kommt die des Gegners dazu.
   */
  capture(p, line = p.trail) {
    const { w, h, owner, comp, queue } = this;
    const before = p.cells;
    const victims = new Map();
    const gained = [];
    const take = (c) => {
      const o = owner[c];
      if (o === p.id) return;
      if (o) { if (!victims.has(o)) victims.set(o, []); victims.get(o).push(c); }
      this.claim(c, p);
      gained.push(c);
    };

    for (const c of line) {
      const x = c % w, y = (c / w) | 0;
      take(c);
      if (x > 0) take(c - 1);
      if (x < w - 1) take(c + 1);
      if (y > 0) take(c - w);
      if (y < h - 1) take(c + w);
    }
    this.clearTrail(p);

    comp.fill(0);
    const areas = []; // { from, to, edge } – Abschnitt der Warteschlange
    let tail = 0;
    const strip = gained.length;
    for (let g = 0; g < strip; g++) {
      const gx = gained[g] % w, gy = (gained[g] / w) | 0;
      for (let k = 0; k < 8; k += 2) {
        const sx = gx + NB[k], sy = gy + NB[k + 1];
        if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
        const s = sy * w + sx;
        if (comp[s] || owner[s] === p.id) continue;
        const id = areas.length + 1;
        const from = tail;
        let head = tail, edge = false;
        comp[s] = id; queue[tail++] = s;
        while (head < tail) {
          const c = queue[head++], x = c % w, y = (c / w) | 0;
          if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
          if (x > 0 && !comp[c - 1] && owner[c - 1] !== p.id) { comp[c - 1] = id; queue[tail++] = c - 1; }
          if (x < w - 1 && !comp[c + 1] && owner[c + 1] !== p.id) { comp[c + 1] = id; queue[tail++] = c + 1; }
          if (y > 0 && !comp[c - w] && owner[c - w] !== p.id) { comp[c - w] = id; queue[tail++] = c - w; }
          if (y < h - 1 && !comp[c + w] && owner[c + w] !== p.id) { comp[c + w] = id; queue[tail++] = c + w; }
        }
        areas.push({ from, to: tail, edge });
      }
    }
    let outside = null;
    for (const a of areas) if (a.edge && (!outside || a.to - a.from > outside.to - outside.from)) outside = a;
    for (const a of areas) if (a !== outside) for (let i = a.from; i < a.to; i++) take(queue[i]);

    for (const [id, stolen] of victims) this.afterTheft(this.players[id], p, stolen);
    this.touch();
    this.emit('capture', { p, cells: gained, gain: p.cells - before });
  }

  /**
   * Kümmert sich um Bestohlene: Rest weg -> ausgeschieden, abgeschnittene Inseln -> verfallen.
   * „Abgeschnitten“ heißt: hing bis eben über die gestohlenen Zellen am selben Stück. Gebiete, die schon
   * vorher getrennt lagen (z. B. Beute aus einer Eliminierung), bleiben unangetastet.
   */
  afterTheft(v, thief, stolen) {
    if (!v.alive) return;
    if (v.cells <= 0) { this.kill(v, thief, 'swallow'); return; }
    const { w, h, owner, comp, queue } = this;
    comp.fill(0);
    const parts = [];
    let tail = 0;
    for (let s = 0; s < this.n; s++) {
      if (owner[s] !== v.id || comp[s]) continue;
      const from = tail, id = parts.length + 1; let head = tail;
      comp[s] = id; queue[tail++] = s;
      while (head < tail) {
        const c = queue[head++], x = c % w, y = (c / w) | 0;
        if (x > 0 && !comp[c - 1] && owner[c - 1] === v.id) { comp[c - 1] = id; queue[tail++] = c - 1; }
        if (x < w - 1 && !comp[c + 1] && owner[c + 1] === v.id) { comp[c + 1] = id; queue[tail++] = c + 1; }
        if (y > 0 && !comp[c - w] && owner[c - w] === v.id) { comp[c - w] = id; queue[tail++] = c - w; }
        if (y < h - 1 && !comp[c + w] && owner[c + w] === v.id) { comp[c + w] = id; queue[tail++] = c + w; }
      }
      parts.push([from, tail]);
    }
    if (parts.length < 2) return;
    // Teile, die über gestohlene Zellen verbunden waren, zu einer Gruppe zusammenfassen
    const group = parts.map((_, i) => i);
    const find = (i) => { while (group[i] !== i) i = group[i]; return i; };
    const open = new Set(stolen);
    for (const s of open) {
      open.delete(s);
      const stack = [s]; let first = -1;
      while (stack.length) {
        const c = stack.pop(), x = c % w;
        for (const d of [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, c - w, c + w]) {
          if (d < 0 || d >= this.n) continue;
          if (open.delete(d)) stack.push(d);
          else if (comp[d]) { const g = find(comp[d] - 1); if (first < 0) first = g; else group[g] = find(first); }
        }
      }
    }
    // Je Gruppe bleibt der Teil mit dem Kopf, sonst der größte
    const keep = new Map(), size = (i) => parts[i][1] - parts[i][0];
    const headPart = owner[v.cell] === v.id ? comp[v.cell] - 1 : -1;
    parts.forEach((_, i) => { const g = find(i), k = keep.get(g); if (k === undefined || i === headPart || (k !== headPart && size(i) > size(k))) keep.set(g, i); });
    for (let i = 0; i < parts.length; i++) {
      const q = parts[i];
      if (keep.get(find(i)) === i || (!this.cutIslands && q[1] - q[0] > 30)) continue; // Krümel verfallen immer
      for (let k = q[0]; k < q[1]; k++) owner[queue[k]] = 0;
      v.cells -= q[1] - q[0];
    }
    v.dirty = true;
  }

  clearTrail(p) {
    for (const c of p.trail) if (this.trailOf[c] === p.id) this.trailOf[c] = 0;
    p.trail.length = 0; p.path.length = 0; p.trailNo++;
  }

  // ------------------------------------------------------------------ Eliminierung

  /** Nur vormerken: Schneiden sich zwei im selben Schritt gegenseitig, scheiden beide aus. */
  /** Arena erobert: Der Rest geht an `p`, danach gehören ihm exakt 100 %. */
  conquer(p) {
    this.clearTrail(p);
    for (let c = 0; c < this.n; c++) this.claim(c, p);
    for (const q of this.players) if (q && q !== p && q.alive) this.kill(q, p, 'swallow');
    this.resolve();
    this.updateLeader();
  }

  kill(victim, by, reason) {
    if (!victim.alive || this.pending.some((k) => k.victim === victim)) return;
    this.pending.push({ victim, by, reason });
  }

  /** Kopf an Kopf: Wer auf eigenem Gebiet steht, ist sicher; draußen trifft es beide. */
  headContacts() {
    const ps = this.players;
    for (let i = 1; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], b = ps[j];
      if (!a.alive || !b.alive || Math.abs(a.x - b.x) > 2 || Math.abs(a.y - b.y) > 2) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) > HEAD_R * 1.3) continue;
      const ha = this.owner[a.cell] === a.id, hb = this.owner[b.cell] === b.id;
      if (!ha) this.kill(a, b, 'head');
      if (!hb) this.kill(b, a, 'head');
    }
  }

  /** Wiederbeleben: `cells` ist das Gebiet von vor dem Ausscheiden (kill-Ereignis). Leer = neuer Start auf freier Fläche. */
  revive(p, cells) {
    if (p.alive) return false;
    if (!cells.length) return this.spawn(p);
    for (const c of cells) this.claim(c, p);
    // Startplatz: tief im eigenen Gebiet und weit weg von allen Köpfen
    let best = cells[0], bs = -1;
    for (let k = 0; k < 150; k++) {
      const c = cells[(this.rng() * cells.length) | 0], x = c % this.w, y = (c / this.w) | 0;
      let d = 40;
      for (const q of this.players) if (q && q.alive) d = Math.min(d, Math.hypot(q.x - x, q.y - y));
      let deep = 0;
      while (deep < 8 && [[deep + 1, 0], [-deep - 1, 0], [0, deep + 1], [0, -deep - 1]].every(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < this.w && y + dy < this.h && this.owner[c + dy * this.w + dx] === p.id)) deep++;
      if (d + deep * 3 > bs) { bs = d + deep * 3; best = c; }
    }
    this.spawn(p, { x: best % this.w, y: (best / this.w) | 0 });
    for (const q of this.players) if (q && q !== p && q.alive && q.cells <= 0) this.kill(q, p, 'swallow');
    return true;
  }

  resolve() {
    if (!this.pending.length) return;
    const list = this.pending; this.pending = [];
    for (const { victim: v, by, reason } of list) {
      if (!v.alive) continue;
      if (v.human && this.gentle && reason !== 'swallow') { this.sendHome(v, reason); continue; }
      const share = this.share(v);
      v.alive = false;
      // BEUTE (gilt für Menschen und Bots): Gebiet UND gelaufene Linie gehen an den, der eliminiert hat.
      // Wenn beide im selben Schritt ausscheiden, wird es frei.
      const heir = by && by !== v && by.alive && !list.some((k) => k.victim === by) ? by : null;
      const cells = [];
      for (let c = 0; c < this.n; c++) if (this.owner[c] === v.id) { if (heir) this.claim(c, heir); else this.owner[c] = 0; cells.push(c); }
      v.cells = 0; v.dirty = true;
      const path = v.path.slice(), line = v.trail.slice();
      this.clearTrail(v);
      if (heir && line.length) this.link(heir, line);
      if (by && by !== v) by.kills++;
      this.touch();
      this.emit('kill', { victim: v, by, heir, reason, share, cells, path, x: v.x, y: v.y });
    }
  }

  /**
   * Verbindet beide Gebiete: Die Linie des Gegners wird zu Land des Siegers. Sie beginnt am Gebiet des
   * Gegners und reicht bis zum Berührungspunkt. War der Sieger selbst unterwegs, schließt dort auch
   * seine Spur, und die Kette Heimat – eigene Spur – fremde Linie – Beute ist lückenlos.
   */
  link(p, line) {
    const w = this.w, px = p.cell % w, py = (p.cell / w) | 0;
    let near = line[0], best = 1e9;
    for (const c of line) { const d = Math.abs((c % w) - px) + Math.abs(((c / w) | 0) - py); if (d < best) { best = d; near = c; } }
    const all = line.slice();
    if (best <= 5) { // sonst wurde der Gegner aus der Ferne geschluckt, dann gibt es keinen Berührungspunkt
      let x = near % w, y = (near / w) | 0;
      while (x !== px || y !== py) { if (x !== px) x += Math.sign(px - x); else y += Math.sign(py - y); all.push(y * w + x); }
      all.push(...p.trail);
    }
    this.capture(p, all);
  }

  /** Modus „Ruhig“: Spur verpufft, der Kopf startet wieder auf dem eigenen Gebiet. */
  sendHome(p, reason) {
    this.emit('oops', { p, reason, x: p.x, y: p.y, path: p.path.slice() });
    this.clearTrail(p);
    let c = this.cellAt(p.homeX, p.homeY);
    if (this.owner[c] !== p.id) c = this.nearestOwn(p, p.x, p.y);
    if (c < 0) return;
    p.x = p.px = (c % this.w) + 0.5; p.y = p.py = ((c / this.w) | 0) + 0.5;
    p.cell = c; p.latch = null; p.wall = false; p.spin = 0;
  }

  /** Nächstgelegene eigene Zelle; Rasterabtastung mit Schrittweite 2 genügt der Navigation. */
  nearestOwn(p, x, y) {
    let best = -1, bd = 1e9;
    for (let cy = 0; cy < this.h; cy += 2) {
      const dy = cy - y;
      if (dy * dy >= bd) continue;
      for (let cx = cy & 2 ? 1 : 0; cx < this.w; cx += 2) {
        if (this.owner[cy * this.w + cx] !== p.id) continue;
        const d = (cx - x) * (cx - x) + dy * dy;
        if (d < bd) { bd = d; best = cy * this.w + cx; }
      }
    }
    return best;
  }

  updateLeader() {
    let top = null, tie = false;
    for (const p of this.players) {
      if (!p || !p.alive) continue;
      if (!top || p.cells > top.cells) { top = p; tie = false; } else if (p.cells === top.cells) tie = true;
    }
    if (tie && !(this.leader && this.leader.alive && this.leader.cells === top.cells)) top = null;
    else if (tie) top = this.leader;
    if (top !== this.leader) {
      const prev = this.leader;
      this.leader = top;
      if (top) this.emit('leader', { p: top, prev });
    }
  }

  ranking() { return this.players.filter((p) => p && p.alive).sort((a, b) => b.cells - a.cells || a.id - b.id); }
}
