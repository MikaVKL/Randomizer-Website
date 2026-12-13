// Kartensets: liegen als JSON-Dateien im Datenordner des Hosts, damit eigene Buffs/Debuffs
// Neustarts und Projekt-Updates überleben. Beim ersten Start werden die Vorlagen aus
// server/decks/ dorthin kopiert.
import { readFileSync, readdirSync, writeFileSync, renameSync, mkdirSync, existsSync, copyFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const TEMPLATE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'decks');
export const DATA_DIR = process.env.DATA_DIR || path.join(homedir(), '.impostor-table');
const DECK_DIR = path.join(DATA_DIR, 'decks');

const MAX_EFFECTS = 300;
const MAX_TEXT = 200;
export const ROLES = ['impostor', 'innocent'];
export const EFFECT_TYPES = ['buff', 'debuff'];

const cleanText = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function clamp01(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
}

/** Bringt ein (evtl. altes oder vom Client geschicktes) Kartenset in das aktuelle Format. */
export function normalizeDeck(raw, id) {
  const source = raw && typeof raw === 'object' ? raw : {};
  // Altes Format (impostorTasks / innocentChallenges) wird übernommen.
  const effects = Array.isArray(source.effects)
    ? source.effects
    : [
        ...(source.impostorTasks ?? []).map((text) => ({ role: 'impostor', type: 'debuff', text })),
        ...(source.innocentChallenges ?? []).map((text) => ({ role: 'innocent', type: 'debuff', text })),
      ];

  return {
    id,
    name: cleanText(source.name, 40) || id,
    impostorTitle: cleanText(source.impostorTitle, 20) || 'IMPOSTOR',
    innocentTitle: cleanText(source.innocentTitle, 20) || 'UNSCHULDIG',
    impostorDefault: cleanText(source.impostorDefault, MAX_TEXT) || 'Sabotiere die Gruppe, ohne aufzufliegen.',
    innocentDefault: cleanText(source.innocentDefault, MAX_TEXT) || 'Überlebe und finde heraus, wer der Impostor ist.',
    effectChance: clamp01(source.effectChance ?? source.innocentChallengeChance, 0.6),
    effects: effects
      .filter((e) => e && ROLES.includes(e.role) && EFFECT_TYPES.includes(e.type))
      .map((e) => ({ role: e.role, type: e.type, text: cleanText(e.text, MAX_TEXT) }))
      .filter((e) => e.text)
      .slice(0, MAX_EFFECTS),
  };
}

function ensureDataDir() {
  if (existsSync(DECK_DIR) && readdirSync(DECK_DIR).some((f) => f.endsWith('.json'))) return;
  mkdirSync(DECK_DIR, { recursive: true });
  for (const file of readdirSync(TEMPLATE_DIR)) {
    if (file.endsWith('.json')) copyFileSync(path.join(TEMPLATE_DIR, file), path.join(DECK_DIR, file));
  }
  console.log(`Kartensets angelegt in ${DECK_DIR}`);
}

const isValidId = (id) => typeof id === 'string' && /^[a-z0-9-]{1,48}$/.test(id);
const fileOf = (id) => path.join(DECK_DIR, `${id}.json`);

/** Alle Kartensets, sortiert nach Name. Wird bei Bedarf frisch von der Platte gelesen. */
export function getDecks() {
  ensureDataDir();
  const decks = new Map();
  for (const file of readdirSync(DECK_DIR).sort()) {
    if (!file.endsWith('.json')) continue;
    const id = file.slice(0, -'.json'.length);
    if (!isValidId(id)) continue;
    try {
      decks.set(id, normalizeDeck(JSON.parse(readFileSync(path.join(DECK_DIR, file), 'utf8')), id));
    } catch (err) {
      console.error(`Kartenset ${file} konnte nicht gelesen werden: ${err.message}`);
    }
  }
  return new Map([...decks].sort(([, a], [, b]) => a.name.localeCompare(b.name, 'de')));
}

export function saveDeck(id, raw) {
  if (!isValidId(id)) throw new Error('Ungültige Set-ID.');
  ensureDataDir();
  const deck = normalizeDeck(raw, id);
  const { id: _omit, ...stored } = deck;
  // Erst in eine Temp-Datei schreiben, dann umbenennen: So bleibt die Datei nie halb geschrieben.
  const tmp = `${fileOf(id)}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(stored, null, 2)}\n`, 'utf8');
  renameSync(tmp, fileOf(id));
  return deck;
}

export function createDeck(name) {
  const decks = getDecks();
  const base =
    cleanText(name, 40)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'set';
  let id = base;
  for (let i = 2; decks.has(id); i++) id = `${base}-${i}`;
  return saveDeck(id, { name: cleanText(name, 40) || 'Neues Set', effects: [] });
}

export function deleteDeck(id) {
  const decks = getDecks();
  if (!decks.has(id)) throw new Error('Dieses Set gibt es nicht.');
  if (decks.size <= 1) throw new Error('Das letzte Set kann nicht gelöscht werden.');
  rmSync(fileOf(id));
}
