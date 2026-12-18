// Booster-Pack auf dem Tisch: Vor dem Austeilen reißt der Host es oben mit der Maus auf.
// Alle sehen den Riss live mit; danach springen die Karten heraus zum Dealer, der wie gewohnt austeilt.
// Eigenes Design (Silberfolie, gezackte Ränder, Sternmotiv) – keine fremden Marken.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { socket } from '../socket.js';
import { fx } from '../fx.js';
import { sfx } from '../sound.js';
import { CARD_H, CARD_W, TABLE_TOP } from '../layout.js';
import { getCardBackTexture } from '../textures.js';

const PACK_W = 1.0; // so breit wie das Glücksrad
const PACK_D = 0.56;
const PACK_T = 0.07; // ca. 50 Karten dick
const CRIMP = 0.065; // gezackter Folienrand oben und unten
// Steht aufrecht an der Stelle des Glücksrads und zeigt geradeaus: alle Plätze sehen es gleich
const CENTER = new THREE.Vector3(0, TABLE_TOP + 0.14 + PACK_D / 2 + CRIMP, -0.22);
const TILT = Math.PI / 2;
const TOP_Z = -PACK_D / 2 - CRIMP / 2; // "oben" = Richtung Dealer (lokal)
const TEAR_AT = 0.9; // so weit ziehen, dann ist es offen
const OPEN_SECONDS = 1.7;
const DEALER_HAND = new THREE.Vector3(0.19, 1.02, -0.6);

const PALETTES = {
  blue: ['#0d1f6b', '#2f55d4', '#9bb8ff'],
  purple: ['#2e0f66', '#7a3fd8', '#dcc3ff'],
  red: ['#5e0909', '#d23030', '#ffc0b0'],
};

const smooth = (x) => THREE.MathUtils.smoothstep(x, 0, 1);
const clamp01 = (x) => Math.min(1, Math.max(0, x));

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function star(g, cx, cy, outer, inner, points) {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i * Math.PI) / points - Math.PI / 2;
    g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  g.closePath();
}

function silver(g, x0, y0, x1, y1) {
  const s = g.createLinearGradient(x0, y0, x1, y1);
  s.addColorStop(0, '#f6f8fb');
  s.addColorStop(0.3, '#bfc6d0');
  s.addColorStop(0.5, '#f2f4f8');
  s.addColorStop(0.72, '#aeb6c1');
  s.addColorStop(1, '#eef1f5');
  return s;
}

