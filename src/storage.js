/** Lokale Persistenz. Privates Surfen kann localStorage sperren; das Spiel läuft dann ohne Speichern weiter. */
import { platform } from './platform.js';

export const VERSION = 17; // zusammen mit CACHE in sw.js erhöhen
const KEY = 'paper-io-ipad:v1'; // alter Projektname: nicht ändern, sonst verlieren alle ihren Spielstand
const DEFAULTS = {
  profile: null, // { name, flag }
  settings: { mode: 'classic', level: 'normal', bots: 8, netFill: true, netBots: 7, color: '#3a7bf0', pattern: 'solid', hat: '', line: '', fx: '', steer: 'stick', sens: 'normal', sound: true, map: true, islands: true, ...platform.defaults },
  best: { share: 0, kills: 0, crowns: 0, seconds: 0, games: 0 },
  hinted: false,
  coins: 100, // Startguthaben
};

const load = () => { try { return JSON.parse(platform.storage.getItem(KEY)) || {}; } catch { return {}; } };
const raw = load();
/** Macht aus gespeicherten Rohdaten (Gerät oder Konto) einen vollständigen Spielstand. */
export const hydrate = (raw) => ({
  profile: raw.profile && typeof raw.profile.name === 'string' ? { name: raw.profile.name, flag: raw.profile.flag } : DEFAULTS.profile,
  settings: { ...DEFAULTS.settings, ...raw.settings },
  best: { ...DEFAULTS.best, ...raw.best },
  hinted: !!raw.hinted,
  coins: Number.isFinite(raw.coins) ? Math.max(0, Math.floor(raw.coins)) : DEFAULTS.coins,
  owned: Array.isArray(raw.owned) ? raw.owned.filter((k) => typeof k === 'string') : [],
  giftDay: typeof raw.giftDay === 'string' ? raw.giftDay : '',
});
export const store = { ...hydrate(raw), account: raw.account && typeof raw.account.id === 'string' ? raw.account : null }; // account: { id, saved, at }
/** Alles, was ins Konto gehört, als kompakter Text in fester Reihenfolge. */
export const exportSave = () => { const { account, ...rest } = store; return JSON.stringify(rest); };
/** Zufällige Gerätekennung: Damit kann ein Host jemanden für seinen Raum aussperren. Sie geht nur an Hosts, deren Raum man betritt. */
export function deviceId() {
  const k = 'wimpelo:device';
  try { let v = platform.storage.getItem(k); if (!v) platform.storage.setItem(k, v = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')); return v; } catch { return ''; }
}
export function save() { try { platform.storage.setItem(KEY, JSON.stringify(store)); } catch { /* Speichern nicht möglich */ } }
export function clear() { try { platform.storage.removeItem(KEY); } catch { /* nichts gespeichert */ } }
