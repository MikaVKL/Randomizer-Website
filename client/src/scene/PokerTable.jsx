import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { CARD_SPOT_RADIUS, DEAL_FLIGHT, TABLE_TOP, cardLandTime, dealYaw, handPosition } from '../layout.js';
import { cardUrl, fmt, getPokerTexture, preloadPokerCards } from '../poker.js';
import { sfx } from '../sound.js';
import { fx } from '../fx.js';
import { allIns } from '../pokerEvents.js';

// Maße der Pokerkarten (Seitenverhältnis der Bilder 360×504)
const PH = 0.33;
const PW = PH * (360 / 504);
const LIE = TABLE_TOP + 0.004;
const BOARD_R = 0.42; // Abstand der Board-Mitte von der Tischmitte, Richtung Betrachter
const BOARD_SCALE = 1.4;
const BOARD_PEEK_TILT = 1.0; // so weit stellen sich die Karten beim Drüberfahren auf
const BOARD_GAP = PW + 0.025;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOut = (t) => 1 - (1 - t) ** 3;

/** Punkt vor einem Sitz: radial = Abstand zur Tischmitte, lateral = seitlich (aus Sicht des Spielers nach rechts). */
function seatPoint(angle, radial, lateral = 0, y = TABLE_TOP) {
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  return new THREE.Vector3(s * radial - c * lateral, y, c * radial + s * lateral);
}

/**
 * Wann wurde die aktuelle Hand live ausgeteilt? (-Infinity, wenn man erst später dazukam)
 * Für Dealer-Animation und fliegende Karten.
 */
export function usePokerDealStart(handNo) {
  const last = useRef(null);
  const [start, setStart] = useState(-Infinity);
  useEffect(() => {
    if (handNo == null) return;
    if (last.current !== null && handNo !== last.current) setStart(performance.now());
    last.current = handNo;
  }, [handNo]);
  return start;
}

// ---------------------------------------------------------------------------
// Karte
// ---------------------------------------------------------------------------
let cardGeo = null;
function getCardGeo() {
  if (!cardGeo) cardGeo = new THREE.PlaneGeometry(PW, PH);
  return cardGeo;
}

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const tmpQ = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();
const tmpQ3 = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const HELD_FACE = new THREE.Quaternion().setFromAxisAngle(X_AXIS, Math.PI / 2);

/**
 * Karte auf dem Tisch. Fliegt ab flyAt (ms) aus der Dealer-Hand (from) an ihren Platz (to)
 * und dreht sich weich auf (faceUp). code = null zeigt nur die Rückseite.
 * tilt hebt die obere Kante an (zum Betrachter), held holt sie vor die Kamera.
 */
