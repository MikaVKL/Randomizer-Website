import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { KICK_SECONDS, holeOpen } from '../fx.js';

/*
 * Loch im Boden unter einem Sitzplatz (lokale Koordinaten des Platzes, Boden bei y = 0).
 * Trick: Eine unsichtbare Scheibe markiert das Loch im Stencil-Puffer, der Teppich wird dort
 * nicht gezeichnet (siehe Room.jsx). Darunter liegt ein glühender Schacht, in den die Figur sinkt.
 */

export const HOLE_STENCIL = 1;
const HOLE_RADIUS = 0.62;
const DEPTH = 3;
const CENTER = [0, 0, 0.12];
const SPARKS = 46;

let crackTexture = null;
function getCrackTexture() {
  if (crackTexture) return crackTexture;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  // Risse laufen vom Lochrand nach außen, mit glühendem Kern
  const cracks = [];
  for (let i = 0; i < 16; i++) {
    let a = (i / 16) * Math.PI * 2 + Math.random() * 0.3;
    let r = c * 0.5;
    const pts = [[c + Math.cos(a) * r, c + Math.sin(a) * r]];
    const len = c * (0.65 + Math.random() * 0.32);
    while (r < len) {
      r += 10 + Math.random() * 16;
      a += (Math.random() - 0.5) * 0.35;
      pts.push([c + Math.cos(a) * r, c + Math.sin(a) * r]);
    }
    cracks.push(pts);
  }
  const stroke = (color, width, blur) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const pts of cracks) {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
  };
  // dunkler, versengter Rand ums Loch
  const scorch = ctx.createRadialGradient(c, c, c * 0.55, c, c, c * 0.85);
  scorch.addColorStop(0, 'rgba(10, 2, 0, 0.9)');
  scorch.addColorStop(1, 'rgba(10, 2, 0, 0)');
  ctx.fillStyle = scorch;
  ctx.fillRect(0, 0, size, size);
  stroke('rgba(20, 4, 0, 0.95)', 9, 0);
  stroke('rgba(255, 90, 20, 0.95)', 3.5, 14);
  stroke('rgba(255, 220, 140, 0.9)', 1.2, 4);
  // Innen frei lassen: dort ist das Loch
  ctx.globalCompositeOperation = 'destination-out';
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.56, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  crackTexture = new THREE.CanvasTexture(canvas);
  crackTexture.colorSpace = THREE.SRGBColorSpace;
  return crackTexture;
}

let shaftTexture = null;
function getShaftTexture() {
  if (shaftTexture) return shaftTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#2a0500');
  g.addColorStop(0.25, '#8a1806');
  g.addColorStop(0.65, '#ff5a14');
  g.addColorStop(1, '#ffd080');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 256);
  // Felsadern
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  for (let i = 0; i < 14; i++) {
    ctx.lineWidth = 1 + Math.random() * 3;
    ctx.beginPath();
    let x = Math.random() * 64;
    let y = Math.random() * 256;
    ctx.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      x += (Math.random() - 0.5) * 30;
      y += 10 + Math.random() * 30;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  shaftTexture = new THREE.CanvasTexture(canvas);
  shaftTexture.colorSpace = THREE.SRGBColorSpace;
  shaftTexture.wrapS = THREE.RepeatWrapping;
  shaftTexture.repeat.set(4, 1);
  return shaftTexture;
}

let sparkTexture = null;
function getSparkTexture() {
  if (sparkTexture) return sparkTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,200,120,0.8)');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  sparkTexture = new THREE.CanvasTexture(canvas);
  return sparkTexture;
}

/** sparks = false für die eigene Ansicht (die Funken flögen direkt in die Kamera). */
export default function HellPit({ start, sparks: showSparks = true }) {
  const hole = useRef();
  const shaft = useRef();
  const crack = useRef();
  const sparks = useRef();

  const sparkData = useMemo(
    () =>
      Array.from({ length: SPARKS }, () => ({
        a: Math.random() * Math.PI * 2,
        r: Math.random() * 0.45,
        speed: 0.9 + Math.random() * 1.6,
        drift: (Math.random() - 0.5) * 0.5,
        phase: Math.random(),
      })),
    [],
  );
  const sparkGeometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    return g;
  }, []);
  useEffect(() => () => sparkGeometry.dispose(), [sparkGeometry]);

  useFrame(() => {
    const t = (performance.now() - start) / 1000;
    const open = holeOpen(t);
    const s = Math.max(0.001, open);
    hole.current.scale.set(s, s, 1);
    shaft.current.scale.set(s, 1, s);
    // Risse: schnell da, am Ende verblassen
    const crackAlpha = Math.min(1, t * 5) * (1 - Math.min(1, Math.max(0, (t - KICK_SECONDS + 0.5) / 0.5)));
    crack.current.material.opacity = crackAlpha;
    crack.current.scale.setScalar(0.75 + 0.25 * Math.min(1, t * 2));

    const pos = sparkGeometry.attributes.position;
    sparkData.forEach((p, i) => {
      const life = (t * p.speed * 0.8 + p.phase) % 1;
      const r = p.r * open + p.drift * life * 0.3;
      pos.setXYZ(i, Math.cos(p.a) * r, -0.3 + life * 1.8 * p.speed * 0.6, Math.sin(p.a) * r);
    });
    pos.needsUpdate = true;
    sparks.current.material.opacity = open;
    sparks.current.visible = showSparks && open > 0.02;
  });

  return (
    <group position={CENTER}>
      {/* Loch-Maske: unsichtbar, setzt nur den Stencil-Wert */}
      <mesh ref={hole} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]} renderOrder={-10}>
        <circleGeometry args={[HOLE_RADIUS, 40]} />
        <meshBasicMaterial
          colorWrite={false}
          depthWrite={false}
          stencilWrite
          stencilRef={HOLE_STENCIL}
          stencilFunc={THREE.AlwaysStencilFunc}
          stencilZPass={THREE.ReplaceStencilOp}
        />
      </mesh>
      {/* Schacht nach unten */}
      <mesh ref={shaft} position={[0, -DEPTH / 2, 0]}>
        <cylinderGeometry args={[HOLE_RADIUS, HOLE_RADIUS * 0.8, DEPTH, 40, 1, true]} />
        <meshBasicMaterial map={getShaftTexture()} side={THREE.BackSide} fog={false} />
      </mesh>
      <mesh position={[0, -DEPTH + 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[HOLE_RADIUS * 0.8, 32]} />
        <meshBasicMaterial color="#ffc070" fog={false} />
      </mesh>
      {/* Risse im Teppich */}
      <mesh ref={crack} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]}>
        <planeGeometry args={[HOLE_RADIUS * 3.4, HOLE_RADIUS * 3.4]} />
        <meshBasicMaterial map={getCrackTexture()} transparent depthWrite={false} opacity={0} />
      </mesh>
      {/* Funken */}
      <points ref={sparks} geometry={sparkGeometry}>
        <pointsMaterial
          color="#ffb050"
          map={getSparkTexture()}
          size={0.05}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          fog={false}
        />
      </points>
    </group>
  );
}
