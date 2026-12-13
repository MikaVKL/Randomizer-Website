import { Html } from '@react-three/drei';
import { SEAT_RADIUS, hueFromString, polar } from '../layout.js';

/** Spieler als schlichte Silhouette; Mitspieler bekommen ein Namensschild. */
export default function Seat({ player, angle, isHost, isMe }) {
  const [x, , z] = polar(angle, SEAT_RADIUS);
  const color = `hsl(${hueFromString(player.name)}, 35%, ${player.connected ? 38 : 18}%)`;
  const opacity = player.connected ? 1 : 0.4;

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
          <mesh position={[0, 1.0, 0]} castShadow>
            <cylinderGeometry args={[0.17, 0.24, 0.7, 16]} />
            <meshStandardMaterial color={color} roughness={0.85} transparent opacity={opacity} />
          </mesh>
          <mesh position={[0, 1.52, 0]} castShadow>
            <sphereGeometry args={[0.17, 20, 20]} />
            <meshStandardMaterial color={color} roughness={0.85} transparent opacity={opacity} />
          </mesh>
          {player.connected &&
            [-0.06, 0.06].map((ex) => (
              <mesh key={ex} position={[ex, 1.55, 0.15]}>
                <sphereGeometry args={[0.022, 10, 10]} />
                <meshBasicMaterial color="#fff2d0" toneMapped={false} />
              </mesh>
            ))}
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
