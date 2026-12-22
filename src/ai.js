/**
 * KI-GEGNER
 *
 * Jeder Bot denkt nur ein paar Mal pro Sekunde (Reaktionszeit je nach Schwierigkeit) und setzt dabei
 * lediglich `player.target`. Für ihn gelten also exakt dieselben Lenk-, Rand- und Kollisionsregeln
 * wie für den Menschen.
 *
 *   home    auf eigenem Gebiet, sucht einen lohnenden Ausgang
 *   out     zieht eine Schleife über zwei Wegpunkte (raus, seitwärts)
 *   back    fährt zur nächsten eigenen Zelle und schließt
 *   hunt    schneidet eine fremde Spur
 */
import { angleDiff, HEAD_R } from './engine.js';
import { ITEMS } from './shop.js';

export const LEVELS = {
  easy: { name: 'Entspannt', think: 0.26, turn: 5, loop: [7, 15], sight: 0, hunt: 0, caution: 1.9, look: 11, slip: 0.05, rest: 1.1 },
  normal: { name: 'Normal', think: 0.15, turn: 6.5, loop: [10, 24], sight: 34, hunt: 0.45, caution: 1.45, look: 15, slip: 0.015, rest: 0.45 },
  hard: { name: 'Aggressiv', think: 0.09, turn: 7.5, loop: [13, 34], sight: 60, hunt: 0.9, caution: 1.2, look: 19, slip: 0.004, rest: 0.12 },
};

const BOT_NAMES = ['Baran', 'Leyla', 'Mika', 'Zana', 'Noor', 'Yusuf', 'Emma', 'Rojin', 'Luca', 'Sofia', 'Karim', 'Dilan', 'Jonas', 'Amira', 'Tariq', 'Hana',
  'Mateo', 'Freya', 'Sam', 'Elif', 'Kenji', 'Zoé', 'Omar', 'Nina', 'Papierflieger', 'Kantenkratzer', 'Schnippschnapp', 'Eckensteher', 'Origami', 'Locher', 'Tacker', 'Büroklammer',
  'FlächenFritz', 'Radiergummi', 'Zickzack', 'Lineal', 'Konfetti', 'Bastelkleber'];
const BOT_FLAGS = ['kurdistan', 'ps', 'de', 'tr', 'fr', 'it', 'es', 'br', 'jp', 'us', 'gb', 'ma', 'pl', 'se', 'nl', 'al', 'gr', 'ca', 'mx', 'in', 'kr', 'eg', 'at', 'ch', 'ua', 'pt',
  'ar', 'ng', 'za', 'au', 'sy', 'iq', 'lb', 'ir', 'xk', 'ba', 'hr', 'r-ca-qc', 'gb-sct', 'gb-wls', 'x-bayern', 'es-pv', 'x-amazigh', 'r-wiphala', 'x-pirate', 'x-peace', 'eu'];
const BOT_PATTERNS = ['solid', 'solid', 'stripes', 'dots', 'checks', 'zigzag', 'waves', 'flag'];

const BOT_HATS = ITEMS.filter((i) => i.kind === 'hat').map((i) => i.id);

const pickOut = (list, rng) => list.splice((rng() * list.length) | 0, 1)[0];

/** Stellt unterscheidbare Gegner zusammen: keine doppelten Namen, Flaggen oder Farben. */
export function makeBots(count, colors, avoid, rng = Math.random) {
  const names = BOT_NAMES.filter((n) => n !== avoid.name);
  const flags = BOT_FLAGS.filter((f) => f !== avoid.flag);
  const cols = colors.filter((c) => c !== avoid.color);
  return Array.from({ length: count }, () => ({
    name: pickOut(names, rng), flag: pickOut(flags, rng), color: pickOut(cols, rng), pattern: BOT_PATTERNS[(rng() * BOT_PATTERNS.length) | 0],
    hat: rng() < 0.35 ? BOT_HATS[(rng() * BOT_HATS.length) | 0] : '',
  }));
}

export class Bot {
  constructor(engine, player, level) {
    this.e = engine; this.p = player;
    this.lv = LEVELS[level] || LEVELS.normal;
    player.turn = this.lv.turn;
    this.reset();
  }

  reset() {
    this.mode = 'home'; this.goal = null; this.points = [];
    this.next = 0; this.waitUntil = 0; this.outSince = 0; this.born = this.p.bornAt;
    this.bold = 0.75 + this.e.rng() * 0.5; // Temperament: skaliert die Schleifengröße
  }

