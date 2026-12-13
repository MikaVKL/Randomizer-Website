import * as THREE from 'three';
import { TABLE_RADIUS, TABLE_BACK } from './layout.js';

const SERIF = 'Georgia, "Times New Roman", serif';

function toTexture(canvas) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Vierzackiger Stern mit nach innen gewölbten Seiten (wie auf der Rückseite). */
function drawStar(ctx, cx, cy, w, h, fill, stroke) {
  const pinch = 0.16;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - h);
  ctx.quadraticCurveTo(cx + w * pinch, cy - h * pinch, cx + w, cy);
  ctx.quadraticCurveTo(cx + w * pinch, cy + h * pinch, cx, cy + h);
  ctx.quadraticCurveTo(cx - w * pinch, cy + h * pinch, cx - w, cy);
  ctx.quadraticCurveTo(cx - w * pinch, cy - h * pinch, cx, cy - h);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(2, w * 0.08);
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

function drawCheck(ctx, cx, cy, size, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = size * 0.14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, size, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.45, cy + size * 0.02);
  ctx.lineTo(cx - size * 0.1, cy + size * 0.38);
  ctx.lineTo(cx + size * 0.5, cy - size * 0.35);
  ctx.stroke();
  ctx.restore();
}

function wrapLines(ctx, text, maxWidth) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = test;
      }
    }
    lines.push(line);
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Farbton pro Runde: Farben werden wie bei CSS hue-rotate() gedreht.
// (Pixelweise statt ctx.filter, weil nicht jeder Browser Canvas-Filter kann.)
// ---------------------------------------------------------------------------
function hueMatrix(deg) {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
  ];
}

function hueRotateCanvas(ctx, w, h, deg) {
  if (!deg) return;
  const m = hueMatrix(deg);
  const image = ctx.getImageData(0, 0, w, h);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    d[i] = m[0] * r + m[1] * g + m[2] * b;
    d[i + 1] = m[3] * r + m[4] * g + m[5] * b;
    d[i + 2] = m[6] * r + m[7] * g + m[8] * b;
  }
  ctx.putImageData(image, 0, 0);
}

/** Eine Farbe (#rrggbb) im Farbton drehen, z. B. für die Kartenkante. */
export function hueRotateColor(hex, deg) {
  const color = new THREE.Color(hex);
  if (!deg) return color;
  const m = hueMatrix(deg);
  const { r, g, b } = color.clone().convertLinearToSRGB();
  return new THREE.Color().setRGB(
    Math.min(1, Math.max(0, m[0] * r + m[1] * g + m[2] * b)),
    Math.min(1, Math.max(0, m[3] * r + m[4] * g + m[5] * b)),
    Math.min(1, Math.max(0, m[6] * r + m[7] * g + m[8] * b)),
    THREE.SRGBColorSpace,
  );
}

// Pro Farbton zwischengespeichert (meist nur die aktuelle Runde)
function cached(cache, key, make) {
  if (!cache.has(key)) {
    if (cache.size > 4) cache.delete(cache.keys().next().value);
    cache.set(key, make());
  }
  return cache.get(key);
}

let backImage;
const backTextures = new Map();
/** Rückseite: Grafik aus client/public/card-back.png, im Farbton der Runde. */
export function getCardBackTexture(hue = 0) {
  return cached(backTextures, hue, () => {
    const canvas = document.createElement('canvas');
    canvas.width = 691;
    canvas.height = 1024;
    const texture = toTexture(canvas);
    const draw = () => {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(backImage, 0, 0, canvas.width, canvas.height);
      hueRotateCanvas(ctx, canvas.width, canvas.height, hue);
      texture.needsUpdate = true;
    };
    if (!backImage) {
      backImage = new Image();
      backImage.src = '/card-back.png';
    }
    if (backImage.complete && backImage.naturalWidth) draw();
    else backImage.addEventListener('load', draw, { once: true });
    return texture;
  });
}

const glowTextures = new Map();
/** Weicher Lichtschein um eine Karte (wird additiv hinter die Karte gelegt). */
export function getCardGlowTexture(hue = 0) {
  return cached(glowTextures, hue, () => makeGlowTexture(hue));
}

function makeGlowTexture(hue) {
  const W = 256;
  const H = 360;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.shadowColor = 'rgba(170, 175, 255, 1)';
  ctx.shadowBlur = 38;
  ctx.fillStyle = 'rgba(170, 175, 255, 0.9)';
  roundRect(ctx, 46, 46, W - 92, H - 92, 18);
  ctx.fill();
  hueRotateCanvas(ctx, W, H, hue);
  return toTexture(canvas);
}

