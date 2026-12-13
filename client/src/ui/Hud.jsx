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

  const isHost = room.hostId === playerId;
  const host = room.players.find((p) => p.id === room.hostId);
  const connectedCount = room.players.filter((p) => p.connected).length;
  const inRound = room.phase === 'dealt' && room.dealOrder.includes(playerId);
  const maxImpostors = Math.max(1, Math.min(MAX_IMPOSTORS, connectedCount - 1));
  const inviteLink = `${location.origin}/?room=${room.code}`;

  const deal = async () => {
    setError('');
    const res = await emitWithAck('round:deal');
    if (res?.error) setError(res.error);
  };
  const setImpostors = (n) => socket.emit('room:settings', { impostors: n });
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
              Runde {room.round} · {room.impostorCount} Impostor
            </div>
          )}
          <div className="status">{status}</div>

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
                <div className="stepper" title="Anzahl Impostoren">
                  <span className="muted">Impostoren</span>
                  <button
                    className="small"
                    disabled={room.settings.impostors <= 1}
                    onClick={() => setImpostors(room.settings.impostors - 1)}
                  >
                    −
                  </button>
                  <strong>{Math.min(room.settings.impostors, maxImpostors)}</strong>
                  <button
                    className="small"
                    disabled={room.settings.impostors >= maxImpostors}
                    onClick={() => setImpostors(room.settings.impostors + 1)}
                  >
                    +
                  </button>
                </div>
                {room.decks.length > 1 && (
                  <select
                    value={room.settings.deck ?? ''}
                    onChange={(e) => socket.emit('room:settings', { deck: e.target.value })}
                  >
                    {room.decks.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                )}
                <button className="secondary" onClick={() => setEditing(true)}>
                  Karten bearbeiten
                </button>
                <button
                  className={inRound && hasCard ? 'secondary' : 'primary'}
                  disabled={connectedCount < 2}
                  onClick={deal}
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
    </div>
  );
}
