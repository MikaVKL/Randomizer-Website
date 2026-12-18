import { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { Smoke } from './Wheel.jsx';

/*
 * Reh-Befehl (/reh p3): ein Reh trabt hinter dem Platz heran, scharrt, rammt die Person mit dem Geweih
 * seitlich vom Stuhl, freut sich und galoppiert davon.
 *
 * Das Modell (client/public/models/reh.glb) kommt ohne Skelett. Deshalb bekommt es hier beim Laden eins:
 * ein Wurzelknochen, vier Beinknochen an den Hüften und ein Halsknochen. Jeder Punkt des Modells folgt
 * je nach Lage einem dieser Knochen (Gewichte: Beine ab dem Bauch abwärts, Kopf und Hals vorne).
 * Die Bewegung selbst wird pro Bild berechnet (Lauf-Zyklus mit Sinuskurven), nicht vorab aufgenommen.
 */

const URL = '/models/reh.glb';
useGLTF.preload(URL);

const SCALE = 0.8; // Reh etwa 1 m hoch
const TIP = 1.0; // Geweihspitze so weit vor dem Ursprung (Modellmaß, vor dem Skalieren)

// Ablauf in Sekunden ab dem Befehl
export const DEER = {
  enter: [0, 1.0], // vom Rand heran traben
  paw: [1.0, 2.1], // scharren und schnauben
  charge: [2.1, 2.75], // Anlauf
  hit: 2.75, // Treffer
  proud: [3.05, 4.1], // Kopf hoch, kleiner Hüpfer
  turn: [4.1, 4.6], // umdrehen
  leave: [4.6, 6.0], // weg galoppieren
  end: 6.0,
};

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ss = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Seite, von der das Reh kommt (+1 rechts, -1 links), fest je Person. */
export function deerSide(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0;
  return h & 1 ? 1 : -1;
}

/** Getroffene Figur kippt seitlich vom Stuhl und rappelt sich wieder auf. Gibt false zurück, wenn nichts zu tun ist. */
export function deerKnock(t, side, group) {
  const k = t - DEER.hit;
  if (!(k >= 0 && k < 3.8)) return false;
  const fall = k < 0.4 ? 1 - (1 - k / 0.4) ** 3 : 1; // schnell umkippen
  const up = ss(2.9, 3.6, k); // wieder aufstehen
  const a = fall * (1 - up);
  const wiggle = k > 0.4 && k < 2.9 ? Math.sin(k * 14) * 0.03 * (1 - (k - 0.4) / 2.5) : 0;
  group.rotation.set(0, 0, side * (1.2 * a + wiggle));
  group.position.set(-side * 0.35 * a, k < 0.4 ? Math.sin((k / 0.4) * Math.PI) * 0.15 : 0, 0);
  return true;
}

// Skelett und Gewichte aus der Form ableiten (Maße des Reh-Modells, Kopf zeigt nach +z)
function rig(gltfScene) {
  let src = null;
  gltfScene.traverse((o) => {
    if (o.isMesh && !src) src = o;
  });
  gltfScene.updateMatrixWorld(true);
  const geo = src.geometry.clone();
  geo.applyMatrix4(src.matrixWorld);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  // Hufe finden: unterste Punkte, nach vorne/hinten und links/rechts sortiert
  const legOf = (x, z) => (z > -0.55 ? 0 : 2) + (x > 0 ? 0 : 1); // 0 VL, 1 VR, 2 HL, 3 HR
  const hoof = [0, 1, 2, 3].map(() => ({ x: 0, z: 0, n: 0 }));
  let minY = Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    minY = Math.min(minY, v.y);
    if (v.y < -0.4 && v.z < 0.25) {
      const h = hoof[legOf(v.x, v.z)];
      h.x += v.x;
      h.z += v.z;
      h.n += 1;
    }
  }
  hoof.forEach((h) => {
    h.x /= h.n || 1;
    h.z /= h.n || 1;
  });

  // Knochen: 0 Wurzel, 1-4 Beine (Drehpunkt am Bauch), 5 Hals
  const root = new THREE.Bone();
  const legs = hoof.map((h) => {
    const b = new THREE.Bone();
    b.position.set(h.x, 0.05 - minY, h.z);
    root.add(b);
    return b;
  });
  const neck = new THREE.Bone();
  neck.position.set(0, 0.3 - minY, 0.2);
  root.add(neck);
  const bones = [root, ...legs, neck];

  const index = new Uint16Array(pos.count * 4);
  const weight = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const head = v.z > 0.15 ? ss(0.15, 0.45, v.z) : 0;
    const leg = head === 0 && v.z < 0.2 ? 1 - ss(-0.15, 0.03, v.y) : 0;
    const w = leg > 0 ? leg : head;
    index[i * 4] = leg > 0 ? 1 + legOf(v.x, v.z) : head > 0 ? 5 : 0;
    weight[i * 4] = w;
    weight[i * 4 + 1] = 1 - w; // Rest: Wurzel (Index 0)
  }
  geo.translate(0, -minY, 0); // Hufe auf den Boden
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4));

  const mesh = new THREE.SkinnedMesh(geo, src.material);
  mesh.add(root);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  return { mesh, root, legs, neck };
}

const tmp = { a: new THREE.Vector3(), b: new THREE.Vector3() };

