import { installSprite, tile } from '/tiles.js';
import { buildLessons } from '/lessons.js';
import { seasonOf } from '/shared/cardtext.js';
import {
  compileCard, DEFAULT_CARD, kindOf, kindName, countKinds, copiesOf, KINDS, JOKER, GROUP_NAMES,
  evaluateAll, pickDiscards, claimOutlook, findWin, layout, keepValues, parsePattern,
} from '/shared/engine.js';

const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('twobam.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('twobam.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
let token = store.get('token');
if (!token) { token = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''); store.set('token', token); }
const prefs = Object.assign({ guide: 'full', labels: true, sound: true, sort: 'suit' }, store.get('prefs', {}));
const setPref = (k, v) => { prefs[k] = v; store.set('prefs', prefs); applyPrefs(); render(); };
const applyPrefs = () => document.body.classList.toggle('nolabels', !prefs.labels);
const practice = compileCard(DEFAULT_CARD);
// Lessons follow the newest yearly card on this server, or the practice card if there isn't one.
let LESSONS = buildLessons(DEFAULT_CARD, DEFAULT_CARD);
const OLD_IDS = ['goal', 'tiles', 'sets', 'reading', 'charleston', 'turn', 'winning'];
const doneLessons = () => store.get('lessons', []).map(x => (typeof x === 'number' ? OLD_IDS[x] : x)).filter(id => LESSONS.some(l => l.id === id));

let V = null, prev = null, sel = [], pin = null, asked = false, showTable = false, askedDiscard = null, card = practice, cards = null;
let lesson = { i: 0, s: 0, pick: [], done: null };

/* ---------- connection ---------- */
let ws = null, ready = false, queue = [], retry = 0;
function connect() {
  if (ws && ws.readyState < 2) return;
  ready = false;
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  const me = ws;
  ws.onopen = () => me.send(JSON.stringify({ type: 'hello', token }));
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.type === 'ready') {
      ready = true; retry = 0; document.body.classList.remove('offline');
      const code = tableRoute();
      if (code && !queue.some(q => q.type === 'create' || q.type === 'join')) me.send(JSON.stringify({ type: 'join', code, name: store.get('name', '') }));
      queue.splice(0).forEach(q => me.send(JSON.stringify(q)));
    } else if (m.type === 'state') onState(m);
    else if (m.type === 'error') {
      toast(m.error);
      if (m.of === 'join') { if (store.get('table') === tableRoute()) store.set('table', null); V = null; go(''); }
      if (m.of === 'create') go('');
    }
  };
  ws.onclose = () => {
    if (me !== ws) return;
    ready = false;
    if (tableRoute()) { document.body.classList.add('offline'); setTimeout(connect, Math.min(8000, 600 * 2 ** retry++)); }
  };
}
const say = m => { if (ready && ws.readyState === 1) ws.send(JSON.stringify(m)); else { if (m.type === 'create' || m.type === 'join') queue.push(m); connect(); } };
document.addEventListener('visibilitychange', () => { if (!document.hidden && tableRoute() && (!ws || ws.readyState > 1)) connect(); });

/* ---------- routes ---------- */
const route = () => location.hash.slice(1).split('/');
const tableRoute = () => (route()[0] === 't' ? (route()[1] || '').toUpperCase() : null);
const go = h => { if (location.hash.slice(1) === h) render(); else location.hash = h; };
addEventListener('hashchange', () => {
  if (!tableRoute()) loadCards().then(() => { if (!tableRoute()) render(); });
  closeSheet();
  const code = tableRoute();
  if (code) { if (V?.code !== code) openTable(code); }
  else if (V) { V = null; prev = null; if (ready) say({ type: 'away' }); }
  document.body.classList.remove('offline');
  render(); scrollTo(0, 0);
});
function openTable(code) {
  if (!store.get('name')) return nameSheet(() => { say({ type: 'join', code, name: store.get('name') }); });
  say({ type: 'join', code, name: store.get('name') });
}
function nameSheet(then) {
  sheet(`<h2>What should we call you?</h2><form data-form="name"><input name="name" maxlength="18" autocomplete="given-name" aria-label="Your name" required autofocus><button class="btn main">Take a seat</button></form>`, { lock: true });
  $('#sheet').then = then;
}

/* ---------- sound ---------- */
let ac = null;
function click(kind) {
  if (!prefs.sound || !ac) return;
  const hits = { tile: [[1900, 0]], mine: [[1500, 0], [2300, .07]], win: [[900, 0], [1200, .11], [1500, .22], [2000, .33]] }[kind];
  for (const [f, at] of hits) {
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
    o.type = 'triangle'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * .55, t + .05);
    g.gain.setValueAtTime(.16, t); g.gain.exponentialRampToValueAtTime(.001, t + (kind === 'win' ? .3 : .07));
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + .35);
  }
}
addEventListener('pointerdown', () => { try { ac ||= new AudioContext(); if (ac.state === 'suspended') ac.resume(); } catch { /* no audio */ } }, { passive: true });

/* ---------- state from the server ---------- */
let compiledFor = null;
function onState(m) {
  if (tableRoute() !== m.code) { if (!creating) return; history.pushState(null, '', '#t/' + m.code); }
  creating = false;
  prev = V?.code === m.code ? V : null; V = m; store.set('table', m.code);
  const def = JSON.stringify(m.cardDef);
  if (def !== compiledFor) { compiledFor = def; card = m.cardDef ? compileCard(m.cardDef) : practice; pin = null; }
  const g = m.game, pg = prev?.game;
  if (g) {
    if (prev?.hand !== m.hand) { pin = null; sel = []; showTable = false; askedDiscard = null; }
    if (pg && (pg.phase !== g.phase || pg.step !== g.step || g.turn !== pg.turn)) { asked = false; sel = []; }
    if (pg && pg.hand.length !== g.hand.length) asked = false;
    sel = sel.filter(id => g.hand.includes(id));
    if (g.discards.length > (pg?.discards.length ?? 1e9)) click('tile');
    if (g.phase === 'turn' && g.turn === m.you && pg && (pg.turn !== m.you || pg.phase !== 'turn')) click('mine');
    if (g.phase === 'over' && pg && pg.phase !== 'over' && g.result.type === 'win') click('win');
  }
  if (!$('#sheet').classList.contains('open') || $('#sheet').dataset.live) refreshSheet();
  if (drag?.on) { held = true; return; } // don't pull a tile out of her hand mid-drag
  anim = true; render(); anim = false; maybeTip();
}

/* ---------- what the guide knows (only things this player can see) ---------- */
let memo = { key: null };
function coach() {
  const g = V.game, my = g.exposures[V.you];
  const key = JSON.stringify([g.hand, g.exposures, g.discards.length, g.call?.id, g.phase, pin, compiledFor]);
  if (memo.key === key) return memo;
  const rem = Array.from({ length: KINDS }, (_, k) => copiesOf(k));
  for (const id of g.hand) rem[kindOf(id)]--;
  for (const d of g.discards) rem[kindOf(d.id)]--;
  for (const ex of g.exposures) for (const e of ex) for (const id of e.tiles) rem[kindOf(id)]--;
  const evals = evaluateAll(card, countKinds(g.hand), my, rem);
  const top = [], seen = new Set();
  for (const m of evals) if (!seen.has(m.v.hand)) { seen.add(m.v.hand); top.push(m); }
  const pinned = pin != null ? top.find(m => m.v.hand === pin) : null;
  if (pin != null && !pinned) { pin = null; toast("The hand you chose can't be finished any more, so we've let it go."); }
  const goal = pinned || top[0] || null;
  const c = { key, rem, evals, top, goal, pinned: !!pinned };
  const target = pinned ? pin : null;
  if (g.phase === 'charleston' || g.phase === 'courtesy') c.pass = pickDiscards(card, g.hand, [], rem, 3, { noJokers: true, target });
  if (g.phase === 'turn' && g.turn === V.you) {
    c.win = findWin(card, g.hand, my);
    c.discard = pickDiscards(card, g.hand, my, rem, 1, { target, noJokers: g.hand.some(t => kindOf(t) !== JOKER) })[0];
    if (c.discard != null) {
      const k = kindOf(c.discard), users = (pinned ? [pinned] : top.slice(0, 3)).filter(m => m.used[k]);
      const cc = countKinds(g.hand);
      c.why = !users.length ? (pinned ? `${card.hands[pin].name} doesn't use it.` : "None of the hands you're closest to use it.")
        : users.every(m => m.used[k] < cc[k]) ? 'You have more of these than you need.' : 'It helps your best hands the least.';
    }
  }
  if (g.phase === 'call' && g.call.options.length) {
    const k = kindOf(g.call.id), before = goal;
    if (g.call.options.some(o => o.type === 'mahjong')) c.call = { win: true };
    else {
      let best = null;
      for (const o of g.call.options) { const a = claimOutlook(card, g.hand, my, k, o.n, rem); if (a && (!pinned || a.v.hand === pin) && (!best || a.score < best.a.score)) best = { a, n: o.n }; }
      const good = best && (!before || best.a.score <= before.score - .6);
      c.call = { n: good ? best.n : null, why: good
        ? `It gets you to ${14 - best.a.missing} of 14 for ${card.hands[best.a.v.hand].name}.`
        : pinned && !best ? `${card.hands[pin].name} can't use this set.`
        : before && card.hands[before.v.hand].concealed ? `Your closest hand, ${card.hands[before.v.hand].name}, is concealed, so calling would rule it out.`
        : "It wouldn't bring you closer to a hand, and it would show the others what you're doing." };
    }
  }
  return (memo = c);
}
const guiding = () => prefs.guide === 'full' || (prefs.guide === 'ask' && asked);

