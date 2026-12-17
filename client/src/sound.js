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

function noise({ at = 0, dur = 0.3, peak = 0.5, attack = 0.005, type = 'bandpass', freq = 1000, q = 1, freqEnd, out = master }) {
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

function tone({ at = 0, dur = 0.2, peak = 0.3, attack = 0.005, type = 'sine', freq = 440, freqEnd, out = master }) {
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

// --- Leise Casino-Atmosphäre ---------------------------------------------------
function startAmbience() {
  // Raumrauschen
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 500;
  const gain = ctx.createGain();
  gain.gain.value = 0.03;
  src.connect(filter).connect(gain).connect(master);
  src.start();
  // ab und zu ferne Chips und ein Automat
  const blip = () => {
    if (ready()) {
      const r = Math.random();
      if (r < 0.6) {
        for (let i = 0; i < 2 + Math.floor(Math.random() * 4); i++) {
          tone({ at: i * 0.05, dur: 0.12, peak: 0.02, freq: 2800 + Math.random() * 1500 });
        }
      } else {
        [880, 1109, 1319].forEach((f, i) => tone({ at: i * 0.12, dur: 0.12, peak: 0.012, type: 'square', freq: f }));
      }
    }
    setTimeout(blip, 3000 + Math.random() * 7000);
  };
  setTimeout(blip, 3000);
}
