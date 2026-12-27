// Tiles, card patterns and hand evaluation. Shared by the server and the browser.

export const FLOWER = 34, JOKER = 35, KINDS = 36;
export const SUITS = ['Bam', 'Crak', 'Dot'];
const HONORS = { N: 27, E: 28, W: 29, S: 30, R: 31, G: 32, 0: 33, F: 34 };
const HONOR_NAMES = ['North', 'East', 'West', 'South', 'Red Dragon', 'Green Dragon', 'Soap', 'Flower', 'Joker'];
const SUIT_DRAGON = [32, 31, 33]; // Bam-Green, Crak-Red, Dot-Soap

// 152 tiles: 4 of each number, wind and dragon; 8 flowers; 8 jokers.
export const TILE_KIND = [];
for (let k = 0; k < KINDS; k++) for (let i = 0; i < (k >= FLOWER ? 8 : 4); i++) TILE_KIND.push(k);
export const kindOf = id => TILE_KIND[id];
export const copiesOf = k => (k >= FLOWER ? 8 : 4);
export const kindName = k => (k < 27 ? `${(k % 9) + 1} ${SUITS[Math.floor(k / 9)]}` : HONOR_NAMES[k - 27]);
export const GROUP_NAMES = { 1: 'single', 2: 'pair', 3: 'pung', 4: 'kong', 5: 'quint', 6: 'sextet' };

export function countKinds(ids) {
  const c = new Array(KINDS).fill(0);
  for (const id of ids) c[TILE_KIND[id]]++;
  return c;
}

/* ---------- card notation ----------
   "FF 1111a 2222b 3333c"
   digits need a suit letter (a, b, c are different suits); 0 is the soap;
   D is the dragon that matches the suit letter; R G are fixed dragons;
   N E W S winds; F flower. Repeated characters form a set, mixed ones are singles.
   A hand can list alternatives, separated by " / ". */
export function parsePattern(pattern) {
  const groups = [];
  for (const token of String(pattern).trim().split(/\s+/)) {
    const m = /^([0-9FNEWSRGD]+)([abc]?)$/.exec(token);
    if (!m) throw new Error(`"${token}" isn't something the card understands.`);
    const [, chars, suit] = m;
    if (/[1-9D]/.test(chars) && !suit) throw new Error(`"${token}" needs a suit letter: a, b or c.`);
    const same = [...chars].every(c => c === chars[0]);
    if (same) groups.push({ ch: chars[0], n: chars.length, suit, token: groups.length });
    else {
      const t = groups.length;
      for (const c of chars) groups.push({ ch: c, n: 1, suit, token: t, run: true });
    }
  }
  const total = groups.reduce((s, g) => s + g.n, 0);
  if (total !== 14) throw new Error(`A hand has 14 tiles. This one has ${total}.`);
  if (groups.some(g => g.n > 6)) throw new Error('The biggest set is a sextet (6 tiles).');
  return groups;
}

const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

export function compileCard(card) {
  const hands = card.hands.map((h, i) => ({ ...h, id: i, alts: h.pattern.split('/').map(p => ({ pattern: p.trim(), groups: parsePattern(p) })) }));
  const variants = [];
  for (const h of hands) {
    const seen = new Set();
    h.alts.forEach((alt, ai) => {
    const nums = alt.groups.filter(g => /[1-9]/.test(g.ch)).map(g => +g.ch);
    const lo = Math.min(...nums), hi = Math.max(...nums);
    for (const perm of PERMS) {
      const from = h.shift && nums.length ? 1 - lo : 0, to = h.shift && nums.length ? 9 - hi : 0;
      for (let d = from; d <= to; d++) {
        const groups = alt.groups.map(g => {
          const s = perm[g.suit ? g.suit.charCodeAt(0) - 97 : 0];
          let k;
          if (/[1-9]/.test(g.ch)) k = s * 9 + (+g.ch + d) - 1;
          else if (g.ch === 'D') k = SUIT_DRAGON[s];
          else k = HONORS[g.ch];
          return { k, n: g.n };
        });
        const key = groups.map(g => g.k + 'x' + g.n).sort().join();
        if (seen.has(key)) continue;
        // skip arrangements that need more real tiles than exist
        const strict = {};
        let ok = true;
        for (const g of groups) if (g.n < 3) { strict[g.k] = (strict[g.k] || 0) + g.n; if (strict[g.k] > copiesOf(g.k)) ok = false; }
        if (!ok) continue;
        seen.add(key);
        variants.push({ id: variants.length, hand: h.id, alt: ai, groups });
      }
    }
    });
    if (!seen.size) throw new Error(`"${h.name || h.pattern}" can't be made with a real set of tiles.`);
  }
  return { name: card.name, hands, variants };
}