/** Das Reh selbst; liegt im Koordinatensystem des Platzes (Figur schaut nach +z, hinten ist -z). */
export default function Deer({ start, side }) {
  const { scene } = useGLTF(URL);
  const r = useMemo(() => rig(scene), [scene]);
  const group = useRef();
  const [gone, setGone] = useState(0); // Zeitpunkt des Verschwindens (für die zweite Rauchwolke)
  const path = useMemo(() => {
    const hit = new THREE.Vector3(side * 0.46, 0, -0.05); // seitlich am Stuhl
    const ready = new THREE.Vector3(side * 1.7, 0, -1.9);
    const far = new THREE.Vector3(side * 2.3, 0, -2.8);
    const dir = hit.clone().sub(ready).normalize();
    const contact = hit.clone().addScaledVector(dir, -TIP * SCALE); // Ursprung beim Treffer
    return { ready, far, contact, dir, yaw: Math.atan2(dir.x, dir.z) };
  }, [side]);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const t = (performance.now() - start) / 1000;
    g.visible = t >= 0 && t < DEER.end;
    if (t >= DEER.end && t < DEER.end + 1 && gone !== start) setGone(start);
    if (!g.visible) return;
    const { ready, far, contact, dir, yaw } = path;
    const { legs, neck, root } = r;
    let gait = 0; // 0 steht, 1 Trab, 2 Galopp
    let speed = 1;
    let head = 0; // >0 Kopf tiefer, <0 höher
    let hop = 0;
    let facing = yaw;
    const p = tmp.a;

    if (t < DEER.enter[1]) {
      p.lerpVectors(far, ready, ss(0, 1, t / DEER.enter[1]));
      gait = 1;
    } else if (t < DEER.paw[1]) {
      p.copy(ready);
      head = 0.12;
    } else if (t < DEER.hit) {
      const k = (t - DEER.charge[0]) / (DEER.hit - DEER.charge[0]);
      p.lerpVectors(ready, contact, k * k); // wird immer schneller
      gait = 2;
      speed = 1.4;
      head = 0.2; // Geweih voraus
    } else if (t < DEER.proud[0]) {
      const k = (t - DEER.hit) / (DEER.proud[0] - DEER.hit);
      p.copy(contact).addScaledVector(dir, -0.25 * Math.sin(k * Math.PI * 0.5)); // prallt zurück
      head = 0.2 * (1 - k);
    } else if (t < DEER.turn[0]) {
      p.copy(contact).addScaledVector(dir, -0.25);
      const k = (t - DEER.proud[0]) / (DEER.proud[1] - DEER.proud[0]);
      head = -0.7 * ss(0, 0.25, k) * (1 - ss(0.8, 1, k));
      hop = Math.max(0, Math.sin(((t - 3.35) / 0.32) * Math.PI)) * (t > 3.35 && t < 3.67 ? 0.18 : 0);
    } else {
      const back = tmp.b.copy(contact).addScaledVector(dir, -0.25);
      if (t < DEER.turn[1]) {
        p.copy(back);
        facing = yaw + Math.PI * ss(DEER.turn[0], DEER.turn[1], t);
        gait = 1;
        speed = 0.6;
      } else {
        const k = (t - DEER.leave[0]) / (DEER.leave[1] - DEER.leave[0]);
        p.lerpVectors(back, far, ss(0, 0.35, k) * 0.35 + k * 0.65);
        facing = Math.atan2(far.x - back.x, far.z - back.z);
        gait = 2;
      }
    }

    // Lauf-Zyklus: Beine schwingen um die Hüfte, der Körper wippt
    const ph = t * (gait === 2 ? 15 : 10) * speed;
    const amp = gait === 2 ? 0.75 : gait === 1 ? 0.4 : 0;
    if (gait === 2) {
      // Galopp: Vorderbeine zusammen, Hinterbeine gegenläufig
      legs[0].rotation.x = Math.sin(ph) * amp;
      legs[1].rotation.x = Math.sin(ph + 0.4) * amp;
      legs[2].rotation.x = Math.sin(ph + Math.PI) * amp;
      legs[3].rotation.x = Math.sin(ph + Math.PI + 0.4) * amp;
    } else {
      // Trab: diagonale Beinpaare
      legs[0].rotation.x = Math.sin(ph) * amp;
      legs[3].rotation.x = Math.sin(ph) * amp;
      legs[1].rotation.x = Math.sin(ph + Math.PI) * amp;
      legs[2].rotation.x = Math.sin(ph + Math.PI) * amp;
    }
    if (gait === 0 && t >= DEER.paw[0] && t < DEER.paw[1]) {
      // scharren mit dem rechten Vorderbein
      legs[1].rotation.x = Math.max(0, Math.sin((t - DEER.paw[0]) * 11)) * 0.6;
    }
    root.position.y = (gait ? Math.abs(Math.sin(ph)) * (gait === 2 ? 0.06 : 0.03) : 0) + hop / SCALE;
    root.rotation.x = gait === 2 ? Math.sin(ph * 2) * 0.05 : 0;
    neck.rotation.x = THREE.MathUtils.lerp(neck.rotation.x, head, 0.2);

    g.position.copy(p);
    g.rotation.y = facing;
  });

  return (
    <>
      <group ref={group} visible={false} scale={SCALE}>
        <primitive object={r.mesh} />
      </group>
      {/* Rauchwolke beim Auftauchen und Verschwinden */}
      <group position={path.far.toArray()}>
        <Smoke trigger={start} y={0.5} size={0.9} />
        <Smoke trigger={gone === start ? start + DEER.end * 1000 : 0} y={0.5} size={0.9} />
      </group>
    </>
  );
}
