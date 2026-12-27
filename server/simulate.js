// Plays many computer-only hands and checks the rules hold. Usage: node server/simulate.js [hands] [level]
import { compileCard, DEFAULT_CARD, kindOf, JOKER, measure, countKinds } from '../public/shared/engine.js';
import { readFileSync } from 'node:fs';
import { parseCardText } from '../public/shared/cardtext.js';
import * as G from './game.js';
const N = +process.argv[2] || 200, level = process.argv[3] || 'steady';
const file = process.argv[4]; // optional card file to test
const card = compileCard(file ? parseCardText(readFileSync(file, "utf8")) : DEFAULT_CARD);
const stats = { win: 0, wall: 0, self: 0, turns: 0 }, hands = {};
const check = g => {
  const all = [...g.wall, ...g.hands.flat(), ...g.exposures.flat().flatMap(e => e.tiles), ...g.discards.map(d => d.id)];
  if (all.length !== 152 || new Set(all).size !== 152) throw new Error('tiles lost: ' + all.length + ' ' + g.phase);
  g.hands.forEach((h, s) => { const n = h.length + g.exposures[s].reduce((a, e) => a + e.n, 0);
    const want = (g.phase === 'over' ? (g.result.seat === s ? 14 : 13) : ['charleston', 'vote', 'courtesy'].includes(g.phase) ? (s === g.east ? 14 : 13) : g.phase === 'turn' && g.turn === s ? 14 : 13);
    if (n !== want) throw new Error(`seat ${s} has ${n}, wanted ${want} in ${g.phase}`); });
};
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const g = G.newGame({ east: i % 4, charleston: i % 5 !== 0 });
  let guard = 0;
  while (g.phase !== 'over') {
    if (++guard > 2000) throw new Error('stuck in ' + g.phase);
    if (g.phase === 'vote') { for (let s = 0; s < 4 && g.phase === 'vote'; s++) G.vote(g, s, i % 3 !== 0 || s !== 2); }
    else if (g.phase === 'charleston' || g.phase === 'courtesy') {
      const blind = (g.step === 2 || g.step === 5) && g.phase === 'charleston';
      for (let s = 0; s < 4; s++) if (blind && (i + s) % 3 === 0 || i % 17 === 0 && blind) G.pass(g, s, g.hands[s].filter(t => kindOf(t) !== JOKER).slice(0, i % 3)); else G.bot.pass(g, s, card, level);
    } else if (g.phase === 'turn' && i % 3 === 0 && !g.tried && G.resizesFor(g, g.turn, card).length) { g.tried = true; G.resize(g, g.turn, G.resizesFor(g, g.turn, card)[0], card); stats.resized = (stats.resized || 0) + 1; }
    else if (g.phase === 'turn') G.bot.turn(g, g.turn, card, level);
    else { for (let s = 0; s < 4; s++) if (!g.call.answers[s]) G.bot.answer(g, s, card, level); G.resolveCall(g, card); }
    if (g.phase === 'call') g.tried = false;
    check(g);
  }
  stats[g.result.type]++; stats.turns += g.discards.length;
  if (g.result.type === 'win') {
    if (g.result.delta.reduce((a, b) => a + b) !== 0) throw new Error('scores do not balance');
    if (g.result.discarder == null) stats.self++;
    const h = card.hands[g.result.hand].name; hands[h] = (hands[h] || 0) + 1;
  }
}
console.log(level, 'variants', card.variants.length, stats, 'avg discards', (stats.turns / N).toFixed(1), 'ms/hand', ((Date.now() - t0) / N).toFixed(0));
console.log(Object.entries(hands).sort((a, b) => b[1] - a[1]).map(x => x.join(' ')).join(', '));
