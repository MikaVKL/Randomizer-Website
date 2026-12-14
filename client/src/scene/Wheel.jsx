import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { TABLE_TOP } from '../layout.js';
import { SPIN_PUSH, spinElapsed } from '../wheelClock.js';
import { sfx } from '../sound.js';
import { shake } from '../fx.js';

/*
 * Glücksrad vor dem Dealer. Erscheint (und verschwindet) mit einer Rauchwolke.
 * Das Rad steht fest und schaut geradeaus zum Tisch: Alle sehen dasselbe Rad, von vorn oder schräg.
 * Das Ergebnis kommt vom Server (Index + Stelle im Feld); hier wird nur dorthin gedreht.
 */

export const WHEEL_POS = new THREE.Vector3(0, TABLE_TOP, -0.22);
const RADIUS = 0.56;
const CENTER_Y = 0.12 + RADIUS + 0.02; // über der Tischplatte
const TEX = 1024;

const COLORS = ['#d8433b', '#f0b43c', '#3f8fd8', '#46a85c', '#9b59c9', '#e07a2f', '#2fb3b0', '#d64f8c'];
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOut = (t) => 1 - (1 - t) ** 4;
const backOut = (t) => {
  const c = 1.7;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
};

function segmentColor(i, n) {
  // Bei ungerader Anzahl nicht dieselbe Farbe nebeneinander (erstes und letztes Feld)
  let c = i % COLORS.length;
  if (i === n - 1 && c === 0 && n > 1) c = 2;
  return COLORS[c];
}

function drawWheel(canvas, entries, highlight) {
  const ctx = canvas.getContext('2d');
  const c = TEX / 2;
  const r = TEX / 2 - 4;
  ctx.clearRect(0, 0, TEX, TEX);
  const n = entries.length;
  if (n === 0) {
    ctx.fillStyle = '#3a3f4a';
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = 'bold 52px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Noch keine Einträge', c, c - 150);
    return;
  }
  const step = (Math.PI * 2) / n;
  for (let i = 0; i < n; i++) {
    // Feld i liegt im Uhrzeigersinn ab "rechts", wo der Zeiger sitzt (Canvas-Winkel 0 = rechts).
    // So steht der Text des Gewinners am Zeiger immer waagerecht und gut lesbar da.
    const a0 = i * step;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, r, a0, a0 + step);
    ctx.closePath();
    ctx.fillStyle = segmentColor(i, n);
    ctx.fill();
    if (highlight != null && highlight !== i) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Text entlang des Radius, von der Mitte nach außen lesbar (am Zeiger rechts waagerecht)
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(a0 + step / 2);
    const maxWidth = r * 0.72;
    const maxHeight = Math.min(80, 2 * r * Math.sin(step / 2) * 0.62);
    let size = Math.max(16, maxHeight);
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    let text = entries[i];
    while (ctx.measureText(text).width > maxWidth && size > 18) {
      size -= 2;
      ctx.font = `bold ${size}px system-ui, sans-serif`;
    }
    while (ctx.measureText(text).width > maxWidth && text.length > 2) text = `${text.slice(0, -2)}…`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(3, size / 7);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.strokeText(text, r - 28, 0);
    ctx.fillStyle = highlight === i ? '#fffbe8' : '#ffffff';
    ctx.fillText(text, r - 28, 0);
    ctx.restore();
  }
}

