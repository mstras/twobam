// One hand of American mahjong: pure rules, no timers or networking.
import { randomInt } from 'node:crypto';
import {
  kindOf, JOKER, KINDS, copiesOf, countKinds, findWin, claimSizes, takeForClaim, claimOutlook,
  evaluateAll, pickDiscards, measure, kindName, GROUP_NAMES,
} from '../public/shared/engine.js';

// Seats run in turn order: seat+1 plays next and sits to your right.
const OFFSET = { right: 1, across: 2, left: 3 };
export const PASSES = ['right', 'across', 'left', 'left', 'across', 'right'];
const canBlind = step => step === 2 || step === 5;
class RuleError extends Error {}
const need = (ok, msg) => { if (!ok) throw new RuleError(msg); };
export { RuleError };

export function newGame({ east = 0, charleston = true } = {}) {
  const wall = Array.from({ length: 152 }, (_, i) => i);
  for (let i = wall.length - 1; i > 0; i--) { const j = randomInt(i + 1); [wall[i], wall[j]] = [wall[j], wall[i]]; }
  const g = {
    phase: 'charleston', east, turn: east, wall, hands: [[], [], [], []], exposures: [[], [], [], []],
    discards: [], step: 0, passes: [null, null, null, null], votes: [null, null, null, null],
    received: [[], [], [], []], lastDrawn: null, call: null, result: null, log: [], n: 0,
  };
  for (let s = 0; s < 4; s++) g.hands[s] = wall.splice(0, s === east ? 14 : 13);
  if (!charleston) startPlay(g);
  return g;
}

function log(g, seat, text) { g.log.push({ n: ++g.n, seat, text }); if (g.log.length > 40) g.log.shift(); }
function startPlay(g) { g.phase = 'turn'; g.turn = g.east; g.lastDrawn = null; g.drew = false; }

export function remainingFor(g, seat) {
  const r = Array.from({ length: KINDS }, (_, k) => copiesOf(k));
  for (const id of g.hands[seat]) r[kindOf(id)]--;
  for (const d of g.discards) r[kindOf(d.id)]--;
  for (const ex of g.exposures) for (const e of ex) for (const id of e.tiles) r[kindOf(id)]--;
  return r;
}

/* ---------- Charleston ---------- */
// phases: charleston (steps 0-5), vote (second Charleston?), courtesy
export function pass(g, seat, ids) {
  need(g.phase === 'charleston' || g.phase === 'courtesy', "It isn't time to pass tiles.");
  need(!g.passes[seat], "You've already passed.");
  ids = [...new Set(ids)];
  need(ids.every(id => g.hands[seat].includes(id)), "You don't have that tile.");
  need(ids.every(id => kindOf(id) !== JOKER), "Jokers can't be passed.");
  need(ids.length <= 3, 'Pass three tiles at most.');
  if (g.phase === 'charleston') need(ids.length === 3 || canBlind(g.step), 'Choose three tiles to pass.');
  g.passes[seat] = ids;
  if (g.passes.every(Boolean)) g.phase === 'courtesy' ? finishCourtesy(g) : finishPass(g);
}

function finishPass(g) {
  const off = OFFSET[PASSES[g.step]], src = s => (s - off + 4) % 4;
  // Slot j of a pass is either the player's own tile or, on a blind pass, slot j of what is coming to them.
  const slot = (s, j) => { for (let i = 0; i < 4; i++) { if (j < g.passes[s].length) return g.passes[s][j]; s = src(s); } return null; };
  const got = [0, 1, 2, 3].map(s => g.passes[s].map((_, j) => slot(src(s), j)));
  move(g, got);
  g.step++;
  if (g.step === 3) { g.phase = 'vote'; g.votes = [null, null, null, null]; }
  else if (g.step === 6) g.phase = 'courtesy';
}
function move(g, got) {
  for (let s = 0; s < 4; s++) {
    g.hands[s] = g.hands[s].filter(id => !g.passes[s].includes(id)).concat(got[s]);
    g.received[s] = got[s];
  }
  g.passes = [null, null, null, null];
}
export function vote(g, seat, yes) {
  need(g.phase === 'vote', 'There is nothing to vote on.');
  g.votes[seat] = !!yes;
  if (g.votes.some(v => v === false)) { g.phase = 'courtesy'; g.stoppedBy = g.votes.indexOf(false); }
  else if (g.votes.every(Boolean)) g.phase = 'charleston';
}
function finishCourtesy(g) {
  const got = [0, 1, 2, 3].map(s => {
    const o = (s + 2) % 4, n = Math.min(g.passes[s].length, g.passes[o].length);
    return g.passes[o].slice(0, n);
  });
  for (let s = 0; s < 2; s++) { const n = Math.min(g.passes[s].length, g.passes[s + 2].length); g.passes[s].length = n; g.passes[s + 2].length = n; }
  move(g, got);
  startPlay(g);
}

