import { useEffect, useMemo, useRef, useState } from 'react';
import { socket, emitWithAck } from '../socket.js';
import { ACTION_LABEL, STREET_LABEL, cardUrl, fmt, handLabel, handRank } from '../poker.js';
import { sfx } from '../sound.js';
import { FEED_MS, onFeed } from '../pokerEvents.js';

const TURN_MS = 30_000;

/** Lokale Uhr aus einer Restzeit vom Server (neu, sobald sich key ändert). */
function useDeadline(key, ms) {
  const ref = useRef({ key: null, at: 0 });
  if (ref.current.key !== key) ref.current = { key, at: performance.now() + (ms ?? 0) };
  return ref.current.at;
}

function useNow(active, every = 250) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(performance.now()), every);
    return () => clearInterval(t);
  }, [active, every]);
  return now;
}

const nameOf = (room, id) => room.players.find((p) => p.id === id)?.name ?? '?';

/** Steuerung unten: eigene Karten, Aktionen, nächste Hand. */
export function PokerControls({ room, playerId, hole, isHost, setError, held, onToggleHold }) {
  const pk = room.poker;
  const hand = pk.hand;
  const live = pk.live;
  const mySeat = hand?.seats.find((s) => s.id === playerId) ?? null;
  const myChips = pk.chips[playerId] ?? 0;
  const myTurn = live && hand.toActId === playerId;
  const legal = myTurn ? hand.legal : null;
  const myCards = hole?.handNo === pk.handNo ? hole.cards : null;
  const turnKey = `${pk.handNo}:${hand?.toActId}:${hand?.pot}:${hand?.street}:${hand?.turnMs == null}`;
  const deadline = useDeadline(turnKey, hand?.turnMs);
  const nextAt = useDeadline(`${pk.handNo}:${pk.nextMs > 0}:${pk.paused}`, pk.nextMs);
  const now = useNow(live || pk.nextMs > 0);
  const playersWithChips = room.players.filter((p) => p.connected && (pk.chips[p.id] ?? 0) > 0).length;

  // Ton, wenn man dran ist
  const wasMyTurn = useRef(false);
  useEffect(() => {
    if (myTurn && !wasMyTurn.current) sfx.tick();
    wasMyTurn.current = myTurn;
  }, [myTurn]);

  const send = async (action) => {
    setError('');
    const res = await emitWithAck('poker:act', action);
    if (res?.error) setError(res.error);
  };
  const start = async () => {
    setError('');
    const res = await emitWithAck('poker:start');
    if (res?.error) setError(res.error);
  };
  const rebuy = async () => {
    setError('');
    const res = await emitWithAck('poker:rebuy');
    if (res?.error) setError(res.error);
  };

  const label = myCards ? handLabel(myCards, hand?.board ?? []) : '';
  // Starke Hand getroffen (ab Straße): kurzer Glanz um die eigenen Karten, nur für einen selbst
  const rank = myCards && mySeat && !mySeat.folded ? handRank(myCards, hand?.board ?? []) : 0;
  const [shine, setShine] = useState(0);
  const bestRank = useRef({ handNo: null, rank: 0 });
  useEffect(() => {
    if (bestRank.current.handNo !== pk.handNo) bestRank.current = { handNo: pk.handNo, rank: 0 };
    if (rank >= 4 && rank > bestRank.current.rank) {
      sfx.strongHand();
      setShine(rank);
      const t = setTimeout(() => setShine(0), 2600);
      bestRank.current.rank = rank;
      return () => clearTimeout(t);
    }
    bestRank.current.rank = Math.max(bestRank.current.rank, rank);
    return undefined;
  }, [rank, pk.handNo]);
  const left = live && hand.toActId ? Math.max(0, deadline - now) : 0;

  let status;
  if (live) {
    status = myTurn ? (
      <strong className="your-turn">Du bist dran!</strong>
    ) : (
      <>{nameOf(room, hand.toActId)} ist dran …</>
    );
  } else if (pk.handNo === 0) {
    status = isHost ? 'Alle da? Dann starte die erste Hand.' : `Warte, bis ${nameOf(room, room.hostId)} die erste Hand startet …`;
  } else if (pk.nextMs > 0 && !pk.paused) {
    status = `Nächste Hand in ${Math.ceil(Math.max(0, nextAt - now) / 1000)} s`;
  } else if (pk.paused) {
    status = isHost ? 'Pausiert. Weiter, wenn ihr bereit seid.' : 'Pause …';
  } else if (playersWithChips < 2) {
    status = 'Es brauchen mindestens 2 Spieler Chips.';
  }

  return (
    <div className="poker-controls">
      <div className="muted round-info">
        {pk.handNo > 0 && <>Hand {pk.handNo} · </>}
        Blinds {fmt(pk.blinds.small)}/{fmt(pk.blinds.big)}
        {live && <> · {STREET_LABEL[hand.street]}</>}
        {live && <> · Pot {fmt(hand.pot)}</>}
      </div>
      {status && <div className="status">{status}</div>}
      {live && hand.toActId && hand.turnMs != null && (
        <div className="turn-bar">
          <div className={`turn-fill ${left < 7000 ? 'hurry' : ''}`} style={{ width: `${(left / TURN_MS) * 100}%` }} />
        </div>
      )}

      <div className="poker-main">
      {myCards && mySeat && (
        <div className={`my-hand ${mySeat.folded ? 'folded' : ''} ${shine ? 'shine' : ''} ${shine >= 6 ? 'epic' : ''}`}>
          {myCards.map((c) => (
            <img key={c} src={cardUrl(c)} alt={c} draggable={false} />
          ))}
          <div className="my-hand-info">
            <strong>{mySeat.folded ? 'Gepasst' : label}</strong>
            {!mySeat.folded && live && (
              <button className="small" onClick={onToggleHold} title="Leertaste">
                {held ? 'Karten ablegen' : 'Karten ansehen'}
              </button>
            )}
            <span className="muted">
              Chips {fmt(mySeat.chips)}
              {mySeat.bet > 0 && <> · gesetzt {fmt(mySeat.bet)}</>}
            </span>
          </div>
        </div>
      )}
      {live && !mySeat && myChips > 0 && <div className="muted">Du bist ab der nächsten Hand dabei.</div>}

      <div className="poker-side">
      {legal && <ActionBar legal={legal} pot={hand.pot} currentBet={hand.currentBet} send={send} />}

      <div className="buttons">
        {myChips === 0 && !(live && mySeat && !mySeat.folded) && (
          <button className="primary" onClick={rebuy}>
            Neue Chips holen (+{fmt(pk.startChips)})
          </button>
        )}
        {isHost && !live && (
          <>
            <button className="primary" disabled={playersWithChips < 2} onClick={start}>
              {pk.handNo === 0 ? 'Erste Hand starten' : 'Nächste Hand'}
            </button>
            {pk.handNo > 0 && (
              <button className="secondary" onClick={() => socket.emit('poker:pause', { paused: !pk.paused })}>
                {pk.paused ? 'Automatisch weiter' : 'Pause'}
              </button>
            )}
          </>
        )}
      </div>
      </div>
      </div>
    </div>
  );
}