// Weiches, rundes Rauchbild (einmal erzeugt)
let smokeTexture = null;
function getSmokeTexture() {
  if (smokeTexture) return smokeTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  for (let i = 0; i < 7; i++) {
    const x = 40 + Math.random() * 48;
    const y = 40 + Math.random() * 48;
    const g = ctx.createRadialGradient(x, y, 0, x, y, 44);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  smokeTexture = new THREE.CanvasTexture(canvas);
  smokeTexture.colorSpace = THREE.SRGBColorSpace;
  return smokeTexture;
}

const PUFFS = 18;
const PUFF_SECONDS = 1.7;

/** Rauchwolke: startet jedes Mal neu, wenn sich `trigger` ändert (Zahl > 0 oder Zeitpunkt). */
export function Smoke({ trigger, y = CENTER_Y, size = 1, dark = false }) {
  const group = useRef();
  const start = useRef(-Infinity);
  const puffs = useMemo(
    () =>
      Array.from({ length: PUFFS }, () => {
        const a = Math.random() * Math.PI * 2;
        const up = Math.random();
        return {
          dir: new THREE.Vector3(Math.cos(a) * (0.5 + Math.random() * 0.6), 0.2 + up * 0.9, Math.sin(a) * 0.5),
          size: 0.28 + Math.random() * 0.3,
          delay: Math.random() * 0.15,
          spin: (Math.random() - 0.5) * 2,
          shade: 0.72 + Math.random() * 0.25,
        };
      }),
    [],
  );
  const materials = useMemo(
    () =>
      puffs.map(
        (p) =>
          new THREE.SpriteMaterial({
            map: getSmokeTexture(),
            color: dark
              ? new THREE.Color(p.shade * 0.3, p.shade * 0.27, p.shade * 0.25)
              : new THREE.Color(p.shade, p.shade, p.shade * 1.04),
            transparent: true,
            depthWrite: false,
            opacity: 0,
          }),
      ),
    [puffs, dark],
  );
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  useEffect(() => {
    if (trigger > 0 && Number.isFinite(trigger)) start.current = performance.now();
  }, [trigger]);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const t = (performance.now() - start.current) / 1000;
    g.visible = t < PUFF_SECONDS + 0.2;
    if (!g.visible) return;
    g.children.forEach((sprite, i) => {
      const p = puffs[i];
      const k = clamp01((t - p.delay) / PUFF_SECONDS);
      const out = 1 - (1 - k) ** 3;
      sprite.position.copy(p.dir).multiplyScalar(out * 0.55);
      sprite.position.y += k * 0.15;
      const s = p.size * (0.4 + out * 1.4);
      sprite.scale.set(s, s, 1);
      materials[i].rotation = p.spin * k;
      materials[i].opacity = k <= 0 ? 0 : Math.min(1, k * 8) * (1 - k) * 0.95;
    });
  });

  return (
    <group ref={group} position={[0, y, 0]} scale={size} visible={false}>
      {materials.map((m, i) => (
        <sprite key={i} material={m} renderOrder={5} />
      ))}
    </group>
  );
}


// Glühender, runder Fleck für Feuerball und Funken
let glowTexture = null;
function getGlowTexture() {
  if (glowTexture) return glowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  glowTexture = new THREE.CanvasTexture(canvas);
  return glowTexture;
}

const FIRE = 14;
const SPARKS = 36;
const CHUNKS = 10;
const BOOM_SECONDS = 2.2;
const FIRE_HOT = new THREE.Color('#fff3c0');
const FIRE_MID = new THREE.Color('#ff7a1a');
const FIRE_END = new THREE.Color('#5a1206');