/* ---------- evaluation ---------- */
// Compare one arrangement with a hand. Returns null if exposures rule it out.
// exposures: [{k, n}], remaining: how many of each kind are still unseen (optional)
export function measure(card, v, counts, exposures, remaining) {
  const hand = card.hands[v.hand];
  if (hand.concealed && exposures.length) return null;
  let groups = v.groups;
  if (exposures.length) {
    groups = groups.slice();
    for (const e of exposures) {
      const i = groups.findIndex(g => g.k === e.k && g.n === e.n && g.n >= 3);
      if (i < 0) return null;
      groups.splice(i, 1);
    }
  }
  const strict = {}, loose = {};
  for (const g of groups) {
    if (g.n < 3) strict[g.k] = (strict[g.k] || 0) + g.n;
    else loose[g.k] = (loose[g.k] || 0) + g.n;
  }
  let strictMiss = 0, looseMiss = 0, risk = 0;
  const used = {}, need = {};
  for (const k of new Set([...Object.keys(strict), ...Object.keys(loose)])) {
    const s = strict[k] || 0, l = loose[k] || 0, have = counts[k];
    const u = Math.min(have, s + l);
    used[k] = u;
    const sm = Math.max(0, s - have), lm = s + l - u - sm;
    strictMiss += sm; looseMiss += lm;
    if (sm + lm) need[k] = { strict: sm, loose: lm };
    if (remaining) {
      const r = remaining[k];
      if (sm > r) return null;
      if (sm) risk += r <= sm ? 0.7 : r - sm === 1 ? 0.35 : 0.12 * sm;
      if (lm) risk += Math.max(0, lm - (r - sm)) * 0.45;
    }
  }
  const jokers = counts[JOKER], jUsed = Math.min(jokers, looseMiss);
  const missing = strictMiss + looseMiss - jUsed;
  return { v, missing, used, need, jokersUsed: jUsed, score: missing + risk + (hand.concealed ? 0.35 : 0) };
}

export function evaluateAll(card, counts, exposures = [], remaining = null) {
  const out = [];
  for (const v of card.variants) {
    const m = measure(card, v, counts, exposures, remaining);
    if (m) out.push(m);
  }
  return out.sort((a, b) => a.score - b.score);
}

export function findWin(card, ids, exposures) {
  const counts = countKinds(ids);
  let best = null;
  for (const v of card.variants) {
    const m = measure(card, v, counts, exposures, null);
    if (m && m.missing === 0 && (!best || card.hands[v.hand].value > card.hands[best.v.hand].value)) best = m;
  }
  return best;
}

// How much each kind helps, summed over the hands worth chasing.
export function keepValues(evals, counts, focus = 1.5) {
  const vals = new Array(KINDS).fill(0);
  if (!evals.length) return vals;
  const best = evals[0].score;
  for (const m of evals) {
    if (m.score > best + 4) break;
    const w = Math.exp(-focus * (m.score - best));
    for (const k in m.used) if (m.used[k] >= counts[k]) vals[k] += w; // losing one copy would hurt
      else if (m.used[k] > 0) vals[k] += w * 0.05;
  }
  vals[JOKER] = 1e9;
  return vals;
}