export function makeCardFaceTexture(card, hue = 0) {
  const W = 580;
  const H = 863;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const isImpostor = card.role === 'impostor';
  const accent = isImpostor ? '#ff5d5d' : '#8fe3a8';

  // Rahmen wie auf der Rückseite: heller Lavendel-Rand, dunkelblaue Fläche
  const frame = ctx.createLinearGradient(0, 0, W, H);
  frame.addColorStop(0, '#dcdcfa');
  frame.addColorStop(1, '#a9abe6');
  ctx.fillStyle = frame;
  roundRect(ctx, 0, 0, W, H, 34);
  ctx.fill();
  const inner = ctx.createRadialGradient(W / 2, H * 0.62, 40, W / 2, H / 2, H * 0.7);
  inner.addColorStop(0, '#26348a');
  inner.addColorStop(1, '#141a52');
  ctx.fillStyle = inner;
  roundRect(ctx, 34, 34, W - 68, H - 68, 20);
  ctx.fill();
  ctx.strokeStyle = 'rgba(190, 195, 255, 0.35)';
  ctx.lineWidth = 2;
  roundRect(ctx, 50, 50, W - 100, H - 100, 14);
  ctx.stroke();
  // Nur Rahmen und Fläche bekommen die Rundenfarbe; Rot/Grün der Rolle bleiben eindeutig.
  hueRotateCanvas(ctx, W, H, hue);

  // Symbol mit Leuchten
  ctx.save();
  ctx.shadowColor = accent;
  ctx.shadowBlur = 28;
  if (isImpostor) drawStar(ctx, W / 2, 270, 92, 140, 'rgba(255, 93, 93, 0.25)', accent);
  else drawCheck(ctx, W / 2, 270, 92, accent);
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = accent;
  let titleSize = 76;
  ctx.font = `bold ${titleSize}px ${SERIF}`;
  while (ctx.measureText(card.title).width > W - 140 && titleSize > 30) {
    titleSize -= 4;
    ctx.font = `bold ${titleSize}px ${SERIF}`;
  }
  ctx.save();
  ctx.shadowColor = accent;
  ctx.shadowBlur = 18;
  ctx.fillText(card.title, W / 2, 485);
  ctx.restore();

  // Buff = grün mit Plus, Debuff = rot mit Minus, ohne Effekt neutral
  const effectColor = { buff: '#7ee08f', debuff: '#ff8a7a' }[card.effectType] ?? '#b9bdf0';
  const effectSign = { buff: '+  ', debuff: '−  ' }[card.effectType] ?? '';
  ctx.fillStyle = effectColor;
  ctx.font = `bold 26px ${SERIF}`;
  ctx.fillText(effectSign + card.label.toUpperCase().split('').join(' '), W / 2, 565);
  ctx.fillRect(W / 2 - 90, 588, 180, 2);

  ctx.fillStyle = '#e8eaff';
  const hasTeam = Array.isArray(card.teammates);
  const box = { top: 610, bottom: hasTeam ? H - 135 : H - 75, width: W - 130 };
  let size = 32;
  let lines;
  for (; size >= 18; size -= 2) {
    ctx.font = `${size}px ${SERIF}`;
    lines = wrapLines(ctx, card.text, box.width);
    if (lines.length * size * 1.28 <= box.bottom - box.top) break;
  }
  const lineHeight = size * 1.28;
  const startY = box.top + (box.bottom - box.top - lines.length * lineHeight) / 2 + lineHeight / 2;
  lines.forEach((line, i) => ctx.fillText(line, W / 2, startY + i * lineHeight));

  // Mit-Impostoren (nur wenn der Host das eingeschaltet hat)
  if (hasTeam) {
    const team = card.teammates.length > 0 ? `Mit dir: ${card.teammates.join(', ')}` : 'Du bist der einzige Impostor.';
    ctx.fillStyle = 'rgba(255, 93, 93, 0.18)';
    roundRect(ctx, 70, H - 128, W - 140, 56, 12);
    ctx.fill();
    ctx.fillStyle = accent;
    let teamSize = 26;
    ctx.font = `bold ${teamSize}px ${SERIF}`;
    while (ctx.measureText(team).width > W - 170 && teamSize > 14) {
      teamSize -= 1;
      ctx.font = `bold ${teamSize}px ${SERIF}`;
    }
    ctx.fillText(team, W / 2, H - 100);
  }

  return toTexture(canvas);
}

/**
 * Filz mit Schriftzügen. Die UVs der ExtrudeGeometry sind Formkoordinaten in Metern,
 * daher wird die Textur per repeat/offset auf die Tischfläche gelegt.
 */
