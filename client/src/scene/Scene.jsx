import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { SEAT_RADIUS, cardLandTime, polar, seatAngles } from '../layout.js';
import Table from './Table.jsx';
import Dealer from './Dealer.jsx';
import BoosterPack from './BoosterPack.jsx';
import Seat from './Seat.jsx';
import DealtCard from './DealtCard.jsx';
import CameraRig from './CameraRig.jsx';
import Room from './Room.jsx';
import Wheel from './Wheel.jsx';
import BarGuest from './BarGuest.jsx';
import PokerTable, { usePokerDealStart } from './PokerTable.jsx';
import Bartender from './Bartender.jsx';
import Bouncer, { BOUNCER } from './Bouncer.jsx';
import { VOTE_SUSPENSE_MS } from '../fx.js';

/** Impostor richtig rausgewählt: Türsteher-Gag (start = performance.now() des Wand-Durchbruchs). */
function useBouncerGag(room, angleOf) {
  const result = room?.settings.mode === 'cards' ? room?.vote?.result : null;
  const key = result?.impostor ? `${room.vote.round}:${result.accusedId}` : null;
  const startRef = useRef({ key: null, start: 0 });
  if (key && startRef.current.key !== key) {
    startRef.current = { key, start: performance.now() - result.age + VOTE_SUSPENSE_MS };
  }
  const start = key ? startRef.current.start : 0;
  const [, rerender] = useState(0);
  useEffect(() => {
    if (!key) return undefined;
    const left = start + BOUNCER.end * 1000 - performance.now();
    if (left <= 0) return undefined;
    const timer = setTimeout(() => rerender((x) => x + 1), left + 50);
    return () => clearTimeout(timer);
  }, [key, start]);
  if (!key || performance.now() > start + BOUNCER.end * 1000) return null;
  const angle = angleOf.get(result.accusedId);
  if (angle == null) return null;
  return { start, id: result.accusedId, angle };
}
import { fx, untilFromMs } from '../fx.js';

/**
 * Raumlicht: wird beim Spotlight fast ganz gedimmt, beim Blitz kurz grell.
 * Alle Lichter existieren immer (nur die Stärke ändert sich), damit three.js nichts neu kompiliert.
 */
function Lighting({ spotAngle }) {
  const ambient = useRef();
  const hemi = useRef();
  const red = useRef();
  const spot = useRef();
  const cone = useRef();
  const target = useMemo(() => new THREE.Object3D(), []);
  useFrame((_, delta) => {
    const now = performance.now();
    fx.light = THREE.MathUtils.damp(fx.light, spotAngle == null ? 1 : 0.08, 4, delta);
    const flash = now < fx.flashUntil ? 1 : 0;
    ambient.current.intensity = 0.85 * fx.light + flash * 3;
    hemi.current.intensity = 0.55 * fx.light;
    red.current.intensity = 0.8 * fx.light;
    // Spot von der Decke auf eine Person
    if (spotAngle != null) {
      const [x, , z] = polar(spotAngle, SEAT_RADIUS);
      spot.current.position.set(x * 0.92, 4.0, z * 0.92);
      target.position.set(x, 1.0, z);
      cone.current.position.set(x * 0.96, 2.0, z * 0.96);
    }
    spot.current.intensity = THREE.MathUtils.damp(spot.current.intensity, spotAngle == null ? 0 : 16, 5, delta);
    // sichtbarer Lichtkegel
    const coneOpacity = Math.min(0.09, spot.current.intensity / 160);
    cone.current.material.opacity = coneOpacity;
    cone.current.visible = coneOpacity > 0.002;
  });
  return (
    <>
      <ambientLight ref={ambient} intensity={0.85} color="#8a90b8" />
      <hemisphereLight ref={hemi} args={['#9aa4ff', '#3a2416', 0.55]} />
      <pointLight ref={red} position={[0, 2.4, -3]} color="#ff5533" intensity={0.8} decay={0} distance={8} />
      <primitive object={target} />
      <spotLight
        ref={spot}
        target={target}
        angle={0.32}
        penumbra={0.5}
        decay={0}
        intensity={0}
        color="#fff4dc"
      />
      <mesh ref={cone} visible={false} renderOrder={4}>
        <cylinderGeometry args={[0.08, 0.75, 4.0, 32, 1, true]} />
        <meshBasicMaterial
          color="#fff2d0"
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
          fog={false}
        />
      </mesh>
    </>
  );
}

