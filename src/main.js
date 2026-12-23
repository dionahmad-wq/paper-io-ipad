/**
 * EINSTIEG  –  Zustandsautomat (lobby → play ⇄ pause → over) und Hauptschleife.
 *
 * Simulation und Rendering sind getrennt: Die Engine läuft in festen Schritten von 1/60 s, gezeichnet
 * wird bei jedem requestAnimationFrame (60 oder 120 Hz) mit Interpolation zwischen den letzten beiden
 * Zuständen. Das Spieltempo ist damit unabhängig von der Bildrate.
 */
import { Engine, WIN_SHARE } from './engine.js';
import { Bot, makeBots } from './ai.js';
import { COLORS, Renderer, tones } from './renderer.js';
import { Input } from './input.js';
import { hasFlag, preloadFlag } from './flags.js';
import { play, unlock } from './audio.js';
import { revivePrice, rewardedAd } from './ads.js';
import { platform } from './platform.js';
import { deviceId, save, store } from './storage.js';
import { WIN_ARENA, WIN_TIME, reward } from './shop.js';
import { Guest, Host, MAX_HUMANS, SLOTS, cleanCode, netError, validCode } from './net.js';
import * as ui from './ui.js';

const STEP = 1 / 60, ROUND = 180, CROWN_MIN = 5;
const $ = (id) => document.getElementById(id);
const renderer = new Renderer($('game'));
const input = new Input($('game'), $('stick'));

let state = 'lobby', engine, me, bots = [], acc = 0, last = 0, hudAt = 0, overAt = 0, run = null;
let second = null; // zweite Chance: { cells, run, best, coins } nach dem Ausscheiden, einmal je Runde
let net = null; // Host | Guest | null (allein)
const mode = () => (net ? 'classic' : store.settings.mode); // online gibt es genau eine Spielart: Endlos-Arena

const profile = () => ({ name: store.profile?.name || 'Du', flag: store.profile?.flag || 'de', color: store.settings.color, pattern: store.settings.pattern, hat: store.settings.hat, line: store.settings.line, fx: store.settings.fx });

/** Baut eine Arena auf. In der Lobby steuert ein Bot die eigene Figur: das ist die Live-Vorschau. */
function build(preview) {
  const s = store.settings, calm = !preview && mode() === 'calm';
  engine = new Engine({ cutIslands: s.islands, gentle: calm, speed: preview ? 0.62 : calm ? 0.85 : 1 });
  renderer.reset(); acc = 0;
  me = engine.addPlayer({ ...profile(), human: !preview });
  engine.spawn(me);
  if (!preview && net) { bots = []; me.turn = ui.SENS[s.sens][1]; preloadFlag(me.flag); net.begin(engine); fillBots(); engine.drain(); return; }
  const others = makeBots(preview ? 7 : s.bots, COLORS, me).map((b) => { preloadFlag(b.flag); const p = engine.addPlayer(b); enter(p); return p; });
  bots = others.map((p) => new Bot(engine, p, preview ? 'easy' : s.level));
  if (preview) bots.push(new Bot(engine, me, 'easy'));
  else me.turn = ui.SENS[s.sens][1];
  preloadFlag(me.flag);
  engine.drain();
}

function toLobby() {
  if (run) finish();
  net?.close(); if (net) platform.room(null); net = null; ui.room(null); platform.playing(false);
  for (const d of ['dlgPause', 'dlgOver', 'dlgSettings', 'dlgOnline', 'dlgHost']) $(d).hidden = true;
  state = 'lobby'; run = null; input.setActive(false);
  build(true); ui.refreshLobby(); ui.setScreen('lobby');
}

function start() {
  if (!store.profile) { ui.openProfile(); return; }
  unlock(); $('dlgOver').hidden = $('dlgOnline').hidden = true;
  if (net?.role === 'guest') { if (!me.alive) net.respawn(); }
  else if (net?.engine) { me.kills = 0; enter(me); }
  else build(false);
  begin();
}

/** Einsteigen oder, wenn gerade nichts frei ist, auf den nächsten freien Platz warten. */
function enter(p) { p.respawnAt = engine.spawn(p) ? 0 : engine.time + 1; }

