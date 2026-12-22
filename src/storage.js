/** Lokale Persistenz. Privates Surfen kann localStorage sperren; das Spiel läuft dann ohne Speichern weiter. */
export const VERSION = 7; // zusammen mit CACHE in sw.js erhöhen
const KEY = 'paper-io-ipad:v1';
const DEFAULTS = {
  profile: null, // { name, flag }
  settings: { mode: 'classic', level: 'normal', bots: 8, color: '#3a7bf0', pattern: 'solid', steer: 'stick', sens: 'normal', sound: true, map: true, islands: true },
  best: { share: 0, kills: 0, crowns: 0, seconds: 0, games: 0 },
  hinted: false,
};

const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const raw = load();
export const store = {
  profile: raw.profile && typeof raw.profile.name === 'string' ? raw.profile : DEFAULTS.profile,
  settings: { ...DEFAULTS.settings, ...raw.settings },
  best: { ...DEFAULTS.best, ...raw.best },
  hinted: !!raw.hinted,
};
export function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* Speichern nicht möglich */ } }