/** Vorderseite des Packs (Silberfolie mit farbigem Mittelteil). */
function makeArt(color, deckName, kind = 'impostor') {
  const poker = kind === 'poker';
  const [dark, main, light] = PALETTES[color] ?? PALETTES.blue;
  const W = 1024;
  const H = Math.round((W * PACK_D) / PACK_W);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');

  // Silberfolie mit Glanzstreifen
  g.fillStyle = silver(g, 0, 0, W, H);
  g.fillRect(0, 0, W, H);
  g.globalAlpha = 0.25;
  for (let i = 0; i < 9; i++) {
    g.fillStyle = i % 2 ? '#ffffff' : '#9aa3ae';
    g.fillRect(i * 130 - 40, 0, 18, H);
  }
  g.globalAlpha = 1;

  // Kleingedrucktes oben und unten
  g.fillStyle = 'rgba(70, 78, 92, 0.7)';
  g.font = '600 15px Arial, sans-serif';
  g.textAlign = 'center';
  const fine = poker
    ? "✦ IMPOSTOR TABLE ✦ POKER NIGHT ✦ TEXAS HOLD'EM ✦ 52 KARTEN ✦"
    : '✦ IMPOSTOR TABLE ✦ SAMMELEDITION ✦ GEHEIME ROLLEN ✦ 50 KARTEN ✦';
  g.fillText(fine, W / 2, 22);
  g.fillText(fine, W / 2, H - 10);

  // Farbiges Mittelteil
  const ix = 38;
  const iy = 34;
  const iw = W - ix * 2;
  const ih = H - iy * 2;
  g.save();
  roundRect(g, ix, iy, iw, ih, 22);
  g.clip();
  const bg = g.createLinearGradient(0, iy, 0, iy + ih);
  bg.addColorStop(0, main);
  bg.addColorStop(1, dark);
  g.fillStyle = bg;
  g.fillRect(ix, iy, iw, ih);
  // Strahlen aus der Mitte
  g.translate(W / 2, H * 0.42);
  for (let i = 0; i < 24; i++) {
    g.rotate((Math.PI * 2) / 24);
    g.fillStyle = i % 2 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)';
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(700, -60);
    g.lineTo(700, 60);
    g.closePath();
    g.fill();
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  const glow = g.createRadialGradient(W / 2, H * 0.42, 10, W / 2, H * 0.42, 420);
  glow.addColorStop(0, `${light}aa`);
  glow.addColorStop(1, `${light}00`);
  g.fillStyle = glow;
  g.fillRect(ix, iy, iw, ih);

  // Kartenfächer links und rechts
  const fan = (cx, mirror) => {
    for (let i = 0; i < 3; i++) {
      g.save();
      g.translate(cx, H * 0.86);
      g.rotate(((mirror ? 1 : -1) * (28 - i * 13) * Math.PI) / 180);
      g.fillStyle = '#ffffff';
      roundRect(g, -62, -230, 124, 190, 12);
      g.fill();
      g.fillStyle = i === 2 ? dark : main;
      roundRect(g, -54, -222, 108, 174, 8);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 2;
      for (let k = -4; k <= 4; k++) {
        g.beginPath();
        g.moveTo(-54, -135 + k * 22 - 40);
        g.lineTo(54, -135 + k * 22 + 40);
        g.stroke();
      }
      g.fillStyle = 'rgba(255,255,255,0.85)';
      if (poker) {
        // Pokerpack: Farben statt Stern
        g.font = '900 64px Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(['♠', '♥', '♣'][i], 0, -135);
      } else {
        star(g, 0, -135, 22, 7, 4);
        g.fill();
      }
      g.restore();
    }
  };
  fan(150, false);
  fan(W - 150, true);
  g.restore();

  // Rahmenlinie um das Mittelteil
  roundRect(g, ix, iy, iw, ih, 22);
  g.lineWidth = 5;
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.stroke();

  // Vierzackiger Stern oben
  g.save();
  g.shadowColor = light;
  g.shadowBlur = 30;
  star(g, W / 2, 96, 54, 12, 4);
  g.fillStyle = '#ffffff';
  g.fill();
  g.restore();

  // Titel
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 118px "Arial Black", Impact, sans-serif';
  g.lineJoin = 'round';
  g.lineWidth = 16;
  g.strokeStyle = dark;
  const titleText = poker ? 'POKER' : 'IMPOSTOR';
  g.strokeText(titleText, W / 2, H * 0.47);
  const title = g.createLinearGradient(0, H * 0.38, 0, H * 0.56);
  title.addColorStop(0, '#ffffff');
  title.addColorStop(1, light);
  g.fillStyle = title;
  g.fillText(titleText, W / 2, H * 0.47);

  // Banner mit Kartenset
  const name = (poker ? "TEXAS HOLD'EM" : String(deckName || 'Booster').toUpperCase()).slice(0, 26);
  g.font = '700 30px Arial, sans-serif';
  const bw = Math.max(300, g.measureText(`BOOSTER · ${name}`).width + 60);
  g.fillStyle = 'rgba(10, 12, 30, 0.78)';
  roundRect(g, W / 2 - bw / 2, H * 0.61, bw, 52, 10);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.5)';
  g.lineWidth = 2;
  g.stroke();
  g.fillStyle = '#ffffff';
  g.fillText(`BOOSTER · ${name}`, W / 2, H * 0.61 + 27);

  // Goldener Sticker oben rechts
  g.save();
  g.translate(W - 150, 112);
  g.rotate(0.18);
  star(g, 0, 0, 62, 50, 16);
  const gold = g.createRadialGradient(-15, -15, 5, 0, 0, 62);
  gold.addColorStop(0, '#fff6b0');
  gold.addColorStop(0.6, '#f2c230');
  gold.addColorStop(1, '#b8860b');
  g.fillStyle = gold;
  g.fill();
  g.fillStyle = '#5a3a00';
  g.font = '900 34px Arial, sans-serif';
  g.fillText(poker ? '♠' : '?', 0, -12);
  g.font = '800 17px Arial, sans-serif';
  g.fillText(poker ? 'ALL-IN' : 'GEHEIM', 0, 16);
  g.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Gezackter, geriffelter Folienrand (Alpha schneidet die Zacken aus). */
