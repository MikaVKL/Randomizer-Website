// Tests für die Poker-Logik. Aufruf: npm test
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { act, bestHand, compareScores, legalActions, potSize, startHand } from '../server/poker.js';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    console.error(`✗ ${name}\n  ${err.message}`);
    process.exitCode = 1;
  }
}

const hand = (cards) => bestHand(cards.split(' '));
const beats = (a, b) => compareScores(hand(a).score, hand(b).score) > 0;

/** Legt Handkarten und Board fest (Deck wird von hinten gezogen: Brennkarte, Flop, Brenn, Turn, Brenn, River). */
function rig(h, holes, board) {
  h.players.forEach((p, i) => (p.hole = holes[i].split(' ')));
  const [f1, f2, f3, t, r] = board.split(' ');
  h.deck = ['2c', r, '2c', t, '2c', f3, f2, f1, '2c'];
}

const seats = (...chips) => chips.map((c, i) => ({ id: `p${i}`, chips: c }));
const rand = (n) => randomInt(n);

// --- Handbewertung ---------------------------------------------------------
test('Kategorien', () => {
  assert.equal(hand('As Ks Qs Js Ts 2d 3c').name, 'Royal Flush');
  assert.equal(hand('9h 8h 7h 6h 5h Ad Ac').name, 'Straight Flush');
  assert.equal(hand('7c 7d 7h 7s 2d 3c 9h').name, 'Vierling');
  assert.equal(hand('Kc Kd Kh 4s 4d 2c 9h').name, 'Full House');
  assert.equal(hand('Ah 9h 7h 4h 2h Kd Qc').name, 'Flush');
  assert.equal(hand('Ah 2d 3c 4s 5h Kd Qc').name, 'Straße');
  assert.equal(hand('Qh Qd Qc 9s 5h 3d 2c').name, 'Drilling');
  assert.equal(hand('Jh Jd 9c 9s 5h 3d 2c').name, 'Zwei Paare');
  assert.equal(hand('Th Td 9c 7s 5h 3d 2c').name, 'Ein Paar');
  assert.equal(hand('Ah Jd 9c 7s 5h 3d 2c').name, 'Höchste Karte');
});
test('Vergleiche', () => {
  assert.ok(beats('Ah 2d 3c 4s 5h Kd Qc', 'Ah Ad Ac 9s 7h 3d 2c'), 'Straße schlägt Drilling');
  assert.ok(beats('6h 2d 3c 4s 5h Kd Qc', 'Ah 2d 3c 4s 5h Kd Qc'), '6er-Straße schlägt Wheel');
  assert.ok(beats('Ah Ad Kc 7s 5h 3d 2c', 'Ah Ad Qc 7s 5h 3d 2c'), 'Kicker zählt');
  assert.ok(beats('Kc Kd Kh 4s 4d', 'Qc Qd Qh As Ad'), 'Full House nach Drilling');
  assert.equal(compareScores(hand('Ah Kd 9c 9s 5h 5d 2c').score, hand('Ac Kh 9d 9h 5s 5c 3d').score), 0);
});

// --- Ablauf ---------------------------------------------------------------
test('Heads-up: Dealer ist Small Blind und beginnt; Passen gibt dem Big Blind den Pot', () => {
  const h = startHand({ seats: seats(1000, 1000), dealer: 0, smallBlind: 10, bigBlind: 20, rand });
  assert.equal(h.players[0].bet, 10);
  assert.equal(h.players[1].bet, 20);
  assert.equal(h.toAct, 0);
  assert.ok(act(h, 'p0', { type: 'fold' }).ok);
  assert.ok(h.result);
  assert.equal(h.players[1].chips, 1010);
  assert.equal(h.players[0].chips, 990);
});

test('Big Blind hat preflop die Option', () => {
  const h = startHand({ seats: seats(1000, 1000, 1000), dealer: 0, smallBlind: 10, bigBlind: 20, rand });
  act(h, 'p0', { type: 'call' }); // Button
  act(h, 'p1', { type: 'call' }); // SB
  assert.equal(h.players[h.toAct].id, 'p2', 'BB darf noch');
  assert.equal(legalActions(h, 'p2').canCheck, true);
  act(h, 'p2', { type: 'check' });
  assert.equal(h.street, 'flop');
  assert.equal(h.board.length, 3);
  assert.equal(h.players[h.toAct].id, 'p1', 'nach dem Flop beginnt der Small Blind');
});

test('Mindesterhöhung und Re-Raise', () => {
  const h = startHand({ seats: seats(1000, 1000, 1000), dealer: 0, smallBlind: 10, bigBlind: 20, rand });
  assert.ok(act(h, 'p0', { type: 'raise', to: 30 }).error, 'unter Mindesterhöhung');
  assert.ok(act(h, 'p0', { type: 'raise', to: 60 }).ok);
  assert.equal(legalActions(h, 'p1').minRaiseTo, 100);
  assert.ok(act(h, 'p1', { type: 'raise', to: 100 }).ok);
  assert.ok(act(h, 'p2', { type: 'fold' }).ok);
  assert.ok(act(h, 'p0', { type: 'call' }).ok);
  assert.equal(h.street, 'flop');
  assert.equal(potSize(h), 220);
});

