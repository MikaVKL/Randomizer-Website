import { useCallback, useEffect, useRef, useState } from 'react';
import { socket, emitWithAck } from './socket.js';
import { getPlayerId, setPlayerId, getSavedRoom, setSavedRoom, getSavedName, setSavedName } from './identity.js';
import { cardLandTime } from './layout.js';
import Scene from './scene/Scene.jsx';
import Landing from './ui/Landing.jsx';
import Hud from './ui/Hud.jsx';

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
  const [peeking, setPeeking] = useState(false);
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
      }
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

  useEffect(() => {
    const onKey = (e) => {
      if (e.code !== 'Space' || e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement || e.target instanceof HTMLSelectElement) return;
      e.preventDefault();
      togglePeek();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePeek]);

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
        peeking={peeking && canPeek}
        dealStart={dealStart}
        onCardClick={togglePeek}
        onLook={onLook}
      />
      {room && lookHint && <div className="look-hint">Ziehen (oder A/D, Pfeiltasten) zum Umschauen</div>}
      {room ? (
        <Hud
          room={room}
          playerId={playerId}
          hasCard={!!myCard}
          cardReady={canPeek}
          peeking={peeking && canPeek}
          onTogglePeek={togglePeek}
          onLeave={leave}
        />
      ) : (
        <Landing onCreate={create} onJoin={join} connected={connected} />
      )}
      {!connected && <div className="banner">Keine Verbindung zum Server, verbinde neu …</div>}
    </>
  );
}
