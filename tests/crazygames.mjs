/**
 * Prüft die gebaute CrazyGames-Fassung (vorher: node tools/build-crazygames.mjs) mit nachgebautem SDK.
 *   node tests/crazygames.mjs [Ordner für Screenshots]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = path.resolve(import.meta.dirname, '../dist/crazygames'), shots = process.argv[2];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const missing = [];
const server = http.createServer((q, r) => {
  const u = q.url.split('?')[0], f = path.join(root, u === '/' ? 'index.html' : u);
  if (!f.startsWith(root) || !fs.existsSync(f)) { if (u !== '/favicon.ico') missing.push(u); r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(fs.readFileSync(f));
}).listen(0);
await new Promise((r) => server.once('listening', r));
const url = `http://localhost:${server.address().port}/`, browser = await chromium.launch(), errors = [];

const SDK = (o) => `(() => { const log = window.__log = [], mem = JSON.parse(sessionStorage.cg || '{}'), keep = () => sessionStorage.cg = JSON.stringify(mem), note = (n) => (...a) => { log.push(a.length ? [n, ...a] : n); }, o = ${JSON.stringify(o)};
  window.CrazyGames = { SDK: { environment: 'crazygames', init: async () => { if (o.fail) throw new Error('nein'); }, ad: { requestAd: note('AD') },
    data: { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; keep(); }, removeItem: (k) => { delete mem[k]; keep(); } },
    user: { isUserAccountAvailable: true, getUser: async () => o.user ? { username: o.user } : null, systemInfo: { countryCode: 'JP', locale: 'ja-JP', device: { type: o.device || 'desktop' } } },
    game: { settings: { muteAudio: !!o.mute }, isInstantMultiplayer: false, isOfflineMode: !!o.offline, addSettingsChangeListener(f) { window.__settings = f; }, addJoinRoomListener() {}, getInviteParam: () => null, inviteLink: () => 'https://example.test/',
      ...Object.fromEntries(['gameplayStart', 'gameplayStop', 'loadingStart', 'loadingStop', 'happytime', 'updateRoom', 'leftRoom'].map((n) => [n, note(n)])) } } }; })()`;

async function open({ w = 907, h = 510, sdk = {}, mobile = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: mobile, locale: 'en-US' }), page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.stack));
  const outside = []; page.on('request', (r) => { if (!r.url().startsWith(url) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
  await page.route('https://sdk.crazygames.com/**', (r) => (sdk.blocked ? r.abort() : r.fulfill({ contentType: 'text/javascript', body: SDK(sdk) })));
  await page.route('**/src/main.js', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'src/main.js'), 'utf8') + '\nwindow.__t = () => ({ state, me, engine, bots, store, input });' }));
  await page.goto(url); await page.waitForFunction(() => window.__t, null, { timeout: 15000 });
  return { page, outside, log: () => page.evaluate(() => __log), state: (s) => page.waitForFunction((x) => __t().state === x, s, { timeout: 15000 }), shot: (n) => shots && page.screenshot({ path: path.join(shots, n + '.png') }) };
}
const die = (p) => p.evaluate(() => { const { engine: e, me } = __t(); e.kill(me, e.players.find((x) => x && x !== me && x.alive), 'cut'); });
/** Sichtbare Bedienelemente außerhalb des Bildes, Text unter 11 px, deutscher Text. */
const audit = (p) => p.evaluate(() => {
  const bad = [];
  for (const e of document.querySelectorAll('button,h1,h2,h3,p,dt,dd,label,small,span,b,li,strong')) {
    if (!e.checkVisibility({ visibilityProperty: true }) || e.id === 'tip') continue;
    const r = e.getBoundingClientRect(), own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!r.width) continue;
    if (own && parseFloat(getComputedStyle(e).fontSize) < 11) bad.push('klein: ' + e.textContent);
    if (!e.closest('.scroll,.sheet,.pLeft') && (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1 || r.top < -1)) bad.push('außerhalb: ' + (e.id || e.textContent));
    if (own && !e.closest('#board,#feed,#fGrid') && /[äöüß]|\b(und|nicht|dein|der|das)\b/i.test(e.textContent)) bad.push('deutsch: ' + e.textContent);
  }
  for (const v of document.querySelectorAll('.veil:not([hidden]) .sheet')) { // jeder Dialog lässt sich ohne Scrollen verlassen
    const c = v.getBoundingClientRect(), b = [...v.querySelectorAll('[data-close],[data-act=lobby]')].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect());
    if (!b.some((r) => r.bottom <= c.bottom + 1 && r.top >= c.top)) bad.push('Schließen nicht sichtbar');
  }
  const box = (id) => document.getElementById(id).getBoundingClientRect(), hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  if (document.body.dataset.screen === 'lobby') { const c = document.querySelector('.start').getBoundingClientRect(); for (const s of document.querySelectorAll('.side,.tools')) if (hit(c, s.getBoundingClientRect())) bad.push('Überlappung: ' + s.className); }
  else if (hit(box('board'), box('mini'))) bad.push('Überlappung: board/mini');
  return bad;
});