  update() {
    const { e, p, lv } = this;
    if (!p.alive) return;
    if (p.bornAt !== this.born) this.reset();
    if (e.time < this.next) return;
    this.next = e.time + lv.think * (0.8 + e.rng() * 0.4);

    const home = e.owner[p.cell] === p.id;
    if (home && this.mode !== 'home' && this.mode !== 'hunt') { this.mode = 'home'; this.goal = null; this.waitUntil = e.time + lv.rest * e.rng(); }
    if (home) this.outSince = e.time;
    else if (this.mode === 'home') this.leave();

    if (!home && this.mode !== 'back' && this.inDanger()) this.goBack();
    if (this.mode === 'hunt' || (lv.hunt && this.mode !== 'back' && !this.giant())) this.lookForPrey(home);

    let goal;
    if (this.mode === 'hunt') goal = this.goal;
    else if (this.mode === 'home') goal = this.homeGoal();
    else if (this.mode === 'out') {
      const q = this.points[0];
      if (Math.hypot(q.x - p.x, q.y - p.y) < 3.5) this.points.shift();
      if (!this.points.length || e.time - this.outSince > 7) this.goBack();
      goal = this.points[0];
    }
    if (this.mode === 'back') {
      const c = e.nearestOwn(p, p.x, p.y);
      goal = c < 0 ? { x: p.homeX, y: p.homeY } : { x: (c % e.w) + 0.5, y: ((c / e.w) | 0) + 0.5 };
    }
    if (e.rng() < lv.slip) { p.target = p.angle + (e.rng() - 0.5) * 1.2; return; } // kleiner Lenkfehler
    p.target = this.safeAngle(Math.atan2(goal.y - p.y, goal.x - p.x), home);
  }

  /**
   * Durch die Beute-Regel wachsen Bots sprunghaft. Ab einem Viertel der Arena werden sie übermütig: weite
   * Ausflüge, kein Blick auf Verfolger, keine Jagd. So wechselt die Führung, statt dass einer alles besitzt.
   */
  giant() { return this.e.share(this.p) > 0.25; }

  goBack() { this.mode = 'back'; this.points = []; }

  /** Ausgang wählen: nahe, möglichst fremdes oder freies Gebiet. Punkte am Rand sind ausdrücklich erlaubt. */
  homeGoal() {
    const { e, p } = this;
    const g = this.goal;
    if (g && e.owner[e.cellAt(g.x, g.y)] !== p.id && e.time < g.until) return g;
    let best = null, bs = -1e9;
    for (let k = 0; k < 18; k++) {
      const a = e.rng() * Math.PI * 2, r = 8 + e.rng() * (k < 12 ? 30 : 110);
      const x = Math.min(e.w - 0.5, Math.max(0.5, p.x + Math.cos(a) * r)), y = Math.min(e.h - 0.5, Math.max(0.5, p.y + Math.sin(a) * r));
      const o = e.owner[e.cellAt(x, y)];
      if (o === p.id) continue;
      let s = -r - Math.abs(angleDiff(p.angle, a)) * 4 + (o ? 7 : 0);
      if (e.leader && o === e.leader.id) s += 5;
      if (e.time < this.waitUntil) s -= 20;
      if (s > bs) { bs = s; best = { x, y, until: e.time + 5 }; }
    }
    this.goal = best || { x: e.w / 2, y: e.h / 2, until: e.time + 1 };
    return this.goal;
  }