function ActionBar({ legal, pot, currentBet, send }) {
  const { canCheck, toCall, canRaise, minRaiseTo, maxRaiseTo } = legal;
  const [raiseTo, setRaiseValue] = useState(minRaiseTo);
  const [typed, setTyped] = useState(String(minRaiseTo)); // frei eingetippter Betrag
  const clamp = (v) => Math.min(maxRaiseTo, Math.max(minRaiseTo, Math.round(Number(v) || 0)));
  const setRaiseTo = (v) => {
    setRaiseValue(v);
    setTyped(String(v));
  };
  useEffect(() => setRaiseTo(minRaiseTo), [minRaiseTo]); // eslint-disable-line react-hooks/exhaustive-deps
  const onType = (text) => {
    const clean = text.replace(/[^\d]/g, '').slice(0, 9);
    setTyped(clean);
    if (clean) setRaiseValue(clamp(clean));
  };
  const typedOff = typed !== '' && Number(typed) !== raiseTo; // außerhalb von Min/Max
  const potRaise = currentBet + pot + toCall;
  const halfPot = currentBet + (pot + toCall) / 2;
  const isAllIn = raiseTo >= maxRaiseTo;
  return (
    <div className="action-bar">
      <div className="buttons">
        <button className="secondary danger" onClick={() => send({ type: 'fold' })}>
          Passen
        </button>
        {canCheck ? (
          <button className="primary" onClick={() => send({ type: 'check' })}>
            Checken
          </button>
        ) : (
          <button className="primary" onClick={() => send({ type: 'call' })}>
            Mitgehen {fmt(toCall)}
          </button>
        )}
        {canRaise && (
          <button className="primary raise" onClick={() => send(isAllIn ? { type: 'allin' } : { type: 'raise', to: raiseTo })}>
            {isAllIn ? `All-in ${fmt(maxRaiseTo)}` : `${currentBet === 0 ? 'Setzen' : 'Erhöhen auf'} ${fmt(raiseTo)}`}
          </button>
        )}
        {!canRaise && (
          <button className="secondary" onClick={() => send({ type: 'allin' })}>
            All-in
          </button>
        )}
      </div>
      {canRaise && typedOff && (
        <div className="muted hint">
          Erlaubt: {fmt(minRaiseTo)} bis {fmt(maxRaiseTo)} – es wird {fmt(raiseTo)}.
        </div>
      )}
      {canRaise && (
        <div className="raise-row">
          <input
            className="bet-input"
            type="text"
            inputMode="numeric"
            value={typed}
            aria-label="Betrag eintippen"
            title={`Zwischen ${fmt(minRaiseTo)} und ${fmt(maxRaiseTo)}`}
            onChange={(e) => onType(e.target.value)}
            onBlur={() => setRaiseTo(raiseTo)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                send(raiseTo >= maxRaiseTo ? { type: 'allin' } : { type: 'raise', to: raiseTo });
              }
            }}
          />
          <input
            type="range"
            min={minRaiseTo}
            max={maxRaiseTo}
            step={1}
            value={raiseTo}
            aria-label="Erhöhen auf"
            onChange={(e) => setRaiseTo(Number(e.target.value))}
          />
          <button className="small" onClick={() => setRaiseTo(minRaiseTo)}>
            Min
          </button>
          <button className="small" onClick={() => setRaiseTo(clamp(halfPot))}>
            ½ Pot
          </button>
          <button className="small" onClick={() => setRaiseTo(clamp(potRaise))}>
            Pot
          </button>
          <button className="small" onClick={() => setRaiseTo(maxRaiseTo)}>
            Alles
          </button>
        </div>
      )}
    </div>
  );
}