const cases = {
  async 'Neuling: ein Klick bis ins Spiel, Mauslenkung, Meldungen ans Portal'() {
    const { page: p, log, state, shot, outside } = await open();
    assert.ok(await p.isHidden('#dlgProfile')); assert.match(await p.textContent('#lobbyName'), /^Player \d+$/); assert.equal(await p.textContent('#lobbyFlagName'), 'Japan');
    await p.waitForTimeout(400); await shot('cg-lobby'); assert.deepEqual(await audit(p), []);
    await p.click('#play'); await state('play');
    for (const [x, y, a] of [[850, 255, 0], [453, 40, -Math.PI / 2]]) { await p.mouse.move(x - 5, y); await p.mouse.move(x, y); await p.waitForFunction((w) => Math.abs(__t().me.target - w) < 0.5, a, { timeout: 5000 }); }
    await p.keyboard.down('KeyS'); await p.waitForFunction(() => Math.abs(__t().me.target - Math.PI / 2) < 0.01, null, { timeout: 5000 }); await p.keyboard.up('KeyS');
    await p.keyboard.press('KeyP'); await state('pause'); await p.click('[data-act=resume]'); await state('play');
    assert.deepEqual(await log(), ['loadingStart', 'loadingStop', 'gameplayStart', 'gameplayStop', 'gameplayStart']);
    assert.deepEqual(outside.filter((u) => !u.startsWith('https://sdk.crazygames.com/')), []);
  },
  async 'Wiederbeleben kostet Münzen, nie Werbung'() {
    const { page: p, log, state, shot } = await open({ sdk: { user: 'Sailor.Moe_1234567' } });
    assert.equal(await p.textContent('#lobbyName'), 'Sailor.Moe_123'); await p.click('#play'); await state('play'); await p.waitForTimeout(400);
    await die(p); await state('over'); await p.waitForTimeout(350); assert.match(await p.textContent('#oRevive'), /30 coins/); await shot('cg-over'); assert.deepEqual(await audit(p), []);
    await p.click('#oRevive'); await state('play'); assert.equal(await p.evaluate(() => __t().store.coins), 70); assert.ok(await p.evaluate(() => __t().me.alive));
    await p.waitForTimeout(300); await die(p); await state('over'); assert.ok(await p.isHidden('#oRevive'));
    await p.click('[data-act=again]'); await state('play'); await p.evaluate(() => { __t().store.coins = 10; }); await p.waitForTimeout(200); await die(p); await state('over'); assert.ok(await p.isHidden('#oRevive'));
    assert.ok(!JSON.stringify(await log()).includes('AD'));
    await p.reload(); await p.waitForFunction(() => window.__t); assert.equal(await p.textContent('#lobbyName'), 'Sailor.Moe_123'); assert.ok(await p.evaluate(() => 'wimpelo:v1' in JSON.parse(sessionStorage.cg) && !localStorage.length));
  },
  async 'Alle Größen und Dialoge: passend, lesbar, englisch'() {
    // Hochkant scrollen die Lobby-Karten absichtlich hinter die feste Leiste mit „Spielen“
    for (const [w, h] of [[390, 700], [844, 390], [907, 510], [1216, 684], [1077, 606], [821, 462], [1366, 768], [1920, 1080], [1536, 864], [1280, 720], [800, 450], [1080, 607]]) {
      const { page: p, state, shot } = await open({ w, h }), check = async (n) => assert.deepEqual((await audit(p)).filter((x) => !(h > w && x.startsWith('Überlappung: glass side right'))), [], `${n} ${w}×${h}`);
      await check('Lobby');
      for (const [b, d] of [['#shop', 'Shop'], ['#online', 'Online'], ['#editProfile', 'Profile'], ['#lobby [data-act=settings]', 'Settings']]) {
        await p.click(b); await p.waitForTimeout(250); await check(d); if (w === 800) await shot('cg-' + d);
        await p.evaluate((x) => { document.getElementById('dlg' + x).hidden = true; }, d);
      }
      await p.click('#play'); await state('play'); await p.waitForTimeout(300); await check('Spiel'); if (w === 800) await shot('cg-spiel');
      await p.context().close();
    }
  },
  async 'Ohne SDK, offline, stumm'() {
    for (const sdk of [{ blocked: true }, { fail: true }]) { const { page: p, state } = await open({ sdk }); await p.click('#play'); await state('play'); assert.ok(await p.evaluate(() => 'wimpelo:v1' in localStorage)); }
    const { page: p } = await open({ sdk: { offline: true, mute: true, device: 'mobile' }, mobile: true });
    assert.ok(await p.isHidden('#online')); assert.equal(await p.evaluate(() => __t().store.settings.steer), 'stick');
  },
};
const results = await Promise.all(Object.entries(cases).map(async ([n, f]) => { try { await f(); console.log('ok    ', n); return true; } catch (e) { console.log('FEHLER', n, '\n' + (e.stack || e)); return false; } }));
await browser.close(); server.close();
if (errors.length || missing.length) console.log('Konsole:', [...new Set(errors)].slice(0, 5), missing);
process.exit(results.every(Boolean) && !errors.length && !missing.length ? 0 : 1);