/** Kleine Explosion: Blitz, Feuerball, Funken, fliegende Radstücke und danach dunkler Rauch. */
function Explosion({ trigger }) {
  const group = useRef();
  const light = useRef();
  const start = useRef(-Infinity);
  const parts = useMemo(() => {
    const rand = (a, b) => a + Math.random() * (b - a);
    const dir = (spread = 1) => {
      const a = Math.random() * Math.PI * 2;
      const up = rand(-0.3, 1);
      return new THREE.Vector3(Math.cos(a), up, Math.sin(a) * 0.7 + 0.25).normalize().multiplyScalar(spread);
    };
    return {
      fire: Array.from({ length: FIRE }, () => ({ dir: dir(rand(0.12, 0.42)), size: rand(0.25, 0.5), delay: rand(0, 0.08) })),
      sparks: Array.from({ length: SPARKS }, () => ({ vel: dir(rand(1.4, 3.2)), life: rand(0.5, 1.1), size: rand(0.02, 0.045) })),
      chunks: Array.from({ length: CHUNKS }, (_, i) => ({
        vel: dir(rand(0.9, 1.8)),
        spin: new THREE.Vector3(rand(-14, 14), rand(-14, 14), rand(-14, 14)),
        size: [rand(0.04, 0.09), rand(0.03, 0.07), 0.02],
        color: COLORS[i % COLORS.length],
      })),
    };
  }, []);
  const fireMats = useMemo(
    () =>
      parts.fire.map(
        () =>
          new THREE.SpriteMaterial({
            map: getGlowTexture(),
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            opacity: 0,
          }),
      ),
    [parts],
  );
  const sparkMat = useMemo(
    () =>
      new THREE.SpriteMaterial({
        map: getGlowTexture(),
        color: '#ffc45a',
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );
  useEffect(
    () => () => {
      fireMats.forEach((m) => m.dispose());
      sparkMat.dispose();
    },
    [fireMats, sparkMat],
  );
  useEffect(() => {
    if (trigger > 0) start.current = performance.now();
  }, [trigger]);

  const tmp = useMemo(() => new THREE.Color(), []);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const t = (performance.now() - start.current) / 1000;
    g.visible = t >= 0 && t < BOOM_SECONDS;
    light.current.intensity = g.visible ? 9 * Math.max(0, 1 - t / 0.35) ** 2 : 0;
    if (!g.visible) return;
    const [fireGroup, sparkGroup, chunkGroup] = g.children;
    fireGroup.children.forEach((sprite, i) => {
      const p = parts.fire[i];
      const k = clamp01((t - p.delay) / 0.75);
      const out = 1 - (1 - k) ** 3;
      sprite.position.copy(p.dir).multiplyScalar(0.2 + out);
      const sz = p.size * (0.3 + out * 1.3);
      sprite.scale.set(sz, sz, 1);
      if (k < 0.3) tmp.copy(FIRE_HOT).lerp(FIRE_MID, k / 0.3);
      else tmp.copy(FIRE_MID).lerp(FIRE_END, (k - 0.3) / 0.7);
      fireMats[i].color.copy(tmp);
      fireMats[i].opacity = k <= 0 ? 0 : Math.min(1, k * 12) * (1 - k);
    });
    sparkGroup.children.forEach((sprite, i) => {
      const p = parts.sparks[i];
      const k = t / p.life;
      sprite.visible = k < 1;
      if (!sprite.visible) return;
      sprite.position.set(p.vel.x * t, p.vel.y * t - 4.9 * t * t, p.vel.z * t);
      const sz = p.size * (1 - k * 0.6);
      sprite.scale.set(sz, sz, 1);
    });
    sparkMat.opacity = 1;
    chunkGroup.children.forEach((mesh, i) => {
      const p = parts.chunks[i];
      // Fliegen, fallen und auf dem Tisch liegen bleiben (Gruppe steht auf der Tischplatte)
      const y = CENTER_Y + p.vel.y * t - 4.9 * t * t;
      const landed = y <= 0.01;
      const tt = landed ? Math.max(0, (p.vel.y + Math.sqrt(p.vel.y ** 2 + 4 * 4.9 * CENTER_Y)) / 9.8) : t;
      mesh.position.set(p.vel.x * tt, landed ? 0.01 : y, p.vel.z * tt);
      mesh.rotation.set(p.spin.x * tt, p.spin.y * tt, p.spin.z * tt);
      mesh.scale.setScalar(t > BOOM_SECONDS - 0.5 ? (BOOM_SECONDS - t) / 0.5 : 1);
    });
  });

  return (
    <>
      <pointLight ref={light} position={[0, CENTER_Y, 0.3]} color="#ff9a40" intensity={0} distance={4} decay={2} />
      <group ref={group} visible={false}>
        <group position={[0, CENTER_Y, 0]}>
          {fireMats.map((m, i) => (
            <sprite key={i} material={m} renderOrder={6} />
          ))}
        </group>
        <group position={[0, CENTER_Y, 0]}>
          {parts.sparks.map((_, i) => (
            <sprite key={i} material={sparkMat} renderOrder={6} />
          ))}
        </group>
        <group>
          {parts.chunks.map((p, i) => (
            <mesh key={i}>
              <boxGeometry args={p.size} />
              <meshStandardMaterial color={p.color} roughness={0.6} />
            </mesh>
          ))}
        </group>
      </group>
    </>
  );
}

