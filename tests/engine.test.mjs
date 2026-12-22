import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, WIN_SHARE } from '../src/engine.js';
import { Bot, makeBots } from '../src/ai.js';
import { ITEMS, buy, giftReady, reward, takeGift } from '../src/shop.js';
import fs from 'node:fs';

test('Münzen, Kauf und Tagesgeschenk', () => {
  const s = { coins: 100, owned: [], giftDay: '' }, [cheap] = ITEMS.filter((i) => i.price <= 100), dear = ITEMS.find((i) => i.price > 100);
  assert.equal(new Set(ITEMS.map((i) => i.key)).size, ITEMS.length);
  assert.equal(buy(s, dear), false); assert.equal(s.coins, 100);
  assert.ok(buy(s, cheap)); assert.equal(s.coins, 100 - cheap.price); s.coins = 999; assert.equal(buy(s, cheap), false, 'nicht doppelt'); assert.equal(s.coins, 999);
  assert.ok(takeGift(s)); assert.equal(s.coins, 1049); assert.ok(!giftReady(s) && !takeGift(s)); assert.equal(s.coins, 1049);
  assert.equal(reward({ peak: 0.129, kills: 3, crowned: true }, true), 37); assert.equal(reward({ peak: 0.129, kills: 3, crowned: true, bonus: 200 }, false), 12);
});

