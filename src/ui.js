/**
 * OBERFLÄCHE  –  Lobby, Onboarding, Dialoge und HUD (alles DOM). Spielentscheidungen fallen in main.js;
 * dieses Modul meldet Bedienung über `on.*` zurück.
 */
import { FLAGS, REGIONS, findFlags, flagCanvas, flagUrl, getFlag, hasFlag, preloadFlag } from './flags.js';
import { LEVELS } from './ai.js';
import { COLORS, PATTERNS, patternTile, preview, tones } from './renderer.js';
import { VERSION, store, save } from './storage.js';
import * as account from './account.js';
import * as admin from './admin.js';
import { platform } from './platform.js';
import { ADMIN_HAT, GIFT, ITEMS, KINDS, buy, fallback, giftReady, takeGift } from './shop.js';
import { play, setSound } from './audio.js';
import { cleanCode, validCode } from './net.js';

const $ = (id) => document.getElementById(id);
const NAME_MIN = 2, NAME_MAX = 14;
export const MODES = {
  classic: { name: 'Klassisch', hint: 'Ein Leben. Erobere so viel Fläche wie möglich.' },
  time: { name: 'Zeit', hint: '3 Minuten. Wer am Ende die größte Fläche hat, gewinnt.' },
  calm: { name: 'Ruhig', hint: 'Kein Game Over: Bei einem Fehler startest du wieder in deiner Basis.' },
};
const STEER = {
  stick: ['Joystick', 'Finger irgendwo auflegen und in die gewünschte Richtung ziehen.'],
  swipe: ['Wischen', 'Kurz in eine Richtung wischen. Die Richtung bleibt, bis du neu wischst.'],
  point: ['Zeigen', 'Dein Spieler fährt auf deinen Finger zu.'],
};
export const steerHint = () => STEER[store.settings.steer][1];
export const SENS = { soft: ['Sanft', 6], normal: ['Normal', 9], quick: ['Direkt', 13] };

export const pct = (v) => (v * 100).toFixed(1).replace('.', ',') + ' %';
export const clock = (s) => { s = Math.max(0, Math.floor(s)); return `${(s / 60) | 0}:${String(s % 60).padStart(2, '0')}`; };
const longTime = (s) => (s < 60 ? `${s | 0} s` : s < 3600 ? `${(s / 60) | 0} min` : `${(s / 3600) | 0} h ${((s % 3600) / 60) | 0} min`);

export const on = { revive() {}, create() {}, join() {}, start() {}, resume() {}, lobby() {}, pause() {}, quit() {}, changed() {}, manage() {}, lock() {}, restart() {} };

// ------------------------------------------------------------------ Name

const A = ['Flinker', 'Kühner', 'Wilder', 'Schlauer', 'Bunter', 'Stiller', 'Echter', 'Rasanter'];
const B = ['Falke', 'Fuchs', 'Tiger', 'Komet', 'Pirat', 'Wolf', 'Drache', 'Panda'];
const randomName = () => { let n; do n = A[(Math.random() * 8) | 0] + B[(Math.random() * 8) | 0]; while (n.length > NAME_MAX || n === $('pName').value); return n; };
/** Liefert eine Fehlermeldung oder '' */
function nameError(n) {
  if (n.length < NAME_MIN) return `Bitte gib mindestens ${NAME_MIN} Zeichen ein.`;
  if ([...n].length > NAME_MAX) return `Höchstens ${NAME_MAX} Zeichen.`;
  if (!/^[\p{L}\p{M}\p{N} ._\-]+$/u.test(n)) return 'Erlaubt sind Buchstaben, Zahlen, Leerzeichen und . _ -';
  return '';
}

// ------------------------------------------------------------------ Dialoge

let lastFocus = null;
export function open(id) { lastFocus = document.activeElement; $(id).hidden = false; }
export function close(id) { $(id).hidden = true; lastFocus?.focus?.({ preventScroll: true }); }
export const anyOpen = () => [...document.querySelectorAll('.veil')].some((v) => !v.hidden);
export function setScreen(s) { document.body.dataset.screen = s; }

