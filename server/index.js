import express from 'express';
import compression from 'compression';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import { getDecks, saveDeck, createDeck, deleteDeck, DATA_DIR } from './decks.js';
import { act as pokerAct, legalActions, potSize, startHand } from './poker.js';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const DIST_DIR = path.join(__dirname, '..', 'dist');

const MAX_PLAYERS = 10;
const HOST_HANDOFF_MS = 30_000;
const PACK_AUTO_OPEN_MS = 30_000; // Reißt der Host das Booster-Pack nicht auf, öffnet es sich von selbst
const PACK_COLORS = new Set(['blue', 'purple', 'red']);
const MAX_WEIGHT = 10; // Chance je Impostor-Anzahl: 0 (nie) bis 10
const EMPTY_ROOM_TTL_MS = 15 * 60_000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
// Geheime Figuren (müssen zu client/src/scene/skins.jsx passen)
const SKINS = new Set(['kapitaen', 'hawaii', 'agent', 'blechmann', 'importfigur', 'banane', 'arbeiter']);
// Eigenes Gesicht: kleines Bild (wird im Browser verkleinert), nur im Arbeitsspeicher
const MAX_FACE_BYTES = 200 * 1024;
const FACE_DATA_URL = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/;
// Glücksrad
const MAX_WHEEL_ENTRIES = 24;
const MAX_WHEEL_ENTRY_LENGTH = 32;
const WHEEL_SPIN_MS = 6500; // inklusive Schubs des Dealers
// Spaß-Effekte des Hosts
const SMITE_MS = 30_000;
const DRUNK_MS = 20_000;
const MAX_DRUNK_LEVEL = 5;
const DRINK_COOLDOWN_MS = 2600;
// Selbstbedienung an der Bar: Barkeeper zapft, das Glas fliegt zum Platz
const SERVE_MS = 2400;
const ORDER_WINDOW_MS = 60_000;
const ORDER_LIMIT = 3; // mehr Bestellungen pro Minute: Flasche an den Kopf
const BONK_MS = 30_000;
const MAX_SHOTS = 3;
// Kick: so lange läuft die Höllen-Animation, bevor der Platz frei wird
const KICK_ANIMATION_MS = Number(process.env.KICK_ANIMATION_MS) || 4000;
// Poker
const POKER_BLINDS = [10, 20, 50, 100]; // Big Blind; Small Blind ist die Hälfte
const POKER_START_CHIPS = [500, 1000, 2000, 5000];
const POKER_TURN_MS = Number(process.env.POKER_TURN_MS) || 30_000;
const POKER_AWAY_MS = 4000; // wer weg ist, passt/schiebt nach kurzer Zeit automatisch
const POKER_NEXT_HAND_MS = Number(process.env.POKER_NEXT_HAND_MS) || 9000;

// ---------------------------------------------------------------------------
// Zufall (kryptografisch, damit niemand Muster findet)
// ---------------------------------------------------------------------------
const pick = (list) => list[randomInt(list.length)];

function pickWeighted(items, count, weightOf) {
  const pool = items.map((item) => ({ item, weight: weightOf(item) }));
  const picked = new Set();
  while (picked.size < count && pool.length > 0) {
    const total = pool.reduce((sum, entry) => sum + entry.weight, 0);
    let roll = randomInt(total);
    const index = pool.findIndex((entry) => (roll -= entry.weight) < 0);
    picked.add(pool[index].item);
    pool.splice(index, 1);
  }
  return picked;
}

function fillPlaceholders(text, self, participants) {
  if (!text.includes('{player}')) return text;
  const others = participants.filter((p) => p !== self);
  const name = others.length > 0 ? pick(others).name : 'jemand';
  return text.replaceAll('{player}', name);
}

/** Zieht ohne Zurücklegen, damit in einer Runde keine Karte doppelt vorkommt (solange der Vorrat reicht). */
function drawPile(list) {
  let pile = [];
  return () => {
    if (pile.length === 0) pile = [...list];
    return pile.splice(randomInt(pile.length), 1)[0];
  };
}

function buildCards(deck, impostors, participants, revealTeammates) {
  const draw = {
    impostor: drawPile(deck.effects.filter((e) => e.role === 'impostor')),
    innocent: drawPile(deck.effects.filter((e) => e.role === 'innocent')),
  };
  const hasEffects = {
    impostor: deck.effects.some((e) => e.role === 'impostor'),
    innocent: deck.effects.some((e) => e.role === 'innocent'),
  };

  const cards = new Map();
  for (const self of participants) {
    const role = impostors.has(self) ? 'impostor' : 'innocent';
    const withEffect = hasEffects[role] && randomInt(1000) < deck.effectChance * 1000;
    const effect = withEffect ? draw[role]() : null;
    // Optional: Impostoren sehen, wer noch Impostor ist (geht nur an die Impostoren selbst).
    const teammates =
      role === 'impostor' && revealTeammates ? [...impostors].filter((p) => p !== self).map((p) => p.name) : null;
    cards.set(self, {
      role,
      title: role === 'impostor' ? deck.impostorTitle : deck.innocentTitle,
      effectType: effect?.type ?? null,
      label: effect ? (effect.type === 'buff' ? 'Buff' : 'Debuff') : 'Dein Ziel',
      text: effect
        ? fillPlaceholders(effect.text, self, participants)
        : role === 'impostor'
          ? deck.impostorDefault
          : deck.innocentDefault,
      teammates,
    });
  }
  return cards;
}

// ---------------------------------------------------------------------------
// Räume
// ---------------------------------------------------------------------------
/** @type {Map<string, any>} */
const rooms = new Map();

function newRoomCode() {
  let code;
  do {
    code = Array.from({ length: 4 }, () => pick(CODE_ALPHABET)).join('');
  } while (rooms.has(code));
  return code;
}

const isConnected = (player) => player.sockets.size > 0;
const isSeated = (player) => isConnected(player) && !player.kicked;
const isSpinning = (room) => room.wheel.spin != null && Date.now() - room.wheel.spin.at < WHEEL_SPIN_MS;

