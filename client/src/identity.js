// Spieler-ID pro Tab (sessionStorage): Neuladen behält den Platz, ein neuer Tab ist ein neuer Spieler.
// Der Name wird dauerhaft gemerkt (localStorage, nur zum Vorausfüllen) und zusätzlich pro Tab
// (sessionStorage): Mehrere Tabs im selben Browser überschreiben sich sonst gegenseitig den Namen.
const ID_KEY = 'impostorTable.playerId';
const ROOM_KEY = 'impostorTable.room';
const NAME_KEY = 'impostorTable.name';
const TAB_NAME_KEY = 'impostorTable.tabName';

function randomId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getPlayerId() {
  let id = sessionStorage.getItem(ID_KEY);
  if (!id) {
    id = randomId();
    sessionStorage.setItem(ID_KEY, id);
  }
  return id;
}

export const setPlayerId = (id) => sessionStorage.setItem(ID_KEY, id);
export const getSavedRoom = () => sessionStorage.getItem(ROOM_KEY);
export const setSavedRoom = (code) =>
  code ? sessionStorage.setItem(ROOM_KEY, code) : sessionStorage.removeItem(ROOM_KEY);
/** Name dieses Tabs (für automatisches Wiederverbinden und "Wieder hochklettern") */
export const getSavedName = () => sessionStorage.getItem(TAB_NAME_KEY) ?? '';
/** Zuletzt benutzter Name im Browser, nur zum Vorausfüllen des Eingabefelds */
export const getPrefillName = () => sessionStorage.getItem(TAB_NAME_KEY) ?? localStorage.getItem(NAME_KEY) ?? '';
export const setSavedName = (name) => {
  sessionStorage.setItem(TAB_NAME_KEY, name);
  localStorage.setItem(NAME_KEY, name);
};