export function makeFeltTexture() {
  const R = TABLE_RADIUS;
  const PX = 465; // Pixel pro Meter
  const W = Math.round(2 * R * PX);
  const H = Math.round((R + TABLE_BACK) * PX);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#0f3a2a';
  ctx.fillRect(0, 0, W, H);
  const image = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 30;
    image.data[i] += n;
    image.data[i + 1] += n;
    image.data[i + 2] += n;
  }
  ctx.putImageData(image, 0, 0);

  // Vignette
  const cx = W / 2;
  const cy = TABLE_BACK * PX; // Mittelpunkt des Halbkreises
  const vignette = ctx.createRadialGradient(cx, cy, R * PX * 0.3, cx, cy, R * PX * 1.05);
  vignette.addColorStop(0, 'rgba(40, 120, 80, 0.18)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);

  // Blackjack-Layout (vom Dealer nach außen): großer Schriftzug, Regelzeile, Versicherungsband,
  // außen die Kartenfelder (die liegen als eigene Flächen auf dem Tisch, siehe Table.jsx).
  const GOLD_LINE = 'rgba(216, 180, 106, 0.6)';
  const GOLD_TEXT = 'rgba(232, 200, 130, 0.85)';
  const arc = (r, width) => {
    ctx.strokeStyle = GOLD_LINE;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(cx, cy, r * PX, 0.06 * Math.PI, 0.94 * Math.PI);
    ctx.stroke();
  };

  // Text entlang eines Bogens, mittig unten; wird verkleinert, bis er in maxAngle passt.
  const arcText = (text, radius, fontPx, spacing, { style = 'bold', color = GOLD_TEXT, maxAngle = 0.8 * Math.PI } = {}) => {
    let size = fontPx;
    const chars = [...text];
    let widths;
    let total;
    for (;;) {
      ctx.font = `${style} ${size}px ${SERIF}`;
      widths = chars.map((c) => ctx.measureText(c).width + spacing);
      total = widths.reduce((sum, w) => sum + w, 0);
      if (total / (radius * PX) <= maxAngle || size <= 14) break;
      size -= 2;
    }
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let theta = Math.PI / 2 + total / 2 / (radius * PX);
    chars.forEach((char, i) => {
      const step = widths[i] / (radius * PX);
      theta -= step / 2;
      ctx.save();
      ctx.translate(cx + Math.cos(theta) * radius * PX, cy + Math.sin(theta) * radius * PX);
      ctx.rotate(theta - Math.PI / 2);
      ctx.fillText(char, 0, 0);
      ctx.restore();
      theta -= step / 2;
    });
  };

  arcText('DER IMPOSTOR ZAHLT 3 ZU 2', 0.62, 64, 6, { maxAngle: 0.78 * Math.PI });
  arcText('Der Dealer muss bei 16 ziehen und bei 17 lächeln', 0.84, 30, 2, { style: 'italic', maxAngle: 0.7 * Math.PI });

  // Versicherungsband
  arc(1.0, 4);
  arc(1.26, 4);
  arcText('VERSICHERUNG ZAHLT NIX  •  KARTEN BITTE NICHT ANLECKEN  •  VERSICHERUNG ZAHLT NIX', 1.13, 34, 4, {
    maxAngle: 0.84 * Math.PI,
  });

  // äußere Linie hinter den Kartenfeldern
  arc(1.98, 5);
  arcText('WER LÜGT, ZAHLT DIE PIZZA', 2.08, 30, 6, { maxAngle: 0.5 * Math.PI, color: 'rgba(232, 200, 130, 0.55)' });

  // kleiner Stern beim Dealer
  drawStar(ctx, cx, cy + 0.3 * PX, 0.08 * PX, 0.12 * PX, null, 'rgba(216, 180, 106, 0.45)');

  const texture = toTexture(canvas);
  texture.repeat.set(1 / (2 * R), 1 / (R + TABLE_BACK));
  texture.offset.set(0.5, R / (R + TABLE_BACK));
  return texture;
}

/**
 * Kachelbare Faserstruktur für den Filz (als Bump- und Glanzvariation).
 * UVs der Tischplatte sind in Metern, daher wiederholt sich die Kachel per repeat.
 */
let fiberTexture = null;
export function getFeltFiberTexture() {
  if (fiberTexture) return fiberTexture;
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, S, S);
  // kurze, kreuz und quer liegende Fasern (an den Rändern gespiegelt, damit es kachelt)
  for (let i = 0; i < 2600; i += 1) {
    const x = Math.random() * S;
    const y = Math.random() * S;
    const a = Math.random() * Math.PI * 2;
    const len = 2 + Math.random() * 6;
    const v = Math.random() < 0.5 ? 255 : 0;
    ctx.strokeStyle = `rgba(${v},${v},${v},${0.12 + Math.random() * 0.18})`;
    ctx.lineWidth = 0.6 + Math.random() * 0.8;
    for (const dx of [-S, 0, S]) {
      for (const dy of [-S, 0, S]) {
        ctx.beginPath();
        ctx.moveTo(x + dx, y + dy);
        ctx.lineTo(x + dx + Math.cos(a) * len, y + dy + Math.sin(a) * len);
        ctx.stroke();
      }
    }
  }
  fiberTexture = new THREE.CanvasTexture(canvas);
  fiberTexture.wrapS = THREE.RepeatWrapping;
  fiberTexture.wrapT = THREE.RepeatWrapping;
  fiberTexture.repeat.set(7, 7);
  fiberTexture.anisotropy = 8;
  return fiberTexture;
}
