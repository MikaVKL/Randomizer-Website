// Geräusche, komplett im Browser erzeugt (Web Audio, keine Audiodateien).
// Der Browser erlaubt Ton erst nach der ersten Benutzeraktion; bis dahin bleibt es still.

const VOLUME_KEY = 'impostorTable.volume';
let ctx = null;
let master = null;
let noiseBuffer = null;
let volume = Number(localStorage.getItem(VOLUME_KEY) ?? 0.6);
const listeners = new Set();

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = volume;
  master.connect(ctx.destination);
  noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  startAmbience();
  return ctx;
}

// Erste Interaktion schaltet den Ton frei
for (const type of ['pointerdown', 'keydown']) {
  window.addEventListener(
    type,
    () => {
      ensure();
      if (ctx?.state === 'suspended') ctx.resume();
    },
    { capture: true },
  );
}

export function getVolume() {
  return volume;
}
export function setVolume(v) {
  volume = Math.min(1, Math.max(0, v));
  localStorage.setItem(VOLUME_KEY, String(volume));
  if (master) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.05);
  listeners.forEach((fn) => fn(volume));
}
export function onVolume(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const ready = () => ctx && ctx.state === 'running' && volume > 0;

/** Hüllkurve: schnell an, exponentiell aus. */
function env(gain, t, peak, attack, decay) {
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(peak, t + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function noise({ at = 0, dur = 0.3, peak = 0.5, attack = 0.005, type = 'bandpass', freq = 1000, q = 1, freqEnd, out = currentOut ?? master }) {
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(freq, t);
  if (freqEnd) filter.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
  filter.Q.value = q;
  const gain = ctx.createGain();
  env(gain, t, peak, attack, dur);
  src.connect(filter).connect(gain).connect(out);
  src.start(t, Math.random());
  src.stop(t + attack + dur + 0.05);
}

function tone({ at = 0, dur = 0.2, peak = 0.3, attack = 0.005, type = 'sine', freq = 440, freqEnd, out = currentOut ?? master }) {
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
  const gain = ctx.createGain();
  env(gain, t, peak, attack, dur);
  osc.connect(gain).connect(out);
  osc.start(t);
  osc.stop(t + attack + dur + 0.05);
}

// --- Räumlicher Klang: Geräusche kommen aus der Richtung, in der sie passieren ---
let currentOut = null;
/** Hörer = Kamera. Wird von der Kamera regelmäßig aktualisiert. */
export function setListener(x, y, z, fx, fy, fz) {
  if (!ctx) return;
  const l = ctx.listener;
  if (l.positionX) {
    const t = ctx.currentTime;
    l.positionX.setTargetAtTime(x, t, 0.05);
    l.positionY.setTargetAtTime(y, t, 0.05);
    l.positionZ.setTargetAtTime(z, t, 0.05);
    l.forwardX.setTargetAtTime(fx, t, 0.05);
    l.forwardY.setTargetAtTime(fy, t, 0.05);
    l.forwardZ.setTargetAtTime(fz, t, 0.05);
    l.upX.value = 0;
    l.upY.value = 1;
    l.upZ.value = 0;
  } else {
    l.setPosition(x, y, z);
    l.setOrientation(fx, fy, fz, 0, 1, 0);
  }
}
function panner(x, y, z, ref = 1.6) {
  const p = ctx.createPanner();
  p.panningModel = 'HRTF';
  p.distanceModel = 'inverse';
  p.refDistance = ref;
  p.rolloffFactor = 1;
  if (p.positionX) {
    p.positionX.value = x;
    p.positionY.value = y;
    p.positionZ.value = z;
  } else p.setPosition(x, y, z);
  p.connect(master);
  return p;
}
/** Spielt Geräusche an einer Stelle im Raum: at3d([x, y, z], () => sfx.knock()) */
export function at3d(pos, play) {
  if (!ready() || !pos) return play();
  const p = panner(pos[0], pos[1] ?? 1, pos[2]);
  currentOut = p;
  try {
    play();
  } finally {
    currentOut = null;
  }
  setTimeout(() => p.disconnect(), 5000);
}

// --- Einzelne Geräusche -------------------------------------------------------
export const sfx = {
  /** Karte rutscht über den Filz und landet weich (Austeilen) */
  card() {
    if (!ready()) return;
    // Rutschen: weiches Rauschen, kein harter Anschlag
    noise({ dur: 0.18, peak: 0.16, attack: 0.03, type: 'bandpass', freq: 1400, freqEnd: 700, q: 0.6 });
    // Aufliegen: gedämpftes, tiefes "Tapp"
    noise({ at: 0.17, dur: 0.06, peak: 0.12, attack: 0.008, type: 'lowpass', freq: 500 });
  },
  /** Folie reißt ein Stück weiter (beim Ziehen am Booster-Pack) */
  rip(strength = 0.5) {
    if (!ready()) return;
    const k = Math.min(1, Math.max(0.2, strength));
    noise({ dur: 0.05 + 0.05 * k, peak: 0.07 + 0.1 * k, attack: 0.004, type: 'highpass', freq: 2600 + Math.random() * 1500, q: 0.7 });
    noise({ at: 0.02, dur: 0.04, peak: 0.05 * k, attack: 0.003, type: 'bandpass', freq: 5200, q: 1.5 });
  },
  /** Pack ist ganz offen: lauter Riss, Knistern, Karten rutschen heraus */
  packOpen() {
    if (!ready()) return;
    noise({ dur: 0.22, peak: 0.32, attack: 0.006, type: 'highpass', freq: 2200, q: 0.6 });
    noise({ at: 0.03, dur: 0.18, peak: 0.14, attack: 0.01, type: 'bandpass', freq: 4800, freqEnd: 2600, q: 1.2 });
    for (let i = 0; i < 6; i++) {
      noise({ at: 0.18 + i * 0.045 + Math.random() * 0.02, dur: 0.03, peak: 0.06, attack: 0.003, type: 'highpass', freq: 3500 + Math.random() * 2500 });
    }
    noise({ at: 0.3, dur: 0.25, peak: 0.12, attack: 0.04, type: 'bandpass', freq: 1100, freqEnd: 600, q: 0.6 });
    tone({ at: 0.32, dur: 0.5, peak: 0.05, freq: 1320, freqEnd: 1760 });
    tone({ at: 0.4, dur: 0.6, peak: 0.04, freq: 1980, freqEnd: 2640 });
  },
  /** Karte vom Tisch aufnehmen oder ablegen: leises Papierrascheln */
  pickup() {
    if (!ready()) return;
    noise({ dur: 0.12, peak: 0.1, attack: 0.025, type: 'bandpass', freq: 900, freqEnd: 1700, q: 0.5 });
    noise({ at: 0.04, dur: 0.1, peak: 0.05, attack: 0.03, type: 'bandpass', freq: 2400, freqEnd: 1600, q: 0.8 });
  },
  /** Karte umdrehen: kurzes Luft-"Fwip" */
  flip() {
    if (!ready()) return;
    noise({ dur: 0.11, peak: 0.16, attack: 0.035, type: 'bandpass', freq: 600, freqEnd: 2200, q: 0.7 });
    noise({ at: 0.07, dur: 0.08, peak: 0.07, attack: 0.02, type: 'lowpass', freq: 1200, freqEnd: 500 });
  },
  /** Zeiger am Glücksrad schlägt an einen Stift */
  tick() {
    if (!ready()) return;
    tone({ dur: 0.03, peak: 0.12, type: 'square', freq: 1900, freqEnd: 900 });
    noise({ dur: 0.02, peak: 0.12, type: 'highpass', freq: 4000 });
  },
  /** Ergebnis am Glücksrad: "Ka-Ching" wie eine Registrierkasse, dann glitzernde Glöckchen */
  fanfare() {
    if (!ready()) return;
    // "Ka": Schublade schlägt an
    noise({ dur: 0.07, peak: 0.55, type: 'bandpass', freq: 1300, q: 2.5 });
    tone({ dur: 0.06, peak: 0.25, type: 'square', freq: 220, freqEnd: 120 });
    // "Ching": Glocke mit unharmonischen Obertönen, klingt lange aus
    const bell = (at, f, peak) =>
      [1, 2.76, 5.4, 8.93].forEach((m, i) =>
        tone({ at, dur: 1.4 / (1 + i * 0.6), peak: peak / (1 + i * 1.3), attack: 0.002, type: 'sine', freq: f * m }),
      );
    bell(0.07, 1568, 0.32);
    bell(0.09, 2093, 0.22);
    // Münzen klimpern
    for (let i = 0; i < 9; i++) {
      tone({ at: 0.12 + i * 0.045 + Math.random() * 0.02, dur: 0.09, peak: 0.07, type: 'sine', freq: 3800 + Math.random() * 3000 });
    }
    // Gewinner-Glöckchen nach oben
    [1047, 1319, 1568, 2093, 2637].forEach((f, i) => bell(0.45 + i * 0.07, f, 0.09));
  },
  /** Kleine Explosion (Glücksrad verschwindet) */
  boom() {
    if (!ready()) return;
    noise({ dur: 0.08, peak: 0.8, type: 'highpass', freq: 1800 }); // Knall
    tone({ dur: 0.5, peak: 0.6, attack: 0.003, type: 'sine', freq: 120, freqEnd: 38 }); // Wumms
    noise({ at: 0.01, dur: 1.2, peak: 0.7, attack: 0.01, type: 'lowpass', freq: 900, freqEnd: 90 }); // Grollen
    for (let i = 0; i < 10; i++) {
      noise({ at: 0.1 + Math.random() * 0.7, dur: 0.03, peak: 0.12 + Math.random() * 0.1, type: 'highpass', freq: 3000 }); // Knistern
    }
  },
  /** Eigene Rolle aufgedeckt: Impostor = tiefer Schlag mit Dissonanz, unschuldig = heller Akkord */
  reveal(impostor) {
    if (!ready()) return;
    if (impostor) {
      tone({ dur: 0.9, peak: 0.55, attack: 0.003, type: 'sine', freq: 90, freqEnd: 32 });
      noise({ dur: 0.9, peak: 0.35, type: 'lowpass', freq: 700, freqEnd: 80 });
      [146.8, 155.6, 207.7].forEach((f) => tone({ at: 0.04, dur: 1.3, peak: 0.08, attack: 0.02, type: 'sawtooth', freq: f }));
    } else {
      [523, 659, 784, 1047].forEach((f, i) => tone({ at: i * 0.06, dur: 1.1, peak: 0.08, attack: 0.01, freq: f }));
      noise({ dur: 0.6, peak: 0.05, type: 'highpass', freq: 6000, attack: 0.05 });
    }
  },
  /** Starke Poker-Hand getroffen (nur man selbst hört es) */
  strongHand() {
    if (!ready()) return;
    [784, 988, 1175, 1568].forEach((f, i) => tone({ at: i * 0.07, dur: 0.5, peak: 0.07, type: 'triangle', freq: f }));
    for (let i = 0; i < 10; i++) tone({ at: 0.25 + i * 0.05, dur: 0.12, peak: 0.03, freq: 3000 + Math.random() * 2500 });
  },
  /** Checken: zweimal mit den Knöcheln auf den Tisch klopfen */
  knock() {
    if (!ready()) return;
    for (const at of [0, 0.14]) {
      tone({ at, dur: 0.09, peak: 0.45, attack: 0.002, freq: 180, freqEnd: 90 });
      noise({ at, dur: 0.05, peak: 0.25, type: 'bandpass', freq: 900, q: 1.5 });
    }
  },
  /** Erhöhen: Registrierkasse (Tasten, Schublade, Klingel) */
  register() {
    if (!ready()) return;
    for (let i = 0; i < 3; i++) noise({ at: i * 0.06, dur: 0.03, peak: 0.25, type: 'bandpass', freq: 2500, q: 3 });
    noise({ at: 0.2, dur: 0.18, peak: 0.35, type: 'lowpass', freq: 1200, freqEnd: 300 }); // Schublade rollt
    tone({ at: 0.36, dur: 0.06, peak: 0.25, type: 'square', freq: 160, freqEnd: 90 }); // schlägt an
    [2637, 3520].forEach((f, i) =>
      [1, 2.4, 4.1].forEach((m, k) => tone({ at: 0.38 + i * 0.05, dur: 0.9 / (1 + k), peak: 0.14 / (1 + k), freq: f * m * 0.5 })),
    );
    for (let i = 0; i < 6; i++) tone({ at: 0.42 + i * 0.04, dur: 0.08, peak: 0.05, freq: 3500 + Math.random() * 2500 });
  },
  /** Mitgehen: Chips klackern */
  chips() {
    if (!ready()) return;
    for (let i = 0; i < 5; i++) {
      tone({ at: i * 0.045 + Math.random() * 0.015, dur: 0.06, peak: 0.08, freq: 2600 + Math.random() * 1800 });
      noise({ at: i * 0.045, dur: 0.02, peak: 0.08, type: 'bandpass', freq: 4000, q: 2 });
    }
  },
  /** Passen: Karten über den Filz schieben */
  fold() {
    if (!ready()) return;
    noise({ dur: 0.25, peak: 0.12, type: 'bandpass', freq: 1800, freqEnd: 700, attack: 0.03 });
  },
  /** ALL-IN: völlig übertrieben – Trommelwirbel, Sirene, Tröten, Bass-Drop */
  allIn() {
    if (!ready()) return;
    // Trommelwirbel
    for (let i = 0; i < 14; i++) noise({ at: i * 0.035, dur: 0.05, peak: 0.12 + i * 0.015, type: 'bandpass', freq: 1500, q: 0.8 });
    // Sirene nach oben
    tone({ dur: 0.5, peak: 0.12, type: 'sawtooth', freq: 300, freqEnd: 1400 });
    // Tröten-Fanfare (drei Stöße, Akkord)
    const horn = (at, len) =>
      [415, 523, 622, 830].forEach((f) => {
        tone({ at, dur: len, peak: 0.07, attack: 0.01, type: 'sawtooth', freq: f });
        tone({ at, dur: len, peak: 0.05, attack: 0.01, type: 'square', freq: f * 1.005 });
      });
    horn(0.5, 0.12);
    horn(0.66, 0.12);
    horn(0.82, 0.55);
    // Bass-Drop und Knall
    tone({ at: 0.5, dur: 1.4, peak: 0.6, attack: 0.003, freq: 110, freqEnd: 30 });
    noise({ at: 0.5, dur: 0.12, peak: 0.6, type: 'highpass', freq: 2000 });
    noise({ at: 0.52, dur: 1.2, peak: 0.4, type: 'lowpass', freq: 800, freqEnd: 80 });
    // Glitzer
    for (let i = 0; i < 16; i++) tone({ at: 0.6 + i * 0.05, dur: 0.12, peak: 0.04, freq: 2500 + Math.random() * 3000 });
  },
  /** Wand bricht ein: Krachen, Geröll */
  wallCrash() {
    if (!ready()) return;
    tone({ dur: 0.9, peak: 0.9, attack: 0.002, freq: 70, freqEnd: 28 });
    noise({ dur: 0.5, peak: 0.8, type: 'lowpass', freq: 1500, freqEnd: 150 });
    noise({ dur: 0.15, peak: 0.5, type: 'highpass', freq: 2500 });
    for (let i = 0; i < 26; i++) {
      noise({ at: 0.1 + Math.random() * 1.3, dur: 0.05 + Math.random() * 0.08, peak: 0.08 + Math.random() * 0.12, type: 'bandpass', freq: 400 + Math.random() * 1800, q: 2 });
    }
  },
  /** Aufprall auf dem Boden */
  slam() {
    if (!ready()) return;
    tone({ dur: 0.6, peak: 1, attack: 0.001, freq: 85, freqEnd: 30 });
    noise({ dur: 0.3, peak: 0.7, type: 'lowpass', freq: 1200, freqEnd: 100 });
    noise({ at: 0.02, dur: 0.6, peak: 0.25, type: 'bandpass', freq: 600, freqEnd: 200, q: 0.6 });
  },
  /** Faust auf den Tisch (Geste) */
  tableHit() {
    if (!ready()) return;
    tone({ dur: 0.25, peak: 0.5, attack: 0.001, freq: 120, freqEnd: 55 });
    noise({ dur: 0.12, peak: 0.45, type: 'lowpass', freq: 1500, freqEnd: 200 });
    // Chips und Gläser klirren mit
    for (let i = 0; i < 4; i++) tone({ at: 0.03 + i * 0.035, dur: 0.1, peak: 0.05, freq: 2600 + Math.random() * 1800 });
  },
  /** Ein Klatscher (Geste) */
  clap(at = 0) {
    if (!ready()) return;
    noise({ at, dur: 0.07, peak: 0.45, attack: 0.001, type: 'bandpass', freq: 1300 + Math.random() * 400, q: 1.1 });
    noise({ at: at + 0.005, dur: 0.04, peak: 0.2, attack: 0.001, type: 'highpass', freq: 3000 });
  },
  /** Kurzes Seufzen beim Facepalm */
  sigh() {
    if (!ready()) return;
    noise({ dur: 0.7, peak: 0.08, attack: 0.15, type: 'bandpass', freq: 650, freqEnd: 380, q: 1.5 });
  },
  /** Impostor erwischt: Tusch */
  caught() {
    if (!ready()) return;
    [0, 0.14, 0.28].forEach((at, i) =>
      [523, 659, 784].forEach((f) => tone({ at, dur: i === 2 ? 0.9 : 0.12, peak: 0.08, type: 'square', freq: f * (i === 2 ? 2 : 1) })),
    );
    noise({ at: 0.28, dur: 0.9, peak: 0.15, type: 'highpass', freq: 5000 });
  },
  /** Daneben: traurige Posaune */
  sadTrombone() {
    if (!ready()) return;
    [[392, 370], [370, 349], [349, 330], [330, 262]].forEach(([f, e], i) =>
      tone({ at: i * 0.42, dur: i === 3 ? 1.1 : 0.4, peak: 0.12, attack: 0.03, type: 'sawtooth', freq: f, freqEnd: e }),
    );
  },
  /** Trommelwirbel für die Auszählung */
  drumroll(sec = 2.4) {
    if (!ready()) return;
    const n = Math.floor(sec / 0.045);
    for (let i = 0; i < n; i++) noise({ at: i * 0.045, dur: 0.05, peak: 0.08 + (i / n) * 0.12, type: 'bandpass', freq: 1300, q: 0.9 });
    tone({ at: sec, dur: 0.5, peak: 0.4, freq: 120, freqEnd: 50 });
    noise({ at: sec, dur: 0.4, peak: 0.25, type: 'highpass', freq: 3000 });
  },
  /** Ziegelstein fliegt heran und knallt gegen den Bildschirm */
  brick() {
    if (!ready()) return;
    // Heranfliegen: Rauschen, das lauter und höher wird
    noise({ dur: 0.55, peak: 0.35, attack: 0.5, type: 'bandpass', freq: 300, freqEnd: 2200, q: 0.7 });
    // Aufprall: dumpfer Schlag
    tone({ at: 0.55, dur: 0.5, peak: 0.9, attack: 0.002, freq: 95, freqEnd: 35 });
    noise({ at: 0.55, dur: 0.25, peak: 0.7, type: 'lowpass', freq: 900, freqEnd: 120 });
    // Glas springt
    noise({ at: 0.56, dur: 0.08, peak: 0.5, type: 'highpass', freq: 3500 });
    for (let i = 0; i < 18; i++) {
      tone({ at: 0.58 + Math.random() * 0.5, dur: 0.06 + Math.random() * 0.1, peak: 0.05, type: 'triangle', freq: 2500 + Math.random() * 4500 });
    }
  },
  /** Chip wird mit dem Finger geschnippt */
  flick() {
    if (!ready()) return;
    noise({ dur: 0.02, peak: 0.4, type: 'highpass', freq: 3000 });
    tone({ at: 0.35, dur: 0.07, peak: 0.12, freq: 3300 });
    tone({ at: 0.42, dur: 0.06, peak: 0.08, freq: 2900 });
  },
  /** Rauchwolke */
  poof() {
    if (!ready()) return;
    noise({ dur: 0.45, peak: 0.45, type: 'lowpass', freq: 1800, freqEnd: 200, attack: 0.01 });
  },
  /** Boden reißt auf, Grollen, Schrei nach unten */
  hell() {
    if (!ready()) return;
    noise({ dur: 0.25, peak: 0.6, type: 'highpass', freq: 1500 }); // Krachen
    noise({ at: 0.05, dur: 2.6, peak: 0.7, attack: 0.3, type: 'lowpass', freq: 160, freqEnd: 60 }); // Grollen
    tone({ at: 0.05, dur: 2.4, peak: 0.25, attack: 0.3, type: 'sawtooth', freq: 48, freqEnd: 34 });
    // "Aaaah" nach unten
    const t = ctx.currentTime + 0.7;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(140, t + 1.8);
    const vibrato = ctx.createOscillator();
    vibrato.frequency.value = 7;
    const vibratoGain = ctx.createGain();
    vibratoGain.gain.value = 18;
    vibrato.connect(vibratoGain).connect(osc.frequency);
    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.value = 900;
    formant.Q.value = 3;
    const gain = ctx.createGain();
    env(gain, t, 0.35, 0.08, 1.8);
    osc.connect(formant).connect(gain).connect(master);
    osc.start(t);
    vibrato.start(t);
    osc.stop(t + 2);
    vibrato.stop(t + 2);
  },
  /** Blitz und Donner */
  thunder() {
    if (!ready()) return;
    noise({ dur: 0.12, peak: 0.9, type: 'highpass', freq: 2000 });
    noise({ at: 0.02, dur: 0.3, peak: 0.6, type: 'bandpass', freq: 900, q: 0.5 });
    noise({ at: 0.08, dur: 2.2, peak: 0.8, attack: 0.05, type: 'lowpass', freq: 400, freqEnd: 60 });
  },
  /** Schluck */
  gulp() {
    if (!ready()) return;
    [0, 0.28].forEach((at) => tone({ at, dur: 0.12, peak: 0.35, freq: 220, freqEnd: 90 }));
    tone({ at: 0.7, dur: 0.25, peak: 0.12, type: 'triangle', freq: 300, freqEnd: 600 }); // "ahh"
  },
  /** Zapfhahn: Hebel klackt, dann zischt und plätschert es */
  pour() {
    if (!ready()) return;
    noise({ dur: 0.05, peak: 0.15, attack: 0.004, type: 'lowpass', freq: 700 });
    noise({ at: 0.08, dur: 0.85, peak: 0.16, attack: 0.08, type: 'bandpass', freq: 2600, freqEnd: 1800, q: 0.9 });
    noise({ at: 0.15, dur: 0.75, peak: 0.12, attack: 0.1, type: 'bandpass', freq: 600, freqEnd: 900, q: 2 });
  },
  /** Etwas fliegt durch die Luft */
  whoosh() {
    if (!ready()) return;
    noise({ dur: 0.45, peak: 0.14, attack: 0.15, type: 'bandpass', freq: 500, freqEnd: 1600, q: 1.2 });
  },
  /** Flasche trifft den Kopf: hohles "Bonk" mit Glasklang, danach zwitschernde Vögelchen */
  bonk() {
    if (!ready()) return;
    tone({ dur: 0.18, peak: 0.55, attack: 0.002, type: 'sine', freq: 380, freqEnd: 150 });
    noise({ dur: 0.08, peak: 0.4, attack: 0.002, type: 'bandpass', freq: 900, q: 3 });
    tone({ at: 0.01, dur: 0.6, peak: 0.07, freq: 2900 });
    tone({ at: 0.01, dur: 0.5, peak: 0.05, freq: 4300 });
    for (let i = 0; i < 4; i++) {
      tone({ at: 0.35 + i * 0.32, dur: 0.07, peak: 0.06, type: 'sine', freq: 2600, freqEnd: 3600 });
      tone({ at: 0.45 + i * 0.32, dur: 0.06, peak: 0.05, type: 'sine', freq: 3400, freqEnd: 2700 });
    }
  },
  /** Glas abstellen */
  clink() {
    if (!ready()) return;
    tone({ dur: 0.5, peak: 0.12, freq: 2600 });
    tone({ dur: 0.4, peak: 0.08, freq: 3900 });
  },
  /** Slot: Hebel ziehen und Walzen anwerfen */
  lever() {
    if (!ready()) return;
    noise({ dur: 0.25, peak: 0.3, type: 'bandpass', freq: 600, q: 2 });
    tone({ at: 0.1, dur: 0.15, peak: 0.15, type: 'square', freq: 180, freqEnd: 90 });
  },
  reelStop() {
    if (!ready()) return;
    tone({ dur: 0.08, peak: 0.25, type: 'square', freq: 140, freqEnd: 70 });
    noise({ dur: 0.05, peak: 0.2, type: 'highpass', freq: 3000 });
  },
  reelTick() {
    if (!ready()) return;
    tone({ dur: 0.02, peak: 0.05, type: 'square', freq: 1200 });
  },
  jackpot() {
    if (!ready()) return;
    const notes = [523, 659, 784, 1047, 784, 1047, 1319];
    notes.forEach((f, i) => tone({ at: i * 0.1, dur: 0.18, peak: 0.18, type: 'square', freq: f }));
    for (let i = 0; i < 18; i++) tone({ at: 0.4 + i * 0.07, dur: 0.15, peak: 0.08, freq: 2400 + Math.random() * 1600 });
  },
  lose() {
    if (!ready()) return;
    tone({ dur: 0.35, peak: 0.12, type: 'square', freq: 300, freqEnd: 150 });
  },
};

// --- Casino-Atmosphäre: Gemurmel und Geräusche aus allen Ecken des Raums ------------
const CORNERS = [
  [-5.5, 1.4, -5.5],
  [5.5, 1.4, -5.5],
  [-5.5, 1.4, 5.5],
  [5.5, 1.4, 5.5],
];
function startAmbience() {
  // Raumrauschen
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 500;
  const gain = ctx.createGain();
  gain.gain.value = 0.022;
  src.connect(filter).connect(gain).connect(master);
  src.start();
  // Stimmengemurmel: in jeder Ecke zwei "Stimmen" (gefiltertes Rauschen, das wie Sprache an- und abschwillt)
  CORNERS.forEach((pos, k) => {
    const out = panner(...pos, 2.5);
    for (let v = 0; v < 2; v++) {
      const s = ctx.createBufferSource();
      s.buffer = noiseBuffer;
      s.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 380 + Math.random() * 500;
      bp.Q.value = 2.2;
      const g = ctx.createGain();
      g.gain.value = 0;
      s.connect(bp).connect(g).connect(out);
      s.start(0, Math.random() * 2);
      // Silben-Rhythmus: Lautstärke und Tonhöhe wandern ständig
      const talk = () => {
        const t = ctx.currentTime;
        const speaking = Math.random() < 0.7;
        g.gain.setTargetAtTime(speaking ? 0.02 + Math.random() * 0.025 : 0.002, t, 0.08);
        bp.frequency.setTargetAtTime(330 + Math.random() * 650, t, 0.06);
        setTimeout(talk, 90 + Math.random() * (speaking ? 220 : 900));
      };
      setTimeout(talk, k * 170 + v * 60);
    }
  });
  // Ab und zu: ferne Chips, Gläser, ein Automat, Lachen oder Jubel – aus einer zufälligen Ecke
  const blip = () => {
    if (ready()) {
      const pos = CORNERS[Math.floor(Math.random() * CORNERS.length)];
      const r = Math.random();
      at3d(pos, () => {
        if (r < 0.35) {
          for (let i = 0; i < 2 + Math.floor(Math.random() * 4); i++) {
            tone({ at: i * 0.05, dur: 0.12, peak: 0.05, freq: 2800 + Math.random() * 1500 });
          }
        } else if (r < 0.55) {
          // Gläser stoßen an
          tone({ dur: 0.6, peak: 0.05, freq: 2400 + Math.random() * 600 });
          tone({ at: 0.01, dur: 0.5, peak: 0.03, freq: 3300 + Math.random() * 500 });
        } else if (r < 0.78) {
          // Automat dudelt
          const base = [523, 659, 784, 1047];
          for (let i = 0; i < 6; i++) tone({ at: i * 0.09, dur: 0.08, peak: 0.025, type: 'square', freq: base[i % 4] * (i > 3 ? 1.5 : 1) });
        } else if (r < 0.92) {
          // kurzes Lachen: rhythmische "ha"-Stöße
          for (let i = 0; i < 4; i++) noise({ at: i * 0.13, dur: 0.08, peak: 0.05 - i * 0.008, freq: 700 - i * 40, q: 4 });
        } else {
          // Jubel an einem anderen Tisch
          noise({ dur: 1.4, peak: 0.07, attack: 0.15, freq: 900, freqEnd: 600, q: 0.8 });
        }
      });
    }
    setTimeout(blip, 1800 + Math.random() * 4500);
  };
  setTimeout(blip, 3000);
}

// --- Poker-Musik: eigene Agenten-Surf-Jazz-Schleife, live erzeugt ------------------
// Komplett selbst komponiert (Bass-Ostinato, Surf-Gitarre, Bläser-Stöße, Schlagzeug).
const MUSIC_KEY = 'impostorTable.music';
let musicOn = localStorage.getItem(MUSIC_KEY) !== '0';
let musicWanted = false;
let musicBus = null;
let musicDelay = null;
let musicTimer = null;
let nextStepTime = 0;
let step = 0;
const BPM = 136;
const STEP = 60 / BPM / 4; // Sechzehntel
const musicListeners = new Set();

export const getMusicOn = () => musicOn;
export function setMusicOn(on) {
  musicOn = !!on;
  localStorage.setItem(MUSIC_KEY, musicOn ? '1' : '0');
  musicListeners.forEach((fn) => fn(musicOn));
  updateMusic();
}
export function onMusic(fn) {
  musicListeners.add(fn);
  return () => musicListeners.delete(fn);
}
/** Musik an/aus je nach Spielmodus (wird z. B. beim Poker eingeschaltet). */
export function wantMusic(on) {
  musicWanted = !!on;
  updateMusic();
}

const midi = (n) => 440 * 2 ** ((n - 69) / 12);

function musicSetup() {
  if (musicBus) return;
  musicBus = ctx.createGain();
  musicBus.gain.value = 0;
  musicBus.connect(master);
  // kurzes "Federhall"-Echo für die Gitarre
  musicDelay = ctx.createDelay(1);
  musicDelay.delayTime.value = STEP * 3;
  const fb = ctx.createGain();
  fb.gain.value = 0.32;
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 2400;
  musicDelay.connect(tone).connect(fb).connect(musicDelay);
  const wet = ctx.createGain();
  wet.gain.value = 0.5;
  tone.connect(wet).connect(musicBus);
}

function updateMusic() {
  const want = musicOn && musicWanted;
  if (!ctx) return; // startet nach dem ersten Klick (ensure ruft updateMusic nicht, daher unten ein Poll)
  updateCustom(want && !!customUrl);
  const play = want && !customUrl; // eigene Musik ersetzt die erzeugte Schleife
  musicSetup();
  const now = ctx.currentTime;
  musicBus.gain.cancelScheduledValues(now);
  musicBus.gain.setTargetAtTime(play ? 0.32 : 0, now, play ? 0.6 : 0.35);
  if (play && !musicTimer) {
    step = 0;
    nextStepTime = now + 0.1;
    musicTimer = setInterval(scheduleMusic, 40);
  } else if (!play && musicTimer) {
    const timer = musicTimer;
    musicTimer = null;
    setTimeout(() => clearInterval(timer), 1500);
  }
}
// Falls die Musik gewünscht war, bevor der Ton freigeschaltet wurde
setInterval(() => {
  if (ctx && musicWanted && musicOn && (customUrl ? !customEl || customEl.paused : !musicTimer)) updateMusic();
}, 1000);

// --- Eigene Musik: Datei vom eigenen Gerät, bleibt nur in diesem Browser (IndexedDB) ---
// Sie wird nicht hochgeladen und nur bei dir abgespielt.
let customUrl = null;
let customName = '';
let customEl = null;
let customGain = null;
const customListeners = new Set();
export const getCustomMusic = () => customName;
export function onCustomMusic(fn) {
  customListeners.add(fn);
  return () => customListeners.delete(fn);
}
function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('impostorTable', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('files', mode);
      const req = fn(tx.objectStore('files'));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
    };
  });
}
function applyCustom(file) {
  if (customEl) {
    customEl.pause();
    customEl.removeAttribute('src');
  }
  if (customUrl) URL.revokeObjectURL(customUrl);
  customUrl = file ? URL.createObjectURL(file) : null;
  customName = file ? file.name || 'Eigene Musik' : '';
  if (customEl && customUrl) customEl.src = customUrl;
  customListeners.forEach((fn) => fn(customName));
  updateMusic();
}
/** Eigene Musikdatei setzen (null = zurück zur eingebauten Musik). */
export async function setCustomMusic(file) {
  applyCustom(file);
  try {
    await idb('readwrite', (store) => (file ? store.put(file, 'music') : store.delete('music')));
  } catch {
    // ohne Speicher gilt die Datei nur bis zum Neuladen
  }
}
if (typeof indexedDB !== 'undefined') {
  idb('readonly', (store) => store.get('music'))
    .then((file) => file && applyCustom(file))
    .catch(() => {});
}
function updateCustom(play) {
  if (!customUrl) return;
  if (!customEl) {
    customEl = new Audio(customUrl);
    customEl.loop = true;
    customGain = ctx.createGain();
    customGain.gain.value = 0;
    ctx.createMediaElementSource(customEl).connect(customGain).connect(master);
  }
  const now = ctx.currentTime;
  customGain.gain.cancelScheduledValues(now);
  customGain.gain.setTargetAtTime(play ? 0.55 : 0, now, play ? 0.4 : 0.3);
  if (play && customEl.paused) customEl.play().catch(() => {});
  if (!play && !customEl.paused) {
    const el = customEl;
    setTimeout(() => {
      if (!(musicOn && musicWanted && customUrl)) el.pause();
    }, 1200);
  }
}

