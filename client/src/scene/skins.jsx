import * as THREE from 'three';

/*
 * Geheime Figuren (freigeschaltet über die drei Flaschen an der Bar).
 * Eigene Entwürfe im Stil alter Konsolen: wenig Polygone, flache Schattierung,
 * kleine Texturen; Kleidung und Gesicht sind aufgemalt statt modelliert.
 * Jede Figur nutzt dasselbe Skelett wie die normalen Figuren (Arme, Hände, Kopf),
 * deshalb halten auch sie die Karte und heben beim Zoomen das Monokel.
 */

export const SKINS = [
  {
    id: 'kapitaen',
    name: "Käpt'n Kante",
    style: 'Konsole, 1. Generation',
    description: 'Spitze Polygone, pixelige Texturen, Ringelshirt und Rauschebart.',
  },
  {
    id: 'hawaii',
    name: 'Hawaii-Harry',
    style: 'Konsole, 2. Generation',
    description: 'Hemd und Sonnenbrille nur aufgemalt, leicht verwaschene Texturen.',
  },
  {
    id: 'blechmann',
    name: 'Der Blechmann',
    style: 'Blechspielzeug',
    description: 'Aufziehroboter mit Nieten, Antenne und leuchtenden Augen.',
  },
];

export const SKIN_IDS = SKINS.map((s) => s.id);

