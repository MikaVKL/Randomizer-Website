import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import { getDecks, saveDeck, createDeck, deleteDeck, DATA_DIR } from './decks.js';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const DIST_DIR = path.join(__dirname, '..', 'dist');

const MAX_PLAYERS = 10;
const MAX_IMPOSTORS = 5;
const HOST_HANDOFF_MS = 30_000;
const EMPTY_ROOM_TTL_MS = 15 * 60_000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
// Geheime Figuren (müssen zu client/src/scene/skins.jsx passen)
const SKINS = new Set(['kapitaen', 'hawaii', 'blechmann']);
// Eigenes Gesicht: kleines Bild (wird im Browser verkleinert), nur im Arbeitsspeicher
const MAX_FACE_BYTES = 200 * 1024;
const FACE_DATA_URL = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/;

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

function publicState(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    round: room.round,
    phase: room.phase,
    settings: room.settings,
    // Die gewürfelte Impostor-Anzahl ist bewusst NICHT enthalten.
    hue: room.hue,
    dealOrder: room.dealOrder,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      connected: isConnected(p),
      look: p.look ?? null,
      skin: p.skin ?? null,
      face: p.face?.version ?? null, // nur eine Versionsnummer; das Bild selbst kommt per HTTP
    })),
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

function broadcastAll() {
  for (const room of rooms.values()) broadcast(room);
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

// Gesichtsbild eines Spielers (nur wer Tischcode und Spieler-ID kennt)
app.get('/face/:code/:playerId', (req, res) => {
  const room = rooms.get(String(req.params.code).toUpperCase());
  const player = room?.players.find((p) => p.id === req.params.playerId);
  if (!player?.face) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=31536000, immutable'); // URL enthält die Version
  res.type(player.face.type).send(player.face.data);
});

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
      settings: { impostorMin: 1, impostorMax: 1, revealTeammates: false, deck: firstDeck },
      hue: 0,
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
    const clampCount = (v) => Math.min(MAX_IMPOSTORS, Math.max(0, v));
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

    const participants = room.players.filter(isConnected);
    if (participants.length < 2) return reply({ error: 'Es müssen mindestens 2 Spieler am Tisch sitzen.' });

    const decks = getDecks();
    const deck = decks.get(room.settings.deck) ?? decks.values().next().value;
    if (!deck) return reply({ error: 'Kein gültiges Kartenset gefunden.' });

    // Anzahl pro Runde zufällig zwischen Minimum und Maximum (höchstens Spieler - 1)
    const max = Math.min(room.settings.impostorMax, participants.length - 1);
    const min = Math.min(room.settings.impostorMin, max);
    const impostorCount = min + randomInt(max - min + 1);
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
  console.log(`Kartensets: ${path.join(DATA_DIR, 'decks')}`);
});