function voice(t, { freq, dur, peak, type = 'sawtooth', cutoff = 1800, cutEnd, detune = 0, attack = 0.004, send = 0, q = 0.7 }) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  osc.detune.value = detune;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = q;
  filter.frequency.setValueAtTime(cutoff, t);
  if (cutEnd) filter.frequency.exponentialRampToValueAtTime(cutEnd, t + dur);
  const g = ctx.createGain();
  env(g, t, peak, attack, dur);
  osc.connect(filter).connect(g).connect(musicBus);
  if (send) {
    const s = ctx.createGain();
    s.gain.value = send;
    g.connect(s).connect(musicDelay);
  }
  osc.start(t);
  osc.stop(t + attack + dur + 0.05);
}

function hit(t, { dur, peak, type = 'highpass', freq = 7000, q = 0.7 }) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  env(g, t, peak, 0.002, dur);
  src.connect(f).connect(g).connect(musicBus);
  src.start(t, Math.random() * 1.5);
  src.stop(t + dur + 0.05);
}

function kick(t) {
  const osc = ctx.createOscillator();
  osc.frequency.setValueAtTime(130, t);
  osc.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  const g = ctx.createGain();
  env(g, t, 0.55, 0.002, 0.22);
  osc.connect(g).connect(musicBus);
  osc.start(t);
  osc.stop(t + 0.3);
}

