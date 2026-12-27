// Kinds: Bam 0-8, Crak 9-17, Dot 18-26, N E W S 27-30, Red Green Soap 31-33, Flower 34, Joker 35
const B = n => n - 1, C = n => n + 8, D = n => n + 17, N = 27, E = 28, W = 29, S = 30, RD = 31, GD = 32, WD = 33, F = 34, J = 35;
const r = (k, n) => Array(n).fill(k);
export const LESSONS = [
  { title: 'The goal', steps: [
    { h: 'Collect 14 tiles that match a hand on the card', p: 'Every hand you can win with is printed on a card. You draw and discard tiles until yours match one of them. Here is one line from the card, with a finished hand under it. FF is a pair of flowers, and each group of four numbers is four matching tiles. Each color is a different suit.', card: { name: 'Three in a Row', pattern: 'FF 1111a 2222b 3333c', shift: true, value: 25 }, sets: [r(F, 2), r(B(1), 4), r(C(2), 4), r(D(3), 4)] },
    { h: 'Four people play, each for themselves', p: 'The first person to finish a hand from the card says "Mahjong!" and wins. If the tiles run out first, nobody wins and you deal again.' },
    { h: 'Try it', p: 'You are going for this line on the card, and you are one tile short. Compare the tiles with the card. Which one finishes the hand?', card: { name: 'Three in a Row', pattern: 'FF 1111a 2222b 3333c', shift: true, value: 25 }, have: true, sets: [r(F, 2), r(B(1), 4), r(C(2), 4), r(D(3), 3)], quiz: { tiles: [B(3), D(3), C(3)], ok: [1], yes: 'Yes. The card asks for 3333, and you had three 3 Dots.', no: 'The card asks for four 3s at the end. Yours are Dots, and you have three.' } },
  ] },
  { title: 'Meet the tiles', steps: [
    { h: 'There are three suits', p: 'Bams are bamboo sticks, Craks have red characters, and Dots are circles. Each suit runs from 1 to 9, with four of every tile.', sets: [[B(2), B(5), B(9)], [C(2), C(5), C(9)], [D(2), D(5), D(9)]] },
    { h: 'One surprise: the 1 Bam is a bird', p: 'New players often take it for a flower. The small 1 in the corner gives it away.', sets: [[B(1)]], quiz: { q: 'Tap the 1 Bam.', tiles: [F, D(1), B(1), J], ok: [2], yes: "That's the one.", no: 'Look for the bird.' } },
    { h: 'Winds and dragons', p: 'The winds are North, East, West and South. The dragons are Red, Green and Soap. The soap is the blue frame, and it also stands for zero.', sets: [[N, E, W, S], [RD, GD, WD]], quiz: { q: 'Tap the soap.', tiles: [RD, WD, E, D(1)], ok: [1], yes: 'Right. The soap is a dragon, and it is also the zero.', no: 'The soap is the blue frame.' } },
    { h: 'Every dragon belongs to a suit', p: 'Red goes with Craks, Green with Bams, and Soap with Dots. Some hands ask for "matching dragons", so this one is worth remembering.', sets: [[C(4), RD], [B(4), GD], [D(4), WD]] },
    { h: 'Flowers and jokers', p: 'There are eight flowers, and they all count as the same tile. The eight jokers are wild. They are the best tiles in the game.', sets: [[F], [J]] },
  ] },
  { title: 'Sets and jokers', steps: [
    { h: 'Hands are built from sets of the same tile', p: 'Two is a pair, three is a pung, four is a kong, and five is a quint. A run like 1 2 3 is not a set in American mahjong.', sets: [r(D(6), 2), r(D(6), 3), r(D(6), 4)] },
    { h: 'A joker can fill in for any tile in a set of three or more', p: 'All of these are good kongs of 8 Bam. A quint always needs at least one joker, because there are only four of each tile.', sets: [[B(8), B(8), B(8), J], [B(8), B(8), J, J]] },
    { h: 'Jokers never work in pairs or singles', p: 'That makes pairs the hardest part of many hands. Hold on to a pair you need.', quiz: { q: 'Which of these sets is allowed?', rows: [[C(5), J], [E, E, J], [N, J]], ok: [1], yes: 'Yes. A pung of East can use a joker.', no: 'Jokers need a set of three or more.' } },
  ] },
  { title: 'Reading the card', steps: [
    { h: 'Each line is one hand', p: 'Repeated numbers are a set, so 222 is a pung of 2s. F is a flower, D is a dragon, and N E W S are winds.', pattern: { pattern: '222a 444a 6666a 8888a' }, sets: [r(D(2), 3), r(D(4), 3), r(D(6), 4), r(D(8), 4)] },
    { h: 'Colors show which sets share a suit', p: 'The color does not tell you which suit to use. It says that sets in the same color share a suit, and sets in different colors do not. This hand needs all three suits.', pattern: { pattern: 'FF 2222a 4444b 6666c' }, sets: [r(F, 2), r(B(2), 4), r(D(4), 4), r(C(6), 4)] },
    { h: 'Try it', p: 'This line has two colors.', pattern: { pattern: '111a 333a 5555b 7777b' }, quiz: { q: 'Which tiles fit it?', rows: [[...r(B(1), 3), ...r(B(3), 3), ...r(D(5), 4), ...r(D(7), 4)], [...r(B(1), 3), ...r(D(3), 3), ...r(B(5), 4), ...r(D(7), 4)]], ok: [0], yes: 'Yes. 1 and 3 share a suit, and 5 and 7 share another.', no: 'The 1s and 3s are the same color, so they must be the same suit.' } },
    { h: '"Any run" hands can start anywhere', p: 'When a hand says "any run", you can slide it up. 1 2 3 could be 4 5 6 or 7 8 9. Hands marked C are concealed: you have to draw every tile yourself, except the last one.', pattern: { pattern: 'FF 1111a 2222b 3333c', shift: true }, sets: [r(F, 2), r(C(6), 4), r(B(7), 4), r(D(8), 4)] },
  ] },
  { title: 'The Charleston', steps: [
    { h: 'Before play, everyone trades tiles', p: 'You pass three tiles you don\'t want to the right, then three across, then three to the left. You get three back each time. You can never pass a joker.' },
    { h: 'Look for a direction first', p: 'Count what you have most of: evens, odds, one suit, winds. Keep those and pass the rest.', quiz: { q: 'This player is collecting even numbers. Choose three tiles to pass.', tiles: [B(2), B(2), B(4), C(3), D(4), D(6), E, B(6), C(9), D(8), J, F, B(8)], ok: [3, 6, 8], n: 3, yes: 'Good pass. Odd numbers and a lone wind do nothing for an even hand.', no: 'Keep the even tiles, the flower and the joker.' } },
    { h: 'You can go around again', p: 'If all four players agree, there is a second Charleston: left, across, right. After that, you and the player across from you can trade up to three more tiles.' },
    { h: 'Short of tiles to give away?', p: 'On the last pass of each round you can choose fewer than three. The rest come from the tiles being passed to you, and you send them on without looking. This is called a blind pass.' },
  ] },
  { title: 'Taking your turn', steps: [
    { h: 'Draw one, discard one', p: 'You always finish your turn with 13 tiles. Play moves to the right. Drop the tile that helps your best hand the least.' },
    { h: "You can call someone else's discard", p: 'If a discard would complete a set of three or more, you can call it, even when it isn\'t your turn. The set goes face up on the table, and then you discard.', quiz: { q: 'Someone discards a 5 Dot. Which player can call it for a pung?', rows: [[D(5), D(6), D(7)], [D(5), D(5), E]], ok: [1], yes: 'Yes. Two 5 Dots plus the discard makes three.', no: 'You need the other two tiles of the pung already. A run does not count.' } },
    { h: 'Calling has a cost', p: 'Everyone can see the set, and you can\'t change it later. Early on, it is often better to wait. You can\'t call a tile for a pair or a single unless it wins you the hand.' },
  ] },
  { title: 'Swapping jokers and winning', steps: [
    { h: 'You can take a joker off the table', p: 'If a face-up set contains a joker and you hold the real tile, you can swap them on your turn. It works on anyone\'s sets.', sets: [[C(7), C(7), J]], quiz: { q: 'Which tile would get you this joker?', tiles: [C(6), D(7), C(7)], ok: [2], yes: 'Yes. Your 7 Crak goes in, and the joker is yours.', no: 'You need the tile the joker is standing in for.' } },
    { h: 'Winning', p: 'Your last tile can come from the wall or from any discard. Even a pair or a single can be called when it completes your hand.' },
    { h: 'Scoring', p: 'Each hand has a value. If you win on a discard, the player who threw it pays double. If you draw the last tile yourself, everyone pays double. Winning without a joker doubles it again, except for hands made only of singles and pairs.' },
    { h: "You're ready to play", p: 'The guide will show the hands you are closest to and explain each step as you go. Nobody is timing you.', end: true },
  ] },
];
