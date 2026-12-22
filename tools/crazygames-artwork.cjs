/**
 * Titelbilder und Vorschauvideos für CrazyGames, gezeichnet vom Spiel selbst (vorher: node tools/build-crazygames.mjs).
 *   node tools/crazygames-artwork.cjs covers | landscape | portrait
 */
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), { execFileSync, spawn } = require('child_process');
const root = path.join(__dirname, '../dist/crazygames'), out = path.join(__dirname, '../dist/artwork'), what = process.argv[2];
const COVERS = { landscape: [1920, 1080], portrait: [800, 1200], square: [800, 800] }, VIDEO = { landscape: [1920, 1080], portrait: [1080, 1620] }, FPS = 30, SECONDS = 17;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
fs.mkdirSync(out, { recursive: true });

const server = http.createServer((q, r) => { const f = path.join(root, q.url.split('?')[0].replace(/\/$/, '/index.html')); if (!fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'text/plain' }).end(fs.readFileSync(f)); });
server.listen(0, async () => {
  const browser = await chromium.launch();
  const open = async ([w, h], scale = 1) => {
    const p = await (await browser.newContext({ viewport: { width: w / scale, height: h / scale }, deviceScaleFactor: scale, locale: 'en-US' })).newPage();
    await p.route('https://sdk.crazygames.com/**', (r) => r.abort());
    // Bildschleife anhalten: gezeichnet wird nur auf Kommando. Zufall ist über __seed wiederholbar.
    await p.route('**/src/main.js', (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'src/main.js'), 'utf8').replaceAll('requestAnimationFrame(frame);', '') + `
      window.__t = { get engine() { return engine; }, get me() { return me; }, get bots() { return bots; }, get state() { return state; }, renderer, tick, build, start, Bot, store, preloadFlag };` }));
    await p.addInitScript(() => { let s = 1; window.__seed = (v) => { s = v; }; Math.random = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; });
    p.on('pageerror', (e) => console.log('FEHLER', e.message));
    await p.goto(`http://localhost:${server.address().port}/`); await p.waitForFunction(() => window.__t);
    return p;
  };

  if (what === 'covers') for (const [name, size] of Object.entries(COVERS)) {
    const p = await open(size), wide = size[0] > size[1];
    await p.addStyleTag({ content: `#lobby,#hud,#stick,.veil,#portrait{display:none!important} .cover{position:fixed;left:0;right:0;top:${name === 'portrait' ? 7 : 5}%;display:grid;justify-items:center;z-index:9}
      .cover .bunting{width:${wide ? 44 : 78}vw;margin-bottom:${wide ? -1.2 : -2}vw} .cover h1{font-size:${wide ? 15 : 20.5}vw;text-shadow:0 ${wide ? 0.8 : 1.3}vw 0 #0a1a33,0 0 3vw rgba(8,20,40,.55)}` });
    await p.evaluate(async (name) => {
      const { engine: e, renderer: R, preloadFlag } = __t, d = document.createElement('div'); d.className = 'cover'; d.innerHTML = document.querySelector('.title').innerHTML; document.body.append(d);
      // Einheiten = Spielfelder, Ursprung = Bildmitte. island: [x, y, Radius]; way: Stützpunkte der Spur, der letzte ist das Boot
      const S = { landscape: { view: 24, boats: [{ island: [-15, 5.5, 9.5], way: [[-9, 7], [-4.5, 9.4], [-1.3, 8.6], [1.1, 5.2]], angle: -0.7, color: '#f7b11d', flag: 'br', hat: 'viking', size: 1.75 },
          { island: [17, 6.5, 7.6], way: [[14, 9], [10.6, 10.4], [7.6, 9]], angle: 3.45, color: '#ff5a5f', flag: 'jp', hat: 'cowboy', line: 'candy', size: 1.25 }] },
        portrait: { view: 32, boats: [{ island: [-7, 3.2, 7.4], way: [[-3, 5], [1.5, 6.6], [4.4, 4.4], [5.2, 0.6]], angle: -1, color: '#f7b11d', flag: 'br', hat: 'viking', size: 1.75 },
          { island: [7, 13.5, 6.4], way: [[3, 13], [-1.5, 14], [-5, 12.4]], angle: 3.5, color: '#ff5a5f', flag: 'jp', hat: 'cowboy', line: 'candy', size: 1.35 }] },
        square: { view: 23, boats: [{ island: [-7.5, 5.4, 7.6], way: [[-3, 7], [1.4, 8.6], [4.4, 7.2], [5.6, 4.2]], angle: -0.95, color: '#f7b11d', flag: 'br', hat: 'viking', size: 1.75 }] } }[name];
      const g = R.g, scale = (R.ch * R.dpr) / S.view, ratio = innerWidth / innerHeight; R.cam.scale = scale / R.dpr;
      const spline = (pts) => { const o = []; for (let k = 0; k < pts.length - 1; k++) for (let t = 0; t <= 1; t += 0.04) { const P = (n) => pts[Math.max(0, Math.min(pts.length - 1, n))], [a, b, c, f] = [P(k - 1), P(k), P(k + 1), P(k + 2)], h = (m) => 0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - f[m]) * t * t + (3 * b[m] - a[m] - 3 * c[m] + f[m]) * t ** 3); o.push(h(0), h(1)); } return o; };
      for (const b of S.boats) await preloadFlag(b.flag);
      const paint = () => {
        g.setTransform(scale, 0, 0, scale, g.canvas.width / 2, g.canvas.height / 2); g.globalAlpha = 1; g.lineJoin = 'round';
        g.save(); g.translate(-30, -30); R.floor({ w: 60, h: 60 }); g.restore();
        const land = (b) => {
          const [x, y, r] = b.island, path = new Path2D(); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
          for (let a = 0; a < 6.284; a += 0.04) { const q = r * (1 + 0.05 * Math.sin(a * 3 + x) + 0.03 * Math.sin(a * 5 + y)), u = x + q * Math.cos(a), v = y + q * 0.86 * Math.sin(a); path.lineTo(u, v); x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); }
          path.closePath(); g.strokeStyle = '#cfeeff';
          for (const [w, al] of [[2.4, 0.18], [1.1, 0.8]]) { g.globalAlpha = al; g.lineWidth = w; g.save(); g.translate(0, 0.35); g.stroke(path); g.restore(); } g.globalAlpha = 1;
          const dark = { '#f7b11d': '#b67a12', '#ff5a5f': '#b83a42' }[b.color];
          g.save(); g.translate(0, 0.8); g.fillStyle = dark; g.fill(path); g.restore(); R.land({ color: b.color, flag: b.flag, pattern: 'flag' }, { path, x0, x1, y0, y1 });
        };
        for (const layer of ['trail', 'land', 'head']) for (const b of S.boats) {
          if (layer === 'land') { land(b); continue; }
          const [x, y] = b.way.at(-1), k = b.size, way = spline(b.way.map(([u, v]) => [(u - x) / k * 1.6, (v - y) / k * 1.6])), q = { ...b, name: '', bornAt: -9, ix: 0, iy: 0, path: way };
          if (layer === 'trail') { g.save(); g.translate(x, y); g.scale(k / 1.6, k / 1.6); R.trail(q); g.restore(); continue; }
          g.save(); g.translate(x, y); g.scale(k, k); R.cam.scale = scale * k / R.dpr; R.head({ time: 0 }, q, true); R.cam.scale = scale / R.dpr; g.restore();
        }
      };
      paint(); await new Promise((r) => setTimeout(r, 200)); paint();
    }, name);
    await p.screenshot({ path: path.join(out, `cover-${name}-${size.join('x')}.png`) }); await p.close();
  }
  else {
    const size = VIDEO[what], p = await open(size, 1.5);
    // Gute Runde suchen: viel Eroberung und Kills im gezeigten Ausschnitt, ohne selbst auszuscheiden
    const best = await p.evaluate(async (SECONDS) => {
      const run = (seed, n) => { __seed(seed); Object.assign(__t.store, { hinted: true, profile: { name: 'Captain', flag: 'br' } }); Object.assign(__t.store.settings, { mode: 'classic', color: '#f7b11d', pattern: 'flag', hat: 'viking', line: 'rainbow', fx: 'stars', bots: 10, level: 'normal' }); __t.build(false); __t.start(); __t.bots.push(new __t.Bot(__t.engine, __t.me, 'hard')); for (let i = 0; i < n; i++) __t.tick(); };
      window.__run = run; let best = null; const t0 = performance.now();
      for (let seed = 1; performance.now() - t0 < 14000; seed++) {
        run(seed, 0); const S = [];
        for (let s = 0; s < 60 && __t.state === 'play'; s++) { for (let i = 0; i < 60; i++) __t.tick(); S.push([__t.engine.share(__t.me), __t.me.kills]); }
        if (__t.state !== 'play') S.splice(-2);
        for (let a = 4; a + SECONDS < S.length; a++) { const [x, k] = S[a], [y, l] = S[a + SECONDS], v = (y - x) * 100 + (l - k) * 5 + (x < 0.03 ? -5 : 0); if (!best || v > best.v) best = { seed, a: a + 1, v, share: [x, y], kills: l - k }; }
      }
      return best;
    }, SECONDS);
    console.log(what, JSON.stringify(best));
    await p.evaluate(({ seed, a }) => { __run(seed, a * 60); const { engine: e, me, renderer: R } = __t; R.reset(); for (let i = 0; i < 120; i++) R.follow(e, me.x, me.y, e.share(me), 0.05, 1); }, best);
    const film = path.join(out, `video-${what}-${size.join('x')}.mp4`), cover = path.join(out, `cover-${what}-${COVERS[what].join('x')}.png`);
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-framerate', String(FPS), '-t', '1', '-i', cover, '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-filter_complex',
      `[0]scale=${size.join(':')},setsar=1,format=yuv420p[c];[1]scale=${size.join(':')}:in_range=full:out_range=tv,setsar=1,format=yuv420p[g];[c][g]xfade=transition=fade:duration=0.4:offset=0.5[v]`, '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '19', '-movflags', '+faststart', film], { stdio: ['pipe', 'inherit', 'inherit'] });
    for (let f = 0; f < FPS * SECONDS; f++) {
      const jpg = await p.evaluate(({ FPS }) => { const { engine: e, me, renderer: R } = __t; for (let i = 0; i < 60 / FPS; i++) __t.tick(); R.follow(e, me.x, me.y, e.share(me), 1 / FPS, 1); R.draw(e, me, 1, 1 / FPS); return R.g.canvas.toDataURL('image/jpeg', 0.93); }, { FPS });
      if (!ff.stdin.write(Buffer.from(jpg.slice(23), 'base64'))) await new Promise((r) => ff.stdin.once('drain', r));
    }
    ff.stdin.end(); await new Promise((r) => ff.on('close', r));
    console.log(film, (fs.statSync(film).size / 1e6).toFixed(1) + ' MB', execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height,codec_name:format=duration', '-of', 'csv=p=0', film]).toString().trim());
  }
  await browser.close(); process.exit();
});