test('Nebentöpfe: kurzer All-in gewinnt nur den Haupttopf', () => {
  const h = startHand({ seats: seats(100, 1000, 1000), dealer: 0, smallBlind: 10, bigBlind: 20, rand });
  rig(h, ['Ah Ad', 'Kh Kd', 'Qh Qd'], '2s 7c 9d Jc 3h');
  act(h, 'p0', { type: 'allin' }); // 100
  act(h, 'p1', { type: 'raise', to: 300 });
  act(h, 'p2', { type: 'call' });
  // Flop..River: beide schieben
  while (!h.result) act(h, h.players[h.toAct].id, { type: 'check' });
  assert.equal(h.players[0].chips, 300, 'Asse: 3 x 100');
  assert.equal(h.players[1].chips, 700 + 400, 'Könige: Nebentopf 2 x 200');
  assert.equal(h.players[2].chips, 700);
  assert.equal(h.result.showdown, true);
});

test('Geteilter Pot (Board spielt), ungerader Chip links vom Dealer', () => {
  const h = startHand({ seats: seats(1000, 1000, 1000), dealer: 0, smallBlind: 5, bigBlind: 10, rand });
  rig(h, ['2h 3d', '4c 5s', '6d 7d'], 'As Ks Qs Js Ts');
  act(h, 'p0', { type: 'call' });
  act(h, 'p1', { type: 'call' });
  act(h, 'p2', { type: 'check' });
  while (!h.result) act(h, h.players[h.toAct].id, { type: 'check' });
  assert.deepEqual(h.players.map((p) => p.chips), [1000, 1000, 1000]);
  assert.equal(h.result.hands.p0.name, 'Royal Flush');
});

test('Nicht gedeckter Einsatz geht zurück', () => {
  const h = startHand({ seats: seats(1000, 50), dealer: 0, smallBlind: 10, bigBlind: 20, rand });
  rig(h, ['Ah Ad', 'Kh Kd'], '2s 7c 9d Jc 3h');
  act(h, 'p0', { type: 'raise', to: 500 });
  act(h, 'p1', { type: 'call' }); // nur 50
  assert.ok(h.result);
  assert.equal(h.players[0].chips, 1050);
  assert.equal(h.players[1].chips, 0);
});

test('Blinds größer als der Stack: direkt All-in bis zum Showdown', () => {
  const h = startHand({ seats: seats(5, 15), dealer: 0, smallBlind: 10, bigBlind: 20, rand });
  assert.ok(h.result, 'beide All-in nach den Blinds');
  assert.equal(h.board.length, 5);
  assert.equal(h.players[0].chips + h.players[1].chips, 20);
});

test('Nicht am Zug: Fehler', () => {
  const h = startHand({ seats: seats(1000, 1000, 1000), dealer: 0, smallBlind: 10, bigBlind: 20, rand });
  assert.ok(act(h, 'p2', { type: 'call' }).error);
});

// --- Zufallstest: Chips bleiben erhalten, jede Hand endet -------------------
test('10 000 zufällige Hände', () => {
  for (let i = 0; i < 10_000; i++) {
    const n = 2 + randomInt(5);
    const s = Array.from({ length: n }, (_, k) => ({ id: `p${k}`, chips: 1 + randomInt(600) }));
    const sum = s.reduce((a, b) => a + b.chips, 0);
    const h = startHand({ seats: s, dealer: randomInt(n), smallBlind: 5, bigBlind: 10, rand });
    let steps = 0;
    while (!h.result) {
      const p = h.players[h.toAct];
      const l = legalActions(h, p.id);
      assert.ok(l, 'Spieler am Zug hat erlaubte Aktionen');
      const r = randomInt(10);
      let a;
      if (r < 2) a = { type: 'fold' };
      else if (r < 5) a = { type: l.canCheck ? 'check' : 'call' };
      else if (r < 8 && l.canRaise) a = { type: 'raise', to: l.minRaiseTo + randomInt(Math.max(1, l.maxRaiseTo - l.minRaiseTo + 1)) };
      else if (r < 9) a = { type: 'allin' };
      else a = { type: 'call' };
      const res = act(h, p.id, a);
      assert.ok(res.ok, `Aktion abgelehnt: ${JSON.stringify(a)} -> ${res.error} ${JSON.stringify(l)}`);
      assert.ok(++steps < 200, 'Hand endet');
    }
    const after = h.players.reduce((a, p) => a + p.chips, 0);
    assert.equal(after, sum, 'Chips bleiben erhalten');
    assert.ok(h.players.every((p) => p.chips >= 0));
    const won = Object.values(h.result.won).reduce((a, b) => a + b, 0);
    assert.ok(won > 0, 'jemand gewinnt etwas');
  }
});

console.log(`${passed} Tests bestanden${process.exitCode ? ', mit Fehlern' : ''}.`);