export default function Wheel({ active, entries, spin }) {
  const root = useRef();
  const face = useRef();
  const disc = useRef();
  const pointer = useRef();
  const appear = useRef(0);
  const angle = useRef(0); // aktuelle Drehung (im Uhrzeigersinn, rad)
  const current = useRef(null); // laufende Drehung { key, from, to }
  const [puff, setPuff] = useState(0);
  const [boom, setBoom] = useState(0);
  const boomAt = useRef(-Infinity);
  const [doneKey, setDoneKey] = useState(null);
  const firstRender = useRef(true);

  // Rauch beim Erscheinen und Verschwinden (nicht beim ersten Laden der Seite)
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      appear.current = active ? 1 : 0;
      return;
    }
    if (active) {
      setPuff((n) => n + 1);
      sfx.poof();
    } else {
      // Weg mit einem Knall: kurz aufblähen, dann zerplatzen
      boomAt.current = performance.now() + 120;
      setTimeout(() => {
        setBoom((n) => n + 1);
        sfx.boom();
        shake(0.025, 450);
      }, 120);
    }
  }, [active]);
  const lastPeg = useRef(null);

  const spinKey = spin ? `${spin.id}:${spin.at}` : null;
  const highlight = spin && doneKey === spinKey ? spin.index : null;
  const canvas = useMemo(() => {
    const el = document.createElement('canvas');
    el.width = el.height = TEX;
    return el;
  }, []);
  const texture = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [canvas]);
  const entriesKey = entries.join('\n');
  useEffect(() => {
    drawWheel(canvas, entries, highlight);
    texture.needsUpdate = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entriesKey, highlight, canvas, texture]);
  useEffect(() => () => texture.dispose(), [texture]);

  const n = entries.length;
  useFrame((_, delta) => {
    const g = root.current;
    if (!g) return;
    // Erscheinen: kurz nach dem Rauch aus dem Nichts "aufploppen"
    let s;
    if (active) {
      appear.current = THREE.MathUtils.damp(appear.current, 1, 5, delta);
      s = backOut(clamp01(appear.current));
    } else {
      // Bis zum Knall zittert das Rad und bläht sich auf, danach ist es weg
      const left = (boomAt.current - performance.now()) / 120;
      appear.current = left > 0 ? 1 : 0;
      s = left > 0 ? 1 + (1 - left) * 0.12 : 0;
      if (left > 0) g.position.x = (Math.random() - 0.5) * 0.02;
    }
    g.visible = s > 0.01;
    if (!g.visible) return;
    if (active) g.position.x = 0;
    g.scale.setScalar(Math.max(0.001, s));


    // Drehung
    if (spin && n > 0) {
      if (current.current?.key !== spinKey) {
        const step = (Math.PI * 2) / n;
        // Feld i liegt bei Drehung R unter dem Zeiger, wenn R ≡ -(i + offset)·step (mod 2π)
        const goal = -(spin.index + spin.offset) * step;
        const from = angle.current;
        const diff = (((goal - from) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        current.current = { key: spinKey, from, to: from + spin.turns * Math.PI * 2 + diff };
      }
      const elapsed = spinElapsed(spin);
      const duration = spin.duration / 1000;
      const k = clamp01((elapsed - SPIN_PUSH) / (duration - SPIN_PUSH));
      const c = current.current;
      angle.current = c.from + (c.to - c.from) * easeOut(k);
      if (k >= 1 && doneKey !== spinKey) {
        setDoneKey(spinKey);
        if (elapsed - duration < 1) sfx.fanfare(); // nicht beim späten Dazukommen
      }

      // Zeiger klappert über die Stifte
      const step = (Math.PI * 2) / n;
      const along = (angle.current / step) % 1;
      const frac = along < 0 ? along + 1 : along;
      const speed = k < 1 ? 1 - k : 0;
      // Klacken bei jedem Stift
      const peg = Math.floor(angle.current / step);
      if (k > 0 && k < 1 && lastPeg.current !== null && peg !== lastPeg.current) sfx.tick();
      lastPeg.current = peg;
      pointer.current.rotation.z = Math.min(0.45, speed * 1.2) * (1 - frac) ** 2;
    } else {
      current.current = null;
      pointer.current.rotation.z = THREE.MathUtils.damp(pointer.current.rotation.z, 0, 10, delta);
    }
    disc.current.rotation.z = -angle.current;

    // Gewinnerfeld leicht pulsieren lassen
    face.current.emissiveIntensity = highlight != null ? 0.25 + Math.sin(performance.now() / 160) * 0.12 : 0.12;
  });

  const pegs = useMemo(
    () =>
      Array.from({ length: Math.max(n, 0) }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        return [Math.cos(a) * (RADIUS - 0.012), -Math.sin(a) * (RADIUS - 0.012)];
      }),
    [n],
  );

  return (
    <group position={WHEEL_POS.toArray()}>
      <Smoke trigger={puff} />
      <Smoke trigger={boom} dark />
      <Explosion trigger={boom} />
      <group ref={root} visible={false}>
        {/* Standfuß */}
        <mesh position={[0, 0.015, 0]} castShadow>
          <cylinderGeometry args={[0.2, 0.24, 0.03, 32]} />
          <meshStandardMaterial color="#2a1a12" roughness={0.45} metalness={0.2} />
        </mesh>
        <mesh position={[0, 0.032, 0]}>
          <torusGeometry args={[0.2, 0.008, 8, 40]} />
          <meshStandardMaterial color="#c9a050" metalness={0.85} roughness={0.25} />
        </mesh>
        <mesh position={[0, CENTER_Y / 2, -0.05]}>
          <boxGeometry args={[0.06, CENTER_Y, 0.04]} />
          <meshStandardMaterial color="#2a1a12" roughness={0.45} />
        </mesh>

        <group position={[0, CENTER_Y, 0]}>
          {/* Drehender Teil */}
          <group ref={disc}>
            <mesh>
              <circleGeometry args={[RADIUS, 64]} />
              <meshStandardMaterial
                ref={face}
                map={texture}
                emissiveMap={texture}
                emissive="#ffffff"
                emissiveIntensity={0.12}
                roughness={0.5}
              />
            </mesh>
            {pegs.map(([x, y], i) => (
              <mesh key={i} position={[x, y, 0.012]}>
                <sphereGeometry args={[0.011, 8, 6]} />
                <meshStandardMaterial color="#f2e3b0" metalness={0.7} roughness={0.3} />
              </mesh>
            ))}
            <mesh position={[0, 0, -0.012]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[RADIUS, RADIUS, 0.022, 64]} />
              <meshStandardMaterial color="#3a2416" roughness={0.6} />
            </mesh>
          </group>
          {/* Rand, Nabe */}
          <mesh>
            <torusGeometry args={[RADIUS + 0.006, 0.016, 12, 72]} />
            <meshStandardMaterial color="#c9a050" metalness={0.85} roughness={0.25} />
          </mesh>
          <mesh position={[0, 0, 0.015]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.05, 0.06, 0.03, 24]} />
            <meshStandardMaterial color="#c9a050" metalness={0.85} roughness={0.25} />
          </mesh>
          <mesh position={[0, 0, 0.032]}>
            <sphereGeometry args={[0.025, 16, 10]} />
            <meshStandardMaterial color="#d8433b" roughness={0.3} />
          </mesh>
          {/* Zeiger rechts (dreht sich um seinen Aufhängepunkt) */}
          <group ref={pointer} position={[RADIUS + 0.045, 0, 0.03]}>
            <mesh position={[-0.035, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
              <coneGeometry args={[0.03, 0.08, 3]} />
              <meshStandardMaterial color="#f4f0e6" roughness={0.35} />
            </mesh>
            <mesh>
              <sphereGeometry args={[0.018, 12, 8]} />
              <meshStandardMaterial color="#c9a050" metalness={0.85} roughness={0.25} />
            </mesh>
          </group>
        </group>
      </group>
    </group>
  );
}