/* ---------- pieces ---------- */
const line = p => {
  const toks = {};
  for (const g of parsePattern(p)) (toks[g.token] ||= { s: '', suit: g.suit }).s += g.ch.repeat(g.n);
  return Object.values(toks).map(t => `<span class="${t.suit ? 's' + t.suit : ''}">${t.s}</span>`).join(' ');
};
const altsOf = h => h.pattern.split('/').map(x => x.trim());
// One or two versions are both shown, as on a printed card. Longer lists show the first, and the note explains the rest.
const pattern = (h, alt) => { const a = altsOf(h); return `<span class="pat">${alt != null ? line(a[alt]) : a.length === 2 ? `<span class="alt">${line(a[0])} <i>or</i></span> <span class="alt">${line(a[1])}</span>` : line(a[0])}</span>`; };
const rule = h => {
  if (h.note) return esc(h.note) + (h.concealed ? '. Concealed' : '');
  const gs = parsePattern(altsOf(h)[0]), suits = new Set(gs.map(g => g.suit).filter(Boolean)).size;
  const nums = new Set(gs.filter(g => /[1-9]/.test(g.ch)).map(g => g.ch));
  const bits = [];
  if (suits) bits.push(['', 'one suit', 'two suits', 'three suits'][suits]);
  if (h.shift) bits.push(nums.size > 1 ? 'any run of numbers' : 'any number');
  if (gs.some(g => g.ch === 'D')) bits.push('dragons match their suit');
  if (h.concealed) bits.push('concealed');
  if (gs.every(g => g.n < 3)) bits.push('no jokers');
  const s = bits.join(', '); return s ? s[0].toUpperCase() + s.slice(1) : 'These exact tiles';
};
const slots = groups => `<div class="slots">${groups.map(g => `<span class="set">${g.slots.map(s => tile(s.id != null ? kindOf(s.id) : g.k, { cls: s.id == null ? 'ghost' : '', label: s.id == null ? `Missing ${kindName(g.k)}` : undefined })).join('')}</span>`).join('')}</div>`;
const example = h => { const c = compileCard({ hands: [h] }); const list = c.variants.filter(x => x.alt === 0), v = list[Math.floor(list.length / 2)]; return `<div class="slots">${v.groups.reduce((a, g, i) => { const src = c.hands[0].alts[0].groups[i]; if (i && src.token === c.hands[0].alts[0].groups[i - 1].token) a[a.length - 1] += tile(g.k).repeat(g.n); else a.push(tile(g.k).repeat(g.n)); return a; }, []).map(x => `<span class="set">${x}</span>`).join('')}</div>`; };
const exposure = (e, seat, i, swaps) => {
  const can = swaps?.some(x => x.seat === seat && x.index === i);
  return `<span class="set exp${can ? ' can' : ''}">${e.tiles.map(id => { const k = kindOf(id); return can && k === JOKER ? tile(k, { act: 'swap', data: { seat, index: i }, label: `Swap your ${kindName(e.k)} for this joker` }) : tile(k); }).join('')}</span>`;
};
const seg = (name, value, opts) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button type="button" data-act="${name}" data-v="${v}" aria-pressed="${String(v) === String(value)}">${l}</button>`).join('')}</div>`;

/* ---------- pages ---------- */
let cardView = store.get('cardView', false), homeTile = null, anim = false, creating = false;
const HOME = [1, 11, 22, 28, 32, 34, 35];
let version = '';
function home() {
  const done = doneLessons(), last = store.get('table'), next = LESSONS.findIndex(l => !done.includes(l.id));
  return `<div class="home">
    <header class="hero"><h1>Two Bam</h1><p>Learn American mahjong, then play it with friends.</p>
      <div class="rack show"><div class="tiles">${HOME.map((k, i) => tile(k, { act: 'meet', data: { k, i }, cls: homeTile === i ? 'up' : '' })).join('')}</div></div>
      <p class="meet">${homeTile != null ? esc(MEET[HOME[homeTile]]) : 'Tap a tile to see what it is.'}</p></header>
    <div class="home-main">
      ${cardNote()}${last ? `<a class="btn main wide" href="#t/${last}">Go back to your game</a>` : ''}
      <div class="choice"><div><h2>Learn the basics</h2><p>${done.length === LESSONS.length ? 'All done. Look back over any lesson.' : `${LESSONS.length} short lessons with things to try. ${done.length ? `${done.length} finished.` : 'About fifteen minutes.'}`}</p></div><a class="btn ${last || done.length === LESSONS.length ? '' : 'main'}" href="#learn/${next < 0 ? 0 : next}">${done.length === LESSONS.length ? 'Review' : done.length ? 'Continue' : 'Start learning'}</a></div>
      <div class="choice"><div><h2>Practice game</h2><p>Play three computer players at your own pace, with a guide beside you.</p></div><button class="btn ${!last && done.length === LESSONS.length ? 'main' : ''}" data-act="solo">Play</button></div>
      <div class="choice col"><div><h2>Play with friends</h2><p>Everyone joins from their own phone or computer. The computer fills empty seats.</p></div>
        <div class="friends"><button class="btn" data-act="host">Set up a table</button><form data-form="join"><input name="code" maxlength="4" placeholder="Code" aria-label="Table code" autocapitalize="characters" autocomplete="off" required><button class="btn">Join</button></form></div></div>
      <p class="links"><a href="#card">Cards of hands</a><button class="link" data-act="settings">Settings</button>${version ? `<a class="ver" href="https://github.com/mstras/twobam/releases/tag/v${version}" target="_blank" rel="noopener">Version ${version}</a>` : ''}</p>
    </div></div>`;
}
const MEET = { 1: '2 Bam. Bams are bamboo sticks.', 11: '3 Crak. The top character says three, and the red one means ten thousand.', 22: '5 Dot. Count the circles.', 34: 'Flower. There are eight, and they all match each other.', 28: 'East. One of the four winds, with North, West and South.', 32: 'Green Dragon. It belongs with the Bams.', 35: 'Joker. It stands in for any tile in a set of three or more.' };

