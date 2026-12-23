/**
 * ONLINE-RÄUME (WebRTC über PeerJS, kein eigener Server)
 *
 * Der Raum-Ersteller („Host“) rechnet die einzige gültige Simulation. Gäste schicken nur ihre Lenkrichtung
 * und bekommen 20-mal pro Sekunde den Zustand. Ein öffentlicher Vermittlungsdienst (PeerJS) stellt lediglich
 * die Verbindung her; die Spieldaten laufen danach direkt zwischen den Geräten.
 *
 *   Gast -> Host   hi {profile} · in {a} · spawn · ping · bye
 *   Host -> Gast   locked · kicked · wait · full {you, roster, grid, paths} · s {t, p, g, ev} · roster · bye
 *
 * Alles, was über die Leitung kommt, gilt als nicht vertrauenswürdig und wird vor der Verwendung geprüft.
 */
import { Engine, Player } from './engine.js';
import { hasFlag } from './flags.js';
import { COLORS, PATTERNS } from './renderer.js';
import { isItem } from './shop.js';

const PREFIX = 'paper-io-ipad-v2-', ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ', CODE_LEN = 5;
export const MAX_HUMANS = 8, SLOTS = 10;
const SEND_EVERY = 1 / 20, DELAY = 0.12, HOST_TIMEOUT = 20000, STALL = 2500;
const REASONS = ['self', 'cut', 'head', 'swallow', 'left', 'win'];

export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LEN);
export const validCode = (s) => cleanCode(s).length === CODE_LEN;
const makeCode = () => Array.from(crypto.getRandomValues(new Uint32Array(CODE_LEN)), (v) => ALPHABET[v % ALPHABET.length]).join('');

function cleanProfile(p) {
  p = p && typeof p === 'object' ? p : {};
  const name = String(p.name || '').replace(/[^\p{L}\p{M}\p{N} ._\-]/gu, '').trim();
  return {
    name: [...name].slice(0, 14).join('') || 'Gast', flag: hasFlag(p.flag) ? p.flag : 'un',
    color: COLORS.includes(p.color) ? p.color : COLORS[0], pattern: PATTERNS.some(([k]) => k === p.pattern) || isItem('pattern', p.pattern) ? p.pattern : 'solid',
    hat: isItem('hat', p.hat) ? p.hat : '', line: isItem('line', p.line) ? p.line : '', fx: isItem('fx', p.fx) ? p.fx : '',
    sens: ['soft', 'normal', 'quick'].includes(p.sens) ? p.sens : 'normal', human: !!p.human,
  };
}

let loading = null;
/** PeerJS wird erst geladen, wenn jemand wirklich online spielen will. */
function loadPeer() {
  loading ||= new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = 'vendor/peerjs.min.js'; s.onload = () => ok(window.Peer || window.peerjs.Peer); s.onerror = () => { loading = null; bad(new Error('offline')); };
    document.head.append(s);
  });
  return loading;
}
async function openPeer(id) {
  const Peer = await loadPeer(), opts = { debug: 0, ...window.PAPER_PEER };
  return new Promise((ok, bad) => {
    const peer = id ? new Peer(id, opts) : new Peer(opts);
    const t = setTimeout(() => { peer.destroy(); bad(new Error('timeout')); }, 12000);
    const fail = (e) => { clearTimeout(t); peer.destroy(); bad(e); };
    peer.once('open', () => { clearTimeout(t); peer.off('error', fail); ok(peer); });
    peer.on('error', fail);
  });
}

// ------------------------------------------------------------------ Raster als Lauflängen [Start, Länge, Besitzer, …]

/** Unterschiede zwischen `prev` und `cur`; `prev` wird dabei nachgezogen. */
export function diffRuns(prev, cur) {
  const out = [];
  for (let i = 0; i < cur.length; i++) {
    if (prev[i] === cur[i]) continue;
    const o = cur[i], s = i;
    while (i < cur.length && cur[i] === o && prev[i] !== o) prev[i++] = o;
    out.push(s, i - s, o); i--;
  }
  return out;
}

