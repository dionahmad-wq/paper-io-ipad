/**
 * EINSTIEG  –  Zustandsautomat (lobby → play ⇄ pause → over) und Hauptschleife.
 *
 * Simulation und Rendering sind getrennt: Die Engine läuft in festen Schritten von 1/60 s, gezeichnet
 * wird bei jedem requestAnimationFrame (60 oder 120 Hz) mit Interpolation zwischen den letzten beiden
 * Zuständen. Das Spieltempo ist damit unabhängig von der Bildrate.
 */
import { Engine } from './engine.js';
import { Bot, makeBots } from './ai.js';
import { COLORS, Renderer, tones } from './renderer.js';
import { Input } from './input.js';
import { preloadFlag } from './flags.js';
import { play, unlock } from './audio.js';
import { save, store } from './storage.js';
import * as ui from './ui.js';

const STEP = 1 / 60, ROUND = 180, CROWN_MIN = 5;
const $ = (id) => document.getElementById(id);
const renderer = new Renderer($('game'));
const input = new Input($('game'), $('stick'));
const portrait = matchMedia('(orientation: portrait)');

let state = 'lobby', engine, me, bots = [], acc = 0, last = 0, hudAt = 0, overAt = 0, run = null;

const profile = () => ({ name: store.profile?.name || 'Du', flag: store.profile?.flag || 'de', color: store.settings.color, pattern: store.settings.pattern });

/** Baut eine Arena auf. In der Lobby steuert ein Bot die eigene Figur: das ist die Live-Vorschau. */
function build(preview) {
  const s = store.settings, calm = !preview && s.mode === 'calm';
  engine = new Engine({ cutIslands: s.islands, gentle: calm, speed: preview ? 0.62 : calm ? 0.85 : 1 });
  renderer.reset(); acc = 0;
  me = engine.addPlayer({ ...profile(), human: !preview });
  engine.spawn(me);
  const others = makeBots(preview ? 7 : s.bots, COLORS, me).map((b) => { preloadFlag(b.flag); const p = engine.addPlayer(b); engine.spawn(p); return p; });
  bots = others.map((p) => new Bot(engine, p, preview ? 'easy' : s.level));
  if (preview) bots.push(new Bot(engine, me, 'easy'));
  else me.turn = ui.SENS[s.sens][1];
  preloadFlag(me.flag);
  engine.drain();
}

function toLobby() {
  if (run) finish();
  for (const d of ['dlgPause', 'dlgOver', 'dlgSettings']) $(d).hidden = true;
  state = 'lobby'; run = null; input.setActive(false);
  build(true); ui.refreshLobby(); ui.setScreen('lobby');
}

function start() {
  if (!store.profile) { ui.openProfile(); return; }
  unlock(); $('dlgOver').hidden = true;
  build(false);
  run = { peak: 0, crown: 0, bestRank: 99, reason: '' };
  input.mode = store.settings.steer; input.clear(); input.setActive(true);
  document.activeElement?.blur();
  state = 'play'; ui.resetHud(); ui.setScreen('play'); play('start');
  if (!store.hinted) { ui.tip(ui.steerHint()); store.hinted = true; save(); }
}

function pause(quit = false) {
  if (state !== 'play') { if (state === 'pause') ui.pauseDialog(quit); return; }
  state = 'pause'; input.setActive(false); ui.pauseDialog(quit);
}
function resume() { if (state !== 'pause') return; ui.close('dlgPause'); input.mode = store.settings.steer; input.clear(); input.setActive(true); state = 'play'; }

/** Bestwerte fortschreiben. „Ruhig“ zählt nur für die Spielzeit, dort kann man ja nicht verlieren. */
function finish() {
  const b = store.best, r = run, ranked = store.settings.mode !== 'calm';
  run = null;
  r.kills = me.kills; r.seconds = engine.time; r.crowned = r.crown >= CROWN_MIN;
  r.record = ranked && r.peak > b.share + 0.0005 && b.games > 0;
  b.seconds += r.seconds; b.games++;
  if (ranked) { b.share = Math.max(b.share, r.peak); b.kills = Math.max(b.kills, r.kills); if (r.crowned) b.crowns++; }
  save();
  return r;
}

