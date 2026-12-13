import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { LOOK_BASE_PITCH, SEAT_RADIUS, hueFromString, polar } from '../layout.js';
import { looks } from '../looks.js';

const HEAD_Y = 1.52;

/**
 * Spieler als schlichte Silhouette. Kopf und Oberkörper folgen der Blickrichtung,
 * die der Spieler sendet (weich interpoliert, damit es trotz ~10 Updates/s flüssig wirkt).
 */
export default function Seat({ player, angle, isHost, isMe }) {
  const [x, , z] = polar(angle, SEAT_RADIUS);
  const color = `hsl(${hueFromString(player.name)}, 35%, ${player.connected ? 38 : 18}%)`;
  const opacity = player.connected ? 1 : 0.4;
  const head = useRef();
  const body = useRef();

  useFrame((_, delta) => {
    if (isMe || !head.current) return;
    const look = looks.get(player.id);
    const yaw = look && player.connected ? look.yaw : 0;
    const pitch = look && player.connected ? LOOK_BASE_PITCH + look.pitch : LOOK_BASE_PITCH;
    // Kamera-Pitch nach oben = positiv; Kopf nach vorn neigen = positive X-Drehung
    head.current.rotation.y = THREE.MathUtils.damp(head.current.rotation.y, yaw * 0.75, 8, delta);
    head.current.rotation.x = THREE.MathUtils.damp(head.current.rotation.x, -pitch * 0.8, 8, delta);
    body.current.rotation.y = THREE.MathUtils.damp(body.current.rotation.y, yaw * 0.3, 6, delta);
  });

  return (
    <group position={[x, 0, z]} rotation={[0, angle + Math.PI, 0]}>
      {/* Hocker */}
      <mesh position={[0, 0.62, 0]} castShadow>
        <cylinderGeometry args={[0.22, 0.22, 0.06, 20]} />
        <meshStandardMaterial color="#3b2418" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.3, 0]}>
        <cylinderGeometry args={[0.04, 0.06, 0.6, 10]} />
        <meshStandardMaterial color="#1b1410" metalness={0.5} roughness={0.5} />
      </mesh>

      {/* In der Ego-Perspektive sieht man sich selbst nicht. */}
      <group visible={!isMe}>
        <group ref={body}>
          <mesh position={[0, 1.0, 0]} castShadow>
            <cylinderGeometry args={[0.17, 0.24, 0.7, 16]} />
            <meshStandardMaterial color={color} roughness={0.85} transparent opacity={opacity} />
          </mesh>
        </group>
        <group ref={head} position={[0, HEAD_Y, 0]}>
          <mesh castShadow>
            <sphereGeometry args={[0.17, 20, 20]} />
            <meshStandardMaterial color={color} roughness={0.85} transparent opacity={opacity} />
          </mesh>
          {player.connected &&
            [-0.06, 0.06].map((ex) => (
              <mesh key={ex} position={[ex, 0.03, 0.15]}>
                <sphereGeometry args={[0.022, 10, 10]} />
                <meshBasicMaterial color="#fff2d0" toneMapped={false} />
              </mesh>
            ))}
        </group>
        {!isMe && (
          <Html position={[0, 1.88, 0]} center zIndexRange={[10, 0]}>
            <div className={`nameplate ${player.connected ? '' : 'offline'}`}>
              {isHost && '👑 '}
              {player.name}
            </div>
          </Html>
        )}
      </group>
    </group>
  );
}