// ------------------------------------------------------------------ Host

export class Host {
  /** @param cb { count(n), join(client), leave(client), spawn(client) } */
  constructor(cb) { this.cb = cb; this.guests = new Set(); this.engine = null; this.role = 'host'; this.lastSend = 0; this.events = []; this.locked = false; this.banned = new Set(); }

  async open() {
    for (let k = 0; ; k++) {
      this.code = makeCode();
      try { this.peer = await openPeer(PREFIX + this.code); break; } catch (e) { if (e.type !== 'unavailable-id' || k > 3) throw e; }
    }
    this.peer.on('connection', (c) => this.accept(c));
    // Verbindung zum Vermittler verloren: laufende Gäste stört das nicht, neue brauchen ihn aber
    this.peer.on('disconnected', () => { if (!this.closed) setTimeout(() => { if (!this.closed && !this.peer.destroyed) this.peer.reconnect(); }, 2000); });
    this.peer.on('error', () => {});
    this.watch = setInterval(() => { for (const g of this.guests) if (Date.now() - g.seen > HOST_TIMEOUT) this.drop(g); }, 3000);
    return this.code;
  }

  accept(conn) {
    const g = { conn, seen: Date.now(), profile: null, player: null };
    conn.on('data', (m) => { g.seen = Date.now(); try { this.receive(g, m); } catch { /* fehlerhafte Nachricht verwerfen */ } });
    conn.on('close', () => this.drop(g)); conn.on('error', () => this.drop(g));
    setTimeout(() => { if (!g.profile) conn.close(); }, 10000);
  }

  receive(g, m) {
    if (!m || typeof m !== 'object') return;
    if (m.k === 'hi' && !g.profile) {
      const id = typeof m.id === 'string' ? m.id.slice(0, 40) : '', no = this.banned.has(id) ? 'kicked' : this.locked ? 'locked' : this.guests.size + 1 >= MAX_HUMANS ? 'full-room' : '';
      if (no) { g.conn.send({ k: no }); setTimeout(() => g.conn.close(), 500); return; }
      g.id = id;
      g.profile = { ...cleanProfile(m.profile), human: true };
      this.guests.add(g); this.cb.count(this.guests.size + 1);
      if (this.engine) this.enter(g); else g.conn.send({ k: 'wait' });
    } else if (m.k === 'in' && g.player && Number.isFinite(m.a)) g.player.target = Math.atan2(Math.sin(m.a), Math.cos(m.a));
    else if (m.k === 'sens' && g.player) { g.profile = { ...cleanProfile({ ...g.profile, sens: m.sens }) }; this.cb.sens(g); }
    else if (m.k === 'spawn' && g.player && !g.player.alive) this.cb.spawn(g);
    else if (m.k === 'bye') this.drop(g);
  }

  drop(g) {
    if (!this.guests.delete(g)) return;
    g.conn.close(); this.cb.count(this.guests.size + 1);
    if (g.player) this.cb.leave(g);
  }

  /** Wirft einen Gast raus und sperrt sein Gerät für diesen Raum. */
  kick(g) {
    if (!this.guests.delete(g)) return;
    if (g.id) this.banned.add(g.id);
    try { g.conn.send({ k: 'kicked' }); } catch { /* schon weg */ }
    setTimeout(() => g.conn.close(), 500);
    if (g.player) this.cb.leave(g);
    g.player = null; this.cb.count(this.guests.size + 1);
  }

  /** Runde beginnt (auch von vorn): alle Gäste aufnehmen. */
  begin(engine) {
    this.lastSend = -1; this.engine = engine; this.sent = new Uint8Array(engine.n); this.version = -1; this.events = [];
    for (const g of this.guests) this.enter(g);
  }

  enter(g) {
    g.anew = !!g.player; // Neustart: Der Gast verwirft die alte Arena
    this.cb.join(g);
    g.fresh = true; this.rosterDirty = true;
  }

