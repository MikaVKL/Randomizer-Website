import { useEffect, useRef, useState } from 'react';
import { EMOTES, sendEmote } from '../emotes.js';
import EmoteWheel from './EmoteWheel.jsx';
import { socket, emitWithAck } from '../socket.js';
import DeckEditor from './DeckEditor.jsx';
import { numberedPlayers } from './Console.jsx';
import { spinElapsed } from '../wheelClock.js';
import { getCustomMusic, getMusicOn, getVolume, onCustomMusic, onMusic, onVolume, setCustomMusic, setMusicOn, setVolume, wantMusic } from '../sound.js';
import { StartVoteButton, VotePanel, VoteResult } from './Vote.jsx';
import { PokerControls, PokerFeed, PokerPlayerTag, PokerResult } from './PokerPanel.jsx';

/** Lautsprecher-Knopf mit Regler. */
function VolumeControl() {
  const [volume, setV] = useState(getVolume);
  const [open, setOpen] = useState(false);
  const [music, setMusic] = useState(getMusicOn);
  const [custom, setCustom] = useState(getCustomMusic);
  useEffect(() => onCustomMusic(setCustom), []);
  const before = useRef(0.6);
  useEffect(() => onVolume(setV), []);
  useEffect(() => onMusic(setMusic), []);
  const icon = volume === 0 ? '🔇' : volume < 0.4 ? '🔉' : '🔊';
  return (
    <div className="volume">
      <button
        className="small ghost"
        title="Ton"
        onClick={() => setOpen((o) => !o)}
        onContextMenu={(e) => {
          e.preventDefault();
          if (volume > 0) {
            before.current = volume;
            setVolume(0);
          } else setVolume(before.current || 0.6);
        }}
      >
        {icon}
      </button>
      {open && (
        <div className="panel volume-panel">
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={volume}
            aria-label="Lautstärke"
            onChange={(e) => setVolume(Number(e.target.value))}
          />
          <button className="small" onClick={() => setVolume(volume > 0 ? 0 : 0.6)}>
            {volume > 0 ? 'Stumm' : 'Ton an'}
          </button>
          <label className="check" title="Musik beim Pokern">
            <input type="checkbox" checked={music} onChange={(e) => setMusicOn(e.target.checked)} />
            Musik
          </label>
          <div className="custom-music" title="Die Datei bleibt auf deinem Gerät und läuft nur bei dir">
            <label className="small button-like">
              Eigene Musik …
              <input
                type="file"
                accept="audio/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) setCustomMusic(file);
                  e.target.value = '';
                }}
              />
            </label>
            {custom && (
              <>
                <span className="muted custom-name">{custom}</span>
                <button className="small ghost" onClick={() => setCustomMusic(null)} title="Zurück zur eingebauten Musik">
                  ✕
                </button>
              </>
            )}
            <span className="muted custom-hint">nur bei dir, wird nicht hochgeladen</span>
          </div>
        </div>
      )}
    </div>
  );
}

const WHEEL_KEY = 'impostorTable.wheelText';

/** Läuft die Drehung noch, und welches Feld hat gewonnen (erst wenn sie steht)? */
function useSpinState(spin) {
  const [, force] = useState(0);
  const elapsed = spin ? spinElapsed(spin) : null;
  const done = spin != null && elapsed >= spin.duration / 1000;
  useEffect(() => {
    if (!spin || done) return undefined;
    const timer = setTimeout(() => force((n) => n + 1), spin.duration - elapsed * 1000 + 30);
    return () => clearTimeout(timer);
  }, [spin, done, elapsed]);
  return { spinning: spin != null && !done, winner: done ? spin.index : null };
}

