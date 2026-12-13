import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  ARM_LENGTH,
  CARD_H,
  CARD_W,
  DEAL_INTERVAL,
  DEAL_LEAD_IN,
  DEAL_SHOULDER,
  DEALER_Z,
  SWIPE_PITCH,
  dealYaw,
} from '../layout.js';
import { getCardBackTexture, hueRotateColor } from '../textures.js';

// Spielzeugfigur im klassischen Klemmbaustein-Look (gelb / rot / blau), ohne Logo oder Markennamen.
const PLASTIC = { roughness: 0.28, metalness: 0 };
const SKIN = '#f5cd2f';
const TORSO = '#d4251c';
const LEGS = '#1f5fae';

const REST_PITCH = -1.0; // Deck vor dem Bauch über der Tischkante
const RAISE = -0.7; // zusätzliches Anheben vor dem Wischen
const RETURN_TIME = 0.6;

const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lerp = THREE.MathUtils.lerp;

/** Armhaltung zum Zeitpunkt `elapsed` (Sekunden seit Austeilbeginn). */
function armPose(elapsed, yaws) {
  const n = yaws.length;
  if (n === 0 || elapsed < 0) return { yaw: 0, pitch: REST_PITCH, dealing: false };
  if (elapsed < DEAL_LEAD_IN) {
    const k = smooth(elapsed / DEAL_LEAD_IN);
    return { yaw: lerp(0, yaws[0], k), pitch: lerp(REST_PITCH, SWIPE_PITCH, k) + RAISE * Math.sin(Math.PI * k), dealing: true };
  }
  const s = (elapsed - DEAL_LEAD_IN) / DEAL_INTERVAL; // "Karten-Index" als Kommazahl
  if (s <= n - 1) {
    const i = Math.floor(s);
    const f = s - i;
    // kleiner Schwung aus dem Handgelenk bei jeder Karte
    const flick = -0.18 * Math.sin(Math.PI * f) * (i < n - 1 ? 1 : 0);
    return { yaw: lerp(yaws[i], yaws[Math.min(i + 1, n - 1)], smooth(f)), pitch: SWIPE_PITCH + flick, dealing: true };
  }
  const k = smooth(clamp01((s - (n - 1)) * (DEAL_INTERVAL / RETURN_TIME)));
  return { yaw: lerp(yaws[n - 1], 0, k), pitch: lerp(SWIPE_PITCH, REST_PITCH, k), dealing: k < 1 };
}

function Arm({ yawRef, pitchRef, side, children }) {
  return (
    <group ref={yawRef} position={[DEAL_SHOULDER[0] * side, DEAL_SHOULDER[1], DEAL_SHOULDER[2]]}>
      <group ref={pitchRef}>
        <mesh>
          <sphereGeometry args={[0.058, 16, 12]} />
          <meshStandardMaterial color={TORSO} {...PLASTIC} />
        </mesh>
        <mesh position={[0, -0.14, 0]}>
          <cylinderGeometry args={[0.055, 0.05, 0.26, 16]} />
          <meshStandardMaterial color={TORSO} {...PLASTIC} />
        </mesh>
        <mesh position={[0, -0.29, 0]}>
          <cylinderGeometry args={[0.024, 0.024, 0.06, 12]} />
          <meshStandardMaterial color={SKIN} {...PLASTIC} />
        </mesh>
        {/* C-förmige Hand */}
        <mesh position={[0, -ARM_LENGTH + 0.04, 0]} rotation={[0, Math.PI / 2, Math.PI / 4]}>
          <torusGeometry args={[0.04, 0.017, 10, 20, Math.PI * 1.5]} />
          <meshStandardMaterial color={SKIN} {...PLASTIC} />
        </mesh>
        <group position={[0, -ARM_LENGTH, 0]}>{children}</group>
      </group>
    </group>
  );
}

/** Kartendeck in der Hand: oben die Rückseite, Seiten hell. */
function Deck({ deckRef, hue }) {
  const materials = useMemo(() => {
    const side = new THREE.MeshStandardMaterial({ color: hueRotateColor('#dcdcf4', hue), roughness: 0.6 });
    const top = new THREE.MeshStandardMaterial({ map: getCardBackTexture(hue), roughness: 0.5 });
    return [side, side, top, side, side, side];
  }, [hue]);
  return (
    <mesh ref={deckRef} material={materials} castShadow>
      <boxGeometry args={[CARD_W, 0.035, CARD_H]} />
    </mesh>
  );
}

