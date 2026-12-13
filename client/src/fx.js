// Gemeinsame, sich schnell ändernde Effekt-Werte für die 3D-Szene (bewusst außerhalb von React).

/** Kamerawackeln: bis zu diesem Zeitpunkt (performance.now) mit dieser Stärke. */
export const fx = {
  shakeUntil: 0,
  shakeAmp: 0,
  // Glut aus einem Höllenloch (eine feste Lichtquelle, die nur verschoben wird)
  hell: { x: 0, z: 0, strength: 0 },
};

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
