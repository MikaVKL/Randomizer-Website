import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  LOOK_BASE_PITCH,
  LOOK_MAX_PITCH,
  LOOK_MAX_YAW,
  LOOK_MIN_PITCH,
  SEAT_RADIUS,
  CARD_SPOT_RADIUS,
  TABLE_TOP,
  polar,
} from '../layout.js';
import { socket } from '../socket.js';
import { getPlayerId } from '../identity.js';
import { fx, sinkDepth, drunkStrength } from '../fx.js';
import { setListener } from '../sound.js';

const EYE_HEIGHT = 1.52;
const EYE_INSET = 0.12; // etwas Richtung Tisch, damit man nicht im eigenen Hocker sitzt
const KEY_SPEED = 1.6; // rad/s mit Pfeiltasten / A, D, W, S
const FOLLOW = 7; // wie schnell der Blick dem Ziel folgt (höher = direkter)
const SEND_INTERVAL = 100; // ms zwischen zwei Blick-Updates an die anderen
const SEND_THRESHOLD = 0.01; // rad; kleinere Änderungen werden nicht gesendet
const MAX_ZOOM = 2.4; // Mausrad
const HOLD_ZOOM = 1.9; // rechte Maustaste halten
const FOCUS_ZOOM = 1.3; // kurzer Blick auf die eigene Karte nach dem Austeilen
// Blick vom Platz auf den eigenen Kartenplatz (relativ zur Grundneigung)
const FOCUS_PITCH =
  -Math.atan2(EYE_HEIGHT - TABLE_TOP, SEAT_RADIUS - EYE_INSET - CARD_SPOT_RADIUS) - LOOK_BASE_PITCH;

