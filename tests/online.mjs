/**
 * Online-Test: echter WebRTC-Raum mit einem Host und zwei Gästen über einen lokalen PeerJS-Vermittler.
 *   Mit PUBLIC=1 läuft die Vermittlung stattdessen über den öffentlichen PeerJS-Dienst.
 *   npm i --no-save peer && node tests/online.mjs [Ordner für Screenshots] [Pfad/zu/node_modules]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(import.meta.dirname, '..'), shots = process.argv[2];
const { PeerServer } = createRequire(path.join(path.resolve(process.argv[3] || path.join(root, 'node_modules')), 'x.js'))('peer');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { const f = path.join(root, q.url.split('?')[0].replace(/\/$/, '/index.html')); if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  let b = fs.readFileSync(f); if (f.endsWith('src/main.js')) b += '\nwindow.__t = () => ({ state, me, engine, bots, net });';
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(b); }).listen(0);
const PP = 9000 + ((Math.random() * 900) | 0); await new Promise((r) => PeerServer({ port: PP, path: '/', host: '127.0.0.1' }, r));
const url = `http://localhost:${server.address().port}/`;
const errors = [], browsers = [];
/** Eigener Browser je Gerät: Hintergrund-Tabs würden sonst gedrosselt. */
async function device(name, flag, color) {
  const b = await chromium.launch({ ...(process.env.PUBLIC && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost' } } : {}), args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] }); browsers.push(b);
  const c = await b.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block', locale: 'de-DE' }), p = await c.newPage();
  p.on('pageerror', (e) => errors.push(name + ': ' + e.stack));
  await p.addInitScript(([d, port]) => { window.PAPER_PEER = { ...(port ? { host: '127.0.0.1', port, path: '/', secure: false } : {}), config: { iceServers: [] } }; if (!localStorage.length) localStorage.setItem('paper-io-ipad:v1', JSON.stringify(d)); },
    [{ profile: { name, flag }, hinted: true, settings: { netBots: 9, color, pattern: 'flag', level: 'easy' } }, process.env.PUBLIC ? 0 : PP]);
  return p;
}
const state = (p, s) => p.waitForFunction((x) => __t().state === x, s, { timeout: 15000 });
const grid = (p) => p.evaluate(() => { const { engine: e } = __t(); let h = 0; for (const o of e.owner) h = (h * 31 + o) >>> 0; return { h, v: e.time, cells: e.players.map((q) => (q ? q.cells : 0)), n: e.owner.reduce((m, o) => ((m[o] = (m[o] || 0) + 1), m), {}) }; });
let code = 0;
try {
  const [host, a, b] = await Promise.all([device('Dilan', 'kurdistan', '#ff5a5f'), device('Noor', 'ps', '#3a7bf0'), device('Mika', 'de', '#ff5a5f')]);
  await Promise.all([host.goto(url), a.goto(url), b.goto(url)]);
  await a.click('#online'); await a.fill('#nCode', 'zzzzz'); await a.click('#nJoin button');
  await a.waitForFunction(() => /gibt es nicht/.test(document.querySelector('#nErr').textContent)); console.log('ok falscher Code wird erklärt');
  await host.click('#online'); await host.click('#nCreate'); await host.waitForSelector('#nShow', { state: 'visible' });
  const room = await host.textContent('#nShow'); assert.match(room, /^[A-Z]{5}$/);
  await a.goto(url + '?raum=' + room); assert.equal(await a.inputValue('#nCode'), room); await a.click('#nJoin button');
  await host.waitForFunction(() => /1 Person/.test(document.querySelector('#nCount').textContent)); if (shots) await host.screenshot({ path: path.join(shots, 'online-raum.png') });
  await host.click('#nStart'); await Promise.all([state(host, 'play'), state(a, 'play')]); console.log('ok Einladungslink, Wartezimmer, Start');
  await b.click('#online'); if (shots) await b.screenshot({ path: path.join(shots, 'online-menue.png') });
  await b.fill('#nCode', room.toLowerCase()); await b.click('#nJoin button'); await state(b, 'play');
  await a.waitForTimeout(600);
  const ro = await host.evaluate(() => __t().engine.players.filter((p) => p && !p.gone).map((p) => [p.name, p.color, p.human]));
  assert.equal(ro.length, 10); assert.equal(ro.filter((r) => r[2]).length, 3); assert.equal(new Set(ro.map((r) => r[1])).size, 10); console.log('ok Nachzügler, 3 Menschen + 7 Bots, Farben eindeutig');

  // Lenkung des Gastes kommt beim Host an
  const id = await a.evaluate(() => __t().me.id);
  await a.keyboard.down('ArrowUp'); await a.waitForTimeout(700);
  assert.ok(await host.evaluate((i) => { const p = __t().engine.players[i]; return !p.alive || Math.sin(p.angle) < -0.9; }, id)); await a.keyboard.up('ArrowUp'); console.log('ok Gast lenkt');
  await a.waitForTimeout(500); if (shots) await Promise.all([a.screenshot({ path: path.join(shots, 'online-gast.png') }), host.screenshot({ path: path.join(shots, 'online-host.png') })]);

  // Beute über das Netz: Gast a eliminiert b
  const bid = await b.evaluate(() => __t().me.id);
  await host.evaluate(([i, j]) => { const { engine: e } = __t(); for (const k of [i, j]) if (!e.players[k].alive) e.spawn(e.players[k]); e.kill(e.players[j], e.players[i], 'cut'); }, [id, bid]);
  await state(b, 'over'); assert.match(await b.textContent('#oReason'), /Noor hat deine Spur/);
  await b.click('#dlgOver [data-act=again]'); await b.waitForFunction(() => __t().state === 'play' && __t().me.alive); console.log('ok Eliminierung, Beute, Wiedereinstieg des Gastes');

  // Host einfrieren und Stände vergleichen
  await host.evaluate(() => { const e = __t().engine; e.step = function () { this.time += 1 / 60; }; }); await a.waitForTimeout(700);
  const [gh, ga, gb] = await Promise.all([grid(host), grid(a), grid(b)]);
  assert.equal(ga.h, gh.h); assert.equal(gb.h, gh.h); for (const g of [ga, gb]) g.cells.forEach((c, i) => i && assert.equal(c, g.n[i] || 0));
  console.log('ok Raster auf allen Geräten identisch'); await host.evaluate(() => { delete __t().engine.step; });

  await b.click('[data-act=quit]'); await b.click('#dlgPause [data-act=lobby]');
  await host.waitForFunction(() => __t().engine.players.filter((p) => p && !p.gone && p.human).length === 2); await host.waitForTimeout(400);
  assert.equal(await host.evaluate(() => __t().engine.players.filter((p) => p && !p.gone).length), 10); console.log('ok Gast geht, Bot rückt nach');
  await host.evaluate(() => { __t().engine.step = function () { this.time += 1 / 60; }; }); // sonst kann der Host bei offenem Menü ausscheiden
  await host.waitForTimeout(1500);
  if ((await host.evaluate(() => __t().state)) === 'play') { await host.click('[data-act=quit]'); assert.match(await host.textContent('#zText'), /Host/); await host.click('#dlgPause [data-act=lobby]'); } else await host.click('#dlgOver [data-act=lobby]');
  await state(a, 'lobby'); assert.match(await a.textContent('#nErr'), /geschlossen/); console.log('ok Host schließt, Gast landet in der Lobby');

  // Bot-Auswahl des Hosts: ganz ohne Bots, danach genau zwei
  const players = () => host.evaluate(() => __t().engine.players.filter((p) => p && !p.gone).map((p) => p.human)), row = () => host.isVisible('#nBotRow');
  for (const [toggle, clicks, humans, total] of [[true, 0, 2, 2], [true, 7, 2, 4]]) {
    await host.click('#online'); await host.click('#nCreate'); await host.waitForSelector('#nShow', { state: 'visible' }); const code2 = await host.textContent('#nShow');
    if (toggle) await host.click('[data-set=netFill]'); for (let i = 0; i < clicks; i++) await host.click('[data-netbots="-1"]');
    assert.equal(await row(), total > humans); if (shots) { await host.waitForTimeout(300); await host.screenshot({ path: path.join(shots, `online-bots-${total - humans}.png`) }); await host.setViewportSize({ width: 800, height: 450 }); await host.screenshot({ path: path.join(shots, `online-bots-${total - humans}-klein.png`) }); await host.setViewportSize({ width: 1180, height: 820 }); }
    if (await b.isHidden('#nCode')) await b.click('#online'); await b.fill('#nCode', code2); await b.click('#nJoin button'); await host.waitForFunction(() => /1 Person/.test(document.querySelector('#nCount').textContent));
    await host.click('#nStart'); await Promise.all([state(host, 'play'), state(b, 'play')]); await host.waitForTimeout(1200);
    const list = await players(); assert.equal(list.length, total); assert.equal(list.filter(Boolean).length, humans); await b.waitForFunction((n) => document.querySelectorAll('#board li').length === n, total);
    await host.evaluate(() => { __t().engine.step = function () { this.time += 1 / 60; }; }); await host.click('[data-act=quit]'); await host.click('#dlgPause [data-act=lobby]'); await state(b, 'lobby');
  }
  assert.equal(await host.evaluate(() => JSON.parse(localStorage['paper-io-ipad:v1']).settings.netBots), 2); console.log('ok Host wählt: ohne Bots oder genaue Anzahl');

  // Host-Rechte: verwalten im Wartezimmer, rauswerfen, sperren, neu starten
  await host.click('#online'); await host.click('#nCreate'); await host.waitForSelector('#nShow', { state: 'visible' }); const r3 = await host.textContent('#nShow'), waiting = (n) => host.waitForFunction((k) => document.querySelectorAll('#rList button').length === k, n);
  const join = async (p) => { if (await p.isHidden('#nCode')) await p.click('#online'); await p.fill('#nCode', r3); await p.click('#nJoin button'); }, says = (p, re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector('#nErr').textContent), re, { timeout: 15000 });
  await host.click('#dlgOnline [data-act=manage]'); assert.ok(await host.isHidden('#rRestart')); await join(a); await waiting(1); await join(b); await waiting(2); if (shots) { await host.waitForTimeout(300); await host.screenshot({ path: path.join(shots, 'host-warten.png') }); await host.setViewportSize({ width: 390, height: 664 }); await host.screenshot({ path: path.join(shots, 'host-handy.png') }); await host.setViewportSize({ width: 1180, height: 820 }); }
  const kick = host.locator('#rList li', { hasText: 'Mika' }).locator('button'); await kick.click(); await waiting(2); await kick.click(); await waiting(1); await says(b, 'entfernt'); await join(b); await says(b, 'entfernt'); await waiting(1); console.log('ok Rauswerfen mit Nachfrage, Gerät bleibt draußen');
  await host.click('#dlgHost [data-close]'); await host.click('#nStart'); await Promise.all([state(host, 'play'), state(a, 'play')]); await a.waitForTimeout(1500);
  const before = await a.evaluate(() => { window.__old = __t().engine; return __t().engine.time; }); assert.ok(before > 1);
  await a.click('[data-act=pause]'); assert.ok(await a.isHidden('#zManage')); // Gäste haben keine Host-Rechte
  await host.evaluate(() => { __t().engine.step = function () { this.time += 1 / 60; }; }); await host.click('[data-act=pause]'); await host.click('#zManage'); await host.click('#rRestart'); assert.equal(await host.evaluate(() => __t().state), 'pause'); await host.click('#rRestart');
  await state(host, 'play'); await a.waitForFunction(() => __t().engine !== window.__old && __t().state === 'play' && __t().me.alive, null, { timeout: 8000 }); assert.ok(await a.isHidden('#dlgPause')); const t1 = await a.evaluate(() => __t().engine.time); await a.waitForTimeout(700); assert.ok((await a.evaluate(() => __t().engine.time)) > t1 && t1 < before + 5);
  await host.evaluate(() => { const e = __t().engine; e.step = function () { this.time += 1 / 60; }; }); await a.waitForTimeout(700); const [h3, a3] = await Promise.all([grid(host), grid(a)]); assert.equal(a3.h, h3.h); assert.ok(await a.evaluate(() => JSON.parse(localStorage['paper-io-ipad:v1']).best.games) > 0); console.log('ok Neustart für alle, Raster gleich');
  await host.click('[data-act=pause]'); await host.click('#zManage'); await host.click('#rLock'); const c = await device('Lina', 'fr', '#2fb36c'); await c.goto(url); await join(c); await says(c, 'gesperrt'); await host.click('#rLock'); await join(c); await state(c, 'play'); await waiting(2); console.log('ok Sperren und wieder öffnen');
  await host.locator('#rList li', { hasText: 'Noor' }).locator('button').click(); await host.locator('#rList li', { hasText: 'Noor' }).locator('button').click(); await state(a, 'lobby'); await says(a, 'entfernt'); console.log('ok Rauswerfen mitten in der Runde');
  assert.deepEqual(errors, []);
} catch (e) { code = 1; console.log('FEHLER', e.stack, errors); }
await Promise.all(browsers.map((b) => b.close())); process.exit(code);