function cleanWheelText(text) {
  return String(text ?? '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim().slice(0, MAX_WHEEL_ENTRY_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_WHEEL_ENTRIES);
}

/** Warum gerade nicht ausgeteilt werden kann (oder null). */
function dealProblem(room) {
  if (room.players.filter(isSeated).length < 2) return 'Es müssen mindestens 2 Spieler am Tisch sitzen.';
  const decks = getDecks();
  if (!(decks.get(room.settings.deck) ?? decks.values().next().value)) return 'Kein gültiges Kartenset gefunden.';
  return null;
}

/** Anzahl Impostoren dieser Runde: zwischen min und max, gewichtet nach den eingestellten Chancen. */
function rollImpostorCount(settings, playerCount) {
  const max = Math.min(settings.impostorMax, playerCount);
  const min = Math.min(settings.impostorMin, max);
  const options = [];
  for (let n = min; n <= max; n++) options.push({ n, w: Math.max(0, settings.impostorWeights?.[n] ?? 5) });
  const total = options.reduce((sum, o) => sum + o.w, 0);
  if (total <= 0) return options[randomInt(options.length)].n; // alle auf 0: gleich verteilt
  let r = randomInt(total);
  for (const o of options) {
    if (r < o.w) return o.n;
    r -= o.w;
  }
  return max;
}

function closePack(room, phase) {
  clearTimeout(room.packTimer);
  room.packTimer = null;
  if (room.phase === 'pack') room.phase = phase;
}

/** Pack ist offen: jetzt wirklich austeilen. */
function openPack(room) {
  if (room.phase !== 'pack' || !rooms.has(room.code)) return null;
  closePack(room, 'lobby');
  const err = room.settings.mode === 'poker' ? startPokerHand(room) : dealRound(room);
  if (err) broadcast(room);
  return err;
}

function dealRound(room) {
  const problem = dealProblem(room);
  if (problem) return problem;
  const participants = room.players.filter(isSeated);
  const decks = getDecks();
  const deck = decks.get(room.settings.deck) ?? decks.values().next().value;

  const impostorCount = rollImpostorCount(room.settings, participants.length);
  // Wer letzte Runde Impostor war, wird seltener erneut gezogen (Gewicht 1 statt 3).
  const impostors = pickWeighted(participants, impostorCount, (p) => (room.lastImpostors.has(p.id) ? 1 : 3));

  const cards = buildCards(deck, impostors, participants, room.settings.revealTeammates);
  for (const p of room.players) {
    p.card = cards.get(p) ?? null;
    if (p.look) p.look.holding = false;
  }

  room.lastImpostors = new Set([...impostors].map((p) => p.id));
  room.round += 1;
  room.phase = 'dealt';
  room.hue = randomInt(360); // gemeinsame Kartenfarbe dieser Runde
  room.dealOrder = participants.map((p) => p.id);
  room.kickedCards.clear();
  room.vote = null; // neue Runde, neue Abstimmung

  // Bewusst ohne Rollen: Die Konsole des Hosts verrät nichts.
  console.log(`[${room.code}] Runde ${room.round} an ${participants.length} Spieler ausgeteilt`);
  broadcast(room);
  for (const p of participants) sendCard(room, p);
  return null;
}

function publicState(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    round: room.round,
    phase: room.phase,
    packRound: room.packRound ?? 0,
    settings: room.settings,
    spotlight: room.spotlight ?? null,
    wheel: {
      entries: room.wheel.entries,
      // Alter der Drehung, damit später Dazukommende sofort den richtigen Stand sehen
      spin: room.wheel.spin ? { ...room.wheel.spin, age: Date.now() - room.wheel.spin.at } : null,
    },
    // Die gewürfelte Impostor-Anzahl ist bewusst NICHT enthalten.
    hue: room.hue,
    dealOrder: room.dealOrder,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      connected: isConnected(p) && !p.kicked,
      kicked: p.kicked ? true : undefined,
      look: p.look ?? null,
      skin: p.skin ?? null,
      face: p.face?.version ?? null, // nur eine Versionsnummer; das Bild selbst kommt per HTTP
      // Effekte: Restzeiten in ms (die Clients rechnen lokal weiter)
      charredMs: Math.max(0, (p.charredUntil ?? 0) - Date.now()),
      drunkMs: Math.max(0, (p.drunkUntil ?? 0) - Date.now()),
      drunkLevel: (p.drunkUntil ?? 0) > Date.now() ? (p.drunkLevel ?? 1) : 0,
      bonkMs: Math.max(0, (p.bonkUntil ?? 0) - Date.now()),
      size: p.size ?? 'normal',
      shots: p.shots ?? 0,
    })),
    decks: [...getDecks().values()].map((d) => ({ id: d.id, name: d.name })),
    poker: room.settings.mode === 'poker' ? publicPoker(room) : null,
    vote: publicVote(room),
    // Chips pro Spieler (Poker und Spielautomaten teilen sich das Konto)
    chips: Object.fromEntries(room.players.filter((p) => !p.kicked).map((p) => [p.id, liveChips(room, p)])),
  };
}

// ---------------------------------------------------------------------------
// Abstimmung: Wer ist der Impostor? (Karten-Modus, nach dem Austeilen)
// ---------------------------------------------------------------------------
/** Wer darf abstimmen: alle aus der Runde, die noch am Tisch sind. */
function voters(room) {
  return room.players.filter((p) => room.dealOrder.includes(p.id) && !p.kicked);
}

function publicVote(room) {
  const v = room.vote;
  if (!v || v.round !== room.round) return null;
  return {
    round: v.round,
    // Während der Abstimmung nur WER schon abgestimmt hat, nicht für wen
    voted: [...v.votes.keys()],
    result: v.result ? { ...v.result, age: Date.now() - v.result.at } : null,
  };
}

function finishVote(room) {
  const v = room.vote;
  if (!v || v.result) return;
  const tally = {};
  let skips = 0;
  for (const target of v.votes.values()) {
    if (target === 'skip') skips += 1;
    else tally[target] = (tally[target] ?? 0) + 1;
  }
  const ranked = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  const [top, second] = ranked;
  // Rausgewählt wird nur, wer allein die meisten Stimmen hat (und mehr als "Überspringen")
  const accusedId = top && (!second || top[1] > second[1]) && top[1] > skips ? top[0] : null;
  const nameOf = (id) => room.players.find((p) => p.id === id)?.name ?? '?';
  v.result = {
    at: Date.now(),
    votes: Object.fromEntries(v.votes),
    tally,
    skips,
    accusedId,
    accusedName: accusedId ? nameOf(accusedId) : null,
    impostor: accusedId ? room.lastImpostors.has(accusedId) : null,
    // Nach der Abstimmung wird aufgelöst, wer es wirklich war
    impostors: [...room.lastImpostors].map(nameOf),
  };
  console.log(`[${room.code}] Abstimmung beendet${accusedId ? '' : ' (niemand rausgewählt)'}`);
}

/** Alle, die abstimmen können und verbunden sind, haben abgestimmt? */
function maybeFinishVote(room) {
  const v = room.vote;
  if (!v || v.result) return;
  const open = voters(room).filter((p) => isConnected(p) && !v.votes.has(p.id));
  if (open.length === 0 && v.votes.size > 0) finishVote(room);
}

function broadcast(room) {
  room.lastActivity = Date.now();
  io.to(room.code).emit('room:state', publicState(room));
}

// Die Karte geht ausschließlich an die Verbindungen dieses einen Spielers.
/** Nach einem Kick in derselben Runde wieder da: die alte Karte und der alte Platz in der Austeil-Reihenfolge. */
function restoreKickedCard(room, player) {
  const key = player.name.toLowerCase();
  const saved = room.kickedCards.get(key);
  if (!saved) return;
  room.kickedCards.delete(key);
  if (saved.round !== room.round || room.phase !== 'dealt' || player.card) return;
  player.card = saved.card;
  if (saved.id !== player.id) {
    room.dealOrder = room.dealOrder.map((id) => (id === saved.id ? player.id : id));
    if (room.lastImpostors.delete(saved.id)) room.lastImpostors.add(player.id);
  }
}

function sendCard(room, player) {
  if (room.phase !== 'dealt' || !player.card) return;
  io.to(`${room.code}:${player.id}`).emit('card', { round: room.round, ...player.card });
}

function broadcastAll() {
  for (const room of rooms.values()) broadcast(room);
}

function passHostIfNeeded(room) {
  const host = room.players.find((p) => p.id === room.hostId);
  if (host && isSeated(host)) return;
  const next = room.players.find(isSeated) ?? room.players.find((p) => !p.kicked) ?? room.players[0];
  if (next) room.hostId = next.id;
}

function removePlayer(room, player) {
  clearTimeout(player.disconnectTimer);
  clearTimeout(player.kickTimer);
  room.players = room.players.filter((p) => p !== player);
  if (room.spotlight === player.id) room.spotlight = null;
  if (room.poker?.hand) schedulePokerTurn(room);
  if (room.players.length === 0) {
    clearTimeout(room.packTimer);
    stopPokerTimers(room);
    rooms.delete(room.code);
    console.log(`[${room.code}] Raum geschlossen`);
    return;
  }
  passHostIfNeeded(room);
  broadcast(room);
}

function cleanName(name) {
  return String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 20);
}

