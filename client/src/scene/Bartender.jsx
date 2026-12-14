import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SEAT_RADIUS, polar } from '../layout.js';
import { BAR_TIMING, fx } from '../fx.js';
import { emitWithAck } from '../socket.js';
import { Arm, HEAD_Y as SEAT_HEAD_Y, SHOT_POS, SIZE_SCALE, ShotGlass, solveArm } from './Seat.jsx';

/*
 * Barkeeper hinter dem Tresen (eigene Figur): weißes Hemd mit hochgekrempelten Ärmeln, Weste,
 * Fliege, Glatze mit Haarkranz und großem Schnurrbart. Er poliert Gläser, zapft auf Bestellung
 * und schickt das Glas im Bogen zum Platz. Wer zu oft bestellt, bekommt eine Flasche an den Kopf.
 * Der Zapfhahn auf dem Tresen ist anklickbar (Selbstbedienung, wenn der Host sie erlaubt).
 */

const ROOT = new THREE.Vector3(-0.75, 0, -5.98); // steht hinter dem Tresen, Blick zum Tisch (+z)
const SHOULDER = new THREE.Vector3(0.2, 1.5, 0);
const HEAD_Y = 1.78;
const TAP = new THREE.Vector3(-0.3, 1.145, 0.42); // Zapfhahn in Figur-Koordinaten (auf dem Tresen)
const SPOUT = new THREE.Vector3(TAP.x, 1.38, TAP.z + 0.07);
const HANDLE = new THREE.Vector3(TAP.x, 1.6, TAP.z - 0.02);
const REST_R = new THREE.Vector3(-0.06, 1.3, 0.3);
const REST_L = new THREE.Vector3(0.1, 1.28, 0.28);

const win = (t, a, b, fade = 0.15) =>
  THREE.MathUtils.smoothstep(t, a, a + fade) * (1 - THREE.MathUtils.smoothstep(t, b - fade, b));
const toast = (text) => window.dispatchEvent(new CustomEvent('impostor-toast', { detail: text }));

