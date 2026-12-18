// Gesten: Winken, Zeigen, Daumen hoch … Der Server verteilt sie, jede Figur spielt sie ab.
import { socket } from './socket.js';
import { sfx, at3d } from './sound.js';
import { fx, seatSound, shake } from './fx.js';
import { getPlayerId } from './identity.js';

export const EMOTES = [
  { type: 'wave', icon: '👋', label: 'Winken', ms: 2000 },
  { type: 'point', icon: '👉', label: 'Zeigen (in Blickrichtung)', ms: 2200 },
  { type: 'thumbs', icon: '👍', label: 'Daumen hoch', ms: 1800 },
  { type: 'facepalm', icon: '🤦', label: 'Facepalm', ms: 2200 },
  { type: 'shrug', icon: '🤷', label: 'Schulterzucken', ms: 1700 },
  { type: 'slam', icon: '👊', label: 'Auf den Tisch hauen', ms: 1500 },
  { type: 'clap', icon: '👏', label: 'Klatschen', ms: 2000 },
];
export const EMOTE_BY_TYPE = Object.fromEntries(EMOTES.map((e) => [e.type, e]));
/** Wann die Faust bei "slam" auf den Tisch trifft (Sekunden) */
export const SLAM_HIT = 0.45;
/** Klatscher-Zeitpunkte (Sekunden) */
export const CLAP_TIMES = [0.35, 0.65, 0.95, 1.25, 1.55];

/** Laufende Gesten: Spieler-ID -> { type, yaw, at } (at = performance.now()) */
export const emotes = new Map();

/** Läuft für diese Person gerade eine Geste? Gibt { type, yaw, t (Sekunden), dur } oder null. */
export function activeEmote(id, now = performance.now()) {
  const e = emotes.get(id);
  if (!e) return null;
  const dur = EMOTE_BY_TYPE[e.type].ms / 1000;
  const t = (now - e.at) / 1000;
  if (t > dur) return null;
  return { ...e, t, dur };
}

let lastSent = 0;
export function sendEmote(type) {
  const now = performance.now();
  if (!EMOTE_BY_TYPE[type] || now - lastSent < 750 || !socket.connected) return;
  lastSent = now;
  socket.emit('emote', { type, yaw: Math.round((fx.myYaw ?? 0) * 100) / 100 });
}

socket.on('emote', ({ id, type, yaw }) => {
  if (!EMOTE_BY_TYPE[type]) return;
  emotes.set(id, { type, yaw: yaw ?? 0, at: performance.now() });
  const pos = seatSound(id);
  const mine = id === getPlayerId();
  if (type === 'slam') {
    setTimeout(() => {
      at3d(pos, () => sfx.tableHit());
      shake(mine ? 0.035 : 0.012, 260);
    }, SLAM_HIT * 1000);
  } else if (type === 'clap') {
    at3d(pos, () => CLAP_TIMES.forEach((t) => sfx.clap(t)));
  } else if (type === 'facepalm') {
    setTimeout(() => at3d(pos, () => sfx.sigh()), 500);
  }
});

const emoteListeners = new Set();
/** fn(id, type) bei jeder neuen Geste */
export function onEmote(fn) {
  emoteListeners.add(fn);
  return () => emoteListeners.delete(fn);
}
socket.on('emote', ({ id, type }) => {
  if (EMOTE_BY_TYPE[type]) emoteListeners.forEach((fn) => fn(id, type));
});
