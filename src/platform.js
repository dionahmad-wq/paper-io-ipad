/**
 * PLATTFORM  –  alles, was davon abhängt, wo das Spiel läuft. Diese Fassung gilt für die eigene Webseite.
 * tools/build-crazygames.mjs ersetzt sie (und ads.js) durch tools/crazygames/platform.js bzw. ads.js.
 */
let local = null;
try { local = localStorage; } catch { /* gesperrt: das Spiel läuft ohne Speichern weiter */ }

export const platform = {
  portal: false, // true: Konto, Update-Knopf und Service Worker übernimmt das Portal
  storage: local,
  defaults: {}, // abweichende Voreinstellungen
  guest: null, // { name, flag } für Neulinge, die ohne Dialog losspielen sollen
  invited: new URLSearchParams(location.search).get('raum'), // Raumcode aus dem Einladungslink
  online: true, // false: Mehrspieler ausblenden
  instantRoom: false,
  loaded() {}, // Lobby ist bedienbar
  playing() {}, // (true|false) aktives Spielen beginnt oder endet
  celebrate() {},
  room() {}, // (Code|null, beitretbar) aktueller Raum
  onJoin() {}, // (f) meldet f(Code), wenn das Portal in einen Raum schickt
  invite: (code) => `${location.origin}${location.pathname}?raum=${code}`,
};
