// Testbereich für Screenshots aller Figuren. Nur im Entwicklungsmodus: npm run dev, dann http://localhost:5173/?testbereich
// Parameter: seat=<Index> view=front|side|side2|back|top|wide|close|close2|closeback|over  deer=1 (Reh auf diesen Platz)
// Aus Playwright: window.benchCam(platz, ansicht) und window.benchEmote(platz, geste)
import { Suspense, useEffect, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import Seat from './scene/Seat.jsx';
import { SKINS } from './scene/skins.jsx';
import { SEAT_RADIUS, polar } from './layout.js';
import { triggerFx } from './fx.js';
import { deerSide } from './scene/Deer.jsx';
import { emotes } from './emotes.js';

const q = new URLSearchParams(location.search);
const CAST = [null, ...SKINS.map((s) => s.id)];
const players = CAST.map((skin, i) => ({ id: `test-${i}-${skin ?? 'standard'}`, name: skin ?? 'Standard', skin, connected: true, size: 'normal', shots: 0 }));
const angleOf = (i) => (i / CAST.length) * Math.PI * 2;

function Cam() {
  const { camera } = useThree();
  useEffect(() => {
    window.benchCam = (i, view) => place(camera, i, view);
    place(camera, Number(q.get('seat') ?? 0), q.get('view') ?? 'front');
  }, [camera]);
  return null;
}

function place(camera, i, view) {
  {
    const a = angleOf(i);
    const [sx, , sz] = polar(a, SEAT_RADIUS);
    // Richtung vom Platz zur Tischmitte = vorne der Figur
    const fx = -Math.sin(a), fz = -Math.cos(a);
    const rx = fz, rz = -fx; // rechts der Figur
    const d = 2.2;
    const close = view.startsWith('close');
    const at = { front: [fx, 0.1, fz], side: [rx, 0.1, rz], side2: [-rx, 0.1, -rz], back: [-fx, 0.25, -fz], top: [0.3 * fx, 1.6, 0.3 * fz], wide: [fx * 1.6 + rx * 1.4, 0.5, fz * 1.6 + rz * 1.4],
      close: [rx + 0.3 * fx, 0.05, rz + 0.3 * fz], close2: [-rx + 0.3 * fx, 0.05, -rz + 0.3 * fz], closeback: [rx * 0.7 - fx * 0.7, 0.25, rz * 0.7 - fz * 0.7], over: [-fx * 1.1 + rx * 0.2, 1.1, -fz * 1.1 + rz * 0.2] }[view];
    if (view === 'over') {
      // Reh-Ansicht: schräg von oben, gegenüber der Seite, von der das Reh kommt
      const sd = deerSide(players[i].id);
      const tx = sx + rx * sd * 0.8 - fx * 0.8, tz = sz + rz * sd * 0.8 - fz * 0.8;
      camera.position.set(tx - rx * sd * 2.6 - fx * 1.2, 2.6, tz - rz * sd * 2.6 - fz * 1.2);
      camera.lookAt(tx, 0.55, tz);
      return;
    }
    const dd = close ? 0.75 : d;
    camera.position.set(sx + at[0] * dd, (close ? 1.25 : 1.1) + at[1] * dd, sz + at[2] * dd);
    camera.lookAt(sx + (view === 'over' ? -fx * 1.1 : 0), view === 'wide' ? 0.6 : view === 'over' ? 0.4 : close ? 1.2 : 1.0, sz + (view === 'over' ? -fz * 1.1 : 0));
  }
}
// Geste für einen Platz starten (wie vom Server)
window.benchEmote = (i, type) => emotes.set(players[i].id, { type, yaw: 0, at: performance.now() });
window.benchCount = CAST.length;

export default function TestBench() {
  const [, redraw] = useState(0);
  useEffect(() => {
    if (q.get('deer'))
      setTimeout(() => {
        triggerFx('deer', [players[Number(q.get('seat') ?? 0)].id]);
        redraw((n) => n + 1); // wie im Spiel: danach kommt neuer Raumzustand
      }, 800);
    setTimeout(() => (window.benchReady = true), 2500);
  }, []);
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#20202a' }}>
      <Canvas camera={{ fov: 40, near: 0.05, far: 60 }} shadows>
        <color attach="background" args={['#2a2a36']} />
        <hemisphereLight args={['#ffffff', '#444444', 1.6]} />
        <directionalLight position={[3, 6, 4]} intensity={1.8} castShadow />
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[20, 20]} />
          <meshStandardMaterial color="#3a2a2a" />
        </mesh>
        <Suspense fallback={null}>
          {players.map((p, i) => (
            <Seat key={p.id} player={{ ...p }} angle={angleOf(i)} isHost={false} isMe={false} roomCode="TEST" />
          ))}
        </Suspense>
        <Cam />
      </Canvas>
      <div style={{ position: 'fixed', left: 8, top: 8, color: '#fff', font: '14px sans-serif' }}>
        Testbereich · Platz {q.get('seat') ?? 0}: {players[Number(q.get('seat') ?? 0)]?.name} · {q.get('view') ?? 'front'}
      </div>
    </div>
  );
}
