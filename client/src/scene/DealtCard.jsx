import { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  CARD_W,
  CARD_H,
  CARD_SPOT_RADIUS,
  DEAL_FLIGHT,
  DEAL_INTERVAL,
  DEAL_LEAD_IN,
  SHOE_POS,
  TABLE_TOP,
  polar,
} from '../layout.js';
import { getCardBackTexture, makeCardFaceTexture } from '../textures.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// Dreht die Kartenvorderseite (lokal -y) zur Kamera, lange Seite nach oben.
const FACE_TO_CAMERA = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const tmp = {
  pos: new THREE.Vector3(),
  quat: new THREE.Quaternion(),
  euler: new THREE.Euler(),
  camPos: new THREE.Vector3(),
  camQuat: new THREE.Quaternion(),
  forward: new THREE.Vector3(),
  up: new THREE.Vector3(),
};

/**
 * Eine ausgeteilte Karte: fliegt aus dem Schlitten zum Platz und kann (nur die eigene)
 * vor die Kamera gehoben und umgedreht werden.
 */
export default function DealtCard({ index, angle, card, mine, peeking, dealStart, onClick }) {
  const group = useRef();
  const peek = useRef(0);
  const [hovered, setHovered] = useState(false);
  const back = getCardBackTexture();
  const face = useMemo(() => (card ? makeCardFaceTexture(card) : back), [card, back]);

  useFrame(({ camera }, delta) => {
    const g = group.current;
    const elapsed = (performance.now() - dealStart) / 1000;
    const p = clamp01((elapsed - DEAL_LEAD_IN - index * DEAL_INTERVAL) / DEAL_FLIGHT);
    g.visible = p > 0;
    if (!g.visible) return;

    const e = easeOut(p);
    const [sx, sy, sz] = polar(angle, CARD_SPOT_RADIUS, TABLE_TOP + 0.003 + index * 0.0004);
    tmp.pos.set(
      THREE.MathUtils.lerp(SHOE_POS[0], sx, e),
      THREE.MathUtils.lerp(SHOE_POS[1], sy, e) + Math.sin(Math.PI * p) * 0.3,
      THREE.MathUtils.lerp(SHOE_POS[2], sz, e),
    );
    tmp.quat.setFromEuler(tmp.euler.set(0, angle + (1 - e) * Math.PI * 2, 0));

    const target = mine && peeking && p >= 1 ? 1 : 0;
    peek.current = THREE.MathUtils.damp(peek.current, target, 7, delta);
    if (Math.abs(peek.current - target) < 0.001) peek.current = target;

    if (peek.current > 0) {
      const k = easeInOut(peek.current);
      const span = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const distance = Math.max(CARD_H / (0.56 * span), CARD_W / (0.82 * span * camera.aspect));
      tmp.forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
      tmp.camPos.copy(camera.position).addScaledVector(tmp.forward, distance);
      // etwas nach oben, damit die Bedienleiste unten die Karte nicht verdeckt
      tmp.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
      tmp.camPos.addScaledVector(tmp.up, CARD_H * 0.12);
      tmp.camQuat.copy(camera.quaternion).multiply(FACE_TO_CAMERA);
      tmp.pos.lerp(tmp.camPos, k);
      tmp.pos.y += Math.sin(Math.PI * k) * 0.12;
      tmp.quat.slerp(tmp.camQuat, k);
    }

    g.position.copy(tmp.pos);
    g.quaternion.copy(tmp.quat);
    g.renderOrder = peek.current > 0 ? 10 : 0;
  });

  const interactive = mine && !!card;
  const handlers = interactive
    ? {
        onClick: (e) => {
          e.stopPropagation();
          if (e.delta > 6) return; // war ein Umschau-Ziehen, kein Klick
          onClick();
        },
        onPointerOver: () => {
          setHovered(true);
          document.body.style.cursor = 'pointer';
        },
        onPointerOut: () => {
          setHovered(false);
          document.body.style.cursor = '';
        },
      }
    : {};

  return (
    <group ref={group} visible={false} {...handlers}>
      {/* Rückseite zeigt nach oben (+y) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]} castShadow>
        <planeGeometry args={[CARD_W, CARD_H]} />
        <meshStandardMaterial
          map={back}
          alphaTest={0.5}
          roughness={0.6}
          emissive={hovered ? '#553311' : '#000000'}
          emissiveIntensity={0.6}
        />
      </mesh>
      {/* Vorderseite zeigt nach unten (-y) */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.001, 0]}>
        <planeGeometry args={[CARD_W, CARD_H]} />
        {/* unbeleuchtet, damit die Schrift vor der Kamera gut lesbar ist */}
        <meshBasicMaterial map={face} alphaTest={0.5} />
      </mesh>
    </group>
  );
}