function faceTexture() {
  // 2:1 wie die Kugel-Abwicklung, Gesichtsmitte bei u = 0.25 (x = 128) zeigt nach +z
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const cx = 128;
  ctx.fillStyle = '#e4b48e';
  ctx.fillRect(0, 0, W, H);
  const blob = (x, y, rx, ry, color) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
    ctx.translate(-x, -y);
    ctx.fillStyle = g;
    ctx.fillRect(x - Math.max(rx, ry), y - Math.max(rx, ry), 2 * Math.max(rx, ry), 2 * Math.max(rx, ry));
    ctx.restore();
  };
  // Glanz auf der Glatze, rote Nase und Wangen
  blob(cx, 30, 70, 30, 'rgba(255, 235, 215, 0.6)');
  for (const side of [-1, 1]) blob(cx + side * 48, 150, 24, 20, 'rgba(210, 90, 70, 0.35)');
  // Haarkranz hinten und an den Seiten (Rest der Abwicklung)
  ctx.fillStyle = '#3a2a22';
  ctx.fillRect(cx + 70, 85, W - 140, 70);
  for (let i = 0; i < 400; i++) {
    ctx.fillRect(cx + 66 + Math.random() * (W - 132), 78 + Math.random() * 84, 2, 3);
  }
  // Augen: freundlich, leicht zusammengekniffen
  for (const side of [-1, 1]) {
    const ex = cx + side * 27;
    ctx.fillStyle = '#fbf6ec';
    ctx.beginPath();
    ctx.ellipse(ex, 118, 12, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4a3020';
    ctx.beginPath();
    ctx.arc(ex + side * -1, 118, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(ex + side * -1, 118, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#7a4a34';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(ex, 116, 13, 8, 0, Math.PI * 1.05, Math.PI * 1.95); // Lid
    ctx.stroke();
    // buschige Augenbrauen
    ctx.fillStyle = '#3a2a22';
    ctx.save();
    ctx.translate(ex, 100);
    ctx.rotate(side * 0.12);
    ctx.fillRect(-15, -4, 30, 8);
    ctx.restore();
    // Lachfältchen
    ctx.strokeStyle = 'rgba(140, 80, 60, 0.5)';
    ctx.lineWidth = 1.5;
    for (const k of [-1, 0, 1]) {
      ctx.beginPath();
      ctx.moveTo(ex + side * 15, 118 + k * 4);
      ctx.lineTo(ex + side * 22, 116 + k * 7);
      ctx.stroke();
    }
  }
  // großer Walross-Schnurrbart
  ctx.fillStyle = '#3a2a22';
  ctx.beginPath();
  ctx.moveTo(cx, 158);
  ctx.bezierCurveTo(cx - 20, 150, cx - 48, 154, cx - 54, 178);
  ctx.bezierCurveTo(cx - 40, 172, cx - 22, 176, cx, 170);
  ctx.bezierCurveTo(cx + 22, 176, cx + 40, 172, cx + 54, 178);
  ctx.bezierCurveTo(cx + 48, 154, cx + 20, 150, cx, 158);
  ctx.fill();
  // Mund (Grinsen) und Kinn
  ctx.strokeStyle = '#7a3a2a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, 176, 16, 0.2 * Math.PI, 0.8 * Math.PI);
  ctx.stroke();
  blob(cx, 212, 30, 14, 'rgba(150, 90, 60, 0.3)');

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function signTexture(text, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1b130d';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#8a6a32';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 90);
  ctx.fillStyle = color;
  ctx.font = 'bold 34px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 50);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Weltposition eines Punktes am Sitzplatz (gleiche Drehung wie im Seat). */
function seatPoint(angle, local, out) {
  const [x, , z] = polar(angle, SEAT_RADIUS);
  const r = angle + Math.PI;
  out.set(x + local.x * Math.cos(r) + local.z * Math.sin(r), local.y, z - local.x * Math.sin(r) + local.z * Math.cos(r));
  return out;
}

/** Wurfbahn: gerade von a nach b, dazu ein Bogen nach oben. */
function arc(a, b, k, height, out) {
  out.lerpVectors(a, b, k);
  out.y += height * 4 * k * (1 - k);
  return out;
}

export default function Bartender({ players, angleOf, selfService = true }) {
  const body = useRef();
  const head = useRef();
  const leftArm = useRef();
  const rightArm = useRef();
  const handle = useRef();
  const pourGlass = useRef();
  const beer = useRef();
  const stream = useRef();
  const flyGlass = useRef();
  const rag = useRef();
  const bottle = useRef();
  const heldBottle = useRef();
  const current = useRef(null); // { type, id, at, from, to, height }
  const vec = useMemo(
    () => ({
      shoulder: new THREE.Vector3(),
      hand: new THREE.Vector3(),
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      p: new THREE.Vector3(),
      local: new THREE.Vector3(),
    }),
    [],
  );
  const playersRef = useRef(players);
  playersRef.current = players;
  const angleRef = useRef(angleOf);
  angleRef.current = angleOf;

  const mats = useMemo(() => {
    const m = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });
    const shirt = m('#f1ede4');
    return {
      jacket: shirt, // Oberarm: Hemdsärmel
      sleeveLower: m('#e0aa84', { flatShading: true }), // hochgekrempelt: Unterarm nackt
      shirt,
      skin: m('#e0aa84', { flatShading: true }),
      vest: m('#3b2418', { roughness: 0.6, flatShading: true }),
      bow: m('#7c1414', { roughness: 0.45 }),
      apron: m('#1d1d22', { roughness: 0.9 }),
      face: new THREE.MeshStandardMaterial({ map: faceTexture(), roughness: 0.7 }),
      hair: m('#3a2a22'),
      chrome: m('#c9ced6', { metalness: 0.9, roughness: 0.2 }),
      brass: m('#c9a050', { metalness: 0.85, roughness: 0.25 }),
      glass: new THREE.MeshStandardMaterial({ color: '#e4f2ff', transparent: true, opacity: 0.35, roughness: 0.05, depthWrite: false }),
      beer: new THREE.MeshStandardMaterial({ color: '#e8a028', emissive: '#5a3008', roughness: 0.2 }),
      foam: m('#fffaf0', { roughness: 0.9 }),
      bottle: new THREE.MeshStandardMaterial({ color: '#2f6b2a', transparent: true, opacity: 0.85, roughness: 0.1 }),
      label: m('#e8d8a8'),
      rag: m('#d8d2c0', { roughness: 1 }),
      sign: new THREE.MeshBasicMaterial({ map: signTexture('Selbst zapfen!', '#ffd27a'), toneMapped: false }),
      closed: new THREE.MeshBasicMaterial({ map: signTexture('Geschlossen', '#ff7a6a'), toneMapped: false }),
      handles: ['#c0392b', '#e0a526', '#2e7d4f'].map((c) => m(c, { roughness: 0.4 })),
    };
  }, []);
  useEffect(
    () => () =>
      Object.values(mats)
        .flat()
        .forEach((mat) => {
          mat.map?.dispose();
          mat.dispose();
        }),
    [mats],
  );

  const order = async (e) => {
    e.stopPropagation();
    const res = await emitWithAck('bar:order', {});
    if (res?.error) toast(res.error);
    else if (res?.bonk) toast('Der Barkeeper hat genug von dir! 🍾');
    else if (res?.left === 0) toast('Der Barkeeper schaut dich schon schief an …');
  };
  const hover = (on) => (e) => {
    e.stopPropagation();
    fx.lookHold = Math.max(0, fx.lookHold + (on ? 1 : -1));
    document.body.style.cursor = on ? 'pointer' : '';
  };

  useFrame((state, delta) => {
    if (!body.current || !leftArm.current || !rightArm.current) return;
    const now = performance.now();
    const clock = state.clock.elapsedTime;

    // Neue Aktion vom Server übernehmen und Ziel berechnen
    const ev = fx.barEvent;
    if (ev && current.current?.at !== ev.at) {
      const target = playersRef.current.find((p) => p.id === ev.id);
      const angle = angleRef.current.get(ev.id);
      if (target && angle != null) {
        const from = new THREE.Vector3();
        const to = new THREE.Vector3();
        if (ev.type === 'serve') {
          from.copy(SPOUT).add(ROOT);
          from.y -= 0.12;
          seatPoint(angle, SHOT_POS(Math.min(2, target.shots ?? 0)), to);
        } else {
          from.set(-0.2, 1.95, -0.2).add(ROOT);
          const sc = SIZE_SCALE[target.size] ?? 1;
          seatPoint(angle, vec.local.set(0, SEAT_HEAD_Y * sc + 0.1, 0), to);
        }
        current.current = { ...ev, from, to, height: 0.55 + from.distanceTo(to) * 0.07 };
      } else {
        current.current = { ...ev, from: null };
      }
    }
    const c = current.current;
    const t = c ? (now - c.at) / 1000 : Infinity;
    const serving = c?.type === 'serve' && t < 2.6;
    const throwing = c?.type === 'bonk' && t < 2.0;

    // Körper: leicht wippen, beim Werfen ausholen
    const windUp = throwing ? win(t, 0.3, BAR_TIMING.bonkThrow + 0.05, 0.2) : 0;
    const follow = throwing ? win(t, BAR_TIMING.bonkThrow, 1.5, 0.1) : 0;
    body.current.rotation.y = THREE.MathUtils.damp(
      body.current.rotation.y,
      serving ? -0.25 * win(t, 0, 1.3, 0.25) : 0.35 * windUp - 0.3 * follow,
      8,
      delta,
    );
    body.current.rotation.x = THREE.MathUtils.damp(body.current.rotation.x, -0.12 * windUp + 0.18 * follow, 8, delta);
    // Kopf schaut zum Zapfhahn bzw. zum Ziel, sonst gemütlich umher
    let lookYaw = Math.sin(clock * 0.35) * 0.35;
    if (serving) lookYaw = t < 1.05 ? -0.5 : 0.2;
    if (throwing || (c?.from && t < 3.5)) {
      const dx = c?.to ? c.to.x - ROOT.x : 0;
      const dz = c?.to ? c.to.z - ROOT.z : 1;
      if (!serving || t >= 1.05) lookYaw = Math.atan2(dx, dz);
    }
    head.current.rotation.y = THREE.MathUtils.damp(head.current.rotation.y, lookYaw - body.current.rotation.y, 6, delta);
    head.current.rotation.x = THREE.MathUtils.damp(head.current.rotation.x, serving && t < 1.05 ? 0.3 : 0.05, 6, delta);

    body.current.updateMatrix();
    // Hände: Ruhe = Glas polieren (rechte Hand kreist mit dem Tuch)
    const polish = !serving && !throwing;
    const rHand = vec.a.copy(REST_R);
    if (polish) rHand.add(vec.p.set(Math.cos(clock * 5) * 0.035, Math.sin(clock * 5) * 0.025, 0));
    const lHand = vec.b.copy(REST_L);
    // Zapfen: rechte Hand am Hahn, linke Hand mit Glas unter dem Auslauf
    let pull = 0;
    if (serving) {
      const atTap = win(t, 0.1, 1.05, 0.2);
      pull = win(t, 0.3, 0.95, 0.12);
      vec.hand.copy(HANDLE).add(vec.p.set(0, 0, 0.06 * pull));
      vec.hand.y -= 0.05 * pull;
      rHand.lerp(vec.hand, atTap);
      vec.hand.copy(SPOUT);
      vec.hand.y -= 0.18;
      lHand.lerp(vec.hand, win(t, 0.05, 1.1, 0.2));
      // Schwung beim Losschicken
      lHand.add(vec.p.set(0.05, 0.12, 0.15).multiplyScalar(win(t, 0.95, 1.3, 0.1)));
    }
    if (throwing) {
      // Flasche unter dem Tresen greifen, weit ausholen, werfen
      const grab = win(t, 0, 0.45, 0.15);
      rHand.lerp(vec.hand.set(-0.25, 1.05, 0.25), grab);
      rHand.lerp(vec.hand.set(-0.28, 2.0, -0.25), windUp);
      rHand.lerp(vec.hand.set(-0.12, 1.55, 0.5), follow);
    }
    for (const [arm, side, hand] of [
      [leftArm.current, 1, lHand],
      [rightArm.current, -1, rHand],
    ]) {
      vec.shoulder.set(SHOULDER.x * side, SHOULDER.y, SHOULDER.z).applyMatrix4(body.current.matrix);
      solveArm(arm, vec.shoulder, vec.local.copy(hand), side);
    }
    handle.current.rotation.x = 0.7 * pull;

    // Tuch und Glas in den Händen
    rag.current.visible = polish;
    rag.current.position.copy(rightArm.current.hand.position);
    pourGlass.current.visible = serving && t > 0.05 && t < BAR_TIMING.serveFly;
    pourGlass.current.position.copy(leftArm.current.hand.position);
    pourGlass.current.position.y += 0.06;
    beer.current.scale.y = Math.max(0.01, THREE.MathUtils.smoothstep(t, 0.35, 0.95));
    stream.current.visible = serving && pull > 0.5;
    heldBottle.current.visible = throwing && t > 0.25 && t < BAR_TIMING.bonkThrow;
    heldBottle.current.position.copy(rightArm.current.hand.position);

    // Fliegendes Glas (Weltkoordinaten)
    const g = flyGlass.current;
    const k = (t - BAR_TIMING.serveFly) / (BAR_TIMING.serveLand - BAR_TIMING.serveFly);
    g.visible = c?.type === 'serve' && !!c.from && k >= 0 && k <= 1.15;
    if (g.visible) {
      arc(c.from, c.to, Math.min(1, k), c.height, g.position);
      g.rotation.set(0, 0, k < 1 ? Math.sin(k * Math.PI) * 0.4 : 0);
      g.scale.setScalar(1 + 0.6 * Math.sin(Math.min(1, k) * Math.PI)); // im Flug gut sichtbar
    }
    // Fliegende Flasche: dreht sich, trifft den Kopf, fällt runter
    const b = bottle.current;
    const kb = (t - BAR_TIMING.bonkThrow) / (BAR_TIMING.bonkHit - BAR_TIMING.bonkThrow);
    b.visible = c?.type === 'bonk' && !!c.from && kb >= 0 && t < BAR_TIMING.bonkHit + 0.9;
    if (b.visible) {
      if (kb <= 1) {
        arc(c.from, c.to, kb, c.height * 0.6, b.position);
        b.rotation.set(kb * 14, 0, kb * 3);
      } else {
        // abprallen und zu Boden fallen
        const f = t - BAR_TIMING.bonkHit;
        vec.p.subVectors(c.to, c.from).setY(0).normalize();
        b.position.copy(c.to).addScaledVector(vec.p, -0.5 * f);
        b.position.y = Math.max(0.05, c.to.y + 1.2 * f - 4.9 * f * f);
        b.rotation.x += delta * 9;
      }
    }
  });

  const tap = ROOT.clone().add(TAP);
  return (
    <>
      <group position={ROOT.toArray()}>
        <group ref={body}>
          {/* Schürze und Hosenbund (unten verdeckt der Tresen) */}
          <mesh position={[0, 0.85, 0.02]} scale={[1, 1, 0.75]} material={mats.apron}>
            <cylinderGeometry args={[0.2, 0.22, 0.6, 12]} />
          </mesh>
          {/* Oberkörper: Hemd mit Weste */}
          <mesh position={[0, 1.28, 0]} scale={[1, 1, 0.72]} material={mats.vest} castShadow>
            <capsuleGeometry args={[0.21, 0.34, 4, 10]} />
          </mesh>
          <mesh position={[0, 1.4, 0.14]} rotation={[0.1, 0, Math.PI]} material={mats.shirt}>
            <circleGeometry args={[0.085, 3]} />
          </mesh>
          {/* Westenknöpfe */}
          {[1.3, 1.22, 1.14].map((y) => (
            <mesh key={y} position={[0, y, 0.157]} material={mats.brass}>
              <sphereGeometry args={[0.011, 6, 5]} />
            </mesh>
          ))}
          {/* Fliege */}
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * 0.03, 1.5, 0.12]} rotation={[0, 0, (side * Math.PI) / 2]} material={mats.bow}>
              <coneGeometry args={[0.028, 0.05, 4]} />
            </mesh>
          ))}
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * SHOULDER.x, SHOULDER.y, -0.02]} material={mats.shirt}>
              <sphereGeometry args={[0.075, 8, 6]} />
            </mesh>
          ))}
          <mesh position={[0, 1.58, 0]} material={mats.skin}>
            <cylinderGeometry args={[0.06, 0.07, 0.12, 8]} />
          </mesh>
          <mesh position={[0, 1.54, 0]} material={mats.shirt}>
            <cylinderGeometry args={[0.08, 0.085, 0.05, 10]} />
          </mesh>
          {/* Kopf: Glatze mit Haarkranz, Gesicht aufgemalt */}
          <group ref={head} position={[0, HEAD_Y, 0]}>
            <mesh material={mats.face} scale={[0.95, 1.02, 1]} castShadow>
              <sphereGeometry args={[0.165, 16, 12]} />
            </mesh>
            <mesh position={[0, -0.005, 0.16]} scale={[1, 0.9, 1]} material={mats.skin}>
              <sphereGeometry args={[0.03, 8, 6]} />
            </mesh>
            {[-1, 1].map((side) => (
              <mesh key={side} position={[side * 0.155, -0.005, -0.01]} scale={[0.45, 1, 0.75]} material={mats.skin}>
                <sphereGeometry args={[0.038, 6, 5]} />
              </mesh>
            ))}
          </group>
        </group>
        <Arm armRef={leftArm} mats={mats} side={1} />
        <Arm armRef={rightArm} mats={mats} side={-1} />
        {/* Poliertuch */}
        <mesh ref={rag} material={mats.rag} scale={[1, 0.5, 1]}>
          <sphereGeometry args={[0.05, 7, 5]} />
        </mesh>
        {/* Glas, das gerade gezapft wird */}
        <group ref={pourGlass} visible={false}>
          <mesh material={mats.glass}>
            <cylinderGeometry args={[0.035, 0.03, 0.12, 12, 1, true]} />
          </mesh>
          <group position={[0, -0.055, 0]}>
            <mesh ref={beer} material={mats.beer} position={[0, 0, 0]}>
              <cylinderGeometry args={[0.031, 0.028, 0.1, 12]} />
            </mesh>
          </group>
        </group>
        {/* Bierstrahl */}
        <mesh ref={stream} position={[SPOUT.x, SPOUT.y - 0.1, SPOUT.z]} material={mats.beer} visible={false}>
          <cylinderGeometry args={[0.006, 0.006, 0.2, 6]} />
        </mesh>
        {/* Flasche in der Hand vor dem Wurf */}
        <group ref={heldBottle} visible={false}>
          <Bottle mats={mats} />
        </group>
      </group>

      {/* Zapfanlage auf dem Tresen (anklickbar) */}
      <group position={tap.toArray()} onClick={order} onPointerOver={hover(true)} onPointerOut={hover(false)}>
        <mesh position={[0, 0.01, 0.06]} material={mats.chrome}>
          <boxGeometry args={[0.3, 0.02, 0.14]} />
        </mesh>
        <mesh position={[0, 0.17, 0]} material={mats.chrome}>
          <cylinderGeometry args={[0.035, 0.045, 0.32, 14]} />
        </mesh>
        <mesh position={[0, 0.33, 0]} rotation={[0, 0, Math.PI / 2]} material={mats.chrome}>
          <cylinderGeometry args={[0.05, 0.05, 0.3, 16]} />
        </mesh>
        {[-0.1, 0, 0.1].map((x, i) => (
          <group key={x} position={[x, 0.3, 0.05]}>
            {/* Auslauf */}
            <mesh position={[0, -0.03, 0.03]} rotation={[Math.PI / 2, 0, 0]} material={mats.chrome}>
              <cylinderGeometry args={[0.01, 0.012, 0.06, 8]} />
            </mesh>
            <mesh position={[0, -0.06, 0.055]} material={mats.chrome}>
              <cylinderGeometry args={[0.008, 0.01, 0.04, 8]} />
            </mesh>
            {/* Griff (der mittlere bewegt sich beim Zapfen) */}
            <group ref={i === 1 ? handle : undefined} position={[0, 0.05, -0.02]}>
              <mesh position={[0, 0.08, 0]} material={mats.handles[i]}>
                <cylinderGeometry args={[0.014, 0.018, 0.16, 10]} />
              </mesh>
              <mesh position={[0, 0.17, 0]} material={mats.brass}>
                <sphereGeometry args={[0.02, 10, 8]} />
              </mesh>
            </group>
          </group>
        ))}
        {/* Schild */}
        <mesh position={[0, 0.66, -0.02]} material={selfService ? mats.sign : mats.closed}>
          <planeGeometry args={[0.36, 0.135]} />
        </mesh>
        <mesh position={[0, 0.53, -0.025]} material={mats.chrome}>
          <cylinderGeometry args={[0.006, 0.006, 0.12, 6]} />
        </mesh>
      </group>

      {/* fliegendes Glas und fliegende Flasche (Welt) */}
      <group ref={flyGlass} visible={false}>
        <ShotGlass />
      </group>
      <group ref={bottle} visible={false}>
        <Bottle mats={mats} />
      </group>
    </>
  );
}

function Bottle({ mats }) {
  return (
    <group>
      <mesh material={mats.bottle}>
        <cylinderGeometry args={[0.035, 0.035, 0.18, 10]} />
      </mesh>
      <mesh position={[0, 0.12, 0]} material={mats.bottle}>
        <cylinderGeometry args={[0.012, 0.03, 0.07, 10]} />
      </mesh>
      <mesh position={[0, 0.01, 0]} material={mats.label}>
        <cylinderGeometry args={[0.036, 0.036, 0.07, 10, 1, true]} />
      </mesh>
    </group>
  );
}
