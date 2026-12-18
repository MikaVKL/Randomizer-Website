import * as THREE from 'three';
import { Suspense } from 'react';
import { useGLTF } from '@react-three/drei';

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
    id: 'agent',
    name: 'Field Agent',
    style: 'Standardfigur, neues Outfit',
    description: 'Gleiches Gesicht, neue Frisur: Henley, grüne Weste, Cargohose, Funkgerät.',
    outfit: true, // behält Kopf, Gesicht und Körperform der normalen Figur
  },
  {
    id: 'blechmann',
    name: 'Der Blechmann',
    style: 'Blechspielzeug',
    description: 'Aufziehroboter mit Nieten, Antenne und leuchtenden Augen.',
  },
  {
    id: 'importfigur',
    name: 'Import-Figur',
    style: 'Eigenes 3D-Modell',
    description: 'Hochgeladenes Modell (OBJ) mit seinen Texturen. Arme und Hände bewegen sich wie bei den anderen Figuren.',
    model: '/models/import-figur.glb', // Kopf, Körper und Beine kommen aus der Datei
  },
  {
    id: 'banane',
    name: 'Coole Banane',
    style: 'Eigenes 3D-Modell',
    description: 'Eine Banane mit Sonnenbrille. Sitzt erstaunlich lässig am Tisch.',
    model: '/models/banane.glb',
    ownMaterials: true, // Farben und Texturen aus der Modelldatei
    shift: [0, 0, 0.1], // dicker Bananenrücken: etwas nach vorne, weg von der Lehne
    head: [1.7, 0.12], // Gesicht (Sonnenbrille) sitzt höher als bei den anderen: Ziel für den Facepalm
  },
  {
    id: 'arbeiter',
    name: 'Bauarbeiter',
    style: 'Eigenes 3D-Modell',
    description: 'Helm, Warnweste und Schnurrbart. Macht gerade Pause.',
    model: '/models/arbeiter.glb',
    ownMaterials: true,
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
  if (id === 'agent') {
    // Gleicher Materialstil wie die normale Figur (weich schattiert, keine Texturen)
    const m = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });
    const henley = m('#3b3d42', { roughness: 0.85 });
    const glove = m('#141416', { roughness: 0.6 });
    const olive = m('#5c6136', { roughness: 0.9 });
    return {
      jacket: henley, // Oberkörper und Oberarme
      sleeveLower: null, // Ärmel hochgekrempelt: Unterarm = Haut (wird in Seat gesetzt)
      shirt: glove, // Bündchen am Handgelenk = Handschuh
      palm: glove, // fingerlose Handschuhe: Handfläche schwarz, Finger frei
      strap: m('#6b4128', { roughness: 0.55 }),
      trousers: olive,
      shin: olive,
      shoe: m('#3e2717', { roughness: 0.6 }),
      sole: m('#b9bbbd', { roughness: 0.8 }),
      henley,
      henleyLight: m('#4a4d53', { roughness: 0.85 }),
      button: m('#2a2b2e', { roughness: 0.4 }),
      vest: m('#2f5236', { roughness: 0.8, side: THREE.DoubleSide }),
      vestDark: m('#264430', { roughness: 0.8 }),
      piping: m('#e2731e', { roughness: 0.6 }),
      leather: m('#4a2d1a', { roughness: 0.55 }),
      metal: m('#9a9a96', { metalness: 0.7, roughness: 0.35 }),
      radio: m('#121214', { roughness: 0.45 }),
      oliveDark: m('#4d5130', { roughness: 0.9 }),
      agentHair: m('#5a3320', { roughness: 0.95 }),
      agentHairTip: m('#8c5a33', { roughness: 0.95 }),
    };
  }
  if (id === 'importfigur') {
    // Texturen aus dem hochgeladenen Modell (client/public/models/importfigur/)
    const tex = (name, normal = false) => {
      const t = new THREE.TextureLoader().load(`/models/importfigur/${name}.webp`);
      if (!normal) t.colorSpace = THREE.SRGBColorSpace; // Strukturbilder (_n) bleiben linear
      t.anisotropy = 4;
      // Die Datei nutzt UV-Werte von -1 bis 0: ohne Wiederholen würde nur die Randzeile gestreckt
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      return t;
    };
    // Farbbild plus Strukturbild (Falten, Nähte, Reißverschluss) aus der Modelldatei
    const withNormal = (name, extra) => m({ map: tex(name), normalMap: tex(`${name}_n`, true), ...extra });
    const m = (extra) => new THREE.MeshStandardMaterial({ roughness: 0.8, ...extra });
    const sleeve = m({ color: '#272524' }); // animierte Arme: Grundfarbe der Jackentextur
    const trousers = m({ color: '#24272c', roughness: 0.9 }); // Grundfarbe der Hosentextur
    const trousersTex = withNormal('trousers', { roughness: 0.9 });
    const jacketTex = withNormal('jacket');
    return {
      jacket: sleeve,
      sleeveLower: sleeve,
      shirt: m({ color: '#24211e', roughness: 0.6 }), // Handschuh-Bündchen
      palm: m({ color: '#24211e', roughness: 0.6 }),
      skin: m({ color: '#b48c74', roughness: 0.65 }),
      trousers,
      shin: trousers,
      shoe: trousers,
      // Teile aus der Modelldatei
      body_jacket: jacketTex,
      legs_jacket: jacketTex, // Jackensaum am Schoß
      body_shirt: withNormal('shirt'),
      body_trousers: trousersTex,
      legs_trousers: trousersTex,
      gear: withNormal('gear', { roughness: 0.6 }),
      strap: m({ map: tex('strap'), roughness: 0.6 }),
      face: m({ map: tex('face'), roughness: 0.65 }),
      hair: m({ map: tex('hair'), side: THREE.DoubleSide, roughness: 0.9 }), // ohne Alpha: sonst fast unsichtbar
    };
  }
  if (id === 'banane') {
    // nur für die animierten Arme und Hände; der Rest kommt aus der Datei
    const yellow = new THREE.MeshStandardMaterial({ color: '#e8c234', roughness: 0.55 });
    const glove = new THREE.MeshStandardMaterial({ color: '#d9d2bf', roughness: 0.7 });
    return { jacket: yellow, sleeveLower: yellow, shirt: yellow, skin: glove, palm: glove, trousers: yellow, shin: yellow, shoe: yellow };
  }
  if (id === 'arbeiter') {
    const m = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
    const skin = m('#c99a78');
    return { jacket: m('#9a8a74'), sleeveLower: skin, shirt: skin, skin, trousers: m('#5b4a36'), shin: m('#5b4a36'), shoe: m('#222222') };
  }
  return {};
}

