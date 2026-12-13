import { useCallback, useEffect, useRef, useState } from 'react';
import { socket, emitWithAck } from '../socket.js';

const ROLES = [
  { id: 'impostor', title: 'Impostor' },
  { id: 'innocent', title: 'Unschuldig' },
];

let keyCounter = 0;
const withKeys = (deck) => ({ ...deck, effects: deck.effects.map((e) => ({ ...e, key: ++keyCounter })) });
const withoutKeys = (deck) => ({ ...deck, effects: deck.effects.map(({ key, ...e }) => e) });

/**
 * Editor für Kartensets (nur Host). Änderungen werden automatisch gespeichert und liegen
 * dauerhaft auf dem Rechner, auf dem der Server läuft.
 */
export default function DeckEditor({ room, onClose }) {
  const deckId = room.settings.deck;
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const pending = useRef(null); // { id, deck, timer }

  const flush = useCallback(async () => {
    const job = pending.current;
    if (!job) return;
    clearTimeout(job.timer);
    pending.current = null;
    setStatus('Speichert …');
    const res = await emitWithAck('deck:save', { id: job.id, deck: withoutKeys(job.deck) });
    if (res?.error) {
      setError(res.error);
      setStatus('');
    } else {
      setError('');
      setStatus('Gespeichert ✓');
    }
  }, []);

  // Set laden, wenn das aktive Set wechselt (vorher Ungespeichertes sichern).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await flush();
      if (!deckId) return;
      const res = await emitWithAck('deck:get', { id: deckId });
      if (cancelled) return;
      if (res?.error) setError(res.error);
      else {
        setDraft(withKeys(res.deck));
        setStatus('');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [deckId, flush]);

  // Beim Schließen nichts verlieren.
  useEffect(() => () => void flush(), [flush]);

  const update = (change) => {
    setDraft((current) => {
      const next = typeof change === 'function' ? change(current) : { ...current, ...change };
      clearTimeout(pending.current?.timer);
      pending.current = { id: next.id, deck: next, timer: setTimeout(flush, 600) };
      setStatus('Ungespeichert …');
      return next;
    });
  };

  const updateEffect = (key, patch) =>
    update((d) => ({ ...d, effects: d.effects.map((e) => (e.key === key ? { ...e, ...patch } : e)) }));
  const removeEffect = (key) => update((d) => ({ ...d, effects: d.effects.filter((e) => e.key !== key) }));
  const addEffect = (role, type) =>
    update((d) => ({ ...d, effects: [...d.effects, { role, type, text: '', key: ++keyCounter, isNew: true }] }));

  const createSet = async () => {
    const name = window.prompt('Name des neuen Kartensets:');
    if (!name?.trim()) return;
    await flush();
    const res = await emitWithAck('deck:create', { name });
    if (res?.error) setError(res.error);
  };
  const deleteSet = async () => {
    if (!draft || !window.confirm(`Kartenset „${draft.name}“ wirklich löschen?`)) return;
    clearTimeout(pending.current?.timer);
    pending.current = null;
    const res = await emitWithAck('deck:delete', { id: draft.id });
    if (res?.error) setError(res.error);
  };
  const close = async () => {
    await flush();
    onClose();
  };

  return (
    <div className="overlay editor-overlay" onKeyDown={(e) => e.stopPropagation()}>
      <div className="panel editor" role="dialog" aria-label="Karten bearbeiten">
        <header className="editor-head">
          <h2>Karten bearbeiten</h2>
          <span className="muted save-status">{status}</span>
          <button className="small" onClick={close}>
            Fertig
          </button>
        </header>

        <div className="editor-row">
          <label className="field grow">
            <span>Aktives Kartenset</span>
            <select value={deckId ?? ''} onChange={(e) => socket.emit('room:settings', { deck: e.target.value })}>
              {room.decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <button className="small" onClick={createSet}>
            + Neues Set
          </button>
          <button className="small danger" onClick={deleteSet} disabled={room.decks.length <= 1}>
            Set löschen
          </button>
        </div>

        {error && <p className="error">{error}</p>}

        {draft && (
          <>
            <div className="editor-row">
              <label className="field grow">
                <span>Name</span>
                <input value={draft.name} maxLength={40} onChange={(e) => update({ name: e.target.value })} />
              </label>
              <label className="field chance">
                <span>Effekt-Chance: {Math.round(draft.effectChance * 100)} %</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(draft.effectChance * 100)}
                  onChange={(e) => update({ effectChance: Number(e.target.value) / 100 })}
                />
              </label>
            </div>
            <p className="muted hint-text">
              So wahrscheinlich bekommt eine Karte einen Buff oder Debuff. 0 % = nur Rollen.{' '}
              <code>{'{player}'}</code> wird durch einen zufälligen Mitspieler ersetzt.
            </p>

            <div className="editor-columns">
              {ROLES.map((role) => {
                const effects = draft.effects.filter((e) => e.role === role.id);
                const defaultKey = role.id === 'impostor' ? 'impostorDefault' : 'innocentDefault';
                return (
                  <section key={role.id} className={`role-column ${role.id}`}>
                    <h3>
                      {role.title} <span className="muted">({effects.length})</span>
                    </h3>
                    <label className="field">
                      <span>Text ohne Effekt</span>
                      <input
                        value={draft[defaultKey]}
                        maxLength={200}
                        onChange={(e) => update({ [defaultKey]: e.target.value })}
                      />
                    </label>
                    <ul className="effect-list">
                      {effects.map((effect) => (
                        <li key={effect.key} className="effect">
                          <button
                            className={`type-chip ${effect.type}`}
                            title="Zwischen Buff und Debuff wechseln"
                            onClick={() =>
                              updateEffect(effect.key, { type: effect.type === 'buff' ? 'debuff' : 'buff' })
                            }
                          >
                            {effect.type === 'buff' ? '+ Buff' : '− Debuff'}
                          </button>
                          <input
                            value={effect.text}
                            maxLength={200}
                            autoFocus={effect.isNew}
                            placeholder="Effekt beschreiben …"
                            aria-label={`${effect.type === 'buff' ? 'Buff' : 'Debuff'} für ${role.title}`}
                            onChange={(e) => updateEffect(effect.key, { text: e.target.value })}
                          />
                          <button
                            className="icon-button"
                            title="Löschen"
                            aria-label="Effekt löschen"
                            onClick={() => removeEffect(effect.key)}
                          >
                            ✕
                          </button>
                        </li>
                      ))}
                      {effects.length === 0 && <li className="muted empty">Noch keine Effekte.</li>}
                    </ul>
                    <div className="add-row">
                      <button className="small buff-add" onClick={() => addEffect(role.id, 'buff')}>
                        + Buff
                      </button>
                      <button className="small debuff-add" onClick={() => addEffect(role.id, 'debuff')}>
                        + Debuff
                      </button>
                    </div>
                  </section>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