  /** Von der Hauptschleife mit jedem Engine-Ereignis gefüttert. */
  event(ev) {
    if (ev.type === 'capture') this.events.push(['c', ev.p.id, ev.gain]);
    else if (ev.type === 'kill') this.events.push(['k', ev.victim.id, ev.by ? ev.by.id : 0, REASONS.indexOf(ev.reason), ev.share, ev.heir ? 1 : 0, ev.x, ev.y]);
  }

  roster() { return this.engine.players.filter((p) => p && !p.gone).map((p) => [p.id, { name: p.name, flag: p.flag, color: p.color, pattern: p.pattern, hat: p.hat, line: p.line, fx: p.fx, human: p.human }, p.kills]); }

  flush() {
    const e = this.engine;
    if (!e || e.time - this.lastSend < SEND_EVERY - 1e-6) return;
    this.lastSend = e.time;
    let g = null;
    if (this.version !== e.version) { this.version = e.version; g = diffRuns(this.sent, e.owner); }
    const p = [];
    for (const q of e.players) if (q && q.alive) p.push(q.id, +q.x.toFixed(2), +q.y.toFixed(2), +q.angle.toFixed(3), q.trail.length ? 1 : 0, q.trailNo, q.kills);
    const state = { k: 's', t: e.time, p, g, ev: this.events }; this.events = [];
    const roster = this.rosterDirty ? this.roster() : null; this.rosterDirty = false;
    let whole = null;
    for (const c of this.guests) {
      const dc = c.conn.dataChannel;
      if (!c.player || !c.conn.open) continue;
      // Stau auf der Leitung: auslassen und danach mit dem vollständigen Stand neu aufsetzen
      if (dc && dc.bufferedAmount > 250000) { c.fresh = true; continue; }
      if (c.fresh) {
        whole ||= { grid: diffRuns(new Uint8Array(e.n), e.owner), paths: e.players.filter((q) => q && q.alive && q.path.length).map((q) => [q.id, q.path.map((v) => +v.toFixed(1))]), roster: this.roster() };
        c.conn.send({ k: 'full', you: c.player.id, t: e.time, w: e.w, h: e.h, p, ...(c.anew ? { anew: 1 } : {}), ...whole }); c.fresh = c.anew = false;
      } else { if (roster) c.conn.send({ k: 'roster', roster }); c.conn.send(state); }
    }
  }

  close() {
    this.closed = true; clearInterval(this.watch);
    for (const g of this.guests) { try { g.conn.send({ k: 'bye' }); } catch { /* schon weg */ } }
    const p = this.peer; setTimeout(() => p?.destroy(), 300);
  }
}

// ------------------------------------------------------------------ Gast

export class Guest {
  /** @param cb { wait(), ready(engine, me), full(), end(text), stall(bool) } */
  constructor(cb) { this.cb = cb; this.role = 'guest'; this.queue = []; this.engine = null; this.lastA = null; this.sentAt = 0; this.heard = performance.now(); }

  async open(code, profile, id = '') {
    this.code = cleanCode(code);
    this.peer = await openPeer();
    if (this.closed) { this.peer.destroy(); throw new Error('abgebrochen'); }
    return new Promise((ok, bad) => {
      const t = setTimeout(() => bad(new Error('timeout')), 15000);
      this.peer.on('error', (e) => { clearTimeout(t); if (!this.engine) bad(e); });
      const c = this.conn = this.peer.connect(PREFIX + this.code, { reliable: true });
      c.on('open', () => { clearTimeout(t); this.heard = performance.now(); c.send({ k: 'hi', profile, id }); this.ping = setInterval(() => this.tick(), 1000); ok(); });
      c.on('data', (m) => { this.heard = performance.now(); try { this.receive(m); } catch { /* fehlerhafte Nachricht verwerfen */ } });
      c.on('close', () => this.end('Der Raum wurde geschlossen oder die Verbindung ist abgebrochen.'));
    });
  }

  tick() {
    if (this.closed) return;
    this.send({ k: 'ping' });
    const quiet = performance.now() - this.heard;
    if (!this.engine) return; // im Wartezimmer sendet der Host nichts
    if (quiet > HOST_TIMEOUT) this.end('Der Host antwortet nicht mehr.');
    else this.cb.stall(quiet > STALL);
  }

