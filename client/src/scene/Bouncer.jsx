import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SEAT_RADIUS, polar } from '../layout.js';
import { fx, shake } from '../fx.js';
import { sfx } from '../sound.js';

// Gag nach der Abstimmung: Ein Casino-Türsteher (eigene Figur) bricht durch die Wand,
// schnappt sich den erwischten Impostor und legt ihn per Suplex auf den Boden.
// Alle Zeiten in Sekunden ab Beginn des Gags.
export const BOUNCER = {
  crash: 0,
  walkIn: [1.0, 2.6],
  grab: [2.6, 3.2],
  arc: [3.2, 3.9], // Suplex
  slam: 3.9,
  lie: [4.5, 7.0], // Opfer liegt
  back: 7.2, // Opfer sitzt wieder
  walkOut: [5.8, 8.2],
  end: 10,
};

const HALF = 6.5; // Raumgröße wie in Room.jsx
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ss = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

// --- Pose des Opfers im Sitz-Koordinatensystem (z zeigt zum Tisch, −z nach hinten) ----
// Der Türsteher steht 0,72 hinter dem Sitz; seine Hüfte (Drehpunkt des Oberkörpers) ist C.
const C = new THREE.Vector3(0, 0.95 * 1.3, -0.72);
// Angehoben: Rücken an seiner Brust, Kopf über seinem Kopf (sonst fliegt man durch ihn hindurch)
const O1 = new THREE.Vector3(0, 0.9, -0.22);
const TH1 = -0.15;
const ARCH = -2.7; // so weit kippt der Türsteher nach hinten (Brücke) – das Opfer klebt an ihm
const TH_END = TH1 + ARCH;
const HEAD = new THREE.Vector3(0, 1.55, 0.05);
const tv = new THREE.Vector3();
const tq = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
// In der Brücke schiebt er die Hüfte nach vorn und runter – das Opfer wandert mit
const BRIDGE = new THREE.Vector3(0, -0.12 * 1.3, 0.1 * 1.3);
function arcPos(th, out) {
  const a = th - TH1;
  out.copy(O1).sub(C).applyAxisAngle(X, a).add(C).addScaledVector(BRIDGE, Math.min(1, Math.max(0, a / ARCH)));
  return out;
}
// Höhenkorrektur, damit der Kopf am Ende des Bogens knapp über dem Boden ist
const END_CORR = (() => {
  const p = arcPos(TH_END, new THREE.Vector3());
  const head = HEAD.clone().applyAxisAngle(X, TH_END).add(p);
  return 0.12 - head.y;
})();
// liegt danach hinter dem Türsteher (nicht in seinen Beinen)
const LIE_POS = new THREE.Vector3(0, 0.2, -1.2);
const LIE_TH = -Math.PI / 2;

/** Wie weit ist der Türsteher nach hinten gekippt? Gleiche Kurve für ihn und das Opfer. */
export function suplexArch(t) {
  if (t < BOUNCER.arc[0]) return 0;
  if (t < BOUNCER.slam) return ARCH * ss(BOUNCER.arc[0], BOUNCER.arc[1], t) ** 1.3;
  // nach dem Aufprall richtet er sich wieder auf
  return ARCH * (1 - ss(BOUNCER.slam + 0.15, BOUNCER.slam + 0.75, t));
}

/**
 * Wo ist das Opfer gerade? Schreibt Position und Drehung (um x) in group.
 * Gibt false zurück, wenn der Gag für diese Zeit keine Pose vorgibt.
 */