function begin() {
  run = { peak: 0, crown: 0, bestRank: 99, reason: '', t0: engine.time };
  input.mode = store.settings.steer; input.clear(); input.setActive(true);
  document.activeElement?.blur();
  state = 'play'; platform.playing(true); ui.resetHud(); ui.setScreen('play'); play('start');
  if (!store.hinted) { ui.tip(ui.steerHint()); store.hinted = true; save(); }
}

function pause(quit = false) {
  if (state !== 'play') { if (state === 'pause') ui.pauseDialog(quit, net?.role); return; }
  state = 'pause'; platform.playing(false); input.setActive(false); ui.pauseDialog(quit, net?.role);
}
function resume() { if (state !== 'pause') return; ui.close('dlgPause'); input.mode = store.settings.steer; input.clear(); input.setActive(true); state = 'play'; platform.playing(true); }

/** Nach der Werbung geht dieselbe Runde weiter: Gebiet, Kills und Zeit bleiben. */
async function revive() {
  const s = second;
  if (!s || state !== 'over') return;
  play('tap'); second = null; // Doppeltipp
  const ok = await rewardedAd();
  if (state !== 'over') return;
  if (!ok) { second = s; return; }
  if (!engine.revive(me, s.cells)) me.respawnAt = engine.time + 1;
  Object.assign(store.best, s.best); store.coins = s.coins - revivePrice; save(); // die Runde läuft weiter und wird erst am Ende gewertet
  run = { ...s.run, title: '', revived: true };
  $('dlgOver').hidden = true;
  input.mode = store.settings.steer; input.clear(); input.setActive(true);
  state = 'play'; platform.playing(true); ui.resetHud(); play('start');
}

/** Bestwerte fortschreiben. „Ruhig“ zählt nur für die Spielzeit, dort kann man ja nicht verlieren. */
function finish() {
  const b = store.best, r = run, ranked = mode() !== 'calm';
  run = null;
  r.kills = me.kills; r.seconds = Math.max(0, engine.time - r.t0); r.crowned = r.crown >= CROWN_MIN;
  r.record = ranked && r.peak > b.share + 0.0005 && b.games > 0;
  b.seconds += r.seconds; b.games++;
  if (ranked) { b.share = Math.max(b.share, r.peak); b.kills = Math.max(b.kills, r.kills); if (r.crowned) b.crowns++; }
  r.coins = reward(r, ranked); store.coins += r.coins;
  save();
  return r;
}

function gameOver(title, reason, delay, share) {
  if (state !== 'play' && !(net && state === 'pause')) return; // online kann es einen auch in der Pause erwischen
  $('dlgPause').hidden = $('dlgSettings').hidden = true;
  state = 'dying'; platform.playing(false); if (run.bonus) platform.celebrate(); input.setActive(false); overAt = delay;
  Object.assign(run, { title, reason, share });
}

const REASONS = {
  self: () => 'Du hast deine eigene Spur berührt.',
  cut: (k) => `${k.name} hat deine Spur durchtrennt.`,
  head: (k) => `Du bist mit ${k.name} zusammengestoßen.`,
  swallow: (k) => `${k.name} hat dein ganzes Gebiet erobert.`,
};

// ------------------------------------------------------------------ Online

/** Hält die Zahl der Bots bei der Wahl des Hosts; kommen viele Menschen dazu, machen Bots Platz (höchstens SLOTS Spieler insgesamt). */
function fillBots() {
  const here = engine.players.filter((p) => p && !p.gone), humans = here.filter((p) => p.human).length;
  bots = bots.filter((b) => !b.p.gone);
  const want = Math.max(0, Math.min(store.settings.netFill ? store.settings.netBots : 0, SLOTS - humans));
  for (const b of [...bots].sort((a, c) => a.p.cells - c.p.cells)) {
    if (bots.length <= want) break;
    bots.splice(bots.indexOf(b), 1);
    if (b.p.alive) engine.kill(b.p, null, 'left'); else { b.p.gone = true; b.p.respawnAt = 0; }
  }
  while (bots.length < want) {
    const names = new Set(here.map((p) => p.name)), used = new Set(here.map((p) => p.color));
    let pr; do [pr] = makeBots(1, COLORS.filter((c) => !used.has(c)), me); while (names.has(pr.name) || here.some((p) => p.flag === pr.flag));
    const p = engine.addPlayer(pr); if (!engine.spawn(p)) p.respawnAt = engine.time + 2;
    here.push(p); bots.push(new Bot(engine, p, store.settings.level));
  }
  net.rosterDirty = true;
}