let crimpTex = null;
function getCrimp() {
  if (crimpTex) return crimpTex;
  const W = 512;
  const H = 48;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  g.fillStyle = silver(g, 0, 0, W, H);
  g.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 6) {
    g.fillStyle = 'rgba(80, 90, 105, 0.35)';
    g.fillRect(x, 0, 2, H);
    g.fillStyle = 'rgba(255, 255, 255, 0.5)';
    g.fillRect(x + 3, 0, 1, H);
  }
  // Zacken am äußeren Rand (oben im Bild) ausschneiden
  g.globalCompositeOperation = 'destination-out';
  g.beginPath();
  g.moveTo(0, 0);
  const tooth = 12;
  for (let x = 0; x <= W; x += tooth) {
    g.lineTo(x + tooth / 2, 12);
    g.lineTo(x + tooth, 0);
  }
  g.closePath();
  g.fill();
  crimpTex = new THREE.CanvasTexture(canvas);
  crimpTex.colorSpace = THREE.SRGBColorSpace;
  return crimpTex;
}

const silverMat = new THREE.MeshStandardMaterial({ color: '#d6dbe2', metalness: 0.55, roughness: 0.32 });

function Crimp({ side }) {
  // side 1 = vorne (zu den Spielern), -1 = oben (zum Dealer); Zacken zeigen nach außen
  const mat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: getCrimp(),
        transparent: true,
        alphaTest: 0.5,
        side: THREE.DoubleSide,
        metalness: 0.45,
        roughness: 0.3,
      }),
    [],
  );
  return (
    <mesh material={mat} rotation={[-Math.PI / 2, 0, side > 0 ? Math.PI : 0]}>
      <planeGeometry args={[PACK_W, CRIMP]} />
    </mesh>
  );
}

const cardEdge = new THREE.MeshStandardMaterial({ color: '#f1ece2', roughness: 0.8 });
const cardGeo = new THREE.BoxGeometry(CARD_W, 0.004, CARD_H);
const POP_CARDS = [-0.28, -0.14, 0, 0.14, 0.28];