/** Eingabefeld für die Glücksrad-Einträge (nur Host); wird beim Tippen live übertragen. */
function WheelEditor({ entries, disabled }) {
  const [text, setText] = useState(() => localStorage.getItem(WHEEL_KEY) ?? entries.join('\n'));
  const timer = useRef(null);
  const send = (value) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => socket.emit('wheel:entries', { text: value }), 120);
  };
  // Gespeicherte Liste beim Öffnen gleich aufs Rad bringen
  useEffect(() => {
    if (text.trim() && entries.length === 0) socket.emit('wheel:entries', { text });
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const lines = text.split('\n').filter((l) => l.trim()).length;
  return (
    <label className="wheel-editor">
      <span className="muted">
        Einträge fürs Rad, einer pro Zeile ({Math.min(lines, 24)}/24) · alle sehen live mit
      </span>
      <textarea
        value={text}
        rows={4}
        disabled={disabled}
        placeholder={'Pizza\nBurger\nSushi'}
        onChange={(e) => {
          setText(e.target.value);
          localStorage.setItem(WHEEL_KEY, e.target.value);
          send(e.target.value);
        }}
      />
    </label>
  );
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt('Link kopieren:', text);
    return false;
  }
}

export default function Hud({ room, playerId, hasCard, cardReady, held, flippedOnce, onTogglePeek, onFlip, onLeave, pokerHole, pokerHeld, onTogglePokerHold }) {
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const wheelMode = room.settings.mode === 'wheel';
  const pokerMode = room.settings.mode === 'poker' && !!room.poker;
  const cardsMode = !wheelMode && !pokerMode;
  // Agenten-Jazz läuft, solange gepokert wird
  useEffect(() => {
    wantMusic(pokerMode);
    return () => wantMusic(false);
  }, [pokerMode]);
  const { spinning, winner } = useSpinState(wheelMode ? room.wheel.spin : null);
  const spin = async () => {
    setError('');
    const res = await emitWithAck('wheel:spin');
    if (res?.error) setError(res.error);
  };

  const isHost = room.hostId === playerId;
  const host = room.players.find((p) => p.id === room.hostId);
  const connectedCount = room.players.filter((p) => p.connected).length;
  const inRound = cardsMode && room.phase === 'dealt' && room.dealOrder.includes(playerId);
  const myShots = room.players.find((p) => p.id === playerId)?.shots ?? 0;
  const myBonkS = Math.ceil((room.players.find((p) => p.id === playerId)?.bonkMs ?? 0) / 1000);
  const numberOf = new Map(numberedPlayers(room).map((e) => [e.player.id, e.n]));
  const { impostorMin, impostorMax, revealTeammates } = room.settings;
  // Bis zu allen Spielern; der Server begrenzt beim Austeilen genauso.
  const cap = Math.max(1, connectedCount);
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
  const tearPack = async () => {
    setError('');
    const res = await emitWithAck('pack:tear');
    if (res?.error) setError(res.error);
  };
  // Läuft schon eine Runde, erst nachfragen.
  const requestDeal = () => (room.phase === 'dealt' ? setConfirming(true) : deal());
  const copyLink = async () => {
    if (await copyText(inviteLink)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  let status;
  if (wheelMode) {
    const n = room.wheel.entries.length;
    status = spinning
      ? 'Das Rad dreht sich …'
      : winner != null
        ? null
        : n < 2
          ? isHost
            ? 'Schreib mindestens 2 Einträge fürs Rad.'
            : `${host?.name ?? 'Der Host'} beschriftet das Rad …`
          : isHost
            ? 'Bereit? Dann dreh das Rad.'
            : `Warte, bis ${host?.name ?? 'der Host'} dreht …`;
  } else if (pokerMode && room.phase !== 'pack') {
    status = null;
  } else if (room.phase === 'pack') {
    status = isHost
      ? 'Reiß das Booster-Pack auf: Zieh mit der Maus oben am Pack entlang.'
      : `${host?.name ?? 'Der Host'} reißt das Booster-Pack auf …`;
  } else if (room.phase === 'lobby') {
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
          {room.chips?.[playerId] != null && (
            <span className="chip-count" title="Deine Chips (Poker und Spielautomaten)">
              {room.chips[playerId].toLocaleString('de-DE')}
            </span>
          )}
          {room.chips?.[playerId] < 20 && !room.poker?.hand?.seats.some((x) => x.id === playerId) && (
            <button className="small" onClick={() => emitWithAck('poker:rebuy')}>
              Neue Chips
            </button>
          )}
        </div>
        <div className="top-right">
          <VolumeControl />
          <button className="small ghost" onClick={onLeave}>
            Verlassen
          </button>
        </div>
      </div>

      <div className="side-stack">
      {pokerMode && <PokerFeed />}
      <div className="panel players">
        <div className="muted">Am Tisch ({connectedCount})</div>
        <ul>
          {room.players.filter((p) => !p.kicked).map((p) => (
            <li key={p.id} className={p.connected ? '' : 'offline'}>
              {isHost && <span className="pnum">p{numberOf.get(p.id)}</span>}
              {p.id === room.hostId && <span title="Host">👑 </span>}
              {p.name}
              {p.id === playerId && <span className="muted"> (du)</span>}
              {!p.connected && <span className="muted"> · weg</span>}
              {pokerMode && <PokerPlayerTag room={room} player={p} />}
            </li>
          ))}
        </ul>
      </div>
      </div>

      {!room.players.find((p) => p.id === playerId)?.kicked && (
        <>
          <EmoteBar />
          <EmoteWheel />
        </>
      )}

      <div className="hud-bottom">
        <div className={`panel controls ${pokerMode ? 'poker-wide' : ''}`}>
          {cardsMode && room.phase === 'dealt' && (
            <div className="muted round-info">
              Runde {room.round} · {impostorText}
              {revealTeammates && ' · Impostoren kennen sich'}
            </div>
          )}
          {wheelMode && winner != null && room.wheel.entries[winner] != null && (
            <div className="wheel-result">
              <span className="muted">Das Rad sagt:</span>
              <strong>{room.wheel.entries[winner]}</strong>
            </div>
          )}
          {status && <div className="status">{status}</div>}
          {cardsMode && room.phase === 'dealt' && (
            <VotePanel room={room} playerId={playerId} isHost={isHost} setError={setError} />
          )}
          {pokerMode && room.phase !== 'pack' && (
            <PokerControls
              room={room}
              playerId={playerId}
              hole={pokerHole}
              isHost={isHost}
              setError={setError}
              held={pokerHeld}
              onToggleHold={onTogglePokerHold}
            />
          )}
          {myShots > 0 && (
            <div className="shot-offer">
              🥃 {myShots === 1 ? 'Ein Shot steht' : `${myShots} Shots stehen`} für dich bereit.{' '}
              <button className="small" onClick={() => socket.emit('player:drink')}>
                Trinken
              </button>
              <span className="muted"> (oder das Glas anklicken)</span>
            </div>
          )}
          {myBonkS > 0 && (
            <div className="shot-offer">🍾 Autsch! Der Barkeeper bedient dich erst in {myBonkS} s wieder.</div>
          )}
          {isHost && room.spotlight && (
            <div className="shot-offer">
              💡 Spotlight auf {room.players.find((p) => p.id === room.spotlight)?.name ?? '?'}{' '}
              <button className="small" onClick={() => socket.emit('fx:spotlight', { playerIds: [] })}>
                Licht an
              </button>
            </div>
          )}
          {isHost && wheelMode && !held && <WheelEditor entries={room.wheel.entries} disabled={spinning} />}

          {isHost && settingsOpen && !held && (
            <div className="round-settings">
              <div className="mode-switch" role="group" aria-label="Modus">
                <span className="muted">Modus</span>
                <button
                  className={`small ${cardsMode ? 'active' : ''}`}
                  disabled={spinning}
                  onClick={() => setSettings({ mode: 'cards' })}
                >
                  🃏 Karten
                </button>
                <button
                  className={`small ${pokerMode ? 'active' : ''}`}
                  disabled={spinning}
                  onClick={() => setSettings({ mode: 'poker' })}
                >
                  ♠ Poker
                </button>
                <button
                  className={`small ${wheelMode ? 'active' : ''}`}
                  disabled={spinning}
                  onClick={() => setSettings({ mode: 'wheel' })}
                >
                  🎡 Glücksrad
                </button>
              </div>
              {pokerMode && (
                <>
                  <label className="select-row">
                    <span className="muted">Blinds</span>
                    <select value={room.settings.pokerBlind} onChange={(e) => setSettings({ pokerBlind: Number(e.target.value) })}>
                      {[10, 20, 50, 100].map((b) => (
                        <option key={b} value={b}>
                          {b / 2}/{b}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="select-row">
                    <span className="muted">Start-Chips</span>
                    <select
                      value={room.settings.pokerStartChips}
                      onChange={(e) => setSettings({ pokerStartChips: Number(e.target.value) })}
                    >
                      {[500, 1000, 2000, 5000].map((c) => (
                        <option key={c} value={c}>
                          {c.toLocaleString('de-DE')}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="check" title="Vor jeder Hand liegt ein Booster-Pack auf dem Tisch, das du aufreißt">
                    <input
                      type="checkbox"
                      checked={room.settings.boosterPack !== false}
                      onChange={(e) => setSettings({ boosterPack: e.target.checked })}
                    />
                    Booster-Pack vor jeder Hand
                  </label>
                  <label className="check" title="Wer zu lange braucht, checkt oder passt automatisch">
                    <input
                      type="checkbox"
                      checked={room.settings.pokerTimer === true}
                      onChange={(e) => setSettings({ pokerTimer: e.target.checked })}
                    />
                    Zeitlimit (30 s pro Zug)
                  </label>
                  <button
                    className="small"
                    disabled={room.poker.live}
                    onClick={() => {
                      if (confirm('Alle Chips auf den Startwert zurücksetzen?')) emitWithAck('poker:reset');
                    }}
                  >
                    Chips zurücksetzen
                  </button>
                  <div className="muted hint">
                    Texas Hold'em ohne Limit. Die Chips merkt sich der Tisch pro Name. Wer 30 s nichts macht, checkt oder passt automatisch.
                  </div>
                </>
              )}
              {cardsMode && (
                <>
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
              {shownMin < shownMax && (
                <ImpostorChances
                  min={shownMin}
                  max={shownMax}
                  weights={room.settings.impostorWeights ?? []}
                  onChange={(count, value) => setSettings({ impostorWeight: { count, value } })}
                />
              )}
              <label className="check" title="Wer Impostor ist, sieht auf seiner Karte die anderen Impostoren">
                <input
                  type="checkbox"
                  checked={revealTeammates}
                  onChange={(e) => setSettings({ revealTeammates: e.target.checked })}
                />
                Impostoren sehen sich gegenseitig
              </label>
              <label className="check" title="Alle können am Zapfhahn hinter dem Dealer selbst bestellen">
                <input
                  type="checkbox"
                  checked={room.settings.selfService !== false}
                  onChange={(e) => setSettings({ selfService: e.target.checked })}
                />
                Selbstbedienung an der Bar
              </label>
              <label className="check" title="Vor dem Austeilen liegt ein Booster-Pack auf dem Tisch, das du aufreißt">
                <input
                  type="checkbox"
                  checked={room.settings.boosterPack !== false}
                  onChange={(e) => setSettings({ boosterPack: e.target.checked })}
                />
                Booster-Pack aufreißen
              </label>
              {room.settings.boosterPack !== false && (
                <div className="pack-colors" role="radiogroup" aria-label="Farbe des Booster-Packs">
                  {PACK_COLORS.map((c) => (
                    <button
                      key={c.id}
                      className={`swatch ${room.settings.packColor === c.id ? 'active' : ''}`}
                      style={{ '--swatch': c.css }}
                      title={c.label}
                      aria-label={c.label}
                      onClick={() => setSettings({ packColor: c.id })}
                    />
                  ))}
                </div>
              )}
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
                Liegen Min. und Max. auseinander, würfelt der Dealer die Anzahl jede Runde neu – mit den eingestellten Chancen. Niemand erfährt sie.
              </div>
                </>
              )}
              <div className="muted hint">Tipp: Mit ^ öffnest du die Befehlszeile (z. B. /kick p2).</div>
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
                {wheelMode && (
                  <button className="primary" disabled={spinning || room.wheel.entries.length < 2} onClick={spin}>
                    {spinning ? 'Dreht …' : 'Drehen'}
                  </button>
                )}
                <button className={`secondary ${settingsOpen ? 'active' : ''}`} onClick={() => setSettingsOpen((v) => !v)}>
                  Einstellungen
                </button>
                {pokerMode && room.phase === 'pack' && (
                  <button className="secondary" onClick={tearPack} title="Falls das Ziehen nicht klappt">
                    Pack aufreißen
                  </button>
                )}
                {cardsMode && (
                  <>
                    <button className="secondary" onClick={() => setEditing(true)}>
                      Karten bearbeiten
                    </button>
                    {room.phase === 'dealt' && <StartVoteButton room={room} setError={setError} />}
                    {room.phase === 'pack' ? (
                      <button className="secondary" onClick={tearPack} title="Falls das Ziehen nicht klappt">
                        Pack aufreißen
                      </button>
                    ) : (
                      <button
                        className={inRound && hasCard ? 'secondary' : 'primary'}
                        disabled={connectedCount < 2}
                        onClick={requestDeal}
                      >
                        {room.phase === 'lobby' ? 'Karten austeilen' : 'Neu austeilen'}
                      </button>
                    )}
                  </>
                )}
              </>
            )}
          </div>
          {isHost && cardsMode && connectedCount < 2 && <div className="muted hint">Mindestens 2 Spieler nötig.</div>}
          {error && <div className="error">{error}</div>}
        </div>
      </div>
      {pokerMode && <PokerResult room={room} playerId={playerId} />}
      {cardsMode && <VoteResult room={room} />}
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

const PACK_COLORS = [
  { id: 'blue', label: 'Blau', css: '#3557d6' },
  { id: 'purple', label: 'Lila', css: '#8146d8' },
  { id: 'red', label: 'Rot', css: '#d63535' },
];

/** Regler je möglicher Impostor-Anzahl (zwischen min und max); zeigt die Chance in Prozent. */
/** Gesten-Leiste links (Klick oder Tasten 1–7); am PC vor allem das Rad mit R */
function EmoteBar() {
  return (
    <div className="emote-bar" aria-label="Gesten">
      <div className="emote-hint" title="R gedrückt halten, Maus in eine Richtung bewegen, loslassen">
        <kbd>R</kbd> halten
      </div>
      {EMOTES.map((e, i) => (
        <button key={e.type} className="emote-btn" title={`${e.label} (Taste ${i + 1})`} onClick={() => sendEmote(e.type)}>
          <span>{e.icon}</span>
          <kbd>{i + 1}</kbd>
        </button>
      ))}
    </div>
  );
}

function ImpostorChances({ min, max, weights, onChange }) {
  const rows = [];
  for (let n = min; n <= max; n++) rows.push({ n, w: weights[n] ?? 5 });
  const total = rows.reduce((sum, r) => sum + r.w, 0);
  return (
    <div className="chances">
      <div className="muted">Chance je Anzahl</div>
      {rows.map(({ n, w }) => (
        <label key={n} className="chance-row">
          <span>
            {n} {n === 1 ? 'Impostor' : 'Impostoren'}
          </span>
          <input
            type="range"
            min="0"
            max="10"
            step="1"
            value={w}
            aria-label={`Chance für ${n} Impostoren`}
            onChange={(e) => onChange(n, Number(e.target.value))}
          />
          <strong>{total > 0 ? Math.round((w / total) * 100) : Math.round(100 / rows.length)} %</strong>
        </label>
      ))}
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
