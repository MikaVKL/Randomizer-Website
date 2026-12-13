import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { HOLE_STENCIL } from './HellPit.jsx';

/*
 * Casino-Raum um den Tisch: Teppich, holzvertäfelte Wände mit Tapete, Wandleuchten,
 * eine beleuchtete Bar hinter dem Dealer und ein paar Automaten an den Seiten.
 * Bewusst sparsam: keine zusätzlichen Schatten, nur zwei schwache Punktlichter,
 * das Leuchten kommt aus selbstleuchtenden Materialien und Glow-Flächen.
 */

const HALF = 6.5; // Raum reicht von -HALF bis +HALF (x und z)
const HEIGHT = 4.2;

function canvasTexture(w, h, draw, repeatX = 1, repeatY = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 8;
  return texture;
}

function noise(ctx, w, h, amount) {
  const image = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    image.data[i] += n;
    image.data[i + 1] += n;
    image.data[i + 2] += n;
  }
  ctx.putImageData(image, 0, 0);
}

// Klassischer Casino-Teppich: dunkles Weinrot mit Rauten- und Kreismuster
function makeCarpet() {
  return canvasTexture(
    512,
    512,
    (ctx, w) => {
      ctx.fillStyle = '#2e0a12';
      ctx.fillRect(0, 0, w, w);
      const c = w / 2;
      // Rauten-Gitter
      ctx.strokeStyle = 'rgba(214, 160, 82, 0.35)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(c, 0);
      ctx.lineTo(w, c);
      ctx.lineTo(c, w);
      ctx.lineTo(0, c);
      ctx.closePath();
      ctx.stroke();
      // Kreise mit Ornament
      for (const [x, y, r, color] of [
        [c, c, 92, 'rgba(26, 60, 70, 0.8)'],
        [0, 0, 70, 'rgba(26, 60, 70, 0.8)'],
        [w, 0, 70, 'rgba(26, 60, 70, 0.8)'],
        [0, w, 70, 'rgba(26, 60, 70, 0.8)'],
        [w, w, 70, 'rgba(26, 60, 70, 0.8)'],
      ]) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(190, 140, 70, 0.55)';
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.fillStyle = 'rgba(190, 140, 70, 0.55)';
        for (let i = 0; i < 8; i += 1) {
          const a = (i / 8) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.12, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(150, 30, 40, 0.9)';
        ctx.beginPath();
        ctx.arc(x, y, r * 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      // kleine Sterne in den Zwischenräumen
      ctx.fillStyle = 'rgba(224, 176, 96, 0.5)';
      for (const [x, y] of [
        [c, 0],
        [0, c],
        [w, c],
        [c, w],
      ]) {
        ctx.beginPath();
        ctx.arc(x, y, 14, 0, Math.PI * 2);
        ctx.fill();
      }
      noise(ctx, w, w, 26);
    },
    (HALF * 2) / 1.2,
    (HALF * 2) / 1.2,
  );
}

// Wand: unten Holzvertäfelung, Messingleiste, oben dunkle Damast-Tapete
function makeWall() {
  return canvasTexture(256, 1024, (ctx, w, h) => {
    const wood = h * (1.15 / HEIGHT); // Höhe der Vertäfelung in Pixeln
    // Tapete
    ctx.fillStyle = '#1f3438';
    ctx.fillRect(0, 0, w, h - wood);
    ctx.fillStyle = 'rgba(110, 160, 150, 0.22)';
    for (let y = 60; y < h - wood - 40; y += 150) {
      for (const x of [w / 2, 0, w]) {
        const yy = x === w / 2 ? y : y + 75;
        ctx.beginPath();
        ctx.moveTo(x, yy - 52);
        ctx.quadraticCurveTo(x + 40, yy, x, yy + 52);
        ctx.quadraticCurveTo(x - 40, yy, x, yy - 52);
        ctx.fill();
      }
    }
    // Zierleiste oben
    ctx.fillStyle = '#2a1810';
    ctx.fillRect(0, 0, w, 28);
    ctx.fillStyle = '#a07a3a';
    ctx.fillRect(0, 28, w, 5);
    // Holz
    const g = ctx.createLinearGradient(0, h - wood, 0, h);
    g.addColorStop(0, '#3d2417');
    g.addColorStop(1, '#24140c');
    ctx.fillStyle = g;
    ctx.fillRect(0, h - wood, w, wood);
    for (let i = 0; i < 70; i += 1) {
      ctx.strokeStyle = `rgba(0,0,0,${0.08 + Math.random() * 0.12})`;
      ctx.lineWidth = 1 + Math.random() * 2;
      const x = Math.random() * w;
      ctx.beginPath();
      ctx.moveTo(x, h - wood);
      ctx.lineTo(x + (Math.random() - 0.5) * 10, h);
      ctx.stroke();
    }
    // Paneel-Rahmen
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 6;
    ctx.strokeRect(26, h - wood + 34, w - 52, wood - 68);
    ctx.strokeStyle = 'rgba(160, 110, 70, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(31, h - wood + 39, w - 62, wood - 78);
    // Messing-Handlauf
    ctx.fillStyle = '#b08a44';
    ctx.fillRect(0, h - wood - 10, w, 10);
    ctx.fillStyle = 'rgba(255, 230, 170, 0.5)';
    ctx.fillRect(0, h - wood - 10, w, 2);
    noise(ctx, w, h, 14);
  });
}

function makeGlow(color) {
  return canvasTexture(128, 128, (ctx, w) => {
    const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, color);
    g.addColorStop(0.35, color.replace(/[\d.]+\)$/, '0.35)'));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, w);
  });
}

