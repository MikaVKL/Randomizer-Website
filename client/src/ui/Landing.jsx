import { useState } from 'react';
import { getPrefillName } from '../identity.js';

export default function Landing({ onCreate, onJoin, connected }) {
  const urlCode = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase();
  const [name, setName] = useState(getPrefillName);
  const [code, setCode] = useState(urlCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (action) => {
    if (!name.trim()) return setError('Bitte gib zuerst deinen Namen ein.');
    setBusy(true);
    setError('');
    const res = await action();
    setBusy(false);
    if (res?.error) setError(res.error);
  };

  const join = (e) => {
    e.preventDefault();
    if (code.trim().length !== 4) return setError('Der Raumcode hat 4 Buchstaben.');
    run(() => onJoin(name.trim(), code.trim()));
  };

  return (
    <div className="overlay">
      <div className="panel landing">
        <h1>Impostor Table</h1>
        <p className="subtitle">Setz dich. Der Dealer verteilt die Rollen.</p>

        <label className="field">
          <span>Dein Name</span>
          <input
            value={name}
            maxLength={20}
            autoFocus
            placeholder="z. B. Mika"
            onChange={(e) => setName(e.target.value)}
          />
        </label>

        <form onSubmit={join} className="join-row">
          <input
            className="code-input"
            value={code}
            maxLength={4}
            placeholder="CODE"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
          />
          <button type="submit" className="primary" disabled={busy || !connected}>
            Beitreten
          </button>
        </form>

        <div className="divider">oder</div>

        <button className="secondary wide" disabled={busy || !connected} onClick={() => run(() => onCreate(name.trim()))}>
          Neuen Tisch eröffnen
        </button>

        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