// Akkordfolge (8 Takte): Grundton relativ zu E und Akkordtöne (Halbtöne)
const CHORDS = [
  { root: 0, notes: [0, 3, 7, 11] }, // Em(maj7)
  { root: 0, notes: [0, 3, 7, 11] },
  { root: -4, notes: [0, 4, 7, 11] }, // Cmaj7
  { root: 0, notes: [0, 3, 7, 10] }, // Em7
  { root: 5, notes: [0, 3, 7, 10] }, // Am7
  { root: 0, notes: [0, 3, 7, 11] },
  { root: -5, notes: [0, 4, 7, 10] }, // B7
  { root: -5, notes: [0, 4, 6, 10] }, // B7(b5)
];
// Bass in Achteln (Halbtöne über dem Grundton)
const BASS = [0, 0, 3, 0, 5, 6, 7, 3];
// Gitarren-Motiv (Sechzehntel-Position, Halbtöne über E4)
const RIFF_A = [[0, 0], [3, 3], [6, 7], [8, 6], [10, 5], [12, 3], [14, -2]];
const RIFF_B = [[0, 12], [2, 10], [4, 7], [7, 6], [8, 7], [11, 3], [12, 5], [14, 7]];
const STABS = [0, 6, 10];

function scheduleMusic() {
  while (nextStepTime < ctx.currentTime + 0.25) {
    playStep(step, nextStepTime);
    nextStepTime += STEP;
    step = (step + 1) % (16 * 16);
  }
}