// Kassettendecke aus dunklem Holz mit Messingrand je Feld
function makeCeiling() {
  return canvasTexture(
    256,
    256,
    (ctx, w) => {
      ctx.fillStyle = '#2a1a11';
      ctx.fillRect(0, 0, w, w);
      const inset = 26;
      const g = ctx.createLinearGradient(0, inset, 0, w - inset);
      g.addColorStop(0, '#3f2a1c');
      g.addColorStop(1, '#2f1f15');
      ctx.fillStyle = g;
      ctx.fillRect(inset, inset, w - 2 * inset, w - 2 * inset);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.lineWidth = 6;
      ctx.strokeRect(inset, inset, w - 2 * inset, w - 2 * inset);
      ctx.strokeStyle = 'rgba(190, 145, 70, 0.45)';
      ctx.lineWidth = 3;
      ctx.strokeRect(inset + 10, inset + 10, w - 2 * inset - 20, w - 2 * inset - 20);
      ctx.fillStyle = 'rgba(190, 145, 70, 0.35)';
      ctx.beginPath();
      ctx.arc(w / 2, w / 2, 10, 0, Math.PI * 2);
      ctx.fill();
      noise(ctx, w, w, 16);
    },
    (HALF * 2) / 1.6,
    (HALF * 2) / 1.6,
  );
}

const PENDANTS = [
  [-4.9, 0.6],
  [4.9, 0.6],
  [-3.6, 4.9],
  [3.6, 4.9],
];

function Pendant({ position, glow }) {
  const y = 2.35;
  return (
    <group position={position}>
      <mesh position={[0, (HEIGHT + y) / 2, 0]}>
        <cylinderGeometry args={[0.006, 0.006, HEIGHT - y]} />
        <meshBasicMaterial color="#111" />
      </mesh>
      <mesh position={[0, y, 0]}>
        <coneGeometry args={[0.32, 0.22, 20, 1, true]} />
        <meshStandardMaterial color="#1d3a2c" metalness={0.5} roughness={0.4} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, y - 0.08, 0]}>
        <sphereGeometry args={[0.06, 12, 12]} />
        <meshBasicMaterial color="#ffd9a0" toneMapped={false} />
      </mesh>
      {/* Lichtkegel auf dem Nebentisch */}
      <mesh position={[0, 0.9, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.2, 2.2]} />
        <meshBasicMaterial map={glow} transparent opacity={0.35} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