/* ---------- play ---------- */
function draw(g, seat) {
  g.turn = seat; g.call = null;
  if (!g.wall.length) { g.phase = 'over'; g.result = { type: 'wall' }; log(g, null, 'The wall ran out. Nobody wins this hand.'); return; }
  const id = g.wall.shift();
  g.hands[seat].push(id);
  g.lastDrawn = id; g.drew = true; g.phase = 'turn';
}
function myTurn(g, seat) { need(g.phase === 'turn' && g.turn === seat, "It isn't your turn."); }

export function discard(g, seat, id, card) {
  myTurn(g, seat);
  const i = g.hands[seat].indexOf(id);
  need(i >= 0, "You don't have that tile.");
  g.hands[seat].splice(i, 1);
  g.discards.push({ id, seat });
  g.lastDrawn = null; g.called = null;
  log(g, seat, `discards ${kindName(kindOf(id))}`);
  const options = [[], [], [], []];
  const k = kindOf(id);
  if (k !== JOKER) for (let s = 0; s < 4; s++) if (s !== seat) {
    if (findWin(card, [...g.hands[s], id], g.exposures[s])) options[s].push({ type: 'mahjong' });
    for (const n of claimSizes(card, g.hands[s], g.exposures[s], k)) options[s].push({ type: 'expose', n });
  }
  g.phase = 'call';
  g.call = { id, by: seat, options, answers: options.map(o => (o.length ? null : { type: 'pass' })) };
  g.call.answers[seat] = { type: 'pass' };
}

export function answer(g, seat, a) {
  need(g.phase === 'call' && !g.call.answers[seat], 'That tile has gone.');
  if (a.type !== 'pass') need(g.call.options[seat].some(o => o.type === a.type && o.n === a.n), "You can't call that tile.");
  g.call.answers[seat] = { type: a.type, n: a.n };
}
export const callReady = g => g.phase === 'call' && g.call.answers.every(Boolean);

export function resolveCall(g, card) {
  need(callReady(g), 'Still waiting on a player.');
  const { id, by, answers } = g.call;
  const order = [1, 2, 3].map(o => (by + o) % 4);
  const win = order.find(s => answers[s].type === 'mahjong');
  if (win != null) {
    g.discards.pop(); g.hands[win].push(id); g.lastDrawn = id;
    return finish(g, win, card, by);
  }
  const caller = order.find(s => answers[s].type === 'expose');
  if (caller == null) return draw(g, order[0]);
  const n = answers[caller].n, k = kindOf(id), take = takeForClaim(g.hands[caller], k, n);
  g.discards.pop();
  g.hands[caller] = g.hands[caller].filter(t => !take.includes(t));
  g.exposures[caller].push({ k, n, tiles: [id, ...take] });
  g.called = { index: g.exposures[caller].length - 1, id };
  log(g, caller, `calls ${kindName(k)} for a ${GROUP_NAMES[n]}`);
  g.turn = caller; g.phase = 'turn'; g.drew = false; g.lastDrawn = null; g.call = null;
}

// The card's rule: the caller may change the number of tiles in the set until they discard.
function reopened(g, seat) {
  const e = g.exposures[seat][g.called.index];
  return { k: e.k, now: e.n, hand: [...g.hands[seat], ...e.tiles.filter(t => t !== g.called.id)], others: g.exposures[seat].filter((_, i) => i !== g.called.index) };
}
export function resizesFor(g, seat, card) {
  if (g.phase !== 'turn' || g.turn !== seat || !g.called) return [];
  const o = reopened(g, seat);
  return claimSizes(card, o.hand, o.others, o.k).filter(n => n !== o.now);
}
export function resize(g, seat, n, card) {
  myTurn(g, seat);
  need(resizesFor(g, seat, card).includes(n), "You can't change that set now.");
  const o = reopened(g, seat), take = takeForClaim(o.hand, o.k, n);
  g.hands[seat] = o.hand.filter(t => !take.includes(t));
  g.exposures[seat][g.called.index] = { k: o.k, n, tiles: [g.called.id, ...take] };
  log(g, seat, `makes it a ${GROUP_NAMES[n]}`);
}

