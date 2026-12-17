import { useEffect, useMemo, useRef, useState } from 'react';
import { onBrick } from '../pokerEvents.js';
import { sfx } from '../sound.js';

// Gag: ein viel zu echter Ziegelstein fliegt auf den Bildschirm zu, das "Glas" springt.
const FLIGHT_MS = 550; // passt zum Aufprall im Geräusch
const SHOW_MS = 2600;

let brickUrl = null;
/** Ziegel mit drei Löchern, einmal auf ein Canvas gemalt (Licht, Körnung, abgeschlagene Kanten). */
function getBrickUrl() {
  if (brickUrl) return brickUrl;
  const W = 900;
  const H = 520;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const A = [70, 300];
  const B = [790, 300];
  const C = [790, 450];
  const D = [70, 450];
  const A2 = [175, 120];
  const B2 = [880, 120];
  const C2 = [880, 268];
  const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  // Kante mit kleinen Macken
  const roughPath = (pts) => {
    g.beginPath();
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      for (let k = 0; k < 14; k++) {
        const [x, y] = lerp(p, q, k / 14);
        const j = k === 0 ? 0 : (rnd() - 0.5) * 7;
        if (i === 0 && k === 0) g.moveTo(x, y);
        else g.lineTo(x + j, y + j * 0.6);
      }
    });
    g.closePath();
  };
  const face = (pts, c1, c2, from, to) => {
    roughPath(pts);
    const gr = g.createLinearGradient(from[0], from[1], to[0], to[1]);
    gr.addColorStop(0, c1);
    gr.addColorStop(1, c2);
    g.fillStyle = gr;
    g.fill();
    // Körnung: viele kleine helle und dunkle Punkte, ein paar Poren
    g.save();
    roughPath(pts);
    g.clip();
    for (let i = 0; i < 9000; i++) {
      const x = rnd() * W;
      const y = rnd() * H;
      const dark = rnd() < 0.55;
      g.fillStyle = dark ? `rgba(40,12,5,${0.08 + rnd() * 0.18})` : `rgba(255,190,150,${0.05 + rnd() * 0.12})`;
      const r = rnd() * 1.6 + 0.3;
      g.fillRect(x, y, r, r);
    }
    for (let i = 0; i < 70; i++) {
      g.beginPath();
      g.ellipse(rnd() * W, rnd() * H, 1 + rnd() * 3.5, 1 + rnd() * 2.5, rnd() * 3, 0, Math.PI * 2);
      g.fillStyle = `rgba(35,10,4,${0.25 + rnd() * 0.3})`;
      g.fill();
    }
    // Mörtelstaub
    for (let i = 0; i < 25; i++) {
      g.beginPath();
      g.ellipse(rnd() * W, rnd() * H, 6 + rnd() * 26, 3 + rnd() * 10, rnd() * 3, 0, Math.PI * 2);
      g.fillStyle = `rgba(215,200,180,${0.04 + rnd() * 0.06})`;
      g.fill();
    }
    g.restore();
  };
  // Oberseite (groß, hell), Vorderseite, rechte Seite
  face([A, B, B2, A2], '#c26a49', '#a14d33', A2, B);
  face([D, C, B, A], '#93432c', '#6f3020', A, D);
  face([B, C, C2, B2], '#6d2e1f', '#4e1f15', B2, C);
  // Kanten leicht hervorheben
  g.strokeStyle = 'rgba(255,200,170,0.25)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(...A);
  g.lineTo(...B);
  g.lineTo(...B2);
  g.stroke();
  // Drei Löcher in der Oberseite (perspektivisch)
  const P = (u, v) => [A[0] + (B[0] - A[0]) * u + (A2[0] - A[0]) * v, A[1] + (B[1] - A[1]) * u + (A2[1] - A[1]) * v];
  for (const cu of [0.24, 0.5, 0.76]) {
    const hole = (du, dv) => {
      g.beginPath();
      const n = 40;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        // abgerundetes Rechteck (Superellipse)
        const cx = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.45;
        const cy = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.45;
        const [x, y] = P(cu + cx * du, 0.5 + cy * dv);
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.closePath();
    };
    hole(0.085, 0.3);
    const [hx, hy] = P(cu, 0.5);
    const gr = g.createLinearGradient(hx, hy - 60, hx, hy + 40);
    gr.addColorStop(0, '#2a0d06');
    gr.addColorStop(0.55, '#14060a');
    gr.addColorStop(1, '#5a2416');
    g.fillStyle = gr;
    g.fill();
    // Innenwand vorne (beleuchtet)
    g.save();
    hole(0.085, 0.3);
    g.clip();
    g.beginPath();
    g.ellipse(hx + 10, hy + 40, 90, 34, -0.15, 0, Math.PI * 2);
    g.fillStyle = 'rgba(150,60,38,0.55)';
    g.fill();
    g.restore();
    hole(0.085, 0.3);
    g.strokeStyle = 'rgba(60,18,8,0.8)';
    g.lineWidth = 3;
    g.stroke();
  }
  brickUrl = c.toDataURL('image/png');
  return brickUrl;
}