function PokerCard({
  code,
  to,
  yaw = 0,
  tilt = 0,
  scale = 1,
  from = null,
  flyAt = -Infinity,
  faceUp,
  dim = false,
  lift = 0,
  held = false,
  heldIndex = 0,
  peek = false,
  peekFace = true,
  peekYaw = null,
  peekTilt = 1.0,
  peekScale = null,
  peekLift = 0.03,
  onClick,
  onHover,
}) {
  const group = useRef();
  const flipper = useRef();
  const faceMesh = useRef();
  const backMesh = useRef();
  const flip = useRef(faceUp ? 0 : Math.PI);
  const hold = useRef(0);
  const peekAmt = useRef(0);
  const { camera } = useThree();
  const front = useMemo(
    () => new THREE.MeshStandardMaterial({ transparent: true, alphaTest: 0.05, roughness: 0.55 }),
    [],
  );
  const back = useMemo(
    () => new THREE.MeshStandardMaterial({ map: getPokerTexture(null), transparent: true, alphaTest: 0.05, roughness: 0.55 }),
    [],
  );
  useEffect(() => {
    front.map = code ? getPokerTexture(code) : getPokerTexture(null);
    front.emissiveMap = front.map;
    front.emissive.set('#ffffff');
    front.emissiveIntensity = 0;
    front.needsUpdate = true;
  }, [code, front]);
  useEffect(() => () => {
    front.dispose();
    back.dispose();
  }, [front, back]);

  useFrame((_, delta) => {
    const g = group.current;
    const now = performance.now();
    const t = clamp01((now - flyAt) / (DEAL_FLIGHT * 1000));
    g.visible = now >= flyAt;
    if (!g.visible) return;
    // Lage auf dem Tisch
    let spinIn = 0;
    if (from && t < 1) {
      const e = easeOut(t);
      tmpV.lerpVectors(from, to, e);
      tmpV.y += Math.sin(t * Math.PI) * 0.05;
      spinIn = (1 - e) * 1.6;
    } else tmpV.copy(to);
    // Drüberfahren: Karte stellt sich zum Betrachter auf
    peekAmt.current = THREE.MathUtils.damp(peekAmt.current, peek && t >= 1 ? 1 : 0, 10, delta);
    const p = peekAmt.current;
    const tl = tilt + (peekTilt - tilt) * p;
    const sc = scale + ((peekScale ?? scale) - scale) * p;
    tmpV.y += Math.sin(tl) * (PH * sc) / 2 + lift + peekLift * p;
    tmpQ.setFromAxisAngle(Y_AXIS, yaw + spinIn).multiply(tmpQ2.setFromAxisAngle(X_AXIS, tl));
    if (p > 0.001 && peekYaw != null) {
      tmpQ3.setFromAxisAngle(Y_AXIS, peekYaw).multiply(tmpQ2.setFromAxisAngle(X_AXIS, tl));
      tmpQ.slerp(tmpQ3, p);
    }
    // In der Hand: vor die Kamera, leicht aufgefächert
    hold.current = THREE.MathUtils.damp(hold.current, held && t >= 1 ? 1 : 0, 9, delta);
    const h = hold.current;
    if (h > 0.001) {
      tmpV2.set((heldIndex - 0.5) * 0.11, heldIndex === 0 ? 0.004 : 0, -0.465 + heldIndex * 0.012).applyQuaternion(camera.quaternion).add(camera.position);
      tmpV.lerp(tmpV2, h);
      // Fächer: um die Blickachse drehen (nach HELD_FACE zeigt lokal +y zum Betrachter)
      tmpQ2.copy(camera.quaternion).multiply(HELD_FACE).multiply(tmpQ3.setFromAxisAngle(Y_AXIS, (0.5 - heldIndex) * 0.16));
      tmpQ.slerp(tmpQ2, h);
      // Beim Hochnehmen kurz anheben (nicht durch den Tisch)
      tmpV.y += Math.sin(h * Math.PI) * 0.12;
    }
    g.position.copy(tmpV);
    g.quaternion.copy(tmpQ);
    // In der Hand (auch schon beim Hochheben): feste Reihenfolge, über allem anderen gezeichnet.
    // Sonst schneiden sich die beiden Karten unterwegs und flackern ineinander.
    const inHand = h > 0.01;
    if (front.depthTest === inHand) {
      front.depthTest = !inHand;
      back.depthTest = !inHand;
      const order = inHand ? 100 + heldIndex * 2 : 0;
      faceMesh.current.renderOrder = order + (inHand ? 1 : 0);
      backMesh.current.renderOrder = order;
    }
    g.scale.setScalar(sc * (1 - h) + h * 0.78);
    // in der Hand etwas aufhellen (sonst im Schatten des eigenen Kopfes)
    front.emissiveIntensity = h * 0.55;
    // Erst aufdecken, wenn die Karte liegt
    const wantUp = (faceUp || h > 0.5 || (peekFace && p > 0.35)) && t >= 1;
    flip.current = THREE.MathUtils.damp(flip.current, wantUp ? 0 : Math.PI, 7, delta);
    flipper.current.rotation.z = flip.current;
    if (h < 0.5) g.position.y += Math.sin(flip.current) * 0.09 * (1 - p * 0.7);
    const o = THREE.MathUtils.damp(front.opacity, dim && h < 0.5 && p < 0.5 ? 0.35 : 1, 6, delta);
    front.opacity = o;
    back.opacity = o;
  });

  const events = {};
  if (onClick) {
    events.onClick = (e) => {
      e.stopPropagation();
      onClick();
    };
  }
  if (onClick || onHover) {
    events.onPointerOver = (e) => {
      e.stopPropagation();
      fx.lookHold += 1;
      document.body.style.cursor = 'pointer';
      onHover?.(true);
    };
    events.onPointerOut = () => {
      fx.lookHold = Math.max(0, fx.lookHold - 1);
      document.body.style.cursor = '';
      onHover?.(false);
    };
  }

  return (
    <group ref={group} visible={false}>
      <group ref={flipper}>
        <mesh ref={faceMesh} rotation-x={-Math.PI / 2} geometry={getCardGeo()} material={front} castShadow {...events} />
        <mesh ref={backMesh} rotation-x={Math.PI / 2} position-y={-0.0015} geometry={getCardGeo()} material={back} {...events} />
      </group>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Chips
// ---------------------------------------------------------------------------
const CHIP_R = 0.03;
const CHIP_H = 0.0085;
const DENOMS = [
  { v: 1000, color: '#d9a23a' },
  { v: 500, color: '#6b2f8a' },
  { v: 100, color: '#151515' },
  { v: 25, color: '#2f7a3a' },
  { v: 5, color: '#b3261e' },
  { v: 1, color: '#e8e0cc' },
];

let chipGeo = null;
const chipMats = new Map();
function chipMaterials(color) {
  if (chipMats.has(color)) return chipMats.get(color);
  const edge = color === '#e8e0cc' ? '#2a4f9a' : '#f4efe4';
  // Seite: Streifen am Rand
  const side = document.createElement('canvas');
  side.width = 128;
  side.height = 8;
  let ctx = side.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 128, 8);
  ctx.fillStyle = edge;
  for (let i = 0; i < 8; i++) ctx.fillRect(i * 16 + 2, 0, 7, 8);
  // Oben: Ring mit Strichen
  const top = document.createElement('canvas');
  top.width = top.height = 64;
  ctx = top.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = edge;
  ctx.lineWidth = 6;
  ctx.setLineDash([7, 7]);
  ctx.beginPath();
  ctx.arc(32, 32, 27, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(32, 32, 17, 0, Math.PI * 2);
  ctx.stroke();
  const make = (canvas) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.45, metalness: 0.05 });
  };
  const mats = [make(side), make(top), make(top)];
  chipMats.set(color, mats);
  return mats;
}

