// Texas Hold'em (No Limit) – reine Spiellogik ohne Netzwerk, damit sie sich gut testen lässt.
// Karten als Text: Rang + Farbe, z. B. "As" (Pik-Ass), "Td" (Karo-Zehn). Farben: s ♠, h ♥, d ♦, c ♣.

export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';

/** Gemischtes 52er-Deck. rand(n) liefert eine ganze Zufallszahl 0..n-1. */
export function newDeck(rand) {
  const deck = [];
  for (const r of RANKS) for (const s of SUITS) deck.push(r + s);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// ---------------------------------------------------------------------------
// Handbewertung
// ---------------------------------------------------------------------------
export const HAND_NAMES = [
  'Höchste Karte',
  'Ein Paar',
  'Zwei Paare',
  'Drilling',
  'Straße',
  'Flush',
  'Full House',
  'Vierling',
  'Straight Flush',
  'Royal Flush',
];

const rankValue = (card) => RANKS.indexOf(card[0]) + 2; // 2..14

/** Bewertet genau 5 Karten: [Kategorie, Tiebreaker...] – größer ist besser. */
function score5(cards) {
  const values = cards.map(rankValue).sort((a, b) => b - a);
  const flush = cards.every((c) => c[1] === cards[0][1]);
  const unique = [...new Set(values)];
  let straightHigh = 0;
  if (unique.length === 5) {
    if (values[0] - values[4] === 4) straightHigh = values[0];
    else if (values.join() === '14,5,4,3,2') straightHigh = 5; // A-2-3-4-5
  }
  if (straightHigh && flush) return [straightHigh === 14 ? 9 : 8, straightHigh];
  // nach Häufigkeit, dann Rang sortiert
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const shape = groups.map((g) => g[1]).join('');
  const byGroup = groups.map((g) => g[0]);
  if (shape === '41') return [7, ...byGroup];
  if (shape === '32') return [6, ...byGroup];
  if (flush) return [5, ...values];
  if (straightHigh) return [4, straightHigh];
  if (shape === '311') return [3, ...byGroup];
  if (shape === '221') return [2, ...byGroup];
  if (shape === '2111') return [1, ...byGroup];
  return [0, ...values];
}

export function compareScores(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Beste 5 aus 5–7 Karten: { score, name, cards } */
export function bestHand(cards) {
  let best = null;
  const n = cards.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++)
          for (let e = d + 1; e < n; e++) {
            const five = [cards[a], cards[b], cards[c], cards[d], cards[e]];
            const score = score5(five);
            if (!best || compareScores(score, best.score) > 0) best = { score, cards: five };
          }
  return { ...best, name: HAND_NAMES[best.score[0]] };
}

// ---------------------------------------------------------------------------
// Eine Hand spielen
// ---------------------------------------------------------------------------
const STREETS = ['preflop', 'flop', 'turn', 'river'];

/**
 * Startet eine Hand. seats: [{ id, chips }] in Sitzreihenfolge (nur Spieler mit Chips).
 * dealer: Index des Dealer-Buttons in seats.
 */
export function startHand({ seats, dealer, smallBlind, bigBlind, rand }) {
  if (seats.length < 2) throw new Error('Mindestens 2 Spieler mit Chips nötig.');
  const deck = newDeck(rand);
  const players = seats.map((s) => ({
    id: s.id,
    chips: s.chips,
    hole: [],
    bet: 0, // in dieser Setzrunde
    total: 0, // in der ganzen Hand
    folded: false,
    allIn: false,
    acted: false,
    noReraise: false, // nach einem zu kleinen All-in darf man nur mitgehen oder passen
    lastAction: null,
  }));
  const n = players.length;
  const hand = {
    deck,
    players,
    board: [],
    street: 'preflop',
    dealer: dealer % n,
    smallBlind,
    bigBlind,
    currentBet: 0,
    minRaise: bigBlind,
    toAct: -1,
    result: null,
    actions: 0, // Zähler, damit Clients Änderungen erkennen
  };
  for (let round = 0; round < 2; round++) for (const p of players) p.hole.push(deck.pop());

  // Heads-up: Dealer ist Small Blind
  const sb = n === 2 ? hand.dealer : (hand.dealer + 1) % n;
  const bb = (sb + 1) % n;
  hand.sbIndex = sb;
  hand.bbIndex = bb;
  post(hand, players[sb], smallBlind, 'smallBlind');
  post(hand, players[bb], bigBlind, 'bigBlind');
  hand.currentBet = Math.max(players[sb].bet, players[bb].bet, bigBlind);
  hand.toAct = nextToAct(hand, bb);
  // Haben alle schon nach den Blinds All-in? Dann direkt bis zum Showdown.
  if (hand.toAct === -1) finishBetting(hand);
  return hand;
}

function post(hand, p, amount, label) {
  const pay = Math.min(amount, p.chips);
  p.chips -= pay;
  p.bet += pay;
  p.total += pay;
  if (p.chips === 0) p.allIn = true;
  p.lastAction = label;
}

const canAct = (p) => !p.folded && !p.allIn;

/** Nächster Spieler nach Index from, der handeln muss – oder -1, wenn die Setzrunde vorbei ist. */
function nextToAct(hand, from) {
  const n = hand.players.length;
  for (let k = 1; k <= n; k++) {
    const p = hand.players[(from + k) % n];
    if (canAct(p) && (!p.acted || p.bet < hand.currentBet)) return (from + k) % n;
  }
  return -1;
}

const inHand = (hand) => hand.players.filter((p) => !p.folded);

/** Was darf dieser Spieler gerade? */
export function legalActions(hand, id) {
  if (hand.result) return null;
  const p = hand.players[hand.toAct];
  if (!p || p.id !== id) return null;
  const toCall = Math.min(hand.currentBet - p.bet, p.chips);
  const maxTo = p.bet + p.chips; // All-in-Betrag (als "erhöhen auf")
  const minTo = hand.currentBet === 0 ? Math.min(hand.bigBlind, maxTo) : hand.currentBet + hand.minRaise;
  const othersCanRespond = hand.players.some((o) => o !== p && canAct(o));
  return {
    canCheck: toCall === 0,
    toCall,
    canRaise: !p.noReraise && maxTo > hand.currentBet && othersCanRespond,
    minRaiseTo: Math.min(minTo, maxTo),
    maxRaiseTo: maxTo,
  };
}

/**
 * Aktion ausführen: { type: 'fold' | 'check' | 'call' | 'raise' | 'allin', to? }
 * "to" bei raise = Gesamteinsatz dieser Setzrunde nach der Erhöhung.
 * Gibt { error } oder { ok: true } zurück.
 */
export function act(hand, id, action) {
  const legal = legalActions(hand, id);
  if (!legal) return { error: 'Du bist nicht dran.' };
  const p = hand.players[hand.toAct];
  const type = action?.type;

  if (type === 'fold') {
    p.folded = true;
    p.lastAction = 'fold';
  } else if (type === 'check') {
    if (!legal.canCheck) return { error: 'Schieben geht nicht – du musst mitgehen oder passen.' };
    p.lastAction = 'check';
  } else if (type === 'call') {
    if (legal.toCall === 0) {
      p.lastAction = 'check';
    } else {
      pay(p, legal.toCall);
      p.lastAction = p.allIn ? 'allin' : 'call';
    }
  } else if (type === 'allin' && !legal.canRaise) {
    // Erhöhen geht nicht (z. B. alle anderen schon All-in): All-in heißt dann Mitgehen
    pay(p, legal.toCall);
    p.lastAction = p.allIn ? 'allin' : 'call';
  } else if (type === 'raise' || type === 'allin') {
    let to = type === 'allin' ? legal.maxRaiseTo : Math.floor(Number(action.to));
    if (!Number.isFinite(to)) return { error: 'Ungültiger Betrag.' };
    to = Math.min(to, legal.maxRaiseTo);
    if (to <= hand.currentBet) {
      // All-in, das nicht über den aktuellen Einsatz kommt = Mitgehen
      if (type === 'allin' || to === legal.maxRaiseTo) {
        pay(p, legal.maxRaiseTo - p.bet);
        p.lastAction = 'allin';
      } else return { error: 'Erhöhe mindestens auf ' + legal.minRaiseTo + '.' };
    } else {
      if (!legal.canRaise) return { error: 'Erhöhen ist gerade nicht erlaubt.' };
      if (to < legal.minRaiseTo && to < legal.maxRaiseTo) return { error: 'Erhöhe mindestens auf ' + legal.minRaiseTo + '.' };
      const increase = to - hand.currentBet;
      pay(p, to - p.bet);
      const full = increase >= hand.minRaise;
      hand.currentBet = to;
      for (const o of hand.players) {
        if (o === p || !canAct(o)) continue;
        if (full) {
          o.acted = false;
          o.noReraise = false;
        } else if (o.acted) o.noReraise = true; // zu kleines All-in öffnet die Runde nicht neu
      }
      if (full) hand.minRaise = increase;
      p.lastAction = p.allIn ? 'allin' : 'raise';
    }
  } else {
    return { error: 'Unbekannte Aktion.' };
  }

  p.acted = true;
  p.noReraise = false;
  hand.actions += 1;
  advance(hand, hand.toAct);
  return { ok: true };
}

function pay(p, amount) {
  const x = Math.min(amount, p.chips);
  p.chips -= x;
  p.bet += x;
  p.total += x;
  if (p.chips === 0) p.allIn = true;
}

function advance(hand, from) {
  if (inHand(hand).length === 1) return settle(hand);
  const next = nextToAct(hand, from);
  if (next !== -1) {
    hand.toAct = next;
    return;
  }
  finishBetting(hand);
}

/** Setzrunde zu Ende: nächste Straße – oder alles aufdecken, wenn keiner mehr setzen kann. */
function finishBetting(hand) {
  while (true) {
    for (const p of hand.players) {
      p.bet = 0;
      p.acted = false;
      p.noReraise = false;
    }
    hand.currentBet = 0;
    hand.minRaise = hand.bigBlind;
    const idx = STREETS.indexOf(hand.street);
    if (idx === STREETS.length - 1) return settle(hand);
    hand.street = STREETS[idx + 1];
    const count = hand.street === 'flop' ? 3 : 1;
    hand.deck.pop(); // Brennkarte
    for (let i = 0; i < count; i++) hand.board.push(hand.deck.pop());
    // Wer kann noch setzen? Mit höchstens einem Spieler gibt es keine Setzrunde mehr.
    if (hand.players.filter(canAct).length >= 2) {
      hand.toAct = nextToAct(hand, hand.dealer);
      if (hand.toAct !== -1) return;
    }
  }
}

/** Töpfe verteilen. Ergebnis landet in hand.result. */
function settle(hand) {
  hand.toAct = -1;
  const players = hand.players;
  const contenders = inHand(hand);
  const showdown = contenders.length > 1;
  if (showdown) {
    // Restliche Gemeinschaftskarten aufdecken
    while (hand.board.length < 5) {
      hand.deck.pop();
      hand.board.push(hand.deck.pop());
    }
    hand.street = 'showdown';
  }

  // Nicht gedeckter Einsatz (keiner konnte mitgehen) geht zurück
  const totals = players.map((p) => p.total).sort((a, b) => b - a);
  const top = players.find((p) => p.total === totals[0]);
  const excess = totals[0] - (totals[1] ?? 0);
  if (excess > 0) {
    top.total -= excess;
    top.chips += excess;
  }

  const hands = new Map();
  if (showdown) for (const p of contenders) hands.set(p.id, bestHand([...p.hole, ...hand.board]));

  // Töpfe nach den Einsatzstufen der noch beteiligten Spieler
  const levels = [...new Set(contenders.map((p) => p.total))].sort((a, b) => a - b);
  const pots = [];
  let prev = 0;
  for (const level of levels) {
    let amount = 0;
    for (const p of players) amount += Math.max(0, Math.min(p.total, level) - prev);
    const eligible = contenders.filter((p) => p.total >= level);
    if (amount > 0) pots.push({ amount, eligible });
    prev = level;
  }
  // Was Ausgestiegene über der höchsten Stufe gesetzt haben, kommt in den letzten Topf
  const rest = players.reduce((sum, p) => sum + Math.max(0, p.total - prev), 0);
  if (rest > 0) {
    if (pots.length) pots[pots.length - 1].amount += rest;
    else pots.push({ amount: rest, eligible: contenders });
  }

  const won = new Map(players.map((p) => [p.id, 0]));
  const potResults = [];
  const n = players.length;
  // Reihenfolge links vom Dealer: bekommt bei ungerader Teilung den Rest-Chip
  const order = (p) => (players.indexOf(p) - hand.dealer - 1 + n) % n;
  for (const pot of pots) {
    let winners = pot.eligible;
    if (showdown && winners.length > 1) {
      let best = null;
      for (const p of winners) {
        const s = hands.get(p.id).score;
        if (!best || compareScores(s, best) > 0) best = s;
      }
      winners = winners.filter((p) => compareScores(hands.get(p.id).score, best) === 0);
    }
    winners = [...winners].sort((a, b) => order(a) - order(b));
    const share = Math.floor(pot.amount / winners.length);
    let odd = pot.amount - share * winners.length;
    for (const w of winners) {
      const x = share + (odd > 0 ? 1 : 0);
      if (odd > 0) odd -= 1;
      w.chips += x;
      won.set(w.id, won.get(w.id) + x);
    }
    potResults.push({ amount: pot.amount, winners: winners.map((w) => w.id) });
  }

  hand.result = {
    showdown,
    pots: potResults,
    won: Object.fromEntries(won),
    hands: Object.fromEntries(
      [...hands.entries()].map(([id, h]) => [id, { name: h.name, cards: h.cards, rank: h.score[0] }]),
    ),
  };
  hand.street = showdown ? 'showdown' : hand.street;
  hand.actions += 1;
}

/** Summe aller Einsätze in der Hand (für die Anzeige des Pots). */
export function potSize(hand) {
  return hand.players.reduce((sum, p) => sum + p.total, 0);
}
