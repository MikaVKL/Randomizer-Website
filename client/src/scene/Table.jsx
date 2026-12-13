import { useMemo } from 'react';
import * as THREE from 'three';
import { CARD_H, CARD_SPOT_RADIUS, CARD_W, TABLE_BACK, TABLE_RADIUS, TABLE_TOP, polar } from '../layout.js';
import { getFeltFiberTexture, makeFeltTexture } from '../textures.js';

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

// Umrandetes Kartenfeld wie auf echten Blackjack-Tischen (eine Textur für alle Plätze)
let spotTexture = null;
function getSpotTexture() {
  if (spotTexture) return spotTexture;
  const W = 160;
  const H = 220;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = 'rgba(232, 200, 130, 0.75)';
  ctx.lineWidth = 5;
  const r = 16;
  const x = 8;
  const y = 8;
  const w = W - 16;
  const h = H - 16;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.stroke();
  spotTexture = new THREE.CanvasTexture(canvas);
  spotTexture.colorSpace = THREE.SRGBColorSpace;
  spotTexture.anisotropy = 8;
  return spotTexture;
}

// Chip-Tray vor dem Dealer: Fächer mit liegenden Chip-Rollen
const TRAY_COLORS = ['#e8e0cc', '#b3261e', '#1f4f8a', '#2f7a3a', '#111111', '#6b2f8a', '#d9a23a'];
const TRAY_SLOT = 0.085;

function ChipTray() {
  const width = TRAY_COLORS.length * TRAY_SLOT + 0.04;
  return (
    <group position={[0, TABLE_TOP, -TABLE_BACK + 0.13]}>
      <mesh position={[0, 0.008, 0]} receiveShadow>
        <boxGeometry args={[width, 0.016, 0.2]} />
        <meshStandardMaterial color="#1a0f0a" roughness={0.5} />
      </mesh>
      {/* Messingrand */}
      <mesh position={[0, 0.02, 0.1]}>
        <boxGeometry args={[width, 0.012, 0.012]} />
        <meshStandardMaterial color="#b08a44" metalness={0.8} roughness={0.3} />
      </mesh>
      {TRAY_COLORS.map((color, i) => (
        <group key={color} position={[-width / 2 + 0.02 + TRAY_SLOT * (i + 0.5), 0.045, 0]}>
          {/* Chip-Rolle: Zylinder liegt quer im Fach */}
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.034, 0.034, 0.17, 20]} />
            <meshStandardMaterial color={color} roughness={0.45} />
          </mesh>
          {/* helle Kantenstreifen der einzelnen Chips */}
          {[-0.06, -0.02, 0.02, 0.06].map((z) => (
            <mesh key={z} position={[0, 0, z]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.0345, 0.0345, 0.006, 20]} />
              <meshStandardMaterial color={color === '#e8e0cc' ? '#9a8f78' : '#f2ead8'} roughness={0.5} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

export default function Table({ spots = [] }) {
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
    // Filz: matter Grund plus samtiger Glanz (sheen) an flachen Blickwinkeln, feine Fasern als Relief
    const fibers = getFeltFiberTexture();
    const top = new THREE.MeshPhysicalMaterial({
      map: makeFeltTexture(),
      roughness: 1,
      bumpMap: fibers,
      bumpScale: 1.6,
      sheen: 1,
      sheenRoughness: 0.75,
      sheenColor: new THREE.Color('#5fbf8c'),
    });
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
      <ChipTray />
      {/* Kartenfelder: eins pro Platz, dort landet die Karte */}
      {spots.map((angle) => (
        <mesh
          key={angle}
          position={polar(angle, CARD_SPOT_RADIUS, TABLE_TOP + 0.0015)}
          rotation={[-Math.PI / 2, 0, angle]}
        >
          <planeGeometry args={[CARD_W * 1.4, CARD_H * 1.3]} />
          <meshBasicMaterial map={getSpotTexture()} transparent depthWrite={false} toneMapped={false} opacity={0.8} />
        </mesh>
      ))}
    </group>
  );
}
