import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  ARM_LENGTH,
  CARD_H,
  CARD_W,
  DEAL_INTERVAL,
  DEAL_LEAD_IN,
  DEAL_SHOULDER,
  DEALER_Z,
  SWIPE_PITCH,
  dealYaw,
} from '../layout.js';
import { getCardBackTexture, hueRotateColor } from '../textures.js';
import { getPokerTexture } from '../poker.js';
import { spinElapsed } from '../wheelClock.js';

// Spielzeugfigur im klassischen Klemmbaustein-Look (gelb / rot / blau), ohne Logo oder Markennamen.
const PLASTIC = { roughness: 0.28, metalness: 0 };
const SKIN = '#f5cd2f';
const TORSO = '#d4251c';
const LEGS = '#1f5fae';

const REST_PITCH = -1.0; // Deck vor dem Bauch über der Tischkante
const RAISE = -0.7; // zusätzliches Anheben vor dem Wischen
const RETURN_TIME = 0.6;

const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lerp = THREE.MathUtils.lerp;

/** Armhaltung zum Zeitpunkt `elapsed` (Sekunden seit Austeilbeginn). */
function armPose(elapsed, yaws) {
  const n = yaws.length;
  if (n === 0 || elapsed < 0) return { yaw: 0, pitch: REST_PITCH, dealing: false };
  if (elapsed < DEAL_LEAD_IN) {
    const k = smooth(elapsed / DEAL_LEAD_IN);
    return { yaw: lerp(0, yaws[0], k), pitch: lerp(REST_PITCH, SWIPE_PITCH, k) + RAISE * Math.sin(Math.PI * k), dealing: true };
  }
  const s = (elapsed - DEAL_LEAD_IN) / DEAL_INTERVAL; // "Karten-Index" als Kommazahl
  if (s <= n - 1) {
    const i = Math.floor(s);
    const f = s - i;
    // kleiner Schwung aus dem Handgelenk bei jeder Karte
    const flick = -0.18 * Math.sin(Math.PI * f) * (i < n - 1 ? 1 : 0);
    return { yaw: lerp(yaws[i], yaws[Math.min(i + 1, n - 1)], smooth(f)), pitch: SWIPE_PITCH + flick, dealing: true };
  }
  const k = smooth(clamp01((s - (n - 1)) * (DEAL_INTERVAL / RETURN_TIME)));
  return { yaw: lerp(yaws[n - 1], 0, k), pitch: lerp(SWIPE_PITCH, REST_PITCH, k), dealing: k < 1 };
}

/** Schubs fürs Glücksrad: ausholen, seitlich über das Rad wischen, zurück. */
const PUSH_SECONDS = 1.1;
function pushPose(e) {
  const reach = { yaw: 0.5, pitch: -1.85 };
  const k = e / PUSH_SECONDS;
  if (k < 0.36) {
    const f = smooth(k / 0.36);
    return { yaw: lerp(0, reach.yaw, f), pitch: lerp(REST_PITCH, reach.pitch, f) };
  }
  if (k < 0.56) {
    const f = smooth((k - 0.36) / 0.2);
    return { yaw: lerp(reach.yaw, -0.4, f), pitch: reach.pitch + 0.15 * Math.sin(Math.PI * f) };
  }
  const f = smooth(clamp01((k - 0.56) / 0.44));
  return { yaw: lerp(-0.4, 0, f), pitch: lerp(reach.pitch, REST_PITCH, f) };
}

