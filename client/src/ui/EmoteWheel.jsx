// Gesten-Rad: R gedrückt halten, mit der Maus in eine Richtung wischen, loslassen = Geste.
// Solange das Rad offen ist, bleibt der Blick stehen.
// Auf Touch-Geräten öffnet ein kleiner Knopf das Rad; dort tippt man die Geste an.
import { useEffect, useRef, useState } from 'react';
import { EMOTES, sendEmote } from '../emotes.js';
import { fx } from '../fx.js';

const RADIUS = 96; // Abstand der Symbole vom Mittelpunkt (px)
const DEADZONE = 26; // so weit muss man wischen, bevor etwas ausgewählt wird
const STEP = (Math.PI * 2) / EMOTES.length;
// Winkel je Geste: 0 = oben, im Uhrzeigersinn
const angleOf = (i) => i * STEP;

export default function EmoteWheel() {
  const [wheel, setWheel] = useState(null); // { x, y, sel, tap }
  const mouse = useRef({ x: innerWidth / 2, y: innerHeight / 2 });
  const open = useRef(null);
  const closeRef = useRef(() => {});
  // Touch: Rad in der Bildmitte, Gesten antippen
  const openTap = () => {
    open.current = { x: innerWidth / 2, y: innerHeight / 2, cx: innerWidth / 2, cy: innerHeight / 2, sel: null, tap: true };
    fx.emoteWheel = true;
    setWheel(open.current);
  };
  const pick = (i) => {
    if (open.current) open.current = { ...open.current, sel: i };
    closeRef.current(true);
  };

  useEffect(() => {
    const isTyping = (t) =>
      t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
    const close = (send) => {
      const w = open.current;
      if (!w) return;
      open.current = null;
      fx.emoteWheel = false;
      fx.lookGlideUntil = performance.now() + 700;
      setWheel(null);
      if (send && w.sel != null) sendEmote(EMOTES[w.sel].type);
    };
    const onMove = (e) => {
      mouse.current = { x: e.clientX, y: e.clientY };
      const w = open.current;
      if (!w) return;
      const dx = e.clientX - w.x;
      const dy = e.clientY - w.y;
      let sel = w.sel;
      if (Math.hypot(dx, dy) > DEADZONE) {
        const a = (Math.atan2(dx, -dy) + Math.PI * 2) % (Math.PI * 2);
        sel = Math.round(a / STEP) % EMOTES.length;
      } else if (Math.hypot(dx, dy) < DEADZONE * 0.5) sel = null;
      if (sel !== w.sel) {
        open.current = { ...w, sel };
        setWheel(open.current);
      }
    };
    const onDown = (e) => {
      if (e.code !== 'KeyR' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      e.preventDefault();
      // Auswahl zählt ab der echten Mausposition, angezeigt wird das Rad ganz im Bild
      const { x, y } = mouse.current;
      const m = 150;
      open.current = {
        x,
        y,
        cx: Math.min(innerWidth - m, Math.max(m, x)),
        cy: Math.min(innerHeight - m, Math.max(m, y)),
        sel: null,
      };
      fx.emoteWheel = true;
      setWheel(open.current);
    };
    const onUp = (e) => {
      if (e.code === 'KeyR') close(true);
    };
    const onBlur = () => close(false);
    closeRef.current = close;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
      fx.emoteWheel = false;
    };
  }, []);

  if (!wheel) {
    return (
      <button className="emote-open" title="Gesten" aria-label="Gesten" onClick={openTap}>
        👋
      </button>
    );
  }
  const sel = wheel.sel;
  return (
    <>
    {wheel.tap && <div className="emote-wheel-backdrop" onClick={() => closeRef.current(false)} />}
    <div className={`emote-wheel ${wheel.tap ? 'tap' : ''}`} style={{ left: wheel.cx, top: wheel.cy }}>
      <svg className="emote-wheel-ring" viewBox="-150 -150 300 300" width="300" height="300">
        <circle r="138" className="ring-bg" />
        {sel != null && (
          <path
            className="ring-sel"
            d={sector(angleOf(sel) - STEP / 2, angleOf(sel) + STEP / 2, 48, 138)}
          />
        )}
        <circle r="46" className="ring-hole" />
      </svg>
      {EMOTES.map((e, i) => (
        <div
          key={e.type}
          onClick={wheel.tap ? () => pick(i) : undefined}
          className={`emote-wheel-item ${sel === i ? 'active' : ''}`}
          style={{ transform: `translate(-50%, -50%) translate(${Math.sin(angleOf(i)) * RADIUS}px, ${-Math.cos(angleOf(i)) * RADIUS}px)` }}
        >
          {e.icon}
        </div>
      ))}
      <div className="emote-wheel-label">{sel != null ? EMOTES[sel].label : wheel.tap ? 'Antippen …' : 'Wischen …'}</div>
    </div>
    </>
  );
}

// Kreisring-Ausschnitt als SVG-Pfad (Winkel: 0 = oben, im Uhrzeigersinn)
function sector(a0, a1, r0, r1) {
  const p = (a, r) => `${(Math.sin(a) * r).toFixed(1)} ${(-Math.cos(a) * r).toFixed(1)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M ${p(a0, r1)} A ${r1} ${r1} 0 ${large} 1 ${p(a1, r1)} L ${p(a1, r0)} A ${r0} ${r0} 0 ${large} 0 ${p(a0, r0)} Z`;
}