export function pickDiscards(card, ids, exposures, remaining, n, { noise = 0, noJokers = false, target = null } = {}) {
  const counts = countKinds(ids);
  let evals = evaluateAll(card, counts, exposures, remaining);
  if (target != null) { const t = evals.filter(m => m.v.hand === target); if (t.length) evals = t; }
  const left = ids.slice(), out = [];
  while (out.length < n && left.length) {
    const c = countKinds(left);
    const vals = keepValues(n > 1 && out.length ? evals.map(m => m) : evals, c);
    let bi = -1, bv = Infinity;
    left.forEach((id, i) => {
      const k = TILE_KIND[id];
      if (noJokers && k === JOKER) return;
      const val = vals[k] * (noise ? 1 + (Math.random() * 2 - 1) * noise : 1) + (noise ? Math.random() * noise * 0.3 : 0);
      if (val < bv) { bv = val; bi = i; }
    });
    if (bi < 0) break;
    out.push(left.splice(bi, 1)[0]);
  }
  return out;
}

// Which sets could this player expose with the discarded tile?
export function claimSizes(card, ids, exposures, kind) {
  if (kind === JOKER) return [];
  const c = countKinds(ids), have = c[kind] + c[JOKER];
  const sizes = [];
  for (let n = 3; n <= 6; n++) {
    if (have < n - 1) break;
    const ex = [...exposures, { k: kind, n }];
    if (card.variants.some(v => measure(card, v, c, ex, null))) sizes.push(n);
  }
  return sizes;
}

export function takeForClaim(ids, kind, n) {
  const own = ids.filter(id => TILE_KIND[id] === kind).slice(0, n - 1);
  const jokers = ids.filter(id => TILE_KIND[id] === JOKER).slice(0, n - 1 - own.length);
  return [...own, ...jokers];
}

export function claimOutlook(card, ids, exposures, kind, n, remaining) {
  const take = new Set(takeForClaim(ids, kind, n));
  const rest = ids.filter(id => !take.has(id));
  const evals = evaluateAll(card, countKinds(rest), [...exposures, { k: kind, n }], remaining);
  return evals[0] || null;
}

// Lay a finished or target hand out in card order. Each slot: {k, id|null, joker}
export function layout(card, m, ids, exposures) {
  const pool = {};
  for (const id of ids) (pool[TILE_KIND[id]] ||= []).push(id);
  const ex = exposures.map(e => ({ ...e }));
  const groups = m.v.groups.map(g => ({ ...g, slots: [] }));
  for (const g of groups) if (g.n >= 3) {
    const i = ex.findIndex(e => e.k === g.k && e.n === g.n);
    if (i >= 0) { g.slots = ex[i].tiles.map(id => ({ k: g.k, id, exposed: true })); ex.splice(i, 1); }
  }
  for (const pass of [g => g.n < 3, g => g.n >= 3]) for (const g of groups) if (pass(g) && !g.slots.length)
    for (let i = 0; i < g.n; i++) g.slots.push({ k: g.k, id: pool[g.k]?.length ? pool[g.k].shift() : null });
  for (const g of groups) if (g.n >= 3) for (const s of g.slots) if (s.id == null && pool[JOKER]?.length) s.id = pool[JOKER].shift();
  return groups;
}