function canvasTexture(w, h, draw, { pixel = true, repeat = [1, 1] } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = !pixel;
  draw(ctx, w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(...repeat);
  if (pixel) {
    // harte Pixel wie auf alten Konsolen
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
  }
  return texture;
}

const px = (ctx, x, y, w, h, color) => {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
};

// --- Käpt'n Kante ------------------------------------------------------------
function captainStripes() {
  return canvasTexture(8, 16, (ctx) => {
    for (let y = 0; y < 16; y += 4) {
      px(ctx, 0, y, 8, 2, '#1b2a5c');
      px(ctx, 0, y + 2, 8, 2, '#ece6d6');
    }
  });
}

// Gesicht auf der Kugel: Mitte vorne liegt bei u = 0.25 (x = 8 von 32)
function captainFace() {
  return canvasTexture(32, 32, (ctx) => {
    px(ctx, 0, 0, 32, 32, '#e0a27a');
    px(ctx, 0, 0, 32, 3, '#e0a27a');
    // Seitenhaare und Hinterkopf weiß
    px(ctx, 14, 10, 18, 8, '#efeee8');
    px(ctx, 0, 12, 2, 6, '#efeee8');
    // Brauen, Augen, Nase
    px(ctx, 4, 11, 3, 1, '#f4f4f0');
    px(ctx, 9, 11, 3, 1, '#f4f4f0');
    px(ctx, 5, 13, 2, 2, '#111');
    px(ctx, 9, 13, 2, 2, '#111');
    px(ctx, 7, 15, 2, 2, '#c47c58');
    // Vollbart
    px(ctx, 1, 17, 14, 7, '#f4f4f0');
    px(ctx, 2, 24, 12, 2, '#f4f4f0');
    px(ctx, 4, 26, 8, 1, '#dcdcd4');
    px(ctx, 6, 19, 4, 1, '#7a3b2a'); // Mund im Bart
  });
}

// --- Hawaii-Harry --------------------------------------------------------------
function hawaiiShirt() {
  return canvasTexture(
    64,
    64,
    (ctx, w) => {
      px(ctx, 0, 0, w, w, '#d8435f');
      const flower = (x, y, r, petal, center) => {
        for (let i = 0; i < 5; i += 1) {
          const a = (i / 5) * Math.PI * 2;
          ctx.fillStyle = petal;
          ctx.beginPath();
          ctx.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.75, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = center;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.55, 0, Math.PI * 2);
        ctx.fill();
      };
      const leaf = (x, y, a) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        ctx.fillStyle = '#2f8a4c';
        ctx.beginPath();
        ctx.ellipse(0, 0, 9, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      };
      // kachelbar: Motive, die über den Rand ragen, auf der anderen Seite wiederholen
      for (const dx of [-w, 0, w]) {
        leaf(20 + dx, 14, 0.6);
        leaf(46 + dx, 44, -0.4);
        leaf(10 + dx, 50, 2.2);
        flower(28 + dx, 22, 5, '#ffe9a8', '#f08a24');
        flower(50 + dx, 54, 4, '#ffffff', '#f2c230');
        flower(12 + dx, 40, 4, '#ffd25a', '#e0602a');
        flower(56 + dx, 16, 3.5, '#ffffff', '#f08a24');
      }
      // Knopfleiste vorne (Naht der Zylinder-UVs liegt genau vorne)
      px(ctx, 0, 0, 2, w, '#b5304b');
      px(ctx, w - 2, 0, 2, w, '#b5304b');
      for (let y = 6; y < w; y += 14) px(ctx, 0, y, 2, 3, '#f6f0e0');
    },
    { pixel: false },
  );
}

function hawaiiFace() {
  return canvasTexture(
    64,
    64,
    (ctx) => {
      const skin = ctx.createLinearGradient(0, 0, 0, 64);
      skin.addColorStop(0, '#d49a6f');
      skin.addColorStop(1, '#b97b55');
      ctx.fillStyle = skin;
      ctx.fillRect(0, 0, 64, 64);
      // Glanz auf der Glatze
      ctx.fillStyle = 'rgba(255, 230, 200, 0.35)';
      ctx.beginPath();
      ctx.ellipse(16, 6, 14, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      // Brauen
      px(ctx, 7, 23, 7, 2, '#4a2e1c');
      px(ctx, 18, 23, 7, 2, '#4a2e1c');
      // Sonnenbrille
      ctx.fillStyle = '#121418';
      ctx.beginPath();
      ctx.roundRect(5, 25, 10, 7, 2);
      ctx.roundRect(17, 25, 10, 7, 2);
      ctx.fill();
      px(ctx, 14, 26, 4, 2, '#121418');
      px(ctx, 0, 26, 6, 1, '#121418');
      px(ctx, 26, 26, 12, 1, '#121418');
      ctx.fillStyle = 'rgba(160, 210, 255, 0.7)';
      ctx.fillRect(7, 26, 3, 1);
      ctx.fillRect(19, 26, 3, 1);
      // Nase (Schatten) und Mund
      px(ctx, 15, 33, 2, 5, '#a86a46');
      px(ctx, 14, 38, 5, 1, '#9a5e3e');
      ctx.strokeStyle = '#7a3a2a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(16, 39, 5, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();
      // Bartstoppeln
      ctx.fillStyle = 'rgba(70, 50, 40, 0.28)';
      for (let i = 0; i < 90; i += 1) {
        const a = Math.random() * Math.PI;
        const r = 9 + Math.random() * 5;
        ctx.fillRect(16 + Math.cos(a) * r * 1.1, 38 + Math.sin(a) * r * 0.7, 1, 1);
      }
    },
    { pixel: false },
  );
}

// --- Blechmann -----------------------------------------------------------------
function robotChest() {
  return canvasTexture(32, 32, (ctx) => {
    px(ctx, 0, 0, 32, 32, '#8e9aa8');
    px(ctx, 3, 3, 26, 26, '#6d7886');
    px(ctx, 6, 6, 9, 9, '#2b323b');
    px(ctx, 9, 9, 3, 3, '#f2c94c');
    px(ctx, 18, 7, 8, 2, '#e05a47');
    px(ctx, 18, 11, 8, 2, '#4fc3a1');
    px(ctx, 18, 15, 5, 2, '#f2c94c');
    for (let x = 6; x < 27; x += 4) px(ctx, x, 21, 2, 5, '#2b323b');
    for (const [x, y] of [[1, 1], [29, 1], [1, 29], [29, 29]]) px(ctx, x, y, 2, 2, '#c9d2dc');
  });
}

function robotFace() {
  return canvasTexture(32, 32, (ctx) => {
    px(ctx, 0, 0, 32, 32, '#9aa7b5');
    px(ctx, 4, 8, 9, 7, '#20262e');
    px(ctx, 19, 8, 9, 7, '#20262e');
    px(ctx, 6, 10, 5, 3, '#ffd84a');
    px(ctx, 21, 10, 5, 3, '#ffd84a');
    px(ctx, 8, 20, 16, 6, '#20262e');
    for (let x = 9; x < 24; x += 3) px(ctx, x, 21, 1, 4, '#9aa7b5');
    for (const [x, y] of [[1, 1], [29, 1], [1, 29], [29, 29]]) px(ctx, x, y, 2, 2, '#d6dde5');
  });
}

function robotEyesGlow() {
  return canvasTexture(32, 32, (ctx) => {
    px(ctx, 0, 0, 32, 32, '#000');
    px(ctx, 6, 10, 5, 3, '#ffd84a');
    px(ctx, 21, 10, 5, 3, '#ffd84a');
  });
}

/**
 * Materialien der geheimen Figur. Überschreibt die Grundmaterialien, die von Armen,
 * Händen und Beinen benutzt werden: jacket (Oberarm), sleeveLower (Unterarm),
 * shirt (Manschette), skin (Hände), trousers, shin, shoe.
 */
export function makeSkinMats(id) {
  const flat = (color, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true, ...extra });
  if (id === 'kapitaen') {
    const stripes = captainStripes();
    const shirt = flat('#ffffff', { map: stripes });
    return {
      jacket: shirt,
      sleeveLower: shirt,
      shirt: flat('#ece6d6'),
      skin: flat('#e0a27a'),
      trousers: flat('#1b2a5c'),
      shin: flat('#1b2a5c'),
      shoe: flat('#1a1410'),
      face: flat('#ffffff', { map: captainFace() }),
      capWhite: flat('#f1efe6'),
      capBlack: flat('#15151a'),
      gold: flat('#d9b347', { metalness: 0.5, roughness: 0.4 }),
    };
  }
  if (id === 'hawaii') {
    const shirtMap = hawaiiShirt();
    const shirt = new THREE.MeshStandardMaterial({ map: shirtMap, roughness: 0.85 });
    const skin = new THREE.MeshStandardMaterial({ color: '#c98d63', roughness: 0.7 });
    return {
      jacket: shirt,
      sleeveLower: skin,
      shirt: skin,
      skin,
      trousers: new THREE.MeshStandardMaterial({ color: '#c2b07e', roughness: 0.9 }),
      shin: skin,
      shoe: new THREE.MeshStandardMaterial({ color: '#7a4a28', roughness: 0.7 }),
      face: new THREE.MeshStandardMaterial({ map: hawaiiFace(), roughness: 0.6 }),
      gold: new THREE.MeshStandardMaterial({ color: '#e2bd4f', metalness: 0.9, roughness: 0.25 }),
    };
  }
  if (id === 'blechmann') {
    const metal = new THREE.MeshStandardMaterial({ color: '#9aa7b5', metalness: 0.75, roughness: 0.35, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: '#3b4450', metalness: 0.6, roughness: 0.45, flatShading: true });
    return {
      jacket: metal,
      sleeveLower: metal,
      shirt: dark,
      skin: dark,
      trousers: metal,
      shin: metal,
      shoe: dark,
      metal,
      dark,
      chest: new THREE.MeshStandardMaterial({ map: robotChest(), metalness: 0.5, roughness: 0.4 }),
      robotFace: new THREE.MeshStandardMaterial({
        map: robotFace(),
        emissive: '#ffffff',
        emissiveMap: robotEyesGlow(),
        emissiveIntensity: 1.2,
        metalness: 0.5,
        roughness: 0.4,
      }),
      red: new THREE.MeshStandardMaterial({ color: '#e0392b', emissive: '#ff2a1a', emissiveIntensity: 0.8 }),
    };
  }
  return {};
}

/** Oberkörper der geheimen Figur (im Körper-Group, dreht sich mit). */
export function SkinBody({ id, mats }) {
  if (id === 'kapitaen') {
    return (
      <group>
        <mesh position={[0, 1.0, 0]} material={mats.jacket} castShadow>
          <cylinderGeometry args={[0.18, 0.21, 0.6, 6]} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.2, 1.24, 0.06]} material={mats.jacket}>
            <sphereGeometry args={[0.08, 5, 4]} />
          </mesh>
        ))}
        <mesh position={[0, 1.35, 0]} material={mats.skin}>
          <cylinderGeometry args={[0.06, 0.07, 0.12, 5]} />
        </mesh>
      </group>
    );
  }
  if (id === 'hawaii') {
    return (
      <group>
        <mesh position={[0, 1.0, 0]} material={mats.jacket} castShadow>
          <cylinderGeometry args={[0.2, 0.23, 0.6, 12]} />
        </mesh>
        {/* Bauch */}
        <mesh position={[0, 0.9, 0.05]} scale={[1, 0.9, 0.85]} material={mats.jacket}>
          <sphereGeometry args={[0.21, 12, 10]} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.2, 1.25, 0.06]} material={mats.jacket}>
            <sphereGeometry args={[0.08, 10, 8]} />
          </mesh>
        ))}
        <mesh position={[0, 1.35, 0]} material={mats.skin}>
          <cylinderGeometry args={[0.065, 0.075, 0.12, 10]} />
        </mesh>
        {/* Goldkettchen */}
        <mesh position={[0, 1.3, 0.025]} rotation={[Math.PI / 2 - 0.35, 0, 0]} material={mats.gold}>
          <torusGeometry args={[0.085, 0.006, 6, 20]} />
        </mesh>
      </group>
    );
  }
  if (id === 'blechmann') {
    return (
      <group>
        <mesh position={[0, 1.02, 0]} material={[mats.metal, mats.metal, mats.metal, mats.metal, mats.chest, mats.metal]} castShadow>
          <boxGeometry args={[0.4, 0.52, 0.27]} />
        </mesh>
        <mesh position={[0, 0.72, 0]} material={mats.dark}>
          <boxGeometry args={[0.32, 0.1, 0.22]} />
        </mesh>
        {/* Aufziehschlüssel am Rücken */}
        <mesh position={[0, 1.05, -0.17]} rotation={[Math.PI / 2, 0, 0]} material={mats.dark}>
          <cylinderGeometry args={[0.015, 0.015, 0.08, 6]} />
        </mesh>
        <mesh position={[0, 1.05, -0.22]} material={mats.metal}>
          <boxGeometry args={[0.16, 0.05, 0.015]} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.21, 1.24, 0.06]} rotation={[0, 0, Math.PI / 2]} material={mats.dark}>
            <cylinderGeometry args={[0.065, 0.065, 0.08, 8]} />
          </mesh>
        ))}
        {[1.32, 1.37].map((y) => (
          <mesh key={y} position={[0, y, 0]} material={mats.dark}>
            <cylinderGeometry args={[0.06, 0.06, 0.03, 8]} />
          </mesh>
        ))}
      </group>
    );
  }
  return null;
}

