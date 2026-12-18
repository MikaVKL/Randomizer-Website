// Poker-Ereignisse vom Server: Geräusche, Ticker oben rechts, All-in-Animationen.
import { socket } from './socket.js';
import { sfx, at3d } from './sound.js';
import { fx, seatSound } from './fx.js';

const listeners = new Set();
let feed = []; // { key, text, kind, at }
const FEED_MAX = 5;
export const FEED_MS = 7000;

/** Letzte All-in-Schübe: id -> { at, flick, amount } (für Arme und Chips in der Szene) */
export const allIns = new Map();

const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const RANK = { T: '10', J: 'B', Q: 'D', K: 'K', A: 'A' };
export const cardText = (c) => `${RANK[c[0]] ?? c[0]}${SUIT[c[1]]}`;
const fmt = (n) => Number(n ?? 0).toLocaleString('de-DE');

function push(text, kind) {
  const now = performance.now();
  feed = [...feed.filter((e) => now - e.at < FEED_MS), { key: now + Math.random(), text, kind, at: now }].slice(-FEED_MAX);
  listeners.forEach((fn) => fn(feed));
}

export function onFeed(fn) {
  listeners.add(fn);
  fn(feed);
  return () => listeners.delete(fn);
}


socket.on('poker:event', (e) => {
  const who = e.name;
  // Aktionen klingen von dem Platz, an dem sie passieren
  const here = (play) => at3d(seatSound(e.id), play);
  switch (e.type) {
    case 'check':
      here(() => sfx.knock());
      push(`${who} checkt${e.auto ? ' (Zeit um)' : ''}`, 'check');
      break;
    case 'call':
      here(() => sfx.chips());
      push(`${who} geht mit (${fmt(e.amount)})`, 'call');
      break;
    case 'raise':
      here(() => sfx.register());
      push(e.to === e.raisedBy ? `${who} setzt ${fmt(e.to)}` : `${who} erhöht um ${fmt(e.raisedBy)} auf ${fmt(e.to)}`, 'raise');
      break;
    case 'allin':
      sfx.allIn();
      fx.flashUntil = performance.now() + 120;
      allIns.set(e.id, { at: performance.now(), flick: e.flick, amount: e.amount });
      if (e.flick) setTimeout(() => here(() => sfx.flick()), 1550);
      push(`${who} geht ALL-IN! (${fmt(e.to)})`, 'allin');
      break;
    case 'fold':
      here(() => sfx.fold());
      push(`${who} passt${e.auto ? ' (Zeit um)' : ''}`, 'fold');
      break;
    case 'board':
      push(`${e.cards.length === 3 ? 'Flop' : e.cards.length === 1 ? 'Karte' : 'Board'}: ${e.cards.map(cardText).join(' ')}`, 'board');
      break;
    case 'win': {
      push(
        `${e.names.join(' & ')} ${e.names.length > 1 ? 'teilen sich' : 'gewinnt'} ${fmt(e.amount)}${e.hand ? ` mit ${e.hand}` : ''}`,
        'win',
      );
      break;
    }
    default:
  }
});