export function suplexPose(t, group) {
  if (t < BOUNCER.grab[0] || t >= BOUNCER.back) {
    group.position.set(0, 0, 0);
    group.rotation.set(0, 0, 0);
    return false;
  }
  let th;
  if (t < BOUNCER.grab[1]) {
    const k = ss(BOUNCER.grab[0], BOUNCER.grab[1], t);
    tv.set(0, 0, 0).lerp(O1, k);
    tv.x += Math.sin(t * 40) * 0.02 * k; // zappeln
    th = TH1 * k;
  } else if (t < BOUNCER.slam) {
    th = TH1 + suplexArch(t);
    arcPos(th, tv);
    // erst gegen Ende ein Stück runter, damit der Kopf am Boden ankommt
    tv.y += END_CORR * ss(BOUNCER.arc[0], BOUNCER.arc[1], t) ** 3;
  } else if (t < BOUNCER.lie[0]) {
    // nach dem Aufprall auf den Rücken kippen
    const k = ss(BOUNCER.slam + 0.05, BOUNCER.lie[0], t);
    arcPos(TH_END, tv);
    tv.y += END_CORR;
    tv.lerp(LIE_POS, k);
    th = lerp(TH_END, LIE_TH, k);
  } else {
    tv.copy(LIE_POS);
    th = LIE_TH;
    // Beine zucken noch etwas
    tv.y += Math.max(0, Math.sin(t * 9)) * 0.015 * (1 - ss(BOUNCER.lie[0], BOUNCER.lie[1], t));
  }
  group.position.copy(tv);
  group.rotation.set(th, 0, 0);
  return true;
}

// --- Loch in der Wand -------------------------------------------------------
function wallHit(angle) {
  const sx = Math.sin(angle);
  const cz = Math.cos(angle);
  const t = HALF / Math.max(Math.abs(sx), Math.abs(cz));
  const onX = Math.abs(sx) > Math.abs(cz);
  const point = new THREE.Vector3(sx * t, 0, cz * t);
  // Normale zeigt in den Raum
  const normal = onX ? new THREE.Vector3(-Math.sign(sx), 0, 0) : new THREE.Vector3(0, 0, -Math.sign(cz));
  return { point, normal };
}

let skyTex = null;
function getSkyTexture() {
  if (skyTex) return skyTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#7cc4ff');
  gr.addColorStop(0.62, '#d6efff');
  gr.addColorStop(0.63, '#b9b2a4');
  gr.addColorStop(1, '#8e8778');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  // Häuser gegenüber
  const houses = ['#e6b98a', '#d9897a', '#f0d6a0', '#a9c7b5', '#e8a48c'];
  let x = -10;
  let i = 0;
  while (x < 260) {
    const w = 40 + (i * 37) % 30;
    const h = 60 + (i * 53) % 50;
    g.fillStyle = houses[i % houses.length];
    g.fillRect(x, 160 - h, w, h);
    g.fillStyle = 'rgba(60,80,110,0.55)';
    for (let wy = 160 - h + 10; wy < 150; wy += 18) for (let wx = x + 6; wx < x + w - 8; wx += 14) g.fillRect(wx, wy, 7, 9);
    x += w + 4;
    i += 1;
  }
  // Wolken
  g.fillStyle = 'rgba(255,255,255,0.9)';
  for (const [cx, cy] of [[60, 40], [170, 28], [215, 60]]) {
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.arc(cx + k * 12 - 18, cy + (k % 2) * 4, 12, 0, Math.PI * 2);
      g.fill();
    }
  }
  skyTex = new THREE.CanvasTexture(c);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  return skyTex;
}

/** ShapeGeometry mit UVs von 0..1 (sonst liegen sie in Shape-Koordinaten) */
function shapeGeo(r, seed) {
  const geo = new THREE.ShapeGeometry(jaggedShape(r, seed));
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / (2 * r) + 0.5, pos.getY(i) / (2 * r) + 0.5);
  uv.needsUpdate = true;
  return geo;
}

function jaggedShape(r, seed) {
  const shape = new THREE.Shape();
  const n = 22;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (0.78 + (((Math.sin(i * 12.9898 + seed) * 43758.5453) % 1) + 1) % 1 * 0.38);
    const x = Math.cos(a) * rr * 0.8;
    const y = Math.sin(a) * rr;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  return shape;
}