const segment = (host, entries, get, set) => {
  host.innerHTML = entries.map(([k, n]) => `<button type="button" data-k="${k}">${n}</button>`).join('');
  const sync = () => { for (const b of host.children) b.setAttribute('aria-pressed', b.dataset.k === get()); };
  host.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; set(b.dataset.k); play('tap'); sync(); };
  sync();
  return sync;
};

// ------------------------------------------------------------------ Profil & Flaggenauswahl

let pick = 'de', region = 'beliebt';
// Flaggen erst laden, wenn sie ins Bild scrollen: Hunderte SVGs auf einmal würden den Dialog ausbremsen.
const lazy = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { e.target.src = flagUrl(e.target.dataset.f); lazy.unobserve(e.target); } }, { rootMargin: '160px' });

function drawFlags() {
  const list = findFlags($('fSearch').value, region), grid = $('fGrid');
  lazy.disconnect();
  grid.innerHTML = list.map((f) => `<button type="button" data-f="${f.id}" aria-pressed="${f.id === pick}"><img class="flag" alt="" data-f="${f.id}">${f.name}</button>`).join('')
    || '<p>Keine Flagge gefunden. Versuche einen anderen Namen oder eine Region.</p>';
  grid.scrollTop = 0;
  for (const i of grid.querySelectorAll('img')) lazy.observe(i);
  const searching = !!$('fSearch').value.trim();
  for (const b of $('fRegions').children) b.setAttribute('aria-pressed', !searching && b.dataset.r === region);
}
function choose(id) {
  pick = id;
  $('pFlag').src = flagUrl(id); $('pFlagName').textContent = getFlag(id).name;
  for (const b of $('fGrid').querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.f === id);
}
const showNameError = (m) => { $('pErr').textContent = m; $('pName').setAttribute('aria-invalid', !!m); };

export function openProfile() {
  const first = !store.profile;
  $('pTitle').textContent = first ? 'Willkommen!' : 'Profil bearbeiten';
  $('pIntro').textContent = first ? 'Wähle deinen Namen und deine Flagge.' : 'Name und Flagge gelten ab der nächsten Runde.';
  $('pSave').textContent = first ? 'Los geht’s' : 'Speichern';
  document.querySelector('#dlgProfile [data-close]').hidden = first; if (!platform.portal) $('pLogin').hidden = !first || !account.available();
  const local = (navigator.language.split('-')[1] || navigator.language).toLowerCase();
  $('pName').value = store.profile?.name || ''; $('fSearch').value = ''; region = 'beliebt';
  showNameError(''); drawFlags();
  choose(store.profile ? getFlag(store.profile.flag).id : hasFlag(local) ? local : 'de');
  open('dlgProfile');
}

function initProfile() {
  $('fRegions').innerHTML = REGIONS.map(([k, n]) => `<button type="button" data-r="${k}">${n}${k === 'alle' ? ` (${FLAGS.length})` : ''}</button>`).join('');
  $('fRegions').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; region = b.dataset.r; $('fSearch').value = ''; play('tap'); drawFlags(); };
  $('fSearch').oninput = drawFlags;
  $('fSearch').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } };
  $('fGrid').onclick = (e) => { const b = e.target.closest('button'); if (b) { choose(b.dataset.f); play('tap'); } };
  $('pRandom').onclick = () => { $('pName').value = randomName(); showNameError(''); play('tap'); };
  $('pName').oninput = () => showNameError('');
  document.querySelector('#dlgProfile form').onsubmit = (e) => {
    e.preventDefault();
    const n = $('pName').value.trim().replace(/\s+/g, ' '), err = nameError(n);
    if (err) { showNameError(err); $('pName').focus(); return; }
    document.activeElement?.blur();
    store.profile = { name: n, flag: pick }; save();
    close('dlgProfile'); play('start'); refreshLobby(); on.changed();
  };
}

// ------------------------------------------------------------------ Lobby

function drawPatterns() {
  const s = store.settings, flag = store.profile?.flag || 'de';
  for (const b of $('patterns').children) {
    b.setAttribute('aria-pressed', b.dataset.k === s.pattern);
    const c = b.firstElementChild, g = c.getContext('2d'), t = patternTile(b.dataset.k, s.color);
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = s.color; g.fillRect(0, 0, 96, 96);
    if (b.dataset.k === 'flag') { const f = flagCanvas(flag, 96); if (f) g.drawImage(f, -16, 0, 128, 96); }
    else if (t) { g.scale(0.5, 0.5); g.fillStyle = g.createPattern(t.canvas, 'repeat'); g.fillRect(0, 0, 192, 192); }
  }
}

