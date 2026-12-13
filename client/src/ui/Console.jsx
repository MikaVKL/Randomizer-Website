import { useEffect, useRef, useState } from 'react';
import { socket, emitWithAck } from '../socket.js';

/** Nummerierung aus Sicht des Hosts: p1 = Host, danach alle anderen in Sitzreihenfolge. */
export function numberedPlayers(room) {
  const seated = room.players.filter((p) => !p.kicked);
  const host = seated.find((p) => p.id === room.hostId);
  const others = seated.filter((p) => p.id !== room.hostId);
  return (host ? [host, ...others] : others).map((player, i) => ({ n: i + 1, player }));
}

const HELP = [
  '/kick p3        Person 3 in die Hölle schicken (auch: /kick Name)',
  '/players        Nummern aller Personen anzeigen',
  '/deal           Karten (neu) austeilen',
  '/cards          Karten-Modus',
  '/wheel          Glücksrad-Modus',
  '/spin           Glücksrad drehen',
  '/impostors 2    Anzahl festlegen (oder Bereich: /impostors 1-3)',
  '/clear          Ausgabe leeren',
];

function findTarget(room, arg) {
  const list = numberedPlayers(room);
  const m = /^p?(\d+)$/i.exec(arg);
  if (m) return list.find((e) => e.n === Number(m[1])) ?? null;
  const name = arg.toLowerCase();
  return (
    list.find((e) => e.player.name.toLowerCase() === name) ??
    list.find((e) => e.player.name.toLowerCase().startsWith(name)) ??
    null
  );
}

/** Kleiner Vorschlag unter der Eingabe, z. B. "p3 = Lea". */
function preview(room, input) {
  const m = /^\/kick\s+(\S.*)$/i.exec(input.trim());
  if (!m) return null;
  const target = findTarget(room, m[1].trim());
  if (!target) return 'Niemand gefunden';
  if (target.player.id === room.hostId) return `p${target.n} = ${target.player.name} (das bist du)`;
  return `p${target.n} = ${target.player.name}  →  ab in die Hölle`;
}

export default function Console({ room, onClose }) {
  const [input, setInput] = useState('');
  const [log, setLog] = useState([{ text: 'Befehle mit / eingeben. /help zeigt alle.', kind: 'muted' }]);
  const [history, setHistory] = useState([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const inputRef = useRef(null);
  const logRef = useRef(null);
  const roomRef = useRef(room);
  roomRef.current = room;

  useEffect(() => {
    // Erst nach dem Tastendruck fokussieren, sonst landet das ^ im Feld
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    logRef.current?.scrollTo(0, logRef.current.scrollHeight);
  }, [log]);

  const print = (text, kind = '') => setLog((l) => [...l.slice(-60), { text, kind }]);

  const run = async (line) => {
    const r = roomRef.current;
    const [cmd, ...rest] = line.trim().split(/\s+/);
    const arg = rest.join(' ');
    switch ((cmd ?? '').toLowerCase()) {
      case '/help':
      case '/?':
        HELP.forEach((h) => print(h, 'muted'));
        return;
      case '/clear':
        setLog([]);
        return;
      case '/players':
      case '/list':
        numberedPlayers(r).forEach(({ n, player }) =>
          print(`p${n}  ${player.name}${player.id === r.hostId ? '  (Host)' : ''}${player.connected ? '' : '  · weg'}`),
        );
        return;
      case '/kick': {
        if (!arg) return print('Wen denn? Beispiel: /kick p3', 'error');
        const target = findTarget(r, arg);
        if (!target) return print(`"${arg}" sitzt nicht am Tisch. /players zeigt alle.`, 'error');
        if (target.player.id === r.hostId) return print('Dich selbst kannst du nicht rauswerfen.', 'error');
        const res = await emitWithAck('room:kick', { playerId: target.player.id });
        return res?.error ? print(res.error, 'error') : print(`${target.player.name} fährt zur Hölle. 🔥`, 'ok');
      }
      case '/deal': {
        const res = await emitWithAck('round:deal');
        return res?.error ? print(res.error, 'error') : print('Karten ausgeteilt.', 'ok');
      }
      case '/cards':
      case '/karten':
        socket.emit('room:settings', { mode: 'cards' });
        return print('Modus: Karten', 'ok');
      case '/wheel':
      case '/rad':
        socket.emit('room:settings', { mode: 'wheel' });
        return print('Modus: Glücksrad', 'ok');
      case '/spin':
      case '/drehen': {
        const res = await emitWithAck('wheel:spin');
        return res?.error ? print(res.error, 'error') : print('Das Rad dreht sich …', 'ok');
      }
      case '/impostors':
      case '/impostoren': {
        const m = /^(\d)(?:\s*-\s*(\d))?$/.exec(arg);
        if (!m) return print('Beispiel: /impostors 2 oder /impostors 1-3', 'error');
        const a = Number(m[1]);
        const b = m[2] == null ? a : Number(m[2]);
        const [min, max] = [Math.min(a, b), Math.max(a, b)];
        // erst max, dann min setzen (der Server hält min <= max)
        socket.emit('room:settings', { impostorMax: max });
        socket.emit('room:settings', { impostorMin: min });
        return print(min === max ? `Impostoren: ${min}` : `Impostoren: ${min}–${max} (geheim gewürfelt)`, 'ok');
      }
      default:
        return print(`Unbekannter Befehl: ${cmd}. /help zeigt alle.`, 'error');
    }
  };

  const submit = (e) => {
    e.preventDefault();
    const line = input.trim();
    if (!line) return;
    print(`> ${line}`, 'echo');
    setHistory((h) => [...h.filter((x) => x !== line), line].slice(-30));
    setHistoryIndex(-1);
    setInput('');
    run(line.startsWith('/') ? line : `/${line}`);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape' || e.code === 'Backquote' || e.key === '^' || e.key === 'Dead') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowUp' && history.length) {
      e.preventDefault();
      const i = historyIndex < 0 ? history.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(i);
      setInput(history[i]);
    } else if (e.key === 'ArrowDown' && historyIndex >= 0) {
      e.preventDefault();
      const i = historyIndex + 1;
      setHistoryIndex(i >= history.length ? -1 : i);
      setInput(i >= history.length ? '' : history[i]);
    }
  };

  const hint = preview(room, input);
  return (
    <div className="console" onPointerDown={(e) => e.stopPropagation()}>
      <div className="console-log" ref={logRef}>
        {log.map((l, i) => (
          <div key={i} className={l.kind}>
            {l.text}
          </div>
        ))}
      </div>
      <form onSubmit={submit} className="console-input">
        <span>&gt;</span>
        <input
          ref={inputRef}
          value={input}
          spellCheck={false}
          autoComplete="off"
          placeholder="/kick p2"
          // ^ ist auf deutschen Tastaturen eine Tottaste und kann trotzdem durchrutschen
          onChange={(e) => setInput(e.target.value.replace(/[\^`]/g, ''))}
          onKeyDown={onKeyDown}
        />
      </form>
      {hint && <div className="console-hint">{hint}</div>}
    </div>
  );
}
