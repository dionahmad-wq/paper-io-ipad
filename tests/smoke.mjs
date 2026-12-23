/**
 * Browser-Smoke-Test für iPad und Handy. Szenarien laufen parallel in getrennten Kontexten.
 *   node tests/smoke.mjs [Ordner für Screenshots]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = path.resolve(import.meta.dirname, '..'), shots = process.argv[2];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => {
  const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(fs.readFileSync(f));
}).listen(0);
await new Promise((r) => server.once('listening', r));
const url = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch();
const errors = [];
const PROFILE = { profile: { name: 'Dilan', flag: 'kurdistan' }, hinted: true };

async function open({ w = 1180, h = 820, dpr = 1, adminKeys, round, data, settings } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, hasTouch: true, locale: 'de-DE', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.stack)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  // Nur im Test: innerer Zustand lesbar, Rundenzeit verkürzbar
  await page.route('**/src/main.js', async (r) => { let b = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8') + '\nwindow.__t = () => ({ state, me, engine, bots, Bot, renderer });';
    if (round) b = b.replace('ROUND = 180', 'ROUND = ' + round); r.fulfill({ contentType: 'text/javascript', body: b }); });
  if (adminKeys) await page.route('**/src/admin.js', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'src/admin.js'), 'utf8').replace(/KEYS = \[.*?\];/s, () => `KEYS = ${JSON.stringify(adminKeys)};`) }));
  if (data) await page.addInitScript((d) => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem('paper-io-ipad:v1', JSON.stringify(d)); } }, { ...data, settings });
  await page.goto(url); await page.waitForFunction(() => window.__t);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  return { page, touch, shot: (n) => shots && page.screenshot({ path: path.join(shots, n + '.png') }), get: (f) => page.evaluate(f), state: (s, t = 20000) => page.waitForFunction((x) => __t().state === x, s, { timeout: t }) };
}
const vis = (p, sel) => p.locator(sel).isVisible();
/** Kein Bedienelement ragt aus dem Bild oder aus seiner Karte. */
const overflow = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).filter((e) => { const r = e.getBoundingClientRect(), c = e.closest('.glass,.sheet')?.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1 || (c && r.right > c.right + 1); }).map((e) => e.outerHTML.slice(0, 80)), sel);

