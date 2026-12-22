/** PLATTFORM CrazyGames (SDK v3). Fällt das SDK aus, läuft das Spiel ohne Portalfunktionen weiter. */
import { setMuted } from './audio.js';

const LIMIT = 5000;
const wait = (p, ms) => Promise.race([p, new Promise((_, bad) => setTimeout(() => bad(new Error('timeout')), ms))]);
/** SDK-Aufruf, der das Spiel nie anhalten darf (auch nicht als abgelehntes Promise). */
const quiet = (f) => { try { const r = f(); r?.catch?.(() => {}); return r; } catch { return undefined; } };

let local = null;
try { local = localStorage; } catch { /* gesperrt */ }

export let sdk = null;
try {
  await wait(window.CrazyGames.SDK.init(), LIMIT);
  if (window.CrazyGames.SDK.environment !== 'disabled') sdk = window.CrazyGames.SDK;
} catch { /* ohne SDK weiter */ }
quiet(() => sdk?.game.loadingStart());

let user = null, info = null;
if (sdk) {
  try { if (sdk.user.isUserAccountAvailable) user = await wait(sdk.user.getUser(), 2500); } catch { /* als Gast */ }
  info = quiet(() => sdk.user.systemInfo);
  const mute = () => setMuted('portal', !!sdk.game.settings?.muteAudio);
  quiet(mute); quiet(() => sdk.game.addSettingsChangeListener(mute));
}

const name = String(user?.username || '').replace(/[^\p{L}\p{M}\p{N} ._\-]/gu, '').slice(0, 14).trim();
const code = quiet(() => sdk?.game.getInviteParam('roomId'));
const mouse = info?.device?.type ? info.device.type === 'desktop' : matchMedia('(hover: hover) and (pointer: fine)').matches;
let on = false;

export const platform = {
  portal: true,
  storage: sdk?.data || local,
  defaults: { steer: mouse ? 'point' : 'stick' },
  guest: { name: name.length > 1 ? name : 'Player ' + (100 + ((Math.random() * 900) | 0)), flag: String(info?.countryCode || navigator.language.split('-')[1] || 'us').toLowerCase() },
  invited: typeof code === 'string' ? code : null,
  online: !quiet(() => sdk?.game.isOfflineMode),
  instantRoom: !!quiet(() => sdk?.game.isInstantMultiplayer),
  loaded() { quiet(() => sdk?.game.loadingStop()); },
  playing(v) { if (v === on) return; on = v; quiet(() => (v ? sdk?.game.gameplayStart() : sdk?.game.gameplayStop())); },
  celebrate() { quiet(() => sdk?.game.happytime()); },
  room(c, joinable = true) { quiet(() => (c ? sdk?.game.updateRoom({ roomId: c, isJoinable: joinable, inviteParams: { roomId: c } }) : sdk?.game.leftRoom())); },
  onJoin(f) { quiet(() => sdk?.game.addJoinRoomListener((p) => { if (p?.roomId) f(String(p.roomId)); })); },
  invite: async (c) => (await quiet(() => sdk?.game.inviteLink({ roomId: c }))) || c,
};