/** Kopf der geheimen Figur (im Kopf-Group, folgt dem Blick). */
export function SkinHead({ id, mats }) {
  if (id === 'kapitaen') {
    return (
      <group>
        {/* phiStart so gedreht, dass die Gesichtsmitte der Textur (u = 0.25) vorne liegt */}
        <mesh material={mats.face} scale={[0.95, 1.08, 1]} castShadow>
          <sphereGeometry args={[0.16, 8, 6]} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.15, 0, 0]} material={mats.skin}>
            <sphereGeometry args={[0.035, 4, 3]} />
          </mesh>
        ))}
        {/* Kapitänsmütze */}
        <mesh position={[0, 0.14, -0.01]} material={mats.capWhite}>
          <cylinderGeometry args={[0.17, 0.15, 0.08, 7]} />
        </mesh>
        <mesh position={[0, 0.095, 0]} material={mats.capBlack}>
          <cylinderGeometry args={[0.152, 0.152, 0.03, 7]} />
        </mesh>
        <mesh position={[0, 0.085, 0.15]} rotation={[0.25, 0, 0]} material={mats.capBlack}>
          <boxGeometry args={[0.2, 0.012, 0.09]} />
        </mesh>
        <mesh position={[0, 0.13, 0.16]} material={mats.gold}>
          <boxGeometry args={[0.05, 0.035, 0.01]} />
        </mesh>
      </group>
    );
  }
  if (id === 'hawaii') {
    return (
      <group>
        <mesh material={mats.face} scale={[0.96, 1.04, 1]} castShadow>
          <sphereGeometry args={[0.158, 16, 12]} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.152, 0, -0.005]} scale={[0.45, 1, 0.75]} material={mats.skin}>
            <sphereGeometry args={[0.036, 8, 6]} />
          </mesh>
        ))}
      </group>
    );
  }
  if (id === 'blechmann') {
    return (
      <group>
        <mesh position={[0, 0.02, 0]} material={[mats.metal, mats.metal, mats.metal, mats.metal, mats.robotFace, mats.metal]} castShadow>
          <boxGeometry args={[0.27, 0.24, 0.24]} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.15, 0.02, 0]} rotation={[0, 0, Math.PI / 2]} material={mats.dark}>
            <cylinderGeometry args={[0.045, 0.045, 0.04, 8]} />
          </mesh>
        ))}
        <mesh position={[0, 0.2, 0]} material={mats.dark}>
          <cylinderGeometry args={[0.008, 0.008, 0.14, 5]} />
        </mesh>
        <mesh position={[0, 0.28, 0]} material={mats.red}>
          <sphereGeometry args={[0.025, 8, 6]} />
        </mesh>
      </group>
    );
  }
  return null;
}
