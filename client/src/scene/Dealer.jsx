import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DEAL_INTERVAL, DEAL_LEAD_IN, CARD_SPOT_RADIUS, SHOE_POS, polar } from '../layout.js';

const METAL = { color: '#6b5a45', metalness: 0.7, roughness: 0.45 };
const DARK = { color: '#2a2420', metalness: 0.6, roughness: 0.5 };
const SHOULDER = new THREE.Vector3(0.36, 1.5, -1.2);

function Arm({ armRef, side }) {
  return (
    <group ref={armRef} position={[SHOULDER.x * side, SHOULDER.y, SHOULDER.z]}>
      <mesh>
        <sphereGeometry args={[0.08, 16, 16]} />
        <meshStandardMaterial {...DARK} />
      </mesh>
      <group name="pitch">
        <mesh position={[0, -0.25, 0]}>
          <cylinderGeometry args={[0.045, 0.04, 0.5, 12]} />
          <meshStandardMaterial {...METAL} />
        </mesh>
        <mesh position={[0, -0.54, 0]}>
          <boxGeometry args={[0.1, 0.1, 0.06]} />
          <meshStandardMaterial {...DARK} />
        </mesh>
      </group>
    </group>
  );
}

/** Einfacher Roboter-Croupier. Er schaut und greift zur Karte, die gerade fliegt. */
export default function Dealer({ targets, dealStart }) {
  const head = useRef();
  const rightArm = useRef();
  const leftArm = useRef();
  const eyes = useRef();

  useFrame((state, delta) => {
    const time = state.clock.elapsedTime;
    const elapsed = (performance.now() - dealStart) / 1000;
    const dealing = targets.length > 0 && elapsed < DEAL_LEAD_IN + targets.length * DEAL_INTERVAL + 0.4;

    let yaw = Math.sin(time * 0.4) * 0.25;
    let pitch = 0.35 + Math.sin(time * 1.3) * 0.05;
    let headYaw = Math.sin(time * 0.3) * 0.3;

    if (dealing) {
      const k = Math.min(targets.length - 1, Math.max(0, Math.floor((elapsed - DEAL_LEAD_IN) / DEAL_INTERVAL)));
      const phase = Math.max(0, (elapsed - DEAL_LEAD_IN) / DEAL_INTERVAL - k);
      const [tx, , tz] = polar(targets[k], CARD_SPOT_RADIUS);
      const target = elapsed < DEAL_LEAD_IN ? new THREE.Vector3(...SHOE_POS) : new THREE.Vector3(tx, 0, tz);
      yaw = Math.atan2(target.x - SHOULDER.x, target.z - SHOULDER.z);
      pitch = 0.9 + Math.sin(Math.PI * Math.min(1, phase)) * 0.5;
      headYaw = Math.atan2(target.x, target.z + 1.2) * 0.8;
    }

    const lerp = 1 - Math.exp(-10 * delta);
    rightArm.current.rotation.y += (yaw - rightArm.current.rotation.y) * lerp;
    const rightPitch = rightArm.current.getObjectByName('pitch');
    rightPitch.rotation.x += (-pitch - rightPitch.rotation.x) * lerp;
    leftArm.current.getObjectByName('pitch').rotation.x = -0.7 + Math.sin(time * 0.9) * 0.04;
    leftArm.current.rotation.y = -0.4;
    head.current.rotation.y += (headYaw - head.current.rotation.y) * (1 - Math.exp(-5 * delta));
    head.current.position.y = 1.83 + Math.sin(time * 1.5) * 0.01;

    // Blinzeln
    const blink = time % 4 < 0.12 ? 0.1 : 1;
    eyes.current.scale.y = blink;
  });

  return (
    <group>
      {/* Rumpf */}
      <mesh position={[0, 1.25, -1.2]} castShadow>
        <cylinderGeometry args={[0.3, 0.36, 0.75, 20]} />
        <meshStandardMaterial {...METAL} />
      </mesh>
      {/* Weste */}
      <mesh position={[0, 1.27, -0.93]} rotation={[0.08, 0, 0]}>
        <boxGeometry args={[0.32, 0.5, 0.06]} />
        <meshStandardMaterial color="#5a1414" roughness={0.8} />
      </mesh>
      {/* Fliege */}
      <mesh position={[0, 1.58, -0.92]} rotation={[0, 0, Math.PI / 2]}>
        <coneGeometry args={[0.05, 0.18, 4]} />
        <meshStandardMaterial color="#111" />
      </mesh>
      <mesh position={[0, 1.66, -1.2]}>
        <cylinderGeometry args={[0.07, 0.09, 0.14, 12]} />
        <meshStandardMaterial {...DARK} />
      </mesh>

      <group ref={head} position={[0, 1.83, -1.2]}>
        <mesh castShadow>
          <boxGeometry args={[0.44, 0.32, 0.34]} />
          <meshStandardMaterial {...METAL} />
        </mesh>
        <mesh position={[0, 0, 0.171]}>
          <planeGeometry args={[0.36, 0.22]} />
          <meshStandardMaterial color="#0b0f0c" roughness={0.3} />
        </mesh>
        <group ref={eyes} position={[0, 0.01, 0.173]}>
          {[-0.08, 0.08].map((x) => (
            <mesh key={x} position={[x, 0, 0]}>
              <planeGeometry args={[0.07, 0.05]} />
              <meshBasicMaterial color="#ffb347" toneMapped={false} />
            </mesh>
          ))}
        </group>
        {/* grüner Croupier-Schirm */}
        <mesh position={[0, 0.17, 0.12]} rotation={[0.35, 0, 0]}>
          <boxGeometry args={[0.48, 0.015, 0.22]} />
          <meshStandardMaterial color="#1f7a4a" transparent opacity={0.75} roughness={0.3} />
        </mesh>
        <mesh position={[0, 0.25, 0]}>
          <cylinderGeometry args={[0.006, 0.006, 0.18]} />
          <meshStandardMaterial {...DARK} />
        </mesh>
        <mesh position={[0, 0.35, 0]}>
          <sphereGeometry args={[0.025, 12, 12]} />
          <meshBasicMaterial color="#ff4030" toneMapped={false} />
        </mesh>
      </group>

      <Arm armRef={rightArm} side={1} />
      <Arm armRef={leftArm} side={-1} />
    </group>
  );
}
