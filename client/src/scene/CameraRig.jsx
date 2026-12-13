import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  LOOK_BASE_PITCH,
  LOOK_MAX_PITCH,
  LOOK_MAX_YAW,
  LOOK_MIN_PITCH,
  SEAT_RADIUS,
  polar,
} from '../layout.js';
import { socket } from '../socket.js';

const EYE_HEIGHT = 1.52;
const EYE_INSET = 0.12; // etwas Richtung Tisch, damit man nicht im eigenen Hocker sitzt
const KEY_SPEED = 1.6; // rad/s mit Pfeiltasten / A, D, W, S
const FOLLOW = 7; // wie schnell der Blick dem Ziel folgt (höher = direkter)
const SEND_INTERVAL = 100; // ms zwischen zwei Blick-Updates an die anderen
const SEND_THRESHOLD = 0.01; // rad; kleinere Änderungen werden nicht gesendet

const ORBIT_LOOK = new THREE.Vector3(0, 1.0, -0.2);
const tmp = {
  pos: new THREE.Vector3(),
  quat: new THREE.Quaternion(),
  euler: new THREE.Euler(0, 0, 0, 'YXZ'),
  matrix: new THREE.Matrix4(),
  up: new THREE.Vector3(0, 1, 0),
};

const clampYaw = (v) => THREE.MathUtils.clamp(v, -LOOK_MAX_YAW, LOOK_MAX_YAW);
const clampPitch = (v) => THREE.MathUtils.clamp(v, LOOK_MIN_PITCH, LOOK_MAX_PITCH);
// Mitte ruhiger, Rand schneller: leichtes Ansteigen zur Bildschirmkante
const curve = (n) => Math.sign(n) * Math.abs(n) ** 1.25;

/**
 * Ego-Perspektive am eigenen Platz.
 * Maus: Der Blick folgt der Cursor-Position (Bildschirmrand = maximal zur Seite), ohne Klicken.
 * Touch: Ziehen. Tastatur: A/D/W/S oder Pfeiltasten.
 * Die Blickrichtung wird gedrosselt an die Mitspieler gesendet.
 */
export default function CameraRig({ seatAngle, onLook, lookEnabled = true, holding = false }) {
  const { gl, size } = useThree();
  const target = useRef({ yaw: 0, pitch: 0 }); // wohin man schauen will
  const look = useRef({ yaw: 0, pitch: 0 }); // tatsächliche, weich nachgeführte Richtung
  const keys = useRef(new Set());
  const sent = useRef({ yaw: 99, pitch: 99, holding: false, at: 0 });
  const seated = seatAngle != null;

  // Neuer Platz: wieder geradeaus schauen.
  useEffect(() => {
    target.current = { yaw: 0, pitch: 0 };
    look.current = { yaw: 0, pitch: 0 };
  }, [seatAngle]);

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

    const onMove = (e) => {
      const t = target.current;
      if (e.pointerType === 'mouse') {
        // Über Buttons und Panels bleibt der Blick stehen, damit man sie bedienen kann.
        if (e.target !== el) return;
        const rect = el.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
        t.yaw = clampYaw(-curve(nx) * LOOK_MAX_YAW);
        t.pitch = clampPitch(ny < 0 ? -ny * LOOK_MAX_PITCH : ny * LOOK_MIN_PITCH);
        notify();
        return;
      }
      if (!drag || drag.id !== e.pointerId) return;
      // Touch: "Welt greifen", die Szene folgt dem Finger.
      const perPixel = THREE.MathUtils.degToRad(70) / el.clientHeight;
      t.yaw = clampYaw(t.yaw + (e.clientX - drag.x) * perPixel);
      t.pitch = clampPitch(t.pitch + (e.clientY - drag.y) * perPixel);
      drag.x = e.clientX;
      drag.y = e.clientY;
      notify();
    };
    const onDown = (e) => {
      if (e.pointerType !== 'mouse') drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    };
    const onUp = (e) => {
      if (drag?.id === e.pointerId) drag = null;
    };
    const onDouble = () => {
      target.current = { yaw: 0, pitch: 0 };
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
      keys.current.clear();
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
      const t = target.current;
      const k = keys.current;
      const turn = (k.has('arrowleft') || k.has('a') ? 1 : 0) - (k.has('arrowright') || k.has('d') ? 1 : 0);
      const tilt = (k.has('arrowup') || k.has('w') ? 1 : 0) - (k.has('arrowdown') || k.has('s') ? 1 : 0);
      t.yaw = clampYaw(t.yaw + turn * KEY_SPEED * delta);
      t.pitch = clampPitch(t.pitch + tilt * KEY_SPEED * delta);

      const l = look.current;
      l.yaw = THREE.MathUtils.damp(l.yaw, t.yaw, FOLLOW, delta);
      l.pitch = THREE.MathUtils.damp(l.pitch, t.pitch, FOLLOW, delta);

      const breathe = Math.sin(clock.elapsedTime * 1.1) * 0.006;
      tmp.pos.set(...polar(seatAngle, SEAT_RADIUS - EYE_INSET, EYE_HEIGHT + breathe));
      // Blick zur Tischmitte entspricht yaw = Sitzwinkel (Kamera schaut entlang -z).
      tmp.euler.set(LOOK_BASE_PITCH + l.pitch, seatAngle + l.yaw, 0, 'YXZ');
      tmp.quat.setFromEuler(tmp.euler);

      // Blickrichtung gedrosselt an die anderen senden (nur bei Änderung)
      const now = performance.now();
      const s = sent.current;
      const changed =
        Math.abs(s.yaw - l.yaw) > SEND_THRESHOLD || Math.abs(s.pitch - l.pitch) > SEND_THRESHOLD || s.holding !== holding;
      if (changed && now - s.at > SEND_INTERVAL && socket.connected) {
        const yaw = Math.round(l.yaw * 100) / 100;
        const pitch = Math.round(l.pitch * 100) / 100;
        socket.volatile.emit('look', { yaw, pitch, holding });
        sent.current = { yaw, pitch, holding, at: now };
      }
    } else {
      const t = clock.elapsedTime * 0.07;
      tmp.pos.set(Math.sin(t) * 6, 3.4, Math.cos(t) * 6);
      tmp.matrix.lookAt(tmp.pos, ORBIT_LOOK, tmp.up);
      tmp.quat.setFromRotationMatrix(tmp.matrix);
    }

    // Weicher Übergang (z. B. beim Hinsetzen), danach direkt.
    const k = 1 - Math.exp(-(seated ? 9 : 2.5) * delta);
    camera.position.lerp(tmp.pos, seated && camera.position.distanceTo(tmp.pos) < 0.5 ? 1 : k * 0.5 + 0.02);
    camera.quaternion.slerp(tmp.quat, seated ? Math.max(k, 0.25) : k);
  });

  return null;
}