/** Chips eines Betrags in Stapeln nach Wert (begrenzt, damit es übersichtlich bleibt). */
function chipColumns(amount) {
  const cols = [];
  let rest = Math.max(0, Math.floor(amount));
  for (const d of DENOMS) {
    let n = Math.floor(rest / d.v);
    // große Werte nur, wenn es genug davon gibt – sonst sieht ein All-in nach einem einzigen Chip aus
    if (n < 4 && d.v > 5) continue;
    rest -= n * d.v;
    while (n > 0 && cols.length < 6) {
      const h = Math.min(n, 10);
      cols.push({ color: d.color, n: h });
      n -= h;
    }
  }
  return cols;
}

const COL_OFFSETS = [
  [0, 0],
  [CHIP_R * 2.15, 0],
  [CHIP_R * 1.07, -CHIP_R * 1.9],
  [-CHIP_R * 1.07, -CHIP_R * 1.9],
  [-CHIP_R * 2.15, 0],
  [CHIP_R * 1.07, CHIP_R * 1.9],
];

function ChipStack({ amount, position, rotationY = 0 }) {
  if (!chipGeo) chipGeo = new THREE.CylinderGeometry(CHIP_R, CHIP_R, CHIP_H, 24);
  const cols = useMemo(() => chipColumns(amount), [amount]);
  if (!amount) return null;
  return (
    <group position={position} rotation-y={rotationY}>
      {cols.map((col, i) =>
        Array.from({ length: col.n }, (_, k) => (
          <mesh
            key={`${i}:${k}`}
            geometry={chipGeo}
            material={chipMaterials(col.color)}
            position={[COL_OFFSETS[i][0] + ((k * 7919) % 5) * 0.0006, CHIP_H * (k + 0.5), COL_OFFSETS[i][1]]}
            rotation-y={k * 1.3}
            castShadow
          />
        )),
      )}
    </group>
  );
}

