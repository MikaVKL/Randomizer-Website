import { useEffect, useRef, useState } from 'react';
import { emitWithAck } from '../socket.js';
import { sfx } from '../sound.js';
import { VOTE_SUSPENSE_MS } from '../fx.js';

const nameOf = (room, id) => room.players.find((p) => p.id === id)?.name ?? '?';

/** Abstimmen im Karten-Modus: Wer ist der Impostor? */
export function VotePanel({ room, playerId, isHost, setError }) {
  const vote = room.vote;
  const [mine, setMine] = useState(null);
  useEffect(() => setMine(null), [vote?.round]);
  if (!vote || vote.result) return null;
  const canVote = room.dealOrder.includes(playerId) && room.players.some((p) => p.id === playerId && !p.kicked);
  const voters = room.dealOrder.filter((id) => room.players.some((p) => p.id === id && !p.kicked));
  const voted = new Set(vote.voted);
  const cast = async (target) => {
    setError('');
    setMine(target);
    sfx.pickup();
    const res = await emitWithAck('vote:cast', { target });
    if (res?.error) setError(res.error);
  };
  const end = async (cancel) => {
    setError('');
    const res = await emitWithAck('vote:end', { cancel });
    if (res?.error) setError(res.error);
  };
  return (
    <div className="vote-panel">
      <div className="vote-title">🗳️ Wer ist der Impostor?</div>
      {canVote ? (
        <div className="vote-options">
          {voters
            .filter((id) => id !== playerId)
            .map((id) => (
              <button key={id} className={mine === id ? 'primary' : 'secondary'} onClick={() => cast(id)}>
                {nameOf(room, id)}
              </button>
            ))}
          <button className={mine === 'skip' ? 'primary' : 'secondary ghost'} onClick={() => cast('skip')}>
            Überspringen
          </button>
        </div>
      ) : (
        <div className="muted">Du spielst diese Runde nicht mit und schaust zu.</div>
      )}
      <div className="vote-progress muted">
        {voted.size}/{voters.length} abgestimmt ·{' '}
        {voters.map((id) => (
          <span key={id} className={voted.has(id) ? 'done' : ''}>
            {voted.has(id) ? '✓' : '…'} {nameOf(room, id)}
          </span>
        ))}
      </div>
      {mine && <div className="muted hint">Du kannst dich noch umentscheiden, bis alle abgestimmt haben.</div>}
      {isHost && (
        <div className="buttons">
          <button className="small" onClick={() => end(false)} disabled={voted.size === 0}>
            Jetzt auswerten
          </button>
          <button className="small ghost" onClick={() => end(true)}>
            Abbrechen
          </button>
        </div>
      )}
    </div>
  );
}

/** Wie weit ist die Auflösung? 0 = Trommelwirbel, 1 = Rausgewählt, 2 = Rolle aufgedeckt */
function useResultStage(result, key) {
  const [stage, setStage] = useState(0);
  const startRef = useRef({ key: null, at: 0 });
  if (result && startRef.current.key !== key) startRef.current = { key, at: performance.now() - result.age };
  useEffect(() => {
    if (!result) return undefined;
    const at = startRef.current.at;
    const fresh = performance.now() - at < 1500;
    // Rolle erst zeigen, wenn der Türsteher zugeschlagen hat (bzw. kurz nach dem Rausgewählt)
    const roleAt = VOTE_SUSPENSE_MS + (result.impostor ? 4400 : 1600);
    const set = () => {
      const t = performance.now() - at;
      setStage(t < VOTE_SUSPENSE_MS ? 0 : t < roleAt ? 1 : 2);
    };
    set();
    const timers = [];
    const tick = setInterval(set, 200);
    if (fresh) {
      sfx.drumroll(VOTE_SUSPENSE_MS / 1000);
      if (result.impostor === false || !result.accusedId) {
        timers.push(setTimeout(() => sfx.sadTrombone(), Math.max(0, at + roleAt - performance.now())));
      }
    }
    return () => {
      clearInterval(tick);
      timers.forEach(clearTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return stage;
}

/** Großes Ergebnis in der Bildmitte und Aufschlüsselung der Stimmen. */
export function VoteResult({ room }) {
  const result = room.settings.mode === 'cards' ? room.vote?.result : null;
  const key = result ? `${room.vote.round}:${result.at}` : null;
  const stage = useResultStage(result, key);
  const [hidden, setHidden] = useState(false);
  useEffect(() => setHidden(false), [key]);
  if (!result || hidden) return null;
  const accused = result.accusedName;
  const votes = Object.entries(result.votes);
  const impostorList = result.impostors.length ? result.impostors.join(' & ') : 'niemand';
  return (
    <div className={`vote-result stage-${stage} ${result.impostor ? 'caught' : 'missed'}`}>
      {stage === 0 && <div className="vote-headline">Die Stimmen werden ausgezählt …</div>}
      {stage >= 1 && (
        <div className="vote-headline">
          {accused ? (
            <>
              <strong>{accused}</strong> wurde rausgewählt
              <span className="muted"> ({result.tally[result.accusedId]} {result.tally[result.accusedId] === 1 ? 'Stimme' : 'Stimmen'})</span>
            </>
          ) : (
            <>Niemand wurde rausgewählt{result.skips ? ' (Gleichstand oder übersprungen)' : ' (Gleichstand)'}</>
          )}
        </div>
      )}
      {stage >= 2 && accused && (
        <div className={`vote-verdict ${result.impostor ? 'impostor' : 'innocent'}`}>
          {result.impostor ? `${accused} war ein IMPOSTOR!` : `${accused} war UNSCHULDIG.`}
        </div>
      )}
      {stage >= 2 && (
        <>
          <div className="vote-truth">
            {result.impostors.length === 1 ? 'Impostor war' : 'Impostoren waren'}: <strong>{impostorList}</strong>
          </div>
          <div className="vote-breakdown">
            {votes.map(([voter, target]) => (
              <span key={voter}>
                {nameOf(room, voter)} → {target === 'skip' ? 'übersprungen' : nameOf(room, target)}
              </span>
            ))}
          </div>
          <button className="small ghost" onClick={() => setHidden(true)}>
            Schließen
          </button>
        </>
      )}
    </div>
  );
}

/** Knopf für den Host: Abstimmung starten */
export function StartVoteButton({ room, setError }) {
  if (room.vote && !room.vote.result) return null;
  const start = async () => {
    setError('');
    const res = await emitWithAck('vote:start');
    if (res?.error) setError(res.error);
  };
  return (
    <button className="primary vote-start" onClick={start}>
      {room.vote?.result ? 'Nochmal abstimmen' : 'Abstimmen'}
    </button>
  );
}