function Wall({ position, rotation, width }) {
  const texture = useMemo(() => {
    const t = makeWall();
    t.repeat.set(width / 1.2, 1);
    return t;
  }, [width]);
  return (
    <mesh position={position} rotation={rotation}>
      <planeGeometry args={[width, HEIGHT]} />
      <meshStandardMaterial map={texture} roughness={0.85} />
    </mesh>
  );
}

function Sconce({ position, rotationY, glow }) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0, 0.03]}>
        <boxGeometry args={[0.12, 0.26, 0.06]} />
        <meshStandardMaterial color="#8a6a32" metalness={0.8} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0.12, 0.13]}>
        <cylinderGeometry args={[0.07, 0.11, 0.16, 16, 1, true]} />
        <meshBasicMaterial color="#ffcf8a" toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      {/* Lichtschein direkt auf der Wand (hinter der Halterung, damit nichts flimmert) */}
      <mesh position={[0, 0.12, 0.004]}>
        <planeGeometry args={[1.5, 1.5]} />
        <meshBasicMaterial map={glow} transparent opacity={0.55} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

const BOTTLE_COLORS = ['#3d7a3a', '#8a4a1c', '#c9a35a', '#2f4f7a', '#7a1f2a', '#d8d2c0', '#5b3a1e'];

// Drei auffälligere Flaschen im obersten Regal. In der richtigen Reihenfolge
// (von rechts nach links) angeklickt, öffnet sich das Geheimmenü.
const SECRET_SHELF = 2;
const SECRET_BOTTLES = [
  { slot: 11, color: '#3fe0ff' }, // rechts: zuerst
  { slot: 7, color: '#ffd23f' },
  { slot: 3, color: '#ff4fd8' }, // links: zuletzt
];
// Lockvögel: leuchten genauso auffällig, gehören aber nicht zum Code (setzen ihn zurück)
const DECOY_BOTTLES = [
  { shelf: 1, slot: 1, color: '#5dff8a' },
  { shelf: 0, slot: 12, color: '#ff8a3d' },
];
const bottleX = (slot) => -1.95 + slot * 0.3;
const shelfY = (shelf) => 1.45 + shelf * 0.55;

