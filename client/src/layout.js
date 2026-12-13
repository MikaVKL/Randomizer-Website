// Gemeinsame Maße und Zeiten für Szene und HUD.
export const TABLE_RADIUS = 2.2;
export const TABLE_BACK = 0.6; // gerade Kante auf Dealer-Seite (Richtung -z)
export const TABLE_TOP = 0.92;
export const SEAT_RADIUS = 3.0;
export const CARD_SPOT_RADIUS = 1.6;
export const CARD_W = 0.22;
export const CARD_H = 0.31;
export const SHOE_POS = [0.75, TABLE_TOP + 0.08, -0.3];

export const DEAL_INTERVAL = 0.55; // Sekunden zwischen zwei Karten
export const DEAL_FLIGHT = 0.6; // Flugzeit einer Karte
export const DEAL_LEAD_IN = 0.6; // Dealer "greift" zuerst in den Schlitten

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
