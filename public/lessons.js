// Lessons draw their examples from the card she'll play with, so a new year's card needs no changes here.
import { compileCard, parsePattern, kindName } from '/shared/engine.js';
// Kinds: Bam 0-8, Crak 9-17, Dot 18-26, N E W S 27-30, Red Green Soap 31-33, Flower 34, Joker 35
const B = n => n - 1, C = n => n + 8, D = n => n + 17, N = 27, E = 28, W = 29, S = 30, RD = 31, GD = 32, WD = 33, F = 34, J = 35;
const r = (k, n) => Array(n).fill(k);

const altsOf = h => h.pattern.split('/').map(x => x.trim());
function examples(raw) {
  const card = compileCard(raw), tidy = (h, a) => ({ name: h.name, value: h.value, shift: h.shift, concealed: h.concealed, note: '', pattern: altsOf(h)[a] });
  const rowsOf = v => v.groups.flatMap(g => r(g.k, g.n));
  const setsOf = (h, a) => { const vs = card.variants.filter(v => v.hand === h.id && v.alt === a), v = vs[Math.floor(vs.length / 2)], out = []; h.alts[a].groups.forEach((g, i, all) => { const t = r(v.groups[i].k, g.n); if (i && all[i - 1].token === g.token) out[out.length - 1].push(...t); else out.push(t); }); return { sets: out, v }; };
  const shape = gs => ({ suits: new Set(gs.map(g => g.suit).filter(Boolean)).size, dragon: gs.some(g => /[DRG0]/.test(g.ch)), wind: gs.some(g => /[NEWS]/.test(g.ch)), flower: gs.some(g => g.ch === 'F'), sets: gs.every(g => g.n > 2), run: gs.some(g => g.run), quint: gs.some(g => g.n > 4) });
  const find = test => { for (const h of card.hands) for (let a = 0; a < h.alts.length; a++) if (test(shape(h.alts[a].groups), h)) return { h, a }; return null; };
  const show = test => { const f = find(test); return f && { card: tidy(f.h, f.a), sets: setsOf(f.h, f.a).sets }; };
  const exact = p => { for (const h of card.hands) { const a = altsOf(h).indexOf(p); if (a >= 0) return tidy(h, a); } return { name: 'Three in a Row', pattern: p, shift: true, value: 25 }; };
  // A right answer and a near miss: one set moved to the wrong suit.
  const matchQuiz = test => {
    const f = find(test); if (!f) return null;
    const { v } = setsOf(f.h, f.a), gs = f.h.alts[f.a].groups, key = g => g.map(x => x.k + 'x' + x.n).sort().join();
    const legal = new Set(card.variants.filter(x => x.hand === f.h.id).map(x => key(x.groups)));
    for (let i = gs.length - 1; i >= 0; i--) if (/[1-9]/.test(gs[i].ch) && gs.some((g, j) => j !== i && g.suit === gs[i].suit)) for (const d of [9, 18]) {
      const bad = v.groups.map((g, j) => (j === i ? { ...g, k: (g.k + d) % 27 } : g));
      if (!legal.has(key(bad)) && !v.groups.some((g, j) => j !== i && g.k === bad[i].k)) return { card: tidy(f.h, f.a), quiz: { q: 'Which tiles fit it?', rows: [rowsOf(v), rowsOf({ groups: bad })], ok: [0], yes: 'Yes. The sets in the same color share a suit.', no: `Look at the ${kindName(bad[i].k)} set. Its color says it should share a suit with another set.` } };
    }
    return null;
  };
  return { card, show, exact, matchQuiz };
}

const ABOUT = [
  [/^(19|20)\d\d$/, "Built from the digits of the year. The soap is the zero."], [/2468/, 'Even numbers only.'], [/13579/, 'Odd numbers only.'], [/369/, 'Just 3s, 6s and 9s.'],
  [/like/i, 'The same number in different suits.'], [/quint/i, 'Sets of five, so you need jokers.'], [/run/i, 'Numbers in a row.'], [/wind|dragon/i, 'Built around winds and dragons.'], [/single/i, "Pairs and single tiles. No jokers, and you can't call until the last tile."],
];

