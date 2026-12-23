/**
 * ADMIN  –  Freischalten des Admin-Bereichs per Passkey (Face ID, Touch ID, Gerätecode). Kennt kein DOM.
 *
 * Hier steht nur der ÖFFENTLICHE Schlüssel, der private verlässt das Gerät (bzw. den iCloud-Schlüsselbund) nie.
 * Einrichten: Einstellungen öffnen, fünfmal auf die Versionsnummer tippen, Schlüssel anlegen, Code hier eintragen.
 * Grenzen: Ohne Server wirkt der Bereich nur auf dem eigenen Gerät. Wer den Code des Spiels auf seinem Gerät
 * verändert, kann die Prüfung dort umgehen, kommt damit aber an keinen fremden Spielstand.
 */
import { platform } from './platform.js';

/** Codes „Kennung.Schlüssel“ (base64url), wie sie der Einrichtungsdialog anzeigt. */
export const KEYS = [];

const PENDING = 'wimpelo:admin-code';
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
const toText = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const toBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export const available = () => isSecureContext && !!window.PublicKeyCredential && !!crypto.subtle;
/** Auf diesem Gerät angelegter, noch nicht eingetragener Schlüssel. */
export const pending = () => { try { return platform.storage.getItem(PENDING) || ''; } catch { return ''; } };
/** Der Admin-Passkey enthält keinen Spielstand und darf nicht zum Anmelden im Konto dienen. */
export const isAdminId = (id) => [...KEYS, pending()].some((k) => k.split('.')[0] === id);

export async function create() {
  const c = await navigator.credentials.create({ publicKey: {
    challenge: random(32), rp: { name: 'Wimpelo' }, user: { id: random(16), name: 'Wimpelo Admin', displayName: 'Wimpelo Admin' }, timeout: 120000,
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }], authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' } } });
  const code = `${toText(c.rawId)}.${toText(c.response.getPublicKey())}`;
  try { platform.storage.setItem(PENDING, code); } catch { /* der Code steht trotzdem im Dialog */ }
  return code;
}

/** WebAuthn liefert die Signatur als DER, WebCrypto erwartet r und s mit je 32 Bytes. */
function rawSignature(der) {
  const out = new Uint8Array(64); let at = 2;
  for (const end of [32, 64]) { const len = der[at + 1], n = der.slice(at + 2, at + 2 + len), v = n.length > 32 ? n.slice(n.length - 32) : n; out.set(v, end - v.length); at += 2 + len; }
  return out;
}

/** true nur, wenn ein eingetragener Schlüssel genau diese Anfrage nach Face ID, Touch ID oder Gerätecode unterschrieben hat. */
export async function unlock() {
  const challenge = random(32), c = await navigator.credentials.get({ publicKey: { challenge, userVerification: 'required', timeout: 120000, allowCredentials: KEYS.map((k) => ({ type: 'public-key', id: toBytes(k.split('.')[0]) })) } });
  const key = KEYS.find((k) => k.split('.')[0] === toText(c.rawId));
  if (!key) return false;
  const sha = async (b) => new Uint8Array(await crypto.subtle.digest('SHA-256', b)), auth = new Uint8Array(c.response.authenticatorData), client = new Uint8Array(c.response.clientDataJSON), info = JSON.parse(new TextDecoder().decode(client));
  if (info.type !== 'webauthn.get' || info.challenge !== toText(challenge) || info.origin !== location.origin) return false;
  if (toText(auth.slice(0, 32)) !== toText(await sha(new TextEncoder().encode(location.hostname))) || (auth[32] & 5) !== 5) return false; // Berührung und Prüfung der Person
  const signed = new Uint8Array(auth.length + 32); signed.set(auth); signed.set(await sha(client), auth.length);
  const pub = await crypto.subtle.importKey('spki', toBytes(key.split('.')[1]), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, rawSignature(new Uint8Array(c.response.signature)), signed);
}