export function swapsFor(g, seat) {
  const out = [];
  if (g.phase !== 'turn' || g.turn !== seat) return out;
  g.exposures.forEach((ex, s) => ex.forEach((e, i) => {
    const joker = e.tiles.find(t => kindOf(t) === JOKER), mine = g.hands[seat].find(t => kindOf(t) === e.k);
    if (joker != null && mine != null) out.push({ seat: s, index: i, k: e.k });
  }));
  return out;
}
export function swap(g, seat, from, index) {
  myTurn(g, seat);
  need(swapsFor(g, seat).some(x => x.seat === from && x.index === index), "There's no joker you can swap there.");
  const e = g.exposures[from][index];
  const mine = g.hands[seat].find(t => kindOf(t) === e.k), j = e.tiles.findIndex(t => kindOf(t) === JOKER), joker = e.tiles[j];
  e.tiles[j] = mine;
  g.hands[seat] = g.hands[seat].filter(t => t !== mine).concat(joker);
  g.lastDrawn = joker;
  log(g, seat, `swaps a ${kindName(e.k)} for a joker`);
}
export function declare(g, seat, card) {
  myTurn(g, seat);
  need(findWin(card, g.hands[seat], g.exposures[seat]), "That isn't a complete hand on the card yet.");
  finish(g, seat, card, null);
}
function finish(g, seat, card, discarder) {
  const m = findWin(card, g.hands[seat], g.exposures[seat]);
  const hand = card.hands[m.v.hand];
  const all = [...g.hands[seat], ...g.exposures[seat].flatMap(e => e.tiles)];
  const pairsHand = m.v.groups.every(x => x.n < 3);
  const jokerless = !pairsHand && !all.some(t => kindOf(t) === JOKER);
  const base = hand.value * (jokerless ? 2 : 1);
  const delta = [0, 0, 0, 0];
  for (let s = 0; s < 4; s++) if (s !== seat) { const p = base * (discarder == null || discarder === s ? 2 : 1); delta[s] -= p; delta[seat] += p; }
  g.phase = 'over'; g.call = null;
  g.result = { type: 'win', seat, hand: hand.id, variant: m.v.id, discarder, jokerless, value: hand.value, delta };
  log(g, seat, `wins with ${hand.name}`);
}

/* ---------- computer players ---------- */
const NOISE = { gentle: 0.9, steady: 0.12 };
export const bot = {
  pass(g, seat, card, level) {
    if (g.phase === 'courtesy') {
      const ids = pickDiscards(card, g.hands[seat], [], null, 2, { noise: NOISE[level], noJokers: true });
      return pass(g, seat, ids);
    }
    pass(g, seat, pickDiscards(card, g.hands[seat], [], null, 3, { noise: NOISE[level], noJokers: true }));
  },
  answer(g, seat, card, level) {
    const o = g.call.options[seat];
    if (o.some(x => x.type === 'mahjong')) return answer(g, seat, { type: 'mahjong' });
    if (level === 'gentle' && Math.random() < 0.35) return answer(g, seat, { type: 'pass' });
    const a = advise(g, seat, card);
    answer(g, seat, a ? { type: 'expose', n: a.n } : { type: 'pass' });
  },
  turn(g, seat, card, level) {
    if (findWin(card, g.hands[seat], g.exposures[seat])) return declare(g, seat, card);
    const s = swapsFor(g, seat)[0];
    if (s) {
      const r = remainingFor(g, seat), c = countKinds(g.hands[seat]);
      const before = evaluateAll(card, c, g.exposures[seat], r)[0]?.missing ?? 99;
      c[s.k]--; c[JOKER]++;
      if ((evaluateAll(card, c, g.exposures[seat], r)[0]?.missing ?? 99) <= before) return swap(g, seat, s.seat, s.index);
    }
    const [id] = pickDiscards(card, g.hands[seat], g.exposures[seat], remainingFor(g, seat), 1, { noise: NOISE[level], noJokers: g.hands[seat].some(t => kindOf(t) !== JOKER) });
    discard(g, seat, id, card);
  },
};
// Is calling worth it? Returns the best size, or null.
function advise(g, seat, card) {
  const r = remainingFor(g, seat);
  const before = evaluateAll(card, countKinds(g.hands[seat]), g.exposures[seat], r)[0];
  let best = null;
  for (const o of g.call.options[seat]) if (o.type === 'expose') {
    const after = claimOutlook(card, g.hands[seat], g.exposures[seat], kindOf(g.call.id), o.n, r);
    if (after && (!best || after.score < best.score)) best = { n: o.n, score: after.score };
  }
  return best && (!before || best.score <= before.score - 0.6) ? best : null;
}
// Calls that wouldn't set the player back: used to avoid pointless prompts.
export function usefulCall(g, seat, card) {
  const o = g.call.options[seat];
  if (o.some(x => x.type === 'mahjong')) return true;
  const c = countKinds(g.hands[seat]), k = kindOf(g.call.id);
  if (!c[k]) { const a = advise(g, seat, card); return !!a; }
  const before = evaluateAll(card, c, g.exposures[seat])[0]?.missing ?? 14;
  return o.some(x => (claimOutlook(card, g.hands[seat], g.exposures[seat], k, x.n, null)?.missing ?? 99) <= before + 1);
}