const hostEvents = {
  count(n) { ui.onlineCount(n); platform.room(net.code, n < MAX_HUMANS && !net.locked); },
  join(g) {
    // Wunschfarbe, wenn kein Mensch sie hat; ein Bot mit derselben Farbe weicht aus
    const here = engine.players.filter((p) => p && !p.gone), used = new Set(here.map((p) => p.color));
    const free = COLORS.filter((c) => !used.has(c)), owner = here.find((p) => p.color === g.profile.color);
    const profile = { ...g.profile };
    if (owner?.human) profile.color = free[0]; else if (owner) owner.color = free[0];
    g.player = engine.addPlayer(profile); g.player.turn = ui.SENS[profile.sens][1];
    preloadFlag(profile.flag);
    fillBots(); enter(g.player);
    if (state !== 'lobby') ui.feed([g.player, 'ist dabei']);
  },
  leave(g) { if (g.player.alive) engine.kill(g.player, null, 'left'); else g.player.gone = true; setTimeout(() => { if (net?.engine) fillBots(); }, 200); },
  spawn(g) { g.player.kills = 0; if (!g.player.respawnAt) enter(g.player); },
  sens(g) { g.player.turn = ui.SENS[g.profile.sens][1]; },
};

/** Der Host lässt alle in einer frischen Arena von vorn beginnen. Das bisherige Ergebnis zählt. */
function restart() {
  if (net?.role !== 'host' || !net.engine) return;
  if (run) finish();
  for (const d of ['dlgPause', 'dlgOver', 'dlgSettings', 'dlgHost']) $(d).hidden = true;
  second = null; state = 'lobby'; build(false); begin(); ui.tip('Neue Runde!', 1800);
}

async function createRoom() {
  unlock(); ui.online('busy', { text: 'Raum wird erstellt …' });
  const n = net = new Host(hostEvents);
  try { const code = await n.open(); if (net !== n) { n.close(); return; } ui.room(code); platform.room(code); ui.onlineCount(1); ui.online('host', { code }); }
  catch (e) { if (net === n) { net = null; ui.online('menu', { text: netError(e) }); } }
}

async function joinRoom(code) {
  unlock(); ui.online('busy', { text: `Verbinde mit Raum ${code} …` });
  const n = net = new Guest({
    wait: () => ui.online('busy', { text: 'Verbunden! Die Runde beginnt, sobald der Host startet.' }),
    ready(e, mine) {
      if (run) finish(); // Neustart durch den Host
      second = null; for (const d of ['dlgPause', 'dlgOver', 'dlgSettings']) $(d).hidden = true;
      engine = e; me = mine; bots = []; renderer.reset();
      $('dlgOnline').hidden = true; ui.room(code); platform.room(code); begin();
    },
    stall: (v) => { if (v) ui.tip('Verbindung stockt oder der Host hat das Spiel verlassen …', 1600); },
    end(text) { if (net !== n) return; toLobby(); ui.online('menu', { text, code }); },
  });
  try { await n.open(code, { ...profile(), sens: store.settings.sens }, deviceId()); if (net !== n) n.close(); }
  catch (e) { n.close(); if (net === n) { net = null; ui.online('menu', { text: netError(e), code }); } }
}

