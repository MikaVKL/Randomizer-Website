import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { CARD_W, LOOK_BASE_PITCH, SEAT_RADIUS, TABLE_TOP, hueFromString, polar } from '../layout.js';
import { looks } from '../looks.js';
import { allIns } from '../pokerEvents.js';
import { AgentBody, AgentHair, AgentLegs, ModelSkinPart, SKINS, SkinBody, SkinHead, makeSkinMats, modelOf } from './skins.jsx';
import HellPit from './HellPit.jsx';
import { BAR_TIMING, KICK_SECONDS, drunkStrength, fx, fxTime, gripAmount, holeOpen, shake, sinkDepth, untilFromMs } from '../fx.js';
import { Smoke } from './Wheel.jsx';
import { socket } from '../socket.js';
import { suplexPose } from './Bouncer.jsx';
import Deer, { DEER, deerKnock, deerSide } from './Deer.jsx';
import { sfx } from '../sound.js';
import { CLAP_TIMES, EMOTE_BY_TYPE, SLAM_HIT, activeEmote, onEmote } from '../emotes.js';

export const SIZE_SCALE = { small: 0.62, normal: 1, big: 1.55 };
// Shot-Gläser liegen rechts neben dem Kartenplatz (Sitz-Koordinaten, nicht skaliert)
export const SHOT_POS = (i) => new THREE.Vector3(-0.3 - i * 0.11, TABLE_TOP, 1.05);
const MOUTH = new THREE.Vector3(0, -0.07, 0.2); // Kopf-Koordinaten
const CHAR_COLOR = new THREE.Color('#1a1311');
// Trinkanimation (etwas gemächlicher; der Server lässt erst danach den nächsten Shot zu)
const DRINK_SECONDS = 2.5;
const DRINK_PACE = 1.9 / DRINK_SECONDS;