function playStep(n, t) {
  const s = n % 16;
  const bar = Math.floor(n / 16) % 16;
  const half = bar >= 8 ? 1 : 0; // zweite Hälfte: mit Bläsern
  const chord = CHORDS[bar % 8];
  const E2 = 40;
  const E4 = 64;
  // Schlagzeug
  if (s === 0 || s === 8 || (s === 10 && bar % 2 === 1)) kick(t);
  if (s === 4 || s === 12) hit(t, { dur: 0.16, peak: 0.22, type: 'bandpass', freq: 1800, q: 0.6 });
  if (s % 2 === 0) hit(t, { dur: s === 14 ? 0.18 : 0.045, peak: s % 4 === 2 ? 0.09 : 0.06, freq: 8000 });
  if (bar % 8 === 7 && s >= 8 && s % 2 === 1) hit(t, { dur: 0.08, peak: 0.07 + s * 0.008, type: 'bandpass', freq: 2200 });
  // Bass (Achtel)
  if (s % 2 === 0) {
    const note = E2 + chord.root + BASS[s / 2];
    voice(t, { freq: midi(note), dur: STEP * 1.7, peak: 0.32, type: 'triangle', cutoff: 900 });
    voice(t, { freq: midi(note), dur: STEP * 1.2, peak: 0.08, type: 'square', cutoff: 500, cutEnd: 180 });
  }
  // Surf-Gitarre (Takte 1, 2, 5, 6 jeder Hälfte; zweite Hälfte höheres Motiv)
  if ([0, 1, 4, 5].includes(bar % 8)) {
    const riff = half ? RIFF_B : RIFF_A;
    for (const [pos, semi] of riff) {
      if (pos !== s) continue;
      const f = midi(E4 + chord.root + semi);
      voice(t, { freq: f, dur: 0.22, peak: 0.07, cutoff: 3200, cutEnd: 900, detune: -6, send: 0.6 });
      voice(t, { freq: f, dur: 0.22, peak: 0.05, type: 'square', cutoff: 2600, cutEnd: 700, detune: 7, send: 0.4 });
    }
  }
  // Tremolo-Gitarre auf dem letzten Takt vor der Wiederholung
  if (bar % 8 === 3 && s >= 8) {
    voice(t, { freq: midi(E4 + 7), dur: 0.08, peak: 0.035, cutoff: 3000, send: 0.5 });
  }
  // Bläser-Stöße in der zweiten Hälfte
  if (half && STABS.includes(s) && bar % 2 === 0) {
    for (const semi of chord.notes) {
      const f = midi(52 + chord.root + semi);
      voice(t, { freq: f, dur: 0.16, peak: 0.045, cutoff: 2400, cutEnd: 800, attack: 0.015, detune: (semi % 2 ? 5 : -5) });
    }
  }
}

/** Kurzer Satz mit der Sprachausgabe des Browsers (tief, laut). */
export function say(text, { pitch = 0.3, rate = 0.95 } = {}) {
  if (typeof speechSynthesis === 'undefined' || volume <= 0) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'de-DE';
    u.pitch = pitch;
    u.rate = rate;
    u.volume = Math.min(1, volume * 1.4);
    speechSynthesis.speak(u);
  } catch {
    // ohne Sprachausgabe eben ohne Text
  }
}