export function refreshLobby() {
  const { settings: s, best: b, profile: p } = store, t = tones(s.color);
  // Lesbare Schrift auf der Spielerfarbe: dunkel auf hellen, weiß auf dunklen Tönen
  const lum = [1, 3, 5].map((i) => (parseInt(s.color.slice(i, i + 2), 16) / 255) ** 2.2).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const css = document.documentElement.style;
  css.setProperty('--me', s.color); css.setProperty('--me-dark', t.dark); css.setProperty('--on-me', lum > 0.24 ? '#1c2340' : '#ffffff');
  if (p) { $('lobbyName').textContent = p.name; $('lobbyFlagName').textContent = getFlag(p.flag).name; $('lobbyFlag').src = flagUrl(p.flag); preloadFlag(p.flag).then(drawPatterns); }
  $('modeHint').textContent = MODES[s.mode].hint;
  $('bots').textContent = s.bots;
  for (const x of document.querySelectorAll('[data-bots]')) x.disabled = s.bots + +x.dataset.bots < 5 || s.bots + +x.dataset.bots > 10;
  $('bShare').textContent = pct(b.share); $('bKills').textContent = b.kills; $('bCrowns').textContent = b.crowns; $('bTime').textContent = longTime(b.seconds);
  for (const x of $('colors').children) x.setAttribute('aria-pressed', x.dataset.c === s.color);
  drawPatterns(); syncToggles(); syncCoins();
}

function syncToggles() {
  const s = store.settings;
  for (const i of document.querySelectorAll('[data-set]')) i.checked = s[i.dataset.set];
  for (const u of document.querySelectorAll('[data-act=sound] use')) u.setAttribute('href', s.sound ? '#i-sound' : '#i-mute');
  for (const u of document.querySelectorAll('[data-act=sound]')) u.setAttribute('aria-pressed', s.sound);
  $('nBots').textContent = s.netBots; $('nBotRow').hidden = !s.netFill;
  $('nBotHint').textContent = s.netFill ? 'Ausschalten, um nur unter Freunden zu spielen' : 'Nur ihr spielt, ohne Bots';
  for (const x of document.querySelectorAll('[data-netbots]')) x.disabled = s.netBots + +x.dataset.netbots < 1 || s.netBots + +x.dataset.netbots > 9;
  $('mini').hidden = !s.map; $('steerHint').textContent = steerHint();
  setSound(s.sound);
}

