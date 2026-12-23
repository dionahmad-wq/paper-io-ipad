/**
 * SHOP  –  Katalog, Münzen und Tagesgeschenk. Kennt kein DOM. Münzen gibt es nur fürs Spielen, nie für Geld.
 * Neue Artikel: hier eintragen und in renderer.js zeichnen (patternTile, HAT_ART, trail, bitShape).
 */
export const KINDS = [['pattern', 'Muster', 'solid'], ['hat', 'Hüte', ''], ['line', 'Spuren', ''], ['fx', 'Kill-Effekte', '']]; // [Art = Feld in settings, Name, Standard]
export const ITEMS = [
  ['pattern', 'bricks', 'Ziegel', 100], ['pattern', 'stars', 'Sterne', 150], ['pattern', 'hearts', 'Herzen', 150], ['pattern', 'camo', 'Tarnung', 250], ['pattern', 'gems', 'Diamant', 400], ['pattern', 'galaxy', 'Galaxie', 600],
  ['hat', 'cap', 'Kappe', 80], ['hat', 'party', 'Partyhut', 120], ['hat', 'cat', 'Katzenohren', 180], ['hat', 'top', 'Zylinder', 220], ['hat', 'phones', 'Kopfhörer', 260], ['hat', 'cowboy', 'Cowboyhut', 300], ['hat', 'viking', 'Wikinger', 380], ['hat', 'wizard', 'Zauberhut', 450], ['hat', 'halo', 'Heiligenschein', 700],
  ['line', 'dash', 'Straße', 100], ['line', 'pearls', 'Perlen', 160], ['line', 'candy', 'Zuckerstange', 240], ['line', 'neon', 'Neon', 350], ['line', 'rainbow', 'Regenbogen', 600],
  ['fx', 'stars', 'Sternenregen', 150], ['fx', 'hearts', 'Herzregen', 150], ['fx', 'coins', 'Goldregen', 400],
].map(([kind, id, name, price]) => ({ kind, id, name, price, key: `${kind}:${id}` }));

/** Hut für Admins: unverkäuflich, deshalb nicht im Katalog. */
export const ADMIN_HAT = 'admin';
export const isItem = (kind, id) => (kind === 'hat' && id === ADMIN_HAT) || ITEMS.some((i) => i.kind === kind && i.id === id);
export const fallback = (kind) => KINDS.find((k) => k[0] === kind)[2];

export const GIFT = 50, WIN_ARENA = 200, WIN_TIME = 50;
/** Münzen einer Runde: 1 je Prozent Fläche, 5 je Kill, 10 für die Krone, dazu Siegprämien. „Ruhig“ zählt nur die Fläche. */
export function reward({ peak, kills, crowned, bonus = 0 }, ranked) {
  const area = Math.floor(peak * 100 + 1e-6);
  return ranked ? area + kills * 5 + (crowned ? 10 : 0) + bonus : area;
}

const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
export const giftReady = (store) => store.giftDay !== today();
export function takeGift(store) { if (!giftReady(store)) return false; store.giftDay = today(); store.coins += GIFT; return true; }

export function buy(store, item) {
  if (store.owned.includes(item.key) || store.coins < item.price) return false;
  store.coins -= item.price; store.owned.push(item.key);
  return true;
}