function gameOver(title, reason, delay, share) {
  if (state !== 'play') return;
  state = 'dying'; input.setActive(false); overAt = delay;
  Object.assign(run, { title, reason, share });
}

const REASONS = {
  self: () => 'Du hast deine eigene Spur berührt.',
  cut: (k) => `${k.name} hat deine Spur durchtrennt.`,
  head: (k) => `Du bist mit ${k.name} zusammengestoßen.`,
  swallow: (k) => `${k.name} hat dein ganzes Gebiet erobert.`,
};

// ------------------------------------------------------------------ Ereignisse der Engine

function handle(ev) {
  const live = state !== 'lobby', near = (x, y) => Math.hypot(x - me.x, y - me.y) < renderer.cam.view * 0.8;
  if (ev.type === 'capture') {
    const mine = ev.p === me, part = ev.gain / engine.n;
    renderer.addFlash(engine, ev.cells, '#ffffff', mine ? 0.6 : 0.35);
    if (mine && live) {
      play('capture', Math.min(1, part / 0.05));
      if (part >= 0.002) renderer.float(ev.p.x, ev.p.y, '+' + ui.pct(part), tones(me.color).dark);
      if (part > 0.012) { // große Fläche: Ring, Schnipsel entlang der neuen Fläche, kurzer Ruck
        renderer.ring(me.x, me.y, tones(me.color).trail, 9 + 90 * part); renderer.kick(0.25 + part * 3);
        for (let i = 0; i < 26; i++) { const c = ev.cells[(Math.random() * ev.cells.length) | 0]; renderer.burst(c % engine.w, (c / engine.w) | 0, me.color, 1, 1, 7); }
      }
    }
  } else if (ev.type === 'kill') {
    const { victim: v, by } = ev, c = v.color;
    renderer.addFlash(engine, ev.cells, tones(c).main, ev.heir ? 1.1 : 0.7); // Beute blendet von alter zu neuer Farbe über
    renderer.burst(ev.x, ev.y, c, near(ev.x, ev.y) ? 44 : 10, 2, 24); renderer.ring(ev.x, ev.y, tones(c).trail, 10);
    for (let i = 0; i < ev.path.length; i += 14) renderer.burst(ev.path[i], ev.path[i + 1], c, 1, 1, 6);
    if (v !== me || !live) v.respawnAt = engine.time + 2.5 + Math.random() * 2;
    if (!live) return;
    const crash = ev.reason === 'head';
    if (v === me) {
      ui.feed([by === v ? 'Eigene Spur berührt' : by, ...(by === v ? [] : [' → ', v])]);
      play('death'); renderer.kick(1);
      if (engine.gentle) { me.respawnAt = engine.time + 1.2; ui.tip('Dein Gebiet wurde erobert. Du startest neu.', 2600); } else gameOver('Game Over', REASONS[ev.reason](by), 1.15, ev.share);
    } else {
      ui.feed(by === v ? [v, 'traf die eigene Spur'] : [by, crash ? '×' : '→', v], by === me);
      if (by === me) { play('kill'); renderer.kick(0.5); renderer.float(ev.x, ev.y, ev.heir && ev.share > 0.0005 ? `Kill! +${ui.pct(ev.share)}` : 'Kill!', tones(me.color).dark); }
    }
  } else if (ev.type === 'oops') {
    renderer.burst(ev.x, ev.y, me.color, 30, 2, 18); renderer.kick(0.5); play('death'); input.clear();
    me.target = me.angle; ui.tip(ev.reason === 'self' ? 'Eigene Spur berührt. Zurück zur Basis.' : 'Spur durchtrennt. Zurück zur Basis.', 2200);
  } else if (ev.type === 'leader' && ev.p === me && live && engine.time > 3) { play('crown'); renderer.ring(me.x, me.y, '#ffc931', 12); }
}

// ------------------------------------------------------------------ Hauptschleife

