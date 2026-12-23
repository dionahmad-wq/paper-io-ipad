/**
 * KONTO  –  Anmeldung per Passkey (Face ID, Touch ID, Gerätecode), ganz ohne Server, E-Mail und Passwort.
 *
 * Der Spielstand liegt im Passkey selbst (WebAuthn-Erweiterung „largeBlob“). Auf Apple-Geräten synchronisiert
 * ihn der iCloud-Schlüsselbund. Jedes Lesen und Schreiben muss bestätigt werden, automatisch sichern geht daher nicht.
 */
import { isAdminId } from './admin.js';
import { clear, exportSave, hydrate, save, store } from './storage.js';

const random = (n) => crypto.getRandomValues(new Uint8Array(n));
const toText = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const toBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export const available = () => isSecureContext && !!window.PublicKeyCredential && !!navigator.credentials;
/** Gibt es Fortschritt, der noch nicht im Konto liegt? */
export const dirty = () => !!store.account && store.account.saved !== exportSave();

class AccountError extends Error {}
const UNSUPPORTED = 'Dieses Gerät kann im Passkey keinen Spielstand speichern. Auf iPhone und iPad braucht es dafür iOS 17 oder neuer und den iCloud-Schlüsselbund.';
export function errorText(e) {
  if (e instanceof AccountError) return e.message;
  if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') return 'Abgebrochen. Es wurde nichts geändert.';
  if (e?.name === 'NotSupportedError' || e?.name === 'ConstraintError') return UNSUPPORTED;
  return 'Das hat nicht geklappt. Bitte versuche es noch einmal.';
}

const ask = (extension, id) => navigator.credentials.get({ publicKey: {
  challenge: random(32), userVerification: 'required', timeout: 120000,
  allowCredentials: id ? [{ type: 'public-key', id: toBytes(id) }] : [], extensions: { largeBlob: extension } } });

function link(id, saved, at) { store.account = { id, saved, at }; save(); }

/** Legt den Passkey an. Danach muss einmal gesichert werden (zweite Bestätigung). */
export async function create() {
  const name = store.profile?.name || 'Spieler';
  const c = await navigator.credentials.create({ publicKey: {
    challenge: random(32), rp: { name: 'Wimpelo' }, user: { id: random(16), name, displayName: name }, timeout: 120000,
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
    extensions: { largeBlob: { support: 'required' } } } });
  if (!c.getClientExtensionResults().largeBlob?.supported) throw new AccountError(UNSUPPORTED);
  link(toText(c.rawId), '', 0);
}

export async function upload() {
  const data = exportSave(), c = await ask({ write: new TextEncoder().encode(data) }, store.account.id);
  if (!c.getClientExtensionResults().largeBlob?.written) throw new AccountError('Der Spielstand konnte nicht gesichert werden. Auf diesem Gerät ist er weiter da.');
  link(store.account.id, data, Date.now());
}

async function read(id) {
  const c = await ask({ read: true }, id);
  if (isAdminId(toText(c.rawId))) throw new AccountError('Das ist dein Admin-Schlüssel, darin liegt kein Spielstand. Wähle den anderen Passkey.');
  const blob = c.getClientExtensionResults().largeBlob?.blob;
  let data = null;
  if (blob?.byteLength) try { data = JSON.parse(new TextDecoder().decode(blob)); } catch { /* unlesbar = wie leer */ }
  return { id: toText(c.rawId), data: data && typeof data === 'object' ? data : null };
}

/** Anmelden. Hat das Gerät schon eigenen Fortschritt ohne Konto, geht davon nichts verloren. */
export async function login() {
  const { id, data } = await read();
  if (!data) {
    if (!store.profile) throw new AccountError('In diesem Konto liegt noch kein Spielstand. Sichere ihn zuerst auf dem anderen Gerät.');
    link(id, '', 0); return;
  }
  const mine = store.profile ? { best: { ...store.best }, coins: store.coins, owned: [...store.owned], giftDay: store.giftDay } : null;
  Object.assign(store, hydrate(data));
  const loaded = exportSave();
  if (mine) {
    for (const k of Object.keys(store.best)) store.best[k] = Math.max(store.best[k], mine.best[k] || 0);
    store.coins = Math.max(store.coins, mine.coins); store.owned = [...new Set([...store.owned, ...mine.owned])]; store.giftDay = mine.giftDay || store.giftDay;
  }
  link(id, loaded, Date.now());
}

/** Ersetzt den Stand auf diesem Gerät durch den aus dem Konto (nach dem Spielen auf einem anderen Gerät). */
export async function download() {
  const { id, data } = await read(store.account.id);
  if (!data) throw new AccountError('In deinem Konto liegt noch kein Spielstand.');
  Object.assign(store, hydrate(data)); link(id, exportSave(), Date.now());
}

/** Erst sichern, dann das Gerät leeren, damit sich jemand anderes anmelden kann. */
export async function logout() { if (dirty()) await upload(); clear(); }
