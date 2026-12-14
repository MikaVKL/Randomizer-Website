import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { sfx } from '../sound.js';
import { fx } from '../fx.js';

/*
 * Spielautomat an der Wand: anklicken = Hebel ziehen. Drei Walzen drehen sich und bleiben
 * nacheinander stehen; bei drei gleichen Symbolen gibt es Jackpot (Lichter, Münzregen).
 * Läuft nur bei dir (die anderen sehen deinen Automaten nicht drehen).
 */

const SYMBOLS = 6;
const REEL_R = 0.105;
const REEL_Y = 1.2;
const REEL_Z = 0.127;
const JACKPOT_CHANCE = 0.2;
const STOP_TIMES = [1.1, 1.55, 2.0];

let reelTexture = null;
function getReelTexture() {
  if (reelTexture) return reelTexture;
  // Symbole nebeneinander: die Walze wickelt die Textur um ihren Umfang
  const S = 128;
  const canvas = document.createElement('canvas');
  canvas.width = S * SYMBOLS;
  canvas.height = S;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f6f1e6';
  ctx.fillRect(0, 0, canvas.width, S);
  const draw = [
    // 7
    (c) => {
      c.fillStyle = '#d4231c';
      c.font = 'bold 104px Georgia, serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('7', 0, 6);
      c.lineWidth = 3;
      c.strokeStyle = '#7a0d08';
      c.strokeText('7', 0, 6);
    },
    // Kirschen
    (c) => {
      c.strokeStyle = '#3d6b1f';
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(-18, 14);
      c.quadraticCurveTo(-8, -30, 14, -40);
      c.moveTo(20, 18);
      c.quadraticCurveTo(14, -20, 14, -40);
      c.stroke();
      c.fillStyle = '#4f8a2a';
      c.beginPath();
      c.ellipse(24, -40, 16, 7, -0.4, 0, Math.PI * 2);
      c.fill();
      for (const [x, y] of [[-20, 22], [20, 26]]) {
        c.fillStyle = '#c0141c';
        c.beginPath();
        c.arc(x, y, 20, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = 'rgba(255,255,255,0.6)';
        c.beginPath();
        c.arc(x - 7, y - 7, 5, 0, Math.PI * 2);
        c.fill();
      }
    },
    // BAR
    (c) => {
      c.fillStyle = '#16161a';
      c.fillRect(-52, -24, 104, 48);
      c.fillStyle = '#f6f1e6';
      c.font = 'bold 38px Impact, Arial Black, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('BAR', 0, 2);
    },
    // Glocke
    (c) => {
      c.fillStyle = '#f0b320';
      c.beginPath();
      c.moveTo(-36, 28);
      c.quadraticCurveTo(-30, -38, 0, -40);
      c.quadraticCurveTo(30, -38, 36, 28);
      c.closePath();
      c.fill();
      c.fillRect(-42, 24, 84, 10);
      c.fillStyle = '#9a6a10';
      c.beginPath();
      c.arc(0, 40, 9, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = 'rgba(255,255,255,0.5)';
      c.fillRect(-20, -22, 7, 34);
    },
    // Stern
    (c) => {
      c.fillStyle = '#f2c51c';
      c.strokeStyle = '#a5780a';
      c.lineWidth = 4;
      c.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 20 : 46;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        c.lineTo(Math.cos(a) * r, Math.sin(a) * r + 4);
      }
      c.closePath();
      c.fill();
      c.stroke();
    },
    // Diamant
    (c) => {
      c.fillStyle = '#3aa8e8';
      c.beginPath();
      c.moveTo(0, -42);
      c.lineTo(36, -8);
      c.lineTo(0, 44);
      c.lineTo(-36, -8);
      c.closePath();
      c.fill();
      c.fillStyle = 'rgba(255,255,255,0.45)';
      c.beginPath();
      c.moveTo(0, -42);
      c.lineTo(14, -8);
      c.lineTo(-14, -8);
      c.closePath();
      c.fill();
    },
  ];
  draw.forEach((fn, i) => {
    ctx.save();
    ctx.translate(i * S + S / 2, S / 2);
    // Symbol um 90° drehen: Die Walze liegt quer, der Umfang läuft von oben nach unten
    ctx.rotate(Math.PI / 2);
    fn(ctx);
    ctx.restore();
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    ctx.fillRect(i * S, 0, 2, S);
  });
  reelTexture = new THREE.CanvasTexture(canvas);
  reelTexture.colorSpace = THREE.SRGBColorSpace;
  reelTexture.anisotropy = 4;
  return reelTexture;
}

const signCache = new Map();
function getSignTexture(color) {
  if (signCache.has(color)) return signCache.get(color);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 96);
  g.addColorStop(0, '#1a0f24');
  g.addColorStop(1, '#090510');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 96);
  ctx.font = 'bold 50px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = 16;
  ctx.fillStyle = color;
  ctx.fillText('LUCKY 7', 128, 50);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff';
  ctx.globalAlpha = 0.85;
  ctx.fillText('LUCKY 7', 128, 50);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  signCache.set(color, t);
  return t;
}