function cleanId(id) {
  const value = String(id ?? '');
  return /^[\w-]{8,64}$/.test(value) ? value : null;
}

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (!room.players.some(isSeated) && now - room.lastActivity > EMPTY_ROOM_TTL_MS) {
      rooms.delete(room.code);
      console.log(`[${room.code}] Raum wegen Inaktivität geschlossen`);
    }
  }
}, 60_000).unref();

// ---------------------------------------------------------------------------
// Poker (Texas Hold'em) – Regeln in poker.js, hier nur Tisch, Chips und Zeiten
// ---------------------------------------------------------------------------
function newPokerState() {
  return {
    bank: new Map(), // Name (klein) -> Chips; überlebt Neuladen und Wieder-Hochklettern
    hand: null,
    handNo: 0,
    dealerId: null,
    ids: [], // Spieler-IDs der laufenden/letzten Hand in Sitzreihenfolge
    names: [],
    result: null,
    paused: false,
    turnTimer: null,
    turnDeadline: 0,
    nextTimer: null,
    nextAt: 0,
  };
}

const bankKey = (player) => player.name.toLowerCase();

function chipsOf(room, player) {
  const bank = room.poker.bank;
  if (!bank.has(bankKey(player))) bank.set(bankKey(player), room.settings.pokerStartChips);
  return bank.get(bankKey(player));
}

/** Chips, wie man sie gerade sieht (in einer laufenden Hand: was noch vor einem liegt). */
function liveChips(room, player) {
  const seat = room.poker.hand?.players.find((s) => s.id === player.id);
  return seat ? seat.chips : chipsOf(room, player);
}

// ---------------------------------------------------------------------------
// Spielautomaten: Server würfelt, Chips aus demselben Konto wie beim Poker
// ---------------------------------------------------------------------------
// Symbole wie auf den Walzen: 0 = 7, 1 = Kirschen, 2 = BAR, 3 = Glocke, 4 = Stern, 5 = Diamant
const SLOT_BET = 20;
const SLOT_WEIGHTS = [2, 5, 4, 5, 4, 3];
const SLOT_PAY3 = [150, 10, 30, 15, 25, 50]; // drei gleiche, Vielfaches des Einsatzes
const SLOT_PAY_CHERRIES = 2; // zwei Kirschen
const SLOT_COOLDOWN_MS = 2600;
const SLOT_MACHINES = new Set(['l0', 'l1', 'l2', 'l3', 'r0', 'r1', 'r2', 'r3']);

function rollSymbol() {
  let r = randomInt(SLOT_WEIGHTS.reduce((a, b) => a + b, 0));
  for (let i = 0; i < SLOT_WEIGHTS.length; i++) {
    if (r < SLOT_WEIGHTS[i]) return i;
    r -= SLOT_WEIGHTS[i];
  }
  return 0;
}

function slotPayout(reels) {
  const [a, b, c] = reels;
  if (a === b && b === c) return SLOT_PAY3[a];
  return reels.filter((x) => x === 1).length === 2 ? SLOT_PAY_CHERRIES : 0;
}

function stopPokerTimers(room) {
  clearTimeout(room.poker?.turnTimer);
  clearTimeout(room.poker?.nextTimer);
  if (room.poker) {
    room.poker.turnTimer = null;
    room.poker.nextTimer = null;
    room.poker.nextAt = 0;
  }
}

/** Nächste Hand starten. Gibt eine Fehlermeldung zurück oder null. */
function startPokerHand(room) {
  const pk = room.poker;
  if (pk.hand) return 'Die Hand läuft noch.';
  stopPokerTimers(room);
  const seated = room.players.filter(isSeated);
  const playing = seated.filter((p) => chipsOf(room, p) > 0);
  if (playing.length < 2) return 'Es brauchen mindestens 2 Spieler Chips.';
  // Dealer-Button wandert zum nächsten Spieler (in Sitzreihenfolge)
  const order = room.players.filter((p) => playing.includes(p));
  const prev = room.players.findIndex((p) => p.id === pk.dealerId);
  let dealer = 0;
  if (prev >= 0) {
    for (let k = 1; k <= room.players.length; k++) {
      const cand = room.players[(prev + k) % room.players.length];
      if (order.includes(cand)) {
        dealer = order.indexOf(cand);
        break;
      }
    }
  }
  const bb = room.settings.pokerBlind;
  pk.hand = startHand({
    seats: order.map((p) => ({ id: p.id, chips: chipsOf(room, p) })),
    dealer,
    smallBlind: bb / 2,
    bigBlind: bb,
    rand: randomInt,
  });
  pk.ids = order.map((p) => p.id);
  pk.names = order.map((p) => p.name);
  pk.dealerId = order[dealer].id;
  pk.handNo += 1;
  pk.result = null;
  room.phase = 'poker';
  room.hue = randomInt(360);
  console.log(`[${room.code}] Poker-Hand ${pk.handNo} mit ${order.length} Spielern`);
  for (const p of order) sendHole(room, p);
  if (pk.hand.result) finishPokerHand(room);
  else schedulePokerTurn(room);
  broadcast(room);
  return null;
}

function sendHole(room, player) {
  const hand = room.poker?.hand;
  const seat = hand?.players.find((p) => p.id === player.id);
  if (!seat) return;
  io.to(`${room.code}:${player.id}`).emit('poker:hole', { handNo: room.poker.handNo, cards: seat.hole });
}

/** Zug-Uhr für den Spieler am Zug; wer weg ist, ist schnell automatisch dran. */
function schedulePokerTurn(room) {
  const pk = room.poker;
  clearTimeout(pk.turnTimer);
  const hand = pk.hand;
  if (!hand || hand.result) return;
  const seat = hand.players[hand.toAct];
  const player = room.players.find((p) => p.id === seat.id);
  const away = !player || !isSeated(player);
  // Ohne Zeitlimit (Host-Einstellung) wartet der Tisch, nur wer weg ist, ist schnell automatisch dran
  if (!away && !room.settings.pokerTimer) {
    pk.turnDeadline = 0;
    return;
  }
  const ms = away ? POKER_AWAY_MS : POKER_TURN_MS;
  pk.turnDeadline = Date.now() + ms;
  const actions = hand.actions;
  pk.turnTimer = setTimeout(() => {
    if (pk.hand !== hand || hand.actions !== actions || hand.result) return;
    const legal = legalActions(hand, seat.id);
    applyPokerAction(room, seat.id, { type: legal?.canCheck ? 'check' : 'fold', auto: true });
    broadcast(room);
  }, ms);
}

function applyPokerAction(room, playerId, action) {
  const hand = room.poker.hand;
  if (!hand) return { error: 'Gerade läuft keine Hand.' };
  const seat = hand.players.find((p) => p.id === playerId);
  const betBefore = seat?.bet ?? 0;
  const currentBefore = hand.currentBet;
  const boardBefore = hand.board.length;
  const res = pokerAct(hand, playerId, action);
  if (res.error) return res;
  // Für Ticker, Geräusche und Animationen bei allen
  const player = room.players.find((p) => p.id === playerId);
  io.to(room.code).emit('poker:event', {
    handNo: room.poker.handNo,
    id: playerId,
    name: player?.name ?? '?',
    type: seat.lastAction,
    amount: seat.bet - betBefore, // was gerade in die Mitte ging
    to: seat.bet,
    raisedBy: Math.max(0, seat.bet - currentBefore),
    flick: seat.lastAction === 'allin' && randomInt(6) === 0, // ein Chip bleibt liegen und wird geschnippt
    auto: action.auto === true,
  });
  if (hand.board.length > boardBefore) {
    io.to(room.code).emit('poker:event', { handNo: room.poker.handNo, type: 'board', cards: hand.board.slice(boardBefore) });
  }
  if (hand.result) finishPokerHand(room);
  else schedulePokerTurn(room);
  return res;
}