export function init() {
  const s = store.settings, set = (k) => (v) => { s[k] = v; save(); refreshLobby(); on.changed(k); };
  segment($('segMode'), Object.entries(MODES).map(([k, m]) => [k, m.name]), () => s.mode, set('mode'));
  segment($('segLevel'), Object.entries(LEVELS).map(([k, m]) => [k, m.name]), () => s.level, set('level'));
  segment($('segSteer'), Object.entries(STEER).map(([k, m]) => [k, m[0]]), () => s.steer, set('steer'));
  segment($('segSens'), Object.entries(SENS).map(([k, m]) => [k, m[0]]), () => s.sens, set('sens'));
  const names = ['Rot', 'Orange', 'Gelb', 'Hellgrün', 'Grün', 'Türkis', 'Hellblau', 'Blau', 'Indigo', 'Violett', 'Magenta', 'Rosa', 'Braun', 'Schiefer'];
  $('colors').innerHTML = COLORS.map((c, i) => `<button type="button" data-c="${c}" style="--c:${c}" aria-label="${names[i]}"><i></i></button>`).join('');
  $('colors').onclick = (e) => { const b = e.target.closest('button'); if (b) { play('tap'); set('color')(b.dataset.c); } };
  $('patterns').innerHTML = PATTERNS.map(([k, n]) => `<button type="button" data-k="${k}" aria-label="${n}" title="${n}"><canvas width="96" height="96"></canvas></button>`).join('');
  $('patterns').onclick = (e) => { const b = e.target.closest('button'); if (b) { play('tap'); set('pattern')(b.dataset.k); } };
  for (const b of document.querySelectorAll('[data-bots]')) b.onclick = () => { play('tap'); set('bots')(s.bots + +b.dataset.bots); };
  for (const b of document.querySelectorAll('[data-netbots]')) b.onclick = () => { play('tap'); s.netBots += +b.dataset.netbots; save(); syncToggles(); };
  for (const i of document.querySelectorAll('[data-set]')) i.onchange = () => { s[i.dataset.set] = i.checked; save(); syncToggles(); play('tap'); };
  initProfile(); initShop(); initAccount(); initHost(); initAdmin();
  $('editProfile').onclick = () => { play('tap'); openProfile(); };
  if (!platform.portal) initUpdate();
  $('play').onclick = () => on.start();
  $('online').hidden = !platform.online;
  $('online').onclick = () => { play('tap'); online('menu'); };
  $('nCreate').onclick = () => { play('tap'); on.create(); };
  $('nStart').onclick = () => on.start();
  $('nCode').oninput = (e) => { e.target.value = cleanCode(e.target.value); $('nErr').textContent = ''; };
  $('nJoin').onsubmit = (e) => {
    e.preventDefault(); $('nCode').blur(); play('tap');
    if (validCode($('nCode').value)) on.join(cleanCode($('nCode').value)); else $('nErr').textContent = 'Der Code besteht aus 5 Buchstaben.';
  };
  $('nShare').onclick = async () => {
    try {
      const url = await platform.invite($('nShow').textContent);
      if (navigator.share && !platform.portal) await navigator.share({ title: 'Wimpelo', text: `Spiel mit mir Wimpelo! Raumcode: ${$('nShow').textContent}`, url });
      else { await navigator.clipboard.writeText(url); $('nShare').textContent = 'Link kopiert'; }
    } catch (e) { if (e.name !== 'AbortError') $('nShare').textContent = 'Teilen nicht möglich, nutze den Code'; }
  };
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-close]');
    if (c) { play('tap'); close(c.closest('.veil').id); return; }
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (!a) return;
    if (a === 'sound') { s.sound = !s.sound; save(); syncToggles(); play('tap'); }
    else if (a === 'settings') { play('tap'); syncToggles(); open('dlgSettings'); }
    else if (a === 'again') on.start(); else on[a]();
  });
  refreshLobby();
}

// ------------------------------------------------------------------ Konto

/** Holt garantiert den neuesten Stand; Profil und Bestwerte liegen im Gerätespeicher und bleiben erhalten. */
function initUpdate() {
  $('sVersion').textContent = `Version ${VERSION}`;
  $('sUpdate').onclick = async () => {
    if (!navigator.onLine) { $('sUpdate').textContent = 'Kein Internet'; return; }
    $('sUpdate').textContent = 'Wird geladen …';
    try { await (await navigator.serviceWorker?.getRegistration())?.update(); } catch { /* ohne Service Worker genügt das Neuladen */ }
    setTimeout(() => location.reload(), 1500);
  };
}

function syncAccount(note = '') {
  if (platform.portal) return; // dort speichert das Portal
  const a = store.account, due = account.dirty();
  $('account').textContent = a ? (due ? 'Konto: jetzt sichern' : 'Konto: gesichert') : 'Konto anlegen';
  $('account').classList.toggle('due', due);
  for (const d of document.querySelectorAll('#dlgAccount [data-a]')) d.hidden = (d.dataset.a === 'user') !== !!a;
  $('aText').textContent = !account.available() ? 'Dieser Browser unterstützt keine Passkeys. Öffne das Spiel in Safari oder vom Home-Bildschirm.'
    : !a ? 'Melde dich mit Face ID, Touch ID oder deinem Gerätecode an. Ohne E-Mail, ohne Passwort, ohne Newsletter.'
    : due ? (a.at ? 'Seit dem letzten Sichern hat sich etwas geändert.' : 'Dein Konto ist angelegt. Sichere jetzt deinen Spielstand.')
    : `Alles gesichert, zuletzt am ${new Date(a.at).toLocaleString('de-DE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} Uhr.`;
  $('aHint').textContent = a ? 'Spielst du auf mehreren Geräten? Sichere hier und lade den Stand dann auf dem anderen Gerät. Beim Abmelden wird zuerst gesichert und danach dieses Gerät geleert.'
    : 'Dein Konto ist ein Passkey in deinem Passwort-Manager, bei Apple im iCloud-Schlüsselbund. Darin liegen Name, Flagge, Rekorde, Münzen und Käufe. Einen Server von uns gibt es nicht.';
  $('aLogin').disabled = $('aCreate').disabled = !account.available();
  $('aSave').disabled = !due; $('aLoad').textContent = 'Stand aus dem Konto laden';
  $('aNote').textContent = note;
}