/** Einladungslink (?raum=CODE): Code vorausfüllen, beitreten bleibt ein bewusster Tipp. */
let invite = platform.invited;
function offerRoom() {
  if (!invite || !validCode(invite)) return;
  const code = cleanCode(invite); invite = null;
  if (platform.portal) { joinRoom(code); return; } // dort war schon der Klick auf die Einladung die Entscheidung
  ui.online('menu', { code }); history.replaceState(null, '', location.pathname);
}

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
    if (net?.role === 'host' && ev.reason === 'left') ev.victim.gone = true;
    const { victim: v, by } = ev, c = v.color;
    renderer.addFlash(engine, ev.cells, tones(c).main, ev.heir ? 1.1 : 0.7); // Beute blendet von alter zu neuer Farbe über
    renderer.burst(ev.x, ev.y, c, near(ev.x, ev.y) ? 44 : 10, 2, 24, (by !== v && by?.fx) || ''); renderer.ring(ev.x, ev.y, tones(c).trail, 10);
    for (let i = 0; i < ev.path.length; i += 14) renderer.burst(ev.path[i], ev.path[i + 1], c, 1, 1, 6);
    if (!v.human && ev.reason !== 'left' && !(net?.role === 'guest' && net.engine)) v.respawnAt = engine.time + 2.5 + Math.random() * 2;
    if (!live) return;
    const crash = ev.reason === 'head';
    if (ev.reason === 'left') { if (v.human) ui.feed([v, 'ist gegangen']); return; }
    if (ev.reason === 'win') { ui.feed([v, 'hat die Arena erobert!'], v === me); if (v === me && run) { play('win'); run.bonus = WIN_ARENA; run.peak = 1; gameOver('Arena erobert!', 'Die ganze Arena gehört dir.', 1.4, ev.share); } return; }
    if (v === me) {
      ui.feed([by === v ? 'Eigene Spur berührt' : by, ...(by === v ? [] : [' → ', v])]);
      play('death'); renderer.kick(1);
      if (engine.gentle) { me.respawnAt = engine.time + 1.2; ui.tip('Dein Gebiet wurde erobert. Du startest neu.', 2600); } else { if (run) run.lost = ev.cells; gameOver('Game Over', REASONS[ev.reason](by), 1.15, ev.share); }
    } else {
      ui.feed(by === v ? [v, 'traf die eigene Spur'] : [by, crash ? '×' : '→', v], by === me);
      if (by === me) { play('kill'); renderer.kick(0.5); renderer.float(ev.x, ev.y, ev.heir && ev.share > 0.0005 ? `Kill! +${ui.pct(ev.share)}` : 'Kill!', tones(me.color).dark); }
    }
  } else if (ev.type === 'oops') {
    renderer.burst(ev.x, ev.y, me.color, 30, 2, 18); renderer.kick(0.5); play('death'); input.clear();
    me.target = me.angle; ui.tip(ev.reason === 'self' ? 'Eigene Spur berührt. Zurück zur Basis.' : 'Spur durchtrennt. Zurück zur Basis.', 2200);
  } else if (ev.type === 'leader' && ev.p === me && live && run && engine.time - run.t0 > 3) { play('crown'); renderer.ring(me.x, me.y, '#ffc931', 12); }
}

// ------------------------------------------------------------------ Hauptschleife

function tick() {
  for (const b of bots) b.update();
  if (state === 'play' && me.alive) {
    const a = input.read(renderer.toScreen(me.x, me.y));
    if (a !== null) me.target = a;
  }
  engine.step(STEP);
  for (const ev of engine.drain()) { if (net?.engine) net.event(ev); handle(ev); }
  if (net?.engine) for (const p of engine.ranking()) if (p.alive && engine.share(p) >= WIN_SHARE) { if (p.human) engine.conquer(p); engine.kill(p, null, 'win'); }
  track(STEP);
}

/** Statistik der eigenen Runde und Rundenende. */
function track(dt) {
  if (!run || run.title || !me.alive) return;
  const share = engine.share(me);
  run.peak = Math.max(run.peak, share);
  if (engine.leader === me) run.crown += dt;
  if (engine.time - run.t0 > 3) run.bestRank = Math.min(run.bestRank, 1 + engine.players.filter((p) => p && p.alive && p.cells > me.cells).length);
  if (net) return;
  if (share >= WIN_SHARE) {
    engine.conquer(me); run.peak = 1; run.bonus = WIN_ARENA; ui.hud(engine, me, null, engine.time - run.t0);
    play('win'); gameOver('Arena erobert!', '100 %! Die ganze Arena gehört dir.', 1.4, 1); return;
  }
  if (mode() === 'time') {
    const left = ROUND - engine.time;
    if (left <= 5 && Math.ceil(left) !== Math.ceil(left + STEP)) play('tick');
    if (left <= 0) {
      const place = engine.ranking().indexOf(me) + 1;
      play(place === 1 ? 'win' : 'crown'); if (place === 1) run.bonus = WIN_TIME;
      gameOver(place === 1 ? 'Gewonnen!' : 'Zeit abgelaufen', place === 1 ? 'Du hast die größte Fläche der Arena.' : `Du belegst Platz ${place}.`, 0.8, share);
    }
  }
}