const smooth = (t) => t * t * (3 - 2 * t);
const COINS = 16;

export default function SlotMachine({ position, rotationY, color }) {
  const reels = useRef([]);
  const lever = useRef();
  const bulbs = useRef([]);
  const coins = useRef();
  const spin = useRef(null); // { start, from[], to[], win, stopped[] }
  const angles = useRef([0, 2, 4].map((i) => (i * Math.PI * 2) / SYMBOLS));
  const coinData = useMemo(
    () =>
      Array.from({ length: COINS }, () => ({
        v: new THREE.Vector3((Math.random() - 0.5) * 1.2, 1.2 + Math.random() * 1.2, 0.8 + Math.random() * 1.2),
        spin: Math.random() * 10,
      })),
    [],
  );
  const bulbCount = 14;
  const bulbPositions = useMemo(() => {
    const list = [];
    for (let i = 0; i < bulbCount; i++) {
      const k = i / (bulbCount - 1);
      if (i < 7) list.push([-0.33 + (i / 6) * 0.66, 1.86, 0.27]);
      else list.push([-0.33 + ((i - 7) / 6) * 0.66, 1.6, 0.27]);
      void k;
    }
    return list;
  }, []);

  const pull = (e) => {
    e.stopPropagation();
    if (spin.current && performance.now() - spin.current.start < (STOP_TIMES[2] + 1.8) * 1000) return;
    const win = Math.random() < JACKPOT_CHANCE;
    const first = Math.floor(Math.random() * SYMBOLS);
    let targets = [first, first, first];
    if (!win) {
      do targets = targets.map(() => Math.floor(Math.random() * SYMBOLS));
      while (targets[0] === targets[1] && targets[1] === targets[2]);
    }
    const step = (Math.PI * 2) / SYMBOLS;
    spin.current = {
      start: performance.now(),
      from: [...angles.current],
      to: angles.current.map((a, i) => {
        const goal = targets[i] * step;
        const diff = (((goal - a) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        return a + (3 + i) * Math.PI * 2 + diff;
      }),
      win,
      stopped: [false, false, false],
      lastTick: 0,
      done: false,
    };
    sfx.lever();
  };

  useFrame(() => {
    const now = performance.now();
    const s = spin.current;
    const t = s ? (now - s.start) / 1000 : Infinity;

    // Hebel: runter und wieder hoch
    if (lever.current) {
      const k = t < 0.25 ? smooth(t / 0.25) : t < 0.6 ? 1 - smooth((t - 0.25) / 0.35) : 0;
      lever.current.rotation.x = 1.1 * k;
    }
    if (s) {
      reels.current.forEach((reel, i) => {
        const k = Math.min(1, t / STOP_TIMES[i]);
        // erst Schwung, dann auslaufen (leichtes Zurückfedern am Ende)
        const e = 1 - (1 - k) ** 3;
        angles.current[i] = s.from[i] + (s.to[i] - s.from[i]) * e;
        reel.rotation.x = angles.current[i];
        if (k >= 1 && !s.stopped[i]) {
          s.stopped[i] = true;
          sfx.reelStop();
        }
      });
      if (t < STOP_TIMES[2] && now - s.lastTick > 70) {
        s.lastTick = now;
        sfx.reelTick();
      }
      if (t >= STOP_TIMES[2] && !s.done) {
        s.done = true;
        if (s.win) sfx.jackpot();
        else sfx.lose();
      }
    }
    // Lichterkette: läuft im Kreis, beim Jackpot wild blinken
    const jackpot = s?.win && t > STOP_TIMES[2] && t < STOP_TIMES[2] + 3;
    bulbs.current.forEach((bulb, i) => {
      if (!bulb) return;
      const on = jackpot ? Math.floor(now / 90 + i) % 2 === 0 : Math.floor(now / 220 - i) % 4 === 0;
      bulb.material.emissiveIntensity = on ? 2.2 : 0.25;
    });
    // Münzen fliegen aus der Schale
    if (coins.current) {
      const ct = s?.win ? t - STOP_TIMES[2] : -1;
      coins.current.visible = ct > 0 && ct < 2;
      if (coins.current.visible) {
        coins.current.children.forEach((coin, i) => {
          const d = coinData[i];
          const tt = Math.max(0, ct - i * 0.04);
          coin.position.set(d.v.x * tt * 0.4, 0.55 + d.v.y * tt - 4.5 * tt * tt, 0.36 + d.v.z * tt * 0.5);
          if (coin.position.y < 0.01) coin.position.y = 0.01;
          coin.rotation.set(d.spin * tt, d.spin * 0.5 * tt, 0);
        });
      }
    }
  });

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <group
        onClick={pull}
        onPointerOver={(e) => {
          e.stopPropagation();
          fx.lookHold += 1;
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          fx.lookHold = Math.max(0, fx.lookHold - 1);
          document.body.style.cursor = '';
        }}
      >
        {/* Sockel mit Chromleisten */}
        <mesh position={[0, 0.36, 0]}>
          <boxGeometry args={[0.72, 0.72, 0.6]} />
          <meshStandardMaterial color="#231a2b" roughness={0.45} metalness={0.4} />
        </mesh>
        {[-0.365, 0.365].map((x) => (
          <mesh key={x} position={[x, 0.95, 0.05]}>
            <boxGeometry args={[0.02, 1.9, 0.5]} />
            <meshStandardMaterial color="#c8ccd4" metalness={0.9} roughness={0.2} />
          </mesh>
        ))}
        {/* Gehäuse oben */}
        <mesh position={[0, 1.15, -0.03]}>
          <boxGeometry args={[0.7, 0.86, 0.48]} />
          <meshStandardMaterial color="#2c1f38" roughness={0.4} metalness={0.35} />
        </mesh>
        {/* farbige Front unter dem Walzenfenster */}
        <mesh position={[0, 0.96, 0.215]}>
          <planeGeometry args={[0.6, 0.22]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.35} roughness={0.4} />
        </mesh>
        {/* Walzen */}
        {[-0.16, 0, 0.16].map((x, i) => (
          <group key={x} position={[x, REEL_Y, REEL_Z]} ref={(el) => (reels.current[i] = el)}>
            <mesh rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[REEL_R, REEL_R, 0.14, 24, 1, true, -Math.PI / SYMBOLS, Math.PI * 2]} />
              <meshStandardMaterial map={getReelTexture()} emissiveMap={getReelTexture()} emissive="#ffffff" emissiveIntensity={0.75} roughness={0.5} />
            </mesh>
          </group>
        ))}
        {/* Fensterrahmen (verdeckt die Walzen bis auf die mittlere Reihe) */}
        {[
          [0, REEL_Y + 0.115, 0.66, 0.08],
          [0, REEL_Y - 0.115, 0.66, 0.08],
          [-0.3, REEL_Y, 0.06, 0.3],
          [0.3, REEL_Y, 0.06, 0.3],
        ].map(([x, y, w, h], i) => (
          <mesh key={i} position={[x, y, 0.225]}>
            <boxGeometry args={[w, h, 0.03]} />
            <meshStandardMaterial color="#c8ccd4" metalness={0.9} roughness={0.2} />
          </mesh>
        ))}
        {[-0.08, 0.08].map((x) => (
          <mesh key={x} position={[x, REEL_Y, 0.215]}>
            <boxGeometry args={[0.012, 0.16, 0.012]} />
            <meshStandardMaterial color="#14101a" />
          </mesh>
        ))}
        {/* Gewinnlinie und Glas */}
        <mesh position={[0, REEL_Y, 0.238]}>
          <boxGeometry args={[0.56, 0.006, 0.004]} />
          <meshBasicMaterial color="#ff2a2a" toneMapped={false} />
        </mesh>
        <mesh position={[0, REEL_Y, 0.242]}>
          <planeGeometry args={[0.54, 0.16]} />
          <meshStandardMaterial color="#cfe6ff" transparent opacity={0.12} roughness={0.05} metalness={0.5} depthWrite={false} />
        </mesh>
        {/* Leuchtschild mit Lichterkette */}
        <mesh position={[0, 1.73, 0]}>
          <boxGeometry args={[0.72, 0.36, 0.52]} />
          <meshStandardMaterial color="#1a1222" roughness={0.4} metalness={0.4} />
        </mesh>
        <mesh position={[0, 1.73, 0.262]}>
          <planeGeometry args={[0.6, 0.22]} />
          <meshBasicMaterial map={getSignTexture(color)} toneMapped={false} />
        </mesh>
        {bulbPositions.map((p, i) => (
          <mesh key={i} position={p} ref={(el) => (bulbs.current[i] = el)}>
            <sphereGeometry args={[0.014, 8, 6]} />
            <meshStandardMaterial color="#ffe9b0" emissive="#ffcf6a" emissiveIntensity={0.3} />
          </mesh>
        ))}
        {/* Bedienpult: drei Knöpfe und Münzschlitz */}
        <mesh position={[0, 0.76, 0.3]} rotation={[-0.45, 0, 0]}>
          <boxGeometry args={[0.66, 0.05, 0.2]} />
          <meshStandardMaterial color="#3a2c48" roughness={0.4} metalness={0.3} />
        </mesh>
        {['#ff3b3b', '#ffd23b', '#3bff7a'].map((c, i) => (
          <mesh key={c} position={[-0.18 + i * 0.12, 0.79, 0.33]} rotation={[-0.45, 0, 0]}>
            <cylinderGeometry args={[0.025, 0.025, 0.02, 14]} />
            <meshStandardMaterial color={c} emissive={c} emissiveIntensity={0.6} />
          </mesh>
        ))}
        <mesh position={[0.22, 0.79, 0.33]} rotation={[-0.45, 0, 0]}>
          <boxGeometry args={[0.012, 0.021, 0.06]} />
          <meshStandardMaterial color="#050505" />
        </mesh>
        {/* Münzschale */}
        <mesh position={[0, 0.3, 0.31]}>
          <boxGeometry args={[0.4, 0.12, 0.06]} />
          <meshStandardMaterial color="#c8ccd4" metalness={0.9} roughness={0.25} />
        </mesh>
        <mesh position={[0, 0.34, 0.28]}>
          <boxGeometry args={[0.36, 0.08, 0.04]} />
          <meshStandardMaterial color="#0c080f" />
        </mesh>
        {/* Hebel rechts */}
        <mesh position={[0.39, 1.1, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.04, 0.04, 0.05, 14]} />
          <meshStandardMaterial color="#c8ccd4" metalness={0.9} roughness={0.2} />
        </mesh>
        <group ref={lever} position={[0.42, 1.1, 0]}>
          <mesh position={[0, 0.17, 0]}>
            <cylinderGeometry args={[0.01, 0.012, 0.34, 8]} />
            <meshStandardMaterial color="#c8ccd4" metalness={0.9} roughness={0.2} />
          </mesh>
          <mesh position={[0, 0.36, 0]}>
            <sphereGeometry args={[0.04, 14, 10]} />
            <meshStandardMaterial color="#d81f1f" roughness={0.25} />
          </mesh>
        </group>
      </group>
      {/* Münzregen beim Jackpot */}
      <group ref={coins} visible={false}>
        {coinData.map((_, i) => (
          <mesh key={i}>
            <cylinderGeometry args={[0.025, 0.025, 0.006, 12]} />
            <meshStandardMaterial color="#e8c24a" metalness={0.9} roughness={0.25} />
          </mesh>
        ))}
      </group>
    </group>
  );
}