function initAccount() {
  if (platform.portal) return;
  let busy = false;
  /** Führt eine Kontoaktion aus; `after` entscheidet, ob neu geladen wird. Fehler landen als Text im Dialog. */
  const run = async (job, done, reload) => {
    if (busy) return;
    busy = true; play('tap'); $('aNote').textContent = 'Bitte bestätigen …';
    try { await job(); play('coin'); if (reload) { location.reload(); return; } refreshLobby(); syncAccount(done); }
    catch (e) { refreshLobby(); syncAccount(account.errorText(e)); }
    busy = false;
  };
  const show = () => { play('tap'); syncAccount(); open('dlgAccount'); };
  $('account').onclick = show;
  $('pLogin').onclick = () => { show(); run(account.login, '', true); };
  $('aLogin').onclick = () => run(account.login, '', true);
  // Safari verlangt je Abfrage eine Berührung: Klappt das Sichern direkt danach nicht, bleibt der Knopf dafür stehen
  $('aCreate').onclick = () => run(async () => { await account.create(); try { await account.upload(); } catch { /* siehe Hinweistext */ } }, store.account ? '' : 'Dein Konto ist angelegt.');
  $('aSave').onclick = () => run(account.upload, 'Gesichert!');
  $('aLoad').onclick = () => {
    if (account.dirty() && $('aLoad').textContent !== 'Wirklich ersetzen?') { play('tap'); $('aLoad').textContent = 'Wirklich ersetzen?'; $('aNote').textContent = 'Ungesicherter Fortschritt auf diesem Gerät geht dabei verloren.'; return; }
    run(account.download, '', true);
  };
  $('aLogout').onclick = () => run(account.logout, '', true);
}

// ------------------------------------------------------------------ Shop

let kind = 'hat', chosen = null; // angetippter Artikel; null = nur anschauen, was man trägt
const look = (extra = {}) => ({ ...store.settings, flag: store.profile?.flag || 'de', ...extra });
const wearing = (i) => store.settings[i.kind] === i.id, owns = (i) => store.owned.includes(i.key);

function syncCoins() {
  for (const n of document.querySelectorAll('[data-coins]')) n.textContent = store.coins.toLocaleString('de-DE');
  $('giftDot').hidden = !giftReady(store);
  syncAccount(); // jede Münze ist auch ungesicherter Fortschritt
}

function syncShop(note = '') {
  syncCoins();
  for (const b of $('hGrid').children) {
    const i = ITEMS.find((x) => x.key === b.dataset.i), tag = b.lastElementChild;
    b.setAttribute('aria-pressed', i === chosen); b.classList.toggle('on', wearing(i));
    tag.innerHTML = wearing(i) ? 'Angelegt' : owns(i) ? 'Gekauft' : `<svg><use href="#i-coin"/></svg>${i.price}`;
  }
  preview($('hPreview'), look(chosen ? { [chosen.kind]: chosen.id } : {}));
  const a = $('hAction'), i = chosen, missing = i && !owns(i) ? i.price - store.coins : 0;
  a.hidden = !i; a.disabled = missing > 0;
  $('hName').textContent = i ? i.name : 'Dein Look';
  if (i) a.textContent = wearing(i) ? 'Ablegen' : owns(i) ? 'Anlegen' : `Kaufen für ${i.price}`;
  $('hHint').textContent = note || (missing > 0 ? `Dir fehlen noch ${missing} Münzen.` : i ? '' : 'Tippe auf etwas, um es anzuprobieren. Münzen bekommst du für Fläche, Kills, Krone und Siege.');
  const ready = giftReady(store);
  $('hGift').disabled = !ready; $('hGift').lastElementChild.textContent = ready ? `Tagesgeschenk: +${GIFT}` : 'Morgen gibt es wieder was';
}