export default function Dealer({ targets, dealStart, hue = 0 }) {
  const head = useRef();
  const rightYaw = useRef();
  const rightPitch = useRef();
  const leftYaw = useRef();
  const leftPitch = useRef();
  const deck = useRef();
  const yaws = useMemo(() => targets.map(dealYaw), [targets]);

  const torso = useMemo(() => {
    // Trapez-Oberkörper: 4-seitiger Kegelstumpf, um 45° gedreht und flach gedrückt
    const g = new THREE.CylinderGeometry(0.212, 0.283, 0.4, 4, 1);
    g.rotateY(Math.PI / 4);
    g.scale(1, 1, 0.5);
    g.computeVertexNormals();
    return g;
  }, []);
  const faceTexture = useMemo(() => {
    // Seitenverhältnis passend zum Zylinderausschnitt (Bogenlänge 0.183 m × Höhe 0.17 m)
    const canvas = document.createElement('canvas');
    canvas.width = 276;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#111';
    for (const x of [88, 188]) {
      ctx.beginPath();
      ctx.ellipse(x, 96, 19, 23, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(138, 100, 78, Math.PI * 0.3, Math.PI * 0.7);
    ctx.stroke();
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }, []);

  const headGeometry = useMemo(() => {
    // Zylinder mit abgerundeten Kanten oben und unten
    const r = 0.14;
    const h = 0.11; // halbe Höhe
    const c = 0.035; // Rundung
    const pts = [new THREE.Vector2(0, -h)];
    for (let i = 0; i <= 6; i++) {
      const a = -Math.PI / 2 + (i / 6) * (Math.PI / 2);
      pts.push(new THREE.Vector2(r - c + Math.cos(a) * c, -h + c + Math.sin(a) * c));
    }
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * (Math.PI / 2);
      pts.push(new THREE.Vector2(r - c + Math.cos(a) * c, h - c + Math.sin(a) * c));
    }
    pts.push(new THREE.Vector2(0, h));
    return new THREE.LatheGeometry(pts, 40);
  }, []);

  useFrame((state, delta) => {
    const time = state.clock.elapsedTime;
    const elapsed = (performance.now() - dealStart) / 1000;
    const pose = armPose(elapsed, yaws);
    const idle = pose.dealing ? 0 : Math.sin(time * 1.4) * 0.04;

    rightYaw.current.rotation.y = pose.yaw;
    rightPitch.current.rotation.x = pose.pitch + idle;
    deck.current.rotation.x = -(pose.pitch + idle); // Deck bleibt waagerecht in der Hand
    deck.current.position.set(0, -0.03, 0.02);

    leftYaw.current.rotation.y = -0.25;
    leftPitch.current.rotation.x = -0.35 + Math.sin(time * 0.9) * 0.05;

    const headTarget = pose.dealing ? pose.yaw * 0.8 : Math.sin(time * 0.35) * 0.35;
    head.current.rotation.y = THREE.MathUtils.damp(head.current.rotation.y, headTarget, 6, delta);
  });

  return (
    <group>
      {/* Beine und Hüfte (größtenteils hinter dem Tisch) */}
      {[-0.097, 0.097].map((x) => (
        <group key={x}>
          <mesh position={[x, 0.6, DEALER_Z]}>
            <boxGeometry args={[0.185, 0.42, 0.19]} />
            <meshStandardMaterial color={LEGS} {...PLASTIC} />
          </mesh>
          <mesh position={[x, 0.42, DEALER_Z + 0.025]}>
            <boxGeometry args={[0.185, 0.07, 0.24]} />
            <meshStandardMaterial color={LEGS} {...PLASTIC} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.835, DEALER_Z]}>
        <boxGeometry args={[0.39, 0.07, 0.2]} />
        <meshStandardMaterial color={LEGS} {...PLASTIC} />
      </mesh>

      {/* Oberkörper */}
      <mesh geometry={torso} position={[0, 1.07, DEALER_Z]} castShadow>
        <meshStandardMaterial color={TORSO} {...PLASTIC} />
      </mesh>

      {/* Hals und Kopf */}
      <mesh position={[0, 1.285, DEALER_Z]}>
        <cylinderGeometry args={[0.06, 0.06, 0.03, 16]} />
        <meshStandardMaterial color={SKIN} {...PLASTIC} />
      </mesh>
      <group ref={head} position={[0, 1.41, DEALER_Z]}>
        <mesh geometry={headGeometry} castShadow>
          <meshStandardMaterial color={SKIN} {...PLASTIC} />
        </mesh>
        <mesh position={[0, 0.135, 0]}>
          <cylinderGeometry args={[0.085, 0.085, 0.05, 24]} />
          <meshStandardMaterial color={SKIN} {...PLASTIC} />
        </mesh>
        {/* Gesicht als Textur auf einem leicht größeren Zylinderausschnitt */}
        <mesh>
          <cylinderGeometry args={[0.1408, 0.1408, 0.17, 24, 1, true, -0.65, 1.3]} />
          <meshStandardMaterial map={faceTexture} transparent alphaTest={0.3} {...PLASTIC} />
        </mesh>
      </group>

      <Arm yawRef={rightYaw} pitchRef={rightPitch} side={1}>
        <Deck deckRef={deck} hue={hue} />
      </Arm>
      <Arm yawRef={leftYaw} pitchRef={leftPitch} side={-1} />
    </group>
  );
}
