import { useEffect, useState } from 'react';
import { socket, emitWithAck } from '../socket.js';
import { SKINS } from '../scene/skins.jsx';
import { makeFaceImage } from '../faceImage.js';

/** Geheimmenü (über die Flaschen an der Bar): eigene Figur wählen. Alle sehen die Wahl. */
export default function SecretMenu({ current, hasFace, onClose }) {
  const [file, setFile] = useState(null);
  const [crop, setCrop] = useState({ zoom: 1, offsetX: 0, offsetY: 0 });
  const [preview, setPreview] = useState(null);
  const [status, setStatus] = useState('');

  const choose = (skin) => {
    socket.emit('player:skin', { skin });
    onClose();
  };

  // Vorschau bei jeder Änderung neu berechnen
  useEffect(() => {
    if (!file) return undefined;
    let cancelled = false;
    makeFaceImage(file, crop)
      .then((url) => !cancelled && setPreview(url))
      .catch((e) => !cancelled && setStatus(e.message));
    return () => {
      cancelled = true;
    };
  }, [file, crop]);

  const applyFace = async () => {
    if (!preview) return;
    setStatus('Wird hochgeladen …');
    const res = await emitWithAck('player:face', { dataUrl: preview });
    if (res?.error) return setStatus(res.error);
    socket.emit('player:skin', { skin: null }); // Gesicht gibt es nur auf der normalen Figur
    onClose();
  };
  const removeFace = async () => {
    await emitWithAck('player:face', { dataUrl: null });
    setFile(null);
    setPreview(null);
    setStatus('Gesicht entfernt.');
  };
  const slider = (key, min, max, label) => (
    <label className="face-slider">
      <span className="muted">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={0.01}
        value={crop[key]}
        onChange={(e) => setCrop((c) => ({ ...c, [key]: Number(e.target.value) }))}
      />
    </label>
  );
  return (
    <div className="overlay modal-backdrop" onClick={onClose}>
      <div className="panel secret" onClick={(e) => e.stopPropagation()}>
        <div className="secret-head">
          <h2>Hinterzimmer</h2>
          <button className="small" onClick={onClose}>
            ✕
          </button>
        </div>
        <p className="muted">Du hast die richtigen Flaschen gefunden. Wähle deine Figur:</p>
        <section className="face-upload">
          <strong>Eigenes Gesicht</strong>
          <span className="muted">Ein Foto wird vorne auf den Kopf deiner normalen Figur gelegt. Alle am Tisch sehen es.</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              setStatus('');
              setPreview(null);
              setCrop({ zoom: 1, offsetX: 0, offsetY: 0 });
              setFile(e.target.files?.[0] ?? null);
              e.target.value = ''; // dieselbe Datei später erneut wählbar
            }}
          />
          {file && (
            <div className="face-editor">
              <div className="face-preview">{preview && <img src={preview} alt="Vorschau" />}</div>
              <div className="face-sliders">
                {slider('zoom', 1, 4, 'Zoom')}
                {slider('offsetX', -1, 1, 'Links / rechts')}
                {slider('offsetY', -1, 1, 'Hoch / runter')}
              </div>
            </div>
          )}
          <div className="buttons">
            {file && (
              <button className="primary" disabled={!preview} onClick={applyFace}>
                Gesicht übernehmen
              </button>
            )}
            {hasFace && (
              <button className="secondary" onClick={removeFace}>
                Gesicht entfernen
              </button>
            )}
          </div>
          {status && <span className="muted">{status}</span>}
        </section>

        <ul className="secret-list">
          <li>
            <button className={!current ? 'active' : ''} onClick={() => choose(null)}>
              <strong>Standard</strong>
              <span className="muted">Die normale Figur im Anzug.</span>
            </button>
          </li>
          {SKINS.map((s) => (
            <li key={s.id}>
              <button className={current === s.id ? 'active' : ''} onClick={() => choose(s.id)}>
                <strong>{s.name}</strong>
                <span className="tag">{s.style}</span>
                <span className="muted">{s.description}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
