// Aufruf: node scripts/obj-to-skin.mjs <modell.obj> client/public/models/import-figur.glb
// Die Maße unten (Kopfmitte, Hüfte, Knie, Teilnamen) passen zum ersten importierten Modell.
// Bereitet das hochgeladene OBJ für den Tisch auf: Y oben, Arme ab Schulter weg (die Figur nutzt die
// animierten Standardarme), Hände weg, Beine in Sitzhaltung gebogen, Teile nach Kopf/Körper/Beinen getrennt.
import fs from 'fs';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const [, , input, output] = process.argv;
const obj = new OBJLoader().parse(fs.readFileSync(input, 'utf8'));

const S = 0.0316;          // Modelleinheit -> Meter
const XS = 0.8;            // Körper etwas schmaler, damit die Standardarme an der Schulter sitzen
const HEAD_C = 69.5;       // Kopfmitte (Modell-y)
const Z0 = 3.2;            // Rumpf nach vorne schieben (Mitte auf z = 0)
const HEAD_Y = 1.55;
const HIP = 42, KNEE = 23; // Gelenke (Modell-y)
const K_THIGH = 0.7, K_SHIN = 0.95;
const SPLIT = 45.5;        // Dreiecke darunter gehören zu den Beinen
const ARM_X = 9.5, ARM_Y = 56;

const PART = {
  leonmesh_15: 'hair', leonmesh_12: 'face', leonmesh_14: 'shirt', leonmesh_10: 'jacket',
  leonmesh_09: 'trousers', leonmesh_13: 'gear', leonmesh_16: 'strap', leonmesh_11: null, // Hände: Standardhände
};
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rotX = (p, cy, cz, a) => { const dy = p[1] - cy, dz = p[2] - cz, c = Math.cos(a), s = Math.sin(a); p[1] = cy + dy * c - dz * s; p[2] = cz + dy * s + dz * c; };

// Beine: in der Länge stauchen (Spielzeug-Proportionen) und in Sitzhaltung biegen
const kneeC = HIP - (HIP - KNEE) * K_THIGH;
function legPose(p) {
  if (p[1] < HIP) p[1] = p[1] >= KNEE ? HIP - (HIP - p[1]) * K_THIGH : kneeC - (KNEE - p[1]) * K_SHIN;
  const y0 = p[1];
  rotX(p, kneeC, -2.5, (Math.PI / 2) * (1 - smooth(kneeC - 1.5, kneeC + 1.5, y0)));
  rotX(p, HIP, -2.5, (-Math.PI / 2) * (1 - smooth(HIP - 3, HIP + 2, y0)));
}

const out = {}; // name -> [floats]
const outUv = {}; // name -> [floats] (UVs wie im OBJ, v nach oben)
for (const mesh of obj.children) {
  const part = PART[mesh.name];
  if (!part) continue;
  const pos = mesh.geometry.attributes.position;
  const uv = mesh.geometry.attributes.uv;
  const v = (i) => [pos.getX(i), pos.getZ(i), -pos.getY(i)]; // Z oben -> Y oben, Blick nach +z
  for (let i = 0; i < pos.count; i += 3) {
    const tri = [v(i), v(i + 1), v(i + 2)];
    if (tri.some((p) => Math.abs(p[0]) > ARM_X && p[1] > ARM_Y)) continue; // Arm
    const cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
    const head = part === 'hair' || part === 'face';
    const group = head ? 'head' : cy < SPLIT ? 'legs' : 'body';
    const key = `${group}_${part}`;
    (out[key] ??= []);
    (outUv[key] ??= []);
    for (let k = 0; k < 3; k++) outUv[key].push(uv ? uv.getX(i + k) : 0, uv ? uv.getY(i + k) : 0);
    for (const p of tri) {
      if (group !== 'head') legPose(p);
      const x = p[0] * S * (head ? 1 : XS);
      const y = head ? (p[1] - HEAD_C) * S : HEAD_Y + (p[1] - HEAD_C) * S;
      const z = (p[2] + Z0) * S;
      out[key].push(x, y, z);
    }
  }
}

// --- minimaler GLB-Schreiber (POSITION, NORMAL, Indizes) ---
const json = { asset: { version: '2.0', generator: 'impostor-table convert' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [] };
const chunks = []; let offset = 0;
const addView = (typed, target) => {
  const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
  const pad = (4 - (buf.length % 4)) % 4;
  json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, target });
  chunks.push(buf, Buffer.alloc(pad)); offset += buf.length + pad;
  return json.bufferViews.length - 1;
};
const stats = {};
for (const [name, arr] of Object.entries(out)) {
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(outUv[name], 2));
  g = mergeVertices(g, 1e-4);
  g.computeVertexNormals();
  const p = g.attributes.position.array, n = g.attributes.normal.array, t = g.attributes.uv.array, idx = Uint32Array.from(g.index.array);
  g.computeBoundingBox();
  const bb = g.boundingBox;
  json.accessors.push({ bufferView: addView(new Float32Array(p), 34962), componentType: 5126, count: p.length / 3, type: 'VEC3', min: bb.min.toArray(), max: bb.max.toArray() });
  json.accessors.push({ bufferView: addView(new Float32Array(n), 34962), componentType: 5126, count: n.length / 3, type: 'VEC3' });
  json.accessors.push({ bufferView: addView(new Float32Array(t), 34962), componentType: 5126, count: t.length / 2, type: 'VEC2' });
  json.accessors.push({ bufferView: addView(idx, 34963), componentType: 5125, count: idx.length, type: 'SCALAR' });
  const a = json.accessors.length;
  json.meshes.push({ name, primitives: [{ attributes: { POSITION: a - 4, NORMAL: a - 3, TEXCOORD_0: a - 2 }, indices: a - 1 }] });
  json.nodes.push({ name, mesh: json.meshes.length - 1 });
  json.scenes[0].nodes.push(json.nodes.length - 1);
  stats[name] = { tris: idx.length / 3, y: [bb.min.y.toFixed(3), bb.max.y.toFixed(3)], z: [bb.min.z.toFixed(3), bb.max.z.toFixed(3)], x: [bb.min.x.toFixed(3), bb.max.x.toFixed(3)] };
}
const bin = Buffer.concat(chunks);
json.buffers.push({ byteLength: bin.length });
let js = Buffer.from(JSON.stringify(json));
js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
const ch = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
fs.writeFileSync(output, Buffer.concat([header, ch(js.length, 0x4e4f534a), js, ch(bin.length, 0x004e4942), bin]));
console.table(stats);
console.log('bytes', fs.statSync(output).size);
