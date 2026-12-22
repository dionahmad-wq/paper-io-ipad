/**
 * WERBUNG MIT BELOHNUNG  –  einzige Stelle, an der Werbung gezeigt wird.
 *
 * Zurzeit läuft Eigenwerbung für den Shop, ohne fremde Skripte, Tracking oder Einnahmen. Für echte Werbung wird nur
 * `rewardedAd` ersetzt: Sie muss `true` liefern, wenn bis zum Ende geschaut wurde, sonst `false`.
 */
import { ITEMS } from './shop.js';
import { store } from './storage.js';
import { preview } from './renderer.js';

const $ = (id) => document.getElementById(id), SECONDS = 5;

export const revivePrice = 0; // zusätzlich zum Ansehen

export function rewardedAd() {
  const list = ITEMS.filter((i) => !store.owned.includes(i.key)), item = (list.length ? list : ITEMS)[(Math.random() * (list.length || ITEMS.length)) | 0];
  $('adName').textContent = item.name;
  $('adText').textContent = store.owned.includes(item.key) ? 'Gehört schon dir. Zeig es allen!' : `Für ${item.price} Münzen im Shop.`;
  preview($('adPicture'), { ...store.settings, flag: store.profile?.flag || 'de', [item.kind]: item.id });
  $('dlgAd').hidden = false;
  return new Promise((done) => {
    let left = SECONDS;
    const show = () => { $('adGo').disabled = left > 0; $('adGo').textContent = left > 0 ? `Weiterspielen in ${left}` : 'Weiterspielen'; $('adSkip').hidden = left <= 0; };
    const timer = setInterval(() => { if (!document.hidden && left > 0) { left--; show(); } }, 1000);
    const end = (ok) => { clearInterval(timer); $('dlgAd').hidden = true; done(ok); };
    $('adGo').onclick = () => end(true); $('adSkip').onclick = () => end(false);
    show();
  });
}