function tick() {
  for (const b of bots) b.update();
  if (state === 'play' && me.alive) {
    const a = input.read(renderer.toScreen(me.x, me.y));
    if (a !== null) me.target = a;
  }
  engine.step(STEP);
  for (const ev of engine.drain()) handle(ev);
  if (state !== 'play' || !me.alive) return;
  const share = engine.share(me);
  run.peak = Math.max(run.peak, share);
  if (engine.leader === me) run.crown += STEP;
  if (engine.time > 3) run.bestRank = Math.min(run.bestRank, 1 + engine.players.filter((p) => p && p.alive && p.cells > me.cells).length);
  if (share >= 0.98) { play('win'); gameOver('Arena erobert!', 'Die ganze Arena gehört dir.', 1.4, share); }
  if (store.settings.mode === 'time') {
    const left = ROUND - engine.time;
    if (left <= 5 && Math.ceil(left) !== Math.ceil(left + STEP)) play('tick');
    if (left <= 0) {
      const place = engine.ranking().indexOf(me) + 1;
      play(place === 1 ? 'win' : 'crown');
      gameOver(place === 1 ? 'Gewonnen!' : 'Zeit abgelaufen', place === 1 ? 'Du hast die größte Fläche der Arena.' : `Du belegst Platz ${place}.`, 0.8, share);
    }
  }
}

let slow = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
  if (portrait.matches || document.hidden) return;
  const running = state !== 'pause' && state !== 'over';
  if (running) { acc += dt; while (acc >= STEP) { tick(); acc -= STEP; } }
  if (state === 'dying' && (overAt -= dt) <= 0) { const r = finish(); state = 'over'; if (r.bestRank > 11) r.bestRank = engine.players.length - 1; ui.overDialog(r); }

  const k = acc / STEP, view = running ? dt : 0;
  renderer.follow(engine, me.px + (me.x - me.px) * k, me.py + (me.y - me.py) * k, engine.share(me), dt, state === 'lobby' ? 1.25 : 1);
  renderer.draw(engine, me, running ? k : 1, view);
  if (state !== 'lobby' && now - hudAt > 100) {
    hudAt = now;
    if (state === 'play') ui.hud(engine, me, store.settings.mode === 'time' ? ROUND - engine.time : null);
    if (store.settings.map) renderer.mini($('mini'), engine, me);
  }
  // Ältere iPads: bei dauerhaft niedriger Bildrate einmalig die Auflösung senken
  slow = dt > 0.024 && dt < 0.1 ? slow + 1 : Math.max(0, slow - 2);
  if (slow > 150 && renderer.maxDpr > 1.5) { renderer.maxDpr = 1.5; renderer.resize(); slow = 0; }
}

// ------------------------------------------------------------------ Verdrahtung

Object.assign(ui.on, {
  start, resume, pause: () => { play('tap'); pause(); }, quit: () => { play('tap'); pause(true); }, lobby: () => { play('tap'); toLobby(); },
  changed(k) {
    if (state === 'lobby') { if (!k) build(true); else Object.assign(me, profile()); } // Farbe/Muster sofort in der Vorschau
    else if (k === 'sens') me.turn = ui.SENS[store.settings.sens][1];
  },
});
addEventListener('resize', () => renderer.resize());
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
portrait.addEventListener('change', () => { if (portrait.matches) pause(); renderer.resize(); });
for (const t of ['pointerdown', 'touchend', 'keydown']) addEventListener(t, unlock, { passive: true });
addEventListener('keydown', (e) => {
  if (e.code !== 'Escape' && e.code !== 'KeyP') return;
  if (e.target.tagName === 'INPUT') return;
  if (!$('dlgSettings').hidden) ui.close('dlgSettings'); else if (state === 'play') pause(); else if (state === 'pause') resume();
});

ui.init();
build(true);
if (!store.profile) ui.openProfile();
requestAnimationFrame(frame);

// Offline-Cache gibt es nur in sicheren Kontexten (HTTPS oder localhost), nicht über http im LAN.
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
