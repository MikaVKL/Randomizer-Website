// Gemeinsame Zeitbasis für eine Glücksrad-Drehung: Wer sie zuerst sieht, merkt sich die lokale
// Startzeit (Server schickt das Alter mit). Rad, Dealer und HUD nutzen denselben Wert.
const starts = new Map();

export const SPIN_PUSH = 0.45; // Sekunden, bis die Hand des Dealers das Rad anschubst

export function spinStart(spin) {
  if (!spin) return null;
  let start = starts.get(`${spin.id}:${spin.at}`);
  if (start == null) {
    start = performance.now() - (spin.age ?? 0);
    starts.set(`${spin.id}:${spin.at}`, start);
  }
  return start;
}

/** Sekunden seit Beginn der Drehung (oder null). */
export function spinElapsed(spin) {
  const start = spinStart(spin);
  return start == null ? null : (performance.now() - start) / 1000;
}