// --- Figuren aus einer Modelldatei (client/public/models/*.glb) -------------------
// Die Datei enthält Teile mit Namen "<gruppe>_<material>", z. B. head_hair oder legs_trousers.
// Gruppe: head (folgt dem Blick, Ursprung = Kopfmitte), body (dreht sich mit), legs (fest).
// Material: Eintrag "<gruppe>_<teil>" oder "<teil>" aus makeSkinMats (ohne face-Eintrag = Haut).
export const modelOf = (id) => SKINS.find((s) => s.id === id)?.model ?? null;
SKINS.forEach((s) => s.model && useGLTF.preload(s.model));

const doubleSided = new WeakSet();
function ModelParts({ url, group, mats, own, shift }) {
  const { nodes } = useGLTF(url);
  return (
    <group position={shift}>
      {Object.values(nodes)
        .filter((n) => n.isMesh && n.name.startsWith(`${group}_`))
        .map((n) => {
          const key = n.name.slice(group.length + 1);
          // Material: erst "<gruppe>_<teil>", dann "<teil>", dann Jacke
          const material = own ? n.material : mats[n.name] ?? mats[key] ?? (key === 'face' ? mats.skin : mats.jacket);
          // Wo die Original-Arme abgeschnitten wurden, sieht man sonst durch die Kante hindurch
          if (!doubleSided.has(material)) {
            material.side = THREE.DoubleSide;
            doubleSided.add(material);
          }
          return <mesh key={n.name} geometry={n.geometry} material={material} castShadow />;
        })}
    </group>
  );
}

/** Teil einer Modell-Figur; lädt die Datei im Hintergrund (bis dahin unsichtbar). */
export function ModelSkinPart({ id, group, mats }) {
  const url = modelOf(id);
  const skin = SKINS.find((s) => s.id === id);
  if (!url) return null;
  return (
    <Suspense fallback={null}>
      <ModelParts url={url} group={group} mats={mats} own={!!skin?.ownMaterials} shift={skin?.shift} />
    </Suspense>
  );
}

// --- Field Agent: Teile, die auf die normale Figur gesetzt werden ----------------
// Maße des Oberkörpers wie bei der normalen Figur (Kapsel r 0.2, Länge 0.36, Tiefe 0.72).
const VEST_GAP = 0.5; // halbe Öffnung vorne (Bogenmaß)
const VEST_R = 0.214;
const VEST_Y0 = 0.8;
const VEST_Y1 = 1.24;