// Rote Glut aus einem Höllenloch: immer vorhanden (sonst kompiliert three.js beim Kick alle Shader neu)
function HellLight() {
  const light = useRef();
  useFrame(() => {
    const h = fx.hell;
    light.current.position.set(h.x, 0.35, h.z);
    light.current.intensity = h.strength * 6;
    h.strength *= 0.9; // verlischt, wenn kein Loch mehr nachliefert
  });
  return <pointLight ref={light} color="#ff4a14" intensity={0} distance={4.5} decay={1.6} />;
}

function Lamp() {
  const light = useRef();
  useFrame(() => {
    light.current.intensity = 3.3 * fx.light;
  });
  return (
    <group position={[0, 3.1, 0]}>
      <mesh>
        <coneGeometry args={[0.45, 0.3, 24, 1, true]} />
        <meshStandardMaterial color="#1a1a1a" metalness={0.6} roughness={0.4} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, -0.08, 0]}>
        <sphereGeometry args={[0.09, 16, 16]} />
        <meshBasicMaterial color="#ffd9a0" toneMapped={false} />
      </mesh>
      <mesh position={[0, 1.5, 0]}>
        <cylinderGeometry args={[0.008, 0.008, 3]} />
        <meshBasicMaterial color="#111" />
      </mesh>
      <spotLight
        ref={light}
        position={[0, -0.1, 0]}
        angle={0.85}
        penumbra={0.6}
        decay={0}
        intensity={3.3}
        color="#ffd7a0"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0005}
      />
    </group>
  );
}