export const DEFAULT_CARD = {
  name: 'Practice card',
  hands: [
    { section: 'Consecutive runs', name: 'Three in a Row', pattern: 'FF 1111a 2222b 3333c', shift: true, value: 25 },
    { section: 'Consecutive runs', name: 'Double Step', pattern: '111a 222a 3333b 4444b', shift: true, value: 25 },
    { section: 'Consecutive runs', name: 'Staircase', pattern: '11a 22a 333a 444a 5555a', shift: true, value: 25 },
    { section: 'Consecutive runs', name: 'Dragon Landing', pattern: '1111a 2222a 33a DDDDa', shift: true, value: 25 },
    { section: 'Consecutive runs', name: 'Garden Path', pattern: 'FFFF 111a 2222a 333a', shift: true, value: 25 },
    { section: 'Consecutive runs', name: 'Quiet Climb', pattern: 'FF 123a 444a 555a 666a', shift: true, value: 30, concealed: true },
    { section: 'Like numbers', name: 'Triplets', pattern: 'FFFF 1111a 11b 1111c', shift: true, value: 25 },
    { section: 'Like numbers', name: 'Four Corners', pattern: '111a 1111b 111c NEWS', shift: true, value: 30 },
    { section: 'Like numbers', name: 'Matching Dragons', pattern: '11a DDDa 111b DDDb 111c', shift: true, value: 30 },
    { section: 'Evens (2468)', name: 'Even Ladder', pattern: '222a 444a 6666a 8888a', value: 25 },
    { section: 'Evens (2468)', name: 'Even Bouquet', pattern: 'FF 2222a 4444b 6666c', value: 25 },
    { section: 'Evens (2468)', name: 'Pairs and Eights', pattern: '22a 44a 66a 8888b 8888c', value: 25 },
    { section: 'Evens (2468)', name: 'Middle Kongs', pattern: 'FFFF 4444a 6666a 88b', value: 25 },
    { section: 'Evens (2468)', name: 'Even Split', pattern: 'FFF 2468a 222b 8888b', value: 30 },
    { section: 'Odds (13579)', name: 'Hourglass', pattern: '111a 33a 5555a 77a 999a', value: 25 },
    { section: 'Odds (13579)', name: 'Odd Bouquet', pattern: 'FF 1111a 5555b 9999c', value: 25 },
    { section: 'Odds (13579)', name: 'Odd Couples', pattern: '111a 333a 5555b 7777b', value: 25 },
    { section: 'Odds (13579)', name: 'Lucky Sevens', pattern: '3333a 7777a DDDDa 55b', value: 30 },
    { section: '369', name: 'Waltz', pattern: '333a 666a 9999a DDDDa', value: 25 },
    { section: '369', name: 'Waltz Bouquet', pattern: 'FF 3333a 6666b 9999c', value: 25 },
    { section: '369', name: 'Box Step', pattern: '3333a 66a 99a 666b 999b', value: 25 },
    { section: '369', name: 'Turn and Dip', pattern: 'FFFF 369a 3333b 999c', value: 30 },
    { section: 'Winds and dragons', name: 'Weather Vane', pattern: 'NNNN EEE WWW SSSS', value: 25 },
    { section: 'Winds and dragons', name: 'North Star', pattern: 'FF NNNN RR GG 0000', value: 25 },
    { section: 'Winds and dragons', name: 'Up and Down', pattern: 'NNN SSS RRRR GGGG', value: 25 },
    { section: 'Winds and dragons', name: 'East Meets West', pattern: 'EEEE WWWW 111a 111b', shift: true, value: 30 },
    { section: 'Winds and dragons', name: 'Three Dragons', pattern: 'FFF RRRR GGG 0000', value: 30 },
    { section: '2027', name: 'New Year', pattern: 'FFFF 2027a 222b 777c', value: 25 },
    { section: '2027', name: 'Year in Full', pattern: '222a 0000 2222b 777a', value: 25 },
    { section: '2027', name: 'Sevens Party', pattern: '222a 000 222b 77777b', value: 35 },
    { section: 'Quints', name: 'Flower Quint', pattern: 'FFFFF 1111a 11111b', shift: true, value: 45 },
    { section: 'Quints', name: 'Leapfrog', pattern: '11111a 22b 33333c FF', shift: true, value: 40 },
    { section: 'Quints', name: 'Cloudy Day', pattern: 'FFFFF EE WW 00000', value: 40 },
    { section: 'Singles and pairs', name: 'Stepping Stones', pattern: 'FF 11a 22a 33a 44b 55b 66b', shift: true, value: 50, concealed: true },
    { section: 'Singles and pairs', name: 'Two Calendars', pattern: 'RR GG NN 2027a 2027b', value: 50, concealed: true },
    { section: 'Singles and pairs', name: 'Compass', pattern: 'FF NEWS 1357a 99a 99b', value: 50, concealed: true },
  ],
};