function SecretBottle({ index, color, onPick, shelf = SECRET_SHELF, slot: slotProp }) {
  const material = useRef();
  const flash = useRef(0);
  useFrame((_, delta) => {
    flash.current = Math.max(0, flash.current - delta * 2.5);
    material.current.emissiveIntensity = 0.75 + flash.current * 2;
  });
  const slot = slotProp ?? SECRET_BOTTLES[index].slot;
  return (
    <group position={[bottleX(slot), shelfY(shelf) + 0.16, 0.02]}>
      <mesh>
        <cylinderGeometry args={[0.055, 0.06, 0.3, 12]} />
        <meshStandardMaterial ref={material} color={color} emissive={color} emissiveIntensity={0.75} roughness={0.15} />
      </mesh>
      <mesh position={[0, 0.2, 0]}>
        <cylinderGeometry args={[0.018, 0.03, 0.1, 8]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.5} roughness={0.15} />
      </mesh>
      {/* großzügige, unsichtbare Klickfläche, damit man die Flasche auch aus der Ferne trifft */}
      <mesh
        position={[0, 0.05, 0]}
        onClick={(e) => {
          e.stopPropagation();
          if (e.delta > 6) return;
          flash.current = 1;
          onPick(index);
        }}
      >
        <boxGeometry args={[0.24, 0.5, 0.2]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Bar({ onSecret }) {
  const bottles = useRef();
  const progress = useRef(0);
  const pick = (index) => {
    if (index === progress.current) progress.current += 1;
    else progress.current = index === 0 ? 1 : 0; // falsche Flasche: von vorn (erste zählt sofort)
    if (progress.current === SECRET_BOTTLES.length) {
      progress.current = 0;
      onSecret?.();
    }
  };
  const count = 3 * 14;
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const color = new THREE.Color();
    let i = 0;
    for (let shelf = 0; shelf < 3; shelf += 1) {
      for (let b = 0; b < 14; b += 1) {
        const h = 0.75 + Math.random() * 0.5;
        // Plätze der geheimen Flaschen frei lassen
        const hidden =
          (shelf === SECRET_SHELF && SECRET_BOTTLES.some((sb) => sb.slot === b)) ||
          DECOY_BOTTLES.some((d) => d.shelf === shelf && d.slot === b);
        m.makeScale(hidden ? 0 : 1, hidden ? 0 : h, hidden ? 0 : 1);
        m.setPosition(-1.95 + b * 0.3 + (Math.random() - 0.5) * 0.08, 1.45 + shelf * 0.55 + 0.13 * h, 0);
        bottles.current.setMatrixAt(i, m);
        bottles.current.setColorAt(i, color.set(BOTTLE_COLORS[(b * 3 + shelf * 5) % BOTTLE_COLORS.length]));
        i += 1;
      }
    }
    bottles.current.instanceMatrix.needsUpdate = true;
    bottles.current.instanceColor.needsUpdate = true;
  }, []);

  return (
    <group position={[0, 0, -HALF + 0.25]}>
      {SECRET_BOTTLES.map((bottle, index) => (
        <SecretBottle key={bottle.slot} index={index} color={bottle.color} onPick={pick} />
      ))}
      {DECOY_BOTTLES.map((bottle) => (
        <SecretBottle
          key={`d${bottle.shelf}:${bottle.slot}`}
          index={-1}
          shelf={bottle.shelf}
          slot={bottle.slot}
          color={bottle.color}
          onPick={pick}
        />
      ))}
      {/* beleuchtete Rückwand */}
      <mesh position={[0, 2.05, -0.2]}>
        <planeGeometry args={[4.6, 1.8]} />
        <meshBasicMaterial color="#6b3d16" toneMapped={false} />
      </mesh>
      {[0, 1, 2].map((shelf) => (
        <mesh key={shelf} position={[0, 1.4 + shelf * 0.55, -0.05]}>
          <boxGeometry args={[4.6, 0.04, 0.3]} />
          <meshStandardMaterial color="#2a180e" roughness={0.6} />
        </mesh>
      ))}
      <instancedMesh ref={bottles} args={[null, null, count]}>
        <cylinderGeometry args={[0.045, 0.05, 0.26, 10]} />
        <meshStandardMaterial roughness={0.15} metalness={0.1} emissive="#ffffff" emissiveIntensity={0.12} transparent opacity={0.9} />
      </instancedMesh>
      {/* Tresen */}
      <mesh position={[0, 0.55, 0.75]}>
        <boxGeometry args={[5, 1.1, 0.6]} />
        <meshStandardMaterial color="#26150c" roughness={0.5} />
      </mesh>
      <mesh position={[0, 1.12, 0.75]}>
        <boxGeometry args={[5.1, 0.05, 0.7]} />
        <meshStandardMaterial color="#8a6a32" metalness={0.7} roughness={0.3} />
      </mesh>
      <pointLight position={[0, 2.3, 0.6]} color="#ffb070" intensity={2.2} distance={5} decay={2} />
    </group>
  );
}

const SCREEN_COLORS = ['#ff4fa3', '#4fd8ff', '#ffcf4f', '#8f7bff', '#5dff9a', '#ff7a4f'];

function SlotMachine({ position, rotationY, color }) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0.75, 0]}>
        <boxGeometry args={[0.7, 1.5, 0.6]} />
        <meshStandardMaterial color="#1a1420" roughness={0.4} metalness={0.4} />
      </mesh>
      <mesh position={[0, 1.15, 0.305]}>
        <planeGeometry args={[0.5, 0.42]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      <mesh position={[0, 1.62, 0]}>
        <boxGeometry args={[0.72, 0.24, 0.62]} />
        <meshBasicMaterial color={color} toneMapped={false} transparent opacity={0.85} />
      </mesh>
      <mesh position={[0, 0.72, 0.33]} rotation={[-0.5, 0, 0]}>
        <boxGeometry args={[0.6, 0.04, 0.22]} />
        <meshStandardMaterial color="#2c2533" roughness={0.5} />
      </mesh>
    </group>
  );
}

