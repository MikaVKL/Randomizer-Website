import { useEffect, useRef, useState } from 'react';
import { throwBrick } from '../pokerEvents.js';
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
  '/smite p3       Blitz! 30 Sekunden verkohlt (auch mehrere: /smite p2 p3)',
  '/reh p3         Ein Reh rammt die Person vom Stuhl (bis zu 3 auf einmal)',
  '/shrink p3      Schrumpfen (noch mal = wieder normal)',
  '/grow p3        Riesig (noch mal = wieder normal)',
  '/normal p3      Wieder normale Größe (auch: /normal alle)',
  '/swap p2 p4     Zwei Personen tauschen die Plätze',
  '/spotlight p3   Licht aus, Spot an  ·  /spotlight off  wieder an',
  '/ziegel         Ziegel-Gag testen (nur bei dir)',
  '/drink p2 p3    Shot hinstellen (auch: /drink alle); trinken per Klick',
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

/** Mehrere Ziele: "p2 p3 Lea" oder "alle". Gibt { list } oder { error } zurück. */
function findTargets(room, args) {
  if (args.length === 1 && /^(alle|all)$/i.test(args[0])) return { list: numberedPlayers(room) };
  const list = [];
  for (const arg of args) {
    const t = findTarget(room, arg);
    if (!t) return { error: `"${arg}" sitzt nicht am Tisch. /players zeigt alle.` };
    if (!list.includes(t)) list.push(t);
  }
  return list.length ? { list } : { error: 'Wen denn? Beispiel: p3' };
}

const ACTION_HINT = {
  '/kick': 'ab in die Hölle',
  '/smite': 'Blitz',
  '/reh': 'Reh-Angriff',
  '/deer': 'Reh-Angriff',
  '/shrink': 'schrumpfen',
  '/grow': 'wachsen',
  '/normal': 'normale Größe',
  '/swap': 'Plätze tauschen',
  '/spotlight': 'Spotlight',
  '/drink': 'Shot',
};

/** Kleiner Vorschlag unter der Eingabe, z. B. "p3 = Lea → ab in die Hölle". */
function preview(room, input) {
  const [cmd, ...args] = input.trim().split(/\s+/);
  const action = ACTION_HINT[(cmd ?? '').toLowerCase()];
  if (!action || args.length === 0 || args[0] === '') return null;
  if (cmd.toLowerCase() === '/spotlight' && /^(off|aus)$/i.test(args[0])) return 'Licht wieder an';
  const { list, error } = findTargets(room, args);
  if (error) return 'Niemand gefunden';
  const names = list.map((t) => `p${t.n} = ${t.player.name}${t.player.id === room.hostId ? ' (du)' : ''}`).join(', ');
  return `${names}  →  ${action}`;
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
      case '/ziegel':
      case '/brick':
        onClose?.();
        setTimeout(throwBrick, 300);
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
      case '/smite':
      case '/reh':
      case '/deer':
      case '/shrink':
      case '/grow':
      case '/normal':
      case '/drink':
      case '/swap':
      case '/spotlight': {
        const c = cmd.toLowerCase();
        const args = rest.filter(Boolean);
        if (c === '/spotlight' && /^(off|aus)$/i.test(args[0] ?? '')) {
          const res = await emitWithAck('fx:spotlight', { playerIds: [] });
          return res?.error ? print(res.error, 'error') : print('Licht wieder an.', 'ok');
        }
        const { list, error } = findTargets(r, args);
        if (error) return print(error, 'error');
        const ids = list.map((t) => t.player.id);
        const names = list.map((t) => t.player.name).join(', ');
        let res;
        if (c === '/swap') {
          if (list.length !== 2) return print('Genau zwei Personen angeben, z. B. /swap p2 p4', 'error');
          res = await emitWithAck('fx:swap', { playerIds: ids });
          return res?.error ? print(res.error, 'error') : print(`${names} tauschen die Plätze.`, 'ok');
        }
        if (c === '/spotlight') {
          res = await emitWithAck('fx:spotlight', { playerIds: ids.slice(0, 1) });
          if (res?.error) return print(res.error, 'error');
          return print(res.off ? 'Licht wieder an.' : `Spotlight auf ${list[0].player.name}. (/spotlight off zum Ausschalten)`, 'ok');
        }
        if (c === '/smite') {
          res = await emitWithAck('fx:smite', { playerIds: ids });
          return res?.error ? print(res.error, 'error') : print(`⚡ ${names} wurde vom Blitz getroffen.`, 'ok');
        }
        if (c === '/reh' || c === '/deer') {
          res = await emitWithAck('fx:deer', { playerIds: ids.slice(0, 3) });
          return res?.error ? print(res.error, 'error') : print(`🦌 Ein Reh hat es auf ${names} abgesehen.`, 'ok');
        }
        if (c === '/drink') {
          res = await emitWithAck('fx:drink', { playerIds: ids });
          return res?.error ? print(res.error, 'error') : print(`🥃 Shot für ${names}.`, 'ok');
        }
        const size = c === '/shrink' ? 'small' : c === '/grow' ? 'big' : 'normal';
        res = await emitWithAck('fx:size', { playerIds: ids, size });
        return res?.error ? print(res.error, 'error') : print(`${names}: ${ACTION_HINT[c]}.`, 'ok');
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
