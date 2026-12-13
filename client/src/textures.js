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

function drawTrefoil(ctx, cx, cy, size, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.16, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 3; i++) {
    const start = -Math.PI / 2 - Math.PI / 6 + (i * 2 * Math.PI) / 3;
    ctx.beginPath();
    ctx.arc(cx, cy, size, start, start + Math.PI / 3);
    ctx.arc(cx, cy, size * 0.27, start + Math.PI / 3, start, true);
    ctx.closePath();
    ctx.fill();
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

let backTexture;
export function getCardBackTexture() {
  if (backTexture) return backTexture;
  const W = 512;
  const H = 722;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f1e8d6';
  roundRect(ctx, 0, 0, W, H, 34);
  ctx.fill();
  ctx.fillStyle = '#5a1414';
  roundRect(ctx, 22, 22, W - 44, H - 44, 22);
  ctx.fill();

  ctx.save();
  roundRect(ctx, 22, 22, W - 44, H - 44, 22);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255, 210, 150, 0.13)';
  ctx.lineWidth = 6;
  for (let i = -H; i < W + H; i += 30) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + H, H);
    ctx.moveTo(i + H, 0);
    ctx.lineTo(i, H);
    ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = '#d8b46a';
  ctx.lineWidth = 5;
  roundRect(ctx, 44, 44, W - 88, H - 88, 16);
  ctx.stroke();

  ctx.fillStyle = '#5a1414';
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, 118, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#d8b46a';
  ctx.lineWidth = 6;
  ctx.stroke();
  drawTrefoil(ctx, W / 2, H / 2, 92, '#d8b46a');

  backTexture = toTexture(canvas);
  return backTexture;
}

export function makeCardFaceTexture(card) {
  const W = 512;
  const H = 722;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const isImpostor = card.role === 'impostor';
  const accent = isImpostor ? '#a3201a' : '#2e6b3c';

  ctx.fillStyle = '#f4ecdc';
  roundRect(ctx, 0, 0, W, H, 34);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 8;
  roundRect(ctx, 22, 22, W - 44, H - 44, 22);
  ctx.stroke();

  // Eckzeichen wie bei Spielkarten
  const corner = (x, y, rotation) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    if (isImpostor) drawTrefoil(ctx, 0, 0, 26, accent);
    else drawCheck(ctx, 0, 0, 20, accent);
    ctx.restore();
  };
  corner(70, 72, 0);
  corner(W - 70, H - 72, Math.PI);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = accent;
  let titleSize = 74;
  ctx.font = `bold ${titleSize}px ${SERIF}`;
  while (ctx.measureText(card.title).width > W - 150 && titleSize > 30) {
    titleSize -= 4;
    ctx.font = `bold ${titleSize}px ${SERIF}`;
  }
  ctx.fillText(card.title, W / 2, 150);

  if (isImpostor) drawTrefoil(ctx, W / 2, 285, 78, accent);
  else drawCheck(ctx, W / 2, 285, 64, accent);

  // Buff = grün mit Plus, Debuff = rot mit Minus, ohne Effekt neutral
  const effectColor = { buff: '#2e7d32', debuff: '#b3261e' }[card.effectType] ?? '#6d5d48';
  const effectSign = { buff: '+  ', debuff: '−  ' }[card.effectType] ?? '';
  ctx.fillStyle = effectColor;
  ctx.font = `bold 28px ${SERIF}`;
  ctx.fillText(effectSign + card.label.toUpperCase().split('').join(' '), W / 2, 405);
  ctx.fillRect(W / 2 - 90, 428, 180, 3);

  ctx.fillStyle = '#2a211a';
  const box = { top: 455, bottom: H - 70, width: W - 120 };
  let size = 34;
  let lines;
  for (; size >= 18; size -= 2) {
    ctx.font = `${size}px ${SERIF}`;
    lines = wrapLines(ctx, card.text, box.width);
    if (lines.length * size * 1.28 <= box.bottom - box.top) break;
  }
  const lineHeight = size * 1.28;
  const startY = box.top + (box.bottom - box.top - lines.length * lineHeight) / 2 + lineHeight / 2;
  lines.forEach((line, i) => ctx.fillText(line, W / 2, startY + i * lineHeight));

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
    const n = (Math.random() - 0.5) * 18;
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

  ctx.strokeStyle = 'rgba(216, 180, 106, 0.55)';
  ctx.lineWidth = 5;
  for (const r of [1.05, 1.95]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * PX, 0.08 * Math.PI, 0.92 * Math.PI);
    ctx.stroke();
  }

  const arcText = (text, radius, fontPx, spacing) => {
    ctx.font = `bold ${fontPx}px ${SERIF}`;
    ctx.fillStyle = 'rgba(232, 200, 130, 0.8)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const chars = [...text];
    const widths = chars.map((c) => ctx.measureText(c).width + spacing);
    const total = widths.reduce((a, b) => a + b, 0);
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
  arcText('DER DEALER SIEHT ALLES  •  DER IMPOSTOR NIMMT ALLES', 1.32, 54, 6);
  arcText('VERTRAU NIEMANDEM', 0.78, 46, 10);

  drawTrefoil(ctx, cx, cy + 0.32 * PX, 0.2 * PX, 'rgba(216, 180, 106, 0.35)');

  const texture = toTexture(canvas);
  texture.repeat.set(1 / (2 * R), 1 / (R + TABLE_BACK));
  texture.offset.set(0.5, R / (R + TABLE_BACK));
  return texture;
}
