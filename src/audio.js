/** Kleine Web-Audio-Klänge ohne Dateien. iOS erlaubt Ton erst nach einer Berührung, daher unlock(). */
let ctx = null, out = null, on = true;
const muted = new Set(); // Gründe, aus denen es unabhängig von der Einstellung still ist (Werbung, Portal)

export const setSound = (v) => { on = v; };
export function setMuted(why, v) { muted[v ? 'add' : 'delete'](why); if (out) out.gain.value = muted.size ? 0 : 0.32; }
export function unlock() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!ctx) { ctx = new AC(); out = ctx.createGain(); out.gain.value = muted.size ? 0 : 0.32; out.connect(ctx.destination); }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}

function tone(f0, f1, len, { type = 'triangle', at = 0, vol = 0.5 } = {}) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.02);
}
function rustle(len, freq, vol = 0.5) { // Papierrascheln: gefiltertes Rauschen
  const n = (ctx.sampleRate * len) | 0, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = b; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8; g.gain.value = vol;
  s.connect(f).connect(g).connect(out); s.start();
}

const SOUNDS = {
  tap: () => tone(620, 760, 0.07, { vol: 0.22 }),
  start: () => [392, 523, 784].forEach((f, i) => tone(f, f * 1.01, 0.16, { at: i * 0.08, vol: 0.4 })),
  capture: (k) => { rustle(0.18, 2600, 0.35); tone(420 + 380 * k, 640 + 620 * k, 0.16 + 0.12 * k, { vol: 0.42 }); if (k > 0.45) tone(990, 1480, 0.26, { at: 0.08, vol: 0.3 }); },
  kill: () => { rustle(0.3, 1400, 0.7); tone(300, 900, 0.2, { type: 'square', vol: 0.16 }); tone(880, 1320, 0.18, { at: 0.1, vol: 0.34 }); },
  death: () => { rustle(0.5, 700, 0.9); tone(420, 70, 0.55, { type: 'sawtooth', vol: 0.24 }); },
  crown: () => [659, 831, 988, 1319].forEach((f, i) => tone(f, f, 0.2, { at: i * 0.07, vol: 0.3 })),
  coin: () => { tone(988, 992, 0.08, { type: 'square', vol: 0.14 }); tone(1319, 1325, 0.24, { type: 'square', at: 0.08, vol: 0.14 }); },
  tick: () => tone(880, 860, 0.06, { type: 'square', vol: 0.12 }),
  win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f, 0.34, { at: i * 0.1, vol: 0.34 })),
};
export function play(name, arg = 0) { if (on && !muted.size && ctx && ctx.state === 'running') SOUNDS[name](arg); }