/** All-in: Chips rutschen vom Stapel in die Mitte (gleichzeitig mit den Händen der Figur). */
function AllInPush({ id, from, to, rotationY }) {
  const group = useRef();
  const chip = useRef();
  const [amount, setAmount] = useState(0);
  const seen = useRef(null);
  useFrame(() => {
    const ai = allIns.get(id);
    if (ai && seen.current !== ai.at) {
      seen.current = ai.at;
      setAmount(ai.amount);
    }
    const t = ai ? (performance.now() - ai.at) / 1000 : Infinity;
    const g = group.current;
    g.visible = t < 1.05;
    if (g.visible) {
      const k = THREE.MathUtils.smoothstep(t, 0.35, 1.0);
      g.position.lerpVectors(from, to, k);
    }
    // Der eine liegen gebliebene Chip
    const c = chip.current;
    c.visible = !!ai?.flick && t < 1.85;
    if (c.visible) {
      const k = clamp01((t - 1.55) / 0.28);
      c.position.lerpVectors(from, to, easeOut(k));
      c.position.y = TABLE_TOP + CHIP_H / 2 + Math.sin(k * Math.PI) * 0.03;
      c.rotation.y = k * 14;
    }
  });
  if (!chipGeo) chipGeo = new THREE.CylinderGeometry(CHIP_R, CHIP_R, CHIP_H, 24);
  return (
    <>
      <group ref={group} visible={false}>
        <ChipStack amount={amount} position={[0, 0, 0]} rotationY={rotationY} />
      </group>
      <mesh ref={chip} visible={false} geometry={chipGeo} material={chipMaterials('#b3261e')} castShadow />
    </>
  );
}

/** Einsatz vor dem Spieler; während eines All-in-Schubs erst nach der Animation sichtbar. */
function BetStack({ id, amount, position, rotationY }) {
  const group = useRef();
  useFrame(() => {
    const ai = allIns.get(id);
    group.current.visible = !ai || performance.now() - ai.at > 1000;
  });
  return (
    <group ref={group}>
      <ChipStack amount={amount} position={position} rotationY={rotationY} />
    </group>
  );
}

/** Chips, die vom Pot zum Gewinner rutschen. */
function FlyingChips({ amount, from, to, start }) {
  const group = useRef();
  useFrame(() => {
    const t = clamp01((performance.now() - start) / 900);
    group.current.visible = t > 0 && t < 1;
    group.current.position.lerpVectors(from, to, easeOut(t));
    group.current.position.y += Math.sin(t * Math.PI) * 0.12;
  });
  return (
    <group ref={group} visible={false}>
      <ChipStack amount={amount} position={[0, 0, 0]} />
    </group>
  );
}