  send(m) { if (this.conn?.open) try { this.conn.send(m); } catch { /* Leitung gerade zu */ } }
  steer(a) {
    const now = performance.now();
    if (a === null || (this.lastA !== null && Math.abs(a - this.lastA) < 0.01) || now - this.sentAt < 30) return;
    this.lastA = a; this.sentAt = now; this.send({ k: 'in', a: +a.toFixed(3) });
  }
  respawn() { this.lastA = null; this.send({ k: 'spawn' }); }

  receive(m) {
    if (this.closed || !m) return;
    if (m.k === 'wait') this.cb.wait();
    else if (m.k === 'full-room') this.end('Der Raum ist voll.');
    else if (m.k === 'locked') this.end('Der Host hat den Raum gesperrt.');
    else if (m.k === 'kicked') this.end('Der Host hat dich aus dem Raum entfernt.');
    else if (m.k === 'bye') this.end('Der Host hat den Raum geschlossen.');
    else if (m.k === 'full' || m.k === 's' || m.k === 'roster') {
      if (m.k === 'full' && m.anew) { this.engine = null; this.queue = []; this.off = undefined; this.lastA = null; }
      if (m.k !== 'roster') {
        // Uhr des Hosts schätzen: schnelle Pakete zählen sofort, langsame verschieben sie nur träge
        const off = m.t - performance.now() / 1000;
        this.off = this.off === undefined || off > this.off || this.off - off > 1.5 ? off : this.off + (off - this.off) * 0.05;
      }
      if (m.k === 'full' && !this.engine) this.apply(m); else this.queue.push(m);
    }
  }

  setRoster(list) {
    const e = this.engine;
    for (const [id, raw, kills] of list) {
      if (!Number.isInteger(id) || id < 1 || id > 250) continue;
      const pr = cleanProfile(raw);
      let p = e.players[id];
      while (e.players.length < id) e.players.push(null);
      if (!p) p = e.players[id] = new Player(id, pr);
      p.name = pr.name; p.flag = pr.flag; p.color = pr.color; p.pattern = pr.pattern; p.hat = pr.hat; p.line = pr.line; p.fx = pr.fx; p.human = pr.human; p.kills = kills | 0;
    }
  }

  /** Spielt alles ein, was zur verzögerten Anzeigezeit fällig ist, und interpoliert die Köpfe. */
  update(handle) {
    const e = this.engine;
    if (!e) return;
    const now = performance.now() / 1000 + this.off - DELAY;
    while (this.queue.length && (this.queue[0].k === 'roster' || this.queue[0].t <= now || this.queue.length > 40)) this.apply(this.queue.shift(), handle);
    const next = this.queue.find((m) => m.k !== 'roster');
    const k = next ? Math.min(1, Math.max(0, (now - e.time) / (next.t - e.time || 1))) : 0;
    const to = next ? this.heads(next.p) : null;
    for (const p of e.players) {
      if (!p || !p.alive) continue;
      const b = to?.get(p.id);
      const jump = !b || Math.hypot(b.x - p.sx, b.y - p.sy) > 6;
      p.x = p.px = jump ? p.sx : p.sx + (b.x - p.sx) * k; p.y = p.py = jump ? p.sy : p.sy + (b.y - p.sy) * k;
      let d = jump ? 0 : (b.a - p.sa) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
      p.angle = p.sa + d * k;
    }
  }

  heads(a) {
    const m = new Map();
    for (let i = 0; i + 6 < a.length; i += 7) m.set(a[i], { x: +a[i + 1], y: +a[i + 2], a: +a[i + 3], out: a[i + 4], no: a[i + 5], kills: a[i + 6] });
    return m;
  }

