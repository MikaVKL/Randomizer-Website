import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  CARD_W,
  CARD_H,
  CARD_SPOT_RADIUS,
  DEAL_FLIGHT,
  DEAL_INTERVAL,
  DEAL_LEAD_IN,
  SEAT_RADIUS,
  TABLE_TOP,
  dealYaw,
  handPosition,
  polar,
} from '../layout.js';
import { getCardBackTexture, getCardGlowTexture, hueRotateColor, makeCardFaceTexture } from '../textures.js';
import { looks } from '../looks.js';
import { sfx } from '../sound.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// Feder für das Umdrehen: leicht unterdämpft, damit die Karte etwas nachschwingt.
const SPRING_K = 90;
const SPRING_DAMP = 12;
const MAX_TILT = 0.4;

// Kartendicke: sichtbare Kante zwischen Vorder- und Rückseite
const THICKNESS = 0.006;
const CORNER = CARD_W * 0.05;
let edgeGeometry = null;
function getEdgeGeometry() {
  if (edgeGeometry) return edgeGeometry;
  const w = CARD_W / 2 - 0.0004;
  const h = CARD_H / 2 - 0.0004;
  const r = CORNER;
  const shape = new THREE.Shape();
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h);
  shape.quadraticCurveTo(w, -h, w, -h + r);
  shape.lineTo(w, h - r);
  shape.quadraticCurveTo(w, h, w - r, h);
  shape.lineTo(-w + r, h);
  shape.quadraticCurveTo(-w, h, -w, h - r);
  shape.lineTo(-w, -h + r);
  shape.quadraticCurveTo(-w, -h, -w + r, -h);
  edgeGeometry = new THREE.ExtrudeGeometry(shape, { depth: THICKNESS, bevelEnabled: false, curveSegments: 6 });
  edgeGeometry.translate(0, 0, -THICKNESS / 2);
  return edgeGeometry;
}

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
// Rückseite (lokal +y) zur Kamera drehen, lange Kante senkrecht.
const BACK_TO_CAMERA = new THREE.Quaternion().setFromAxisAngle(X_AXIS, Math.PI / 2);

const tmp = {
  pos: new THREE.Vector3(),
  quat: new THREE.Quaternion(),
  euler: new THREE.Euler(),
  heldPos: new THREE.Vector3(),
  heldQuat: new THREE.Quaternion(),
  flipQuat: new THREE.Quaternion(),
  tiltQuat: new THREE.Quaternion(),
  forward: new THREE.Vector3(),
  up: new THREE.Vector3(),
};

function lerpAngle(a, b, t) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
}

/**
 * Eine ausgeteilte Karte. Sie rutscht aus der Hand des Dealers zum Platz. Die eigene Karte
 * lässt sich in die Bildschirmmitte holen und dort per Ziehen umdrehen.
 */