const cases = {
  async 'Onboarding, Lobby, Persistenz'() {
    const { page: p, shot, get } = await open();
    assert.ok(await vis(p, '#dlgProfile')); await p.tap('#pSave'); assert.match(await p.textContent('#pErr'), /mindestens/);
    await p.tap('#pRandom'); assert.ok((await p.inputValue('#pName')).length > 2);
    for (const [q, id] of [['palästina', 'ps'], ['palestine', 'ps'], ['ala kurdistan', 'kurdistan']]) { await p.fill('#fSearch', q); assert.equal(await p.getAttribute('#fGrid button', 'data-f'), id); }
    await p.tap('#fGrid button'); await p.tap('[data-r=regional]'); await p.waitForTimeout(500); await shot('onboarding');
    await p.fill('#pName', 'Dilan 21'); await p.tap('#pSave'); assert.ok(!(await vis(p, '#dlgProfile')));
    await p.tap('[data-k=time]'); await p.tap('[data-k=hard]'); await p.tap('[data-bots="1"]'); await p.tap('[data-c="#f7b11d"]'); await p.tap('[data-k=flag]');
    await p.tap('.tools [data-act=settings]'); await p.tap('[data-k=swipe]'); await p.waitForTimeout(400); await shot('einstellungen'); await p.tap('#dlgSettings [data-close]');
    await p.reload(); await p.waitForFunction(() => window.__t); assert.ok(!(await vis(p, '#dlgProfile')));
    assert.equal(await p.textContent('#lobbyName'), 'Dilan 21'); assert.equal(await p.textContent('#bots'), '9');
    const s = await get(() => JSON.parse(localStorage['paper-io-ipad:v1']).settings);
    assert.deepEqual([s.mode, s.level, s.color, s.pattern, s.steer], ['time', 'hard', '#f7b11d', 'flag', 'swipe']);
    assert.deepEqual(await overflow(p, '#lobby button'), []); await p.waitForTimeout(2500); await shot('lobby');
  },
  async 'Joystick, Rand, Pause, Game Over, Neustart'() {
    const { page: p, touch, shot, get, state } = await open({ data: PROFILE, settings: { level: 'easy', bots: 5, islands: true } });
    await p.tap('#play'); await state('play'); await get(() => { const { me, engine: e } = __t(); e.clearTrail(me); e.spawn(me, { x: 90, y: 90 }); const kill = e.kill; e.kill = function (p, ...r) { return p === me ? undefined : kill.call(this, p, ...r); }; }); // weg vom Rand; Bots können das Testboot beim Lenken nicht versenken
    await touch('touchStart', 300, 600); await touch('touchMove', 380, 600); await p.waitForFunction(() => Math.abs(__t().me.angle) < 0.05, null, { timeout: 8000 }); // nach rechts
    await touch('touchMove', 300, 520); await p.waitForFunction(() => __t().me.angle < -1.5 && __t().me.angle > -3, null, { timeout: 8000 }); // nach oben links, Mitte ist nachgewandert
    await touch('touchEnd');
    // Rand: künstlich vor die rechte Wand setzen und dagegenlenken
    await get(() => { const { me, engine: e } = __t(); e.clearTrail(me); e.spawn(me, { x: e.w - 12, y: 60 }); });
    await p.keyboard.down('ArrowRight'); await p.waitForFunction(() => __t().me.x === __t().engine.w - 0.5, null, { timeout: 8000 }); await p.waitForTimeout(500); await shot('rand');
    assert.deepEqual(await get(() => [__t().me.alive, __t().me.wall, __t().me.x === __t().engine.w - 0.5]), [true, true, true]);
    await p.keyboard.up('ArrowRight');
    await p.tap('[data-act=quit]'); await state('pause'); assert.match(await p.textContent('#zTitle'), /verlassen/);
    const t0 = await get(() => __t().engine.time); await p.waitForTimeout(300); assert.equal(await get(() => __t().engine.time), t0);
    await p.tap('[data-act=resume]'); await state('play');
    await get(() => { const { me, engine: e } = __t(); delete e.kill; e.kill(me, me, 'self'); });
    await state('over'); await p.waitForTimeout(400); await shot('gameover');
    assert.match(await p.textContent('#oReason'), /eigene Spur/); assert.deepEqual(await overflow(p, '#dlgOver button'), []);
    await p.tap('[data-act=again]'); await state('play'); await p.tap('[data-act=pause]'); await p.tap('#dlgPause [data-act=lobby]'); await state('lobby');
    assert.equal(await get(() => JSON.parse(localStorage['paper-io-ipad:v1']).best.games), 2);
  },
  async 'Shop: verdienen, kaufen, anlegen, behalten'() {
    const { page: p, shot, get, state } = await open({ data: { ...PROFILE, coins: 460 } });
    const coins = () => get(() => JSON.parse(localStorage['paper-io-ipad:v1']).coins), pick = (k) => p.tap(`[data-i="${k}"]`);
    await p.tap('#shop'); await p.waitForSelector('#hGrid button'); await p.tap('#hGift'); assert.equal(await coins(), 510); assert.ok(await p.isDisabled('#hGift'));
    await pick('hat:halo'); assert.ok(await p.isDisabled('#hAction')); assert.match(await p.textContent('#hHint'), /fehlen noch 190/);
    await pick('hat:wizard'); await p.tap('#hAction'); assert.equal(await coins(), 60); assert.equal(await p.textContent('#hAction'), 'Ablegen');
    assert.equal(await get(() => __t().me.hat), 'wizard', 'sofort in der Vorschau'); await p.waitForTimeout(400); await shot('shop-huete');
    for (const k of ['pattern', 'line', 'fx']) { await p.tap(`#segShop [data-k=${k}]`); await p.tap('#hGrid button:nth-child(3)'); await p.waitForTimeout(150); await shot('shop-' + k); }
    assert.deepEqual(await overflow(p, '#dlgShop button:not(#hGrid button)'), []);
    await p.tap('#dlgShop [data-close]'); await p.reload(); await p.waitForFunction(() => window.__t); assert.equal(await get(() => __t().me.hat), 'wizard');
    await p.tap('#play'); await state('play'); await get(() => { const { me, engine: e } = __t(); me.kills = 4; e.kill(me, me, 'self'); });
    await state('over'); assert.match(await p.textContent('#oCoins'), /^\+2\d Münzen/); assert.ok(await coins() >= 80); await p.waitForTimeout(400); await shot('muenzen');
  },
  async 'Konto per Passkey: anlegen, sichern, abmelden, anmelden'() {
    const { page: p, shot, get } = await open({ data: { ...PROFILE, coins: 460, owned: ['hat:cap'] } });
    const cdp = await p.context().newCDPSession(p); await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, hasLargeBlob: true, isUserVerified: true, automaticPresenceSimulation: true } });
    const data = () => get(() => JSON.parse(localStorage['paper-io-ipad:v1'] || '{}')), note = (re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector('#aNote').textContent), re);
    const reloaded = async (tap) => { await get(() => { window.__old = 1; }); await tap(); await p.waitForFunction(() => window.__t && !window.__old); };
    await p.waitForTimeout(300); await shot('konto-lobby'); await p.tap('#account'); await p.waitForTimeout(400); await shot('konto-neu');
    await p.tap('#aCreate'); await note('angelegt'); await p.waitForTimeout(100); let d = await data(); assert.ok(d.account.at > 0, 'gleich gesichert'); assert.equal(await p.textContent('#account'), 'Konto: gesichert'); await shot('konto-angemeldet');
    await p.tap('#dlgAccount [data-close]'); await p.tap('#shop'); await p.tap('#hGift'); await p.tap('#dlgShop [data-close]'); assert.match(await p.textContent('#account'), /jetzt sichern/);
    await p.tap('#account'); await reloaded(() => p.tap('#aLogout')); assert.ok(await vis(p, '#dlgProfile')); assert.deepEqual(await data(), {});
    await p.waitForTimeout(400); await shot('konto-onboarding'); assert.deepEqual(await overflow(p, '#dlgProfile .pLeft button'), []);
    await reloaded(() => p.tap('#pLogin')); assert.equal(await p.textContent('#lobbyName'), PROFILE.profile.name); d = await data(); assert.equal(d.coins, 510); assert.deepEqual(d.owned, ['hat:cap']);
    // Abgelehnte Bestätigung: verständliche Meldung, nichts verloren
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
    await p.tap('#account'); await p.tap('#aLogout'); await p.waitForTimeout(300); // unverändert gesichert: Abmelden braucht keine Bestätigung
    await p.waitForFunction(() => window.__t); await p.waitForSelector('#pLogin'); await p.tap('#pLogin'); await note('Abgebrochen'); assert.deepEqual(await data(), {});
  },
  async 'Admin-Bereich: Schlüssel anlegen, freischalten, Fremde bleiben draußen'() {
    const keys = [], { page: p, shot, get } = await open({ data: { ...PROFILE, coins: 460 }, adminKeys: keys }), other = await open({ data: PROFILE, adminKeys: keys });
    const device = async (q) => { const cdp = await q.context().newCDPSession(q); await cdp.send('WebAuthn.enable'); return [cdp, (await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, hasLargeBlob: true, isUserVerified: true, automaticPresenceSimulation: true } })).authenticatorId]; };
    const enter = async (q) => { await q.tap('.tools [data-act=settings]'); await q.tap('#sVersion'); await q.evaluate(() => { for (let i = 0; i < 4; i++) document.getElementById('sVersion').click(); }); await q.waitForSelector('#dlgAdmin', { state: 'visible' }); }, note = (q, t) => q.waitForFunction((s) => document.querySelector('#mNote').textContent.includes(s), t);
    const [cdp, id] = await device(p); await enter(p); assert.ok(!(await vis(p, '#mUnlock')) && !(await vis(p, '#mCoins'))); await p.tap('#mCreate'); await note(p, 'angelegt'); await p.waitForTimeout(300); await shot('admin-code');
    const code = await p.textContent('#mCode'); assert.match(code, /^[\w-]{16,}\.[\w-]{100,}$/); assert.deepEqual(await overflow(p, '#dlgAdmin button'), []);
    await p.tap('#dlgAdmin [data-close]'); await p.tap('#account'); await p.tap('#aLogin'); await p.waitForFunction(() => /Admin-Schlüssel/.test(document.querySelector('#aNote').textContent)); // kein Konto daraus machen
    assert.ok(!(await get(() => JSON.parse(localStorage['paper-io-ipad:v1']).account)));
    keys.push(code); await p.reload(); await p.waitForFunction(() => window.__t); await enter(p); assert.ok(!(await vis(p, '#mCreate')) && !(await vis(p, '#mAll')));
    await get(() => { const c = navigator.credentials, real = c.get.bind(c); c.get = async () => { c.get = real; throw new DOMException('nein', 'NotAllowedError'); }; }); await p.tap('#mUnlock'); await note(p, 'Abgebrochen'); assert.ok(!(await vis(p, '#mAll'))); // abgebrochen, danach geht es noch
    await p.tap('#mUnlock'); await note(p, 'Willkommen');
    const saved = () => get(() => JSON.parse(localStorage['paper-io-ipad:v1']));
    await p.fill('#mAmount', '-5'); await p.tap('#mCoins button'); await note(p, 'Bitte gib'); assert.equal((await saved()).coins, 460);
    await p.fill('#mAmount', '5000'); await p.tap('#mCoins button'); await note(p, 'gesetzt'); await p.tap('#mAll'); await note(p, 'freigeschaltet'); await p.tap('#mCrown'); await p.waitForTimeout(200); await shot('admin-offen');
    const s = await saved(); assert.equal(s.coins, 5000); assert.ok(s.owned.length >= 23); assert.equal(s.settings.hat, 'admin'); await p.tap('#dlgAdmin [data-close]'); await p.tap('#play'); await p.waitForTimeout(700); await get(() => { __t().engine.updateLeader = () => {}; __t().engine.leader = null; }); await p.waitForTimeout(150); await shot('admin-krone');
    await p.reload(); await p.waitForFunction(() => window.__t); await cdp.send('WebAuthn.setUserVerified', { authenticatorId: id, isUserVerified: false }); await enter(p); await p.tap('#mUnlock'); await note(p, 'Abgebrochen'); assert.ok(!(await vis(p, '#mAll'))); // ohne Face ID bleibt es zu
    // Ein anderes Gerät, auch mit eigenem Schlüssel unter der eingetragenen Kennung, kommt nicht hinein
    const q = other.page; await device(q); keys.length = 0; await q.reload(); await q.waitForFunction(() => window.__t); await enter(q); await q.tap('#mCreate'); await note(q, 'angelegt'); const mine = await q.textContent('#mCode');
    keys.push(`${mine.split('.')[0]}.${code.split('.')[1]}`); await q.reload(); await q.waitForFunction(() => window.__t); await enter(q); await q.tap('#mUnlock'); await note(q, 'gehört nicht'); assert.ok(!(await vis(q, '#mAll')));
    await other.get(() => document.getElementById('mAll').click()); assert.equal(await other.get(() => JSON.parse(localStorage['paper-io-ipad:v1']).owned?.length || 0), 0);
  },
  async 'Wiederbeleben: Werbung, Gebiet zurück, nur einmal'() {
    const { page: p, shot, get, state } = await open({ data: { ...PROFILE, coins: 100 } });
    const saved = () => get(() => { const s = JSON.parse(localStorage['paper-io-ipad:v1']); return [s.coins, s.best.games, s.best.kills]; });
    await p.tap('#play'); await state('play');
    const had = await get(() => { const { me, engine: e } = __t(); e.clearTrail(me); for (let i = 0; i < 6000; i++) e.claim(i, me); me.kills = 2; e.kill(me, e.players.find((q) => q && q !== me && q.alive), 'cut'); return me.cells; });
    await state('over'); assert.equal((await saved())[1], 1); await p.waitForTimeout(400); await shot('wiederbeleben'); assert.deepEqual(await overflow(p, '#dlgOver button'), []);
    await p.tap('#oRevive'); await p.waitForTimeout(400); assert.ok(await p.isDisabled('#adGo')); await shot('werbung'); await p.tap('#adSkip'); assert.ok(await vis(p, '#oRevive'), 'Abbrechen gibt nichts, nimmt aber auch nichts');
    await p.tap('#oRevive'); await p.waitForSelector('#adGo:not([disabled])', { timeout: 9000 }); await p.tap('#adGo'); await state('play');
    const now = await get(() => [__t().me.alive, __t().me.cells, __t().me.kills]); assert.ok(now[0] && now[1] >= had * 0.97, String(now)); assert.equal(now[2], 2);
    assert.deepEqual(await saved(), [100, 0, 0], 'Runde läuft weiter, noch nichts gewertet');
    await get(() => { const { me } = __t(); __t().engine.kill(me, me, 'self'); }); await state('over'); assert.ok(!(await vis(p, '#oRevive'))); const end = await saved(); assert.equal(end[1], 1); assert.ok(end[0] >= 110);
    await p.tap('[data-act=again]'); await state('play'); await get(() => { const { me, engine: e } = __t(); e.kill(me, me, 'self'); }); await state('over'); assert.ok(await vis(p, '#oRevive'), 'neue Runde, neue Chance');
  },
  async 'Zeit-Modus endet mit Platzierung (1024×690)'() {
    const { page: p, shot, state } = await open({ w: 1024, h: 690, round: 4, data: PROFILE, settings: { mode: 'time', bots: 10 } });
    assert.deepEqual(await overflow(p, '#lobby button'), []); await shot('lobby-klein');
    await p.tap('#play'); await state('play'); await p.waitForTimeout(1200); assert.match(await p.textContent('#hTimer'), /0:0[1-4]/);
    await state('over'); assert.match(await p.textContent('#oTitle'), /Zeit abgelaufen|Gewonnen|Game Over/);
  },
  async 'Ruhig: Fehler führt zur Basis, Zeigen-Steuerung'() {
    const { page: p, touch, get, state } = await open({ data: PROFILE, settings: { mode: 'calm', steer: 'point' } });
    await p.tap('#play'); await state('play'); await touch('touchStart', 590, 60); await p.waitForFunction(() => Math.sin(__t().me.angle) < -0.4, null, { timeout: 8000 }); // Richtung Finger
    await get(() => { const { me, engine: e } = __t(); e.kill(me, me, 'self'); }); await p.waitForTimeout(300);
    assert.deepEqual(await get(() => [__t().state, __t().me.alive]), ['play', true]);
  },
  async 'Apple Pencil: antippen, lenken, Handballen stört nicht'() {
    const { page: p, get, state } = await open({ data: PROFILE, settings: { mode: 'calm', level: 'easy', bots: 5 } });
    // Nachgebaute Safari-Ereignisse: nur Touch vom Typ „stylus“, keine Pointer-Ereignisse und Klicks („Kritzeln“ verschluckt sie)
    const pen = (type, x, y, sel) => p.evaluate(([type, x, y, sel]) => { const el = sel ? document.querySelector(sel) : document.getElementById('game'), e = new Event(type, { bubbles: true, cancelable: true }), t = { touchType: 'stylus', clientX: x, clientY: y };
      e.changedTouches = [t]; e.touches = type === 'touchend' ? [] : [t]; el.dispatchEvent(e); return e.defaultPrevented; }, [type, x, y, sel]);
    const press = async (sel, dx = 3) => { await pen('touchstart', 100, 100, sel); await pen('touchmove', 100 + dx, 100, sel); return pen('touchend', 100 + dx, 100, sel); };
    await press('#shop', 60); assert.ok(!(await vis(p, '#dlgShop')), 'Wischen ist kein Tippen');
    assert.ok(await press('#shop')); assert.ok(await vis(p, '#dlgShop')); await press('#dlgShop [data-close]');
    await press('#lobby [data-act=settings]'); const on = await p.isChecked('[data-set=map]'); await press('[data-set=map]'); assert.equal(await p.isChecked('[data-set=map]'), !on); await press('#dlgSettings [data-close]');
    await press('#play'); await state('play'); await get(() => { const { me, engine: e } = __t(); e.clearTrail(me); e.spawn(me, { x: 90, y: 90 }); });
    const heading = (w) => p.waitForFunction((v) => Math.abs(__t().me.target - v) < 0.05, w, { timeout: 5000 });
    await pen('touchstart', 300, 600); await pen('touchmove', 340, 600); await heading(0);
    await get(() => { const g = document.getElementById('game'), o = { bubbles: true, pointerType: 'touch', pointerId: 77 }; g.dispatchEvent(new PointerEvent('pointerdown', { ...o, clientX: 500, clientY: 700 })); g.dispatchEvent(new PointerEvent('pointermove', { ...o, clientX: 420, clientY: 700 })); });
    await p.waitForTimeout(200); await heading(0); await pen('touchmove', 300, 650); await heading(Math.PI / 2); await pen('touchend', 300, 650);
  },
  async 'Handy und Hochformat: Lobby, Dialoge, Spiel, Drehen'() {
    const bad = [], same = (x, t) => { if (x.length) bad.push(t + ' ' + x.join(' | ')); }, inside = (p, sels) => p.evaluate((ss) => ss.filter((s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return !(r.width && r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && e.contains(document.elementFromPoint(x, y))); }), sels);
    const sideways = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent && !e.closest('.chips') && e.id !== 'shop').filter((e) => { const r = e.getBoundingClientRect(), c = e.closest('.side,.sheet')?.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 || (c && r.right > c.right + 1) || e.scrollWidth > e.clientWidth + 2; }).map((e) => e.outerHTML.slice(0, 90)), sel);
    await Promise.all([[390, 664], [360, 640], [320, 568], [430, 932], [820, 1180], [744, 1133], [844, 390], [667, 331], [640, 360], [932, 430]].map(async ([w, h]) => {
      const n = `${w}x${h}`, { page: p, shot, state, touch, get } = await open({ w, h, data: { ...PROFILE, coins: 500 }, settings: { mode: 'calm', level: 'easy', bots: 10 } }), ok = async (d, sels, all) => { same(await inside(p, sels), `${n} ${d}: nicht erreichbar`); same(await sideways(p, all), `${n} ${d}: zu breit`); await shot(`h-${n}-${d}`); };
      await ok('lobby', ['#play', '#online', '#shop', '.tools [data-act=sound]', '.tools [data-act=settings]'], '#lobby button');
      if (w < 700 && h > w) { await touch('touchStart', w / 2, h / 2); await touch('touchMove', w / 2, h / 2 - 60); await touch('touchMove', w / 2, 20); await touch('touchEnd'); await p.waitForFunction(() => { const l = document.getElementById('lobby'); return l.scrollTop > 30 || l.scrollHeight <= l.clientHeight + 1; }, null, { timeout: 4000 }); await shot(`h-${n}-lobby2`); }
      for (const [b, d, need] of [['#shop', 'Shop', ['#dlgShop [data-close]', '#hAction']], ['#online', 'Online', ['#nCreate', '#nJoin button']], ['#editProfile', 'Profile', ['#pSave', '#pName']], ['.tools [data-act=settings]', 'Settings', ['#dlgSettings [data-close]']]]) {
        await p.locator(b).scrollIntoViewIfNeeded(); await p.tap(b); await p.waitForTimeout(400); if (d === 'Shop') { await p.tap('#hGrid button'); await p.waitForTimeout(100); } await ok(d, need, `#dlg${d} button`); await p.evaluate((x) => { document.getElementById('dlg' + x).hidden = true; }, d);
      }
      await p.tap('#play'); await state('play'); await p.waitForFunction(() => document.querySelectorAll('#board li').length === 5); await ok('spiel', ['[data-act=pause]', '[data-act=quit]', '.score', '#board'].slice(0, 2), '#hud button');
      const hit = await get(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), a = r('.score'), b = r('#board'), c = r('.hudBtns'), m = r('#mini'), x = (p, q) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom; return [x(a, b), x(a, c), x(b, m), x(b, c), a.left < 0]; }); if (hit.some(Boolean)) bad.push(`${n}: Anzeigen überdecken sich ${hit}`);
      await p.setViewportSize({ width: h, height: w }); await p.waitForFunction(() => __t().renderer.cw === innerWidth); assert.equal(await get(() => __t().state), 'play', 'Drehen unterbricht nicht'); await p.setViewportSize({ width: w, height: h });
      await get(() => { const { me, engine: e } = __t(); e.kill(me, me, 'self'); }); await p.waitForTimeout(200);
      await p.tap('[data-act=quit]'); await p.waitForTimeout(300); await ok('pause', ['[data-act=resume]'], '#dlgPause button'); await p.evaluate(() => { document.getElementById('dlgPause').hidden = true; document.getElementById('dlgOver').hidden = false; }); await p.waitForTimeout(300); await ok('ende', ['[data-act=again]'], '#dlgOver .actions button');
      await p.context().close();
    }));
    assert.deepEqual(bad, []);
  },
  async 'Volle Partie mit 10 Bots, Krone, Leistung'() {
    const { page: p, shot, get, state } = await open({ data: PROFILE, settings: { mode: 'calm', level: 'hard', bots: 10, color: '#ff5a5f', pattern: 'flag' } });
    await p.tap('#play'); await state('play');
    // Autopilot, dann 100 Spielsekunden vorspulen
    const ms = await get(() => { const t = __t(); t.bots.push(new t.Bot(t.engine, t.me, 'hard')); for (let i = 0; i < 6000; i++) { for (const b of t.bots) b.update(); t.engine.step(1 / 60); for (const e of t.engine.drain()) if (e.type === 'kill') e.victim.respawnAt = t.engine.time + 3; }
      const s = performance.now(); for (let i = 0; i < 100; i++) t.renderer.draw(t.engine, t.me, 1, 0.016); return (performance.now() - s) / 100; });
    console.log(`  Zeichenaufwand (JS, ohne GPU): ${ms.toFixed(2)} ms pro Bild`); assert.ok(ms < 8);
    await p.waitForFunction(() => document.querySelectorAll('#board li').length === 5, null, { timeout: 10000 }); assert.ok(await vis(p, '#mini'));
    assert.ok(await get(() => __t().engine.leader)); assert.deepEqual(await overflow(p, '#hud button'), []);
    for (let i = 0; i < 3; i++) { await shot('partie-' + i); await p.waitForTimeout(700); }
  },
};
let bad = 0;
const HEAVY = 'Handy und Hochformat: Lobby, Dialoge, Spiel, Drehen'; // zehn Bildgrößen: läuft allein, sonst bremst es die übrigen aus
const run = (list) => Promise.all(list.map(async ([n, f]) => { try { await f(); console.log('ok     ' + n); } catch (e) { bad++; console.log('FEHLER ' + n + '\n' + e.stack); } }));
await run(Object.entries(cases).filter(([n]) => n !== HEAVY)); await run([[HEAVY, cases[HEAVY]]]);
if (errors.length) { bad++; console.log('Konsolenfehler:', [...new Set(errors)]); }
await browser.close(); server.close(); process.exit(bad ? 1 : 0);