function WallHole({ point, normal, start }) {
  const group = useRef();
  const light = useRef();
  const debris = useRef([]);
  const mats = useMemo(
    () => ({
      sky: new THREE.MeshBasicMaterial({ map: getSkyTexture(), toneMapped: false, transparent: true }),
      rim: new THREE.MeshStandardMaterial({ color: '#3a2a22', roughness: 1, transparent: true }),
      brick: new THREE.MeshStandardMaterial({ color: '#8a4a34', roughness: 0.95, transparent: true }),
      plaster: new THREE.MeshStandardMaterial({ color: '#cdbfae', roughness: 1, transparent: true }),
    }),
    [],
  );
  const geos = useMemo(
    () => ({
      hole: shapeGeo(1.05, 3),
      rim: shapeGeo(1.25, 7),
      chunk: new THREE.BoxGeometry(0.16, 0.09, 0.08),
    }),
    [],
  );
  // Trümmer: fliegen in den Raum und bleiben liegen
  const chunks = useMemo(
    () =>
      Array.from({ length: 46 }, (_, i) => ({
        v: new THREE.Vector3((Math.random() - 0.5) * 3.2, 1 + Math.random() * 3, 2 + Math.random() * 4),
        p: new THREE.Vector3((Math.random() - 0.5) * 1.6, 0.4 + Math.random() * 1.8, 0),
        spin: new THREE.Vector3(Math.random() * 9, Math.random() * 9, Math.random() * 9),
        s: 0.5 + Math.random() * 1.1,
        plaster: i % 3 === 0,
      })),
    [],
  );
  useEffect(
    () => () => {
      Object.values(mats).forEach((m) => m.dispose());
      Object.values(geos).forEach((g) => g.dispose());
    },
    [mats, geos],
  );
  // Gruppe so drehen, dass lokal +z in den Raum zeigt
  const yaw = Math.atan2(normal.x, normal.z);
  useFrame(() => {
    const t = (performance.now() - start) / 1000;
    const g = group.current;
    if (!g) return;
    const alpha = 1 - ss(BOUNCER.end - 1, BOUNCER.end, t);
    Object.values(mats).forEach((m) => (m.opacity = alpha));
    g.visible = t >= 0;
    // Tageslicht fällt durchs Loch herein
    if (light.current) light.current.intensity = t < 0 ? 0 : 30 * alpha * (0.85 + 0.15 * ss(0, 0.3, t));
    chunks.forEach((c, i) => {
      const m = debris.current[i];
      if (!m) return;
      const tt = Math.max(0, Math.min(t, 1.6));
      // einfache Wurfparabel, am Boden liegen bleiben
      const x = c.p.x + c.v.x * tt;
      const z = c.p.z + c.v.z * tt * (tt < 1.6 ? 1 : 1);
      let y = c.p.y + 1.3 + c.v.y * tt - 4.9 * tt * tt;
      const landed = y < 0.05;
      if (landed) y = 0.04;
      m.position.set(x, y, Math.min(z, 4.5));
      if (!landed) m.rotation.set(c.spin.x * tt, c.spin.y * tt, c.spin.z * tt);
    });
  });
  return (
    <group ref={group} position={[point.x, 0, point.z]} rotation={[0, yaw, 0]} visible={false}>
      <pointLight ref={light} position={[0, 1.6, 1.4]} color="#fff4dc" intensity={0} distance={10} decay={1.6} />
      <mesh position={[0, 1.3, 0.012]} geometry={geos.rim} material={mats.rim} />
      <mesh position={[0, 1.3, 0.02]} geometry={geos.hole} material={mats.sky} />
      {chunks.map((c, i) => (
        <mesh
          key={i}
          ref={(m) => (debris.current[i] = m)}
          geometry={geos.chunk}
          material={c.plaster ? mats.plaster : mats.brick}
          scale={c.s}
          castShadow
        />
      ))}
    </group>
  );
}

// --- Türsteher ---------------------------------------------------------------
function useBouncerMats() {
  const mats = useMemo(
    () => ({
      suit: new THREE.MeshStandardMaterial({ color: '#262a36', roughness: 0.5 }),
      shirt: new THREE.MeshStandardMaterial({ color: '#f2f2ee', roughness: 0.6 }),
      tie: new THREE.MeshStandardMaterial({ color: '#7a1010', roughness: 0.5 }),
      skin: new THREE.MeshStandardMaterial({ color: '#b98262', roughness: 0.6 }),
      shades: new THREE.MeshStandardMaterial({ color: '#050506', roughness: 0.15, metalness: 0.6 }),
      shoe: new THREE.MeshStandardMaterial({ color: '#0b0b0c', roughness: 0.35 }),
      wire: new THREE.MeshStandardMaterial({ color: '#d8d8d0', roughness: 0.4 }),
    }),
    [],
  );
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  return mats;
}