function Arm({ yawRef, pitchRef, side, children }) {
  return (
    <group ref={yawRef} position={[DEAL_SHOULDER[0] * side, DEAL_SHOULDER[1], DEAL_SHOULDER[2]]}>
      <group ref={pitchRef}>
        {/* runde Schulterkappe, dann leicht konischer Arm mit abgerundetem Ende */}
        <mesh scale={[1, 0.9, 1]}>
          <sphereGeometry args={[0.06, 20, 14]} />
          <meshStandardMaterial color={TORSO} {...PLASTIC} />
        </mesh>
        <mesh position={[0, -0.13, 0]}>
          <cylinderGeometry args={[0.056, 0.048, 0.24, 20]} />
          <meshStandardMaterial color={TORSO} {...PLASTIC} />
        </mesh>
        <mesh position={[0, -0.25, 0]} scale={[1, 0.5, 1]}>
          <sphereGeometry args={[0.048, 16, 10]} />
          <meshStandardMaterial color={TORSO} {...PLASTIC} />
        </mesh>
        {/* Handgelenk */}
        <mesh position={[0, -0.285, 0]}>
          <cylinderGeometry args={[0.022, 0.022, 0.05, 14]} />
          <meshStandardMaterial color={SKIN} {...PLASTIC} />
        </mesh>
        {/* C-förmige Greifhand, Öffnung nach vorn */}
        <mesh position={[0, -ARM_LENGTH + 0.042, 0]} rotation={[0, Math.PI / 2, Math.PI / 4]}>
          <torusGeometry args={[0.038, 0.02, 14, 28, Math.PI * 1.55]} />
          <meshStandardMaterial color={SKIN} {...PLASTIC} />
        </mesh>
        <group position={[0, -ARM_LENGTH, 0]}>{children}</group>
      </group>
    </group>
  );
}

/** Kartendeck in der Hand: oben die Rückseite, Seiten hell. */
function Deck({ deckRef, hue }) {
  const materials = useMemo(() => {
    const side = new THREE.MeshStandardMaterial({ color: hueRotateColor('#dcdcf4', hue), roughness: 0.6 });
    const top = new THREE.MeshStandardMaterial({ map: getCardBackTexture(hue), roughness: 0.5 });
    return [side, side, top, side, side, side];
  }, [hue]);
  return (
    <mesh ref={deckRef} material={materials} castShadow>
      <boxGeometry args={[CARD_W, 0.035, CARD_H]} />
    </mesh>
  );
}

/** Armbanduhr am linken Handgelenk. */
function Watch() {
  return (
    <group position={[0, 0.095, 0]}>
      <mesh>
        <torusGeometry args={[0.025, 0.007, 8, 20]} />
        <meshStandardMaterial color="#2a2a2a" roughness={0.5} />
      </mesh>
      <group rotation={[Math.PI / 2, 0, 0]}>
        <mesh position={[0, 0.03, 0]}>
          <cylinderGeometry args={[0.017, 0.017, 0.008, 18]} />
          <meshStandardMaterial color="#c9a050" metalness={0.8} roughness={0.3} />
        </mesh>
        <mesh position={[0, 0.0345, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.013, 18]} />
          <meshStandardMaterial color="#f4f0e4" roughness={0.4} />
        </mesh>
      </group>
    </group>
  );
}

// Wenn nichts passiert: nach IDLE_FIRST Sekunden auf die Uhr schauen, dann alle IDLE_REPEAT Sekunden wieder
const IDLE_FIRST = 18;
// Kartentricks, wenn gerade nichts los ist: nach TRICK_FIRST Sekunden, dann alle TRICK_REPEAT
const TRICK_FIRST = 4;
const TRICK_REPEAT = 9;
const TRICK_SECONDS = 2.6;
const TRICK_CARDS = 7;
const TRICK_FACES = ['As', 'Kh', 'Qd', 'Jc', 'Ah'];
const tv = new THREE.Vector3();
const tv2 = new THREE.Vector3();