export default function BoosterPack({ phase, packRound, round, isHost, color = 'blue', deckName = '', hue = 0, kind = 'impostor' }) {
  const camera = useThree((s) => s.camera);
  const art = useMemo(() => makeArt(color, deckName, kind), [color, deckName, kind]);
  useEffect(() => () => art.dispose(), [art]);
  const artMats = useMemo(() => {
    const top = new THREE.MeshStandardMaterial({ map: art, metalness: 0.12, roughness: 0.34 });
    return [silverMat, silverMat, top, silverMat, silverMat, silverMat];
  }, [art]);
  // Herausspringende Karten mit derselben Rückseite wie die ausgeteilten
  const cardMats = useMemo(() => {
    const backMat = new THREE.MeshStandardMaterial({ map: getCardBackTexture(hue), roughness: 0.6 });
    return [cardEdge, cardEdge, backMat, backMat, cardEdge, cardEdge];
  }, [hue]);

  const root = useRef();
  const body = useRef();
  const strip = useRef();
  const hint = useRef();
  const cards = useRef([]);
  const state = useRef({ target: 0, shown: 0, openAt: null, torn: false, lastRipAt: 0, lastSent: 0 });
  const prev = useRef({ phase, round, packRound });

  // Neue Pack-Runde: zurücksetzen. Übergang Pack -> ausgeteilt: Öffnungsanimation.
  useEffect(() => {
    const st = state.current;
    const before = prev.current;
    if (phase === 'pack' && (before.phase !== 'pack' || before.packRound !== packRound)) {
      Object.assign(st, { target: 0, shown: 0, openAt: null, torn: false });
    }
    if (before.phase === 'pack' && phase === 'dealt' && round !== before.round) {
      st.openAt = performance.now();
      st.target = 1;
      sfx.packOpen();
    }
    prev.current = { phase, round, packRound };
  }, [phase, round, packRound]);

  // Mitspieler: Fortschritt des Hosts live übernehmen
  useEffect(() => {
    if (isHost) return undefined;
    const onProgress = ({ p, round: r }) => {
      if (r !== packRound) return;
      const st = state.current;
      if (p > st.target + 0.05) sfx.rip(p - st.target);
      st.target = Math.max(st.target, p);
    };
    socket.on('packProgress', onProgress);
    return () => socket.off('packProgress', onProgress);
  }, [isHost, packRound]);

  // Host: oben am Pack entlangziehen
  const drag = useRef(null);
  const onPointerDown = (e) => {
    if (!isHost || phase !== 'pack' || state.current.torn) return;
    e.stopPropagation();
    const a = root.current.localToWorld(new THREE.Vector3(-PACK_W / 2, PACK_T / 2, TOP_Z)).project(camera);
    const b = root.current.localToWorld(new THREE.Vector3(PACK_W / 2, PACK_T / 2, TOP_Z)).project(camera);
    const widthPx = Math.max(60, (Math.abs(b.x - a.x) * window.innerWidth) / 2);
    drag.current = { x: e.nativeEvent.clientX, widthPx, base: state.current.target };
    fx.lookHold += 1;
    const move = (ev) => {
      const d = drag.current;
      const st = state.current;
      if (!d || st.torn) return;
      const p = clamp01(d.base + Math.abs(ev.clientX - d.x) / d.widthPx);
      if (p <= st.target) return;
      if (p - st.lastRipAt > 0.07) {
        sfx.rip(p - st.lastRipAt);
        st.lastRipAt = p;
      }
      st.target = p;
      const now = performance.now();
      if (now - st.lastSent > 50) {
        st.lastSent = now;
        socket.volatile.emit('pack:progress', { p });
      }
      if (p >= TEAR_AT) {
        st.torn = true;
        socket.emit('pack:progress', { p: 1 });
        socket.emit('pack:tear');
        // Blick kurz festhalten, damit man das Öffnen sieht (statt der Maus hinterherzuschwenken)
        fx.lookHold += 1;
        setTimeout(() => (fx.lookHold = Math.max(0, fx.lookHold - 1)), OPEN_SECONDS * 1000);
        up();
      }
    };
    const up = () => {
      if (!drag.current) return;
      drag.current = null;
      fx.lookHold = Math.max(0, fx.lookHold - 1);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const hover = useRef(false);
  const setHover = (on) => {
    if (on === hover.current) return;
    hover.current = on;
    fx.lookHold = Math.max(0, fx.lookHold + (on ? 1 : -1));
    document.body.style.cursor = on ? 'grab' : '';
  };
  useEffect(() => () => setHover(false), []);

  useFrame((_, dt) => {
    const st = state.current;
    const visible = phase === 'pack' || (st.openAt != null && performance.now() - st.openAt < OPEN_SECONDS * 1000);
    if (!root.current) return;
    root.current.visible = visible;
    if (!visible) {
      if (hover.current) setHover(false);
      return;
    }
    st.shown += (st.target - st.shown) * Math.min(1, dt * 14);
    const t = st.openAt != null ? (performance.now() - st.openAt) / 1000 : -1;
    // sanftes Schweben
    const now = performance.now() / 1000;
    root.current.position.set(CENTER.x, CENTER.y + Math.sin(now * 1.6) * 0.012, CENTER.z);
    root.current.rotation.set(TILT + Math.sin(now * 1.1) * 0.015, Math.sin(now * 0.7) * 0.03, 0);
    root.current.updateMatrixWorld();

    // Abgerissener Streifen: hebt sich vom linken Ende her, beim Öffnen fliegt er weg
    const lift = Math.min(st.shown, 1);
    const fly = t >= 0 ? smooth(clamp01(t / 0.6)) : 0;
    strip.current.rotation.set(-lift * 0.5 - fly * 1.6, fly * 0.8, -lift * 0.55 - fly * 1.2);
    strip.current.position.set(PACK_W / 2 + fly * 0.1, PACK_T / 2 - 0.004 + fly * 0.45, -PACK_D / 2 - CRIMP / 2 - fly * 0.35);
    strip.current.scale.setScalar(1 - fly * 0.6);
    strip.current.visible = fly < 0.98;

    // Leichtes Wackeln beim Ziehen, beim Öffnen schrumpft das Pack weg
    const wobble = phase === 'pack' ? Math.sin(performance.now() / 40) * 0.004 * (st.target - st.shown > 0.02 ? 1 : 0) : 0;
    const shrink = t >= 0 ? smooth(clamp01((t - 0.75) / 0.6)) : 0;
    body.current.rotation.z = wobble;
    body.current.scale.set(1 - shrink, 1 - shrink * 0.7, 1 - shrink);
    body.current.position.y = -shrink * 0.02;

    // Karten springen heraus und fliegen in die Hand des Dealers
    POP_CARDS.forEach((x, i) => {
      const c = cards.current[i];
      if (!c) return;
      const k = t >= 0 ? clamp01((t - 0.12 - i * 0.07) / 0.55) : 0;
      c.visible = k > 0 && k < 1;
      if (!c.visible) return;
      const start = new THREE.Vector3(x, PACK_T / 2 + 0.01, -PACK_D / 2 + 0.03);
      const end = root.current.worldToLocal(DEALER_HAND.clone());
      const e = smooth(k);
      c.position.lerpVectors(start, end, e);
      c.position.y += Math.sin(k * Math.PI) * 0.28;
      c.rotation.set(-0.6 * Math.sin(k * Math.PI), (x * 4 - 0.2) * (1 - e), x * 2 * (1 - e));
      c.scale.setScalar(1 - smooth(clamp01((k - 0.75) / 0.25)) * 0.9);
    });

    // Hinweis für den Host: pulsierende Linie, wo gerissen wird
    if (hint.current) {
      hint.current.visible = isHost && phase === 'pack' && st.target < 0.05;
      hint.current.material.opacity = 0.35 + 0.35 * Math.sin(performance.now() / 260);
    }
  });

  return (
    <group ref={root} position={CENTER} rotation={[TILT, 0, 0]} visible={false}>
      <group ref={body}>
        <mesh material={artMats} castShadow receiveShadow>
          <boxGeometry args={[PACK_W, PACK_T, PACK_D]} />
        </mesh>
        {/* vorderer Folienrand (bleibt dran) */}
        <group position={[0, PACK_T / 2 - 0.004, PACK_D / 2 + CRIMP / 2]}>
          <Crimp side={1} />
        </group>
      </group>
      {/* oberer Folienrand: wird abgerissen (Drehpunkt am rechten Ende) */}
      <group ref={strip}>
        <group position={[-PACK_W / 2, 0, 0]}>
          <Crimp side={-1} />
        </group>
      </group>
      {/* Hinweis-Linie und Griff-Fläche für den Host */}
      <mesh ref={hint} position={[0, PACK_T / 2 + 0.002, -PACK_D / 2 + 0.004]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[PACK_W * 0.96, 0.012]} />
        <meshBasicMaterial color="#ffd76a" transparent opacity={0.6} depthWrite={false} />
      </mesh>
      {isHost && phase === 'pack' && (
        <mesh
          position={[0, PACK_T / 2, -PACK_D / 2 - CRIMP / 2 + 0.01]}
          onPointerDown={onPointerDown}
          onPointerOver={() => setHover(true)}
          onPointerOut={() => setHover(false)}
        >
          <boxGeometry args={[PACK_W + 0.06, 0.06, CRIMP + 0.08]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
      {POP_CARDS.map((x, i) => (
        <mesh
          key={x}
          ref={(m) => (cards.current[i] = m)}
          geometry={cardGeo}
          material={cardMats}
          visible={false}
        />
      ))}
    </group>
  );
}