/** Blitz von der Decke auf den Kopf (sichtbar für eine halbe Sekunde ab `start`). */
function Bolt({ start, top = 4.1, bottom }) {
  const group = useRef();
  const segments = 9;
  const pts = useMemo(() => Array.from({ length: segments + 1 }, () => new THREE.Vector3()), []);
  const last = useRef(-1);
  useFrame(() => {
    const t = (performance.now() - start) / 1000;
    const g = group.current;
    g.visible = t >= 0 && t < 0.5 && Math.sin(t * 60) > -0.3; // flackern
    if (!g.visible) return;
    const flicker = Math.floor(t * 20);
    if (flicker !== last.current) {
      last.current = flicker;
      pts.forEach((pt, i) => {
        const k = i / segments;
        const jitter = i === 0 || i === segments ? 0 : 0.18;
        pt.set((Math.random() - 0.5) * jitter, top + (bottom - top) * k, (Math.random() - 0.5) * jitter);
      });
      g.children.forEach((mesh, i) => placeSegment(mesh, pts[i], pts[i + 1]));
    }
  });
  return (
    <group ref={group} visible={false}>
      {Array.from({ length: segments }, (_, i) => (
        <mesh key={i}>
          <cylinderGeometry args={[0.018, 0.018, 1, 5]} />
          <meshBasicMaterial color="#dfeaff" toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Kleiner Shot auf dem Tisch (oder in der Hand). */
// Sterne, die nach dem Flaschenwurf um den Kopf kreisen
let starTexture = null;
function getStarTexture() {
  if (starTexture) return starTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#ffe14a';
  g.strokeStyle = '#a86a00';
  g.lineWidth = 3;
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 12 : 28;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
  g.stroke();
  starTexture = new THREE.CanvasTexture(c);
  starTexture.colorSpace = THREE.SRGBColorSpace;
  return starTexture;
}
const DIZZY_SECONDS = 3.5;
function DizzyStars({ hitAt, y }) {
  const group = useRef();
  const mat = useMemo(() => new THREE.SpriteMaterial({ map: getStarTexture(), transparent: true, depthWrite: false }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const t = (performance.now() - hitAt) / 1000;
    g.visible = t >= 0 && t < DIZZY_SECONDS;
    if (!g.visible) return;
    mat.opacity = Math.min(1, (DIZZY_SECONDS - t) * 2);
    g.children.forEach((star, i) => {
      const a = t * 4 + (i / g.children.length) * Math.PI * 2;
      star.position.set(Math.cos(a) * 0.2, Math.sin(a * 2) * 0.025, Math.sin(a) * 0.2);
      const sz = 0.075 * (1 + 0.15 * Math.sin(t * 9 + i));
      star.scale.set(sz, sz, 1);
    });
  });
  return (
    <group ref={group} position={[0, y, 0]} visible={false}>
      {[0, 1, 2, 3, 4].map((i) => (
        <sprite key={i} material={mat} />
      ))}
    </group>
  );
}

export function ShotGlass({ onClick, ...props }) {
  return (
    <group {...props} onClick={onClick}>
      <mesh position={[0, 0.03, 0]}>
        <cylinderGeometry args={[0.022, 0.018, 0.06, 14, 1, true]} />
        <meshStandardMaterial color="#e8f4ff" transparent opacity={0.35} roughness={0.05} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0.022, 0]}>
        <cylinderGeometry args={[0.019, 0.017, 0.04, 14]} />
        <meshStandardMaterial color="#c8741c" emissive="#6a3008" emissiveIntensity={0.4} roughness={0.2} />
      </mesh>
      <mesh position={[0, 0.002, 0]}>
        <cylinderGeometry args={[0.02, 0.02, 0.006, 14]} />
        <meshStandardMaterial color="#e8f4ff" transparent opacity={0.6} roughness={0.05} />
      </mesh>
      {onClick && (
        // größere, unsichtbare Klickfläche
        <mesh position={[0, 0.04, 0]} visible={false}>
          <boxGeometry args={[0.12, 0.12, 0.12]} />
        </mesh>
      )}
    </group>
  );
}

/*
 * Spielerfigur im Anzug am eigenen Platz. Lokales Koordinatensystem: +z zeigt zum Tisch.
 * Kopf und Oberkörper folgen der gesendeten Blickrichtung. Die Arme werden pro Frame
 * zwischen Schulter und Hand berechnet (zwei Glieder mit Ellbogen), die Hände
 *   - liegen auf der Tischkante,
 *   - halten die Karte, wenn der Spieler sie aufgenommen hat,
 *   - heben ein Monokel vors Auge, wenn der Spieler zoomt.
 * In der Ego-Perspektive sieht man von sich selbst nur Arme und Hände.
 */

export const HEAD_Y = 1.55;
const SHOULDER = new THREE.Vector3(0.2, 1.26, 0.1);
const UPPER_ARM = 0.35;
const FOREARM = 0.36;

// Ruheposition: Hände auf der Tischkante
const REST_HAND = new THREE.Vector3(0.15, TABLE_TOP + 0.06, 0.62);
// Karte hochhalten: an den Seiten der Karte (die Karte selbst positioniert DealtCard)
const HOLD_HAND = new THREE.Vector3(CARD_W / 2 + 0.015, 1.135, 0.42);
// Eigene Hände, solange man die Karte in der Bildschirmmitte hält: aus dem Bild nehmen
const LAP_HAND = new THREE.Vector3(0.16, 0.78, 0.3);
// Monokel vor dem rechten Auge (Kopf-Koordinaten); die rechte Hand ist lokal -x
const MONOCLE_EYE = new THREE.Vector3(-0.058, 0.035, 0.178);
const MONOCLE_GRIP = new THREE.Vector3(-0.085, -0.03, 0.2);
// Kettchen: am Revers befestigt (Körper-Koordinaten)
const CHAIN_ANCHOR = new THREE.Vector3(-0.085, 1.12, 0.16);
const MONO_OUT = 1.8; // Sekunden: mit der Hand rausnehmen, an der Brust baumeln lassen, wegstecken
const bounceOut = (k) => {
  if (k < 1 / 2.75) return 7.5625 * k * k;
  if (k < 2 / 2.75) return 7.5625 * (k -= 1.5 / 2.75) * k + 0.75;
  if (k < 2.5 / 2.75) return 7.5625 * (k -= 2.25 / 2.75) * k + 0.9375;
  return 7.5625 * (k -= 2.625 / 2.75) * k + 0.984375;
};

const SKIN_TONES = ['#f1c9a5', '#e0ac85', '#c68863', '#9a6242', '#6e4630', '#f5d5bd'];
const HAIR_COLORS = ['#1d1410', '#3b2414', '#6b4423', '#a8743a', '#2b2b2b', '#8c8c8c'];
const TIE_COLORS = ['#a3201a', '#1f3f7a', '#c9a23a', '#2f6b3a', '#5a2a6b', '#111111'];

function hashString(text, salt) {
  let hash = 2166136261 ^ salt;
  for (const ch of text) hash = Math.imul(hash ^ ch.codePointAt(0), 16777619) >>> 0;
  return hash;
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const tmp = {
  shoulder: new THREE.Vector3(),
  hand: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  pole: new THREE.Vector3(),
  elbow: new THREE.Vector3(),
  mid: new THREE.Vector3(),
  a: new THREE.Vector3(),
  b: new THREE.Vector3(),
  offset: new THREE.Vector3(),
  anchor: new THREE.Vector3(),
  c: new THREE.Vector3(),
  sag: new THREE.Vector3(),
};

/** Zylinder (Höhe 1, entlang y) zwischen zwei Punkten aufspannen. */
function placeSegment(mesh, from, to) {
  tmp.mid.addVectors(from, to).multiplyScalar(0.5);
  mesh.position.copy(tmp.mid);
  tmp.dir.subVectors(to, from);
  const length = tmp.dir.length();
  mesh.quaternion.setFromUnitVectors(Y_AXIS, tmp.dir.divideScalar(length || 1));
  mesh.scale.set(1, length, 1);
}

/** Zwei-Glied-Arm: Ellbogen so legen, dass beide Längen passen; er zeigt nach außen unten. */
export function solveArm(arm, shoulder, hand, side) {
  tmp.dir.subVectors(hand, shoulder);
  let d = tmp.dir.length();
  const reach = UPPER_ARM + FOREARM - 0.001;
  if (d > reach) {
    // zu weit: Hand an die erreichbare Stelle ziehen
    tmp.dir.multiplyScalar(reach / d);
    hand.copy(shoulder).add(tmp.dir);
    d = reach;
  }
  tmp.dir.normalize();
  const along = (UPPER_ARM * UPPER_ARM - FOREARM * FOREARM + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, UPPER_ARM * UPPER_ARM - along * along));
  tmp.pole.set(side * 0.8, -1, -0.2);
  tmp.pole.addScaledVector(tmp.dir, -tmp.pole.dot(tmp.dir)).normalize();
  tmp.elbow.copy(shoulder).addScaledVector(tmp.dir, along).addScaledVector(tmp.pole, h);

  placeSegment(arm.upper, shoulder, tmp.elbow);
  placeSegment(arm.fore, tmp.elbow, hand);
  arm.elbow.position.copy(tmp.elbow);
  arm.hand.position.copy(hand);
  // Hand zeigt in Richtung des Unterarms
  tmp.dir.subVectors(hand, tmp.elbow).normalize();
  arm.hand.quaternion.setFromUnitVectors(Y_AXIS, tmp.dir);
}

export function Arm({ armRef, mats, side }) {
  const upper = useRef();
  const fore = useRef();
  const elbow = useRef();
  const hand = useRef();
  useEffect(() => {
    armRef.current = { upper: upper.current, fore: fore.current, elbow: elbow.current, hand: hand.current };
  }, [armRef]);
  return (
    <group>
      <mesh ref={upper} material={mats.jacket}>
        <cylinderGeometry args={[0.052, 0.058, 1, 10]} />
      </mesh>
      <mesh ref={elbow} material={mats.jacket}>
        <sphereGeometry args={[0.05, 10, 8]} />
      </mesh>
      <mesh ref={fore} material={mats.sleeveLower}>
        <cylinderGeometry args={[0.042, 0.05, 1, 10]} />
      </mesh>
      <group ref={hand}>
        {/* Manschette */}
        <mesh position={[0, -0.005, 0]} material={mats.shirt}>
          <cylinderGeometry args={[0.045, 0.045, 0.03, 10]} />
        </mesh>
        {/* Handfläche und Finger */}
        <mesh position={[0, 0.055, 0]} scale={[1, 1.25, 0.62]} material={mats.palm ?? mats.skin}>
          <sphereGeometry args={[0.042, 12, 10]} />
        </mesh>
        <mesh position={[0, 0.105, 0.004]} scale={[1, 1, 0.55]} material={mats.skin}>
          <capsuleGeometry args={[0.036, 0.03, 4, 10]} />
        </mesh>
        {/* Lederband am linken Unterarm (nur wenn das Outfit eins hat) */}
        {mats.strap && side === 1 && (
          <mesh position={[0, -0.045, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats.strap}>
            <torusGeometry args={[0.044, 0.009, 6, 16]} />
          </mesh>
        )}
        {/* Daumen */}
        <mesh position={[side * 0.036, 0.05, 0.016]} rotation={[0.3, 0, side * -0.7]} material={mats.skin}>
          <capsuleGeometry args={[0.014, 0.035, 4, 8]} />
        </mesh>
      </group>
    </group>
  );
}

function Hat({ type, mats }) {
  if (type === 0) {
    // Fedora
    return (
      <group position={[0, 0.1, -0.005]} rotation={[-0.08, 0, 0]}>
        <mesh material={mats.hat} castShadow>
          <cylinderGeometry args={[0.235, 0.235, 0.014, 28]} />
        </mesh>
        <mesh position={[0, 0.075, 0]} material={mats.hat}>
          <cylinderGeometry args={[0.13, 0.15, 0.14, 24]} />
        </mesh>
        <mesh position={[0, 0.025, 0]} material={mats.band}>
          <cylinderGeometry args={[0.152, 0.152, 0.035, 24]} />
        </mesh>
      </group>
    );
  }
  if (type === 1) {
    // Melone
    return (
      <group position={[0, 0.095, 0]}>
        <mesh material={mats.hat} castShadow>
          <cylinderGeometry args={[0.2, 0.2, 0.012, 28]} />
        </mesh>
        <mesh position={[0, 0.01, 0]} material={mats.hat}>
          <sphereGeometry args={[0.148, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
        <mesh position={[0, 0.02, 0]} material={mats.band}>
          <cylinderGeometry args={[0.15, 0.15, 0.03, 24]} />
        </mesh>
      </group>
    );
  }
  // ohne Hut: Frisur
  return (
    <group>
      <mesh position={[0, 0.04, -0.008]} scale={[1.05, 1, 1.07]} material={mats.hair}>
        <sphereGeometry args={[0.158, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.43]} />
      </mesh>
      <mesh position={[0, -0.02, -0.06]} scale={[1.02, 1.1, 0.9]} material={mats.hair}>
        <sphereGeometry args={[0.15, 18, 12, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.4]} />
      </mesh>
    </group>
  );
}

// Eigenes Gesicht: Foto vom Server laden (die Versionsnummer steckt in der URL)
function useFaceTexture(roomCode, playerId, version) {
  const [texture, setTexture] = useState(null);
  useEffect(() => {
    if (version == null || !roomCode) {
      setTexture(null);
      return undefined;
    }
    let disposed = false;
    let loaded = null;
    new THREE.TextureLoader().load(`/face/${roomCode}/${encodeURIComponent(playerId)}?v=${version}`, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      loaded = t;
      if (disposed) t.dispose();
      else setTexture(t);
    });
    return () => {
      disposed = true;
      loaded?.dispose();
    };
  }, [roomCode, playerId, version]);
  return texture;
}

// Gewölbte Fläche vorne am Kopf (Kugelausschnitt): die Textur füllt genau diesen Ausschnitt.
// Gesichtsmitte liegt bei phi = π/2 (Blickrichtung +z).
const FACE_PHI = 2.3;
const FACE_THETA_START = Math.PI * 0.15;
const FACE_THETA = Math.PI * 0.7;

export default function Seat({ player, angle, isHost, isMe, selfHolding = false, roomCode }) {
  const skinId = player.skin || null; // geheime Figur oder null
  // Outfit-Skins behalten Kopf, Gesicht und Körperform der normalen Figur
  const outfit = !!SKINS.find((s) => s.id === skinId)?.outfit;
  const fullSkin = skinId && !outfit;
  const modelSkin = !!modelOf(skinId); // Beine kommen aus der Modelldatei
  // Wo der Kopf sitzt (Ziel für Facepalm und Blick); manche Modelle haben das Gesicht höher
  const [headY, headZ] = SKINS.find((s) => s.id === skinId)?.head ?? [HEAD_Y, 0];
  const faceTexture = useFaceTexture(roomCode, player.id, fullSkin ? null : player.face);
  const photo = !!faceTexture;
  // Namensschilder liegen über dem 3D-Bild; beim Ansehen der eigenen Karte ausblenden.
  const [x, , z] = polar(angle, SEAT_RADIUS);
  const head = useRef();
  const body = useRef();
  const monocle = useRef();
  const leftArm = useRef();
  const rightArm = useRef();
  const pose = useRef({ hold: 0, monoOn: false, monoSince: -Infinity });
  // Geste: Emoji-Blase über dem Kopf, solange sie läuft
  const [bubble, setBubble] = useState(null);
  useEffect(() => {
    let timer;
    const off = onEmote((id, type) => {
      if (id !== player.id) return;
      setBubble({ type, key: performance.now() });
      clearTimeout(timer);
      timer = setTimeout(() => setBubble(null), EMOTE_BY_TYPE[type].ms);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [player.id]);
  const monoEye = useRef();
  const chainA = useRef();
  const chainB = useRef();
  const sink = useRef();
  // Kick: lokaler Startzeitpunkt der Höllenfahrt
  const kickStart = useRef(null);
  const grab = useRef();
  if (player.kicked && kickStart.current == null) kickStart.current = performance.now();
  useEffect(() => {
    if (!player.kicked) return;
    shake(isMe ? 0.035 : 0.02, 1400);
    sfx.hell();
  }, [player.kicked, isMe]);

  // Effekte des Hosts
  const smiteAt = fxTime('smite', player.id);
  const poofAt = fxTime('poof', player.id);
  // Flasche vom Barkeeper: Treffer, Sterne und eine Beule
  const bonkHitAt = fxTime('bonk', player.id) + BAR_TIMING.bonkHit * 1000;
  const bonkUntil = useMemo(() => untilFromMs(player.bonkMs ?? 0), [player.bonkMs]);
  const bump = useRef();
  const drinkAt = fxTime('drink', player.id);
  // Reh-Befehl: Ablauf ab dem Befehl, Treffer nach DEER.hit Sekunden
  const deerAt = fxTime('deer', player.id);
  const deerFrom = deerSide(player.id);
  const charredUntil = useMemo(() => untilFromMs(player.charredMs ?? 0), [player.charredMs]);
  const drunkUntil = useMemo(() => untilFromMs(player.drunkMs ?? 0), [player.drunkMs]);
  const [charred, setCharred] = useState(false);
  useEffect(() => {
    const left = charredUntil - performance.now();
    // erst verkohlen, wenn der Blitz eingeschlagen hat
    const delay = Math.max(0, smiteAt + 150 - performance.now());
    if (left <= 0) {
      setCharred(false);
      return undefined;
    }
    const on = setTimeout(() => setCharred(true), delay);
    const off = setTimeout(() => setCharred(false), left);
    return () => {
      clearTimeout(on);
      clearTimeout(off);
    };
  }, [charredUntil, smiteAt]);
  const [smokeTick, setSmokeTick] = useState(0);
  useEffect(() => {
    if (!charred) return undefined;
    setSmokeTick((n) => n + 1);
    const timer = setInterval(() => setSmokeTick((n) => n + 1), 1600);
    return () => clearInterval(timer);
  }, [charred]);
  const handGlass = useRef();
  const drink = (e) => {
    e.stopPropagation();
    socket.emit('player:drink');
  };

  const look = useMemo(() => {
    const h = hashString(player.name, 7);
    return {
      hue: hueFromString(player.name),
      skin: SKIN_TONES[h % SKIN_TONES.length],
      hair: HAIR_COLORS[(h >>> 3) % HAIR_COLORS.length],
      tie: TIE_COLORS[(h >>> 6) % TIE_COLORS.length],
      hat: (h >>> 9) % 3, // 0 Fedora, 1 Melone, 2 Frisur
      mustache: (h >>> 12) % 3 === 0,
    };
  }, [player.name]);

  const cheekMat = useMemo(
    () => {
      // Weicher, runder Verlauf statt harter Fleck
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(255,70,90,1)');
      grad.addColorStop(0.5, 'rgba(255,70,90,0.55)');
      grad.addColorStop(1, 'rgba(255,70,90,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      const map = new THREE.CanvasTexture(c);
      map.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0, depthWrite: false });
    },
    [],
  );
  useEffect(() => () => {
    cheekMat.map?.dispose();
    cheekMat.dispose();
  }, [cheekMat]);
  const mats = useMemo(() => {
    const m = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });
    const base = {
      jacket: m(`hsl(${look.hue}, 38%, 30%)`, { roughness: 0.8 }),
      lapel: m(`hsl(${look.hue}, 38%, 20%)`, { roughness: 0.6 }),
      shirt: m('#ece8de', { roughness: 0.7 }),
      tie: m(look.tie, { roughness: 0.5 }),
      skin: m(look.skin, { roughness: 0.65 }),
      hair: m(look.hair, { roughness: 0.9 }),
      hat: m(`hsl(${(look.hue + 180) % 360}, 12%, 16%)`, { roughness: 0.85 }),
      band: m(look.tie, { roughness: 0.6 }),
      eyeWhite: m('#f6f3ea', { roughness: 0.3 }),
      bump: m('#e8907a', { roughness: 0.45 }),
      pupil: m('#16110d', { roughness: 0.2 }),
      trousers: m('#1c1a22', { roughness: 0.85 }),
      shoe: m('#0d0b0a', { roughness: 0.4 }),
      brass: m('#c9a050', { metalness: 0.85, roughness: 0.25 }),
      glass: new THREE.MeshStandardMaterial({
        color: '#cfe8ff',
        transparent: true,
        opacity: 0.25,
        roughness: 0.05,
        metalness: 0.3,
        depthWrite: false,
      }),
      chairWood: m('#3b2418', { roughness: 0.55 }),
      chairCushion: m('#6e1a1d', { roughness: 0.9 }),
    };
    base.sleeveLower = base.jacket;
    base.shin = base.trousers;
    const extra = makeSkinMats(skinId);
    if (extra.sleeveLower === null) extra.sleeveLower = base.skin; // hochgekrempelte Ärmel
    return { ...base, ...extra };
  }, [look, skinId]);

  // Abwesende Spieler halb durchsichtig (wer gerade gekickt wird, bleibt sichtbar)
  const present = player.connected || !!player.kicked;
  useEffect(() => {
    for (const [key, material] of Object.entries(mats)) {
      if (key === 'glass' || key.startsWith('chair') || !material) continue;
      material.transparent = !present;
      material.opacity = present ? 1 : 0.35;
      material.needsUpdate = true;
    }
  }, [mats, present]);
  // Verkohlt nach einem Blitz: alles fast schwarz
  useEffect(() => {
    for (const [key, material] of Object.entries(mats)) {
      if (key === 'glass' || key.startsWith('chair') || !material.color) continue;
      material.userData.base ??= material.color.clone();
      material.color.copy(material.userData.base);
      if (charred) material.color.lerp(CHAR_COLOR, 0.85);
    }
  }, [mats, charred]);
  useEffect(() => () => Object.values(mats).forEach((material) => material.dispose()), [mats]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 1 / 30);
    if (!head.current || !leftArm.current || !rightArm.current) return;
    const state = player.connected ? looks.get(player.id) : null;
    const p = pose.current;
    const now = performance.now();
    const kickT = kickStart.current == null ? null : (now - kickStart.current) / 1000;
    const depth = kickT == null ? 0 : sinkDepth(kickT);
    const grip = kickT == null ? 0 : gripAmount(kickT);
    // Größe (geschrumpft / riesig), weich überblendet
    p.scale = THREE.MathUtils.damp(p.scale ?? 1, SIZE_SCALE[player.size] ?? 1, 5, delta);
    const sc = p.scale;
    // Beschwipst: schwanken
    const drunkFade = Math.min(1, Math.max(0, (drunkUntil - now) / 3000));
    const level = Math.max(1, player.drunkLevel ?? 0);
    // Schwanken wird mit jedem Shot stärker (bis Stufe 5)
    const drunk = drunkFade * drunkStrength(level);
    // Rote Wangen: je mehr Shots, desto röter; blassen am Ende aus
    cheekMat.opacity = drunkFade * Math.min(0.85, 0.3 + level * 0.11);
    if (sink.current) {
      sink.current.position.y = -depth;
      sink.current.visible = depth < 3.5;
      sink.current.scale.setScalar(sc);
      // zappeln, solange er sich noch festhält
      sink.current.rotation.z =
        (kickT == null ? 0 : Math.sin(kickT * 23) * 0.06 * Math.min(1, depth * 6)) + Math.sin(now / 650) * 0.07 * drunk;
    }
    // Türsteher-Suplex nach der Abstimmung
    if (grab.current) {
      const sp = fx.suplex;
      suplexPose(sp && sp.id === player.id ? (now - sp.start) / 1000 : -1, grab.current);
      deerKnock((now - deerAt) / 1000, deerFrom, grab.current);
    }
    const drinkRaw = (now - drinkAt) / 1000;
    const drinking = drinkRaw >= 0 && drinkRaw < DRINK_SECONDS;
    const drinkT = drinkRaw * DRINK_PACE; // Ablauf wie vorher, nur langsamer
    if (kickT != null && kickT < KICK_SECONDS + 0.5) {
      const [wx, , wz] = polar(angle, SEAT_RADIUS);
      // Glut-Licht des Lochs (in Richtung Tisch versetzt, wie das Loch selbst)
      fx.hell.x = wx - Math.sin(angle) * 0.12;
      fx.hell.z = wz - Math.cos(angle) * 0.12;
      fx.hell.strength = holeOpen(kickT);
    }

    if (!isMe) {
      const yaw = state ? state.yaw : 0;
      const pitch = state ? LOOK_BASE_PITCH + state.pitch : LOOK_BASE_PITCH;
      // Kamera-Pitch nach oben = positiv; Kopf nach vorn neigen = positive X-Drehung
      head.current.rotation.y = THREE.MathUtils.damp(head.current.rotation.y, yaw * 0.75, 8, delta);
      head.current.rotation.x -= p.emoHead ?? 0; // Gesten-Neigung vom letzten Bild wieder abziehen
      p.emoHead = 0;
      head.current.rotation.x = THREE.MathUtils.damp(head.current.rotation.x, -pitch * 0.8, 8, delta);
      body.current.rotation.y = THREE.MathUtils.damp(body.current.rotation.y, yaw * 0.3, 6, delta);
    }
    head.current.rotation.z = Math.sin(now / 480) * 0.16 * drunk;
    // Treffer: Kopf zuckt, Beule wächst und bleibt, bis der Barkeeper wieder bedient
    const sinceHit = now - bonkHitAt;
    if (sinceHit >= 0 && sinceHit < 600) head.current.rotation.x += 0.5 * Math.exp(-sinceHit / 120) * Math.min(1, delta * 20);
    if (bump.current) {
      const showBump = sinceHit >= 0 && now < bonkUntil;
      bump.current.visible = showBump;
      if (showBump) {
        const g = Math.min(1, sinceHit / 180);
        bump.current.scale.setScalar(g * (1 + 0.25 * Math.sin(Math.min(1, sinceHit / 400) * Math.PI)));
      }
    }

    // Eigener Zustand kommt direkt aus der App, der der anderen über die Blick-Updates.
    const holding = isMe ? selfHolding : state?.holding === true;
    const zooming = !isMe && !holding && state?.zoom === true;
    p.hold = THREE.MathUtils.damp(p.hold, holding ? 1 : 0, 6, delta);
    // Monokel: einsetzen (Hand hoch und wieder runter), beim Aufhören fällt es raus und baumelt am Kettchen
    if (zooming !== p.monoOn) {
      p.monoOn = zooming;
      p.monoSince = now;
    }
    const monoT = (now - p.monoSince) / 1000;
    const monoIn = p.monoOn ? monoT : Infinity;
    const monoOut = !p.monoOn ? monoT : Infinity;
    // Hand holt das Monokel an der Brust (0-0.3 s), führt es zum Auge (0.3-0.65 s), geht wieder runter (0.75-1.15 s)
    const ss = THREE.MathUtils.smoothstep;
    const monoGrab = p.monoOn ? ss(monoIn, 0, 0.3) * (1 - ss(monoIn, 0.3, 0.65)) : 0;
    const monoReach = p.monoOn ? ss(monoIn, 0.3, 0.65) * (1 - ss(monoIn, 0.75, 1.15)) : 0;
    // Rausnehmen: Hand hoch zum Auge (0-0.35 s), mit dem Monokel runter zur Brust (0.35-0.75 s), zurück (0.75-1.1 s)
    const outReach = !p.monoOn ? ss(monoOut, 0, 0.35) * (1 - ss(monoOut, 0.35, 0.75)) : 0;
    const outLower = !p.monoOn ? ss(monoOut, 0.35, 0.75) * (1 - ss(monoOut, 0.75, 1.1)) : 0;

    // All-in: nach vorne lehnen und mit beiden Händen die Chips in die Mitte schieben
    const ai = allIns.get(player.id);
    const aiT = ai ? (now - ai.at) / 1000 : Infinity;
    const aiEnd = ai?.flick ? 2.1 : 1.6;
    const lean = aiT < aiEnd ? ss(aiT, 0, 0.35) * (1 - ss(aiT, aiEnd - 0.5, aiEnd)) : 0;
    body.current.rotation.x = lean * 0.25;
    head.current.position.z = headZ + lean * 0.36;
    head.current.position.y = headY - lean * 0.05;

    // Geste (Winken, Zeigen …): Hüllkurve rein/raus, Kopf macht mit
    const emo = player.kicked ? null : activeEmote(player.id, now);
    const emoW = emo ? ss(emo.t, 0, 0.28) * (1 - ss(emo.t, emo.dur - 0.35, emo.dur)) : 0;
    const emoYaw = emo ? (isMe ? fx.myYaw ?? emo.yaw : emo.yaw) : 0;
    if (emo && !isMe) {
      if (emo.type === 'facepalm') p.emoHead = 0.4 * ss(emo.t, 0.2, 0.55) * emoW;
      if (emo.type === 'slam') p.emoHead = 0.15 * ss(emo.t, 0.3, SLAM_HIT) * emoW;
      if (emo.type === 'shrug') head.current.rotation.z += 0.16 * emoW;
      head.current.rotation.x += p.emoHead ?? 0;
    }
    if (emo?.type === 'slam') body.current.rotation.x += 0.12 * ss(emo.t, 0.3, SLAM_HIT) * emoW;

    head.current.updateMatrix();
    body.current.updateMatrix();
    const holdTarget = isMe ? LAP_HAND : HOLD_HAND;
    for (const [arm, side] of [
      [leftArm.current, 1],
      [rightArm.current, -1],
    ]) {
      tmp.shoulder.set(SHOULDER.x * side, SHOULDER.y, SHOULDER.z).applyMatrix4(body.current.matrix);
      tmp.hand.set(REST_HAND.x * side, REST_HAND.y, REST_HAND.z);
      tmp.a.set(holdTarget.x * side, holdTarget.y, holdTarget.z);
      tmp.hand.lerp(tmp.a, p.hold);
      // Ab und zu kurz mit den Fingern tippen, damit die Hände nicht festgeklebt wirken
      const tap = Math.max(0, Math.sin(now / 260 + side * 1.7 + angle * 3) - 0.7) * 0.02;
      tmp.hand.y += tap * (1 - p.hold);
      // Ziele oben sind in Sitz-Koordinaten; die Figur ist skaliert
      tmp.hand.divideScalar(sc);
      if (aiT < aiEnd) {
        const grab = ss(aiT, 0, 0.3) * (1 - ss(aiT, 1.05, 1.5));
        const push = ss(aiT, 0.35, 1.0);
        tmp.a.set(0.33 + side * 0.09, TABLE_TOP + 0.05, 1.02);
        tmp.b.set(0.05 + side * 0.09, TABLE_TOP + 0.05, 1.62);
        tmp.a.lerp(tmp.b, push).divideScalar(sc);
        tmp.hand.lerp(tmp.a, grab);
        if (ai.flick && side === 1) {
          // liegen gebliebener Chip: hinlangen und schnippen
          const reach = ss(aiT, 1.25, 1.45) * (1 - ss(aiT, 1.7, 2.0));
          const snap = ss(aiT, 1.5, 1.56);
          tmp.a.set(0.36, TABLE_TOP + 0.04 + snap * 0.03, 0.98 + snap * 0.1).divideScalar(sc);
          tmp.hand.lerp(tmp.a, reach);
        }
      }
      if (side === -1 && drinking) {
        // Glas greifen, zum Mund führen, kippen, zurück
        tmp.a.copy(SHOT_POS(0)).divideScalar(sc);
        tmp.a.y += 0.05 / sc;
        tmp.b.copy(MOUTH).applyMatrix4(head.current.matrix);
        const toGlass = THREE.MathUtils.smoothstep(drinkT, 0, 0.4) * (1 - THREE.MathUtils.smoothstep(drinkT, 0.4, 0.8));
        const toMouth = THREE.MathUtils.smoothstep(drinkT, 0.4, 0.8) * (1 - THREE.MathUtils.smoothstep(drinkT, 1.35, 1.9));
        tmp.hand.lerp(tmp.a, toGlass);
        tmp.hand.lerp(tmp.b, toMouth);
      }
      if (side === -1 && (monoGrab > 0.001 || monoReach > 0.001)) {
        // zuerst zum Monokel, das an der Brust am Kettchen hängt …
        tmp.b.copy(CHAIN_ANCHOR).applyMatrix4(body.current.matrix).add(tmp.c.set(0.02, -0.2, 0.06));
        tmp.hand.lerp(tmp.b, monoGrab);
        // … dann damit hoch zum Auge
        tmp.b.copy(MONOCLE_GRIP).applyMatrix4(head.current.matrix);
        tmp.hand.lerp(tmp.b, monoReach);
      }
      if (side === -1 && (outReach > 0.001 || outLower > 0.001)) {
        // Monokel mit der Hand aus dem Auge nehmen …
        tmp.b.copy(MONOCLE_GRIP).applyMatrix4(head.current.matrix);
        tmp.hand.lerp(tmp.b, outReach);
        // … und runter zur Brust bringen
        tmp.b.copy(CHAIN_ANCHOR).applyMatrix4(body.current.matrix).add(tmp.c.set(0.02, -0.2, 0.06));
        tmp.hand.lerp(tmp.b, outLower);
      }
      if (kickT != null && kickT > 0.4) {
        // An der Tischkante festkrallen (bleibt in der Welt stehen, während der Körper sinkt) …
        tmp.a.set(REST_HAND.x * side * 1.3, REST_HAND.y + depth, REST_HAND.z + 0.04).divideScalar(sc);
        // … danach nach oben ins Leere greifen
        tmp.b.set(side * 0.3, 1.95 + Math.sin(kickT * 17 + side) * 0.06, 0.25);
        tmp.b.lerp(tmp.a, grip);
        tmp.hand.lerp(tmp.b, Math.min(1, (kickT - 0.4) * 4));
      }
      if (emoW > 0.001) {
        const t = emo.t;
        let w = 0;
        if (emo.type === 'wave' && side === -1) {
          tmp.b.set(-0.34 + Math.sin(t * 13) * 0.08, 1.8, 0.24);
          w = emoW;
        } else if (emo.type === 'point' && side === -1) {
          tmp.b.set(-SHOULDER.x + Math.sin(emoYaw) * 0.62, 1.33, SHOULDER.z + Math.cos(emoYaw) * 0.62);
          w = emoW;
        } else if (emo.type === 'thumbs' && side === -1) {
          tmp.b.set(-0.15, 1.4 + Math.sin(ss(t, 0.25, 0.5) * Math.PI) * 0.05, 0.44);
          w = emoW;
        } else if (emo.type === 'facepalm' && side === -1) {
          tmp.c.set(0.0, 0.03, 0.2).applyMatrix4(head.current.matrix);
          tmp.b.copy(tmp.c).multiplyScalar(sc);
          w = emoW * ss(t, 0.05, 0.4);
        } else if (emo.type === 'shrug') {
          tmp.b.set(side * 0.42, 1.06 + Math.sin(ss(t, 0.2, 0.6) * Math.PI) * 0.06, 0.32);
          w = emoW;
        } else if (emo.type === 'slam' && side === -1) {
          // Faust hoch … und runter auf den Tisch
          tmp.b.set(-0.2, 1.48, 0.5);
          tmp.c.set(-0.2, TABLE_TOP + 0.04, 0.72);
          tmp.b.lerp(tmp.c, ss(t, 0.3, SLAM_HIT));
          w = ss(t, 0, 0.28) * (1 - ss(t, 1.0, emo.dur));
        } else if (emo.type === 'clap') {
          let d = Infinity;
          for (const c of CLAP_TIMES) d = Math.min(d, Math.abs(t - c));
          const sep = 0.03 + Math.min(1, d / 0.14) * 0.11;
          tmp.b.set(side * sep, 1.22, 0.44);
          w = emoW;
        }
        if (w > 0.001) tmp.hand.lerp(tmp.b.divideScalar(sc), w);
      }
      solveArm(arm, tmp.shoulder, tmp.hand, side);
    }

    // Glas in der Hand beim Trinken
    if (handGlass.current) {
      handGlass.current.visible = drinking && drinkT > 0.35 && drinkT < 1.6;
      if (handGlass.current.visible) {
        handGlass.current.position.copy(rightArm.current.hand.position);
        handGlass.current.position.y += 0.02;
        // am Mund kippen
        handGlass.current.rotation.x = 1.6 * THREE.MathUtils.smoothstep(drinkT, 0.75, 1.0) * (1 - THREE.MathUtils.smoothstep(drinkT, 1.25, 1.45));
      }
    }

    // Monokel: kommt mit der Hand hoch, bleibt danach allein im Auge (das Auge wirkt dahinter vergrößert).
    if (monocle.current) {
      const m = monocle.current;
      const inEye = p.monoOn && monoIn >= 0.65;
      const carried = p.monoOn && monoIn >= 0.22 && monoIn < 0.65;
      const waiting = p.monoOn && monoIn < 0.22; // hängt noch an der Brust, die Hand kommt
      const falling = monoOut < MONO_OUT;
      m.visible = p.monoOn || falling;
      tmp.anchor.copy(CHAIN_ANCHOR).applyMatrix4(body.current.matrix);
      if (waiting) {
        m.position.copy(tmp.anchor).add(tmp.c.set(0, -0.13, 0.03));
        m.rotation.set(0.3, 0, 0);
        m.scale.setScalar(ss(monoIn, 0, 0.12));
      } else if (carried) {
        // zwischen den Fingerspitzen, kurz vor dem Auge sanft an seinen Platz
        const hand = rightArm.current.hand;
        tmp.a.set(0, 0.12, 0.02).applyQuaternion(hand.quaternion).add(hand.position);
        tmp.b.copy(MONOCLE_EYE).applyMatrix4(head.current.matrix);
        m.position.lerpVectors(tmp.a, tmp.b, ss(monoIn, 0.45, 0.65));
        m.quaternion.copy(head.current.quaternion);
        m.scale.setScalar(1);
      } else if (inEye) {
        m.position.copy(MONOCLE_EYE).applyMatrix4(head.current.matrix);
        m.quaternion.copy(head.current.quaternion);
        m.scale.setScalar(1);
      } else if (falling && monoOut < 0.75) {
        // bleibt im Auge, bis die Hand da ist, dann zwischen den Fingern mit nach unten
        const hand = rightArm.current.hand;
        tmp.a.copy(MONOCLE_EYE).applyMatrix4(head.current.matrix);
        tmp.b.set(0, 0.12, 0.02).applyQuaternion(hand.quaternion).add(hand.position);
        m.position.lerpVectors(tmp.a, tmp.b, ss(monoOut, 0.3, 0.42));
        m.quaternion.copy(head.current.quaternion);
        m.scale.setScalar(1);
      } else if (falling) {
        // losgelassen: hängt am Kettchen, pendelt kurz aus und wird weggesteckt
        const k = monoOut - 0.75;
        const hand = rightArm.current.hand;
        tmp.a.set(0, 0.12, 0.02).applyQuaternion(hand.quaternion).add(hand.position);
        tmp.b.copy(tmp.anchor).add(tmp.c.set(0, -0.13, 0.03));
        m.position.lerpVectors(tmp.a, tmp.b, bounceOut(Math.min(1, k / 0.3)));
        const swing = Math.sin(k * 11) * Math.exp(-k * 3) * Math.min(1, k / 0.2);
        m.position.x += swing * 0.025;
        m.rotation.set(0.3, 0, swing * 0.5);
        m.scale.setScalar(1 - THREE.MathUtils.smoothstep(monoOut, MONO_OUT - 0.35, MONO_OUT));
      }
      // Kettchen vom Revers zum Monokel, leicht durchhängend
      const chainOn = m.visible;
      chainA.current.visible = chainOn;
      chainB.current.visible = chainOn;
      if (chainOn) {
        tmp.c.set(-0.03, -0.035, 0).multiplyScalar(m.scale.x).applyQuaternion(m.quaternion).add(m.position);
        tmp.sag.lerpVectors(tmp.c, tmp.anchor, 0.5);
        tmp.sag.y -= inEye ? 0.06 : 0.015;
        tmp.sag.z += 0.03;
        placeSegment(chainA.current, tmp.c, tmp.sag);
        placeSegment(chainB.current, tmp.sag, tmp.anchor);
      }
    }
    if (monoEye.current) {
      // Lupen-Effekt: das Auge hinter dem Glas wirkt größer
      const big = p.monoOn ? ss(monoIn, 0.55, 0.75) : 1 - ss(monoOut, 0.3, 0.42);
      monoEye.current.scale.setScalar(1 + 0.45 * big);
    }
  });

  return (
    <group position={[x, 0, z]} rotation={[0, angle + Math.PI, 0]}>
      {player.kicked && <HellPit start={kickStart.current} sparks={!isMe} />}
      {/* Blitz und Rauchwolke (Größe ändern, Plätze tauschen) */}
      {Number.isFinite(smiteAt) && <Bolt start={smiteAt} bottom={HEAD_Y * (SIZE_SCALE[player.size] ?? 1) + 0.15} />}
      <Smoke trigger={poofAt} y={0.9} size={1.3} />
      {Number.isFinite(deerAt) && <Deer key={deerAt} start={deerAt} side={deerFrom} />}
      {/* Shots auf dem Tisch: wer einen hat, kann ihn anklicken und trinken */}
      {Array.from({ length: player.kicked ? 0 : player.shots ?? 0 }, (_, i) => (
        <ShotGlass key={i} position={SHOT_POS(i).toArray()} onClick={isMe ? drink : undefined} />
      ))}
      <group ref={sink}>
      <group ref={handGlass} visible={false}>
        <ShotGlass position={[0, -0.03, 0]} />
      </group>
      {charred && <Smoke trigger={smokeTick} y={HEAD_Y + 0.25} size={0.35} />}
      {Number.isFinite(bonkHitAt) && <DizzyStars hitAt={bonkHitAt} y={HEAD_Y + 0.24} />}
      {/* Stuhl mit Lehne */}
      <mesh position={[0, 0.6, -0.02]} material={mats.chairCushion} castShadow>
        <cylinderGeometry args={[0.24, 0.24, 0.08, 24]} />
      </mesh>
      <mesh position={[0, 0.55, -0.02]} material={mats.chairWood}>
        <cylinderGeometry args={[0.26, 0.26, 0.04, 24]} />
      </mesh>
      <mesh position={[0, 0.28, -0.02]} material={mats.chairWood}>
        <cylinderGeometry args={[0.035, 0.08, 0.52, 10]} />
      </mesh>
      <mesh position={[0, 0.02, -0.02]} material={mats.chairWood}>
        <cylinderGeometry args={[0.22, 0.24, 0.04, 20]} />
      </mesh>
      <mesh position={[0, 0.98, -0.25]} rotation={[-0.12, 0, 0]} material={mats.chairWood} castShadow>
        <boxGeometry args={[0.46, 0.62, 0.05]} />
      </mesh>
      <mesh position={[0, 0.98, -0.22]} rotation={[-0.12, 0, 0]} material={mats.chairCushion}>
        <boxGeometry args={[0.38, 0.52, 0.03]} />
      </mesh>

      {/* Alles außer dem Stuhl: kann vom Türsteher gepackt (oder vom Reh umgerannt) werden */}
      <group ref={grab}>
      {Number.isFinite(deerAt) && <DizzyStars hitAt={deerAt + DEER.hit * 1000} y={HEAD_Y + 0.24} />}
      {/* Monokel mit Kettchen (Position pro Frame: in der Hand, dann vor dem Auge) */}
      <group ref={monocle} visible={false}>
        <mesh position={[0, 0, 0]} material={mats.brass}>
          <torusGeometry args={[0.034, 0.0045, 8, 24]} />
        </mesh>
        <mesh position={[0, 0, 0]} material={mats.glass}>
          <circleGeometry args={[0.032, 20]} />
        </mesh>
      </group>
      <mesh ref={chainA} material={mats.brass} visible={false}>
        <cylinderGeometry args={[0.0018, 0.0018, 1, 4]} />
      </mesh>
      <mesh ref={chainB} material={mats.brass} visible={false}>
        <cylinderGeometry args={[0.0018, 0.0018, 1, 4]} />
      </mesh>

      {/* Arme und Hände (auch in der Ego-Perspektive sichtbar) */}
      <Arm armRef={leftArm} mats={mats} side={1} />
      <Arm armRef={rightArm} mats={mats} side={-1} />

      {/* Vom Rest sieht man sich in der Ego-Perspektive selbst nicht. */}
      <group visible={!isMe}>
        {/* Beine */}
        {modelSkin && <ModelSkinPart id={skinId} group="legs" mats={mats} />}
        {!modelSkin && [-1, 1].map((side) => (
          <group key={side}>
            <mesh position={[side * 0.1, 0.68, 0.16]} rotation={[Math.PI / 2, 0, 0]} material={mats.trousers}>
              <capsuleGeometry args={[0.07, 0.3, 4, 10]} />
            </mesh>
            <mesh position={[side * 0.1, 0.36, 0.36]} material={mats.shin}>
              <capsuleGeometry args={[0.06, 0.55, 4, 10]} />
            </mesh>
            <mesh position={[side * 0.1, 0.04, 0.42]} scale={[1, 0.6, 1.6]} material={mats.shoe}>
              <sphereGeometry args={[0.065, 12, 8]} />
            </mesh>
          </group>
        ))}

        {outfit && <AgentLegs mats={mats} />}
        <group ref={body}>
          {fullSkin ? (
            <SkinBody id={skinId} mats={mats} />
          ) : outfit ? (
            <AgentBody mats={mats} shoulder={SHOULDER} />
          ) : (
            <>
          {/* Oberkörper im Sakko */}
          <mesh position={[0, 1.0, 0]} scale={[1, 1, 0.72]} material={mats.jacket} castShadow>
            <capsuleGeometry args={[0.2, 0.36, 6, 16]} />
          </mesh>
          {/* Hemd-Ausschnitt, Revers, Krawatte, Knöpfe */}
          <mesh position={[0, 1.15, 0.143]} rotation={[-0.08, 0, Math.PI]} material={mats.shirt}>
            <circleGeometry args={[0.085, 3]} />
          </mesh>
          {[-1, 1].map((side) => (
            <mesh
              key={side}
              position={[side * 0.065, 1.12, 0.146]}
              rotation={[-0.08, 0, side * 0.35 + Math.PI]}
              material={mats.lapel}
            >
              <circleGeometry args={[0.07, 3]} />
            </mesh>
          ))}
          <mesh position={[0, 1.13, 0.152]} rotation={[-0.08, 0, 0]} material={mats.tie}>
            <boxGeometry args={[0.03, 0.14, 0.008]} />
          </mesh>
          <mesh position={[0, 1.2, 0.154]} rotation={[-0.08, 0, Math.PI / 4]} material={mats.tie}>
            <boxGeometry args={[0.03, 0.03, 0.012]} />
          </mesh>
          {[0.98, 0.9].map((y) => (
            <mesh key={y} position={[0, y, 0.148]} material={mats.brass}>
              <sphereGeometry args={[0.011, 8, 6]} />
            </mesh>
          ))}
          {/* Schultern */}
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * SHOULDER.x, SHOULDER.y, SHOULDER.z - 0.04]} material={mats.jacket}>
              <sphereGeometry args={[0.075, 12, 10]} />
            </mesh>
          ))}
          {/* Hals mit Kragen */}
          <mesh position={[0, 1.36, 0]} material={mats.skin}>
            <cylinderGeometry args={[0.055, 0.065, 0.12, 12]} />
          </mesh>
          <mesh position={[0, 1.31, 0]} material={mats.shirt}>
            <cylinderGeometry args={[0.075, 0.08, 0.05, 14]} />
          </mesh>
            </>
          )}
        </group>

        <group ref={head} position={[0, headY, headZ]}>
          {/* Beule nach dem Flaschenwurf */}
          <mesh ref={bump} position={[0.035, 0.15, 0.03]} visible={false} material={mats.bump}>
            <sphereGeometry args={[0.04, 12, 10]} />
          </mesh>
          {fullSkin ? (
            <SkinHead id={skinId} mats={mats} />
          ) : (
            <>
          <mesh scale={[0.95, 1.05, 1]} material={mats.skin} castShadow>
            <sphereGeometry args={[0.155, 24, 18]} />
          </mesh>
          {/* Ohren */}
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * 0.148, 0, -0.01]} scale={[0.45, 1, 0.75]} material={mats.skin}>
              <sphereGeometry args={[0.035, 10, 8]} />
            </mesh>
          ))}
          {/* Eigenes Foto als Gesicht */}
          {photo && (
            <mesh scale={[0.95, 1.05, 1]}>
              <sphereGeometry
                args={[0.1585, 32, 24, Math.PI / 2 - FACE_PHI / 2, FACE_PHI, FACE_THETA_START, FACE_THETA]}
              />
              <meshStandardMaterial
                map={faceTexture}
                color={charred ? '#2e2220' : '#ffffff'}
                transparent
                alphaTest={0.02}
                roughness={0.7}
                opacity={present ? 1 : 0.35}
              />
            </mesh>
          )}
          {/* Augen mit Pupillen und Brauen */}
          {!photo && [-1, 1].map((side) => (
            <group key={side} ref={side === -1 ? monoEye : undefined} position={[side * 0.058, 0.035, 0.132]}>
              <mesh scale={[1, 1.15, 0.6]} material={mats.eyeWhite}>
                <sphereGeometry args={[0.026, 12, 10]} />
              </mesh>
              <mesh position={[0, 0, 0.014]} material={mats.pupil}>
                <sphereGeometry args={[0.012, 10, 8]} />
              </mesh>
              <mesh position={[0, 0.045, 0.005]} rotation={[0, 0, side * -0.12]} material={mats.hair}>
                <boxGeometry args={[0.055, 0.011, 0.012]} />
              </mesh>
            </group>
          ))}
          {/* Nase */}
          {!photo && <mesh position={[0, -0.005, 0.158]} scale={[0.8, 1.1, 1]} material={mats.skin}>
            <sphereGeometry args={[0.024, 10, 8]} />
          </mesh>}
          {/* Mund oder Schnurrbart */}
          {photo ? null : look.mustache ? (
            <mesh position={[0, -0.05, 0.145]} rotation={[0, 0, Math.PI / 2]} scale={[0.45, 1, 0.5]} material={mats.hair}>
              <capsuleGeometry args={[0.018, 0.06, 4, 8]} />
            </mesh>
          ) : (
            <mesh position={[0, -0.065, 0.142]} material={mats.lapel}>
              <boxGeometry args={[0.05, 0.008, 0.006]} />
            </mesh>
          )}
          {/* Rote Wangen nach einem Shot */}
          {[-1, 1].map((side) => (
            <mesh
              key={`cheek${side}`}
              position={[side * 0.084, -0.028, 0.129]}
              rotation={[0.1, side * 0.6, 0]}
              material={cheekMat}
              renderOrder={2}
            >
              <planeGeometry args={[0.075, 0.055]} />
            </mesh>
          ))}
          {/* Bei Foto keine aufgesetzte Frisur (die Haare sind meist im Bild), Hüte bleiben */}
          {outfit ? <AgentHair mats={mats} /> : !(photo && look.hat === 2) && <Hat type={look.hat} mats={mats} />}
            </>
          )}

        </group>

        {!isMe && bubble && !player.kicked && (
          <Html key={bubble.key} position={[0, 2.32, 0]} center zIndexRange={[11, 0]}>
            <div className="emote-bubble">{EMOTE_BY_TYPE[bubble.type].icon}</div>
          </Html>
        )}
        {!isMe && !selfHolding && !player.kicked && (
          <Html position={[0, 2.0, 0]} center zIndexRange={[10, 0]}>
            <div className={`nameplate ${player.connected ? '' : 'offline'}`}>
              {isHost && '👑 '}
              {player.name}
            </div>
          </Html>
        )}
      </group>
      </group>
      </group>
    </group>
  );
}
