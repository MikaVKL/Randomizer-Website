import { useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Sparkles } from '@react-three/drei';
import * as THREE from 'three';
import { polar, seatAngles } from '../layout.js';
import Table from './Table.jsx';
import Dealer from './Dealer.jsx';
import Seat from './Seat.jsx';
import DealtCard from './DealtCard.jsx';

const LOOK_AT_SEATED = new THREE.Vector3(0, 0.9, 0.4);
const LOOK_AT_ORBIT = new THREE.Vector3(0, 1.0, -0.2);

function CameraRig({ seatAngle }) {
  const look = useRef(new THREE.Vector3(0, 1, 0));
  const goal = useRef(new THREE.Vector3());

  useFrame(({ camera, size, clock }, delta) => {
    const portrait = size.width < size.height;
    const fov = portrait ? 70 : 55;
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    let lookTarget;
    if (seatAngle != null) {
      goal.current.set(...polar(seatAngle, portrait ? 5.4 : 5.0, portrait ? 3.6 : 3.2));
      lookTarget = LOOK_AT_SEATED;
    } else {
      const t = clock.elapsedTime * 0.07;
      goal.current.set(Math.sin(t) * 6, 3.4, Math.cos(t) * 6);
      lookTarget = LOOK_AT_ORBIT;
    }
    const k = 1 - Math.exp(-2.5 * delta);
    camera.position.lerp(goal.current, k);
    look.current.lerp(lookTarget, k);
    camera.lookAt(look.current);
  });
  return null;
}

function Lamp() {
  const light = useRef();
  useFrame(({ clock }) => {
    // leichtes Flackern
    const t = clock.elapsedTime;
    const flicker = Math.sin(t * 23) * Math.sin(t * 7.3) > 0.97 ? 0.6 : 1;
    light.current.intensity = 2.4 * flicker;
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
        color="#ffd7a0"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0005}
      />
    </group>
  );
}

export default function Scene({ room, playerId, card, peeking, dealStart, onCardClick }) {
  const players = room?.players ?? [];
  const angles = seatAngles(players.length);
  const angleOf = new Map(players.map((p, i) => [p.id, angles[i]]));
  const myAngle = room ? angleOf.get(playerId) : undefined;

  const dealt =
    room?.phase === 'dealt'
      ? room.dealOrder.map((id, index) => ({ id, index, angle: angleOf.get(id) })).filter((d) => d.angle != null)
      : [];

  return (
    <div className="scene">
      <Canvas shadows dpr={[1, 2]} camera={{ fov: 55, near: 0.05, far: 60, position: [0, 3.4, 6] }}>
        <color attach="background" args={['#07060a']} />
        <fog attach="fog" args={['#07060a', 6, 17]} />
        <ambientLight intensity={0.5} color="#8088a8" />
        <pointLight position={[0, 2.4, -3]} color="#ff5533" intensity={0.8} decay={0} distance={8} />
        <Lamp />

        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[40, 40]} />
          <meshStandardMaterial color="#1c130d" roughness={0.95} />
        </mesh>

        <Table />
        <Dealer targets={dealt.map((d) => d.angle)} dealStart={dealStart} />

        {players.map((p) => (
          <Seat
            key={p.id}
            player={p}
            angle={angleOf.get(p.id)}
            isHost={p.id === room.hostId}
            isMe={p.id === playerId}
          />
        ))}

        {dealt.map((d) => (
          <DealtCard
            key={`${room.round}:${d.id}`}
            index={d.index}
            angle={d.angle}
            mine={d.id === playerId}
            card={d.id === playerId ? card : null}
            peeking={peeking}
            dealStart={dealStart}
            onClick={onCardClick}
          />
        ))}

        <Sparkles count={70} scale={[9, 3.5, 9]} position={[0, 2, 0]} size={1.6} speed={0.15} opacity={0.35} color="#ffcf8a" />
        <CameraRig seatAngle={myAngle} />
      </Canvas>
    </div>
  );
}