test('Versionsnummer in sw.js und storage.js stimmt überein', () => {
  const read = (f, re) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').match(re)[1];
  assert.equal(read('sw.js', /paper-io-ipad-(\d+)'/), read('src/storage.js', /VERSION = (\d+)/));
});

const seeded = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const make = (o = {}) => new Engine({ w: 70, h: 50, rng: seeded(1), ...o });
const add = (e, x, y, extra = {}) => { const p = e.addPlayer({ name: 'P', flag: 'de', color: '#f00', ...extra }); e.spawn(p, { x, y }); return p; };
/** Fährt mit scharfen Kurven eine Punktliste ab. */
const drive = (e, p, pts, dt = 1 / 60) => {
  p.turn = 500;
  for (const [x, y] of pts) for (let i = 0; i < 2000 && p.alive && Math.hypot(x - p.x, y - p.y) > 0.4; i++) { p.target = Math.atan2(y - p.y, x - p.x); e.step(dt); }
};
const add2 = (e) => { const p = e.addPlayer({ name: 'B' }); e.spawn(p); return p; };
const count = (e, p) => e.owner.reduce((n, o) => n + (o === p.id), 0);
/** Kein nicht-eigener Bereich außer dem größten darf übrig bleiben. */
const holes = (e, p) => {
  const seen = new Uint8Array(e.n), sizes = [];
  for (let s = 0; s < e.n; s++) { if (seen[s] || e.owner[s] === p.id) continue;
    const q = [s]; seen[s] = 1;
    for (let i = 0; i < q.length; i++) { const c = q[i], x = c % e.w;
      for (const [ok, d] of [[x > 0, c - 1], [x < e.w - 1, c + 1], [c >= e.w, c - e.w], [c < e.n - e.w, c + e.w]]) if (ok && !seen[d] && e.owner[d] !== p.id) { seen[d] = 1; q.push(d); } }
    sizes.push(q.length); }
  return sizes.sort((a, b) => b - a).slice(1);
};

test('Schleife im Feld wird samt Innenfläche gefüllt', () => {
  const e = make(), p = add(e, 20, 25);
  const before = p.cells;
  drive(e, p, [[40, 25], [40, 40], [20, 40], [20, 26]]);
  assert.ok(p.alive); assert.equal(p.trail.length, 0);
  assert.ok(p.cells > before + 250);
  assert.equal(e.owner[33 * e.w + 30], p.id);
  assert.equal(p.cells, count(e, p)); assert.deepEqual(holes(e, p), []);
});

test('Rand ist nicht tödlich, Spur an allen vier Kanten schließt lückenlos', () => {
  for (const pts of [[[30, 0], [55, 0], [55, 25], [31, 25]], [[30, 50], [55, 50], [55, 25], [31, 25]], [[0, 25], [0, 45], [30, 45], [30, 27]], [[70, 25], [70, 5], [30, 5], [30, 23]]]) {
    const e = make(), p = add(e, 30, 25);
    drive(e, p, pts.map(([x, y]) => [Math.min(69.5, Math.max(0.5, x)), Math.min(49.5, Math.max(0.5, y))]));
    assert.ok(p.alive, 'lebt'); assert.equal(p.trail.length, 0);
    assert.deepEqual(holes(e, p), [], 'keine Off-by-One-Lücke'); assert.equal(p.cells, count(e, p));
  }
});

test('Tasche zwischen Spur und Rand (1 Zelle Abstand) wird mit dem Rand verrechnet', () => {
  const e = make(), p = add(e, 6, 25);
  drive(e, p, [[0.5, 25], [0.5, 23], [2.5, 21], [2.5, 6], [0.5, 4], [12, 4], [12, 24], [8, 25]]);
  assert.ok(p.alive); assert.equal(e.owner[14 * e.w], p.id); assert.deepEqual(holes(e, p), []);
});

test('Dauerhaft gegen Wand und in die Ecke lenken: gleitet weiter, bleibt im Feld, stirbt nicht', () => {
  for (const a of [0, 0.3, 0.785, Math.PI / 2, 2.2, Math.PI, -1.2, -Math.PI / 2, -2.6]) {
    const e = make(), p = add(e, 35, 25);
    p.target = a; let still = 0;
    for (let i = 0; i < 60 * 6; i++) { e.step(1 / 60); if (Math.hypot(p.x - p.px, p.y - p.py) < 0.05) still++;
      assert.ok(p.x >= 0.5 && p.y >= 0.5 && p.x <= 69.5 && p.y <= 49.5); }
    assert.ok(p.alive, 'Winkel ' + a); assert.ok(still < 5);
  }
});

test('Wenden an der Wand dreht ins Feld statt in die eigene Spur', () => {
  const e = make(), p = add(e, 35, 25);
  drive(e, p, [[35, 49.5]]); p.turn = 7.5; p.target = 0.4;
  for (let i = 0; i < 60; i++) e.step(1 / 60);
  p.target = Math.PI - 0.2;
  for (let i = 0; i < 50; i++) e.step(1 / 60);
  assert.ok(p.alive); assert.ok(p.y < 49);
});

test('Eigene Spur ungefährlich, Spurschnitt, Sicherheit zu Hause', () => {
  let e = make(), p = add(e, 20, 25);
  drive(e, p, [[45, 25], [45, 35], [35, 35], [35, 15]]);
  assert.ok(p.alive && p.trail.length, 'über die eigene Spur gefahren, Spur bleibt offen');
  drive(e, p, [[20, 15], [20, 25]]);
  assert.ok(p.alive); assert.equal(p.trail.length, 0); assert.equal(e.owner[30 * e.w + 40], p.id, 'gekreuzte Schleife gefüllt'); assert.equal(e.owner[20 * e.w + 28], p.id);
  assert.deepEqual(holes(e, p), []); assert.equal(p.cells, count(e, p)); assert.ok(!e.trailOf.includes(p.id));

  // Fremde Spur wird auch erwischt, während man auf der eigenen fährt
  e = make(); p = add(e, 12, 25); const v = add(e, 40, 40);
  drive(e, p, [[40, 25], [40, 20], [30, 20]]); p.speedMul = 0.0001; drive(e, v, [[40, 27], [38.5, 26.5]]); v.speedMul = 0.0001; p.speedMul = 1;
  if (v.alive) drive(e, p, [[30, 25], [39, 25]]);
  assert.ok(p.alive && !v.alive);

  e = make(); const a = add(e, 15, 10, { human: true }), b = add(e, 30, 35);
  a.target = b.target = 0; a.speedMul = 0.0001;
  drive(e, b, [[30, 5]]); a.speedMul = 1; b.speedMul = 0.0001;
  drive(e, a, [[33, 10]]);
  assert.ok(!b.alive && a.alive); assert.equal(a.kills, 1);
  assert.equal(e.owner[35 * e.w + 30], a.id, 'Beute geht an a'); assert.equal(count(e, b), 0); assert.equal(a.cells, count(e, a));
});

test('Gebietsklau: Zähler stimmen, völlig geschlucktes Gebiet scheidet aus', () => {
  const e = make(), a = add(e, 12, 25), b = add(e, 38, 25);
  b.speedMul = 0.0001;
  drive(e, a, [[12, 10], [52, 10], [52, 42], [12, 42], [12, 27]]);
  assert.ok(a.alive); assert.ok(!b.alive); assert.equal(a.kills, 1);
  assert.equal(a.cells, count(e, a)); assert.equal(b.cells, 0);
});

test('Beute: getrennt liegendes Gebiet übersteht Diebstahl, gegenseitiges Ausscheiden macht frei', () => {
  let e = make(); const a = add(e, 12, 12, { human: true }), b = add(e, 55, 38), t = add(e, 12, 38);
  a.speedMul = b.speedMul = 0.0001;
  e.kill(b, a, 'cut'); e.step(1 / 60);
  assert.equal(e.owner[38 * e.w + 55], a.id);
  drive(e, t, [[16, 38], [16, 3], [24, 3], [24, 38], [13, 38]]); // schneidet den rechten Rand des Stammgebiets von a ab
  assert.ok(a.alive && t.alive); assert.equal(e.owner[38 * e.w + 55], a.id, 'Beute bleibt'); assert.equal(a.cells, count(e, a));
  e = make(); const c = add(e, 12, 12, { human: true }), d = add(e, 55, 38);
  e.kill(c, d, 'head'); e.kill(d, c, 'head'); e.step(1 / 60);
  assert.ok(!c.alive && !d.alive); assert.equal(e.owner.some((o) => o), false);
  e = make(); const f = add(e, 12, 12); e.owner.fill(f.id); f.cells = e.n;
  const g = e.addPlayer({ name: 'G' }); assert.ok(e.spawn(g), 'Einstieg auch in voller Arena'); assert.equal(f.cells, count(e, f)); assert.equal(g.cells, count(e, g));
});

test('Beute wird über die Linie des Gegners mit dem eigenen Gebiet verbunden', () => {
  const linked = (e, p) => { const seen = new Set([p.cell]), q = [p.cell]; // alles vom Kopf aus erreichbar?
    for (const c of q) for (const d of [c % e.w ? c - 1 : -1, (c + 1) % e.w ? c + 1 : -1, c - e.w, c + e.w]) if (d >= 0 && d < e.n && !seen.has(d) && e.owner[d] === p.id) { seen.add(d); q.push(d); }
    return seen.size === p.cells; };
  for (const away of [true, false]) {
    const e = make(), a = add(e, 15, 10), b = add(e, 55, 38);
    a.speedMul = 0.0001; drive(e, b, away ? [[55, 20], [30, 20]] : [[55, 11], [19, 11]]); b.speedMul = 0.0001; a.speedMul = 1;
    if (away) drive(e, a, [[36, 10], [36, 19]]); // unterwegs mit offener Spur; sonst trifft es b am Gebiet von a
    for (let i = 0; i < 60 && b.alive; i++) { a.target = away ? Math.PI / 2 : 0; e.step(1 / 60); }
    assert.ok(a.alive && !b.alive); assert.equal(e.owner[38 * e.w + 55], a.id); assert.equal(e.owner[25 * e.w + 55], a.id, 'Linie gehört a');
    assert.equal(a.trail.length, 0, 'eigene Spur geschlossen'); assert.ok(linked(e, a), 'ein zusammenhängendes Gebiet'); assert.equal(a.cells, count(e, a));
  }
});

test('Niemand startet im Gebiet eines Menschen', () => {
  const e = new Engine({ rng: seeded(3) }), me = add(e, 20, 100, { human: true });
  for (let c = 0; c < e.n; c++) if (c % e.w < e.w * 0.4) e.claim(c, me); // 40 % der Arena
  const mine = me.cells;
  for (let i = 0; i < 200; i++) { const b = add2(e); if (!b.alive) break; }
  assert.equal(me.cells, mine, 'keine einzige Zelle verloren');
  for (let c = 0; c < e.n; c++) if (!e.owner[c]) e.claim(c, me); // jetzt ist gar nichts mehr frei
  const full = me.cells, w = e.addPlayer({ name: 'W' }); assert.equal(e.spawn(w), false); assert.equal(me.cells, full);
  for (let y = 60; y < 72; y++) for (let x = 200; x < 212; x++) { const c = y * e.w + x; if (e.owner[c]) { e.players[e.owner[c]].cells--; e.owner[c] = 0; } }
  for (const q of e.players) if (q && q !== me) q.alive = false; // Testfiguren aus dem Weg
  w.respawnAt = 0.01; for (let i = 0; i < 3; i++) e.step(1 / 60);
  assert.ok(w.alive, 'nutzt die erste passende Lücke');
});

test('100 % sind erreichbar: einmal am Rand entlang, letzte Reste fallen zu', () => {
  const e = new Engine({ rng: seeded(5) }), me = add(e, 8, 8, { human: true });
  drive(e, me, [[e.w - 1, 1], [e.w - 1, e.h - 1], [1, e.h - 1], [1, 20], [8, 9], [1, 9], [1, 1], [12, 1], [9, 8]]);
  assert.ok(e.share(me) >= WIN_SHARE, 'Runde am Rand reicht: ' + e.share(me));
  for (let y = 60; y < 71; y++) for (let x = 100; x < 111; x++) { const c = y * e.w + x; e.owner[c] = 0; me.cells--; }
  const b = add(e, 105, 65); assert.ok(b.alive && e.share(me) < 1);
  e.conquer(me);
  assert.equal(e.share(me), 1); assert.equal(count(e, me), e.n); assert.ok(me.alive && !b.alive); assert.equal(e.leader, me);
});

test('Wiederbeleben gibt genau das alte Gebiet zurück', () => {
  const e = make(), me = add(e, 15, 12, { human: true }), b = add(e, 50, 35), had = me.cells;
  e.kill(me, b, 'cut'); e.step(1 / 60); const ev = e.drain().find((x) => x.type === 'kill');
  assert.ok(!me.alive); assert.equal(ev.cells.length, had); assert.equal(count(e, me), 0);
  assert.ok(e.revive(me, ev.cells)); assert.ok(me.alive); assert.ok(me.cells >= had); assert.equal(me.cells, count(e, me)); assert.equal(b.cells, count(e, b));
  assert.equal(e.owner[me.cell], me.id); e.step(1 / 60); assert.ok(me.alive); assert.equal(e.revive(me, ev.cells), false);
});

test('Große Zeitschritte überspringen keine Spur', () => {
  const e = make(), a = add(e, 20, 8), b = add(e, 10, 25);
  a.speedMul = b.speedMul = 0.0001; b.speedMul = 1; drive(e, b, [[60, 25]]); b.speedMul = 0.0001; a.speedMul = 1;
  drive(e, a, [[20, 16]]); a.target = a.angle = Math.PI / 2; e.step(1);
  assert.ok(!b.alive);
});

test('Bots: 5 Minuten Vollbetrieb, Buchführung konsistent, Rand wird genutzt', () => {
  for (const level of ['easy', 'normal', 'hard']) {
    const e = new Engine({ rng: seeded(7) });
    const bots = makeBots(10, Array.from({ length: 14 }, (_, i) => '#' + i), {}, e.rng).map((b) => { const p = e.addPlayer(b); e.spawn(p); return new Bot(e, p, level); });
    let wall = 0, max = 0; const why = {}; let caps = 0;
    const t0 = performance.now();
    for (let i = 0; i < 300 * 60; i++) {
      for (const b of bots) b.update(); e.step(1 / 60);
      for (const ev of e.drain()) { if (ev.type === 'kill') { why[ev.reason] = (why[ev.reason] || 0) + 1; ev.victim.respawnAt = e.time + 3; } if (ev.type === 'capture') caps++; }
      for (const b of bots) if (b.p.alive && b.p.wall) wall++;
      if (e.leader) max = Math.max(max, e.share(e.leader));
    }
    const ms = (performance.now() - t0) / 18000;
    for (const b of bots) assert.equal(b.p.cells, count(e, b.p));
    assert.ok(wall > 0 && caps > 50);
    console.log(level, 'Ausscheiden', why, 'Eroberungen', caps, 'Max', (max * 100).toFixed(1) + '%', 'Randzeit', (wall / 180000 * 100).toFixed(1) + '%', ms.toFixed(3) + ' ms/Schritt');
  }
});