function learn() {
  const i = Math.min(LESSONS.length - 1, Math.max(0, +route()[1] || 0)), L = LESSONS[i];
  if (lesson.i !== i) lesson = { i, s: 0, pick: [], done: null };
  const st = L.steps[lesson.s], q = st.quiz, done = doneLessons();
  const lastStep = lesson.s === L.steps.length - 1;
  const quiz = q ? `<div class="quiz">${q.q ? `<p class="q">${esc(q.q)}</p>` : ''}
    <div class="${q.rows || q.choices ? 'rows' : 'opts'}">${q.choices ? q.choices.map((t, n) => `<button type="button" class="row-opt words ${mark(n, q)}" data-act="quiz" data-n="${n}">${esc(t)}</button>`).join('') : q.rows
      ? q.rows.map((r, n) => `<button type="button" class="row-opt ${mark(n, q)}" data-act="quiz" data-n="${n}" aria-label="${esc(r.map(kindName).join(', '))}">${r.map(k => tile(k)).join('')}</button>`).join('')
      : q.tiles.map((k, n) => tile(k, { act: 'quiz', data: { n }, cls: mark(n, q), pressed: lesson.pick.includes(n) })).join('')}</div>
    <p class="fb ${lesson.done === true ? 'good' : lesson.done === false ? 'bad' : ''}" role="status">${lesson.done === true ? esc(q.yes) : lesson.done === false ? esc(q.no) : ''}</p></div>` : '';
  return `<div class="page learn"><nav class="top"><a class="btn ghosty" href="#">Home</a><span>Lesson ${i + 1} of ${LESSONS.length}</span></nav>
    <ol class="chapters">${LESSONS.map((x, n) => `<li><a href="#learn/${n}" class="${n === i ? 'on' : ''}${done.includes(x.id) ? ' done' : ''}"${n === i ? ' aria-current="step"' : ''}>${esc(x.title)}</a></li>`).join('')}</ol>
    <article><p class="kicker">${esc(L.title)}, step ${lesson.s + 1} of ${L.steps.length}</p><h1>${esc(st.h)}</h1><p class="lead">${esc(st.p)}</p>
      ${st.card ? `<div class="hand line"><p class="rule">${L.where}</p><div class="hh"><b>${esc(st.card.name)}</b><span class="val">${st.card.concealed ? 'C' : 'X'} ${st.card.value}</span></div>${pattern(st.card)}</div>${st.have ? '<p class="q yours">Your tiles</p>' : ''}` : ''}
      ${st.list ? `<dl class="secs">${st.list.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>` : ''}${st.lines ? st.lines.map(h => `<div class="hand line"><div class="hh"><b>${esc(h.name)}</b><span class="val">X ${h.value}</span></div>${pattern(h)}<p class="rule">${rule(h)}. ${h.ways} ways to make it.</p></div>`).join('') : ''}
      ${st.pattern ? `<p class="bigpat">${pattern(st.pattern)}</p>` : ''}
      ${st.sets ? `<div class="slots big">${st.sets.map(s => `<span class="set">${s.map(k => tile(k)).join('')}</span>`).join('')}</div>` : ''}${quiz}
      <div class="nav"><button class="btn" data-act="back" ${i === 0 && lesson.s === 0 ? 'disabled' : ''}>Back</button>
      ${st.end ? '<button class="btn main" data-act="solo">Play your first hand</button>' : `<button class="btn main" data-act="next" ${q && lesson.done !== true ? 'disabled' : ''}>${lastStep ? 'Next lesson' : 'Next'}</button>`}</div>
    </article></div>`;
}
const mark = (n, q) => (lesson.done === true && q.ok.includes(n) ? 'right' : lesson.pick.includes(n) ? (lesson.done === false ? 'wrong' : 'up') : '');

/* ---------- looking up hands, laid out like the printed card ---------- */
const FINDS = [...'123456789'].map(n => [n, n, `number ${n}`]).concat([['F', 'Flower', 'flowers'], ['N', 'N', 'North'], ['E', 'E', 'East'], ['W', 'W', 'West'], ['S', 'S', 'South'], ['D', 'Dragon', 'any dragon'], ['0', 'Soap', 'soaps']]);
const look = { sec: '', want: new Set(), open: new Set(), key: '', card: null };
const compiled = new WeakMap();
const compiledCard = c => { if (c.variants) return c; if (!compiled.has(c)) compiled.set(c, compileCard(c)); return compiled.get(c); };
const uses = (v, w) => v.groups.some(({ k }) => (/[1-9]/.test(w) ? k < 27 && k % 9 + 1 === +w : w === 'D' ? k > 30 && k < 34 : k === { F: 34, N: 27, E: 28, W: 29, S: 30, 0: 33 }[w]));
function lookup(c, key, docked = false) {
  if (look.key !== key) Object.assign(look, { key, sec: '', want: new Set(), open: new Set() });
  look.card = compiledCard(c); look.docked = docked;
  return `<div id="lookup">${lookupBody()}</div>`;
}
function lookupBody() {
  const c = look.card, inGame = !!V?.game && tableRoute(), co = inGame && coach(), near = new Map(co ? co.top.map(m => [m.v.hand, m]) : []);
  const secs = [...new Set(c.hands.map(h => h.section))], want = [...look.want];
  const fits = new Set(want.length ? c.variants.filter(v => want.every(w => uses(v, w))).map(v => v.hand) : c.hands.map(h => h.id));
  const nth = {};
  const rows = c.hands.map(h => ({ h, n: nth[h.section] = (nth[h.section] || 0) + 1 })).filter(({ h }) => (!look.sec || look.sec === '*' || h.section === look.sec) && fits.has(h.id));
  if (look.sec === '*' && co) { const at = new Map(co.top.map((m, i) => [m.v.hand, i])); const best = rows.filter(r => at.has(r.h.id)).sort((a, b) => at.get(a.h.id) - at.get(b.h.id)).slice(0, 8); rows.splice(0, rows.length, ...best); }
  const closest = look.sec === '*' && co;
  const row = ({ h, n }) => {
    const open = look.open.has(h.id), alts = altsOf(h), m = near.get(h.id), named = !/, line \d+$/.test(h.name), guided = inGame && prefs.guide !== 'off';
    const more = open ? `<div class="more" id="more${h.id}">${alts.length > 2 ? `<p class="alts">${alts.map((_, i) => `<span>${pattern(h, i)}</span>`).join('')}</p>` : ''}
      ${guided && m ? `<p class="have">Your tiles</p>${slots(layout(c, m, V.game.hand, V.game.exposures[V.you]))}<button class="btn small" data-act="pin" data-h="${h.id}">${pin === h.id ? 'Stop aiming for this' : 'Aim for this hand'}</button>` : `<p class="have">For example</p>${example(h)}`}
      <p class="rule">${h.concealed ? 'Concealed: draw every tile yourself, except the last one.' : 'Exposed: you can call discards for its sets of three or more.'}</p></div>` : '';
    return `<li class="${open ? 'open' : ''}${pin === h.id && inGame ? ' aim' : ''}${guided && !m ? ' out' : ''}"><button type="button" class="ln" data-act="line" data-h="${h.id}" aria-expanded="${open}"><span class="no">${closest ? '' : n}</span><span class="body">${pattern(h)}<span class="nt">${named || closest ? `<b>${esc(h.name)}.</b> ` : ''}${h.note ? esc(h.note) : rule({ ...h, concealed: false })}</span></span><span class="pts"><i class="${h.concealed ? 'c' : 'x'}">${h.concealed ? 'C' : 'X'}</i> ${h.value}${guided ? `<small>${m ? `${14 - m.missing} of 14` : 'Out'}</small>` : ''}</span></button>${more}</li>`;
  };
  const filtered = look.sec || want.length;
  return `<div class="finder"><div class="chips" role="group" aria-label="Section">${[...(co && prefs.guide !== 'off' ? [['*', 'Closest']] : []), ['', 'All'], ...secs.map(x => [x, x])].map(([v, l]) => `<button type="button" data-act="sec" data-s="${esc(v)}" aria-pressed="${look.sec === v}">${esc(l)}</button>`).join('')}</div>
    ${look.docked ? `<details class="fold"${look.fold ? ' open' : ''}><summary>Find hands by tile${want.length ? `, ${want.length} chosen` : ''}</summary>` : '<p class="q">Find hands that use</p>'}<div class="finds" role="group" aria-label="Find hands that use">${FINDS.map(([v, l, name]) => `<button type="button" data-act="find" data-w="${v}" aria-label="${name}" aria-pressed="${look.want.has(v)}">${l}</button>`).join('')}</div>${look.docked ? '</details>' : ''}
    <p class="count${look.docked && !want.length ? ' quiet' : ''}" role="status">${rows.length} of ${c.hands.length} hands${filtered ? ' <button type="button" class="link" data-act="findclear">Show all</button>' : ''}</p></div>
    ${rows.length ? `<div class="sheetcard">${closest ? `<section><h2>Closest to your tiles</h2><ol>${rows.map(row).join('')}</ol></section>` : secs.filter(x => rows.some(r => r.h.section === x)).map(x => `<section><h2>${esc(x)}</h2><ol>${rows.filter(r => r.h.section === x).map(row).join('')}</ol></section>`).join('')}</div>` : '<p class="none">No hand uses all of those together. Try removing one.</p>'}
    <details class="key"><summary>How to read the card</summary>${LEGEND.replace(' The tiles show one example.', ' X means exposed, so you can call discards for its sets.')}</details>`;
}
const relook = focus => { const el = $('#lookup'); if (!el) return; const x = el.querySelector('.chips')?.scrollLeft; el.innerHTML = lookupBody(); el.querySelector('.chips').scrollLeft = x; [...el.querySelectorAll('[data-act]')].find(b => JSON.stringify(b.dataset) === focus)?.focus({ preventScroll: true }); };
const LEGEND = `<p class="legend">Sets in the same color share a suit. <span class="pat"><span class="sa">222</span> <span class="sa">444</span></span> is one suit, <span class="pat"><span class="sa">222</span> <span class="sb">444</span></span> is two. F is a flower, D a dragon, 0 the soap, and C means concealed. The tiles show one example.</p>`;

/* ---------- cards by year: added by whoever runs the server ---------- */
const season = () => seasonOf();
const loadCards = async () => { try { const r = await fetch('/api/cards'); if (r.ok) cards = await r.json(); } catch { /* offline: the practice card still works */ } cards ||= []; const y = playable().find(c => c.year); try { LESSONS = buildLessons(y || DEFAULT_CARD, DEFAULT_CARD); } catch (e) { console.error(e); } };
const playable = () => (cards || []).filter(c => c.hands.length).sort((x, y) => (y.year || 0) - (x.year || 0));
// Until she picks one, games use the newest yearly card, the same one the lessons teach.
const chosenCard = () => { const id = store.get('card'); return id === 'practice' || playable().some(c => c.id === id) ? id : playable().find(c => c.year)?.id || 'practice'; };
const cardSelect = (where, list, value) => `<select data-card="${where}" aria-label="Card of hands"><option value="practice">Practice card</option>${list.map(c => `<option value="${c.id}"${c.id === value ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`;
function shelf() {
  const now = season(), list = [...(cards || [])].sort((x, y) => (y.year || 0) - (x.year || 0));
  if (!list.some(c => c.year === now)) list.unshift({ id: 'y' + now, year: now, name: `${now} card`, hands: [] });
  return list;
}
// When a newer card arrives, offer it once.
function cardNote() {
  const c = playable()[0];
  if (!c?.year || chosenCard() === c.id || store.get('noteOff') === c.id) return '';
  return `<div class="note"><p><b>The ${c.year} card is here.</b> Play with it now, or stay with the ${chosenCard() === 'practice' ? 'practice card' : esc(playable().find(x => x.id === chosenCard()).name)}.</p><div class="btns"><button class="btn small" data-act="usecard" data-c="${c.id}">Use the ${c.year} card</button><a class="btn small" href="#card/${c.id}">See it</a><button class="btn small ghosty" data-act="noteoff" data-c="${c.id}">Not now</button></div></div>`;
}
function cardPage() {
  const list = shelf(), id = route()[1] || (list.find(c => c.hands.length) || { id: 'practice' }).id, c = list.find(x => x.id === id), on = c ? c.id : 'practice';
  const top = `<nav class="top"><a class="btn ghosty" href="#">Home</a></nav><nav class="chapters" aria-label="Cards">${[...list.map(x => [x.id, x.name]), ['practice', 'Practice card']].map(([i, n]) => `<a href="#card/${i}" class="${i === on ? 'on' : ''}"${i === on ? ' aria-current="page"' : ''}>${esc(n)}</a>`).join('')}</nav>`;
  const play = `<div class="btns tools"><button class="btn main" data-act="playcard" data-c="${on}">Play with this card</button></div>`;
  if (!c) return `<div class="page cardpage">${top}<h1>Practice card</h1><p class="lead">These hands were made for this game. They work like the hands on a yearly card, so they're good for learning.</p>${play}${lookup(practice, 'practice')}</div>`;
  if (!c.hands.length) return `<div class="page cardpage">${top}<h1>${esc(c.name)}</h1><p class="lead">This card hasn't been added yet. The person who runs this game can add it to the server. Until then, you can play with the practice card.</p></div>`;
  return `<div class="page cardpage">${top}<h1>${esc(c.name)}</h1>${play}${lookup(c, c.id)}</div>`;
}

function tableOpts() {
  const o = V.opts, h = V.host ? '' : ' inert';
  return `<div class="set-list"${h}><div><b>Speed</b>${seg('o-pace', o.pace, [['relaxed', 'Relaxed'], ['normal', 'Normal'], ['quick', 'Quick']])}</div>
    <div><b>Computer players</b>${seg('o-level', o.level, [['gentle', 'Gentle'], ['steady', 'Tougher']])}</div>
    <div><b>Charleston</b>${seg('o-charleston', o.charleston, [['true', 'Pass tiles'], ['false', 'Skip it']])}</div>
    ${V.cards.length ? `<div><b>Card of hands</b>${cardSelect('table', V.cards, o.card)}</div>` : ''}</div>${V.host ? '' : '<p class="rule">Only the host can change these.</p>'}`;
}
function lobby() {
  const pos = i => (i === V.you ? 'You' : ['', 'To your right', 'Across from you', 'To your left'][(i - V.you + 4) % 4]);
  return `<div class="page lobby"><nav class="top"><a class="btn ghosty" href="#">Home</a></nav>
    <h1>Your table</h1><div class="code"><span aria-label="Table code">${V.code}</span><button class="btn" data-act="share">Send the invitation</button></div>
    <ul class="seats">${V.seats.map((s, i) => `<li class="seat${(i - V.you + 4) % 4}"><b>${esc(s.name)}</b><span>${pos(i)}${s.bot ? ', computer' : s.here ? '' : ', away'}</span></li>`).join('')}</ul>
    <p class="rule">Friends take a computer player's seat when they join, even after you've started.</p>
    ${tableOpts()}<button class="btn main wide" data-act="start">Deal the tiles</button></div>`;
}

// Her own arrangement: kept for the hand being played, and cleared by either sort button.
let order = store.get('order');
const orderKey = () => V.code + V.hand;
const mineOrder = () => (order?.key === orderKey() ? order.ids : null);
function sortHand(g, c) {
  const last = g.drew && g.phase === 'turn' && g.turn === V.you ? g.lastDrawn : null;
  const rank = id => { const k = kindOf(id); return k === JOKER ? -2 : k === 34 ? -1 : k; };
  let ids = g.hand.filter(id => id !== last).sort((a, b) => rank(a) - rank(b) || a - b);
  if (prefs.sort === 'hand' && c.goal) {
    const flat = layout(card, c.goal, ids, g.exposures[V.you]).flatMap(x => x.slots).filter(s => s.id != null && !s.exposed).map(s => s.id);
    ids = [...flat, ...ids.filter(id => !flat.includes(id))];
  }
  const own = mineOrder();
  if (own) { const placed = own.filter(id => g.hand.includes(id)); return { ids: [...placed, ...ids.filter(id => !placed.includes(id))], last: placed.includes(last) ? null : last }; }
  return { ids, last };
}
const rackIds = () => [...app.querySelectorAll('.rack .t')].map(e => +e.dataset.id);
function moveTile(id, to) {
  const ids = rackIds(), from = ids.indexOf(id); if (from < 0) return;
  ids.splice(from, 1); ids.splice(Math.max(0, Math.min(ids.length, to > from ? to - 1 : to)), 0, id);
  order = { key: orderKey(), ids }; store.set('order', order);
}
let drag = null, held = false, eatClick = false;
document.addEventListener('pointerdown', e => {
  const el = e.target.closest('.table .rack .t'); if (!el || e.button > 0 || drag) return;
  drag = { el, id: +el.dataset.id, x: e.clientX, y: e.clientY, pid: e.pointerId, on: false }; eatClick = false;
});
document.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.pid) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.on) {
    if (Math.hypot(dx, dy) < 8) return;
    if (!drag.el.isConnected) { const el = app.querySelector(`.rack .t[data-id="${drag.id}"]`); if (!el) { drag = null; return; } drag.el = el; }
    drag.on = true; drag.el.classList.add('dragging'); try { drag.el.setPointerCapture(e.pointerId); } catch { /* already gone */ }
    drag.spots = [...app.querySelectorAll('.rack .t')].map((el, i) => { const b = el.getBoundingClientRect(); return { el, i, x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
  }
  drag.el.style.transform = `translate(${dx}px,${dy}px) scale(1.06)`;
  const near = drag.spots.reduce((a, b) => (Math.hypot(b.x - e.clientX, (b.y - e.clientY) * 1.6) < Math.hypot(a.x - e.clientX, (a.y - e.clientY) * 1.6) ? b : a));
  const after = e.clientX > near.x;
  drag.spots.forEach(s => s.el.classList.remove('gap-l', 'gap-r'));
  drag.to = near.el === drag.el ? null : near.i + (after ? 1 : 0);
  if (drag.to != null) near.el.classList.add(after ? 'gap-r' : 'gap-l');
});
function endDrag(e, drop) {
  if (!drag || e.pointerId !== drag.pid) return;
  const d = drag; drag = null; if (!d.on) return;
  eatClick = true; setTimeout(() => { eatClick = false; }, 60);
  if (drop && d.to != null && V?.game?.hand.includes(d.id)) { moveTile(d.id, d.to); click('tile'); }
  render(); if (held) { held = false; maybeTip(); }
}
document.addEventListener('pointerup', e => endDrag(e, true));
document.addEventListener('pointercancel', e => endDrag(e, false));
document.addEventListener('click', e => { if (eatClick) { eatClick = false; e.stopPropagation(); e.preventDefault(); } }, true);
document.addEventListener('keydown', e => {
  const el = e.target.closest?.('.table .rack .t'); if (!el || !e.shiftKey || !/^Arrow(Left|Right)$/.test(e.key)) return;
  e.preventDefault(); const id = +el.dataset.id, at = rackIds().indexOf(id);
  moveTile(id, e.key === 'ArrowLeft' ? at - 1 : at + 2); render();
});

function goalCard(m, c, full) {
  const h = card.hands[m.v.hand], on = pin === m.v.hand;
  return `<div class="goal${on ? ' on' : ''}"><div class="hh"><b>${esc(h.name)}</b><span class="val">${14 - m.missing} of 14${full ? '' : '<span class="pick">Choose</span>'}</span></div>${pattern(h, m.v.alt)}${full ? `<p class="rule">${rule(h)}, ${h.value} points</p>` : ''}
    ${slots(layout(card, m, V.game.hand, V.game.exposures[V.you]))}${full ? `<button class="btn small" data-act="pin" data-h="${m.v.hand}">${on ? 'Stop aiming for this' : 'Aim for this hand'}</button>` : ''}</div>`;
}
const goals = c => `<h2>${c.pinned ? 'Your chosen hand' : 'Hands you\'re closest to'}</h2>${c.pinned ? goalCard(c.goal, c, true) + '<h2>Other hands within reach</h2>' : ''}${c.top.filter(m => !(c.pinned && m.v.hand === pin)).slice(0, c.pinned ? 2 : 3).map(m => goalCard(m, c, true)).join('') || '<p class="rule">No hand on the card fits your face-up sets any more. Play safe and try to stop the others.</p>'}<button class="btn wide" data-act="fullcard">See the whole card</button>`;

function guide(g, c) {
  const n = i => esc(V.seats[i].name), you = V.you, on = guiding();
  const askBtn = prefs.guide !== 'full' && !asked ? '<button class="btn small" data-act="ask">Give me a hint</button>' : '';
  const out = (title, text, btns = '') => `<div class="say"><p class="st">${title}</p>${text ? `<p>${text}</p>` : ''}</div><div class="btns">${btns}</div>`;
  if (g.phase === 'charleston' || g.phase === 'courtesy') {
    const dir = ['right', 'across', 'left', 'left', 'across', 'right'][g.step], court = g.phase === 'courtesy';
    const to = court ? (you + 2) % 4 : (you + { right: 1, across: 2, left: 3 }[dir]) % 4;
    if (g.passed[you]) return out('Tiles chosen', `Waiting for ${V.seats.filter((_, i) => !g.passed[i]).map(s => esc(s.name)).join(' and ')}.`);
    const blind = !court && (g.step === 2 || g.step === 5), ok = court || blind || sel.length === 3;
    const title = court ? `Trade with ${n(to)}, across from you` : `Pass 3 tiles ${dir === 'across' ? 'across' : 'to the ' + dir}, to ${n(to)}`;
    const names = [...c.pass].map(id => kindName(kindOf(id))).join(', ');
    const text = (court ? `Choose up to three tiles, or none. ${g.stoppedBy != null && g.stoppedBy !== you ? n(g.stoppedBy) + ' stopped the second round. ' : ''}` : blind ? 'You can pick fewer than three. The rest go on from the tiles coming to you, unseen. ' : '') + (on ? `Least useful to you: ${names}.` : sel.length ? '' : "Choose tiles that don't fit your best hands.");
    const lbl = court ? (sel.length ? `Offer ${sel.length}` : 'Keep them all') : sel.length === 3 || !blind ? 'Pass 3 tiles' : sel.length ? `Pass ${sel.length} and ${3 - sel.length} unseen` : 'Pass 3 unseen';
    return out(title, text, `<button class="btn main" data-act="pass" ${ok ? '' : 'disabled'}>${lbl}</button>${on ? '<button class="btn" data-act="pickpass">Pick those</button>' : askBtn}`);
  }
  if (g.phase === 'vote') return g.votes[you] ? out('Waiting for the others', 'Everyone has to agree to go again.') : out('Pass tiles again?', on ? (c.top[0]?.missing <= 5 ? 'Your hand is already in good shape, so stopping is reasonable.' : 'You could still use better tiles, so going again makes sense.') : 'The second round goes left, across, right.', `<button class="btn main" data-act="vote" data-y="1">Go again</button><button class="btn" data-act="vote" data-y="0">Stop here</button>${askBtn}`);
  if (g.phase === 'turn' && g.turn === you) {
    if (c.win) return out('You have mahjong!', `${esc(card.hands[c.win.v.hand].name)} is complete.`, `<button class="btn main shine" data-act="mahjong">Mahjong!</button>`);
    const s = g.swaps[0];
    const swapBtn = s ? `<button class="btn" data-act="swap" data-seat="${s.seat}" data-index="${s.index}">Swap ${kindName(s.k)} for a joker</button>` : '';
    const resizeBtns = (g.resizes || []).map(n => `<button class="btn small" data-act="resize" data-n="${n}">Make it a ${GROUP_NAMES[n]}</button>`).join('');
    const lead = g.drew && g.lastDrawn != null ? `You ${kindOf(g.lastDrawn) === JOKER ? 'got a joker' : 'drew ' + kindName(kindOf(g.lastDrawn))}. Discard one tile` : !g.discards.length && !g.exposures.flat().length ? 'You start. Discard one tile' : 'Now discard one tile';
    const text = on && s ? `You can trade your ${kindName(s.k)} for a joker on the table first.` : on && c.discard != null ? `Try ${kindName(kindOf(c.discard))}. ${esc(c.why)}` : 'Tap a tile, then discard it.';
    return out(lead, text, `${sel.length ? `<button class="btn main" data-act="discard">Discard ${kindName(kindOf(sel[0]))}</button>` : on && c.discard != null && !s ? `<button class="btn" data-act="takehint">Choose ${kindName(kindOf(c.discard))}</button>` : ''}${swapBtn}${resizeBtns}${askBtn}`);
  }
  if (g.phase === 'call') {
    const k = kindOf(g.call.id), who = g.call.by === you ? 'You' : n(g.call.by);
    if (g.call.options.length) {
      const win = g.call.options.some(o => o.type === 'mahjong'), adv = c.call;
      return out(win ? `${kindName(k)} completes your hand!` : `${who} discarded ${kindName(k)}. Do you want it?`, win ? 'Call it to win.' : on ? (adv.n ? `Yes, call it for a ${GROUP_NAMES[adv.n]}. ${esc(adv.why)}` : `I'd skip it. ${esc(adv.why)}`) : 'If you call it, the set goes face up.',
        `${win ? '<button class="btn main shine" data-act="call" data-c="mahjong">Mahjong!</button>' : ''}${g.call.options.filter(o => o.type === 'expose').map(o => `<button class="btn ${on && !win && adv.n === o.n ? 'main' : ''}" data-act="call" data-c="expose" data-n="${o.n}">Call for a ${GROUP_NAMES[o.n]}</button>`).join('')}<button class="btn ${on && !win && !adv.n ? 'main' : ''}" data-act="call" data-c="pass">Skip</button>${win ? '' : askBtn}`);
    }
    const w = V.seats.filter((s, i) => g.call.waiting[i] && !s.bot), held = g.call.by === you ? 0 : g.hand.filter(id => kindOf(id) === k).length;
    if (held && k !== JOKER && !w.length && prefs.guide !== 'off') {
      if (held >= 2) return out(`${who} discarded ${kindName(k)}`, `You hold ${held}, but no line on the card uses that set${g.exposures[you].length ? ' with the sets you have face up' : ''}, so you can't call it.`);
      if (!g.hand.some(id => kindOf(id) === JOKER)) return out(`${who} discarded ${kindName(k)}`, "It would only make a pair, and you can't call for a pair unless it wins you the hand.");
    }
    return out(`${who} discarded ${kindName(k)}`, w.length ? `Waiting for ${w.map(s => esc(s.name)).join(' and ')} to decide.` : k === JOKER ? "A discarded joker can't be called." : 'Nobody has called it yet.');
  }
  const l = g.log.filter(x => x.seat != null).at(-1);
  if (g.phase === 'turn') return out(`${n(g.turn)}'s turn`, l && l.seat !== you && !/discards/.test(l.text) ? `${n(l.seat)} ${esc(l.text)}.` : 'Plan your next discard while you wait.');
  return out(g.result.type === 'win' ? (g.result.seat === you ? 'You won this hand' : `${n(g.result.seat)} won this hand`) : 'The tiles ran out', '', '<button class="btn main" data-act="start">Deal the next hand</button><button class="btn" data-act="result">See the result</button>');
}

function game() {
  const g = V.game, c = coach(), you = V.you, on = guiding();
  const passing = (g.phase === 'charleston' || g.phase === 'courtesy') && !g.passed[you], mine = g.phase === 'turn' && g.turn === you;
  const { ids, last } = sortHand(g, c), pg = prev?.game;
  const hintIds = on ? (passing ? c.pass : mine && !c.win && c.discard != null && !sel.length ? [c.discard] : []) : [];
  const fresh = id => (anim && pg && !pg.hand.includes(id) ? 'fresh' : '');
  const recv = g.phase !== 'turn' && g.phase !== 'call' ? g.received : [];
  const handTile = id => tile(kindOf(id), { act: 'tile', data: { id }, pressed: sel.includes(id), label: hintIds.includes(id) ? `${kindName(kindOf(id))}, suggested to ${passing ? 'pass' : 'discard'}` : undefined, cls: [sel.includes(id) ? 'up' : '', hintIds.includes(id) ? (passing ? 'hint tag-pass' : 'hint tag-discard') : '', fresh(id), recv.includes(id) ? 'recv' : ''].join(' ') });
  const opp = o => { const i = (you + o) % 4, s = V.seats[i]; const active = (g.phase === 'turn' && g.turn === i) || (g.phase === 'call' && g.call.by === i);
    return `<section class="opp seat${o}${active ? ' active' : ''}"><div class="who"><b>${esc(s.name)}</b><span>${s.here ? `${g.counts[i]} tiles` : 'Away'}</span></div><div class="exps">${g.exposures[i].map((e, x) => exposure(e, i, x, g.swaps)).join('')}</div></section>`; };
  const lastD = g.discards.at(-1), latest = lastD ? lastD.id : null;
  const disc = g.discards.filter(d => d.id !== latest), isNew = anim && latest != null && pg && pg.discards.length < g.discards.length;
  return `<div class="table${cardView ? ' withcard' : ''}"><header class="bar"><button class="btn ghosty" data-act="menu">Menu</button><span class="wall"><b>${g.wall}</b> tiles left</span><button class="btn ghosty" data-act="fullcard" aria-pressed="${cardView}">${cardView ? '<span class="nar">Table</span><span class="wid">Best hands</span>' : 'Card'}</button></header>
    <div class="opps">${opp(3)}${opp(2)}${opp(1)}</div>
    <section class="mid" aria-label="Discards"><div class="now${latest == null ? ' none' : ''}">${latest != null ? tile(kindOf(latest), { cls: 'big' + (isNew ? ' drop' : '') }) + `<span>${lastD.seat === you ? 'You' : esc(V.seats[lastD.seat].name)}</span>` : ''}</div>
      <div class="pile">${disc.length ? disc.map(d => tile(kindOf(d.id))).join('') : `<p>${latest != null ? '' : g.phase === 'turn' ? 'Discards land here.' : 'Trade tiles before play starts.'}</p>`}</div></section>
    <aside class="side">${prefs.guide === 'off' ? '<p class="rule">The guide is off. Turn it on in the menu.</p><button class="btn wide" data-act="fullcard">See the whole card</button>' : goals(c)}</aside>
    ${cardView ? `<section class="dock" aria-label="${esc(card.name || 'Practice card')}">${lookup(card, 'game' + (V.cardDef?.id || 'practice'), true)}</section>` : ''}
    <div class="me"><section class="guide" aria-live="polite">${guide(g, c)}</section>
      ${prefs.guide !== 'off' && c.goal ? `<button class="strip" data-act="goals" aria-label="${c.pinned ? 'Your chosen hand' : 'Your closest hand'}: ${esc(card.hands[c.goal.v.hand].name)}. Choose a hand">${goalCard(c.goal, c, false)}</button>` : ''}
      ${g.exposures[you].length ? `<div class="mine">${g.exposures[you].map((e, x) => exposure(e, you, x, g.swaps)).join('')}</div>` : ''}
      <div class="rack n${ids.length + (last != null ? 1 : 0)}"><div class="tiles" style="--n:${ids.length + (last != null ? 1 : 0)};--h:${(n => (n <= 8 ? n : Math.ceil(n / 2)))(ids.length + (last != null ? 1 : 0))}">${ids.map(handTile).join('')}${last != null ? handTile(last).replace('class="t ', 'class="t drawn ') : ''}</div>
      <div class="lip"><span>${esc(V.seats[you].name)}${V.seats[you].score ? `, ${V.seats[you].score} points` : ''}</span><span class="sorts">Sort by <button class="link" data-act="sort" data-by="suit" aria-pressed="${!mineOrder() && prefs.sort === 'suit'}">suit</button><button class="link" data-act="sort" data-by="hand" aria-pressed="${!mineOrder() && prefs.sort === 'hand'}">best hand</button></span></div></div></div></div>`;
}

function resultHtml() {
  const g = V.game, r = g.result, you = V.you;
  const near = i => { const m = evaluateAll(card, countKinds(g.reveal[i]), g.exposures[i])[0]; return m ? { m, h: card.hands[m.v.hand] } : null; };
  let html;
  if (r.type === 'win') {
    const v = card.variants[r.variant], h = card.hands[r.hand], who = r.seat === you ? 'You win!' : `${esc(V.seats[r.seat].name)} wins`;
    html = `<h2 class="win">${who}</h2><p><b>${esc(h.name)}</b>, ${h.value} points${r.jokerless ? ', doubled for no jokers' : ''}. ${r.discarder == null ? 'The last tile was drawn from the wall, so everyone pays double.' : `${r.discarder === you ? 'You' : esc(V.seats[r.discarder].name)} threw the winning tile and ${r.discarder === you ? 'pay' : 'pays'} double.`}</p>${slots(layout(card, { v }, g.reveal[r.seat], g.exposures[r.seat]))}`;
  } else html = '<h2 class="win">The tiles ran out</h2><p>Nobody finished a hand, so no points change.</p>';
  if (r.seat !== you) { const x = near(you); if (x) html += `<p>You were closest to <b>${esc(x.h.name)}</b>, with ${14 - x.m.missing} of 14 tiles.</p>${slots(layout(card, x.m, g.reveal[you], g.exposures[you]))}`; }
  html += `<table class="score"><thead><tr><th>Player</th><th>This hand</th><th>Total</th></tr></thead><tbody>${V.seats.map((s, i) => `<tr class="${i === r.seat ? 'w' : ''}"><td>${i === you ? 'You' : esc(s.name)}</td><td>${r.delta ? (r.delta[i] > 0 ? '+' : '') + r.delta[i] : 0}</td><td>${s.score}</td></tr>`).join('')}</tbody></table>`;
  return html + '<div class="btns"><button class="btn main" data-act="start">Deal the next hand</button><button class="btn" data-act="look">Look at the table</button></div>';
}

/* ---------- sheets, tips, toasts ---------- */
let live = null;
function sheet(html, { lock = false, wide = false, refresh = null } = {}) {
  const el = $('#sheet'); live = refresh;
  if (refresh) el.dataset.live = '1'; else delete el.dataset.live;
  if (!el.classList.contains('open')) sheet.back = document.activeElement?.dataset?.act;
  el.className = 'open' + (wide ? ' wide' : ''); el.dataset.lock = lock ? '1' : '';
  const [, title, rest] = /^(<h2[^>]*>.*?<\/h2>)?([^]*)$/.exec(html);
  el.innerHTML = `<div class="veil" data-act="${lock ? '' : 'close'}"></div><div class="box" role="dialog" aria-modal="true" tabindex="-1"><div class="head">${title || '<span></span>'}${lock ? '' : '<button class="btn ghosty x" data-act="close">Close</button>'}</div><div class="in">${rest}</div></div>`;
  app.inert = true; (el.querySelector('[autofocus]') || el.querySelector('.box')).focus();
}
function refreshSheet() {
  const i = $('#sheet .in'), b = $('#sheet .box'); if (!live || !i) return;
  const html = live(); if (!html) return closeSheet();
  if (i.contains(document.activeElement) && document.activeElement.matches('input')) return;
  const y = b.scrollTop, f = i.contains(document.activeElement) ? JSON.stringify(document.activeElement.dataset) : null;
  i.innerHTML = html.replace(/^<h2[^>]*>.*?<\/h2>/, ''); b.scrollTop = y;
  if (f) [...i.querySelectorAll('[data-act]')].find(e => JSON.stringify(e.dataset) === f)?.focus({ preventScroll: true });
}
function closeSheet() { const el = $('#sheet'); if (!el.classList.contains('open')) return; el.className = ''; el.innerHTML = ''; live = null; delete el.dataset.live; app.inert = false; if (sheet.back) document.querySelector(`#app [data-act="${sheet.back}"]`)?.focus(); }
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').dataset.lock) { closeSheet(); maybeTip(); } });
let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 4200); }

