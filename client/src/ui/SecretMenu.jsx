import { socket } from '../socket.js';
import { SKINS } from '../scene/skins.jsx';

/** Geheimmenü (über die Flaschen an der Bar): eigene Figur wählen. Alle sehen die Wahl. */
export default function SecretMenu({ current, onClose }) {
  const choose = (skin) => {
    socket.emit('player:skin', { skin });
    onClose();
  };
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