function drawGoods() {
  const list = ITEMS.filter((i) => i.kind === kind);
  $('hGrid').innerHTML = list.map((i) => `<button type="button" data-i="${i.key}"><canvas width="220" height="164"></canvas>${i.name}<span class="price"></span></button>`).join('');
  $('hGrid').scrollTop = 0;
  list.forEach((i, n) => preview($('hGrid').children[n].firstElementChild, look({ [kind]: i.id }), kind));
  syncShop();
}

function initShop() {
  const wear = (i, id) => { store.settings[i.kind] = id; save(); refreshLobby(); on.changed(i.kind); };
  segment($('segShop'), KINDS.map(([k, n]) => [k, n]), () => kind, (k) => { kind = k; chosen = null; drawGoods(); });
  $('shop').onclick = () => { play('tap'); chosen = null; open('dlgShop'); preloadFlag(look().flag).then(drawGoods); };
  $('hGrid').onclick = (e) => { const b = e.target.closest('button'); if (b) { play('tap'); chosen = ITEMS.find((i) => i.key === b.dataset.i); syncShop(); } };
  $('hAction').onclick = () => {
    const i = chosen;
    if (!owns(i)) { if (!buy(store, i)) return; play('coin'); wear(i, i.id); syncShop('Gekauft und gleich angelegt!'); return; }
    play('tap'); wear(i, wearing(i) ? fallback(i.kind) : i.id); syncShop();
  };
  $('hGift').onclick = () => { if (takeGift(store)) { save(); play('coin'); syncShop(`+${GIFT} Münzen! Komm morgen wieder.`); } };
}

// ------------------------------------------------------------------ Online-Dialog

/** @param view 'menu' | 'busy' | 'host' */
export function online(view, { text: t = '', code } = {}) {
  for (const s of document.querySelectorAll('#dlgOnline [data-n]')) s.hidden = s.dataset.n !== view;
  if (view === 'menu') { $('nErr').textContent = t; if (code) $('nCode').value = code; }
  if (view === 'busy') $('nBusy').textContent = t;
  if (view === 'host') { $('nShow').textContent = code; $('nShare').textContent = 'Link teilen'; }
  if ($('dlgOnline').hidden) open('dlgOnline');
}
export const onlineCount = (n) => { $('nCount').textContent = n < 2 ? 'Noch niemand beigetreten.' : n === 2 ? '1 Person wartet schon.' : `${n - 1} Personen warten schon.`; if (!$('dlgHost').hidden) syncHost(); };
export const room = (code) => { $('hRoom').hidden = !code; $('hRoom').textContent = code ? `Raum ${code}` : ''; };

// ------------------------------------------------------------------ Raum verwalten (nur Host)

let hosted = null; // der Raum, den der offene Dialog zeigt

function syncHost() {
  const list = [...hosted.guests];
  $('rList').replaceChildren(...list.map((g) => {
    const li = document.createElement('li'), img = new Image(), name = document.createElement('span'), b = document.createElement('button');
    img.className = 'flag'; img.alt = ''; img.src = flagUrl(g.profile.flag); name.textContent = g.profile.name;
    b.type = 'button'; b.className = 'btn soft'; b.textContent = 'Rauswerfen'; b.setAttribute('aria-label', `${g.profile.name} rauswerfen`);
    b.onclick = () => { play('tap'); if (b.classList.contains('sure')) hosted.kick(g); else { b.classList.add('sure'); b.textContent = 'Wirklich?'; b.setAttribute('aria-label', `${g.profile.name} wirklich rauswerfen?`); } };
    li.append(img, name, b); return li;
  }));
  if (!list.length) { const li = document.createElement('li'); li.className = 'hint'; li.textContent = 'Außer dir ist noch niemand da.'; $('rList').append(li); }
}

export function hostDialog(room) {
  hosted = room; syncHost(); $('rLock').checked = room.locked;
  $('rRestart').hidden = !room.engine; $('rRestart').classList.remove('sure'); $('rRestart').textContent = 'Runde für alle neu starten';
  open('dlgHost');
}