/** Hand ist vorbei: Chips zurück in die Bank, Ergebnis zeigen, nächste Hand vormerken. */
function finishPokerHand(room) {
  const pk = room.poker;
  const hand = pk.hand;
  clearTimeout(pk.turnTimer);
  hand.players.forEach((seat, i) => pk.bank.set(pk.names[i].toLowerCase(), seat.chips));
  const reveal = {};
  if (hand.result.showdown) for (const seat of hand.players) if (!seat.folded) reveal[seat.id] = seat.hole;
  pk.result = {
    handNo: pk.handNo,
    ...hand.result,
    reveal,
    board: hand.board,
    // Für die Anzeige auch nach der Hand
    players: hand.players.map((seat) => ({ id: seat.id, chips: seat.chips, folded: seat.folded, total: seat.total })),
  };
  pk.lastHand = hand;
  for (const pot of hand.result.pots) {
    if (pot.amount <= 0) continue;
    io.to(room.code).emit('poker:event', {
      handNo: pk.handNo,
      type: 'win',
      ids: pot.winners,
      names: pot.winners.map((id) => room.players.find((p) => p.id === id)?.name ?? '?'),
      amount: pot.amount,
      hand: hand.result.showdown ? hand.result.hands[pot.winners[0]]?.name : null,
    });
  }
  pk.hand = null;
  console.log(`[${room.code}] Poker-Hand ${pk.handNo} beendet${hand.result.showdown ? ' (Showdown)' : ''}`);
  scheduleNextPokerHand(room);
}

function scheduleNextPokerHand(room) {
  const pk = room.poker;
  clearTimeout(pk.nextTimer);
  pk.nextAt = 0;
  if (pk.paused || room.settings.mode !== 'poker') return;
  pk.nextAt = Date.now() + POKER_NEXT_HAND_MS;
  pk.nextTimer = setTimeout(() => {
    pk.nextAt = 0;
    if (!rooms.has(room.code) || room.settings.mode !== 'poker' || pk.paused || pk.hand) return;
    if (room.settings.boosterPack) beginPokerPack(room);
    else if (startPokerHand(room)) broadcast(room); // zu wenige Spieler: einfach stehen bleiben
  }, POKER_NEXT_HAND_MS);
}

/** Booster-Pack vor der nächsten Hand hinlegen. Gibt eine Fehlermeldung zurück oder null. */
function beginPokerPack(room) {
  if (room.phase === 'pack') return null;
  const ready = room.players.filter((p) => isSeated(p) && chipsOf(room, p) > 0).length;
  if (ready < 2) {
    broadcast(room);
    return 'Es brauchen mindestens 2 Spieler Chips.';
  }
  stopPokerTimers(room);
  room.phase = 'pack';
  room.packRound = (room.packRound ?? 0) + 1;
  clearTimeout(room.packTimer);
  room.packTimer = setTimeout(() => openPack(room), PACK_AUTO_OPEN_MS);
  broadcast(room);
  return null;
}

/** Poker verlassen: Einsätze einer laufenden Hand gehen zurück. */
function endPoker(room) {
  const pk = room.poker;
  stopPokerTimers(room);
  if (pk.hand) {
    pk.hand.players.forEach((seat, i) => pk.bank.set(pk.names[i].toLowerCase(), seat.chips + seat.total));
    pk.hand = null;
  }
  pk.result = null;
}

function publicPoker(room) {
  const pk = room.poker;
  const hand = pk.hand ?? pk.lastHand ?? null;
  const live = !!pk.hand;
  const bb = room.settings.pokerBlind;
  const chips = {};
  for (const p of room.players) if (!p.kicked) chips[p.id] = chipsOf(room, p);
  const toAct = live && pk.hand.toAct >= 0 ? pk.hand.players[pk.hand.toAct] : null;
  return {
    handNo: pk.handNo,
    live,
    paused: pk.paused,
    blinds: { small: bb / 2, big: bb },
    startChips: room.settings.pokerStartChips,
    chips,
    nextMs: pk.nextAt ? Math.max(0, pk.nextAt - Date.now()) : 0,
    hand: hand
      ? {
          street: hand.street,
          board: hand.board,
          pot: potSize(hand),
          currentBet: hand.currentBet,
          dealerId: pk.ids[hand.dealer] ?? null,
          sbId: pk.ids[hand.sbIndex] ?? null,
          bbId: pk.ids[hand.bbIndex] ?? null,
          toActId: toAct?.id ?? null,
          turnMs: toAct && pk.turnDeadline ? Math.max(0, pk.turnDeadline - Date.now()) : null, // null = kein Zeitlimit
          legal: toAct ? legalActions(pk.hand, toAct.id) : null,
          seats: hand.players.map((seat) => ({
            id: seat.id,
            chips: seat.chips,
            bet: seat.bet,
            total: seat.total,
            folded: seat.folded,
            allIn: seat.allIn,
            lastAction: seat.lastAction,
          })),
        }
      : null,
    result: pk.result,
  };
}

// ---------------------------------------------------------------------------
// HTTP + Socket.IO
// ---------------------------------------------------------------------------
const app = express();
// Komprimieren: über langsame Tunnel lädt die Seite so ca. 3–4x schneller
app.use(compression());
const httpServer = createServer(app);
const io = new Server(httpServer);

// Gesichtsbild eines Spielers (nur wer Tischcode und Spieler-ID kennt)
app.get('/face/:code/:playerId', (req, res) => {
  const room = rooms.get(String(req.params.code).toUpperCase());
  const player = room?.players.find((p) => p.id === req.params.playerId);
  if (!player?.face) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=31536000, immutable'); // URL enthält die Version
  res.type(player.face.type).send(player.face.data);
});

if (existsSync(DIST_DIR)) {
  // Dateien unter /assets haben die Version im Namen → Browser darf sie dauerhaft behalten
  app.use(
    '/assets',
    express.static(path.join(DIST_DIR, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }),
  );
  app.use(express.static(DIST_DIR));
  app.use((_req, res) => res.sendFile(path.join(DIST_DIR, 'index.html')));
} else {
  app.use((_req, res) =>
    res.type('text').send('Client noch nicht gebaut. Führe "npm run build" aus oder nutze "npm run dev".'),
  );
}

