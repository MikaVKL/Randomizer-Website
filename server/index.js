import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { randomInt } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const DECK_DIR = path.join(__dirname, 'decks');
const DIST_DIR = path.join(__dirname, '..', 'dist');

const MAX_PLAYERS = 10;
const MAX_IMPOSTORS = 5;
const HOST_HANDOFF_MS = 30_000;
const EMPTY_ROOM_TTL_MS = 15 * 60_000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

// ---------------------------------------------------------------------------
// Kartensets: jede JSON-Datei in server/decks ist ein Set. Sie werden bei jedem
// Austeilen neu gelesen, damit Änderungen ohne Neustart greifen.
// ---------------------------------------------------------------------------
function getDecks() {
  const decks = new Map();
  for (const file of readdirSync(DECK_DIR)) {
    if (!file.endsWith('.json')) continue;
    const id = file.slice(0, -'.json'.length);
    try {
      const deck = JSON.parse(readFileSync(path.join(DECK_DIR, file), 'utf8'));
      if (!Array.isArray(deck.impostorTasks) || deck.impostorTasks.length === 0) {
        throw new Error('"impostorTasks" fehlt oder ist leer');
      }
      decks.set(id, { id, name: deck.name ?? id, ...deck });
    } catch (err) {
      console.error(`Kartenset ${file} konnte nicht gelesen werden: ${err.message}`);
    }
  }
  return decks;
}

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

function buildCards(deck, impostors, participants) {
  const drawTask = drawPile(deck.impostorTasks);
  const challenges = deck.innocentChallenges ?? [];
  const drawChallenge = drawPile(challenges);
  const chance = deck.innocentChallengeChance ?? 0.5;

  const cards = new Map();
  for (const self of participants) {
    if (impostors.has(self)) {
      cards.set(self, {
        role: 'impostor',
        title: deck.impostorTitle ?? 'IMPOSTOR',
        label: 'Dein Auftrag',
        text: fillPlaceholders(drawTask(), self, participants),
      });
      continue;
    }
    const withChallenge = challenges.length > 0 && randomInt(1000) < chance * 1000;
    cards.set(self, {
      role: 'innocent',
      title: deck.innocentTitle ?? 'UNSCHULDIG',
      label: withChallenge ? 'Deine Challenge' : 'Dein Ziel',
      text: withChallenge
        ? fillPlaceholders(drawChallenge(), self, participants)
        : deck.innocentDefault ?? 'Überlebe und finde den Impostor.',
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

function publicState(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    round: room.round,
    phase: room.phase,
    settings: room.settings,
    impostorCount: room.impostorCount,
    dealOrder: room.dealOrder,
    players: room.players.map((p) => ({ id: p.id, name: p.name, connected: isConnected(p) })),
    decks: [...getDecks().values()].map((d) => ({ id: d.id, name: d.name })),
  };
}

function broadcast(room) {
  room.lastActivity = Date.now();
  io.to(room.code).emit('room:state', publicState(room));
}

// Die Karte geht ausschließlich an die Verbindungen dieses einen Spielers.
function sendCard(room, player) {
  if (room.phase !== 'dealt' || !player.card) return;
  io.to(`${room.code}:${player.id}`).emit('card', { round: room.round, ...player.card });
}

function passHostIfNeeded(room) {
  const host = room.players.find((p) => p.id === room.hostId);
  if (host && isConnected(host)) return;
  const next = room.players.find(isConnected) ?? room.players[0];
  if (next) room.hostId = next.id;
}

function removePlayer(room, player) {
  clearTimeout(player.disconnectTimer);
  room.players = room.players.filter((p) => p !== player);
  if (room.players.length === 0) {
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
    if (!room.players.some(isConnected) && now - room.lastActivity > EMPTY_ROOM_TTL_MS) {
      rooms.delete(room.code);
      console.log(`[${room.code}] Raum wegen Inaktivität geschlossen`);
    }
  }
}, 60_000).unref();

// ---------------------------------------------------------------------------
// HTTP + Socket.IO
// ---------------------------------------------------------------------------
const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);

if (existsSync(DIST_DIR)) {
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
    return room && player ? { room, player } : null;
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
      settings: { impostors: 1, deck: firstDeck },
      impostorCount: 0,
      dealOrder: [],
      lastImpostors: new Set(),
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
    attach(room, player);
    ack({ ok: true, code: room.code, playerId: player.id });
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
    const impostors = Number(payload?.impostors);
    if (Number.isInteger(impostors)) {
      room.settings.impostors = Math.min(MAX_IMPOSTORS, Math.max(1, impostors));
    }
    if (typeof payload?.deck === 'string' && getDecks().has(payload.deck)) {
      room.settings.deck = payload.deck;
    }
    broadcast(room);
  });

  socket.on('round:deal', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ctx = context();
    if (!ctx) return reply({ error: 'Du bist an keinem Tisch.' });
    const { room, player } = ctx;
    if (room.hostId !== player.id) return reply({ error: 'Nur der Host kann austeilen.' });

    const participants = room.players.filter(isConnected);
    if (participants.length < 2) return reply({ error: 'Es müssen mindestens 2 Spieler am Tisch sitzen.' });

    const decks = getDecks();
    const deck = decks.get(room.settings.deck) ?? decks.values().next().value;
    if (!deck) return reply({ error: 'Kein gültiges Kartenset gefunden.' });

    const impostorCount = Math.min(room.settings.impostors, participants.length - 1);
    // Wer letzte Runde Impostor war, wird seltener erneut gezogen (Gewicht 1 statt 3).
    const impostors = pickWeighted(participants, impostorCount, (p) => (room.lastImpostors.has(p.id) ? 1 : 3));

    const cards = buildCards(deck, impostors, participants);
    for (const p of room.players) p.card = cards.get(p) ?? null;

    room.lastImpostors = new Set([...impostors].map((p) => p.id));
    room.round += 1;
    room.phase = 'dealt';
    room.impostorCount = impostorCount;
    room.dealOrder = participants.map((p) => p.id);

    // Bewusst ohne Rollen: Die Konsole des Hosts verrät nichts.
    console.log(`[${room.code}] Runde ${room.round} an ${participants.length} Spieler ausgeteilt`);
    broadcast(room);
    for (const p of participants) sendCard(room, p);
    reply({ ok: true });
  });

  socket.on('disconnect', () => {
    const ctx = context();
    if (!ctx) return;
    const { room, player } = ctx;
    player.sockets.delete(socket.id);
    if (isConnected(player)) return;
    broadcast(room);
    clearTimeout(player.disconnectTimer);
    player.disconnectTimer = setTimeout(() => {
      if (isConnected(player) || !room.players.includes(player)) return;
      // In der Lobby wird der Platz frei, während einer Runde bleibt er für einen Rejoin reserviert.
      if (room.phase === 'lobby') return removePlayer(room, player);
      passHostIfNeeded(room);
      broadcast(room);
    }, HOST_HANDOFF_MS);
  });
});

httpServer.listen(PORT, () => {
  console.log(`Impostor Table läuft auf http://localhost:${PORT}`);
});
