import express from 'express';
import compression from 'compression';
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
const HOST_HANDOFF_MS = 30_000;
const PACK_AUTO_OPEN_MS = 30_000; // Reißt der Host das Booster-Pack nicht auf, öffnet es sich von selbst
const PACK_COLORS = new Set(['blue', 'purple', 'red']);
const MAX_WEIGHT = 10; // Chance je Impostor-Anzahl: 0 (nie) bis 10
const EMPTY_ROOM_TTL_MS = 15 * 60_000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
// Geheime Figuren (müssen zu client/src/scene/skins.jsx passen)
const SKINS = new Set(['kapitaen', 'hawaii', 'blechmann']);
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
  const err = dealRound(room);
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
  };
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
  if (room.players.length === 0) {
    clearTimeout(room.packTimer);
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
        deck: firstDeck,
      },
      wheel: { entries: [], spin: null, spins: 0 },
      hue: 0,
      dealOrder: [],
      kickedCards: new Map(), // Name -> Karte von Gekickten (nur für die laufende Runde)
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
    if ((payload?.mode === 'cards' || payload?.mode === 'wheel') && !isSpinning(room)) {
      s.mode = payload.mode;
      if (s.mode === 'wheel' && room.phase === 'pack') closePack(room, 'lobby');
    }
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