io.on('connection', (socket) => {
  const context = () => {
    const room = rooms.get(socket.data.code);
    const player = room?.players.find((p) => p.id === socket.data.playerId);
    return room && player && !player.kicked ? { room, player } : null;
  };

  const detach = () => {
    const ctx = context();
    const { code, playerId } = socket.data;
    if (code) {
      socket.leave(code);
      socket.leave(`${code}:${playerId}`);
    }
    socket.data = {};
    return ctx;
  };

  const attach = (room, player) => {
    detach();
    socket.data = { code: room.code, playerId: player.id };
    socket.join(room.code);
    socket.join(`${room.code}:${player.id}`);
    player.sockets.add(socket.id);
    clearTimeout(player.disconnectTimer);
    passHostIfNeeded(room);
    broadcast(room);
    sendCard(room, player);
    sendHole(room, player);
  };

  socket.on('room:create', (payload, ack) => {
    if (typeof ack !== 'function') return;
    const playerId = cleanId(payload?.playerId);
    const name = cleanName(payload?.name);
    if (!playerId) return ack({ error: 'Ungültige Spieler-ID. Lade die Seite neu.' });
    if (!name) return ack({ error: 'Bitte gib einen Namen ein.' });

    const firstDeck = getDecks().keys().next().value ?? null;
    const room = {
      code: newRoomCode(),
      hostId: playerId,
      players: [],
      round: 0,
      phase: 'lobby',
      settings: {
        mode: 'cards',
        impostorMin: 1,
        impostorMax: 1,
        // Gewicht je Anzahl (Index = Anzahl Impostoren); gleich = alle gleich wahrscheinlich
        impostorWeights: Array(MAX_PLAYERS + 1).fill(5),
        revealTeammates: false,
        selfService: true,
        boosterPack: true,
        packColor: 'blue',
        pokerBlind: 20,
        pokerTimer: false, // Zeitlimit pro Zug (30 s)
        pokerStartChips: 1000,
        deck: firstDeck,
      },
      wheel: { entries: [], spin: null, spins: 0 },
      hue: 0,
      dealOrder: [],
      kickedCards: new Map(), // Name -> Karte von Gekickten (nur für die laufende Runde)
      lastImpostors: new Set(),
      poker: newPokerState(),
      lastActivity: Date.now(),
    };
    const player = { id: playerId, name, sockets: new Set(), card: null, disconnectTimer: null };
    room.players.push(player);
    rooms.set(room.code, room);
    console.log(`[${room.code}] Raum erstellt`);
    attach(room, player);
    ack({ ok: true, code: room.code, playerId });
  });

  socket.on('room:join', (payload, ack) => {
    if (typeof ack !== 'function') return;
    const playerId = cleanId(payload?.playerId);
    const name = cleanName(payload?.name);
    const code = String(payload?.code ?? '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!playerId) return ack({ error: 'Ungültige Spieler-ID. Lade die Seite neu.' });
    if (!name) return ack({ error: 'Bitte gib einen Namen ein.' });
    if (!room) return ack({ error: `Raum ${code || '?'} gibt es nicht (mehr).` });

    // Wer gerade in die Hölle gezogen wird, darf sofort neu rein (als neuer Spieler).
    for (const p of room.players.filter((q) => q.kicked && (q.id === playerId || q.name.toLowerCase() === name.toLowerCase()))) {
      removePlayer(room, p);
    }
    if (!rooms.has(room.code)) return ack({ error: `Raum ${code} gibt es nicht (mehr).` });
    let player = room.players.find((p) => p.id === playerId);
    if (!player) {
      const sameName = room.players.find((p) => p.name.toLowerCase() === name.toLowerCase());
      if (sameName && isConnected(sameName)) return ack({ error: 'Dieser Name ist am Tisch schon vergeben.' });
      if (sameName) {
        // Platz eines getrennten Spielers mit gleichem Namen übernehmen (z. B. nach Tab-Schließen).
        player = sameName;
      } else {
        if (room.players.length >= MAX_PLAYERS) return ack({ error: 'Der Tisch ist voll.' });
        player = { id: playerId, name, sockets: new Set(), card: null, disconnectTimer: null };
        room.players.push(player);
        console.log(`[${room.code}] Spieler beigetreten (${room.players.length})`);
      }
    }
    restoreKickedCard(room, player);
    attach(room, player);
    ack({ ok: true, code: room.code, playerId: player.id });
  });

  // Blickrichtung: nur zwei Zahlen und ob die Karte gerade hochgehalten wird.
  // "volatile": Kommt ein Update nicht rechtzeitig an, wird es verworfen statt nachgeliefert.
  socket.on('look', (payload) => {
    const ctx = context();
    if (!ctx) return;
    const now = Date.now();
    if (now - (socket.data.lastLookAt ?? 0) < 50) return; // höchstens 20 Updates pro Sekunde
    socket.data.lastLookAt = now;
    const yaw = Number(payload?.yaw);
    const pitch = Number(payload?.pitch);
    if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) return;
    const { room, player } = ctx;
    player.look = {
      yaw: Math.min(2, Math.max(-2, yaw)),
      pitch: Math.min(1.5, Math.max(-1.5, pitch)),
      holding: payload?.holding === true && room.phase === 'dealt' && !!player.card,
      zoom: payload?.zoom === true,
    };
    socket.to(room.code).volatile.emit('look', { id: player.id, ...player.look });
  });

  // Geheime Figur wählen (null = normale Figur)
  // Gesten (Winken, Zeigen, …): nur an alle weiterreichen, mit kleiner Bremse
  const EMOTES = new Set(['wave', 'point', 'thumbs', 'facepalm', 'shrug', 'slam', 'clap']);
  socket.on('emote', (payload) => {
    const ctx = context();
    if (!ctx || ctx.player.kicked) return;
    const now = Date.now();
    if (now - (socket.data.lastEmoteAt ?? 0) < 700) return;
    const type = payload?.type;
    if (!EMOTES.has(type)) return;
    socket.data.lastEmoteAt = now;
    const yaw = Number(payload?.yaw);
    io.to(ctx.room.code).emit('emote', {
      id: ctx.player.id,
      type,
      yaw: Number.isFinite(yaw) ? Math.min(2, Math.max(-2, yaw)) : 0,
    });
  });

  socket.on('player:skin', (payload) => {
    const ctx = context();
    if (!ctx) return;
    const skin = payload?.skin;
    ctx.player.skin = typeof skin === 'string' && SKINS.has(skin) ? skin : null;
    broadcast(ctx.room);
  });

  // Eigenes Gesicht setzen (dataUrl) oder entfernen (null)
  socket.on('player:face', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx) return reply({ error: 'Du bist an keinem Tisch.' });
    const { room, player } = ctx;
    if (payload?.dataUrl == null) {
      player.face = null;
      broadcast(room);
      return reply({ ok: true });
    }
    const match = typeof payload.dataUrl === 'string' ? FACE_DATA_URL.exec(payload.dataUrl) : null;
    if (!match) return reply({ error: 'Bitte ein PNG-, JPG- oder WebP-Bild wählen.' });
    const data = Buffer.from(match[2], 'base64');
    if (data.length > MAX_FACE_BYTES) return reply({ error: 'Das Bild ist zu groß.' });
    // Eindeutige Version (auch über Entfernen und Server-Neustarts hinweg), sonst zeigt der
    // Browser ein altes, zwischengespeichertes Bild mit derselben Nummer.
    const version = `${Date.now().toString(36)}${randomInt(36 ** 4).toString(36)}`;
    player.face = { type: `image/${match[1]}`, data, version };
    broadcast(room);
    reply({ ok: true });
  });

  socket.on('room:leave', () => {
    const ctx = detach();
    if (!ctx) return;
    ctx.player.sockets.delete(socket.id);
    removePlayer(ctx.room, ctx.player);
  });

  socket.on('room:settings', (payload) => {
    const ctx = context();
    if (!ctx || ctx.room.hostId !== ctx.player.id) return;
    const { room } = ctx;
    const s = room.settings;
    const clampCount = (v) => Math.min(MAX_PLAYERS, Math.max(0, v)); // 0 bis alle
    const min = Number(payload?.impostorMin);
    const max = Number(payload?.impostorMax);
    // Minimum und Maximum schieben sich gegenseitig, damit immer min <= max gilt.
    if (Number.isInteger(min)) {
      s.impostorMin = clampCount(min);
      s.impostorMax = Math.max(s.impostorMax, s.impostorMin);
    }
    if (Number.isInteger(max)) {
      s.impostorMax = clampCount(max);
      s.impostorMin = Math.min(s.impostorMin, s.impostorMax);
    }
    if (typeof payload?.revealTeammates === 'boolean') s.revealTeammates = payload.revealTeammates;
    if (typeof payload?.selfService === 'boolean') s.selfService = payload.selfService;
    if (typeof payload?.boosterPack === 'boolean') s.boosterPack = payload.boosterPack;
    if (PACK_COLORS.has(payload?.packColor)) s.packColor = payload.packColor;
    const w = payload?.impostorWeight;
    if (w && Number.isInteger(w.count) && Number.isInteger(w.value) && w.count >= 0 && w.count <= MAX_PLAYERS) {
      s.impostorWeights[w.count] = Math.min(MAX_WEIGHT, Math.max(0, w.value));
    }
    if (['cards', 'wheel', 'poker'].includes(payload?.mode) && !isSpinning(room) && payload.mode !== s.mode) {
      if (room.phase === 'pack') closePack(room, 'lobby');
      if (s.mode === 'poker') endPoker(room); // Einsätze der laufenden Hand gehen zurück
      room.vote = null;
      if (room.phase === 'poker') room.phase = 'lobby';
      s.mode = payload.mode;
    }
    if (POKER_BLINDS.includes(payload?.pokerBlind)) s.pokerBlind = payload.pokerBlind;
    if (typeof payload?.pokerTimer === 'boolean') {
      s.pokerTimer = payload.pokerTimer;
      if (room.poker?.hand && !room.poker.hand.result) schedulePokerTurn(room); // gilt sofort für den aktuellen Zug
    }
    if (POKER_START_CHIPS.includes(payload?.pokerStartChips)) s.pokerStartChips = payload.pokerStartChips;
    if (typeof payload?.deck === 'string' && getDecks().has(payload.deck)) {
      room.settings.deck = payload.deck;
    }
    broadcast(room);
  });

  // --- Karten-Editor (nur Host) --------------------------------------------
  const hostOnly = (ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx || ctx.room.hostId !== ctx.player.id) {
      reply({ error: 'Nur der Host kann Karten bearbeiten.' });
      return null;
    }
    return { ...ctx, reply };
  };

  socket.on('deck:get', (payload, ack) => {
    const ctx = hostOnly(ack);
    if (!ctx) return;
    const deck = getDecks().get(payload?.id);
    ctx.reply(deck ? { ok: true, deck } : { error: 'Dieses Set gibt es nicht.' });
  });

  socket.on('deck:save', (payload, ack) => {
    const ctx = hostOnly(ack);
    if (!ctx) return;
    if (!getDecks().has(payload?.id)) return ctx.reply({ error: 'Dieses Set gibt es nicht.' });
    try {
      const deck = saveDeck(payload.id, payload.deck);
      broadcastAll();
      ctx.reply({ ok: true, deck });
    } catch (err) {
      ctx.reply({ error: `Speichern fehlgeschlagen: ${err.message}` });
    }
  });

  socket.on('deck:create', (payload, ack) => {
    const ctx = hostOnly(ack);
    if (!ctx) return;
    try {
      const deck = createDeck(payload?.name);
      ctx.room.settings.deck = deck.id;
      broadcastAll();
      ctx.reply({ ok: true, deck });
    } catch (err) {
      ctx.reply({ error: err.message });
    }
  });

  socket.on('deck:delete', (payload, ack) => {
    const ctx = hostOnly(ack);
    if (!ctx) return;
    try {
      deleteDeck(payload?.id);
      const fallback = getDecks().keys().next().value;
      for (const room of rooms.values()) {
        if (room.settings.deck === payload.id) room.settings.deck = fallback;
      }
      broadcastAll();
      ctx.reply({ ok: true });
    } catch (err) {
      ctx.reply({ error: err.message });
    }
  });

  socket.on('round:deal', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx) return reply({ error: 'Du bist an keinem Tisch.' });
    const { room, player } = ctx;
    if (room.hostId !== player.id) return reply({ error: 'Nur der Host kann austeilen.' });
    if (room.settings.mode !== 'cards') return reply({ error: 'Erst in den Karten-Modus wechseln.' });
    const problem = dealProblem(room);
    if (problem) return reply({ error: problem });

    if (room.settings.boosterPack) {
      // Erst liegt ein versiegeltes Pack auf dem Tisch; ausgeteilt wird beim Aufreißen.
      if (room.phase !== 'pack') {
        room.phase = 'pack';
        room.packRound = (room.packRound ?? 0) + 1;
        clearTimeout(room.packTimer);
        room.packTimer = setTimeout(() => openPack(room), PACK_AUTO_OPEN_MS);
        broadcast(room);
      }
      return reply({ ok: true, pack: true });
    }
    const err = dealRound(room);
    reply(err ? { error: err } : { ok: true });
  });

  socket.on('vote:start', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx) return reply({ error: 'Du bist an keinem Tisch.' });
    const { room, player } = ctx;
    if (room.hostId !== player.id) return reply({ error: 'Nur der Host kann die Abstimmung starten.' });
    if (room.settings.mode !== 'cards' || room.phase !== 'dealt') return reply({ error: 'Erst Karten austeilen.' });
    if (voters(room).length < 2) return reply({ error: 'Zum Abstimmen braucht es mindestens 2 Spieler.' });
    room.vote = { round: room.round, votes: new Map(), result: null };
    broadcast(room);
    reply({ ok: true });
  });

  socket.on('vote:cast', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx) return reply({ error: 'Du bist an keinem Tisch.' });
    const { room, player } = ctx;
    const v = room.vote;
    if (!v || v.round !== room.round || v.result) return reply({ error: 'Gerade läuft keine Abstimmung.' });
    if (!voters(room).includes(player)) return reply({ error: 'Du spielst diese Runde nicht mit.' });
    const target = payload?.target;
    const valid = target === 'skip' || (room.dealOrder.includes(target) && target !== player.id);
    if (!valid) return reply({ error: 'Ungültige Stimme.' });
    v.votes.set(player.id, target); // umentscheiden ist erlaubt, bis alle abgestimmt haben
    maybeFinishVote(room);
    broadcast(room);
    reply({ ok: true });
  });

  socket.on('vote:end', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx) return reply({ error: 'Du bist an keinem Tisch.' });
    const { room, player } = ctx;
    if (room.hostId !== player.id) return reply({ error: 'Nur der Host kann das.' });
    if (!room.vote || room.vote.result) return reply({ ok: true });
    if (payload?.cancel) room.vote = null;
    else finishVote(room);
    broadcast(room);
    reply({ ok: true });
  });

  // Host zieht am Pack: Fortschritt live an alle anderen (nur Optik)
  socket.on('pack:progress', (payload) => {
    const ctx = context();
    if (!ctx || ctx.room.hostId !== ctx.player.id || ctx.room.phase !== 'pack') return;
    const p = Number(payload?.p);
    if (!Number.isFinite(p)) return;
    socket.to(ctx.room.code).volatile.emit('packProgress', { p: Math.min(1, Math.max(0, p)), round: ctx.room.packRound });
  });

  socket.on('pack:tear', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx || ctx.room.hostId !== ctx.player.id) return reply({ error: 'Nur der Host kann das Pack öffnen.' });
    if (ctx.room.phase !== 'pack') return reply({ ok: true });
    const err = openPack(ctx.room);
    reply(err ? { error: err } : { ok: true });
  });

  // --- Poker --------------------------------------------------------------
  socket.on('poker:start', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx) return reply({ error: 'Du bist an keinem Tisch.' });
    const { room, player } = ctx;
    if (room.hostId !== player.id) return reply({ error: 'Nur der Host kann die Hand starten.' });
    if (room.settings.mode !== 'poker') return reply({ error: 'Erst in den Poker-Modus wechseln.' });
    if (room.poker.hand) return reply({ error: 'Die Hand läuft noch.' });
    room.poker.paused = false;
    if (room.settings.boosterPack) {
      const err = beginPokerPack(room);
      return reply(err ? { error: err } : { ok: true, pack: true });
    }
    const err = startPokerHand(room);
    reply(err ? { error: err } : { ok: true });
  });

  socket.on('poker:act', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx) return reply({ error: 'Du bist an keinem Tisch.' });
    const { room, player } = ctx;
    if (room.settings.mode !== 'poker') return reply({ error: 'Gerade wird kein Poker gespielt.' });
    const res = applyPokerAction(room, player.id, { type: String(payload?.type ?? ''), to: payload?.to });
    if (res.error) return reply(res);
    broadcast(room);
    reply({ ok: true });
  });

  // Pause: nach dieser Hand nicht automatisch weiter (nur Host)
  socket.on('poker:pause', (payload) => {
    const ctx = context();
    if (!ctx || ctx.room.hostId !== ctx.player.id) return;
    const pk = ctx.room.poker;
    pk.paused = payload?.paused === true;
    if (pk.paused) {
      clearTimeout(pk.nextTimer);
      pk.nextAt = 0;
    }
    broadcast(ctx.room);
  });

  // Pleite? Neue Chips holen (nicht während man in einer Hand sitzt)
  socket.on('poker:rebuy', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx) return reply({ error: 'Du bist an keinem Tisch.' });
    const { room, player } = ctx;
    if (room.poker.hand?.players.some((s) => s.id === player.id && !s.folded)) return reply({ error: 'Erst nach der Hand.' });
    if (chipsOf(room, player) >= SLOT_BET) return reply({ error: 'Du hast noch Chips.' });
    room.poker.bank.set(bankKey(player), room.settings.pokerStartChips);
    broadcast(room);
    reply({ ok: true });
  });

  // Alle Chips auf den Startwert zurücksetzen (nur Host, nicht während einer Hand)
  socket.on('poker:reset', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx || ctx.room.hostId !== ctx.player.id) return reply({ error: 'Nur der Host.' });
    if (ctx.room.poker.hand) return reply({ error: 'Erst nach der Hand.' });
    ctx.room.poker.bank.clear();
    ctx.room.poker.result = null;
    ctx.room.poker.lastHand = null;
    broadcast(ctx.room);
    reply({ ok: true });
  });

  // --- Spielautomaten -----------------------------------------------------
  socket.on('slot:spin', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx) return reply({ error: 'Du bist an keinem Tisch.' });
    const { room, player } = ctx;
    const machine = String(payload?.machine ?? '');
    if (!SLOT_MACHINES.has(machine)) return reply({ error: 'Unbekannter Automat.' });
    if (room.poker.hand?.players.some((s) => s.id === player.id)) {
      return reply({ error: 'Erst die Poker-Hand zu Ende spielen.' });
    }
    const now = Date.now();
    if (now - (player.lastSlot ?? 0) < SLOT_COOLDOWN_MS) return reply({ error: 'Die Walzen drehen noch.' });
    const chips = chipsOf(room, player);
    if (chips < SLOT_BET) return reply({ error: `Zu wenig Chips (${SLOT_BET} pro Spiel). Hol dir neue beim Poker oder unten.` });
    player.lastSlot = now;
    const reels = [rollSymbol(), rollSymbol(), rollSymbol()];
    const win = slotPayout(reels) * SLOT_BET;
    room.poker.bank.set(bankKey(player), chips - SLOT_BET + win);
    const jackpot = reels.every((x) => x === 0);
    const spun = { playerId: player.id, name: player.name, machine, reels, win, jackpot, bet: SLOT_BET };
    socket.to(room.code).emit('slot:spun', spun);
    if (jackpot) console.log(`[${room.code}] Jackpot am Automaten!`);
    broadcast(room);
    reply({ ok: true, ...spun });
  });

  // --- Glücksrad (nur Host) -------------------------------------------------
  // Einträge kommen live beim Tippen, damit alle zusehen können.
  socket.on('wheel:entries', (payload) => {
    const ctx = context();
    if (!ctx || ctx.room.hostId !== ctx.player.id || isSpinning(ctx.room)) return;
    const entries = cleanWheelText(payload?.text);
    const { wheel } = ctx.room;
    if (entries.join('\n') === wheel.entries.join('\n')) return;
    wheel.entries = entries;
    wheel.spin = null; // altes Ergebnis passt nicht mehr zur Liste
    broadcast(ctx.room);
  });

  socket.on('wheel:spin', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx) return reply({ error: 'Du bist an keinem Tisch.' });
    const { room, player } = ctx;
    if (room.hostId !== player.id) return reply({ error: 'Nur der Host kann drehen.' });
    if (room.settings.mode !== 'wheel') return reply({ error: 'Erst in den Glücksrad-Modus wechseln.' });
    if (isSpinning(room)) return reply({ error: 'Das Rad dreht sich noch.' });
    const { wheel } = room;
    if (wheel.entries.length < 2) return reply({ error: 'Mindestens 2 Einträge nötig.' });
    // Ergebnis bestimmt der Server; die Clients drehen nur zur gewünschten Stelle.
    wheel.spins += 1;
    wheel.spin = {
      id: wheel.spins,
      index: randomInt(wheel.entries.length),
      offset: 0.15 + randomInt(700) / 1000, // Stelle innerhalb des Feldes (nicht genau auf der Linie)
      turns: 5 + randomInt(3),
      duration: WHEEL_SPIN_MS,
      at: Date.now(),
    };
    console.log(`[${room.code}] Glücksrad gedreht`);
    broadcast(room);
    reply({ ok: true });
  });

  // --- Spaß-Befehle (nur Host) ----------------------------------------------
  // Gibt { room, player, targets, reply } zurück oder antwortet mit einem Fehler.
  const hostTargets = (payload, ack, { min = 1 } = {}) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx) {
      reply({ error: 'Du bist an keinem Tisch.' });
      return null;
    }
    if (ctx.room.hostId !== ctx.player.id) {
      reply({ error: 'Nur der Host kann das.' });
      return null;
    }
    const ids = Array.isArray(payload?.playerIds) ? payload.playerIds.slice(0, MAX_PLAYERS) : [];
    const targets = [...new Set(ids)].map((id) => ctx.room.players.find((p) => p.id === id && !p.kicked));
    if (targets.length < min || targets.some((t) => !t)) {
      reply({ error: 'Diese Person sitzt nicht (mehr) am Tisch.' });
      return null;
    }
    return { ...ctx, targets, reply };
  };
  // Einmalige Animationen (Blitz, Rauch, Trinken) gehen als Ereignis an alle.
  const fxEvent = (room, type, ids) => io.to(room.code).emit('fx', { type, ids });

  socket.on('fx:smite', (payload, ack) => {
    const ctx = hostTargets(payload, ack);
    if (!ctx) return;
    for (const t of ctx.targets) t.charredUntil = Date.now() + SMITE_MS;
    fxEvent(ctx.room, 'smite', ctx.targets.map((t) => t.id));
    broadcast(ctx.room);
    ctx.reply({ ok: true });
  });

  // Reh rammt die Person vom Stuhl (reine Animation, ändert nichts am Spiel)
  socket.on('fx:deer', (payload, ack) => {
    const ctx = hostTargets(payload, ack);
    if (!ctx) return;
    fxEvent(ctx.room, 'deer', ctx.targets.slice(0, 3).map((t) => t.id));
    broadcast(ctx.room); // damit die Plätze neu zeichnen und das Reh einsetzen
    ctx.reply({ ok: true });
  });

  socket.on('fx:size', (payload, ack) => {
    const ctx = hostTargets(payload, ack);
    if (!ctx) return;
    const size = ['small', 'big', 'normal'].includes(payload?.size) ? payload.size : 'normal';
    // Derselbe Befehl noch mal (z. B. /shrink auf schon Geschrumpfte) macht wieder normal
    for (const t of ctx.targets) t.size = t.size === size ? 'normal' : size;
    fxEvent(ctx.room, 'poof', ctx.targets.map((t) => t.id));
    broadcast(ctx.room);
    ctx.reply({ ok: true });
  });

  socket.on('fx:swap', (payload, ack) => {
    const ctx = hostTargets(payload, ack, { min: 2 });
    if (!ctx) return;
    const [a, b] = ctx.targets;
    if (!b || a === b) return ctx.reply({ error: 'Zwei verschiedene Personen angeben.' });
    const list = ctx.room.players;
    const i = list.indexOf(a);
    const j = list.indexOf(b);
    [list[i], list[j]] = [list[j], list[i]];
    fxEvent(ctx.room, 'poof', [a.id, b.id]);
    broadcast(ctx.room);
    ctx.reply({ ok: true });
  });

  socket.on('fx:spotlight', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (Array.isArray(payload?.playerIds) && payload.playerIds.length === 0) {
      const ctx = context();
      if (!ctx || ctx.room.hostId !== ctx.player.id) return reply({ error: 'Nur der Host kann das.' });
      ctx.room.spotlight = null;
      broadcast(ctx.room);
      return reply({ ok: true, off: true });
    }
    const ctx = hostTargets(payload, ack);
    if (!ctx) return;
    const id = ctx.targets[0].id;
    // gleicher Befehl noch einmal = aus
    ctx.room.spotlight = ctx.room.spotlight === id ? null : id;
    broadcast(ctx.room);
    ctx.reply({ ok: true, off: ctx.room.spotlight == null });
  });

  socket.on('fx:drink', (payload, ack) => {
    const ctx = hostTargets(payload, ack);
    if (!ctx) return;
    for (const t of ctx.targets) t.shots = Math.min(MAX_SHOTS, (t.shots ?? 0) + 1);
    broadcast(ctx.room);
    ctx.reply({ ok: true });
  });

  // Den eigenen Shot trinken (freiwillig)
  socket.on('player:drink', () => {
    const ctx = context();
    if (!ctx || !(ctx.player.shots > 0)) return;
    const { room, player } = ctx;
    const now = Date.now();
    // Erst austrinken, dann der nächste (so lange dauert die Trinkanimation)
    if (now - (player.lastDrinkAt ?? 0) < DRINK_COOLDOWN_MS) return;
    player.lastDrinkAt = now;
    player.shots -= 1;
    // Jeder Shot während des Rauschs macht es stärker (bis zur Grenze), nüchtern fängt es wieder bei 1 an
    player.drunkLevel = (player.drunkUntil ?? 0) > now ? Math.min(MAX_DRUNK_LEVEL, (player.drunkLevel ?? 1) + 1) : 1;
    player.drunkUntil = Math.max(player.drunkUntil ?? 0, now) + DRUNK_MS;
    fxEvent(room, 'drink', [player.id]);
    broadcast(room);
  });

  // --- Bar: selbst bestellen ---------------------------------------------------
  socket.on('bar:order', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx) return reply({ error: 'Du bist an keinem Tisch.' });
    const { room, player } = ctx;
    if (player.kicked) return reply({ error: 'Erst wieder hochklettern.' });
    if (room.settings.selfService === false) return reply({ error: 'Die Bar ist zu. Der Host hat die Selbstbedienung ausgeschaltet.' });
    const now = Date.now();
    if ((player.bonkUntil ?? 0) > now) return reply({ error: 'Der Barkeeper ignoriert dich gerade.' });
    if ((room.barBusyUntil ?? 0) > now) return reply({ error: 'Der Barkeeper ist gerade beschäftigt …' });
    player.orders = (player.orders ?? []).filter((t) => now - t < ORDER_WINDOW_MS);
    if (player.orders.length >= ORDER_LIMIT) {
      // Zu oft bestellt: Flasche fliegt
      player.orders = [];
      player.bonkUntil = now + BONK_MS;
      room.barBusyUntil = now + 1800;
      fxEvent(room, 'bonk', [player.id]);
      broadcast(room);
      return reply({ bonk: true });
    }
    if ((player.shots ?? 0) + (player.pendingShots ?? 0) >= MAX_SHOTS) {
      return reply({ error: 'Du hast noch volle Gläser vor dir.' });
    }
    player.orders.push(now);
    player.pendingShots = (player.pendingShots ?? 0) + 1;
    room.barBusyUntil = now + SERVE_MS;
    fxEvent(room, 'serve', [player.id]);
    setTimeout(() => {
      player.pendingShots = Math.max(0, (player.pendingShots ?? 1) - 1);
      if (!room.players.includes(player) || player.kicked) return;
      player.shots = Math.min(MAX_SHOTS, (player.shots ?? 0) + 1);
      broadcast(room);
    }, SERVE_MS);
    reply({ ok: true, left: ORDER_LIMIT - player.orders.length });
  });

  // --- Kick: ab in die Hölle (nur Host) -------------------------------------
  socket.on('room:kick', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx) return reply({ error: 'Du bist an keinem Tisch.' });
    const { room, player } = ctx;
    if (room.hostId !== player.id) return reply({ error: 'Nur der Host kann Leute rauswerfen.' });
    const target = room.players.find((p) => p.id === payload?.playerId && !p.kicked);
    if (!target) return reply({ error: 'Diese Person sitzt nicht (mehr) am Tisch.' });
    if (target === player) return reply({ error: 'Du kannst dich nicht selbst rauswerfen.' });

    target.kicked = true;
    if (room.spotlight === target.id) room.spotlight = null;
    // Karte aufheben: Wer in derselben Runde wieder hochklettert, bekommt sie zurück (Kick ist nur ein Gag).
    if (target.card && room.phase === 'dealt') {
      room.kickedCards.set(target.name.toLowerCase(), { id: target.id, card: target.card, round: room.round });
    }
    target.card = null;
    clearTimeout(target.disconnectTimer);
    // Die gekickte Person bekommt nur noch die Nachricht, keine Raum-Updates mehr.
    io.to(`${room.code}:${target.id}`).emit('kicked', { by: player.name });
    for (const id of target.sockets) {
      const s = io.sockets.sockets.get(id);
      if (!s) continue;
      s.leave(room.code);
      s.leave(`${room.code}:${target.id}`);
      s.data = {};
    }
    target.sockets.clear();
    if (room.poker?.hand) schedulePokerTurn(room);
    maybeFinishVote(room);
    console.log(`[${room.code}] Spieler rausgeworfen`);
    broadcast(room); // alle anderen sehen die Animation
    target.kickTimer = setTimeout(() => {
      if (room.players.includes(target)) removePlayer(room, target);
    }, KICK_ANIMATION_MS);
    reply({ ok: true, name: target.name });
  });

  socket.on('disconnect', () => {
    const ctx = context();
    if (!ctx) return;
    const { room, player } = ctx;
    player.sockets.delete(socket.id);
    if (isConnected(player)) return;
    if (room.poker?.hand) schedulePokerTurn(room);
    maybeFinishVote(room);
    broadcast(room);
    clearTimeout(player.disconnectTimer);
    player.disconnectTimer = setTimeout(() => {
      if (isConnected(player) || !room.players.includes(player)) return;
      // In der Lobby wird der Platz frei, während einer Runde bleibt er für einen Rejoin reserviert.
      if (room.phase === 'lobby' || room.phase === 'pack') return removePlayer(room, player);
      passHostIfNeeded(room);
      broadcast(room);
    }, HOST_HANDOFF_MS);
  });
});

httpServer.listen(PORT, () => {
  console.log(`Impostor Table läuft auf http://localhost:${PORT}`);
  console.log(`Kartensets: ${path.join(DATA_DIR, 'decks')}`);
});