export default function DealtCard({ ownerId, index, angle, card, hue = 0, mine, held, flipRequest, dealStart, onClick, onFlipped }) {
  const { gl } = useThree();
  const group = useRef();
  const backMaterial = useRef();
  const dim = useRef();
  const lift = useRef(0); // 0 = auf dem Tisch, 1 = in der Bildschirmmitte
  const otherLift = useRef(0); // Mitspieler hält seine Karte hoch (sichtbar ist nur die Rückseite)
  const flip = useRef({ angle: 0, vel: 0, target: 0, tilt: 0, tiltVel: 0, dragging: false });
  const hoveredRef = useRef(false);
  const [, setHovered] = useState(false);
  const back = getCardBackTexture(hue);
  const face = useMemo(() => (card ? makeCardFaceTexture(card, hue) : back), [card, back, hue]);
  const edge = useMemo(() => ({ color: hueRotateColor('#c9cbf2', hue), glow: hueRotateColor('#6f73b8', hue) }), [hue]);
  const startYaw = useMemo(() => dealYaw(angle), [angle]);
  const start = useMemo(() => handPosition(startYaw), [startYaw]);

  // Ablegen: wieder verdeckt (auf das nächste Vielfache von 360°, damit nichts wild kreiselt).
  useEffect(() => {
    if (!held) {
      const f = flip.current;
      f.target = Math.round(f.angle / (2 * Math.PI)) * 2 * Math.PI;
      f.dragging = false;
    }
  }, [held]);

  // Umdrehen per Button oder Taste
  useEffect(() => {
    if (!mine || !held || !flipRequest) return;
    const f = flip.current;
    f.target = Math.round(f.target / Math.PI) * Math.PI + Math.PI;
    if (Math.round(f.target / Math.PI) % 2 !== 0) onFlipped?.();
  }, [flipRequest]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ziehen zum Umdrehen (nur solange die eigene Karte gehalten wird)
  useEffect(() => {
    if (!mine || !held) return undefined;
    const el = gl.domElement;
    let drag = null;
    const onDown = (e) => {
      const f = flip.current;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, angle: f.angle };
      f.dragging = true;
      f.vel = 0;
    };
    const onMove = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const f = flip.current;
      // Ein Zug über ~45 % der Breite entspricht einer halben Drehung.
      f.angle = drag.angle + ((e.clientX - drag.x) / (el.clientWidth * 0.45)) * Math.PI;
      f.tilt = THREE.MathUtils.clamp((e.clientY - drag.y) * 0.004, -MAX_TILT, MAX_TILT);
    };
    const onUp = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const f = flip.current;
      f.dragging = false;
      // Über die Hälfte gezogen: komplett umdrehen, sonst zurückfedern.
      const before = Math.round(drag.angle / Math.PI);
      f.target = Math.round(f.angle / Math.PI) * Math.PI;
      if (Math.round(f.target / Math.PI) !== before) sfx.flip();
      if (Math.round(f.target / Math.PI) % 2 !== 0) onFlipped?.();
      drag = null;
    };
    // Doppelklick: Karte wieder auf den Tisch legen
    const onDouble = () => onClick?.();
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('dblclick', onDouble);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('dblclick', onDouble);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      flip.current.dragging = false;
    };
  }, [mine, held, gl, onFlipped, onClick]);

  useFrame(({ camera }, rawDelta) => {
    const delta = Math.min(rawDelta, 1 / 30);
    const g = group.current;
    const elapsed = (performance.now() - dealStart) / 1000;
    const p = clamp01((elapsed - DEAL_LEAD_IN - index * DEAL_INTERVAL) / DEAL_FLIGHT);
    g.visible = p > 0;
    if (dim.current) dim.current.visible = false;
    if (!g.visible) return;

    // Über den Tisch rutschen: flacher Bogen, leichter Dreh
    const e = easeOut(p);
    const [sx, sy, sz] = polar(angle, CARD_SPOT_RADIUS, TABLE_TOP + THICKNESS / 2 + 0.001 + index * 0.0004);
    tmp.pos.set(
      THREE.MathUtils.lerp(start[0], sx, e),
      THREE.MathUtils.lerp(start[1] - 0.03, sy, easeOut(Math.min(1, p * 2.5))) + Math.sin(Math.PI * p) * 0.04,
      THREE.MathUtils.lerp(start[2], sz, e),
    );
    tmp.quat.setFromEuler(tmp.euler.set(0, lerpAngle(startYaw, angle, e) + (1 - e) * 0.9, 0));

    // Mitspieler schaut gerade in seine Karte: vor seiner Figur hochhalten, Rückseite nach außen
    const otherHolding = !mine && p >= 1 && looks.get(ownerId)?.holding === true;
    otherLift.current = THREE.MathUtils.damp(otherLift.current, otherHolding ? 1 : 0, 6, delta);
    if (otherLift.current > 0.001) {
      const k = easeInOut(otherLift.current);
      tmp.heldPos.set(...polar(angle, SEAT_RADIUS - 0.42, 1.2));
      tmp.flipQuat.setFromAxisAngle(Y_AXIS, angle + Math.PI);
      tmp.tiltQuat.setFromAxisAngle(X_AXIS, Math.PI / 2 - 0.35);
      tmp.heldQuat.copy(tmp.flipQuat).multiply(tmp.tiltQuat);
      tmp.pos.lerp(tmp.heldPos, k);
      tmp.pos.y += Math.sin(Math.PI * k) * 0.05;
      tmp.quat.slerp(tmp.heldQuat, k);
    }

    // Hochheben in die Bildschirmmitte
    lift.current = THREE.MathUtils.damp(lift.current, mine && held && p >= 1 ? 1 : 0, 7, delta);
    if (lift.current < 0.001) lift.current = 0;

    // Feder fürs Umdrehen und Neigen
    const f = flip.current;
    if (!f.dragging) {
      f.vel += (SPRING_K * (f.target - f.angle) - SPRING_DAMP * f.vel) * delta;
      f.angle += f.vel * delta;
      f.tiltVel += (SPRING_K * -f.tilt - SPRING_DAMP * f.tiltVel) * delta;
      f.tilt += f.tiltVel * delta;
    }

    if (lift.current > 0) {
      const k = easeInOut(lift.current);
      const span = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const distance = Math.max(CARD_H / (0.6 * span), CARD_W / (0.75 * span * camera.aspect));
      tmp.forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
      tmp.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
      tmp.heldPos
        .copy(camera.position)
        .addScaledVector(tmp.forward, distance)
        .addScaledVector(tmp.up, CARD_H * 0.1 + Math.sin(performance.now() / 900) * 0.002);
      // Kamera · Neigen · Umdrehen · Rückseite-zur-Kamera
      tmp.flipQuat.setFromAxisAngle(Y_AXIS, f.angle);
      tmp.tiltQuat.setFromAxisAngle(X_AXIS, f.tilt);
      tmp.heldQuat.copy(camera.quaternion).multiply(tmp.tiltQuat).multiply(tmp.flipQuat).multiply(BACK_TO_CAMERA);
      tmp.pos.lerp(tmp.heldPos, k);
      tmp.pos.y += Math.sin(Math.PI * k) * 0.08;
      tmp.quat.slerp(tmp.heldQuat, k);

      // Hintergrund abdunkeln
      if (dim.current) {
        dim.current.visible = true;
        dim.current.position.copy(camera.position).addScaledVector(tmp.forward, distance + 0.05);
        dim.current.quaternion.copy(camera.quaternion);
        dim.current.scale.setScalar(distance * 4);
        dim.current.material.opacity = 0.55 * k;
      }
    }

    g.position.copy(tmp.pos);
    g.quaternion.copy(tmp.quat);
    // Gehaltene Karte ist unabhängig vom Licht gut sichtbar.
    // Grundleuchten auf dem Tisch, heller beim Hovern und beim Halten
    backMaterial.current.emissiveIntensity = Math.max(
      hoveredRef.current && !held ? 0.6 : 0.3,
      easeInOut(lift.current) * 0.9,
    );
  });

  const interactive = mine && !!card && !held;
  const setHover = (value) => {
    hoveredRef.current = value;
    setHovered(value);
    document.body.style.cursor = value ? 'pointer' : '';
  };
  const handlers = interactive
    ? {
        onClick: (e) => {
          e.stopPropagation();
          if (e.delta > 6) return; // war ein Umschau-Ziehen, kein Klick
          onClick();
        },
        onPointerOver: () => setHover(true),
        onPointerOut: () => setHover(false),
      }
    : {};

  useEffect(() => {
    if (!interactive) {
      hoveredRef.current = false;
      document.body.style.cursor = '';
    }
  }, [interactive]);

  return (
    <>
      <group ref={group} visible={false} {...handlers}>
        {/* Rückseite zeigt nach oben (+y), Bildoberkante Richtung Tischmitte */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, THICKNESS / 2 + 0.0004, 0]} castShadow renderOrder={10}>
          <planeGeometry args={[CARD_W, CARD_H]} />
          <meshStandardMaterial
            ref={backMaterial}
            map={back}
            emissive="#ffffff"
            emissiveMap={back}
            emissiveIntensity={0}
            alphaTest={0.5}
            roughness={0.45}
          />
        </mesh>
        {/* Lichtschein zwischen Vorder- und Rückseite: sichtbar ist nur der Rand um die Karte */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={11}>
          <planeGeometry args={[CARD_W * 1.5, CARD_H * 1.4]} />
          <meshBasicMaterial
            map={getCardGlowTexture(hue)}
            transparent
            opacity={0.5}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
        {/* Vorderseite zeigt nach unten (-y), so gedreht, dass sie nach dem Umdrehen aufrecht steht */}
        {/* Kante (Kartendicke) */}
        <mesh geometry={getEdgeGeometry()} rotation={[-Math.PI / 2, 0, 0]} renderOrder={10}>
          <meshStandardMaterial color={edge.color} emissive={edge.glow} emissiveIntensity={0.35} roughness={0.5} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, Math.PI]} position={[0, -THICKNESS / 2 - 0.0004, 0]} renderOrder={10}>
          <planeGeometry args={[CARD_W, CARD_H]} />
          <meshBasicMaterial map={face} alphaTest={0.5} />
        </mesh>
      </group>
      {mine && (
        <mesh ref={dim} visible={false} renderOrder={9}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial color="#000000" transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
    </>
  );
}