const ORBIT_LOOK = new THREE.Vector3(0, 1.0, -0.2);
const tmp = {
  ear: new THREE.Vector3(),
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
 * Zoom: Mausrad oder rechte Maustaste halten (Handy: zwei Finger auseinander).
 * focus = { start, end } (performance.now in ms): in diesem Fenster wird der Blick auf die
 * eigene Karte gelenkt und leicht herangezoomt.
 * Die Blickrichtung wird gedrosselt an die Mitspieler gesendet.
 */
export default function CameraRig({ seatAngle, onLook, lookEnabled = true, holding = false, focus = null, fallStart = null, sizeScale = 1, drunkUntil = 0, drunkLevel = 0 }) {
  const eyeScale = useRef(1);
  const { gl, size } = useThree();
  const target = useRef({ yaw: 0, pitch: 0 }); // wohin man schauen will
  const look = useRef({ yaw: 0, pitch: 0 }); // tatsächliche, weich nachgeführte Richtung
  const keys = useRef(new Set());
  const sent = useRef({ yaw: 99, pitch: 99, holding: false, zoom: false, at: 0 });
  const zoom = useRef({ wheel: 1, rightHeld: false, current: 1 });
  const warped = useRef(false);
  const lastEar = useRef(0);
  const focusRef = useRef(focus);
  focusRef.current = focus;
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
        // Gesten-Rad offen (R gehalten): Blick bleibt eingefroren, die Maus wählt eine Geste
        if (fx.emoteWheel) return;
        // Über Buttons und Panels bleibt der Blick stehen, damit man sie bedienen kann.
        if (e.target !== el) return;
        // Über einem Spielautomaten bleibt der Blick stehen, damit man ihn anklicken kann.
        if (fx.lookHold > 0) return;
        const rect = el.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
        t.yaw = clampYaw(-curve(nx) * LOOK_MAX_YAW);
        t.pitch = clampPitch(ny < 0 ? -ny * LOOK_MAX_PITCH : ny * LOOK_MIN_PITCH);
        notify();
        return;
      }
      if (onPinchMove(e)) return;
      if (!drag || drag.id !== e.pointerId) return;
      // Touch: "Welt greifen", die Szene folgt dem Finger (gezoomt entsprechend feiner).
      const perPixel = THREE.MathUtils.degToRad(70) / el.clientHeight / zoom.current.current;
      t.yaw = clampYaw(t.yaw + (e.clientX - drag.x) * perPixel);
      t.pitch = clampPitch(t.pitch + (e.clientY - drag.y) * perPixel);
      drag.x = e.clientX;
      drag.y = e.clientY;
      notify();
    };
    const touches = new Map();
    let pinch = null;
    const onDown = (e) => {
      if (e.pointerType === 'mouse') {
        if (e.button === 2) zoom.current.rightHeld = true;
        return;
      }
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: zoom.current.wheel };
        drag = null;
      } else if (touches.size === 1) {
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      }
    };
    const onUp = (e) => {
      if (e.pointerType === 'mouse' && e.button === 2) zoom.current.rightHeld = false;
      touches.delete(e.pointerId);
      if (touches.size < 2) pinch = null;
      if (drag?.id === e.pointerId) drag = null;
    };
    const onPinchMove = (e) => {
      if (!touches.has(e.pointerId)) return false;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!pinch) return false;
      const [a, b] = [...touches.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      zoom.current.wheel = THREE.MathUtils.clamp((pinch.zoom * dist) / Math.max(pinch.dist, 1), 1, MAX_ZOOM);
      return true;
    };
    const onWheel = (e) => {
      e.preventDefault();
      const z = zoom.current;
      z.wheel = THREE.MathUtils.clamp(z.wheel * Math.exp(-e.deltaY * 0.0015), 1, MAX_ZOOM);
    };
    const onContextMenu = (e) => e.preventDefault();
    const onDouble = () => {
      target.current = { yaw: 0, pitch: 0 };
      zoom.current.wheel = 1;
    };
    const isTyping = (e) =>
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLSelectElement ||
      e.target instanceof HTMLTextAreaElement;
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
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      el.removeEventListener('dblclick', onDouble);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('contextmenu', onContextMenu);
      zoom.current.rightHeld = false;
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      keys.current.clear();
    };
  }, [gl, seated, onLook, lookEnabled]);

  useFrame(({ camera, clock }, delta) => {
    const now = performance.now();
    const f = focusRef.current;
    const focusing = seated && !holding && f != null && now >= f.start && now < f.end;

    // Zoom: Karte in der Hand = kein Zoom, sonst Mausrad / rechte Taste / Fokus
    const z = zoom.current;
    let zoomTarget = 1;
    if (seated && !holding) {
      zoomTarget = Math.max(z.wheel, z.rightHeld ? HOLD_ZOOM : 1, focusing ? FOCUS_ZOOM : 1);
    }
    z.current = THREE.MathUtils.damp(z.current, zoomTarget, focusing ? 2.5 : 8, delta);
    // Selbst gezoomt (nicht der automatische Blick zur Karte): die eigene Figur hebt bei den anderen ein Monokel.
    const zooming = seated && !holding && (z.wheel > 1.15 || z.rightHeld);

    const portrait = size.width < size.height;
    const baseFov = seated ? (portrait ? 85 : 68) : portrait ? 70 : 55;
    // Zoom über den Sichtwinkel (Tangens, damit sich der Faktor wie eine Vergrößerung anfühlt)
    const fov = THREE.MathUtils.radToDeg(
      2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(baseFov) / 2) / z.current),
    );
    // Beschwipst: leichte "Übelkeit", das Bild atmet und verzieht sich sanft (mehr Shots = etwas stärker)
    const drunkLeft = seated ? Math.max(0, drunkUntil - now) : 0;
    // Stärke wächst mit jedem Shot (bis Stufe 5), blendet in den letzten 3 Sekunden aus
    const nausea = Math.min(1, drunkLeft / 3000) * drunkStrength(Math.max(1, drunkLevel));
    if (Math.abs(camera.fov - fov) > 0.01 || nausea > 0 || warped.current) {
      if (Math.abs(camera.fov - fov) > 0.01) camera.fov = THREE.MathUtils.damp(camera.fov, fov, seated ? 12 : 4, delta);
      camera.updateProjectionMatrix();
      warped.current = nausea > 0;
      if (nausea > 0) {
        const t = clock.elapsedTime;
        const e = camera.projectionMatrix.elements;
        e[0] *= 1 + Math.sin(t * 1.3) * 0.045 * nausea;
        e[5] *= 1 + Math.sin(t * 1.05 + 1.7) * 0.045 * nausea;
        e[4] = Math.sin(t * 0.8) * 0.03 * nausea; // leichtes Verziehen (Scherung)
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      }
    }

    if (seated) {
      const t = target.current;
      const k = keys.current;
      const turn = (k.has('arrowleft') || k.has('a') ? 1 : 0) - (k.has('arrowright') || k.has('d') ? 1 : 0);
      const tilt = (k.has('arrowup') || k.has('w') ? 1 : 0) - (k.has('arrowdown') || k.has('s') ? 1 : 0);
      t.yaw = clampYaw(t.yaw + turn * KEY_SPEED * delta);
      t.pitch = clampPitch(t.pitch + tilt * KEY_SPEED * delta);

      const l = look.current;
      // Gekickt: Man fällt ins Loch und schaut dabei nach oben zum Licht.
      const fallT = fallStart == null ? null : (now - fallStart) / 1000;
      const falling = fallT != null && fallT > 1.1;
      // Nach dem Austeilen kurz zur eigenen Karte schauen, danach übernimmt wieder die Maus.
      // Türsteher-Gag: alle schauen hin (außer dem Opfer selbst)
      const w = fx.watch;
      let watchYaw = null;
      let watchPitch = 0;
      if (w && now >= w.start && now < w.until && w.victimId !== getPlayerId() && !falling) {
        const [cx, , cz] = polar(seatAngle, SEAT_RADIUS - EYE_INSET);
        const dx = w.x - cx;
        const dz = w.z - cz;
        let yaw = Math.atan2(-dx, -dz) - seatAngle;
        yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
        watchYaw = clampYaw(yaw);
        watchPitch = clampPitch(Math.atan2(w.y - EYE_HEIGHT, Math.hypot(dx, dz)) - LOOK_BASE_PITCH);
      }
      const watching = watchYaw != null;
      const goalYaw = falling ? 0 : watching ? watchYaw : focusing ? 0 : t.yaw;
      const goalPitch = falling ? LOOK_MAX_PITCH : watching ? watchPitch : focusing ? FOCUS_PITCH : t.pitch;
      // nach dem Gesten-Rad gleitet der Blick sanft zurück zur Maus
      const follow = focusing || watching ? 3.5 : now < (fx.lookGlideUntil ?? 0) ? 3 : FOLLOW;
      l.yaw = THREE.MathUtils.damp(l.yaw, goalYaw, follow, delta);
      l.pitch = THREE.MathUtils.damp(l.pitch, goalPitch, follow, delta);
      fx.myYaw = l.yaw; // für Gesten (Zeigen in Blickrichtung)

      const breathe = Math.sin(clock.elapsedTime * 1.1) * 0.006;
      const fall = fallT == null ? 0 : sinkDepth(fallT);
      // Geschrumpft oder riesig: Augenhöhe wächst mit
      eyeScale.current = THREE.MathUtils.damp(eyeScale.current, sizeScale, 5, delta);
      tmp.pos.set(...polar(seatAngle, SEAT_RADIUS - EYE_INSET, EYE_HEIGHT * eyeScale.current + breathe - fall));
      // Beschwipst: alles schwankt
      const drunk = Math.min(1, Math.max(0, (drunkUntil - now) / 3000)) * drunkStrength(Math.max(1, drunkLevel));
      const sway = clock.elapsedTime;
      const roll =
        (fallT == null ? 0 : Math.sin(fallT * 9) * 0.12 * Math.min(1, fall * 2)) + Math.sin(sway * 0.9) * 0.09 * drunk;
      const drunkYaw = Math.sin(sway * 0.63) * 0.07 * drunk;
      const drunkPitch = Math.sin(sway * 1.1 + 1) * 0.04 * drunk;
      // Blick zur Tischmitte entspricht yaw = Sitzwinkel (Kamera schaut entlang -z).
      tmp.euler.set(LOOK_BASE_PITCH + l.pitch + drunkPitch, seatAngle + l.yaw + drunkYaw, roll, 'YXZ');
      tmp.quat.setFromEuler(tmp.euler);

      // Blickrichtung gedrosselt an die anderen senden (nur bei Änderung)
      const s = sent.current;
      const changed =
        Math.abs(s.yaw - l.yaw) > SEND_THRESHOLD ||
        Math.abs(s.pitch - l.pitch) > SEND_THRESHOLD ||
        s.holding !== holding ||
        s.zoom !== zooming ||
        now - s.at > 2000; // gelegentlich auffrischen, falls ein Update unterwegs verloren ging
      if (changed && now - s.at > SEND_INTERVAL && socket.connected) {
        const yaw = Math.round(l.yaw * 100) / 100;
        const pitch = Math.round(l.pitch * 100) / 100;
        socket.volatile.emit('look', { yaw, pitch, holding, zoom: zooming });
        sent.current = { yaw, pitch, holding, zoom: zooming, at: now };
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
    // Erdbeben (z. B. wenn sich der Boden auftut)
    if (now < fx.shakeUntil) {
      const amp = fx.shakeAmp * Math.min(1, (fx.shakeUntil - now) / 500);
      camera.position.x += (Math.random() - 0.5) * amp;
      camera.position.y += (Math.random() - 0.5) * amp;
      camera.position.z += (Math.random() - 0.5) * amp;
    }
    // Räumlicher Klang: Ohren sitzen an der Kamera
    if (now - lastEar.current > 60) {
      lastEar.current = now;
      camera.getWorldDirection(tmp.ear);
      setListener(camera.position.x, camera.position.y, camera.position.z, tmp.ear.x, tmp.ear.y, tmp.ear.z);
    }
  });

  return null;
}