function yearLesson(raw, x) {
  const { card } = x, secs = [...new Set(card.hands.map(h => h.section))], digits = String(raw.year).split('').map(Number);
  const count = {}; card.variants.forEach(v => { count[v.hand] = (count[v.hand] || 0) + 1; });
  // The most forgiving lines: many ways to make them, sets you can call, and no quints.
  const easy = card.hands.filter(h => !h.concealed && h.alts.every(a => a.groups.every(g => g.n < 5) && a.groups.filter(g => g.n < 3).length <= 2)).sort((a, b) => count[b.id] - count[a.id]).slice(0, 3);
  const zero = digits.includes(0), real = digits.map(n => (n ? B(n) : WD)), usesYear = zero && card.hands.some(h => h.pattern.includes(raw.year));
  return { id: 'year', title: `The ${raw.year} card`, steps: [
    { h: `The ${raw.year} card has ${card.hands.length} lines`, p: `They're grouped into ${secs.length} sections. You don't need to learn them all. Start by noticing which section your tiles lean toward.`, list: secs.map(s => [s, (ABOUT.find(([re]) => re.test(s)) || [0, ''])[1]]) },
    { h: 'Good lines to start with', p: 'These can be made in the most ways and are mostly sets you can call, so they forgive an awkward deal. Look for them first.', lines: easy.map(h => ({ ...h, ways: count[h.id] })) },
    usesYear && { h: `The year is four single tiles`, p: `When a line says ${raw.year}, you need exactly those four tiles, with the numbers in one suit and soap as the zero. Soap goes with any suit here. Jokers can't fill in, because these are singles.`, quiz: { q: `Which of these makes ${raw.year}?`, rows: [real.map(k => (k === WD ? D(1) : k)), real, real.map((k, i) => (i === digits.length - 1 ? J : k))], ok: [1], yes: `Yes. Soap is the zero, and the numbers share a suit.`, no: 'You need a soap for the zero, and no jokers.' } },
    { h: 'You never have to memorize it', p: 'Press Card during a game to look up any line, or to find hands by the tiles you have. The guide names lines by section and number, so "369, line 2" is the second line under 369.' },
  ].filter(Boolean) };
}