function initHost() {
  $('rLock').onchange = (e) => { play('tap'); on.lock(e.target.checked); };
  $('rRestart').onclick = (e) => { const b = e.currentTarget; if (b.classList.contains('sure')) on.restart(); else { play('tap'); b.classList.add('sure'); b.textContent = 'Wirklich neu starten?'; } };
}

// ------------------------------------------------------------------ Admin-Bereich

function initAdmin() {
  if (platform.portal) return;
  let unlocked = false, busy = false, taps = 0, tapAt = 0;
  const sync = (note = '') => {
    const view = unlocked ? 'open' : admin.KEYS.length ? 'locked' : admin.pending() ? 'code' : 'new', s = store.settings;
    for (const x of document.querySelectorAll('#dlgAdmin [data-m]')) x.hidden = x.dataset.m !== view;
    $('mText').textContent = !admin.available() ? 'Dieser Browser unterstützt keine Passkeys. Öffne das Spiel in Safari.'
      : view === 'new' ? 'Lege einen Schlüssel an. Er bleibt auf deinem Gerät, geschützt durch Face ID, Touch ID oder deinen Gerätecode.'
      : view === 'code' ? 'Fertig! Dieser Code ist öffentlich und kein Geheimnis. Er muss jetzt noch ins Spiel eingetragen werden.'
      : view === 'locked' ? 'Nur mit dem Admin-Schlüssel zu öffnen.' : 'Freigeschaltet, bis du das Spiel neu lädst.';
    $('mCreate').disabled = $('mUnlock').disabled = !admin.available();
    $('mCode').textContent = admin.pending(); $('mAmount').value = store.coins; $('mCrown').checked = s.hat === ADMIN_HAT;
    const all = ITEMS.every(owns); $('mAll').disabled = all; $('mAll').textContent = all ? 'Alle Artikel sind freigeschaltet' : 'Alle Artikel freischalten';
    $('mNote').textContent = note;
  };
  const run = async (job) => {
    if (busy) return;
    busy = true; play('tap'); $('mNote').textContent = 'Bitte bestätigen …';
    try { sync(await job()); } catch (e) { sync(account.errorText(e)); }
    busy = false;
  };
  $('sVersion').onclick = () => { // fünfmal tippen
    const now = performance.now(); taps = now - tapAt < 1500 ? taps + 1 : 1; tapAt = now;
    if (taps === 5) { taps = 0; play('tap'); close('dlgSettings'); sync(); open('dlgAdmin'); }
  };
  $('mCreate').onclick = () => run(async () => { await admin.create(); return 'Schlüssel angelegt.'; });
  $('mCopy').onclick = async () => { play('tap'); try { await navigator.clipboard.writeText(admin.pending()); $('mNote').textContent = 'Code kopiert.'; } catch { $('mNote').textContent = 'Kopieren nicht möglich. Markiere den Code und kopiere ihn von Hand.'; } };
  $('mUnlock').onclick = () => run(async () => { unlocked = await admin.unlock(); return unlocked ? 'Willkommen, Admin!' : 'Dieser Schlüssel gehört nicht zum Admin.'; });
  $('mCoins').onsubmit = (e) => {
    e.preventDefault(); if (!unlocked) return;
    const t = $('mAmount').value.trim(); if (!/^\d{1,7}$/.test(t)) { $('mNote').textContent = 'Bitte gib eine Zahl von 0 bis 9999999 ein.'; return; }
    $('mAmount').blur(); store.coins = +t; save(); refreshLobby(); play('coin'); sync('Münzen gesetzt.');
  };
  $('mAll').onclick = () => { if (!unlocked) return; store.owned = [...new Set([...store.owned, ...ITEMS.map((i) => i.key)])]; save(); refreshLobby(); play('coin'); sync('Alles freigeschaltet.'); };
  $('mCrown').onchange = (e) => { if (!unlocked) return; store.settings.hat = e.target.checked ? ADMIN_HAT : ''; save(); refreshLobby(); on.changed('hat'); play('tap'); };
}

// ------------------------------------------------------------------ HUD

const text = (el, t) => { if (el.textContent !== t) el.textContent = t; }; // nur bei Änderung ins DOM schreiben
let boardKey = '';

