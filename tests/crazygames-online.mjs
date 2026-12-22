/**
 * Online-Räume der gebauten CrazyGames-Fassung: Einladung über das Portal führt ohne Zwischenschritt in die Arena.
 *   npm i --no-save peer && node tests/crazygames-online.mjs [Pfad/zu/node_modules]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(import.meta.dirname, '../dist/crazygames');
const { PeerServer } = createRequire(path.join(path.resolve(process.argv[2] || 'node_modules'), 'x.js'))('peer');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = http.createServer((q, r) => { const f = path.join(root, q.url.split('?')[0].replace(/\/$/, '/index.html')); if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(fs.readFileSync(f)); }).listen(0);
const PP = 9000 + ((Math.random() * 900) | 0); await new Promise((r) => PeerServer({ port: PP, path: '/', host: '127.0.0.1' }, r));
const url = `http://localhost:${server.address().port}/`, errors = [], browsers = [];
const sdk = (o) => `(() => { const L = window.__log = [], n = (k) => (a) => { L.push([k, a]); }; window.CrazyGames = { SDK: { environment: 'crazygames', init: async () => {}, data: localStorage, user: { isUserAccountAvailable: true, getUser: async () => ({ username: '${o.name}' }), systemInfo: { countryCode: 'US', device: { type: 'desktop' } } },
  game: { settings: {}, isInstantMultiplayer: ${!!o.instant}, isOfflineMode: false, getInviteParam: () => ${JSON.stringify(o.room || null)}, inviteLink: (p) => 'https://example.test/' + p.roomId, addSettingsChangeListener() {}, addJoinRoomListener(f) { window.__join = f; }, updateRoom: n('room'), leftRoom: n('left'), gameplayStart() {}, gameplayStop() {}, loadingStart() {}, loadingStop() {}, happytime() {} } } }; })()`;
async function device(o) {
  const b = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] }); browsers.push(b);
  const p = await (await b.newContext({ viewport: { width: 907, height: 510 }, locale: 'en-US' })).newPage();
  p.on('pageerror', (e) => errors.push(o.name + ': ' + e.stack));
  await p.route('https://sdk.crazygames.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: sdk(o) }));
  await p.addInitScript((port) => { window.PAPER_PEER = { host: '127.0.0.1', port, path: '/', secure: false, config: { iceServers: [] } }; }, PP);
  await p.goto(url); return p;
}
const playing = (p) => p.waitForFunction(() => document.body.dataset.screen === 'play', null, { timeout: 15000 }), last = (p) => p.evaluate(() => __log.at(-1));
let code = 0;
try {
  const host = await device({ name: 'HostCaptain', instant: true }); // „Instant Multiplayer“: sofort ein offener Raum
  await host.waitForSelector('#nShow', { state: 'visible' }); const room = await host.textContent('#nShow');
  assert.deepEqual(await last(host), ['room', { roomId: room, isJoinable: true, inviteParams: { roomId: room } }]); console.log('ok Portal erfährt den Raum');
  const [a, b] = await Promise.all([device({ name: 'GuestOne', room }), device({ name: 'GuestTwo' })]); // A folgt einer Einladung, B wird im laufenden Spiel geholt
  await b.waitForFunction(() => window.__join); await b.evaluate((r) => __join({ roomId: r }), room);
  await host.waitForFunction(() => /2 people/.test(document.querySelector('#nCount').textContent)); await host.click('#nStart');
  await Promise.all([host, a, b].map(playing)); console.log('ok Einladung führt ohne Zwischenschritt in die Arena');
  await host.waitForFunction(() => /GuestOne|GuestTwo/.test(document.body.textContent)); assert.equal((await last(a))[1].roomId, room);
  await a.click('[data-act=quit]'); await a.click('#dlgPause [data-act=lobby]'); assert.equal((await last(a))[0], 'left'); console.log('ok Verlassen wird gemeldet');
  await host.click('[data-act=quit]'); await host.click('#dlgPause [data-act=lobby]'); await b.waitForFunction(() => /host closed the room/.test(document.querySelector('#nErr').textContent)); console.log('ok Host schließt, Gast sieht englischen Hinweis');
  assert.deepEqual(errors, []);
} catch (e) { code = 1; console.log('FEHLER', e.stack, errors); }
await Promise.all(browsers.map((b) => b.close())); process.exit(code);