function Limb({ limbRef, length, radius, material, children, position }) {
  return (
    <group ref={limbRef} position={position}>
      <mesh position={[0, -length / 2, 0]} material={material} castShadow>
        <capsuleGeometry args={[radius, length - radius * 2, 4, 10]} />
      </mesh>
      {children}
    </group>
  );
}

function BouncerFigure({ start, from, to, side, wallPoint, faceYaw }) {
  const mats = useBouncerMats();
  const root = useRef();
  const torso = useRef();
  const head = useRef();
  const armL = useRef();
  const armR = useRef();
  const legL = useRef();
  const legR = useRef();
  const yawIn = Math.atan2(to.x - from.x, to.z - from.z);
  useFrame(() => {
    const t = (performance.now() - start) / 1000;
    const r = root.current;
    if (!r) return;
    r.visible = t >= 0 && t < BOUNCER.walkOut[1] + 0.3;
    if (!r.visible) return;
    let walking = 0;
    let yaw = yawIn;
    if (t < BOUNCER.walkIn[0]) {
      // aus dem Loch treten
      r.position.lerpVectors(wallPoint, from, ss(0, 0.7, t));
    } else if (t < BOUNCER.walkIn[1]) {
      const k = (t - BOUNCER.walkIn[0]) / (BOUNCER.walkIn[1] - BOUNCER.walkIn[0]);
      r.position.lerpVectors(from, to, ss(0, 1, k));
      walking = 1;
    } else if (t < BOUNCER.walkOut[0]) {
      r.position.copy(to);
      yaw = lerp(yawIn, faceYaw, ss(BOUNCER.walkIn[1] - 0.2, BOUNCER.grab[0] + 0.1, t));
    } else {
      const k = clamp01((t - BOUNCER.walkOut[0]) / (BOUNCER.walkOut[1] - BOUNCER.walkOut[0]));
      // erst seitlich am Liegenden vorbei, dann durchs Loch wieder raus
      const k1 = ss(0.05, 0.4, k);
      const k2 = ss(0.4, 1, k);
      tv.lerpVectors(to, side, k1);
      tv.lerp(wallPoint, k2);
      r.position.copy(tv);
      const head = k < 0.4 ? Math.atan2(side.x - to.x, side.z - to.z) : Math.atan2(wallPoint.x - side.x, wallPoint.z - side.z);
      yaw = faceYaw + Math.atan2(Math.sin(head - faceYaw), Math.cos(head - faceYaw)) * ss(0, 0.12, k);
      walking = k > 0.05 ? 1 : 0;
    }
    r.rotation.y = yaw;
    const step = Math.sin(t * 11) * walking;
    legL.current.rotation.x = step * 0.6;
    legR.current.rotation.x = -step * 0.6;
    r.position.y = Math.abs(Math.cos(t * 11)) * 0.04 * walking;

    // Oberkörper und Arme je nach Phase
    let arch = 0;
    let armX = step * 0.5;
    let armZ = 0.25;
    let headX = 0;
    if (t < BOUNCER.walkIn[0]) {
      // Ankunft: Arme breit
      armX = -0.2;
      armZ = lerp(0.25, 1.3, ss(0.2, 0.6, t));
    } else if (t >= BOUNCER.grab[0] && t < BOUNCER.slam + 0.6) {
      // Zupacken (Arme um die Hüfte) und Suplex: Oberkörper kippt genau wie das Opfer
      const reach = ss(BOUNCER.grab[0] - 0.3, BOUNCER.grab[0] + 0.2, t);
      armX = lerp(-0.3, -0.85, reach);
      armZ = lerp(0.25, -0.22, reach);
      arch = suplexArch(t);
      headX = Math.max(-0.5, arch * 0.2);
    } else if (t >= BOUNCER.slam + 0.6 && t < BOUNCER.walkOut[0]) {
      // Siegerpose: Arme hoch, Bizeps
      const k = ss(BOUNCER.slam + 0.6, BOUNCER.slam + 1.0, t);
      armX = lerp(0, -0.2, k);
      armZ = lerp(0.25, 2.3, k);
      headX = -0.2 * k;
    }
    torso.current.rotation.x = arch;
    // In der Brücke geht die Hüfte etwas nach vorn und runter (Knie beugen)
    const bridge = clamp01(-arch / -ARCH);
    torso.current.position.set(0, 0.95 + (BRIDGE.y / 1.3) * bridge, (BRIDGE.z / 1.3) * bridge);
    legL.current.rotation.x += 0.25 * bridge;
    legR.current.rotation.x += 0.25 * bridge;
    head.current.rotation.x = headX;
    armL.current.rotation.set(armX, 0, armZ);
    armR.current.rotation.set(armX, 0, -armZ);
  });
  return (
    <group ref={root} scale={1.3} visible={false}>
      {/* Beine */}
      <Limb limbRef={legL} position={[0.11, 0.9, 0]} length={0.86} radius={0.085} material={mats.suit}>
        <mesh position={[0, -0.88, 0.05]} scale={[1, 0.6, 1.7]} material={mats.shoe}>
          <sphereGeometry args={[0.08, 12, 8]} />
        </mesh>
      </Limb>
      <Limb limbRef={legR} position={[-0.11, 0.9, 0]} length={0.86} radius={0.085} material={mats.suit}>
        <mesh position={[0, -0.88, 0.05]} scale={[1, 0.6, 1.7]} material={mats.shoe}>
          <sphereGeometry args={[0.08, 12, 8]} />
        </mesh>
      </Limb>
      {/* Oberkörper dreht sich um die Hüfte (für den Suplex nach hinten) */}
      <group ref={torso} position={[0, 0.95, 0]}>
        <mesh position={[0, 0.33, 0]} scale={[1.25, 1, 0.75]} material={mats.suit} castShadow>
          <capsuleGeometry args={[0.21, 0.34, 6, 16]} />
        </mesh>
        {/* Hemd, Krawatte */}
        <mesh position={[0, 0.5, 0.152]} rotation={[-0.15, 0, Math.PI]} material={mats.shirt}>
          <coneGeometry args={[0.09, 0.26, 3]} />
        </mesh>
        <mesh position={[0, 0.45, 0.165]} rotation={[-0.15, 0, 0]} material={mats.tie}>
          <boxGeometry args={[0.04, 0.2, 0.01]} />
        </mesh>
        {/* breite Schultern */}
        <mesh position={[0, 0.58, 0]} scale={[1, 0.45, 0.7]} material={mats.suit}>
          <sphereGeometry args={[0.32, 16, 10]} />
        </mesh>
        {/* Nacken und Kopf: Glatze, Sonnenbrille, Ohrstöpsel */}
        <mesh position={[0, 0.72, 0]} material={mats.skin}>
          <cylinderGeometry args={[0.09, 0.11, 0.12, 12]} />
        </mesh>
        <group ref={head} position={[0, 0.88, 0]}>
          <mesh scale={[0.95, 1.05, 1]} material={mats.skin} castShadow>
            <sphereGeometry args={[0.14, 18, 14]} />
          </mesh>
          <mesh position={[0, -0.06, 0.06]} scale={[1.05, 0.7, 0.8]} material={mats.skin}>
            <sphereGeometry args={[0.12, 14, 10]} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.05, 0.01, 0.125]} material={mats.shades}>
              <boxGeometry args={[0.075, 0.04, 0.02]} />
            </mesh>
          ))}
          <mesh position={[0, 0.02, 0.13]} material={mats.shades}>
            <boxGeometry args={[0.2, 0.012, 0.012]} />
          </mesh>
          <mesh position={[0, -0.08, 0.125]} rotation={[0, 0, 0]} material={mats.shades}>
            <boxGeometry args={[0.06, 0.008, 0.01]} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.135, 0, 0]} scale={[0.5, 1, 0.8]} material={mats.skin}>
              <sphereGeometry args={[0.035, 8, 8]} />
            </mesh>
          ))}
          <mesh position={[0.14, -0.02, 0]} material={mats.wire}>
            <sphereGeometry args={[0.014, 8, 6]} />
          </mesh>
          <mesh position={[0.13, -0.12, -0.03]} rotation={[0.3, 0, 0.1]} material={mats.wire}>
            <cylinderGeometry args={[0.004, 0.004, 0.2, 5]} />
          </mesh>
        </group>
        {/* Arme */}
        {[
          [armL, 1],
          [armR, -1],
        ].map(([ref, s]) => (
          <Limb key={s} limbRef={ref} position={[s * 0.33, 0.6, 0]} length={0.7} radius={0.08} material={mats.suit}>
            <mesh position={[0, -0.72, 0]} material={mats.skin}>
              <sphereGeometry args={[0.075, 12, 10]} />
            </mesh>
            <mesh position={[0, -0.64, 0]} material={mats.shirt}>
              <cylinderGeometry args={[0.07, 0.07, 0.04, 10]} />
            </mesh>
          </Limb>
        ))}
      </group>
    </group>
  );
}

