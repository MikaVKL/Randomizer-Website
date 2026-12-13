import { useMemo } from 'react';
import * as THREE from 'three';
import { TABLE_RADIUS, TABLE_BACK, TABLE_TOP, SHOE_POS } from '../layout.js';
import { makeFeltTexture } from '../textures.js';

// Blackjack-Form: Halbkreis zu den Spielern (+z), gerade Kante beim Dealer (-z).
function tableOutline(target, radius, back) {
  target.moveTo(radius, 0);
  target.lineTo(radius, back);
  target.lineTo(-radius, back);
  target.lineTo(-radius, 0);
  target.absarc(0, 0, radius, Math.PI, 2 * Math.PI, false);
  return target;
}

const RIM = 0.17;

export default function Table() {
  const { feltGeometry, rimGeometry, feltMaterials } = useMemo(() => {
    const felt = new THREE.ExtrudeGeometry(tableOutline(new THREE.Shape(), TABLE_RADIUS, TABLE_BACK), {
      depth: 0.04,
      bevelEnabled: false,
      curveSegments: 64,
    });
    const rimShape = tableOutline(new THREE.Shape(), TABLE_RADIUS + RIM, TABLE_BACK + RIM);
    rimShape.holes.push(tableOutline(new THREE.Path(), TABLE_RADIUS, TABLE_BACK));
    const rim = new THREE.ExtrudeGeometry(rimShape, {
      depth: 0.07,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 4,
      curveSegments: 64,
    });
    const top = new THREE.MeshStandardMaterial({ map: makeFeltTexture(), roughness: 1 });
    const side = new THREE.MeshStandardMaterial({ color: '#0c2a1e', roughness: 1 });
    return { feltGeometry: felt, rimGeometry: rim, feltMaterials: [top, side] };
  }, []);

  return (
    <group>
      <mesh
        geometry={feltGeometry}
        material={feltMaterials}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, TABLE_TOP - 0.04, 0]}
        receiveShadow
      />
      <mesh geometry={rimGeometry} rotation={[-Math.PI / 2, 0, 0]} position={[0, TABLE_TOP - 0.07, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#2b1a12" roughness={0.55} />
      </mesh>
      {/* Unterbau */}
      <mesh position={[0, TABLE_TOP / 2 - 0.05, -0.2]} castShadow>
        <boxGeometry args={[2.6, TABLE_TOP - 0.1, 1.2]} />
        <meshStandardMaterial color="#1a100b" roughness={0.8} />
      </mesh>
      {/* Kartenschlitten */}
      <mesh position={SHOE_POS} rotation={[0, -0.35, 0]} castShadow>
        <boxGeometry args={[0.28, 0.14, 0.42]} />
        <meshStandardMaterial color="#3a1010" roughness={0.6} />
      </mesh>
      {/* ein paar Chip-Stapel */}
      {[
        [-0.55, '#b3261e', 6],
        [-0.38, '#e8e0cc', 4],
        [-0.21, '#1f4f8a', 8],
      ].map(([x, color, count]) => (
        <mesh key={x} position={[x, TABLE_TOP + count * 0.006, -0.32]} castShadow>
          <cylinderGeometry args={[0.065, 0.065, count * 0.012, 24]} />
          <meshStandardMaterial color={color} roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}