/** Oberkörper: Henley, offene Weste mit Brusttaschen und Paspel, Gürtel, Funkgerät. */
export function AgentBody({ mats, shoulder }) {
  const arc = Math.PI * 2 - VEST_GAP * 2;
  const vestH = VEST_Y1 - VEST_Y0;
  const edgeAt = (side) => [Math.sin(side * VEST_GAP) * VEST_R, Math.cos(VEST_GAP) * VEST_R * 0.74];
  return (
    <group>
      {/* Oberkörper (Form wie die normale Figur) im Henley */}
      <mesh position={[0, 1.0, 0]} scale={[1, 1, 0.72]} material={mats.henley} castShadow>
        <capsuleGeometry args={[0.2, 0.36, 6, 16]} />
      </mesh>
      {/* Knopfleiste am Kragen */}
      <mesh position={[0, 1.215, 0.142]} rotation={[-0.12, 0, 0]} material={mats.henleyLight}>
        <boxGeometry args={[0.036, 0.11, 0.008]} />
      </mesh>
      {[1.25, 1.215, 1.18].map((y) => (
        <mesh key={y} position={[0, y, 0.148]} material={mats.button}>
          <sphereGeometry args={[0.0075, 8, 6]} />
        </mesh>
      ))}
      {/* Schultern */}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * shoulder.x, shoulder.y, shoulder.z - 0.04]} material={mats.henley}>
          <sphereGeometry args={[0.075, 12, 10]} />
        </mesh>
      ))}
      {/* Hals mit rundem Henley-Kragen */}
      <mesh position={[0, 1.36, 0]} material={mats.skin}>
        <cylinderGeometry args={[0.055, 0.065, 0.12, 12]} />
      </mesh>
      <mesh position={[0, 1.31, 0]} material={mats.henleyLight}>
        <cylinderGeometry args={[0.074, 0.08, 0.045, 14]} />
      </mesh>

      {/* Weste: offen nach vorne */}
      <group scale={[1, 1, 0.74]}>
        <mesh position={[0, (VEST_Y0 + VEST_Y1) / 2, 0]} material={mats.vest} castShadow>
          <cylinderGeometry args={[VEST_R, VEST_R * 1.02, vestH, 20, 1, true, VEST_GAP, arc]} />
        </mesh>
        {/* Paspel oben und unten */}
        {[VEST_Y0, VEST_Y1].map((y) => (
          <group key={y} position={[0, y, 0]} rotation={[0, -(Math.PI / 2 + VEST_GAP), 0]}>
            <mesh rotation={[Math.PI / 2, 0, 0]} material={mats.piping}>
              <torusGeometry args={[VEST_R + 0.002, 0.0045, 5, 28, arc]} />
            </mesh>
          </group>
        ))}
      </group>
      {/* Paspel an den Vorderkanten */}
      {[-1, 1].map((side) => {
        const [ex, ez] = edgeAt(side);
        return (
          <mesh key={side} position={[ex, (VEST_Y0 + VEST_Y1) / 2, ez + 0.002]} material={mats.piping}>
            <boxGeometry args={[0.009, vestH, 0.009]} />
          </mesh>
        );
      })}
      {/* Schulterträger der Weste */}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 0.13, 1.27, 0.01]} rotation={[0, 0, side * -0.35]} material={mats.vest}>
          <boxGeometry args={[0.07, 0.03, 0.2]} />
        </mesh>
      ))}
      {/* Zwei Brusttaschen mit Klappe */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 0.135, 1.07, 0.122]} rotation={[0, side * 0.62, 0]}>
          <mesh material={mats.vestDark}>
            <boxGeometry args={[0.075, 0.08, 0.014]} />
          </mesh>
          <mesh position={[0, 0.037, 0.006]} material={mats.vest}>
            <boxGeometry args={[0.08, 0.022, 0.012]} />
          </mesh>
        </group>
      ))}
      {/* Funkgerät am linken Schulterträger (links = +x) */}
      <group position={[0.115, 1.2, 0.135]} rotation={[-0.1, 0.5, 0]}>
        <mesh material={mats.radio}>
          <boxGeometry args={[0.036, 0.06, 0.022]} />
        </mesh>
        <mesh position={[-0.01, 0.05, 0]} material={mats.radio}>
          <cylinderGeometry args={[0.004, 0.005, 0.05, 6]} />
        </mesh>
        <mesh position={[0.006, 0.012, 0.012]} material={mats.button}>
          <boxGeometry args={[0.016, 0.018, 0.003]} />
        </mesh>
      </group>
      {/* Gürtel mit eckiger Schnalle und Tasche an der rechten Hüfte (rechts = −x) */}
      <mesh position={[0, 0.77, 0]} scale={[1, 1, 0.74]} material={mats.leather}>
        <cylinderGeometry args={[0.198, 0.196, 0.04, 20]} />
      </mesh>
      <mesh position={[0, 0.77, 0.148]} material={mats.metal}>
        <boxGeometry args={[0.04, 0.034, 0.008]} />
      </mesh>
      <mesh position={[0, 0.77, 0.151]} material={mats.leather}>
        <boxGeometry args={[0.024, 0.018, 0.006]} />
      </mesh>
      <mesh position={[-0.175, 0.74, 0.05]} rotation={[0, -0.9, 0]} material={mats.leather}>
        <boxGeometry args={[0.06, 0.07, 0.035]} />
      </mesh>
    </group>
  );
}