const TIPS = {
  charleston: ['First, trade some tiles', 'This is the Charleston. You pass three tiles you don\'t need to the right, then across, then to the left, and get three back each time. The guide puts a "Pass" tag on the three it finds least useful, but the choice is yours. You can drag your tiles to arrange them any way you like.'],
  courtesy: ['One last trade', 'You and the player across from you can swap up to three more tiles. If you pick different amounts, the smaller number is used.'],
  turn: ['Your turn', 'You have 14 tiles now, so one has to go. Tap a tile to lift it, then press Discard. The guide puts a "Discard" tag on the one it would let go.'],
  call: ['You can take this tile', 'You already hold the rest of a set. Calling puts that set face up on the table, so it\'s fine to skip and wait. You can change its size until you discard. Nobody is timing you.'],
  swap: ['There\'s a joker up for grabs', 'A face-up set on the table has a joker in it, and you hold the real tile. Swap them before you discard. Jokers are almost always worth taking.'],
};
function maybeTip() {
  if (!V?.game || $('#sheet').classList.contains('open')) return;
  const g = V.game, me = V.you;
  if (g.phase === 'over') { if (!showTable && prev) { showTable = true; setTimeout(() => { if (V?.game?.phase === 'over') sheet(resultHtml(), { wide: true, refresh: () => (V?.game?.phase === 'over' ? resultHtml() : '') }); }, prev.game?.phase === 'over' ? 0 : 900); } return; }
  if (prefs.guide !== 'full') return;
  const seen = store.get('tips', []);
  const key = g.phase === 'charleston' && !g.passed[me] ? 'charleston' : g.phase === 'courtesy' ? 'courtesy' : g.phase === 'turn' && g.turn === me ? (g.swaps.length ? 'swap' : 'turn') : g.phase === 'call' && g.call.options.length ? 'call' : null;
  if (!key || seen.includes(key)) return;
  store.set('tips', [...seen, key]);
  sheet(`<h2>${TIPS[key][0]}</h2><p>${TIPS[key][1]}</p><button class="btn main" data-act="close" autofocus>Got it</button>`);
}
const markingsHtml = () => {
  const row = (t, name, text) => `<li><span class="rack">${t}</span><div><b>${name}</b><p>${text}</p></div></li>`;
  return `<h2>What the markings mean</h2><ul class="marks">
    ${row(tile(25, { cls: 'hint tag-pass' }), 'Pass tag', 'One of the three tiles the guide suggests passing. You can pass any others instead, except jokers.')}
    ${row(tile(25, { cls: 'hint tag-discard' }), 'Discard tag', 'The tile the guide would let go on your turn.')}
    ${row(tile(22, { cls: 'up' }), 'Lifted, with a dark outline', 'A tile you have picked. Tap it again to put it back.')}
    ${row(tile(10, { cls: 'recv' }), 'Yellow tile', 'You just received it in a pass.')}
    ${row(tile(23, { cls: 'ghost' }), 'Faded tile', 'You still need this one for the hand shown.')}
    ${row(`<span class="set exp can">${tile(6)}${tile(6)}${tile(35)}</span>`, 'Red outline around a face-up set', 'You can swap your real tile for its joker on your turn. Tap the joker, or use the button.')}
  </ul><button class="btn main" data-act="close">Got it</button>`;
};
const settingsHtml = () => `<h2>${V ? 'Menu' : 'Settings'}</h2><div class="set-list">
  <div><b>Guide</b>${seg('p-guide', prefs.guide, [['full', 'Always on'], ['ask', 'When I ask'], ['off', 'Off']])}</div>
  <div><b>Names on tiles</b>${seg('p-labels', prefs.labels, [['true', 'Show'], ['false', 'Hide']])}</div>
  <div><b>Sound</b>${seg('p-sound', prefs.sound, [['true', 'On'], ['false', 'Off']])}</div>
  ${V ? `<div><b>Offer me a call when</b>${seg('calls', V.calls, [['match', 'I hold the tile'], ['every', 'Any legal call'], ['helpful', 'It helps me']])}</div>` : ''}</div>
  ${V ? `<button class="btn" data-act="markings">What the markings mean</button><h3>This table</h3>${tableOpts()}<p class="rule">Changes to the Charleston or the card start with the next hand.</p><div class="btns"><button class="btn" data-act="share">Invite someone</button><a class="btn" href="#">Home, keep this game</a><button class="btn danger" data-act="leave">Leave the table</button></div>` : `<label class="field">Your name<input data-name value="${esc(store.get('name', ''))}" maxlength="18"></label><div class="btns"><button class="btn" data-act="resettips">Show the first-time tips again</button><button class="btn" data-act="markings">What the markings mean</button></div>`}`;

