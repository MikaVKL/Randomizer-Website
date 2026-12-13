// Bereitet ein Foto für das eigene Gesicht vor: mittig quadratisch zuschneiden, verkleinern
// und mit einem weichen ovalen Rand versehen, damit es sich in den Kopf einfügt.
const SIZE = 192;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Das Bild konnte nicht gelesen werden.'));
    };
    img.src = url;
  });
}

/**
 * @param {File} file
 * @param {{ zoom?: number, offsetX?: number, offsetY?: number }} crop
 *   zoom >= 1 vergrößert den Ausschnitt, offsetX/Y (-1..1) verschieben ihn
 */
export async function makeFaceImage(file, { zoom = 1, offsetX = 0, offsetY = 0 } = {}) {
  const img = await loadImage(file);
  const side = Math.min(img.naturalWidth, img.naturalHeight) / zoom;
  const sx = (img.naturalWidth - side) / 2 + offsetX * ((img.naturalWidth - side) / 2 || side * 0.25);
  const sy = (img.naturalHeight - side) / 2 + offsetY * ((img.naturalHeight - side) / 2 || side * 0.25);

  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, sx, sy, side, side, 0, 0, SIZE, SIZE);

  // Weicher ovaler Rand
  const mask = document.createElement('canvas');
  mask.width = SIZE;
  mask.height = SIZE;
  const m = mask.getContext('2d');
  m.translate(SIZE / 2, SIZE / 2);
  m.scale(0.86, 1);
  const g = m.createRadialGradient(0, 0, SIZE * 0.36, 0, 0, SIZE * 0.5);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  m.fillStyle = g;
  m.beginPath();
  m.arc(0, 0, SIZE * 0.5, 0, Math.PI * 2);
  m.fill();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0);

  // WebP ist klein und kann Transparenz; Browser ohne WebP-Export liefern automatisch PNG.
  let dataUrl = canvas.toDataURL('image/webp', 0.85);
  if (!dataUrl.startsWith('data:image/webp')) dataUrl = canvas.toDataURL('image/png');
  return dataUrl;
}