function BackgroundTable({ position }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.85, 0]}>
        <cylinderGeometry args={[0.9, 0.9, 0.08, 32]} />
        <meshStandardMaterial color="#0f3a2a" roughness={1} />
      </mesh>
      <mesh position={[0, 0.86, 0]}>
        <torusGeometry args={[0.92, 0.06, 8, 32]} />
        <meshStandardMaterial color="#2b1a12" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.42, 0]}>
        <cylinderGeometry args={[0.15, 0.3, 0.84, 12]} />
        <meshStandardMaterial color="#1a100b" roughness={0.8} />
      </mesh>
    </group>
  );
}

export default function Room({ onSecret }) {
  const { carpet, ceiling, warmGlow } = useMemo(
    () => ({ carpet: makeCarpet(), ceiling: makeCeiling(), warmGlow: makeGlow('rgba(255, 190, 110, 0.9)') }),
    [],
  );
  const W = HALF * 2;

  const sconces = [
    // Rückwand (hinter dem Dealer, neben der Bar)
    [[-3.3, 2.3, -HALF + 0.01], 0],
    [[3.3, 2.3, -HALF + 0.01], 0],
    // Seitenwände
    ...[-3.6, 0, 3.6].flatMap((z) => [
      [[-HALF + 0.01, 2.3, z], Math.PI / 2],
      [[HALF - 0.01, 2.3, z], -Math.PI / 2],
    ]),
    // Vorderwand (hinter den Spielern)
    [[-2.5, 2.3, HALF - 0.01], Math.PI],
    [[2.5, 2.3, HALF - 0.01], Math.PI],
  ];

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[W, W]} />
        {/* Wo ein Höllenloch offen ist (Stencil-Wert gesetzt), wird kein Teppich gezeichnet */}
        <meshStandardMaterial
          map={carpet}
          roughness={1}
          stencilWrite
          stencilRef={HOLE_STENCIL}
          stencilFunc={THREE.NotEqualStencilFunc}
        />
      </mesh>
      {/* Kassettendecke */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, HEIGHT, 0]}>
        <planeGeometry args={[W, W]} />
        <meshStandardMaterial map={ceiling} roughness={0.8} />
      </mesh>
      {/* Hängelampen über den Nebentischen (nur leuchtende Flächen, kein echtes Licht) */}
      {PENDANTS.map(([x, z]) => (
        <Pendant key={`${x}:${z}`} position={[x, 0, z]} glow={warmGlow} />
      ))}

      <Wall position={[0, HEIGHT / 2, -HALF]} rotation={[0, 0, 0]} width={W} />
      <Wall position={[0, HEIGHT / 2, HALF]} rotation={[0, Math.PI, 0]} width={W} />
      <Wall position={[-HALF, HEIGHT / 2, 0]} rotation={[0, Math.PI / 2, 0]} width={W} />
      <Wall position={[HALF, HEIGHT / 2, 0]} rotation={[0, -Math.PI / 2, 0]} width={W} />

      {sconces.map(([position, rotationY], i) => (
        <Sconce key={i} position={position} rotationY={rotationY} glow={warmGlow} />
      ))}

      <Bar onSecret={onSecret} />

      {[-4.2, -2.9, 2.9, 4.2].map((z, i) => (
        <SlotMachine key={`l${z}`} position={[-HALF + 0.4, 0, z]} rotationY={Math.PI / 2} color={SCREEN_COLORS[i]} />
      ))}
      {[-4.2, -2.9, 2.9, 4.2].map((z, i) => (
        <SlotMachine key={`r${z}`} position={[HALF - 0.4, 0, z]} rotationY={-Math.PI / 2} color={SCREEN_COLORS[(i + 2) % 6]} />
      ))}

      <BackgroundTable position={[-4.9, 0, 0.6]} />
      <BackgroundTable position={[4.9, 0, 0.6]} />
      <BackgroundTable position={[-3.6, 0, 4.9]} />
      <BackgroundTable position={[3.6, 0, 4.9]} />

      {/* schwaches, warmes Raumlicht für die Wände (ohne Schatten) */}
      <pointLight position={[0, 3.2, 4.5]} color="#ffb070" intensity={1.4} distance={9} decay={2} />
    </group>
  );
}