export function hud(e, me, left, elapsed) {
  const rank = e.ranking();
  text($('hShare'), pct(e.share(me)));
  const r = rank.indexOf(me) + 1;
  text($('hRank'), r ? `Platz ${r}` : '–');
  text($('hKills'), me.kills === 1 ? '1 Kill' : `${me.kills} Kills`);
  text($('hTimer'), left === null ? clock(elapsed) : clock(Math.ceil(left)));
  $('hTimer').classList.toggle('low', left !== null && left < 15.5);
  const key = rank.slice(0, 5).map((p) => p.uid + ':' + p.cells).join() + (e.leader?.uid || '');
  if (key === boardKey) return;
  boardKey = key;
  const top = rank.slice(0, 5), host = $('board');
  while (host.children.length < top.length) { const li = document.createElement('li'); li.innerHTML = '<b></b><img class="flag" alt=""><span></span><em></em>'; host.append(li); }
  while (host.children.length > top.length) host.lastChild.remove();
  top.forEach((p, i) => {
    const [no, img, name, share] = host.children[i].children;
    const mark = p === e.leader ? '<svg><use href="#i-crown"/></svg>' : String(i + 1);
    if (no.dataset.m !== mark) { no.dataset.m = mark; no.innerHTML = mark; }
    if (img.dataset.f !== p.flag) { img.dataset.f = p.flag; img.src = flagUrl(p.flag); }
    text(name, p.name); text(share, pct(e.share(p)));
    host.children[i].classList.toggle('self', p === me);
  });
}
export const resetHud = () => { boardKey = ''; $('feed').innerHTML = ''; };

export function feed(parts, hot) {
  const d = document.createElement('div');
  if (hot) d.className = 'hot';
  const word = (t) => { const s = document.createElement('span'); s.textContent = t; d.append(s); }; // eigene Elemente, damit der Flex-Abstand greift
  for (const p of parts) if (typeof p === 'string') word(p.trim()); else { const i = new Image(); i.className = 'flag'; i.alt = ''; i.src = flagUrl(p.flag); d.append(i); word(p.name); }
  $('feed').append(d);
  while ($('feed').children.length > 3) $('feed').firstChild.remove();
  setTimeout(() => { d.style.opacity = 0; setTimeout(() => d.remove(), 320); }, 3200);
}

let tipTimer = 0;
export function tip(t, ms = 4200) { $('tip').textContent = t; $('tip').classList.add('on'); clearTimeout(tipTimer); tipTimer = setTimeout(() => $('tip').classList.remove('on'), ms); }

export function pauseDialog(quit, role) {
  $('zTitle').textContent = quit ? 'Runde verlassen?' : 'Pause';
  $('zText').textContent = role === 'host' ? (quit ? 'Du bist Host: Der Raum schließt dann für alle.' : 'Online läuft das Spiel für alle weiter.')
    : role ? (quit ? 'Dein Ergebnis wird gespeichert.' : 'Online läuft das Spiel für alle weiter.')
    : quit ? 'Dein Ergebnis wird gespeichert, die Runde endet.' : 'Die Arena wartet auf dich.';
  $('zManage').hidden = role !== 'host';
  if ($('dlgPause').hidden) open('dlgPause');
}

export function overDialog(r, revivable) {
  $('oRevive').hidden = !revivable;
  $('oTitle').textContent = r.title; $('oReason').textContent = r.reason;
  $('oShare').textContent = pct(r.share); $('oRecord').hidden = !r.record;
  $('oKills').textContent = r.kills; $('oTime').textContent = clock(r.seconds); $('oRank').textContent = `${r.bestRank}.`;
  $('oCrown').textContent = r.crown >= 1 ? `Krone getragen: ${clock(r.crown)}${r.crowned ? '' : ' (zählt ab 0:05)'}` : 'Diesmal keine Krone';
  $('oCoins').textContent = `+${r.coins} ${r.coins === 1 ? 'Münze' : 'Münzen'}`; $('oWhy').textContent = `Du hast jetzt ${store.coins.toLocaleString('de-DE')}. Ausgeben kannst du sie im Shop.`;
  $('oCrown').parentElement.classList.toggle('none', r.crown < 1);
  open('dlgOver');
}
