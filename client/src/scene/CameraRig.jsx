import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SEAT_RADIUS, polar } from '../layout.js';

const EYE_HEIGHT = 1.52;
const EYE_INSET = 0.12; // etwas Richtung Tisch, damit man nicht im eigenen Hocker sitzt
const BASE_PITCH = -0.32; // leicht nach unten auf Tisch und eigene Karte
const MAX_YAW = THREE.MathUtils.degToRad(105); // so weit kann man sich auf dem Stuhl umdrehen
const MIN_PITCH = -1.0;
const MAX_PITCH = 0.55;
const KEY_SPEED = 1.6; // rad/s mit Pfeiltasten / A, D, W, S

const ORBIT_LOOK = new THREE.Vector3(0, 1.0, -0.2);
const tmp = {
  pos: new THREE.Vector3(),
  quat: new THREE.Quaternion(),
  euler: new THREE.Euler(0, 0, 0, 'YXZ'),
  matrix: new THREE.Matrix4(),
  up: new THREE.Vector3(0, 1, 0),
};

/**
 * Ego-Perspektive am eigenen Platz. Umschauen per Ziehen (Maus/Finger) oder Tasten.
 * Ohne Platz (Startseite) kreist die Kamera langsam um den Tisch.
 */
export default function CameraRig({ seatAngle, onLook, lookEnabled = true }) {
  const { gl, size } = useThree();
  const look = useRef({ yaw: 0, pitch: 0 }); // Abweichung von der Blickrichtung zur Tischmitte
  const keys = useRef(new Set());
  const seated = seatAngle != null;

  // Neuer Platz: wieder geradeaus schauen.
  useEffect(() => {
    look.current = { yaw: 0, pitch: 0 };
  }, [seatAngle]);

  // Solange man die Karte hält, dreht Ziehen die Karte statt der Kamera.
  useEffect(() => {
    if (!seated || !lookEnabled) return undefined;
    const el = gl.domElement;
    let drag = null;
    let notified = false;
    const notify = () => {
      if (!notified) {
        notified = true;
        onLook?.();
      }
    };

    const onDown = (e) => {
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    };
    const onMove = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      // "Welt greifen": Die Szene folgt dem Finger bzw. der Maus.
      const perPixel = THREE.MathUtils.degToRad(70) / el.clientHeight;
      const l = look.current;
      l.yaw = THREE.MathUtils.clamp(l.yaw + (e.clientX - drag.x) * perPixel, -MAX_YAW, MAX_YAW);
      l.pitch = THREE.MathUtils.clamp(
        l.pitch + (e.clientY - drag.y) * perPixel,
        MIN_PITCH - BASE_PITCH,
        MAX_PITCH - BASE_PITCH,
      );
      drag.x = e.clientX;
      drag.y = e.clientY;
      notify();
    };
    const onUp = (e) => {
      if (drag?.id === e.pointerId) drag = null;
    };
    const onDouble = () => {
      look.current = { yaw: 0, pitch: 0 };
    };
    const isTyping = (e) => e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
    const onKeyDown = (e) => {
      if (isTyping(e)) return;
      const key = e.key.toLowerCase();
      if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd', 'w', 's'].includes(key)) {
        keys.current.add(key);
        notify();
        if (key.startsWith('arrow')) e.preventDefault();
      }
    };
    const onKeyUp = (e) => keys.current.delete(e.key.toLowerCase());
    const onBlur = () => keys.current.clear();

    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    el.addEventListener('dblclick', onDouble);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      el.removeEventListener('dblclick', onDouble);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [gl, seated, onLook, lookEnabled]);

  useFrame(({ camera, clock }, delta) => {
    const portrait = size.width < size.height;
    const fov = seated ? (portrait ? 85 : 68) : portrait ? 70 : 55;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = THREE.MathUtils.damp(camera.fov, fov, 4, delta);
      camera.updateProjectionMatrix();
    }

    if (seated) {
      const l = look.current;
      const k = lookEnabled ? keys.current : new Set();
      const turn = (k.has('arrowleft') || k.has('a') ? 1 : 0) - (k.has('arrowright') || k.has('d') ? 1 : 0);
      const tilt = (k.has('arrowup') || k.has('w') ? 1 : 0) - (k.has('arrowdown') || k.has('s') ? 1 : 0);
      l.yaw = THREE.MathUtils.clamp(l.yaw + turn * KEY_SPEED * delta, -MAX_YAW, MAX_YAW);
      l.pitch = THREE.MathUtils.clamp(
        l.pitch + tilt * KEY_SPEED * delta,
        MIN_PITCH - BASE_PITCH,
        MAX_PITCH - BASE_PITCH,
      );

      const breathe = Math.sin(clock.elapsedTime * 1.1) * 0.006;
      tmp.pos.set(...polar(seatAngle, SEAT_RADIUS - EYE_INSET, EYE_HEIGHT + breathe));
      // Blick zur Tischmitte entspricht yaw = Sitzwinkel (Kamera schaut entlang -z).
      tmp.euler.set(BASE_PITCH + l.pitch, seatAngle + l.yaw, 0, 'YXZ');
      tmp.quat.setFromEuler(tmp.euler);
    } else {
      const t = clock.elapsedTime * 0.07;
      tmp.pos.set(Math.sin(t) * 6, 3.4, Math.cos(t) * 6);
      tmp.matrix.lookAt(tmp.pos, ORBIT_LOOK, tmp.up);
      tmp.quat.setFromRotationMatrix(tmp.matrix);
    }

    // Weicher Übergang (z. B. beim Hinsetzen), danach praktisch direkt.
    const k = 1 - Math.exp(-(seated ? 9 : 2.5) * delta);
    camera.position.lerp(tmp.pos, seated && camera.position.distanceTo(tmp.pos) < 0.5 ? 1 : k * 0.5 + 0.02);
    camera.quaternion.slerp(tmp.quat, seated ? Math.max(k, 0.25) : k);
  });

  return null;
}