/** Beine: Oberschenkeltaschen der Cargohose, Stiefelschaft und helle Sohle. */
export function AgentLegs({ mats }) {
  return (
    <group>
      {[-1, 1].map((side) => (
        <group key={side}>
          {/* Taschen außen am Oberschenkel */}
          <mesh position={[side * 0.168, 0.7, 0.2]} material={mats.oliveDark}>
            <boxGeometry args={[0.02, 0.07, 0.11]} />
          </mesh>
          <mesh position={[side * 0.172, 0.74, 0.2]} material={mats.trousers}>
            <boxGeometry args={[0.02, 0.022, 0.115]} />
          </mesh>
          {/* Stiefelschaft mit Schnürung */}
          <mesh position={[side * 0.1, 0.14, 0.38]} material={mats.shoe}>
            <cylinderGeometry args={[0.068, 0.07, 0.14, 12]} />
          </mesh>
          {[0.1, 0.14, 0.18].map((y) => (
            <mesh key={y} position={[side * 0.1, y, 0.448]} material={mats.sole}>
              <boxGeometry args={[0.03, 0.005, 0.004]} />
            </mesh>
          ))}
          {/* Sohle */}
          <mesh position={[side * 0.1, 0.012, 0.42]} scale={[1, 1, 1.6]} material={mats.sole}>
            <cylinderGeometry args={[0.068, 0.068, 0.02, 12]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Frisur: kurz, verwuschelt, Tolle vorne nach oben und hinten, hellere Spitzen. */
const QUIFF = [
  // [x, y, z, Neigung (− = nach hinten), seitlich, Länge, Dicke]
  [0, 0.135, 0.08, -0.5, 0, 0.12, 0.055],
  [-0.05, 0.132, 0.072, -0.6, 0.25, 0.105, 0.05],
  [0.05, 0.132, 0.072, -0.6, -0.25, 0.105, 0.05],
  [-0.088, 0.112, 0.045, -0.7, 0.6, 0.075, 0.042],
  [0.088, 0.112, 0.045, -0.7, -0.6, 0.075, 0.042],
  [-0.025, 0.145, 0.035, -1.05, 0.15, 0.09, 0.048],
  [0.03, 0.145, 0.03, -1.05, -0.12, 0.09, 0.048],
  [-0.075, 0.13, -0.005, -1.2, 0.5, 0.07, 0.04],
  [0.075, 0.13, -0.005, -1.2, -0.5, 0.07, 0.04],
  [0, 0.15, -0.05, -1.45, 0.05, 0.07, 0.042],
  [-0.05, 0.13, -0.09, -1.8, 0.35, 0.06, 0.036],
  [0.05, 0.13, -0.09, -1.8, -0.35, 0.06, 0.036],
];
export function AgentHair({ mats }) {
  return (
    <group>
      {/* kurzer Haaransatz: vorne hoch, hinten tief (keine Strähnen über den Augen) */}
      <mesh position={[0, 0.0, -0.012]} rotation={[-0.78, 0, 0]} scale={[1.0, 1.1, 1.07]} material={mats.agentHair}>
        <sphereGeometry args={[0.16, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.52]} />
      </mesh>
      {/* Strähnen und Tolle */}
      {QUIFF.map(([x, y, z, back, side, len, r], i) => (
        <group key={i} position={[x, y, z]} rotation={[back, 0, side]}>
          <mesh position={[0, len * 0.32, 0]} scale={[1, 1, 0.6]} material={mats.agentHair}>
            <coneGeometry args={[r, len * 0.64, 7]} />
          </mesh>
          <mesh position={[0, len * 0.78, 0]} scale={[1, 1, 0.6]} material={mats.agentHairTip}>
            <coneGeometry args={[r * 0.42, len * 0.32, 7]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Oberkörper der geheimen Figur (im Körper-Group, dreht sich mit). */
export function SkinBody({ id, mats }) {
  if (modelOf(id)) {
    return (
      <group>
        <ModelSkinPart id={id} group="body" mats={mats} />
        {/* Schultern: decken die Schnittkante zu den animierten Armen ab */}
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.2, 1.25, 0.04]} scale={[1, 1.1, 1.15]} material={mats.jacket}>
            <sphereGeometry args={[0.088, 14, 12]} />
          </mesh>
        ))}
      </group>
    );
  }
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
  if (modelOf(id)) return <ModelSkinPart id={id} group="head" mats={mats} />;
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
