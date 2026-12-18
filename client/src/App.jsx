import { useCallback, useEffect, useRef, useState } from 'react';
import { socket, emitWithAck } from './socket.js';
import { EMOTES, sendEmote } from './emotes.js';
import { getPlayerId, setPlayerId, getSavedRoom, setSavedRoom, getSavedName, setSavedName } from './identity.js';
import { DEAL_INTERVAL, DEAL_LEAD_IN, cardLandTime } from './layout.js';
import { sfx } from './sound.js';
import { syncLooks } from './looks.js';
import './pokerEvents.js';
import Scene from './scene/Scene.jsx';
import Landing from './ui/Landing.jsx';
import Hud from './ui/Hud.jsx';
import SecretMenu from './ui/SecretMenu.jsx';
import Console from './ui/Console.jsx';
import BrickThrow from './ui/BrickThrow.jsx';

function setUrlRoom(code) {
  const url = new URL(location.href);
  if (code) url.searchParams.set('room', code);
  else url.searchParams.delete('room');
  history.replaceState(null, '', url);
}

export default function App() {
  const [playerId, setPid] = useState(getPlayerId);
  const [room, setRoom] = useState(null);
  const [card, setCard] = useState(null);
  const [pokerHole, setPokerHole] = useState(null); // { handNo, cards } – nur die eigenen
  const [connected, setConnected] = useState(socket.connected);
  const [secretOpen, setSecretOpen] = useState(false);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [kicked, setKicked] = useState(null); // { at, by, code, name }
  const [peeking, setPeeking] = useState(false); // eigene Karte in der Bildschirmmitte
  const [flipRequest, setFlipRequest] = useState(0);
  const [flippedOnce, setFlippedOnce] = useState(false);
  const [dealStart, setDealStart] = useState(-Infinity);
  const [cardReady, setCardReady] = useState(false);
  const lastRound = useRef(null);
  const [lookHint, setLookHint] = useState(() => !localStorage.getItem('impostorTable.looked'));
  const onLook = useCallback(() => {
    localStorage.setItem('impostorTable.looked', '1');
    setLookHint(false);
  }, []);

  const enterRoom = useCallback((res, name) => {
    setSavedRoom(res.code);
    setSavedName(name);
    setPlayerId(res.playerId);
    setPid(res.playerId);
    setUrlRoom(res.code);
  }, []);

  const resetRoom = useCallback(() => {
    setSavedRoom(null);
    setRoom(null);
    setCard(null);
    setPokerHole(null);
    setPeeking(false);
    lastRound.current = null;
  }, []);

  useEffect(() => {
    const onState = (state) => {
      if (state.round !== lastRound.current) {
        // Nur eine Runde, die man live miterlebt, wird animiert ausgeteilt.
        setDealStart(lastRound.current === null ? -Infinity : performance.now());
        lastRound.current = state.round;
        setPeeking(false);
        setFlippedOnce(false);
      }
      syncLooks(state.players);
      setRoom(state);
    };
    const onConnect = async () => {
      setConnected(true);
      const code = getSavedRoom();
      const name = getSavedName();
      if (!code || !name) return;
      const res = await emitWithAck('room:join', { playerId: getPlayerId(), name, code });
      if (res?.error) resetRoom();
      else enterRoom(res, name);
    };
    const onDisconnect = () => setConnected(false);
    // Rausgeworfen: Raum vergessen (kein automatischer Rejoin), Höllenfahrt abspielen
    const onKicked = ({ by }) => {
      const code = getSavedRoom();
      setSavedRoom(null);
      setConsoleOpen(false);
      setSecretOpen(false);
      setKicked({ at: performance.now(), by: String(by ?? 'Der Host'), code, name: getSavedName() });
      setRoom((r) =>
        r ? { ...r, players: r.players.map((p) => (p.id === getPlayerId() ? { ...p, kicked: true } : p)) } : r,
      );
    };

    socket.on('room:state', onState);
    socket.on('card', setCard);
    socket.on('poker:hole', setPokerHole);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('kicked', onKicked);
    if (socket.connected) onConnect();
    return () => {
      socket.off('room:state', onState);
      socket.off('card', setCard);
      socket.off('poker:hole', setPokerHole);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('kicked', onKicked);
    };
  }, [enterRoom, resetRoom]);

  const myIndex = room?.phase === 'dealt' ? room.dealOrder.indexOf(playerId) : -1;
  const myCard = card && room && card.round === room.round && myIndex >= 0 ? card : null;

  // Die eigene Karte lässt sich erst ansehen, wenn sie gelandet ist.
  useEffect(() => {
    setCardReady(false);
    if (myIndex < 0) return;
    const wait = dealStart + cardLandTime(myIndex) * 1000 - performance.now();
    if (wait <= 0) {
      setCardReady(true);
      return;
    }
    const timer = setTimeout(() => setCardReady(true), wait);
    return () => clearTimeout(timer);
  }, [dealStart, myIndex, room?.round]);

  // Geräusch für jede Karte, die über den Tisch rutscht (nur bei live gesehenem Austeilen)
  const dealCount = room?.phase === 'dealt' ? room.dealOrder.length : 0;
  useEffect(() => {
    if (!Number.isFinite(dealStart) || dealCount === 0) return undefined;
    const timers = Array.from({ length: dealCount }, (_, i) => {
      const wait = dealStart + (DEAL_LEAD_IN + i * DEAL_INTERVAL) * 1000 - performance.now();
      return wait > -50 ? setTimeout(() => sfx.card(), Math.max(0, wait)) : null;
    });
    return () => timers.forEach((t) => t && clearTimeout(t));
  }, [dealStart, dealCount]);

  // Poker: eigene Handkarten in die Hand nehmen
  const pokerHand = room?.settings.mode === 'poker' ? room.poker?.hand : null;
  const mySeat = pokerHand?.seats.find((s) => s.id === playerId);
  const canHoldPoker =
    !!mySeat && !mySeat.folded && room.poker.live && pokerHole?.handNo === room.poker.handNo;
  const [pokerHeld, setPokerHeld] = useState(false);
  useEffect(() => {
    if (!canHoldPoker) setPokerHeld(false);
  }, [canHoldPoker]);
  const togglePokerHold = useCallback(() => {
    if (canHoldPoker) setPokerHeld((h) => !h);
  }, [canHoldPoker]);
  useEffect(() => {
    if (pokerHeld) sfx.pickup();
  }, [pokerHeld]);

  const canPeek = cardReady && !!myCard;
  const togglePeek = useCallback(() => {
    if (canPeek) setPeeking((p) => !p);
  }, [canPeek]);
  const holding = peeking && canPeek;
  const firstHold = useRef(true);
  useEffect(() => {
    if (firstHold.current) {
      firstHold.current = false;
      return;
    }
    sfx.pickup();
  }, [holding]);
  const requestFlip = useCallback(() => {
    if (holding) {
      setFlipRequest((n) => n + 1);
      sfx.flip();
    }
  }, [holding]);
  const onFlipped = useCallback(() => setFlippedOnce(true), []);
  // Große Aufdeck-Show beim ersten Umdrehen der eigenen Karte (sieht nur man selbst)
  const [reveal, setReveal] = useState(null);
  useEffect(() => {
    if (!flippedOnce || !myCard) return undefined;
    const impostor = myCard.role === 'impostor';
    setReveal({ impostor, key: performance.now() });
    sfx.reveal(impostor);
    const t = setTimeout(() => setReveal(null), 2600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flippedOnce]);

  const isHost = !!room && room.hostId === playerId && !kicked;
  // Leertaste: Karte holen/ablegen, F: umdrehen, ^: Konsole (nur Host)
  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      const typing =
        t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
      if (!typing && isHost && (e.code === 'Backquote' || e.key === '^' || e.key === 'Dead')) {
        e.preventDefault();
        setConsoleOpen((v) => !v);
        return;
      }
      if (typing || t instanceof HTMLButtonElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (canHoldPoker) togglePokerHold();
        else togglePeek();
      } else if (e.code === 'KeyF') {
        requestFlip();
      } else if (/^Digit[1-7]$/.test(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        sendEmote(EMOTES[Number(e.code.slice(5)) - 1].type);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePeek, requestFlip, isHost, canHoldPoker, togglePokerHold]);
  useEffect(() => {
    if (!isHost) setConsoleOpen(false);
  }, [isHost]);

  // Mit der Maus geklickte Buttons nicht fokussiert lassen, sonst löst die Leertaste
  // (Karte aufnehmen) den zuletzt geklickten Button noch einmal aus, z. B. "Neu austeilen".
  useEffect(() => {
    const onPointerUp = (e) => {
      if (e.pointerType !== 'mouse') return;
      const button = e.target instanceof Element ? e.target.closest('button') : null;
      if (button && button === document.activeElement) button.blur();
    };
    document.addEventListener('pointerup', onPointerUp);
    return () => document.removeEventListener('pointerup', onPointerUp);
  }, []);

  const create = async (name) => {
    const res = await emitWithAck('room:create', { playerId, name });
    if (!res?.error) enterRoom(res, name);
    return res;
  };
  const join = async (name, code) => {
    const res = await emitWithAck('room:join', { playerId, name, code });
    if (!res?.error) enterRoom(res, name);
    return res;
  };
  const backFromHell = () => {
    setKicked(null);
    resetRoom();
  };
  const rejoin = async () => {
    const k = kicked;
    backFromHell();
    if (k?.code && k?.name) await join(k.name, k.code);
  };
  const leave = () => {
    socket.emit('room:leave');
    resetRoom();
    setUrlRoom(null);
  };

  return (
    <>
      <Toast />
      <BrickThrow />
      {reveal && (
        <div key={reveal.key} className={`reveal-fx ${reveal.impostor ? 'impostor' : 'innocent'}`}>
          <div className="reveal-word">{reveal.impostor ? 'Impostor' : 'Unschuldig'}</div>
        </div>
      )}
      <Scene
        room={room}
        playerId={playerId}
        card={myCard}
        held={holding || (pokerHeld && canHoldPoker)}
        onPokerToggle={togglePokerHold}
        flipRequest={flipRequest}
        onFlipped={onFlipped}
        dealStart={dealStart}
        onCardClick={togglePeek}
        onLook={onLook}
        onSecret={() => setSecretOpen(true)}
        fallStart={kicked?.at ?? null}
        pokerHole={pokerHole}
      />
      {room && lookHint && <div className="look-hint">Maus bewegen (Handy: ziehen) zum Umschauen</div>}
      {kicked ? (
        <div className="hell-overlay">
          <div className="hell-message">
            <h2>Du wurdest in die Hölle gezogen.</h2>
            <p>{kicked.by} hat dich vom Tisch geworfen.</p>
            <div className="buttons">
              <button className="secondary" onClick={backFromHell}>
                Zum Start
              </button>
              {kicked.code && (
                <button className="primary" onClick={rejoin}>
                  Wieder hochklettern
                </button>
              )}
            </div>
          </div>
        </div>
      ) : room ? (
        <Hud
          room={room}
          playerId={playerId}
          hasCard={!!myCard}
          cardReady={canPeek}
          held={holding}
          flippedOnce={flippedOnce}
          onTogglePeek={togglePeek}
          onFlip={requestFlip}
          onLeave={leave}
          pokerHole={pokerHole}
          pokerHeld={pokerHeld && canHoldPoker}
          onTogglePokerHold={togglePokerHold}
        />
      ) : (
        <Landing onCreate={create} onJoin={join} connected={connected} />
      )}
      {room && isHost && consoleOpen && <Console room={room} onClose={() => setConsoleOpen(false)} />}
      {room && secretOpen && (
        <SecretMenu
          current={room.players.find((p) => p.id === playerId)?.skin ?? null}
          hasFace={room.players.find((p) => p.id === playerId)?.face != null}
          onClose={() => setSecretOpen(false)}
        />
      )}
      {!connected && <div className="banner">Keine Verbindung zum Server, verbinde neu …</div>}
    </>
  );
}

/** Kurze Meldung oben in der Mitte (z. B. vom Barkeeper). Auslösen mit dem Event "impostor-toast". */
function Toast() {
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    let timer = null;
    const onToast = (e) => {
      setMsg({ text: String(e.detail), key: performance.now() });
      clearTimeout(timer);
      timer = setTimeout(() => setMsg(null), 3200);
    };
    window.addEventListener('impostor-toast', onToast);
    return () => {
      window.removeEventListener('impostor-toast', onToast);
      clearTimeout(timer);
    };
  }, []);
  return msg ? (
    <div className="toast" key={msg.key}>
      {msg.text}
    </div>
  ) : null;
}
