// Gemeinsame Maße und Zeiten für Szene und HUD.
export const TABLE_RADIUS = 2.2;
export const TABLE_BACK = 0.6; // gerade Kante auf Dealer-Seite (Richtung -z)
export const TABLE_TOP = 0.92;
export const SEAT_RADIUS = 3.0;
export const CARD_SPOT_RADIUS = 1.6;
export const CARD_H = 0.31;
export const CARD_W = CARD_H * (691 / 1024); // Seitenverhältnis der Rückseiten-Grafik

export const DEAL_INTERVAL = 0.32; // Sekunden zwischen zwei Karten (Tempo des Wischens)
export const DEAL_FLIGHT = 0.55; // Rutschzeit einer Karte über den Tisch
export const DEAL_LEAD_IN = 0.9; // Dealer hebt zuerst das Deck an

// Dealer-Figur: Schulter des Austeil-Arms und Armlänge bis zur Hand
export const DEALER_Z = -0.95;
export const DEAL_SHOULDER = [0.19, 1.22, DEALER_Z];
export const ARM_LENGTH = 0.38;
export const HAND_HEIGHT = TABLE_TOP + 0.12; // Höhe der Hand beim Wischen
/** Arm-Neigung (rotation.x), damit die Hand beim Wischen knapp über dem Tisch ist. */
export const SWIPE_PITCH = -(Math.PI / 2 - Math.asin((DEAL_SHOULDER[1] - HAND_HEIGHT) / ARM_LENGTH));
const SWIPE_REACH = Math.sqrt(ARM_LENGTH ** 2 - (DEAL_SHOULDER[1] - HAND_HEIGHT) ** 2);

/** Richtung (yaw), in die der Arm zeigt, um eine Karte zu diesem Sitzwinkel zu schicken. */
export function dealYaw(seatAngle) {
  const [tx, , tz] = polar(seatAngle, CARD_SPOT_RADIUS);
  return Math.atan2(tx - DEAL_SHOULDER[0], tz - DEAL_SHOULDER[2]);
}

/** Position der Hand (und damit des Decks) beim Wischen in Richtung yaw. */
export function handPosition(yaw) {
  return [
    DEAL_SHOULDER[0] + Math.sin(yaw) * SWIPE_REACH,
    HAND_HEIGHT,
    DEAL_SHOULDER[2] + Math.cos(yaw) * SWIPE_REACH,
  ];
}

export function cardLandTime(index) {
  return DEAL_LEAD_IN + index * DEAL_INTERVAL + DEAL_FLIGHT;
}

/** Winkel je Sitzplatz; 0 = vorne (+z), positive Winkel nach rechts (+x). */
export function seatAngles(count) {
  if (count <= 1) return [0];
  const deg = Math.min(170, Math.max(100, (count - 1) * 25));
  const spread = (deg * Math.PI) / 180;
  return Array.from({ length: count }, (_, i) => -spread / 2 + (i * spread) / (count - 1));
}

export function polar(angle, radius, y = 0) {
  return [Math.sin(angle) * radius, y, Math.cos(angle) * radius];
}

export function hueFromString(text) {
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  return hash % 360;
}

// Blickrichtung am Platz: Grundneigung und Grenzen (geteilt von Kamera und Mitspieler-Köpfen)
export const LOOK_BASE_PITCH = -0.32;
export const LOOK_MAX_YAW = (105 * Math.PI) / 180;
export const LOOK_MIN_PITCH = -1.0 - LOOK_BASE_PITCH; // relativ zur Grundneigung
export const LOOK_MAX_PITCH = 0.55 - LOOK_BASE_PITCH;