/** Fliegende Karten für die Tricks (Weltkoordinaten, jedes Bild neu gesetzt). */
function TrickCards({ cardsRef }) {
  const mats = useMemo(() => {
    const back = new THREE.MeshStandardMaterial({ map: getPokerTexture(null), transparent: true, alphaTest: 0.05, side: THREE.FrontSide });
    return TRICK_FACES.map((code) => [
      new THREE.MeshStandardMaterial({ map: getPokerTexture(code), transparent: true, alphaTest: 0.05 }),
      back,
    ]);
  }, []);
  const geo = useMemo(() => new THREE.PlaneGeometry(0.16, 0.224), []);
  return (
    <group>
      {Array.from({ length: TRICK_CARDS }, (_, i) => (
        <group key={i} ref={(el) => (cardsRef.current[i] = el)} visible={false}>
          <mesh geometry={geo} material={mats[i % mats.length][0]} />
          <mesh geometry={geo} material={mats[i % mats.length][1]} rotation-y={Math.PI} />
        </group>
      ))}
    </group>
  );
}
const IDLE_REPEAT = 22;
const WATCH_SECONDS = 2.6;

export default function Dealer({ targets, dealStart, hue = 0, spin = null, activityKey = '' }) {
  const lastActivity = useRef(performance.now());
  useEffect(() => {
    lastActivity.current = performance.now();
  }, [activityKey]);
  const head = useRef();
  const rightYaw = useRef();
  const rightPitch = useRef();
  const leftYaw = useRef();
  const leftPitch = useRef();
  const deck = useRef();
  const leftHand = useRef();
  const trickCards = useRef([]);
  const yaws = useMemo(() => targets.map(dealYaw), [targets]);

  const torso = useMemo(() => {
    // Trapez-Oberkörper mit flacher Vorder- und Rückseite und leicht gerundeten Kanten
    const top = 0.145;
    const bottom = 0.2;
    const h = 0.2;
    const shape = new THREE.Shape();
    shape.moveTo(-bottom, -h);
    shape.lineTo(bottom, -h);
    shape.lineTo(top, h);
    shape.lineTo(-top, h);
    shape.closePath();
    const bevel = 0.012;
    const depth = 0.19 - 2 * bevel;
    const g = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 3,
    });
    g.translate(0, 0, -depth / 2);
    g.computeVertexNormals();
    return g;
  }, []);
  const faceTexture = useMemo(() => {
    // Seitenverhältnis passend zum Zylinderausschnitt (Bogenlänge 0.183 m × Höhe 0.17 m)
    const canvas = document.createElement('canvas');
    canvas.width = 276;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#111';
    for (const x of [88, 188]) {
      ctx.beginPath();
      ctx.ellipse(x, 96, 19, 23, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(138, 100, 78, Math.PI * 0.3, Math.PI * 0.7);
    ctx.stroke();
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }, []);

  const headGeometry = useMemo(() => {
    // Zylinder mit abgerundeten Kanten oben und unten
    const r = 0.14;
    const h = 0.11; // halbe Höhe
    const c = 0.035; // Rundung
    const pts = [new THREE.Vector2(0, -h)];
    for (let i = 0; i <= 6; i++) {
      const a = -Math.PI / 2 + (i / 6) * (Math.PI / 2);
      pts.push(new THREE.Vector2(r - c + Math.cos(a) * c, -h + c + Math.sin(a) * c));
    }
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * (Math.PI / 2);
      pts.push(new THREE.Vector2(r - c + Math.cos(a) * c, h - c + Math.sin(a) * c));
    }
    pts.push(new THREE.Vector2(0, h));
    return new THREE.LatheGeometry(pts, 40);
  }, []);

  useFrame((state, delta) => {
    const time = state.clock.elapsedTime;
    const elapsed = (performance.now() - dealStart) / 1000;
    let pose = armPose(elapsed, yaws);
    const pushT = spin ? spinElapsed(spin) : null;
    if (pushT != null && pushT >= 0 && pushT < PUSH_SECONDS) pose = { ...pushPose(pushT), dealing: true };
    // Während sich das Rad dreht, schaut der Dealer gespannt hin
    const watching = pushT != null && pushT < spin.duration / 1000 + 1.5;
    const idle = pose.dealing ? 0 : Math.sin(time * 1.4) * 0.04;

    rightYaw.current.rotation.y = pose.yaw;
    rightPitch.current.rotation.x = pose.pitch + idle;
    deck.current.rotation.x = -(pose.pitch + idle); // Deck bleibt waagerecht in der Hand
    deck.current.position.set(0, -0.03, 0.02);

    // Ungeduldig auf die Uhr schauen, wenn lange nichts passiert
    const idleFor = (performance.now() - lastActivity.current) / 1000;
    let watch = 0;
    if (!pose.dealing && !watching && idleFor > IDLE_FIRST) {
      const phase = (idleFor - IDLE_FIRST) % IDLE_REPEAT;
      if (phase < WATCH_SECONDS) {
        watch = THREE.MathUtils.smoothstep(phase, 0, 0.5) * (1 - THREE.MathUtils.smoothstep(phase, WATCH_SECONDS - 0.5, WATCH_SECONDS));
      }
    }
    // Kartentricks zwischendurch (nicht beim Austeilen, Rad-Schauen oder Uhr-Gucken)
    let trick = 0;
    let trickT = 0;
    let trickType = 0;
    if (!pose.dealing && !watching && watch === 0 && idleFor > TRICK_FIRST) {
      const cycle = (idleFor - TRICK_FIRST) / TRICK_REPEAT;
      trickT = (cycle % 1) * TRICK_REPEAT;
      trickType = Math.floor(cycle) % 3;
      if (trickT < TRICK_SECONDS) {
        trick = THREE.MathUtils.smoothstep(trickT, 0, 0.35) * (1 - THREE.MathUtils.smoothstep(trickT, TRICK_SECONDS - 0.4, TRICK_SECONDS));
      }
    }
    if (trick > 0) {
      rightYaw.current.rotation.y = lerp(pose.yaw, -0.3, trick);
      rightPitch.current.rotation.x = lerp(pose.pitch + idle, -1.45, trick);
      deck.current.rotation.x = -rightPitch.current.rotation.x;
    }
    leftYaw.current.rotation.y = lerp(lerp(-0.25, 0.6, watch), 0.32, trick);
    leftPitch.current.rotation.x = lerp(lerp(-0.35 + Math.sin(time * 0.9) * 0.05, -1.8, watch), -1.4, trick);

    // Karten bewegen
    const cards = trickCards.current;
    const tricking = trick > 0 && trickT > 0.35 && trickT < TRICK_SECONDS - 0.35;
    if (tricking) {
      deck.current.getWorldPosition(tv);
      leftHand.current.getWorldPosition(tv2);
    }
    cards.forEach((card, i) => {
      if (!card) return;
      card.visible = false;
      if (!tricking) return;
      const f = (trickT - 0.35) / (TRICK_SECONDS - 0.7); // 0..1
      if (trickType === 0) {
        // Karte springt aus dem Deck, wirbelt hoch und zeigt ein Ass
        if (i !== 0) return;
        const up = Math.sin(Math.min(1, f * 1.15) * Math.PI);
        card.visible = true;
        card.position.copy(tv).add(tv2.set(0, 0.06 + up * 0.32, 0.02));
        card.lookAt(card.position.x, card.position.y, card.position.z + 1);
        card.rotateX(f * Math.PI * 4);
      } else if (trickType === 1) {
        // Karten-Wasserfall von der rechten in die linke Hand
        const k = (f - i * 0.08) / 0.4;
        if (k <= 0 || k >= 1) return;
        card.visible = true;
        card.position.lerpVectors(tv, tv2, k);
        card.position.y += Math.sin(k * Math.PI) * 0.16 + 0.03;
        card.rotation.set(-Math.PI / 2 + Math.sin(k * Math.PI) * 0.9, 0, k * 0.6);
      } else {
        // Fächer: Karten schwingen auf und wieder zu, die mittlere zeigt ihr Gesicht
        if (i > 4) return;
        const open = Math.sin(Math.min(1, f) * Math.PI);
        card.visible = true;
        card.position.copy(tv).add(tv2.set(0, 0.1, 0.03 + i * 0.002));
        card.rotation.set(0, 0, (i - 2) * 0.35 * open);
        card.translateY(0.08);
      }
    });

    const headTarget = pose.dealing ? pose.yaw * 0.8 : watching ? Math.sin(time * 0.8) * 0.08 : Math.sin(time * 0.35) * 0.35;
    head.current.rotation.y = THREE.MathUtils.damp(head.current.rotation.y, lerp(headTarget, -0.25, watch), 6, delta);
    head.current.rotation.x = THREE.MathUtils.damp(head.current.rotation.x, 0.3 * watch, 6, delta);
  });

  return (
    <group>
      {/* Beine und Hüfte (größtenteils hinter dem Tisch) */}
      {[-0.1, 0.1].map((x) => (
        <group key={x}>
          {/* Bein mit kleiner Fuge zur Mitte */}
          <mesh position={[x, 0.6, DEALER_Z]}>
            <boxGeometry args={[0.188, 0.42, 0.19]} />
            <meshStandardMaterial color={LEGS} {...PLASTIC} />
          </mesh>
          {/* Fuß */}
          <mesh position={[x, 0.42, DEALER_Z + 0.03]}>
            <boxGeometry args={[0.188, 0.07, 0.25]} />
            <meshStandardMaterial color={LEGS} {...PLASTIC} />
          </mesh>
          {/* Gelenkzapfen seitlich */}
          <mesh position={[x * 1.97, 0.775, DEALER_Z]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.04, 0.04, 0.012, 16]} />
            <meshStandardMaterial color={LEGS} {...PLASTIC} />
          </mesh>
        </group>
      ))}
      {/* Hüftstück mit Mittelzapfen */}
      <mesh position={[0, 0.835, DEALER_Z]}>
        <boxGeometry args={[0.4, 0.07, 0.2]} />
        <meshStandardMaterial color={LEGS} {...PLASTIC} />
      </mesh>
      <mesh position={[0, 0.79, DEALER_Z + 0.07]}>
        <boxGeometry args={[0.03, 0.05, 0.06]} />
        <meshStandardMaterial color={LEGS} {...PLASTIC} />
      </mesh>

      {/* Oberkörper */}
      <mesh geometry={torso} position={[0, 1.07, DEALER_Z]} castShadow>
        <meshStandardMaterial color={TORSO} {...PLASTIC} />
      </mesh>

      {/* Hals und Kopf */}
      <mesh position={[0, 1.285, DEALER_Z]}>
        <cylinderGeometry args={[0.06, 0.06, 0.03, 16]} />
        <meshStandardMaterial color={SKIN} {...PLASTIC} />
      </mesh>
      <group ref={head} position={[0, 1.41, DEALER_Z]}>
        <mesh geometry={headGeometry} castShadow>
          <meshStandardMaterial color={SKIN} {...PLASTIC} />
        </mesh>
        {/* Noppe oben, innen hohl */}
        <mesh position={[0, 0.135, 0]}>
          <cylinderGeometry args={[0.085, 0.085, 0.05, 32, 1, true]} />
          <meshStandardMaterial color={SKIN} {...PLASTIC} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, 0.16, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.055, 0.085, 32]} />
          <meshStandardMaterial color={SKIN} {...PLASTIC} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, 0.13, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.056, 32]} />
          <meshStandardMaterial color="#d9b228" {...PLASTIC} />
        </mesh>
        {/* Gesicht als Textur auf einem leicht größeren Zylinderausschnitt */}
        <mesh>
          <cylinderGeometry args={[0.1408, 0.1408, 0.17, 24, 1, true, -0.65, 1.3]} />
          <meshStandardMaterial map={faceTexture} transparent alphaTest={0.3} {...PLASTIC} />
        </mesh>
      </group>

      <Arm yawRef={rightYaw} pitchRef={rightPitch} side={1}>
        <Deck deckRef={deck} hue={hue} />
      </Arm>
      <Arm yawRef={leftYaw} pitchRef={leftPitch} side={-1}>
        <Watch />
        <group ref={leftHand} position={[0, -0.02, 0.03]} />
      </Arm>
      <TrickCards cardsRef={trickCards} />
    </group>
  );
}
