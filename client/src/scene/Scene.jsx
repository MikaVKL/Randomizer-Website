import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { cardLandTime, seatAngles } from '../layout.js';
import Table from './Table.jsx';
import Dealer from './Dealer.jsx';
import Seat from './Seat.jsx';
import DealtCard from './DealtCard.jsx';
import CameraRig from './CameraRig.jsx';
import Room from './Room.jsx';
import Wheel from './Wheel.jsx';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { fx } from '../fx.js';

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
}) {
  const wheelMode = room?.settings.mode === 'wheel';
  const players = room?.players ?? [];
  const angles = seatAngles(players.length);
  const angleOf = new Map(players.map((p, i) => [p.id, angles[i]]));
  const myAngle = room ? angleOf.get(playerId) : undefined;

  const dealt =
    room?.phase === 'dealt' && !wheelMode
      ? room.dealOrder.map((id, index) => ({ id, index, angle: angleOf.get(id) })).filter((d) => d.angle != null)
      : [];

  // Kurz bevor die eigene Karte landet: Blick dorthin und leicht heranzoomen (nur bei live gesehenem Austeilen)
  const myDeal = dealt.find((d) => d.id === playerId);
  const focus =
    myDeal && Number.isFinite(dealStart)
      ? {
          start: dealStart + (cardLandTime(myDeal.index) - 0.45) * 1000,
          end: dealStart + (cardLandTime(myDeal.index) + 1.6) * 1000,
        }
      : null;

  return (
    <div className="scene">
      <Canvas shadows gl={{ stencil: true }} dpr={[1, 2]} camera={{ fov: 55, near: 0.05, far: 60, position: [0, 3.4, 6] }}>
        <color attach="background" args={['#07060a']} />
        <fog attach="fog" args={['#07060a', 9, 22]} />
        <ambientLight intensity={0.85} color="#8a90b8" />
        <hemisphereLight args={['#9aa4ff', '#3a2416', 0.55]} />
        <pointLight position={[0, 2.4, -3]} color="#ff5533" intensity={0.8} decay={0} distance={8} />
        <Lamp />
        <HellLight />

        <Room onSecret={onSecret} />

        <Table spots={angles} />
        <Dealer
          targets={dealt.map((d) => d.angle)}
          dealStart={dealStart}
          hue={room?.phase === 'dealt' ? room.hue ?? 0 : 0}
          spin={wheelMode ? room.wheel.spin : null}
        />
        <Wheel active={!!wheelMode} entries={room?.wheel.entries ?? []} spin={wheelMode ? room.wheel.spin : null} />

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
        />
      </Canvas>
    </div>
  );
}
