import { socket } from './socket.js';
import { at3d, sfx } from './sound.js';
import { getPlayerId as myId } from './identity.js';
// Gemeinsame, sich schnell ändernde Effekt-Werte für die 3D-Szene (bewusst außerhalb von React).

/** Kamerawackeln: bis zu diesem Zeitpunkt (performance.now) mit dieser Stärke. */
export const fx = {
  // Maus über einem anklickbaren Objekt (z. B. Spielautomat): Blick hält an
  lookHold: 0,
  // Letzte Aktion an der Bar: { type: 'serve' | 'bonk', id, at }
  barEvent: null,
  shakeUntil: 0,
  shakeAmp: 0,
  // Glut aus einem Höllenloch (eine feste Lichtquelle, die nur verschoben wird)
  hell: { x: 0, z: 0, strength: 0 },
  // Blitz-Aufhellung bis zu diesem Zeitpunkt
  flashUntil: 0,
  // Raumlicht 0..1 (Spotlight dimmt es)
  light: 1,
};

/** Wo im Raum sitzt diese Person? (für räumlichen Klang; null = man selbst oder unbekannt) */
export function seatSound(id) {
  if (id == null || id === myId()) return null;
  const a = fx.seatAngles?.get(id);
  return a == null ? null : [Math.sin(a) * 2.6, 1.15, Math.cos(a) * 2.6];
}

export function shake(amp, ms) {
  const now = performance.now();
  fx.shakeAmp = now < fx.shakeUntil ? Math.max(fx.shakeAmp, amp) : amp;
  fx.shakeUntil = Math.max(fx.shakeUntil, now + ms);
}

// ---------------------------------------------------------------------------
// Kick "in die Hölle": Ablauf in Sekunden seit dem Kick
// ---------------------------------------------------------------------------
export const KICK_SECONDS = 4;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Wie weit ist das Loch offen (0..1)? Erst aufreißen, am Ende wieder schließen. */
export function holeOpen(t) {
  return smooth(0.15, 0.75, t) * (1 - smooth(3.1, 3.7, t));
}

/** Wie tief ist die Figur samt Stuhl gesunken (Meter)? Erst festkrallen, dann Absturz. */
export function sinkDepth(t) {
  const s = t - 0.6;
  if (s <= 0) return 0;
  if (s < 0.9) return 0.25 * smooth(0, 0.9, s);
  return 0.25 + 4.5 * (s - 0.9) ** 2;
}

/** Hände krallen sich an der Tischkante fest (1) oder greifen nach oben ins Leere (0). */
export function gripAmount(t) {
  return smooth(0.55, 0.8, t) * (1 - smooth(1.45, 1.7, t));
}

// ---------------------------------------------------------------------------
// Einmalige Effekte vom Server (Blitz, Rauch, Trinken): Zeitpunkt pro Spieler
// ---------------------------------------------------------------------------

/** Ablauf an der Bar (Sekunden ab Bestellung). Der Server stellt das Glas nach 2,4 s hin. */
export const BAR_TIMING = { serveFly: 1.05, serveLand: 2.25, bonkThrow: 0.75, bonkHit: 1.3 };

const fxTimes = new Map(); // `${type}:${id}` -> performance.now()

/** Wann lief dieser Effekt für diese Person zuletzt (oder -Infinity)? */
export function fxTime(type, id) {
  return fxTimes.get(`${type}:${id}`) ?? -Infinity;
}

socket.on('fx', (event) => triggerFx(event.type, event.ids));

/** Effekt abspielen (vom Server, oder im Testbereich direkt). */
export function triggerFx(type, ids) {
  const now = performance.now();
  for (const id of ids ?? []) fxTimes.set(`${type}:${id}`, now);
  if (type === 'smite') {
    fx.flashUntil = now + 450;
    shake(0.03, 700);
    sfx.thunder();
  } else if (type === 'poof') {
    sfx.poof();
  } else if (type === 'drink') {
    setTimeout(() => sfx.gulp(), 450);
  } else if (type === 'deer') {
    // Zeitplan wie in scene/Deer.jsx (DEER)
    for (const id of ids ?? []) {
      const pos = seatSound(id);
      const play = (sec, fn) => setTimeout(() => at3d(pos, fn), sec * 1000);
      play(0, () => sfx.poof());
      play(1.15, () => sfx.snort());
      play(1.65, () => sfx.snort());
      for (let t = 2.1; t < 2.75; t += 0.1) play(t, () => sfx.hoof(0.45));
      play(2.75, () => sfx.deerHit());
      setTimeout(() => shake(id === myId() ? 0.09 : 0.02, id === myId() ? 900 : 400), 2750);
      play(3.35, () => sfx.bleat());
      for (let t = 4.6; t < 6; t += 0.13) play(t, () => sfx.hoof(0.25));
      play(6, () => sfx.poof());
    }
  } else if (type === 'serve' || type === 'bonk') {
    // Barkeeper: Zeitplan der Animation steht in BAR_TIMING
    fx.barEvent = { type, id: ids?.[0], at: now };
    if (type === 'serve') {
      sfx.pour();
      setTimeout(() => sfx.whoosh(), BAR_TIMING.serveFly * 1000);
      setTimeout(() => sfx.clink(), BAR_TIMING.serveLand * 1000);
    } else {
      setTimeout(() => sfx.whoosh(), BAR_TIMING.bonkThrow * 1000);
      setTimeout(() => {
        sfx.bonk();
        if (ids?.[0] === myId()) shake(0.05, 600);
      }, BAR_TIMING.bonkHit * 1000);
    }
  }
}

/** Restzeit (ms) aus dem Raumzustand in einen lokalen Endzeitpunkt umrechnen. */
export function untilFromMs(ms) {
  return ms > 0 ? performance.now() + ms : 0;
}

/** Rausch-Stufe (1 bis 5) in eine Stärke umrechnen: Stufe 1 = leicht, jede weitere etwas stärker. */
export function drunkStrength(level) {
  return level > 0 ? 1 + (Math.min(level, 5) - 1) * 0.4 : 0;
}

// Abstimmung: so lange wird nach dem Auszählen gezittert, bevor aufgelöst wird
export const VOTE_SUSPENSE_MS = 2600;