export default function Scene({
  room,
  playerId,
  card,
  held,
  flipRequest,
  onFlipped,
  dealStart,
  onCardClick,
  onLook,
  onSecret,
  fallStart = null,
  pokerHole = null,
  onPokerToggle,
}) {
  const wheelMode = room?.settings.mode === 'wheel';
  const pokerMode = room?.settings.mode === 'poker';
  const poker = pokerMode ? room.poker : null;
  const pokerDealStart = usePokerDealStart(poker?.handNo);
  const players = room?.players ?? [];
  const angles = seatAngles(players.length);
  const angleOf = new Map(players.map((p, i) => [p.id, angles[i]]));
  fx.seatAngles = angleOf; // für räumlichen Klang und Gesten
  const myAngle = room ? angleOf.get(playerId) : undefined;
  const me = players.find((p) => p.id === playerId);
  const spotAngle = room?.spotlight ? angleOf.get(room.spotlight) ?? null : null;
  const drunkUntil = useMemo(() => untilFromMs(me?.drunkMs ?? 0), [me?.drunkMs]);
  // Für den Dealer: wann ist zuletzt etwas passiert? (sonst schaut er auf die Uhr)
  const activityKey = `${room?.round}:${room?.settings.mode}:${room?.wheel.spin?.at}:${players.length}:${room?.poker?.handNo}:${room?.poker?.hand?.pot}`;
  const dealt =
    room?.phase === 'dealt' && room.settings.mode === 'cards'
      ? room.dealOrder.map((id, index) => ({ id, index, angle: angleOf.get(id) })).filter((d) => d.angle != null)
      : [];

  // Kurz bevor die eigene Karte landet: Blick dorthin und leicht heranzoomen (nur bei live gesehenem Austeilen)
  // Poker: Dealer wischt jedem Spieler zwei Karten zu (zwei Runden)
  const pokerTargets = useMemo(() => {
    const seats = poker?.hand?.seats ?? [];
    const a = seats.map((s) => angleOf.get(s.id)).filter((x) => x != null);
    return [...a, ...a];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poker?.handNo, players.length]);
  const myDeal = dealt.find((d) => d.id === playerId);
  const focus =
    myDeal && Number.isFinite(dealStart)
      ? {
          start: dealStart + (cardLandTime(myDeal.index) - 0.45) * 1000,
          end: dealStart + (cardLandTime(myDeal.index) + 1.6) * 1000,
        }
      : null;

  const bouncer = useBouncerGag(room, angleOf);

  return (
    <div className="scene">
      <Canvas shadows gl={{ stencil: true }} dpr={[1, 2]} camera={{ fov: 55, near: 0.05, far: 60, position: [0, 3.4, 6] }}>
        <color attach="background" args={['#07060a']} />
        <fog attach="fog" args={['#07060a', 9, 22]} />
        <Lighting spotAngle={spotAngle} />
        <Lamp />
        <BarGuest />
        <Bartender players={players} angleOf={angleOf} selfService={room?.settings.selfService !== false} />
        <HellLight />

        <Room onSecret={onSecret} />

        <Table spots={angles} />
        <Dealer
          targets={pokerMode ? pokerTargets : dealt.map((d) => d.angle)}
          dealStart={pokerMode ? pokerDealStart : dealStart}
          hue={room?.phase === 'dealt' || pokerMode ? room.hue ?? 0 : 0}
          spin={wheelMode ? room.wheel.spin : null}
          activityKey={activityKey}
        />
        <BoosterPack
          phase={wheelMode ? 'lobby' : room?.phase === 'poker' ? 'dealt' : room?.phase}
          packRound={room?.packRound ?? 0}
          round={pokerMode ? poker?.handNo : room?.round}
          isHost={room?.hostId === playerId}
          color={room?.settings.packColor ?? 'blue'}
          deckName={room?.decks?.find((d) => d.id === room.settings.deck)?.name ?? ''}
          hue={room?.hue ?? 0}
          kind={pokerMode ? 'poker' : 'impostor'}
        />
        <Wheel active={!!wheelMode} entries={room?.wheel.entries ?? []} spin={wheelMode ? room.wheel.spin : null} />

        {pokerMode && (
          <PokerTable
            poker={poker}
            hole={pokerHole}
            playerId={playerId}
            angleOf={angleOf}
            dealStart={pokerDealStart}
            held={held}
            onToggleHold={onPokerToggle}
          />
        )}
        {bouncer && <Bouncer key={bouncer.start} start={bouncer.start} victimId={bouncer.id} angle={bouncer.angle} />}
        {players.map((p) => (
          <Seat
            key={p.id}
            player={p}
            angle={angleOf.get(p.id)}
            isHost={p.id === room.hostId}
            isMe={p.id === playerId}
            selfHolding={held}
            roomCode={room.code}
          />
        ))}

        {dealt.map((d) => (
          <DealtCard
            key={`${room.round}:${d.id}`}
            ownerId={d.id}
            index={d.index}
            angle={d.angle}
            mine={d.id === playerId}
            card={d.id === playerId ? card : null}
            hue={room.hue ?? 0}
            held={held}
            flipRequest={flipRequest}
            onFlipped={onFlipped}
            dealStart={dealStart}
            onClick={onCardClick}
          />
        ))}
        <CameraRig
          seatAngle={myAngle}
          onLook={onLook}
          lookEnabled={!held && fallStart == null}
          holding={held}
          focus={focus}
          fallStart={fallStart}
          sizeScale={me?.size === 'small' ? 0.62 : me?.size === 'big' ? 1.55 : 1}
          drunkUntil={drunkUntil}
          drunkLevel={me?.drunkLevel ?? 0}
        />
      </Canvas>
    </div>
  );
}
