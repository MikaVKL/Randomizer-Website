import { useState } from 'react';
import { socket, emitWithAck } from '../socket.js';
import DeckEditor from './DeckEditor.jsx';

const MAX_IMPOSTORS = 5;

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt('Link kopieren:', text);
    return false;
  }
}

export default function Hud({ room, playerId, hasCard, cardReady, held, flippedOnce, onTogglePeek, onFlip, onLeave }) {
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const isHost = room.hostId === playerId;
  const host = room.players.find((p) => p.id === room.hostId);
  const connectedCount = room.players.filter((p) => p.connected).length;
  const inRound = room.phase === 'dealt' && room.dealOrder.includes(playerId);
  const { impostorMin, impostorMax, revealTeammates } = room.settings;
  // Mehr als Spieler - 1 geht nicht; der Server begrenzt beim Austeilen genauso.
  const cap = Math.max(1, Math.min(MAX_IMPOSTORS, connectedCount - 1));
  const shownMax = Math.min(impostorMax, cap);
  const shownMin = Math.min(impostorMin, shownMax);
  const impostorText =
    shownMin === shownMax
      ? `${shownMax} ${shownMax === 1 ? 'Impostor' : 'Impostoren'}`
      : `${shownMin}–${shownMax} Impostoren (geheim)`;
  const inviteLink = `${location.origin}/?room=${room.code}`;

  const deal = async () => {
    setError('');
    setConfirming(false);
    const res = await emitWithAck('round:deal');
    if (res?.error) setError(res.error);
  };
  const setSettings = (patch) => socket.emit('room:settings', patch);
  // Läuft schon eine Runde, erst nachfragen.
  const requestDeal = () => (room.phase === 'dealt' ? setConfirming(true) : deal());
  const copyLink = async () => {
    if (await copyText(inviteLink)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  let status;
  if (room.phase === 'lobby') {
    status = isHost ? 'Alle da? Dann teil die Karten aus.' : `Warte, bis ${host?.name ?? 'der Host'} austeilt …`;
  } else if (!inRound) {
    status = 'Diese Runde läuft schon. Ab der nächsten bist du dabei.';
  } else if (!cardReady) {
    status = 'Der Dealer teilt aus …';
  } else {
    status = !held
      ? 'Klick auf deine Karte (oder Leertaste), um sie aufzunehmen.'
      : flippedOnce
        ? 'Lass niemanden mitlesen.'
        : 'Ziehen zum Umdrehen (oder F).';
  }

  return (
    <div className="hud">
      <div className="hud-top">
        <div className="panel room-tag">
          <span className="muted">Tisch</span>
          <strong className="code">{room.code}</strong>
          <button className="small" onClick={copyLink}>
            {copied ? 'Kopiert!' : 'Einladungslink'}
          </button>
        </div>
        <button className="small ghost" onClick={onLeave}>
          Verlassen
        </button>
      </div>

      <div className="panel players">
        <div className="muted">Am Tisch ({connectedCount})</div>
        <ul>
          {room.players.map((p) => (
            <li key={p.id} className={p.connected ? '' : 'offline'}>
              {p.id === room.hostId && <span title="Host">👑 </span>}
              {p.name}
              {p.id === playerId && <span className="muted"> (du)</span>}
              {!p.connected && <span className="muted"> · weg</span>}
            </li>
          ))}
        </ul>
      </div>

      <div className="hud-bottom">
        <div className="panel controls">
          {room.phase === 'dealt' && (
            <div className="muted round-info">
              Runde {room.round} · {impostorText}
              {revealTeammates && ' · Impostoren kennen sich'}
            </div>
          )}
          <div className="status">{status}</div>

          {isHost && settingsOpen && !held && (
            <div className="round-settings">
              <Stepper
                label="Impostoren min."
                value={shownMin}
                min={0}
                max={cap}
                onChange={(v) => setSettings({ impostorMin: v })}
              />
              <Stepper
                label="max."
                value={shownMax}
                min={0}
                max={cap}
                onChange={(v) => setSettings({ impostorMax: v })}
              />
              <label className="check" title="Wer Impostor ist, sieht auf seiner Karte die anderen Impostoren">
                <input
                  type="checkbox"
                  checked={revealTeammates}
                  onChange={(e) => setSettings({ revealTeammates: e.target.checked })}
                />
                Impostoren sehen sich gegenseitig
              </label>
              {room.decks.length > 1 && (
                <select value={room.settings.deck ?? ''} onChange={(e) => setSettings({ deck: e.target.value })}>
                  {room.decks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="muted hint">
                Liegen Min. und Max. auseinander, würfelt der Dealer die Anzahl jede Runde neu. Niemand erfährt sie.
              </div>
            </div>
          )}

          <div className="buttons">
            {inRound && hasCard && (
              <>
                {held && (
                  <button className="secondary" onClick={onFlip}>
                    Umdrehen
                  </button>
                )}
                <button className="primary" disabled={!cardReady} onClick={onTogglePeek}>
                  {held ? 'Karte ablegen' : 'Karte aufnehmen'}
                </button>
              </>
            )}
            {isHost && (
              <>
                <button className={`secondary ${settingsOpen ? 'active' : ''}`} onClick={() => setSettingsOpen((v) => !v)}>
                  Einstellungen
                </button>
                <button className="secondary" onClick={() => setEditing(true)}>
                  Karten bearbeiten
                </button>
                <button
                  className={inRound && hasCard ? 'secondary' : 'primary'}
                  disabled={connectedCount < 2}
                  onClick={requestDeal}
                >
                  {room.phase === 'lobby' ? 'Karten austeilen' : 'Neu austeilen'}
                </button>
              </>
            )}
          </div>
          {isHost && connectedCount < 2 && <div className="muted hint">Mindestens 2 Spieler nötig.</div>}
          {error && <div className="error">{error}</div>}
        </div>
      </div>
      {editing && isHost && <DeckEditor room={room} onClose={() => setEditing(false)} />}
      {confirming && (
        <div className="overlay modal-backdrop" onClick={() => setConfirming(false)}>
          <div className="panel confirm" onClick={(e) => e.stopPropagation()}>
            <h2>Neu austeilen?</h2>
            <p className="muted">Die aktuelle Runde endet und alle bekommen neue Karten.</p>
            <div className="buttons">
              <button className="secondary" onClick={() => setConfirming(false)} autoFocus>
                Abbrechen
              </button>
              <button className="primary" onClick={deal}>
                Ja, neu austeilen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stepper({ label, value, min, max, onChange }) {
  return (
    <div className="stepper">
      <span className="muted">{label}</span>
      <button className="small" disabled={value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <strong>{value}</strong>
      <button className="small" disabled={value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}