let slow = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
  if (document.hidden) return;
  const running = !!net?.engine || (state !== 'pause' && state !== 'over');
  if (net?.role === 'guest' && net.engine) {
    if (state === 'play' && me.alive) net.steer(input.read(renderer.toScreen(me.x, me.y)));
    net.update(handle); acc = 0;
    if (!net) return; // Verbindung endete beim Einspielen
    track(dt);
  } else if (running) { acc += dt; while (acc >= STEP) { tick(); acc -= STEP; } if (net?.engine) net.flush(); }
  if (state === 'dying' && (overAt -= dt) <= 0) {
    second = run.lost && !run.revived && !net ? { cells: run.lost, run: { ...run }, best: { ...store.best }, coins: store.coins } : null;
    const r = finish(); state = 'over'; if (r.bestRank > 11) r.bestRank = engine.players.length - 1; ui.overDialog(r, !!second && second.coins >= revivePrice);
  }

  const k = acc / STEP, view = running ? dt : 0;
  renderer.follow(engine, me.px + (me.x - me.px) * k, me.py + (me.y - me.py) * k, engine.share(me), dt, state === 'lobby' ? 1.25 : 1);
  renderer.draw(engine, me, running ? k : 1, view);
  if (state !== 'lobby' && now - hudAt > 100) {
    hudAt = now;
    if (state === 'play') ui.hud(engine, me, mode() === 'time' ? ROUND - engine.time : null, run ? engine.time - run.t0 : 0);
    if (net && state === 'play' && !me.alive && engine.time - run.t0 > 1.5) ui.tip('Die Arena ist gerade voll. Du steigst ein, sobald Platz frei wird.', 900);
    if (store.settings.map) renderer.mini($('mini'), engine, me);
  }
  // Ältere iPads: bei dauerhaft niedriger Bildrate einmalig die Auflösung senken
  slow = dt > 0.024 && dt < 0.1 ? slow + 1 : Math.max(0, slow - 2);
  if (slow > 150 && renderer.maxDpr > 1.5) { renderer.maxDpr = 1.5; renderer.resize(); slow = 0; }
}

// ------------------------------------------------------------------ Verdrahtung

Object.assign(ui.on, {
  start, resume, revive, restart, manage: () => { play('tap'); if (net?.role === 'host') ui.hostDialog(net); }, lock(v) { net.locked = v; hostEvents.count(net.guests.size + 1); }, create: createRoom, join: joinRoom, pause: () => { play('tap'); pause(); }, quit: () => { play('tap'); pause(true); }, lobby: () => { play('tap'); toLobby(); },
  changed(k) {
    if (state === 'lobby') { if (!k) { build(true); offerRoom(); } else Object.assign(me, profile()); } // Farbe/Muster sofort in der Vorschau
    else if (k === 'sens') { me.turn = ui.SENS[store.settings.sens][1]; if (net?.role === 'guest') net.send({ k: 'sens', sens: store.settings.sens }); }
  },
});
addEventListener('resize', () => renderer.resize());
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('orientationchange', () => setTimeout(() => renderer.resize(), 350)); // iOS meldet die neue Größe verspätet
for (const t of ['pointerdown', 'touchend', 'keydown']) addEventListener(t, unlock, { passive: true });
addEventListener('keydown', (e) => {
  if (e.code !== 'Escape' && e.code !== 'KeyP') return;
  if (e.target.tagName === 'INPUT') return;
  if (!$('dlgSettings').hidden) ui.close('dlgSettings'); else if (!$('dlgHost').hidden) ui.close('dlgHost'); else if (state === 'play') pause(); else if (state === 'pause') resume();
});

if (!store.profile && platform.guest) { store.profile = { ...platform.guest, flag: hasFlag(platform.guest.flag) ? platform.guest.flag : 'un' }; save(); }
ui.init();
build(true);
if (!store.profile) ui.openProfile(); else if (platform.instantRoom && !invite) createRoom(); else offerRoom();
requestAnimationFrame(frame);
platform.onJoin((code) => { if (validCode(code)) { toLobby(); joinRoom(cleanCode(code)); } });
platform.loaded();

// Offline-Cache gibt es nur in sicheren Kontexten (HTTPS oder localhost), nicht über http im LAN.
if (!platform.portal && 'serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