// ---------------------------------------------------------------------------
// Dealer-Button und Zug-Anzeige
// ---------------------------------------------------------------------------
let buttonMat = null;
function getButtonMat() {
  if (buttonMat) return buttonMat;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f6f2e8';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#1d2872';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(64, 64, 52, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#1d2872';
  ctx.font = 'bold 72px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('D', 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const side = new THREE.MeshStandardMaterial({ color: '#e8e2d2', roughness: 0.4 });
  const top = new THREE.MeshStandardMaterial({ map: t, roughness: 0.4 });
  buttonMat = [side, top, side];
  return buttonMat;
}

function DealerButton({ target }) {
  const ref = useRef();
  useFrame((_, delta) => {
    if (!target) return;
    const p = ref.current.position;
    if (p.lengthSq() === 0) p.copy(target);
    p.x = THREE.MathUtils.damp(p.x, target.x, 5, delta);
    p.z = THREE.MathUtils.damp(p.z, target.z, 5, delta);
    p.y = TABLE_TOP + 0.006;
  });
  if (!target) return null;
  return (
    <mesh ref={ref} material={getButtonMat()} castShadow>
      <cylinderGeometry args={[0.045, 0.045, 0.012, 32]} />
    </mesh>
  );
}

function TurnRing({ target, deadline, total }) {
  const ring = useRef();
  const mat = useRef();
  useFrame(() => {
    const r = ring.current;
    r.visible = !!target;
    if (!target) return;
    r.position.set(target.x, TABLE_TOP + 0.003, target.z);
    const left = deadline ? clamp01((deadline - performance.now()) / total) : 1;
    const pulse = 0.55 + 0.45 * Math.sin(performance.now() / (left < 0.25 ? 90 : 220));
    mat.current.opacity = 0.35 + 0.4 * pulse;
    mat.current.color.set(left < 0.25 ? '#ff5a3a' : '#ffd36b');
  });
  return (
    <mesh ref={ring} rotation-x={-Math.PI / 2} visible={false}>
      <ringGeometry args={[0.2, 0.235, 48]} />
      <meshBasicMaterial ref={mat} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

// ---------------------------------------------------------------------------
// Tisch
// ---------------------------------------------------------------------------
const REVEAL_DELAY = 600; // ms nach Ende der Hand, bevor der Pot verteilt wird

export default function PokerTable({ poker, hole, playerId, angleOf, dealStart, held = false, onToggleHold }) {
  // Worüber die Maus gerade ist: 'board', 'mine' oder die ID eines aufgedeckten Mitspielers
  const [hoverKey, setHoverKey] = useState(null);
  const hoverTimer = useRef(null);
  const hoverFor = (key) => (on) => {
    clearTimeout(hoverTimer.current);
    if (on) setHoverKey(key);
    // kurze Verzögerung, damit die Karte beim Aufstellen nicht flackert
    else hoverTimer.current = setTimeout(() => setHoverKey((k) => (k === key ? null : k)), 140);
  };
  useEffect(() => () => clearTimeout(hoverTimer.current), []);
  useEffect(() => preloadPokerCards(), []);
  const hand = poker?.hand ?? null;
  const result = poker?.result && poker.result.handNo === poker.handNo ? poker.result : null;
  const seats = hand?.seats ?? [];
  const n = seats.length;
  const live = Number.isFinite(dealStart);

  // Zeitpunkt, ab dem die Board-Karten nacheinander erscheinen (gestaffelt, falls mehrere auf einmal kommen)
  const boardTimes = useRef({ handNo: null, times: [] });
  const board = hand?.board ?? [];
  const bt = boardTimes.current;
  if (bt.handNo !== poker?.handNo) {
    bt.handNo = poker?.handNo;
    bt.times = board.map(() => -Infinity);
  }
  if (board.length > bt.times.length) {
    const now = performance.now();
    const lastDeal = live ? dealStart + cardLandTime(n * 2) * 1000 : -Infinity;
    let at = Math.max(now, lastDeal, (bt.times.at(-1) ?? -Infinity) + 350);
    for (let i = bt.times.length; i < board.length; i++) {
      bt.times.push(at);
      // Flop: drei Karten kurz nacheinander; Turn/River danach mit Pause
      at += i < 2 ? 180 : 900;
    }
  }

  // Geräusche fürs Austeilen der Handkarten
  useEffect(() => {
    if (!live || n === 0) return undefined;
    const timers = Array.from({ length: n * 2 }, (_, i) => {
      const wait = dealStart + (cardLandTime(i) - DEAL_FLIGHT) * 1000 - performance.now();
      return wait > -50 ? setTimeout(() => sfx.card(), Math.max(0, wait)) : null;
    });
    return () => timers.forEach((t) => t && clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealStart]);
  // … und fürs Aufdecken des Boards
  const boardLen = board.length;
  useEffect(() => {
    const timers = bt.times.map((t) => {
      const wait = t - performance.now();
      return wait > -20 ? setTimeout(() => sfx.flip(), wait + DEAL_FLIGHT * 1000) : null;
    });
    return () => timers.forEach((t) => t && clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardLen, poker?.handNo]);

  // Ende der Hand: wann zuerst gesehen (für die Chips-Animation)
  const resultSeen = useRef({ handNo: null, at: 0 });
  if (result && resultSeen.current.handNo !== result.handNo) {
    const lastBoard = bt.times.at(-1) ?? -Infinity;
    resultSeen.current = { handNo: result.handNo, at: Math.max(performance.now(), lastBoard + 900) + REVEAL_DELAY };
  }
  const [, force] = useState(0);
  const payAt = result ? resultSeen.current.at : 0;
  useEffect(() => {
    if (!result) return undefined;
    const wait = payAt + 1000 - performance.now();
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => force((x) => x + 1), wait);
    const clink = setTimeout(() => sfx.clink(), Math.max(0, payAt + 700 - performance.now()));
    return () => {
      clearTimeout(timer);
      clearTimeout(clink);
    };
  }, [result, payAt]);
  const paid = result && performance.now() >= payAt + 1000;

  const dealerHand = useMemo(() => new Map(), []);
  const fromFor = (angle) => {
    if (!dealerHand.has(angle)) dealerHand.set(angle, new THREE.Vector3(...handPosition(dealYaw(angle))));
    return dealerHand.get(angle);
  };
  const boardFrom = useMemo(() => new THREE.Vector3(0.19, TABLE_TOP + 0.12, -0.55), []);

  const deadlineRef = useRef({ key: null, at: 0 });
  if (!hand) return null;

  const winners = new Set(result ? result.pots.flatMap((p) => p.winners) : []);
  const reveal = result?.reveal ?? {};
  const stackPos = (angle) => seatPoint(angle, 1.93, 0.33);
  const betPos = (angle) => seatPoint(angle, 1.22, 0.05);
  // Das Board zeigt bei jedem zu ihm selbst (jeder sieht seine eigene Szene) und ist leicht aufgestellt
  const myAngle = angleOf.get(playerId) ?? 0;
  const boardAt = (i) => seatPoint(myAngle, BOARD_R, (i - 2) * BOARD_GAP * BOARD_SCALE, LIE);
  const potPos = seatPoint(myAngle, BOARD_R + 0.05, 2.6 * BOARD_GAP * BOARD_SCALE);
  const toActSeat = hand.toActId ? seats.find((s) => s.id === hand.toActId) : null;
  const toActAngle = toActSeat ? angleOf.get(toActSeat.id) : undefined;
  const turnKey = `${poker.handNo}:${hand.toActId}:${hand.pot}:${hand.street}:${hand.turnMs == null}`;
  if (deadlineRef.current.key !== turnKey) deadlineRef.current = { key: turnKey, at: hand.turnMs != null ? performance.now() + hand.turnMs : 0 };
  const sumBets = seats.reduce((s, x) => s + x.bet, 0);
  const potShown = result ? (paid ? 0 : hand.pot) : hand.pot - sumBets;

  return (
    <group>
      {/* Board */}
      {board.map((code, i) => (
        <PokerCard
          key={`${poker.handNo}:b${i}`}
          code={code}
          to={boardAt(i)}
          yaw={myAngle}
          scale={BOARD_SCALE}
          peek={hoverKey === 'board'}
          peekYaw={myAngle}
          peekTilt={BOARD_PEEK_TILT}
          peekScale={BOARD_SCALE * 1.2}
          onHover={hoverFor('board')}
          from={boardFrom}
          flyAt={bt.times[i] ?? -Infinity}
          faceUp
          dim={!!result && paid && result.showdown && !isInWinningHand(result, code)}
          lift={result && paid && result.showdown && isInWinningHand(result, code) ? 0.012 : 0}
        />
      ))}

      {/* Pot */}
      <ChipStack amount={potShown} position={potPos} />
      {potShown > 0 && (
        <Html position={[potPos.x, potPos.y + 0.12, potPos.z]} center zIndexRange={[5, 0]}>
          <div className="pot-label">Pot {fmt(potShown)}</div>
        </Html>
      )}
      {result &&
        !paid &&
        Object.entries(result.won)
          .filter(([, amount]) => amount > 0)
          .map(([id, amount]) => {
            const angle = angleOf.get(id);
            if (angle == null) return null;
            return (
              <FlyingChips
                key={`${result.handNo}:${id}`}
                amount={amount}
                from={potPos}
                to={stackPos(angle)}
                start={payAt}
              />
            );
          })}

      {/* Plätze */}
      {seats.map((seat, k) => {
        const angle = angleOf.get(seat.id);
        if (angle == null) return null;
        const mine = seat.id === playerId;
        const shown = reveal[seat.id] ?? (mine && hole?.handNo === poker.handNo ? hole.cards : null);
        // Eigene Karten liegen verdeckt, bis man drüberfährt oder sie in die Hand nimmt
        const revealed = !!reveal[seat.id];
        const faceUp = revealed;
        const canPeek = revealed || (mine && !!shown && !seat.folded);
        const peekKey = mine ? 'mine' : seat.id;
        const won = winners.has(seat.id) && paid;
        const stackAmount = result && !paid ? seat.chips - (result.won[seat.id] ?? 0) : seat.chips;
        const canHold = mine && !!shown && !seat.folded && !result;
        return (
          <group key={`${poker.handNo}:${seat.id}`}>
            {[0, 1].map((c) => {
              const spot = seatPoint(angle, CARD_SPOT_RADIUS - (seat.folded ? 0.25 : 0), (c - 0.5) * (PW * 0.72), LIE + c * 0.0012);
              return (
                <PokerCard
                  key={c}
                  code={shown?.[c] ?? null}
                  to={spot}
                  yaw={angle + (c - 0.5) * 0.12}
                  held={held && canHold}
                  heldIndex={c}
                  peek={canPeek && hoverKey === peekKey && !(held && canHold)}
                  peekYaw={myAngle + (c - 0.5) * 0.1}
                  peekTilt={mine ? 1.0 : 1.05}
                  peekScale={mine ? 1.25 : 1.8}
                  peekLift={mine ? 0.03 : 0.06}
                  onHover={canPeek ? hoverFor(peekKey) : undefined}
                  onClick={canHold ? onToggleHold : undefined}
                  from={live ? fromFor(angle) : null}
                  flyAt={live ? dealStart + (cardLandTime(k + c * n) - DEAL_FLIGHT) * 1000 : -Infinity}
                  faceUp={faceUp}
                  dim={seat.folded}
                  lift={won ? 0.01 : 0}
                />
              );
            })}
            {revealed && !mine && result?.hands?.[seat.id]?.name && (
              <Html position={seatPoint(angle, CARD_SPOT_RADIUS - 0.05, 0, LIE + 0.16)} center zIndexRange={[6, 0]}>
                <div className={`showdown-label${winners.has(seat.id) ? ' win' : ''}`}>{result.hands[seat.id].name}</div>
              </Html>
            )}
            <ChipStack amount={stackAmount} position={stackPos(angle)} rotationY={angle} />
            <AllInPush id={seat.id} from={stackPos(angle)} to={betPos(angle)} rotationY={angle} />
            <BetStack id={seat.id} amount={result ? 0 : seat.bet} position={betPos(angle)} rotationY={angle} />
          </group>
        );
      })}

      <DealerButton target={hand.dealerId && angleOf.has(hand.dealerId) ? seatPoint(angleOf.get(hand.dealerId), 1.75, -0.3) : null} />
      <TurnRing
        target={toActAngle != null ? seatPoint(toActAngle, CARD_SPOT_RADIUS) : null}
        deadline={deadlineRef.current.at}
        total={30000}
      />
    </group>
  );
}

function isInWinningHand(result, code) {
  const winnerIds = new Set(result.pots.flatMap((p) => p.winners));
  for (const id of winnerIds) if (result.hands?.[id]?.cards?.includes(code)) return true;
  return false;
}
