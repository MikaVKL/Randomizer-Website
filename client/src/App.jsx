import { useCallback, useEffect, useRef, useState } from 'react';
import { socket, emitWithAck } from './socket.js';
import { getPlayerId, setPlayerId, getSavedRoom, setSavedRoom, getSavedName, setSavedName } from './identity.js';
import { cardLandTime } from './layout.js';
import { syncLooks } from './looks.js';
import Scene from './scene/Scene.jsx';
import Landing from './ui/Landing.jsx';
import Hud from './ui/Hud.jsx';
import SecretMenu from './ui/SecretMenu.jsx';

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
  const [connected, setConnected] = useState(socket.connected);
  const [secretOpen, setSecretOpen] = useState(false);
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

    socket.on('room:state', onState);
    socket.on('card', setCard);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    if (socket.connected) onConnect();
    return () => {
      socket.off('room:state', onState);
      socket.off('card', setCard);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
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

  const canPeek = cardReady && !!myCard;
  const togglePeek = useCallback(() => {
    if (canPeek) setPeeking((p) => !p);
  }, [canPeek]);
  const holding = peeking && canPeek;
  const requestFlip = useCallback(() => {
    if (holding) setFlipRequest((n) => n + 1);
  }, [holding]);
  const onFlipped = useCallback(() => setFlippedOnce(true), []);

  // Leertaste: Karte holen/ablegen, F: umdrehen
  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLButtonElement || t instanceof HTMLSelectElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePeek();
      } else if (e.code === 'KeyF') {
        requestFlip();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePeek, requestFlip]);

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
  const leave = () => {
    socket.emit('room:leave');
    resetRoom();
    setUrlRoom(null);
  };

  return (
    <>
      <Scene
        room={room}
        playerId={playerId}
        card={myCard}
        held={holding}
        flipRequest={flipRequest}
        onFlipped={onFlipped}
        dealStart={dealStart}
        onCardClick={togglePeek}
        onLook={onLook}
        onSecret={() => setSecretOpen(true)}
      />
      {room && lookHint && <div className="look-hint">Maus bewegen (Handy: ziehen) zum Umschauen</div>}
      {room ? (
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
        />
      ) : (
        <Landing onCreate={create} onJoin={join} connected={connected} />
      )}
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
