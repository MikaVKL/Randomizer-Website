// Poker im Browser: Kartenbilder, Texturen und Texte. Die Regeln selbst liegen in server/poker.js.
import * as THREE from 'three';
import { bestHand, HAND_NAMES } from '../../server/poker.js';

export const cardUrl = (code) => `/poker/${code ?? 'back'}.webp`;

const loader = new THREE.TextureLoader();
const textures = new Map();
/** Textur einer Karte ("As", "Td" …) oder der Rückseite (null). Wird nur einmal geladen. */
export function getPokerTexture(code) {
  const key = code ?? 'back';
  let tex = textures.get(key);
  if (!tex) {
    tex = loader.load(cardUrl(key));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    textures.set(key, tex);
  }
  return tex;
}

/** Alle Kartenbilder vorladen (damit beim Aufdecken nichts nachlädt). */
export function preloadPokerCards() {
  for (const r of '23456789TJQKA') for (const s of 'shdc') getPokerTexture(r + s);
  getPokerTexture(null);
}

const RANK_NAMES = {
  2: 'Zweien', 3: 'Dreien', 4: 'Vieren', 5: 'Fünfen', 6: 'Sechsen', 7: 'Siebenen', 8: 'Achten',
  9: 'Neunen', T: 'Zehnen', J: 'Buben', Q: 'Damen', K: 'Könige', A: 'Asse',
};

/** Was habe ich gerade? (eigene 2 Karten + Board) */
export function handLabel(hole, board = []) {
  if (!hole || hole.length < 2) return '';
  if (board.length < 3) {
    if (hole[0][0] === hole[1][0]) return `Ein Paar ${RANK_NAMES[hole[0][0]]}`;
    return HAND_NAMES[0];
  }
  return bestHand([...hole, ...board]).name;
}

/** Kategorie der besten Hand (0 = Höchste Karte … 9 = Royal Flush), ab dem Flop. */
export function handRank(hole, board = []) {
  if (!hole || hole.length < 2) return 0;
  if (board.length < 3) return hole[0][0] === hole[1][0] ? 1 : 0;
  return bestHand([...hole, ...board]).score[0];
}

export const ACTION_LABEL = {
  fold: 'passt',
  check: 'checkt',
  call: 'geht mit',
  raise: 'erhöht',
  allin: 'All-in!',
  smallBlind: 'Small Blind',
  bigBlind: 'Big Blind',
};

export const STREET_LABEL = { preflop: 'Vor dem Flop', flop: 'Flop', turn: 'Turn', river: 'River', showdown: 'Showdown' };

export const fmt = (n) => Number(n ?? 0).toLocaleString('de-DE');