/** Staubwolke beim Aufprall */
function SlamDust({ at, position }) {
  const group = useRef();
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#d8cdbd', transparent: true, depthWrite: false }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  const puffs = useMemo(() => Array.from({ length: 10 }, (_, i) => ({ a: (i / 10) * Math.PI * 2, s: 0.6 + Math.random() * 0.6 })), []);
  useFrame(() => {
    const t = (performance.now() - at) / 1000;
    const g = group.current;
    if (!g) return;
    g.visible = t > 0 && t < 1.4;
    if (!g.visible) return;
    mat.opacity = 0.55 * (1 - t / 1.4);
    g.children.forEach((m, i) => {
      const p = puffs[i];
      const r = 0.15 + t * 0.9;
      m.position.set(Math.cos(p.a) * r, 0.08 + t * 0.15, Math.sin(p.a) * r);
      m.scale.setScalar(p.s * (0.5 + t));
    });
  });
  return (
    <group ref={group} position={position} visible={false}>
      {puffs.map((_, i) => (
        <mesh key={i} material={mat}>
          <sphereGeometry args={[0.12, 8, 6]} />
        </mesh>
      ))}
    </group>
  );
}

/** Der ganze Gag. start = performance.now() des Wand-Durchbruchs, victimId/angle = erwischter Impostor. */
export default function Bouncer({ start, victimId, angle }) {
  const { point, normal } = useMemo(() => wallHit(angle), [angle]);
  const seat = useMemo(() => new THREE.Vector3(...polar(angle, SEAT_RADIUS)), [angle]);
  const outward = useMemo(() => new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)), [angle]);
  const to = useMemo(() => seat.clone().addScaledVector(outward, 0.72), [seat, outward]);
  const from = useMemo(() => point.clone().addScaledVector(normal, 0.6), [point, normal]);
  const wallPoint = useMemo(() => point.clone().addScaledVector(normal, -0.4), [point, normal]);
  // Umweg beim Rausgehen: seitlich neben dem Liegenden
  const side = useMemo(
    () => to.clone().add(new THREE.Vector3(Math.cos(angle), 0, -Math.sin(angle)).multiplyScalar(0.9)).addScaledVector(outward, 0.6),
    [to, angle, outward],
  );
  // Staub dort, wo der Kopf aufschlägt (hinter dem Türsteher)
  const dustAt = useMemo(() => seat.clone().addScaledVector(outward, 1.6), [seat, outward]);

  useEffect(() => {
    fx.suplex = { id: victimId, start };
    // Kameras der anderen schauen zwischen Opfer und Wandloch
    const mid = seat.clone().addScaledVector(outward, 1.3);
    fx.watch = { x: mid.x, y: 0.9, z: mid.z, start: start - 300, until: start + 7400, victimId };
    const at = (sec, fn) => setTimeout(fn, Math.max(0, start + sec * 1000 - performance.now()));
    const skip = performance.now() - start > 1000; // später dazugekommen: keine Geräusche nachholen
    const timers = skip
      ? []
      : [
          at(BOUNCER.crash, () => {
            sfx.wallCrash();
            shake(0.12, 700);
          }),
          at(BOUNCER.slam, () => {
            sfx.slam();
            shake(0.16, 550);
          }),
          at(BOUNCER.slam + 0.5, () => sfx.caught()),
        ];
    return () => {
      timers.forEach(clearTimeout);
      if (fx.suplex?.start === start) fx.suplex = null;
      if (fx.watch?.start === start - 300) fx.watch = null;
    };
  }, [start, victimId, seat, outward]);

  return (
    <group>
      <WallHole point={point} normal={normal} start={start} />
      <BouncerFigure start={start} from={from} to={to} side={side} wallPoint={wallPoint} faceYaw={Math.atan2(-outward.x, -outward.z)} />
      <SlamDust at={start + BOUNCER.slam * 1000} position={dustAt} />
    </group>
  );
}