  apply(m, handle = () => {}) {
    if (m.k === 'roster') { this.setRoster(m.roster); return; }
    const first = !this.engine;
    if (first) { if (!(m.w > 0 && m.h > 0 && m.w * m.h <= 200000)) return; this.engine = new Engine({ w: m.w | 0, h: m.h | 0 }); }
    const e = this.engine, gained = new Map(), lost = new Map();
    if (m.k === 'full') { this.setRoster(m.roster); for (let c = 0; c < e.n; c++) this.set(c, 0); }
    const g = m.k === 'full' ? m.grid : m.g;
    if (g) {
      const note = (map, id, c) => { let l = map.get(id); if (!l) map.set(id, l = []); l.push(c); };
      for (let i = 0; i + 2 < g.length; i += 3) for (let c = Math.max(0, g[i]), end = Math.min(e.n, g[i] + g[i + 1]); c < end; c++) { note(lost, e.owner[c], c); note(gained, g[i + 2], c); this.set(c, g[i + 2]); }
      e.touch();
    }
    e.time = m.t;
    const paths = new Map();
    const heads = this.heads(m.p);
    for (const p of e.players) {
      if (!p) continue;
      const s = heads.get(p.id);
      paths.set(p.id, p.path.slice());
      if (!s) { p.alive = false; p.path.length = 0; p.trail.length = 0; continue; }
      if (!p.alive) { p.alive = true; p.bornAt = first ? e.time - 1 : e.time; p.sx = undefined; p.path.length = 0; }
      if (!s.out || s.no !== p.trailNo) { p.path.length = 0; p.trailNo = s.no; }
      if (s.out) { if (!p.path.length) p.path.push(p.sx ?? s.x, p.sy ?? s.y); p.path.push(s.x, s.y); }
      p.trail.length = s.out ? 1 : 0; // nur als Merker „Spur offen“ für den Renderer
      p.sx = s.x; p.sy = s.y; p.sa = s.a; p.kills = s.kills; p.cell = e.cellAt(s.x, s.y);
      if (first) { p.x = p.px = s.x; p.y = p.py = s.y; p.angle = s.a; }
    }
    if (m.k === 'full') {
      for (const [id, path] of m.paths) { const p = e.players[id]; if (p?.alive && Array.isArray(path) && path.length % 2 === 0) p.path = path.map(Number); }
      this.me = e.players[m.you];
      if (first) { e.updateLeader(); e.drain(); this.cb.ready(e, this.me); }
      return;
    }
    for (const ev of m.ev || []) {
      if (ev[0] === 'c' && e.players[ev[1]]) handle({ type: 'capture', p: e.players[ev[1]], gain: ev[2], cells: gained.get(ev[1]) || [] });
      if (ev[0] === 'k' && e.players[ev[1]]) handle({ type: 'kill', victim: e.players[ev[1]], by: e.players[ev[2]] || null, reason: REASONS[ev[3]] || 'cut', share: ev[4], heir: ev[5] ? e.players[ev[2]] : null, x: ev[6], y: ev[7], cells: lost.get(ev[1]) || [], path: paths.get(ev[1]) || [] });
    }
    e.updateLeader();
    for (const ev of e.drain()) handle(ev);
  }

  set(c, id) {
    const e = this.engine, o = e.owner[c];
    if (o === id || (id && !e.players[id])) return;
    if (o) { const v = e.players[o]; v.cells--; v.dirty = true; }
    e.owner[c] = id;
    if (id) { const p = e.players[id]; p.cells++; p.dirty = true; }
  }

  end(text) { if (this.closed) return; this.close(); this.cb.end(text); }
  close() { if (this.closed) return; this.send({ k: 'bye' }); this.closed = true; clearInterval(this.ping); const p = this.peer; setTimeout(() => p?.destroy(), 300); }
}

/** Verständliche Meldung zu einem Verbindungsfehler. */
export function netError(e) {
  if (e.type === 'peer-unavailable') return 'Diesen Raum gibt es nicht (mehr). Prüfe den Code.';
  if (e.type === 'browser-incompatible') return 'Dieser Browser unterstützt keine direkten Verbindungen.';
  if (e.message === 'timeout') return 'Keine Verbindung zustande gekommen. Versucht es im selben WLAN oder mit mobilem Hotspot.';
  return 'Der Verbindungsdienst ist nicht erreichbar. Prüfe dein Internet und versuche es noch einmal.';
}