export function buildLessons(raw, fallback) {
  let x = examples(raw); const y = raw.year, spare = examples(fallback), pick = f => f(x) || f(spare);
  const THREE = 'FF 1111a 2222b 3333c', three = x.exact(THREE);
  const one = pick(e => e.show(s => s.suits === 1 && s.sets && !s.dragon && !s.wind && !s.flower)), multi = pick(e => e.show(s => s.suits === 3 && !s.dragon && !s.wind && !s.run && !s.quint));
  const quiz = pick(e => e.matchQuiz((s, h) => s.suits === 2 && s.sets && !s.dragon && !s.wind && !s.flower && !h.shift));
  const where = y ? `On the ${y} card` : 'On the card';
  return [
  { id: 'goal', title: 'The goal', steps: [
    { h: 'Collect 14 tiles that match a hand on the card', p: 'Every hand you can win with is printed on a card, and a new card comes out each year. You draw and discard tiles until yours match one of them. Here is one line from the card, with a finished hand under it. FF is a pair of flowers, and each group of four numbers is four matching tiles. Each color is a different suit.', card: three, sets: [r(F, 2), r(B(1), 4), r(C(2), 4), r(D(3), 4)] },
    { h: 'Four people play, each for themselves', p: 'The first person to finish a hand from the card says "Mahjong!" and wins. If the tiles run out first, nobody wins and you deal again.' },
    { h: 'Try it', p: 'You are going for this line on the card, and you are one tile short. Compare the tiles with the card. Which one finishes the hand?', card: three, have: true, sets: [r(F, 2), r(B(1), 4), r(C(2), 4), r(D(3), 3)], quiz: { tiles: [B(3), D(3), C(3)], ok: [1], yes: 'Yes. The card asks for 3333, and you had three 3 Dots.', no: 'The card asks for four 3s at the end. Yours are Dots, and you have three.' } },
  ] },
  { id: 'tiles', title: 'Meet the tiles', steps: [
    { h: 'There are three suits', p: 'Bams are bamboo sticks, Craks have red characters, and Dots are circles. Each suit runs from 1 to 9, with four of every tile.', sets: [[B(2), B(5), B(9)], [C(2), C(5), C(9)], [D(2), D(5), D(9)]] },
    { h: 'One surprise: the 1 Bam is a bird', p: 'New players often take it for a flower. The small 1 in the corner gives it away.', sets: [[B(1)]], quiz: { q: 'Tap the 1 Bam.', tiles: [F, D(1), B(1), J], ok: [2], yes: "That's the one.", no: 'Look for the bird.' } },
    { h: 'Winds and dragons', p: 'The winds are North, East, West and South. The dragons are Red, Green and Soap. The soap is the blue frame, and it also stands for zero.', sets: [[N, E, W, S], [RD, GD, WD]], quiz: { q: 'Tap the soap.', tiles: [RD, WD, E, D(1)], ok: [1], yes: 'Right. The soap is a dragon, and it is also the zero.', no: 'The soap is the blue frame.' } },
    { h: 'Every dragon belongs to a suit', p: 'Red goes with Craks, Green with Bams, and Soap with Dots. Some hands ask for "matching dragons", so this one is worth remembering.', sets: [[C(4), RD], [B(4), GD], [D(4), WD]] },
    { h: 'Flowers and jokers', p: 'There are eight flowers, and they all count as the same tile. The eight jokers are wild. They are the best tiles in the game.', sets: [[F], [J]] },
  ] },
  { id: 'sets', title: 'Sets and jokers', steps: [
    { h: 'Hands are built from sets of the same tile', p: 'Two is a pair, three is a pung, four is a kong, and five is a quint. A sextet is six. A run like 1 2 3 is not a set. Some lines do ask for single tiles in a row, but you can\'t call for those.', sets: [r(D(6), 2), r(D(6), 3), r(D(6), 4)] },
    { h: 'A joker can fill in for any tile in a set of three or more', p: 'All of these are good kongs of 8 Bam. A quint always needs at least one joker, because there are only four of each tile.', sets: [[B(8), B(8), B(8), J], [B(8), B(8), J, J]] },
    { h: 'Jokers never work in pairs or singles', p: 'That covers NEWS and the digits of the year too, because each of those is a single tile. Pairs are the hardest part of many hands, so hold on to one you need.', quiz: { q: 'Which of these sets is allowed?', rows: [[C(5), J], [E, E, J], [N, J]], ok: [1], yes: 'Yes. A pung of East can use a joker.', no: 'Jokers need a set of three or more.' } },
  ] },
  { id: 'reading', title: 'Reading the card', steps: [
    { h: 'Each line is one hand', p: 'Repeated numbers are a set, so 222 is a pung of 2s. F is a flower, D is a dragon, 0 is the soap, and N E W S are winds. The number at the end is what the hand is worth.', card: one.card, sets: one.sets },
    { h: 'Colors show which sets share a suit', p: 'The color does not tell you which suit to use. It says that sets in the same color share a suit, and sets in different colors do not. This hand needs all three suits. The League prints its card in green, red and black, and they work the same way.', card: multi.card, sets: multi.sets },
    { h: 'Try it', p: 'This line has two colors, so it uses two suits.', card: quiz.card, quiz: quiz.quiz },
    { h: '"Any run" hands can start anywhere', p: 'When a hand says "any run", you can slide it up. 1 2 3 could be 4 5 6 or 7 8 9. On a printed card this is a note beside the line, such as "any 3 consecutive numbers".', card: three, sets: [r(F, 2), r(C(6), 4), r(B(7), 4), r(D(8), 4)] },
    { h: 'X and C', p: 'X means exposed: you can call discards for its sets. C means concealed: you have to draw every tile yourself, except the last one, which can be a discard. Check the letter before you call anything.' },
  ] },
  ...(y ? [yearLesson(raw, x)] : []),
  { id: 'charleston', title: 'The Charleston', steps: [
    { h: 'Before play, everyone trades tiles', p: 'You pass three tiles you don\'t want to the right, then three across, then three to the left. You get three back each time. You can never pass a joker.' },
    { h: 'Look for a direction first', p: 'Count what you have most of: evens, odds, one suit, winds. Keep those and pass the rest.', quiz: { q: 'This player is collecting even numbers. Choose three tiles to pass.', tiles: [B(2), B(2), B(4), C(3), D(4), D(6), N, B(6), C(9), D(8), J, F, B(8)], ok: [3, 6, 8], n: 3, yes: 'Good pass. Odd numbers and a lone North do nothing for an even hand.', no: 'Keep the even tiles, the flower and the joker.' } },
    { h: 'You can go around again', p: 'The first three passes are required. If all four players agree, there is a second Charleston: left, across, right. After that, you and the player across from you can trade up to three more tiles.' },
    { h: 'Short of tiles to give away?', p: 'On the last pass of each round you can choose fewer than three. The rest come from the tiles being passed to you, and you send them on without looking. This is called a blind pass.' },
  ] },
  { id: 'turn', title: 'Taking your turn', steps: [
    { h: 'Draw one, discard one', p: 'You always finish your turn with 13 tiles. Play moves to the right. Drop the tile that helps your best hand the least.' },
    { h: "You can call someone else's discard", p: 'If a discard would complete a set of three or more, you can call it, even when it isn\'t your turn. The set goes face up on the table, and then you discard.', quiz: { q: 'Someone discards a 5 Dot. Which player can call it for a pung?', rows: [[D(5), D(6), D(7)], [D(5), D(5), E]], ok: [1], yes: 'Yes. Two 5 Dots plus the discard makes three.', no: 'You need the other two tiles of the pung already. A run does not count.' } },
    { h: 'Calling has a cost', p: 'Everyone can see the set. You can change how many tiles are in it until you discard, and after that it stays. Early on, it is often better to wait. You can\'t call a tile for a pair or a single unless it wins you the hand.' },
  ] },
  { id: 'winning', title: 'Swapping jokers and winning', steps: [
    { h: 'You can take a joker off the table', p: 'If a face-up set contains a joker and you hold the real tile, you can swap them on your turn. It works on anyone\'s sets.', sets: [[C(7), C(7), J]], quiz: { q: 'Which tile would get you this joker?', tiles: [C(6), D(7), C(7)], ok: [2], yes: 'Yes. Your 7 Crak goes in, and the joker is yours.', no: 'You need the tile the joker is standing in for.' } },
    { h: 'Winning', p: 'Your last tile can come from the wall or from any discard. Even a pair or a single can be called when it completes your hand.' },
    { h: 'Scoring', p: 'Each hand has a value, printed at the end of its line. If you win on a discard, the player who threw it pays double. If you draw the last tile yourself, everyone pays double. Winning without a joker doubles it again, except for hands made only of singles and pairs.' },
  ] },
  { id: 'table', title: 'At a real table', steps: [
    { h: 'Dealing the tiles', p: 'Everyone builds a wall with the tiles face down. East rolls the dice to decide where to break it. Players take four tiles at a time for three rounds. Then East takes two more and everyone else takes one, so East starts with 14. Two Bam does all of this for you.' },
    { h: 'Say it out loud', p: 'Name each tile as you discard it, and say "call" when you want one. You can call until the next player has racked their new tile or discarded. If two people want the same tile, mahjong comes first, then whoever is next in turn.' },
    { h: 'Pick up first, then put one down', p: 'That is the standard order on every turn. Two things look different: East starts with 14 tiles, so East\'s first move is a discard. And when you call a tile, that tile replaces your draw. Some groups also "pick ahead", which means drawing the next tile early so they can discard first. It is a house rule that the League doesn\'t use, so ask before you play with a new group.' },
    { h: 'What makes a hand dead', p: 'A hand is dead if it has too many or too few tiles, or a face-up set that doesn\'t fit the card. That player stops drawing and discarding, but still pays the winner. Two Bam won\'t let you make these mistakes, so watch for them when you play in person.' },
    { h: 'Check before you put your tiles down', p: 'People do call mahjong by mistake. If nobody has shown their tiles, the game can simply carry on.', quiz: { q: 'Someone says "Mahjong!" What should you do first?', choices: ['Throw in your tiles', 'Keep your tiles hidden until the hand is checked', 'Pay the winner'], ok: [1], yes: 'Right. Keep your hand together until the winning hand has been checked against the card.', no: 'If it was a mistake, you will want your hand intact.' } },
    { h: "You're ready to play", p: 'The guide will show the hands you are closest to and explain each step as you go. Nobody is timing you.', end: true },
  ] },
  ].map(l => ({ ...l, where }));
}