  /** Beim Verlassen des Gebiets die Schleife planen: geradeaus, dann seitlich versetzt zurück. */
  leave() {
    const { e, p, lv } = this;
    this.mode = 'out'; this.outSince = e.time;
    const size = this.giant() ? 3 : Math.min(2.2, 1 + e.share(p) * 5) * this.bold;
    const d1 = (lv.loop[0] + e.rng() * (lv.loop[1] - lv.loop[0])) * size;
    const d2 = d1 * (0.6 + e.rng() * 0.7);
    const a = p.angle, s = e.rng() < 0.5 ? 1 : -1;
    const cl = (x, y) => ({ x: Math.min(e.w - 0.5, Math.max(0.5, x)), y: Math.min(e.h - 0.5, Math.max(0.5, y)) });
    const p1 = cl(p.x + Math.cos(a) * d1, p.y + Math.sin(a) * d1);
    const side = (q) => cl(p1.x + Math.cos(a + (q * Math.PI) / 2) * d2, p1.y + Math.sin(a + (q * Math.PI) / 2) * d2);
    let p2 = side(s);
    if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < d2 * 0.5) p2 = side(-s); // Wand im Weg: andere Seite
    this.points = [p1, p2];
  }

  /** Kommt ein Gegner eher an meine Spur als ich nach Hause? */
  inDanger() {
    const { e, p, lv } = this;
    if (this.giant()) return false;
    const c = e.nearestOwn(p, p.x, p.y);
    if (c < 0) return false;
    const home = Math.hypot((c % e.w) - p.x, ((c / e.w) | 0) - p.y);
    if (p.trail.length > 170 * this.bold) return true;
    for (const q of e.players) {
      if (!q || q === p || !q.alive) continue;
      let d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d > 90) continue;
      for (let i = 0; i < p.trail.length; i += 5) {
        const t = p.trail[i];
        d = Math.min(d, Math.hypot((t % e.w) - q.x, ((t / e.w) | 0) - q.y));
      }
      if (d < (home + 5) * lv.caution * 0.8) return true;
    }
    return false;
  }

  lookForPrey(home) {
    const { e, p, lv } = this;
    let best = null, bs = lv.sight;
    for (const q of e.players) {
      if (!q || q === p || !q.alive || !q.trail.length) continue;
      if (q.human && e.gentle) continue;
      const hx = e.nearestOwn(q, q.x, q.y);
      const qHome = hx < 0 ? 60 : Math.hypot((hx % e.w) - q.x, ((hx / e.w) | 0) - q.y);
      for (let i = 0; i < q.trail.length; i += 3) {
        const t = q.trail[i], x = (t % e.w) + 0.5, y = ((t / e.w) | 0) + 0.5;
        const d = Math.hypot(x - p.x, y - p.y) * (q === e.leader && e.share(q) > 0.2 ? 0.55 : 1); // Riesen sind lohnende Beute
        if (d < bs && d < qHome * 1.15 + 5) { bs = d; best = { x, y }; }
      }
    }
    if (!best) { if (this.mode === 'hunt') { this.goal = null; if (home) this.mode = 'home'; else this.goBack(); } return; }
    if (this.mode === 'hunt') { this.goal = best; return; }
    // Nur zuschlagen, wenn Laune und eigene Lage passen (von zu Hause aus oder sehr nah)
    if ((home || bs < 14) && e.rng() < lv.hunt * lv.think * 4) { this.mode = 'hunt'; this.goal = best; }
  }

  /**
   * Simuliert für mehrere Lenkwinkel die nächsten Zellen inklusive Wendekreis und Rand-Clamping
   * und nimmt den Winkel, der dem Wunsch am nächsten kommt, ohne in die eigene Spur zu führen.
   */
  safeAngle(want, home) {
    const { e, p, lv } = this;
    if (home && !p.trail.length) return want;
    let best = want, bs = 1e9;
    for (let k = 0; k < 15; k++) {
      const off = (k & 1 ? 1 : -1) * ((k + 1) >> 1) * 0.44;
      const free = this.probe(want + off, lv.look);
      const s = Math.abs(off) + (free < lv.look ? 6 + (lv.look - free) * 1.5 : 0);
      if (s < bs) { bs = s; best = want + off; }
      if (k === 0 && free >= lv.look) break; // direkter Weg ist frei
    }
    return best;
  }

  probe(target, steps) {
    const { e, p } = this;
    let x = p.x, y = p.y, a = p.angle;
    const turn = (p.turn / (e.speed * p.speedMul)) * 0.9, len = p.trail.length;
    for (let i = 1; i <= steps; i++) {
      const d = angleDiff(a, target);
      a += Math.max(-turn, Math.min(turn, d));
      x = Math.min(e.w - 0.5, Math.max(0.5, x + Math.cos(a)));
      y = Math.min(e.h - 0.5, Math.max(0.5, y + Math.sin(a)));
      const cx = x | 0, cy = y | 0;
      for (let k = 0; k < 5; k++) {
        const qx = cx + (k === 1 ? 1 : k === 2 ? -1 : 0), qy = cy + (k === 3 ? 1 : k === 4 ? -1 : 0);
        if (qx < 0 || qy < 0 || qx >= e.w || qy >= e.h) continue;
        const c = qy * e.w + qx;
        if (e.trailOf[c] === p.id && len - e.trailIdx[c] > 9 + HEAD_R) return i;
      }
      if (e.owner[cy * e.w + cx] === p.id) return steps; // zu Hause angekommen, ab hier sicher
    }
    return steps;
  }
}
