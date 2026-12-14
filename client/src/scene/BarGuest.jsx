import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Arm, solveArm } from './Seat.jsx';

/*
 * Stammgast an der Bar: Mann im Anzug mit aufgemaltem, recht detailliertem Gesicht im Stil alter
 * 3D-Spiele (wenige Polygone, alles Wichtige steckt in der Textur). Eigene Figur, kein Vorbild.
 * Er sitzt mit dem Rücken zum Tisch, nippt ab und zu an seinem Whisky und dreht sich
 * gelegentlich neugierig zum Spieltisch um.
 */

const POS = [1.7, 0, -4.85]; // vor dem Tresen (Tresen-Vorderkante bei z ≈ -5.2)
const SHOULDER = new THREE.Vector3(0.2, 1.38, 0);
const HEAD_Y = 1.64;
const CYCLE = 16; // Sekunden pro Durchgang
const REST_R = new THREE.Vector3(-0.13, 1.17, 0.36); // rechte Hand mit Glas auf dem Tresen
const REST_L = new THREE.Vector3(0.16, 1.17, 0.3);
const MOUTH = new THREE.Vector3(-0.03, HEAD_Y - 0.08, 0.2);

function faceTexture() {
  // 2:1 wie die UV-Abwicklung der Kugel, Gesichtsmitte bei u = 0.25 (x = 128)
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const cx = 128;
  const skin = ctx.createLinearGradient(0, 60, 0, 230);
  skin.addColorStop(0, '#e2b08a');
  skin.addColorStop(1, '#c48a62');
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, W, H);

  // Wangen- und Schläfenschatten
  const shade = (x, y, rx, ry, color) => {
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
  for (const side of [-1, 1]) {
    shade(cx + side * 52, 150, 26, 34, 'rgba(150, 80, 50, 0.35)'); // Wangen
    shade(cx + side * 30, 125, 16, 9, 'rgba(120, 70, 50, 0.3)'); // Augenringe
    shade(cx + side * 62, 100, 18, 24, 'rgba(120, 70, 50, 0.25)'); // Schläfen
  }
  // Bartschatten (Stoppeln) um Mund und Kinn
  shade(cx, 188, 62, 40, 'rgba(60, 45, 40, 0.38)');
  ctx.fillStyle = 'rgba(50, 35, 30, 0.35)';
  for (let i = 0; i < 900; i++) {
    const a = Math.random() * Math.PI;
    const r = 30 + Math.random() * 38;
    ctx.fillRect(cx + Math.cos(a) * r * 1.25, 160 + Math.sin(a) * r * 0.9, 1.4, 1.4);
  }

  // Haare: zurückgegelt, oben und hinten
  const hair = '#1f1712';
  ctx.fillStyle = hair;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, 150);
  ctx.quadraticCurveTo(W * 0.75, 165, 256, 150); // Hinterkopf
  ctx.lineTo(214, 120); // hinter dem Ohr
  ctx.lineTo(206, 72);
  ctx.quadraticCurveTo(cx + 40, 58, cx, 62); // Stirn mit leichtem Ansatz
  ctx.quadraticCurveTo(cx - 40, 58, 50, 72);
  ctx.lineTo(42, 120);
  ctx.lineTo(0, 150);
  ctx.closePath();
  ctx.fill();
  // Koteletten
  for (const x of [cx - 78, cx + 72]) ctx.fillRect(x, 70, 7, 52);
  // Glanz und Kammspuren
  ctx.strokeStyle = 'rgba(160, 150, 140, 0.35)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 26; i++) {
    const x = 40 + i * 17;
    ctx.beginPath();
    ctx.moveTo(x, 66 - (i % 3) * 4);
    ctx.quadraticCurveTo(x + 22, 30, x + 10, 0);
    ctx.stroke();
  }
  shade(cx + 10, 32, 60, 14, 'rgba(255, 255, 255, 0.18)');

  // Brauen (buschig, leicht schräg)
  ctx.fillStyle = '#2a1d16';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + side * 14, 102);
    ctx.quadraticCurveTo(cx + side * 32, 90, cx + side * 50, 98);
    ctx.lineTo(cx + side * 50, 103);
    ctx.quadraticCurveTo(cx + side * 32, 97, cx + side * 14, 108);
    ctx.closePath();
    ctx.fill();
  }
  // Augen: Weiß, Iris, Pupille, Lichtpunkt, Oberlid
  for (const side of [-1, 1]) {
    const ex = cx + side * 32;
    const ey = 114;
    ctx.fillStyle = '#f3eee4';
    ctx.beginPath();
    ctx.ellipse(ex, ey, 14, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5a3a1e';
    ctx.beginPath();
    ctx.arc(ex + side * -1, ey + 0.5, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#120c08';
    ctx.beginPath();
    ctx.arc(ex + side * -1, ey + 0.5, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillRect(ex + side * -1 + 1.5, ey - 2.5, 1.6, 1.6);
    // schweres Oberlid (müder Blick)
    ctx.fillStyle = '#b07a58';
    ctx.beginPath();
    ctx.ellipse(ex, ey - 4.5, 15, 5, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3a241a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(ex, ey, 14, 6.5, 0, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
    // Lachfältchen
    ctx.strokeStyle = 'rgba(110, 60, 40, 0.5)';
    ctx.lineWidth = 1;
    for (const dy of [-3, 1, 5]) {
      ctx.beginPath();
      ctx.moveTo(ex + side * 17, ey + dy * 0.5);
      ctx.lineTo(ex + side * 24, ey + dy);
      ctx.stroke();
    }
  }
  // Nase: Rücken-Licht, Seitenschatten, Nasenlöcher
  shade(cx, 128, 5, 18, 'rgba(255, 230, 200, 0.35)');
  for (const side of [-1, 1]) shade(cx + side * 9, 136, 6, 16, 'rgba(120, 65, 45, 0.45)');
  ctx.fillStyle = '#6a3a28';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + side * 6, 150, 3.5, 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Nasolabialfalten
  ctx.strokeStyle = 'rgba(110, 60, 40, 0.55)';
  ctx.lineWidth = 2;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + side * 14, 146);
    ctx.quadraticCurveTo(cx + side * 26, 162, cx + side * 24, 180);
    ctx.stroke();
  }
  // Schnurrbart
  ctx.fillStyle = '#241a14';
  ctx.beginPath();
  ctx.moveTo(cx, 156);
  ctx.quadraticCurveTo(cx + 18, 152, cx + 27, 166);
  ctx.quadraticCurveTo(cx + 14, 162, cx, 165);
  ctx.quadraticCurveTo(cx - 14, 162, cx - 27, 166);
  ctx.quadraticCurveTo(cx - 18, 152, cx, 156);
  ctx.fill();
  // Mund: schiefes Grinsen
  ctx.strokeStyle = '#6e2e24';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 15, 172);
  ctx.quadraticCurveTo(cx + 2, 176, cx + 17, 168);
  ctx.stroke();
  shade(cx, 180, 10, 4, 'rgba(120, 60, 45, 0.4)'); // Unterlippe
  // Kinngrübchen
  ctx.strokeStyle = 'rgba(110, 60, 40, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, 196);
  ctx.lineTo(cx, 204);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export default function BarGuest() {
  const body = useRef();
  const head = useRef();
  const glass = useRef();
  const leftArm = useRef();
  const rightArm = useRef();
  const offset = useMemo(() => Math.random() * CYCLE, []);
  const vec = useMemo(() => ({ shoulder: new THREE.Vector3(), hand: new THREE.Vector3(), mouth: new THREE.Vector3() }), []);

  const mats = useMemo(() => {
    const m = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });
    const jacket = m('#2b2d33', { roughness: 0.8, flatShading: true });
    return {
      jacket,
      sleeveLower: jacket,
      lapel: m('#1c1d22', { flatShading: true }),
      shirt: m('#ece6da'),
      tie: m('#8e1c1c', { roughness: 0.5 }),
      skin: m('#d9a37c', { flatShading: true }),
      face: new THREE.MeshStandardMaterial({ map: faceTexture(), roughness: 0.7 }),
      trousers: m('#202127', { flatShading: true }),
      shoe: m('#120d0a', { roughness: 0.35 }),
      chrome: m('#bfc4cc', { metalness: 0.9, roughness: 0.25 }),
      leather: m('#5a1a1c', { roughness: 0.6 }),
      whisky: new THREE.MeshStandardMaterial({ color: '#b5651d', emissive: '#4a2008', roughness: 0.15 }),
      glass: new THREE.MeshStandardMaterial({ color: '#dff0ff', transparent: true, opacity: 0.3, roughness: 0.05, depthWrite: false }),
    };
  }, []);
  useEffect(
    () => () =>
      Object.values(mats).forEach((mat) => {
        mat.map?.dispose();
        mat.dispose();
      }),
    [mats],
  );

  useFrame((state, delta) => {
    if (!body.current || !leftArm.current || !rightArm.current) return;
    const t = (state.clock.elapsedTime + offset) % CYCLE;
    const win = (a, b, fade = 0.6) =>
      THREE.MathUtils.smoothstep(t, a, a + fade) * (1 - THREE.MathUtils.smoothstep(t, b - fade, b));
    // 0-5 s: ruhig, 5-7.5 s: trinken, 10-14 s: zum Tisch umdrehen
    const sip = win(5, 7.6, 0.7);
    const turn = win(10, 14.2, 0.9);
    const idle = Math.sin(state.clock.elapsedTime * 0.7) * 0.05;

    body.current.rotation.y = THREE.MathUtils.damp(body.current.rotation.y, 0.75 * turn + idle * 0.3, 5, delta);
    head.current.rotation.y = THREE.MathUtils.damp(head.current.rotation.y, 1.45 * turn + idle, 5, delta);
    head.current.rotation.x = THREE.MathUtils.damp(head.current.rotation.x, -0.25 * sip + 0.08 * (1 - turn), 5, delta);

    body.current.updateMatrix();
    head.current.updateMatrix();
    // Mund in Figur-Koordinaten (Kopf hängt am Körper)
    vec.mouth.set(MOUTH.x, MOUTH.y - HEAD_Y, MOUTH.z);
    vec.mouth.applyMatrix4(head.current.matrix).applyMatrix4(body.current.matrix);
    for (const [arm, side, rest] of [
      [leftArm.current, 1, REST_L],
      [rightArm.current, -1, REST_R],
    ]) {
      vec.shoulder.set(SHOULDER.x * side, SHOULDER.y, SHOULDER.z).applyMatrix4(body.current.matrix);
      vec.hand.copy(rest);
      if (side === -1) vec.hand.lerp(vec.mouth, sip);
      // beim Umdrehen stützt sich der linke Arm auf den Tresen, der rechte bleibt beim Glas
      solveArm(arm, vec.shoulder, vec.hand, side);
    }
    // Glas folgt der rechten Hand, beim Trinken gekippt
    glass.current.position.copy(rightArm.current.hand.position);
    glass.current.position.y -= 0.02;
    glass.current.rotation.x = -0.9 * THREE.MathUtils.smoothstep(sip, 0.7, 1);
  });

  return (
    <group position={POS} rotation={[0, Math.PI, 0]}>
      {/* Barhocker */}
      <mesh position={[0, 0.78, 0]} material={mats.leather} castShadow>
        <cylinderGeometry args={[0.2, 0.19, 0.08, 16]} />
      </mesh>
      <mesh position={[0, 0.4, 0]} material={mats.chrome}>
        <cylinderGeometry args={[0.03, 0.03, 0.72, 8]} />
      </mesh>
      <mesh position={[0, 0.32, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats.chrome}>
        <torusGeometry args={[0.17, 0.012, 6, 20]} />
      </mesh>
      <mesh position={[0, 0.02, 0]} material={mats.chrome}>
        <cylinderGeometry args={[0.2, 0.22, 0.03, 16]} />
      </mesh>

      {/* Beine: Oberschenkel nach vorn, Füße auf dem Ring */}
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * 0.1, 0.86, 0.16]} rotation={[Math.PI / 2 - 0.15, 0, 0]} material={mats.trousers}>
            <capsuleGeometry args={[0.07, 0.28, 3, 8]} />
          </mesh>
          <mesh position={[side * 0.1, 0.57, 0.31]} rotation={[0.25, 0, 0]} material={mats.trousers}>
            <capsuleGeometry args={[0.06, 0.4, 3, 8]} />
          </mesh>
          <mesh position={[side * 0.1, 0.33, 0.24]} scale={[1, 0.6, 1.6]} material={mats.shoe}>
            <sphereGeometry args={[0.06, 8, 6]} />
          </mesh>
        </group>
      ))}

      <group ref={body}>
        {/* Oberkörper im Sakko, leicht nach vorn gebeugt */}
        <mesh position={[0, 1.13, 0.02]} rotation={[0.12, 0, 0]} scale={[1, 1, 0.72]} material={mats.jacket} castShadow>
          <capsuleGeometry args={[0.2, 0.34, 4, 10]} />
        </mesh>
        <mesh position={[0, 1.27, 0.165]} rotation={[0.05, 0, Math.PI]} material={mats.shirt}>
          <circleGeometry args={[0.08, 3]} />
        </mesh>
        <mesh position={[0, 1.24, 0.172]} rotation={[0.05, 0, 0]} material={mats.tie}>
          <boxGeometry args={[0.03, 0.13, 0.008]} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.065, 1.24, 0.168]} rotation={[0.05, 0, side * 0.35 + Math.PI]} material={mats.lapel}>
            <circleGeometry args={[0.07, 3]} />
          </mesh>
        ))}
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * SHOULDER.x, SHOULDER.y, -0.03]} material={mats.jacket}>
            <sphereGeometry args={[0.075, 8, 6]} />
          </mesh>
        ))}
        <mesh position={[0, 1.47, 0]} material={mats.skin}>
          <cylinderGeometry args={[0.055, 0.065, 0.12, 8]} />
        </mesh>
        <mesh position={[0, 1.43, 0]} material={mats.shirt}>
          <cylinderGeometry args={[0.075, 0.08, 0.05, 10]} />
        </mesh>

        {/* Kopf: wenige Polygone, Gesicht aufgemalt, dazu Nase und Ohren */}
        <group ref={head} position={[0, HEAD_Y, 0]}>
          <mesh material={mats.face} scale={[0.94, 1.06, 1]} castShadow>
            <sphereGeometry args={[0.16, 16, 12]} />
          </mesh>
          <mesh position={[0, -0.02, 0.152]} rotation={[0.25, 0, 0]} material={mats.skin}>
            <coneGeometry args={[0.024, 0.06, 4]} />
          </mesh>
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * 0.152, -0.005, -0.01]} scale={[0.45, 1, 0.75]} material={mats.skin}>
              <sphereGeometry args={[0.036, 6, 5]} />
            </mesh>
          ))}
        </group>
      </group>

      <Arm armRef={leftArm} mats={mats} side={1} />
      <Arm armRef={rightArm} mats={mats} side={-1} />
      {/* Whiskyglas */}
      <group ref={glass}>
        <mesh position={[0, 0.04, 0]} material={mats.glass}>
          <cylinderGeometry args={[0.035, 0.032, 0.08, 12, 1, true]} />
        </mesh>
        <mesh position={[0, 0.025, 0]} material={mats.whisky}>
          <cylinderGeometry args={[0.032, 0.03, 0.04, 12]} />
        </mesh>
      </group>
    </group>
  );
}