/** Kleine Infos in der Spielerliste. */
export function PokerPlayerTag({ room, player }) {
  const pk = room.poker;
  const hand = pk.hand;
  const seat = hand?.seats.find((s) => s.id === player.id);
  const chips = seat ? seat.chips : pk.chips[player.id] ?? 0;
  return (
    <span className={`poker-tag ${seat?.folded ? 'folded' : ''}`}>
      {hand?.toActId === player.id && <span className="badge turn">▶</span>}
      {hand?.dealerId === player.id && <span className="badge d">D</span>}
      <span className="chips">{fmt(chips)}</span>
      {seat?.lastAction && pk.live && <span className="muted"> · {ACTION_LABEL[seat.lastAction] ?? ''}</span>}
    </span>
  );
}

const EPIC_RANK = 6; // ab Full House
const GREAT_RANK = 4; // Straße, Flush

/** Großes Ergebnis nach jeder Hand, bei starken Händen mit Extra-Show. */
export function PokerResult({ room, playerId }) {
  const pk = room.poker;
  const result = pk.result && pk.result.handNo === pk.handNo ? pk.result : null;
  const [visible, setVisible] = useState(null);
  const handNo = result?.handNo ?? null;
  const latest = useRef(result);
  latest.current = result;
  useEffect(() => {
    const result = latest.current;
    if (!result) return undefined;
    // Beim Showdown erst die Board-Karten fertig aufdecken lassen
    const delay = result.showdown ? 1700 : 500;
    const t1 = setTimeout(() => {
      setVisible(result.handNo);
      const best = Math.max(0, ...result.pots.flatMap((p) => p.winners.map((id) => result.hands?.[id]?.rank ?? 0)));
      if (result.showdown && best >= EPIC_RANK) sfx.fanfare();
      else if (result.won[playerId] > 0) sfx.jackpot();
    }, delay);
    const t2 = setTimeout(() => setVisible(null), delay + 6500);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handNo]);

  const info = useMemo(() => {
    if (!result) return null;
    const lines = result.pots
      .filter((p) => p.amount > 0)
      .map((p, i) => {
        const names = p.winners.map((id) => (id === playerId ? 'Du' : nameOf(room, id)));
        const h = result.showdown ? result.hands?.[p.winners[0]] : null;
        const who = names.length > 1 ? `${names.join(' & ')} teilen sich` : `${names[0]} ${names[0] === 'Du' ? 'gewinnst' : 'gewinnt'}`;
        return { key: i, text: `${who} ${fmt(p.amount)}`, hand: h, side: i > 0 };
      });
    const best = Math.max(0, ...result.pots.flatMap((p) => p.winners.map((id) => result.hands?.[id]?.rank ?? 0)));
    const others = result.showdown
      ? Object.keys(result.reveal)
          .filter((id) => !result.pots.some((p) => p.winners.includes(id)))
          .map((id) => ({ id, name: nameOf(room, id), hand: result.hands?.[id]?.name }))
      : [];
    return { lines, best, others };
  }, [result, room, playerId]);

  if (!result || visible !== result.handNo || !info) return null;
  const tier = result.showdown ? (info.best >= EPIC_RANK ? 'epic' : info.best >= GREAT_RANK ? 'great' : '') : '';
  const mainHand = info.lines[0]?.hand;
  return (
    <div className={`poker-result ${tier}`}>
      {tier === 'epic' && <div className="epic-title">Krasse Hand!</div>}
      {info.lines.map((l) => (
        <div key={l.key} className={l.side ? 'side-pot' : 'main-pot'}>
          {l.side && <span className="muted">Nebenpot: </span>}
          <strong>{l.text}</strong>
          {l.hand && <span className="hand-name"> mit {l.hand.name}</span>}
        </div>
      ))}
      {mainHand?.cards && (
        <div className="win-cards">
          {mainHand.cards.map((c) => (
            <img key={c} src={cardUrl(c)} alt={c} />
          ))}
        </div>
      )}
      {!result.showdown && <div className="muted">Alle anderen haben gepasst.</div>}
      {info.others.length > 0 && (
        <div className="muted others">{info.others.map((o) => `${o.name}: ${o.hand}`).join(' · ')}</div>
      )}
    </div>
  );
}

/** Ticker oben rechts: was gerade am Tisch passiert (verschwindet nach ein paar Sekunden). */
export function PokerFeed() {
  const [items, setItems] = useState([]);
  const [, tick] = useState(0);
  useEffect(() => onFeed(setItems), []);
  useEffect(() => {
    if (items.length === 0) return undefined;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [items.length]);
  const now = performance.now();
  const shown = items.filter((e) => now - e.at < FEED_MS);
  if (shown.length === 0) return null;
  return (
    <div className="poker-feed">
      {shown.map((e) => (
        <div key={e.key} className={`feed-item ${e.kind} ${now - e.at > FEED_MS - 800 ? 'leaving' : ''}`}>
          {e.text}
        </div>
      ))}
    </div>
  );
}