/* ---------- render and events ---------- */
function render() {
  const f = document.activeElement?.closest?.('#app [data-act]'), key = f && JSON.stringify(f.dataset);
  const boxes = ['.side', '.pile', '.dock', '.dock .chips'], scroll = boxes.map(q => { const e = app.querySelector(q); return e && [e.scrollTop, e.scrollLeft]; });
  const [p] = route();
  document.body.classList.toggle('playing', p === 't' && !!V?.game);
  app.innerHTML = p === 'learn' ? learn() : p === 'card' ? cardPage() : p === 't' ? (V ? (V.game ? game() : lobby()) : '<div class="page"><p>Finding your table.</p></div>') : home();
  boxes.forEach((q, i) => { const e = scroll[i] && app.querySelector(q); if (e) [e.scrollTop, e.scrollLeft] = scroll[i]; });
  const pile = app.querySelector('.pile'); if (pile && prev && V?.game && prev.game?.discards.length !== V.game.discards.length) pile.scrollTop = 1e6;
  if (key) [...app.querySelectorAll('[data-act]')].find(e => JSON.stringify(e.dataset) === key)?.focus({ preventScroll: true });
}
const named = fn => (store.get('name') ? fn() : nameSheet(fn));
const act = m => say(m);
const begin = (id, start) => { V = null; creating = true; say({ type: 'create', name: store.get('name'), start, opts: { card: id } }); };
// Every new game starts by choosing its card.
async function pickCard(verb, then) {
  await loadCards();
  const last = store.get('card');
  const opt = (id, name, about, off) => `<button type="button" class="cardopt" data-act="choose" data-c="${id}"${off ? ' disabled' : ''}><b>${esc(name)}</b><span>${about}</span></button>`;
  sheet(`<h2>Which card are you playing with?</h2><div class="cardopts">${shelf().map(c => opt(c.id, c.name, c.hands.length ? `${c.hands.length} lines${last === c.id ? '. You used this last time' : ''}` : "Not on this server yet", !c.hands.length)).join('')}${opt('practice', 'Practice card', `${practice.hands.length} lines, made for learning${last === 'practice' ? '. You used this last time' : ''}`)}</div><p class="rule">${verb === 'Start the game' ? 'The game starts as soon as you choose.' : "Everyone at the table plays with the card you choose."}</p>`);
  pickCard.then = then;
}
const A = {
  meet(d) { homeTile = +d.i; click('tile'); render(); },
  solo() { named(() => pickCard('Start the game', id => begin(id, true))); },
  host() { named(() => pickCard('Set up the table', id => begin(id, false))); },
  choose(d) { const then = pickCard.then; store.set('card', d.c); closeSheet(); then?.(d.c); },
  settings() { sheet(settingsHtml(), { refresh: settingsHtml }); }, menu() { A.settings(); },
  close() { closeSheet(); render(); maybeTip(); }, look() { closeSheet(); render(); },
  result() { sheet(resultHtml(), { wide: true }); },
  start() { closeSheet(); act({ type: 'start' }); },
  leave() { closeSheet(); say({ type: 'leave' }); store.set('table', null); V = null; go(''); },
  async share() {
    const url = `${location.origin}/#t/${V.code}`;
    try { if (navigator.share) await navigator.share({ title: 'Mahjong', text: `Come and play mahjong. The table code is ${V.code}.`, url }); else { await navigator.clipboard.writeText(url); toast('Link copied. Send it to a friend.'); } }
    catch (e) { if (e.name !== 'AbortError') toast(`Send your friends this code: ${V.code}`); }
  },
  tile(d) {
    const id = +d.id, g = V.game, passing = (g.phase === 'charleston' || g.phase === 'courtesy') && !g.passed[V.you];
    if (passing) {
      if (kindOf(id) === JOKER) return toast("Jokers can't be passed. Hold on to it.");
      if (sel.includes(id)) sel = sel.filter(x => x !== id); else if (sel.length < 3) sel.push(id); else return toast('Three is the most you can pass. Tap one to put it back.');
    } else sel = sel[0] === id ? [] : [id];
    click('tile'); render();
  },
  pass() { act({ type: 'pass', ids: sel }); }, pickpass() { sel = coach().pass.slice(); render(); },
  takehint() { sel = [coach().discard]; render(); },
  vote(d) { act({ type: 'vote', yes: d.y === '1' }); },
  discard() {
    const id = sel[0]; if (id == null) return;
    if (kindOf(id) === JOKER && askedDiscard !== id) { askedDiscard = id; return toast('That\'s a joker, the best tile in the game. Press Discard again if you mean it.'); }
    act({ type: 'discard', id });
  },
  mahjong() { act({ type: 'mahjong' }); }, call(d) { act({ type: 'answer', call: d.c, n: d.n ? +d.n : undefined }); },
  swap(d) { act({ type: 'swap', seat: +d.seat, index: +d.index }); },
  resize(d) { act({ type: 'resize', n: +d.n }); },
  ask() { asked = true; render(); },
  sort(d) { order = null; store.set('order', null); setPref('sort', d.by); },
  pin(d) { pin = pin === +d.h ? null : +d.h; closeSheet(); render(); },
  goals() { sheet(`<h2>Choose a hand</h2>${LEGEND.replace(' The tiles show one example.', ' Faded tiles are the ones you still need.')}<div class="side in-sheet">${goals(coach())}</div>`, { wide: true }); },
  fullcard() { cardView = $('#sheet').classList.contains('open') || !cardView; store.set('cardView', cardView); closeSheet(); render(); },
  line(d) { const h = +d.h; look.open.has(h) ? look.open.delete(h) : look.open.add(h); relook(JSON.stringify(d)); },
  sec(d) { look.sec = d.s; relook(JSON.stringify(d)); },
  find(d) { look.want.has(d.w) ? look.want.delete(d.w) : look.want.add(d.w); relook(JSON.stringify(d)); },
  findclear() { look.sec = ''; look.want.clear(); relook(JSON.stringify({ act: 'sec', s: '' })); },
  next() { const L = LESSONS[lesson.i]; if (lesson.s < L.steps.length - 1) { lesson = { i: lesson.i, s: lesson.s + 1, pick: [], done: null }; finishIfEnd(); render(); scrollTo(0, 0); } else { markLesson(lesson.i); go('learn/' + (lesson.i + 1)); } },
  back() { if (lesson.s > 0) { lesson = { i: lesson.i, s: lesson.s - 1, pick: [], done: null }; render(); } else go('learn/' + (lesson.i - 1)); },
  quiz(d) {
    const q = LESSONS[lesson.i].steps[lesson.s].quiz, n = +d.n, want = q.n || 1; if (lesson.done === true) return;
    if (lesson.done === false) { lesson.done = null; if (want === 1) lesson.pick = []; }
    lesson.pick = lesson.pick.includes(n) ? lesson.pick.filter(x => x !== n) : [...lesson.pick, n].slice(-want);
    if (lesson.pick.length === want) lesson.done = lesson.pick.every(x => q.ok.includes(x));
    click(lesson.done ? 'mine' : 'tile'); render();
  },
  markings() { sheet(markingsHtml()); },
  resettips() { store.set('tips', []); toast('The tips will show again in your next game.'); },
  noteoff(d) { store.set('noteOff', d.c); render(); },
  usecard(d) { store.set('card', d.c); toast(`${playable().find(c => c.id === d.c).name} chosen.`); render(); },
  playcard(d) { store.set('card', d.c); named(() => begin(d.c, true)); },
  calls(d) { act({ type: 'calls', mode: d.v }); },
};
const markLesson = i => store.set('lessons', [...new Set([...doneLessons(), LESSONS[i].id])]);
const finishIfEnd = () => { if (LESSONS[lesson.i].steps[lesson.s].end) markLesson(lesson.i); };
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b || !b.dataset.act) return;
  const a = b.dataset.act;
  if (a.startsWith('p-')) { const v = b.dataset.v; setPref(a.slice(2), v === 'true' ? true : v === 'false' ? false : v); return refreshSheet(); }
  if (a.startsWith('o-')) { const v = b.dataset.v; return act({ type: 'opts', opts: { [a.slice(2)]: v === 'true' ? true : v === 'false' ? false : v } }); }
  A[a]?.(b.dataset);
});
document.addEventListener('toggle', e => { if (e.target.matches?.('.dock .fold')) look.fold = e.target.open; }, true);
document.addEventListener('dblclick', e => { const b = e.target.closest('[data-act="tile"]'); if (b && V?.game?.phase === 'turn' && V.game.turn === V.you) { sel = [+b.dataset.id]; A.discard(); } });
document.addEventListener('input', e => {
  if (e.target.matches('[data-name]')) store.set('name', e.target.value.trim());
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.card) { store.set('card', el.value); if (el.dataset.card === 'table') { if (V.game) toast('The next hand will use that card.'); act({ type: 'opts', opts: { card: el.value } }); } else render(); }
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, k = f.dataset.form;
  if (k === 'name') { const n = f.elements.name.value.trim(); if (!n) return; store.set('name', n); const then = $('#sheet').then; closeSheet(); then?.(); }
  if (k === 'join') { const c = f.code.value.trim().toUpperCase(); if (c) go('t/' + c); }
  if (k === 'login') {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: f.password.value }) }).catch(() => null);
    if (r?.ok) return boot(); toast((await r?.json().catch(() => null))?.error || "Couldn't reach the server. Try again.");
  }
});

async function boot() {
  const s = await fetch('/api/session').then(r => r.json()).catch(() => ({ ok: true }));
  version = /^[\w.-]+$/.test(s.version || '') ? s.version : '';
  if (!s.ok) { app.innerHTML = '<div class="page login"><h1>Two Bam</h1><form data-form="login"><label>Password<input type="password" name="password" autocomplete="current-password" required autofocus></label><button class="btn main">Come in</button></form></div>'; return; }
  await loadCards(); render(); connect();
  if (tableRoute() && !store.get('name')) openTable(tableRoute());
}
installSprite($('#sprite')); applyPrefs(); boot();