/** Risse im "Glas" um den Aufprallpunkt (Prozent des Bildschirms). */
function makeCracks(cx, cy) {
  const lines = [];
  const rays = 11 + Math.floor(Math.random() * 5);
  for (let i = 0; i < rays; i++) {
    let a = (i / rays) * Math.PI * 2 + Math.random() * 0.4;
    let x = cx;
    let y = cy;
    let len = 0;
    const max = 30 + Math.random() * 45;
    let d = `M${x} ${y}`;
    while (len < max) {
      const step = 3 + Math.random() * 6;
      a += (Math.random() - 0.5) * 0.5;
      x += Math.cos(a) * step;
      y += Math.sin(a) * step * 1.3;
      len += step;
      d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
      if (Math.random() < 0.18) {
        const b = a + (Math.random() < 0.5 ? 0.8 : -0.8);
        const bl = 4 + Math.random() * 10;
        lines.push(`M${x.toFixed(1)} ${y.toFixed(1)} L${(x + Math.cos(b) * bl).toFixed(1)} ${(y + Math.sin(b) * bl * 1.3).toFixed(1)}`);
      }
    }
    lines.push(d);
  }
  // Ringe ums Einschlagloch
  for (const r of [3, 7, 12]) {
    let d = '';
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const rr = r * (0.8 + Math.random() * 0.4);
      d += `${i ? ' L' : 'M'}${(cx + Math.cos(a) * rr).toFixed(1)} ${(cy + Math.sin(a) * rr * 1.3).toFixed(1)}`;
    }
    lines.push(d);
  }
  return lines;
}

export default function BrickThrow() {
  const [shot, setShot] = useState(null); // { key, cx, cy }
  const img = useRef();
  useEffect(
    () =>
      onBrick(() => {
        setShot({ key: Date.now(), cx: 40 + Math.random() * 20, cy: 38 + Math.random() * 18 });
      }),
    [],
  );
  useEffect(() => {
    if (!shot) return undefined;
    sfx.brick();
    const el = img.current;
    // Anflug: klein und weit weg, dreht sich, wird mit Bewegungsunschärfe riesig
    el?.animate(
      [
        { transform: 'translate(-50%, -50%) translate(18vw, -6vh) scale(0.04) rotate(-28deg)', filter: 'blur(0px)', opacity: 1 },
        { transform: 'translate(-50%, -50%) translate(6vw, -2vh) scale(0.35) rotate(-14deg)', filter: 'blur(1px)', offset: 0.55 },
        { transform: 'translate(-50%, -50%) scale(2.2) rotate(4deg)', filter: 'blur(6px)', opacity: 1 },
      ],
      { duration: FLIGHT_MS, easing: 'cubic-bezier(0.55, 0, 0.9, 0.5)', fill: 'forwards' },
    );
    // nach dem Aufprall fällt der Ziegel weg
    const drop = setTimeout(() => {
      el?.animate(
        [
          { transform: 'translate(-50%, -50%) scale(2.2) rotate(4deg)', filter: 'blur(2px)', opacity: 1 },
          { transform: 'translate(-50%, -50%) translate(0, 120vh) scale(1.6) rotate(40deg)', filter: 'blur(4px)', opacity: 1 },
        ],
        { duration: 700, easing: 'cubic-bezier(0.5, 0, 1, 1)', fill: 'forwards' },
      );
      document.body.classList.add('brick-shake');
      setTimeout(() => document.body.classList.remove('brick-shake'), 450);
    }, FLIGHT_MS + 90);
    const end = setTimeout(() => setShot(null), SHOW_MS);
    return () => {
      clearTimeout(drop);
      clearTimeout(end);
      document.body.classList.remove('brick-shake');
    };
  }, [shot]);
  const cracks = useMemo(() => (shot ? makeCracks(shot.cx, shot.cy) : []), [shot]);
  if (!shot) return null;
  return (
    <div className="brick-layer" key={shot.key}>
      <svg className="brick-cracks" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ animationDelay: `${FLIGHT_MS}ms` }}>
        {cracks.map((d, i) => (
          <path key={`s${i}`} d={d} className="crack-shadow" />
        ))}
        {cracks.map((d, i) => (
          <path key={i} d={d} className="crack" />
        ))}
      </svg>
      <img
        ref={img}
        className="brick-img"
        src={getBrickUrl()}
        alt=""
        draggable={false}
        style={{ left: `${shot.cx}%`, top: `${shot.cy}%` }}
      />
    </div>
  );
}
