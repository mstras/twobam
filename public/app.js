import { installSprite, tile } from '/tiles.js';
import { LESSONS } from '/lessons.js';
import { parseCardText, cardToText, seasonOf } from '/shared/cardtext.js';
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
const pattern = h => {
  let gs; try { gs = parsePattern(h.pattern); } catch { return `<span class="pat">${esc(h.pattern)}</span>`; }
  const toks = {};
  for (const g of gs) (toks[g.token] ||= { s: '', suit: g.suit }).s += g.ch.repeat(g.n);
  return `<span class="pat">${Object.values(toks).map(t => `<span class="${t.suit ? 's' + t.suit : ''}">${t.s}</span>`).join(' ')}</span>`;
};
const rule = h => {
  const gs = parsePattern(h.pattern), suits = new Set(gs.map(g => g.suit).filter(Boolean)).size;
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
const example = h => { const c = compileCard({ hands: [h] }); const v = c.variants[Math.floor(c.variants.length / 2)]; return `<div class="slots">${v.groups.reduce((a, g, i) => { const src = c.hands[0].groups[i]; if (i && src.token === c.hands[0].groups[i - 1].token) a[a.length - 1] += tile(g.k).repeat(g.n); else a.push(tile(g.k).repeat(g.n)); return a; }, []).map(x => `<span class="set">${x}</span>`).join('')}</div>`; };
const exposure = (e, seat, i, swaps) => {
  const can = swaps?.some(x => x.seat === seat && x.index === i);
  return `<span class="set exp${can ? ' can' : ''}">${e.tiles.map(id => { const k = kindOf(id); return can && k === JOKER ? tile(k, { act: 'swap', data: { seat, index: i }, label: `Swap your ${kindName(e.k)} for this joker` }) : tile(k); }).join('')}</span>`;
};
const seg = (name, value, opts) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button type="button" data-act="${name}" data-v="${v}" aria-pressed="${String(v) === String(value)}">${l}</button>`).join('')}</div>`;

/* ---------- pages ---------- */
let homeTile = null, anim = false, creating = false;
const HOME = [1, 1, 11, 22, 34, 32, 35];
function home() {
  const done = store.get('lessons', []), last = store.get('table'), next = LESSONS.findIndex((_, i) => !done.includes(i));
  return `<div class="home">
    <header class="hero"><h1>Two Bam</h1><p>Learn American mahjong, then play it with friends.</p>
      <div class="rack show"><div class="tiles">${HOME.map((k, i) => tile(k, { act: 'meet', data: { k, i }, cls: homeTile === i ? 'up' : '' })).join('')}</div></div>
      <p class="meet">${homeTile != null ? esc(MEET[HOME[homeTile]]) : 'Tap a tile to see what it is.'}</p></header>
    <div class="home-main">
      ${seasonNote()}${last ? `<a class="btn main wide" href="#t/${last}">Go back to your game</a>` : ''}
      <div class="choice"><div><h2>Learn the basics</h2><p>${done.length === LESSONS.length ? 'All done. Look back over any lesson.' : `${LESSONS.length} short lessons with things to try. ${done.length ? `${done.length} finished.` : 'About ten minutes.'}`}</p></div><a class="btn ${last || done.length === LESSONS.length ? '' : 'main'}" href="#learn/${next < 0 ? 0 : next}">${done.length === LESSONS.length ? 'Review' : done.length ? 'Continue' : 'Start learning'}</a></div>
      <div class="choice"><div><h2>Practice game</h2><p>Play three computer players at your own pace, with a guide beside you.</p>${playable().length ? `<label class="with">Card ${cardSelect('home', playable(), chosenCard())}</label>` : ''}</div><button class="btn ${!last && done.length === LESSONS.length ? 'main' : ''}" data-act="solo">Play</button></div>
      <div class="choice col"><div><h2>Play with friends</h2><p>Everyone joins from their own phone or computer. The computer fills empty seats.</p></div>
        <div class="friends"><button class="btn" data-act="host">Set up a table</button><form data-form="join"><input name="code" maxlength="4" placeholder="Code" aria-label="Table code" autocapitalize="characters" autocomplete="off" required><button class="btn">Join</button></form></div></div>
      <p class="links"><a href="#card">Cards of hands</a><button class="link" data-act="settings">Settings</button></p>
    </div></div>`;
}
const MEET = { 1: '2 Bam. Bams are bamboo sticks.', 11: '3 Crak. The top character says three, and the red one means ten thousand.', 22: '5 Dot. Count the circles.', 34: 'Flower. There are eight, and they all match each other.', 32: 'Green Dragon. It belongs with the Bams.', 35: 'Joker. It stands in for any tile in a set of three or more.' };

function learn() {
  const i = Math.min(LESSONS.length - 1, Math.max(0, +route()[1] || 0)), L = LESSONS[i];
  if (lesson.i !== i) lesson = { i, s: 0, pick: [], done: null };
  const st = L.steps[lesson.s], q = st.quiz, done = store.get('lessons', []);
  const lastStep = lesson.s === L.steps.length - 1;
  const quiz = q ? `<div class="quiz">${q.q ? `<p class="q">${esc(q.q)}</p>` : ''}
    <div class="${q.rows ? 'rows' : 'opts'}">${q.rows
      ? q.rows.map((r, n) => `<button type="button" class="row-opt ${mark(n, q)}" data-act="quiz" data-n="${n}" aria-label="${esc(r.map(kindName).join(', '))}">${r.map(k => tile(k)).join('')}</button>`).join('')
      : q.tiles.map((k, n) => tile(k, { act: 'quiz', data: { n }, cls: mark(n, q), pressed: lesson.pick.includes(n) })).join('')}</div>
    <p class="fb ${lesson.done === true ? 'good' : lesson.done === false ? 'bad' : ''}" role="status">${lesson.done === true ? esc(q.yes) : lesson.done === false ? esc(q.no) : ''}</p></div>` : '';
  return `<div class="page learn"><nav class="top"><a class="btn ghosty" href="#">Home</a><span>Lesson ${i + 1} of ${LESSONS.length}</span></nav>
    <ol class="chapters">${LESSONS.map((x, n) => `<li><a href="#learn/${n}" class="${n === i ? 'on' : ''}${done.includes(n) ? ' done' : ''}"${n === i ? ' aria-current="step"' : ''}>${esc(x.title)}</a></li>`).join('')}</ol>
    <article><p class="kicker">${esc(L.title)}, step ${lesson.s + 1} of ${L.steps.length}</p><h1>${esc(st.h)}</h1><p class="lead">${esc(st.p)}</p>
      ${st.card ? `<div class="hand line"><p class="rule">On the card</p><div class="hh"><b>${esc(st.card.name)}</b><span class="val">${st.card.value}</span></div>${pattern(st.card)}</div>${st.have ? '<p class="q yours">Your tiles</p>' : ''}` : ''}
      ${st.pattern ? `<p class="bigpat">${pattern(st.pattern)}</p>` : ''}
      ${st.sets ? `<div class="slots big">${st.sets.map(s => `<span class="set">${s.map(k => tile(k)).join('')}</span>`).join('')}</div>` : ''}${quiz}
      <div class="nav"><button class="btn" data-act="back" ${i === 0 && lesson.s === 0 ? 'disabled' : ''}>Back</button>
      ${st.end ? '<button class="btn main" data-act="solo">Play your first hand</button>' : `<button class="btn main" data-act="next" ${q && lesson.done !== true ? 'disabled' : ''}>${lastStep ? 'Next lesson' : 'Next'}</button>`}</div>
    </article></div>`;
}
const mark = (n, q) => (lesson.done === true && q.ok.includes(n) ? 'right' : lesson.pick.includes(n) ? (lesson.done === false ? 'wrong' : 'up') : '');

const cardList = (c, extra) => { const by = new Map(); c.hands.forEach((h, i) => { if (!by.has(h.section)) by.set(h.section, []); by.get(h.section).push([h, i]); }); return [...by].map(([s, hs]) => `<section class="csec"><h2>${esc(s)}</h2>${hs.map(([h, i]) => extra ? extra(h, i) : `<div class="hand"><div class="hh"><b>${esc(h.name)}</b><span class="val">${h.concealed ? 'C ' : ''}${h.value}</span></div>${pattern(h)}<p class="rule">${rule(h)}</p>${example(h)}</div>`).join('')}</section>`).join(''); };
const LEGEND = `<p class="legend">Sets in the same color share a suit. <span class="pat"><span class="sa">222</span> <span class="sa">444</span></span> is one suit, <span class="pat"><span class="sa">222</span> <span class="sb">444</span></span> is two. F is a flower, D a dragon, 0 the soap, and C means concealed. The tiles show one example.</p>`;

/* ---------- cards by year ---------- */
const season = () => seasonOf();
const loadCards = async () => { try { const r = await fetch('/api/cards'); if (r.ok) cards = await r.json(); } catch { /* offline: the practice card still works */ } cards ||= []; };
const playable = () => (cards || []).filter(c => c.hands.length).sort((x, y) => (y.year || 0) - (x.year || 0));
const chosenCard = () => { const id = store.get('card', 'practice'); return playable().some(c => c.id === id) ? id : 'practice'; };
const cardSelect = (where, list, value) => `<select data-card="${where}" aria-label="Card of hands"><option value="practice">Practice card</option>${list.map(c => `<option value="${c.id}"${c.id === value ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`;
// The current year's card always has a place, even before it's filled in. Next year's appears from January.
function shelf() {
  const now = season(), have = new Map((cards || []).map(c => [c.id, c])), years = [now, now + 1].filter(y => y === now || new Date().getFullYear() >= y || new Date().getMonth() === 11 || have.has('y' + y));
  const slot = y => have.get('y' + y) || { id: 'y' + y, year: y, name: `${y} card`, hands: [], photos: [], empty: true };
  return [...years.map(slot), ...(cards || []).filter(c => !years.includes(c.year) || c.id !== 'y' + c.year).sort((x, y) => (y.year || 0) - (x.year || 0))];
}
function seasonNote() {
  const y = season(), c = (cards || []).find(x => x.id === 'y' + y);
  if (!cards || c?.hands.length || store.get('noteOff') === y) return '';
  const older = playable().some(x => x.year && x.year < y);
  return `<div class="note"><p><b>${older ? `It's time for the ${y} card.` : `Do you have the ${y} card?`}</b> ${older ? 'Add yours when it arrives. Your older cards stay here too.' : 'Add it here, and you can play with its hands.'}</p><div class="btns"><a class="btn small" href="#card/y${y}">Add the ${y} card</a><button class="btn small ghosty" data-act="noteoff">Not now</button></div></div>`;
}
const photosHtml = (c, folded) => { if (!c?.photos?.length) return ''; const p = c.photos.map((n, i) => `<a href="/api/cards/${c.id}/photos/${n}" target="_blank" rel="noopener"><img src="/api/cards/${c.id}/photos/${n}" alt="${esc(c.name)}, photo ${i + 1}" loading="lazy"></a>`).join(''); return folded ? `<details class="photos"><summary>Photos of the card</summary>${p}</details>` : `<div class="photos">${p}</div>`; };
const photoButton = (id, main) => `<label class="btn file${main ? ' main' : ''}">Add photos<input type="file" accept="image/*" multiple data-photo="${id}"></label>`;

function cardPage() {
  const list = shelf(), id = route()[1] || (list.find(c => !c.empty && c.year === season()) ? 'y' + season() : 'practice');
  const c = id === 'practice' ? null : list.find(x => x.id === id);
  const tabs = [...list.map(x => [x.id, x.name]), ['practice', 'Practice card']];
  const top = `<nav class="top"><a class="btn ghosty" href="#">Home</a><button class="btn ghosty" data-act="newcard">Add another card</button></nav><nav class="chapters" aria-label="Cards">${tabs.map(([i, n]) => `<a href="#card/${i}" class="${i === (c ? c.id : 'practice') ? 'on' : ''}"${i === (c ? c.id : 'practice') ? ' aria-current="page"' : ''}>${esc(n)}</a>`).join('')}</nav>`;
  const play = i => `<button class="btn main" data-act="playcard" data-c="${i}">Play with this card</button>`;
  if (!c) return `<div class="page cardpage">${top}<h1>Practice card</h1><p class="lead">These hands were made for this game. They work like the hands on a yearly card, so they're good for learning.</p><div class="btns tools">${play('practice')}</div>${LEGEND}<div class="cards">${cardList(practice)}</div></div>`;
  const future = c.year > season();
  if (!c.hands.length) return `<div class="page cardpage">${top}<h1>${esc(c.name)}</h1><div class="panel empty">
    <p>${future ? `The League's ${c.year} card is due around April ${c.year}. When yours arrives, add it here and choose which card to play with.` : `This is the place for your ${c.year ? c.year + ' ' : ''}card. It's sold by the <a href="https://nationalmahjonggleague.org/" target="_blank" rel="noopener">National Mah Jongg League</a>, and its hands aren't included in this game.`}</p>
    <ol><li><b>Add photos</b> to look at your card here and during a game.</li><li><b>Type in the hands</b> to play with them. The guide and the computer players will use them too.</li></ol>
    <div class="btns">${photoButton(c.id)}<a class="btn main" href="#edit/${c.id}">Type in the hands</a></div></div>${photosHtml(c)}</div>`;
  return `<div class="page cardpage">${top}<h1>${esc(c.name)}</h1><p class="lead">${c.hands.length} ${c.hands.length === 1 ? 'hand' : 'hands'}.</p><div class="btns tools">${play(c.id)}<a class="btn" href="#edit/${c.id}">Edit</a>${photoButton(c.id)}</div>${photosHtml(c)}${LEGEND}<div class="cards">${cardList(c)}</div></div>`;
}

let draft = { section: '', name: '', pattern: '', value: 25, shift: false, concealed: false }, textDraft = null;
const editing = () => shelf().find(x => x.id === route()[1]) || { id: route()[1], year: null, name: 'My card', hands: [], photos: [] };
function editCard() {
  const c = editing();
  if (textDraft?.id !== c.id) textDraft = { id: c.id, text: cardToText(c.hands) };
  const t = parseCardText(textDraft.text);
  return `<div class="page"><nav class="top"><a class="btn ghosty" href="#card/${c.id}">Back to the card</a></nav><h1>Edit ${esc(c.name)}</h1>
    ${c.year ? '' : `<form data-form="rename" class="rename"><label>Card name<input name="name" value="${esc(c.name)}" maxlength="40"></label><button class="btn">Rename</button></form>`}
    ${c.photos.length ? `<div class="photos">${c.photos.map((n, i) => `<span><img src="/api/cards/${c.id}/photos/${n}" alt="Photo ${i + 1}"><button class="link" data-act="delphoto" data-n="${n}">Remove photo ${i + 1}</button></span>`).join('')}</div>` : ''}
    <div class="two"><form data-form="hand" class="panel"><h2>Add one hand</h2>
      <label>Card line<input name="pattern" value="${esc(draft.pattern)}" placeholder="FF 2222a 4444b 6666c" autocomplete="off" autocapitalize="off" spellcheck="false" required></label>
      <div id="preview">${preview()}</div>
      <p class="rule">Put a letter after each set for its suit: a, b or c. The same letter means the same suit. F is flower, D is the matching dragon, R and G are red and green dragons, 0 is the soap, and N E W S are winds.</p>
      <label>Section<input name="section" value="${esc(draft.section)}" maxlength="40" list="secs"></label><datalist id="secs">${[...new Set(c.hands.map(h => h.section))].map(s => `<option value="${esc(s)}">`).join('')}</datalist>
      <label>Points<input name="value" type="number" min="1" max="500" value="${draft.value}"></label>
      <label>Name, if you want one<input name="name" value="${esc(draft.name)}" maxlength="40"></label>
      <label class="check"><input type="checkbox" name="shift" ${draft.shift ? 'checked' : ''}> Any run or any number (the numbers can slide up or down)</label>
      <label class="check"><input type="checkbox" name="concealed" ${draft.concealed ? 'checked' : ''}> Concealed</label>
      <button class="btn main">Add hand</button></form>
    <form data-form="cardtext" class="panel"><h2>Or edit the whole card as text</h2>
      <p class="rule">One hand per line: the card line, then points, then "run" or "concealed" if it applies. Start a section with #.</p>
      <textarea name="text" rows="16" spellcheck="false" autocapitalize="off" aria-label="All hands" placeholder="# My section&#10;FF 2222a 4444b 6666c | 25&#10;FF 1111a 2222b 3333c | 25 | run&#10;11a 22a 33a 44a 55a 66a FF | 50 | concealed">${esc(textDraft.text)}</textarea>
      <div id="textnote">${textNote(t)}</div>
      <button class="btn main">Save all hands</button></form></div>
    ${c.empty ? '' : '<p class="links"><button class="link" data-act="delcard">Remove this card</button></p>'}</div>`;
}
const textNote = t => (t.errors.length ? `<ul class="fb bad">${t.errors.slice(0, 5).map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : `<p class="rule">${t.hands.length} ${t.hands.length === 1 ? 'hand' : 'hands'} ready.</p>`);
function preview() { if (!draft.pattern.trim()) return ''; try { return example({ ...draft, name: 'x' }) + `<p class="rule">${rule(draft)}</p>`; } catch (e) { return `<p class="fb bad">${esc(e.message)}</p>`; } }
async function api(path, opts, msg) {
  const r = await fetch('/api/cards/' + path, opts).catch(() => null), b = await r?.json().catch(() => null);
  if (!r?.ok) { toast(b?.error || "That didn't save. Check the connection and try again."); return null; }
  await loadCards(); if (msg) toast(msg); return b;
}
const saveCard = (c, hands, msg, name = c.name) => { textDraft = null; return api(c.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, year: c.year, hands }) }, msg); };
async function addPhotos(id, files) {
  let n = 0;
  for (const f of files) {
    let blob;
    try {
      const img = await createImageBitmap(f, { imageOrientation: 'from-image' }), k = Math.min(1, 2400 / Math.max(img.width, img.height));
      const cv = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .86));
    } catch { toast(`${f.name} couldn't be opened. Try a JPEG or PNG photo.`); continue; }
    if (!await api(`${id}/photos`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob })) break;
    n++;
  }
  if (n) toast(n === 1 ? 'Photo added.' : `${n} photos added.`);
  render();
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

function sortHand(g, c) {
  const last = g.drew && g.phase === 'turn' && g.turn === V.you ? g.lastDrawn : null;
  const rank = id => { const k = kindOf(id); return k === JOKER ? -2 : k === 34 ? -1 : k; };
  let ids = g.hand.filter(id => id !== last).sort((a, b) => rank(a) - rank(b) || a - b);
  if (prefs.sort === 'hand' && c.goal) {
    const flat = layout(card, c.goal, ids, g.exposures[V.you]).flatMap(x => x.slots).filter(s => s.id != null && !s.exposed).map(s => s.id);
    ids = [...flat, ...ids.filter(id => !flat.includes(id))];
  }
  return { ids, last };
}
const goalUse = (g, c) => new Set(c.goal ? layout(card, c.goal, g.hand, g.exposures[V.you]).flatMap(x => x.slots).filter(s => s.id != null).map(s => s.id) : []);

function goalCard(m, c, full) {
  const h = card.hands[m.v.hand], on = pin === m.v.hand;
  return `<div class="goal${on ? ' on' : ''}"><div class="hh"><b>${esc(h.name)}</b><span class="val">${14 - m.missing} of 14${full ? '' : '<span class="pick">Choose</span>'}</span></div>${pattern(h)}${full ? `<p class="rule">${rule(h)}, ${h.value} points</p>` : ''}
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
    const lead = g.drew && g.lastDrawn != null ? `You ${kindOf(g.lastDrawn) === JOKER ? 'got a joker' : 'drew ' + kindName(kindOf(g.lastDrawn))}. Discard one tile` : !g.discards.length && !g.exposures.flat().length ? 'You start. Discard one tile' : 'Now discard one tile';
    const text = on && s ? `You can trade your ${kindName(s.k)} for a joker on the table first.` : on && c.discard != null ? `Try ${kindName(kindOf(c.discard))}. ${esc(c.why)}` : 'Tap a tile, then discard it.';
    return out(lead, text, `${sel.length ? `<button class="btn main" data-act="discard">Discard ${kindName(kindOf(sel[0]))}</button>` : on && c.discard != null && !s ? `<button class="btn" data-act="takehint">Choose ${kindName(kindOf(c.discard))}</button>` : ''}${swapBtn}${askBtn}`);
  }
  if (g.phase === 'call') {
    const k = kindOf(g.call.id), who = g.call.by === you ? 'You' : n(g.call.by);
    if (g.call.options.length) {
      const win = g.call.options.some(o => o.type === 'mahjong'), adv = c.call;
      return out(win ? `${kindName(k)} completes your hand!` : `${who} discarded ${kindName(k)}. Do you want it?`, win ? 'Call it to win.' : on ? (adv.n ? `Yes, call it for a ${GROUP_NAMES[adv.n]}. ${esc(adv.why)}` : `I'd skip it. ${esc(adv.why)}`) : 'If you call it, the set goes face up.',
        `${win ? '<button class="btn main shine" data-act="call" data-c="mahjong">Mahjong!</button>' : ''}${g.call.options.filter(o => o.type === 'expose').map(o => `<button class="btn ${on && !win && adv.n === o.n ? 'main' : ''}" data-act="call" data-c="expose" data-n="${o.n}">Call for a ${GROUP_NAMES[o.n]}</button>`).join('')}<button class="btn ${on && !win && !adv.n ? 'main' : ''}" data-act="call" data-c="pass">Skip</button>${win ? '' : askBtn}`);
    }
    const w = V.seats.filter((s, i) => g.call.waiting[i] && !s.bot);
    return out(`${who} discarded ${kindName(k)}`, w.length ? `Waiting for ${w.map(s => esc(s.name)).join(' and ')} to decide.` : k === JOKER ? "A discarded joker can't be called." : 'Nobody has called it yet.');
  }
  const l = g.log.filter(x => x.seat != null).at(-1);
  if (g.phase === 'turn') return out(`${n(g.turn)}'s turn`, l && l.seat !== you && !/discards/.test(l.text) ? `${n(l.seat)} ${esc(l.text)}.` : 'Plan your next discard while you wait.');
  return out(g.result.type === 'win' ? (g.result.seat === you ? 'You won this hand' : `${n(g.result.seat)} won this hand`) : 'The tiles ran out', '', '<button class="btn main" data-act="start">Deal the next hand</button><button class="btn" data-act="result">See the result</button>');
}

function game() {
  const g = V.game, c = coach(), you = V.you, on = guiding();
  const passing = (g.phase === 'charleston' || g.phase === 'courtesy') && !g.passed[you], mine = g.phase === 'turn' && g.turn === you;
  const { ids, last } = sortHand(g, c), use = goalUse(g, c), pg = prev?.game;
  const hintIds = on ? (passing ? c.pass : mine && !c.win && c.discard != null && !sel.length ? [c.discard] : []) : [];
  const fresh = id => (anim && pg && !pg.hand.includes(id) ? 'fresh' : '');
  const recv = g.phase !== 'turn' && g.phase !== 'call' ? g.received : [];
  const handTile = id => tile(kindOf(id), { act: 'tile', data: { id }, pressed: sel.includes(id), cls: [sel.includes(id) ? 'up' : '', hintIds.includes(id) ? 'hint' : '', fresh(id), recv.includes(id) ? 'recv' : '', prefs.guide !== 'off' && c.goal && !use.has(id) ? 'spare' : ''].join(' ') });
  const opp = o => { const i = (you + o) % 4, s = V.seats[i]; const active = (g.phase === 'turn' && g.turn === i) || (g.phase === 'call' && g.call.by === i);
    return `<section class="opp seat${o}${active ? ' active' : ''}"><div class="who"><b>${esc(s.name)}</b><span>${s.here ? `${g.counts[i]} tiles` : 'Away'}</span></div><div class="exps">${g.exposures[i].map((e, x) => exposure(e, i, x, g.swaps)).join('')}</div></section>`; };
  const lastD = g.discards.at(-1), latest = lastD ? lastD.id : null;
  const disc = g.discards.filter(d => d.id !== latest), isNew = anim && latest != null && pg && pg.discards.length < g.discards.length;
  return `<div class="table"><header class="bar"><button class="btn ghosty" data-act="menu">Menu</button><span class="wall"><b>${g.wall}</b> tiles left</span><button class="btn ghosty" data-act="fullcard">Card</button></header>
    <div class="opps">${opp(3)}${opp(2)}${opp(1)}</div>
    <section class="mid" aria-label="Discards"><div class="now${latest == null ? ' none' : ''}">${latest != null ? tile(kindOf(latest), { cls: 'big' + (isNew ? ' drop' : '') }) + `<span>${lastD.seat === you ? 'You' : esc(V.seats[lastD.seat].name)}</span>` : ''}</div>
      <div class="pile">${disc.length ? disc.map(d => tile(kindOf(d.id))).join('') : `<p>${latest != null ? '' : g.phase === 'turn' ? 'Discards land here.' : 'Trade tiles before play starts.'}</p>`}</div></section>
    <aside class="side">${prefs.guide === 'off' ? '<p class="rule">The guide is off. Turn it on in the menu.</p><button class="btn wide" data-act="fullcard">See the whole card</button>' : goals(c)}</aside>
    <div class="me"><section class="guide" aria-live="polite">${guide(g, c)}</section>
      ${prefs.guide !== 'off' && c.goal ? `<button class="strip" data-act="goals" aria-label="${c.pinned ? 'Your chosen hand' : 'Your closest hand'}: ${esc(card.hands[c.goal.v.hand].name)}. Choose a hand">${goalCard(c.goal, c, false)}</button>` : ''}
      ${g.exposures[you].length ? `<div class="mine">${g.exposures[you].map((e, x) => exposure(e, you, x, g.swaps)).join('')}</div>` : ''}
      <div class="rack n${ids.length + (last != null ? 1 : 0)}"><div class="tiles" style="--n:${ids.length + (last != null ? 1 : 0)};--h:${(n => (n <= 8 ? n : Math.ceil(n / 2)))(ids.length + (last != null ? 1 : 0))}">${ids.map(handTile).join('')}${last != null ? handTile(last).replace('class="t ', 'class="t drawn ') : ''}</div>
      <div class="lip"><span>${esc(V.seats[you].name)}${V.seats[you].score ? `, ${V.seats[you].score} points` : ''}</span><button class="link" data-act="sort">${prefs.sort === 'suit' ? 'Sort by best hand' : 'Sort by suit'}</button></div></div></div></div>`;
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
  charleston: ['First, trade some tiles', 'This is the Charleston. You pass three tiles you don\'t need to the right, then across, then to the left, and get three back each time. Tiles with a small coral dot aren\'t part of your closest hand, so start with those.'],
  courtesy: ['One last trade', 'You and the player across from you can swap up to three more tiles. If you pick different amounts, the smaller number is used.'],
  turn: ['Your turn', 'You have 14 tiles now, so one has to go. Tap a tile to lift it, then press Discard. The guide marks the one it would let go.'],
  call: ['You can take this tile', 'You already hold the rest of a set. Calling puts that set face up on the table for good, so it\'s fine to skip and wait. Nobody is timing you.'],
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
const settingsHtml = () => `<h2>${V ? 'Menu' : 'Settings'}</h2><div class="set-list">
  <div><b>Guide</b>${seg('p-guide', prefs.guide, [['full', 'Always on'], ['ask', 'When I ask'], ['off', 'Off']])}</div>
  <div><b>Names on tiles</b>${seg('p-labels', prefs.labels, [['true', 'Show'], ['false', 'Hide']])}</div>
  <div><b>Sound</b>${seg('p-sound', prefs.sound, [['true', 'On'], ['false', 'Off']])}</div>
  ${V ? `<div><b>Ask me about</b>${seg('allcalls', V.allCalls, [['false', 'Useful calls'], ['true', 'Every call']])}</div>` : ''}</div>
  ${V ? `<h3>This table</h3>${tableOpts()}<p class="rule">Changes to the Charleston or the card start with the next hand.</p><div class="btns"><button class="btn" data-act="share">Invite someone</button><a class="btn" href="#">Home, keep this game</a><button class="btn danger" data-act="leave">Leave the table</button></div>` : `<label class="field">Your name<input data-name value="${esc(store.get('name', ''))}" maxlength="18"></label><div class="btns"><button class="btn" data-act="resettips">Show the first-time tips again</button></div>`}`;

/* ---------- render and events ---------- */
function render() {
  const f = document.activeElement?.closest?.('#app [data-act]'), key = f && JSON.stringify(f.dataset);
  const scroll = [...app.querySelectorAll('.side,.pile')].map(e => e.scrollTop);
  const [p] = route();
  document.body.classList.toggle('playing', p === 't' && !!V?.game);
  app.innerHTML = p === 'learn' ? learn() : p === 'card' ? cardPage() : p === 'edit' ? editCard() : p === 't' ? (V ? (V.game ? game() : lobby()) : '<div class="page"><p>Finding your table.</p></div>') : home();
  app.querySelectorAll('.side,.pile').forEach((e, i) => { if (scroll[i]) e.scrollTop = scroll[i]; });
  const pile = app.querySelector('.pile'); if (pile && prev && V?.game && prev.game?.discards.length !== V.game.discards.length) pile.scrollTop = 1e6;
  if (key) [...app.querySelectorAll('[data-act]')].find(e => JSON.stringify(e.dataset) === key)?.focus({ preventScroll: true });
}
const named = fn => (store.get('name') ? fn() : nameSheet(fn));
const act = m => say(m);
const A = {
  meet(d) { homeTile = +d.i; click('tile'); render(); },
  solo() { named(() => { V = null; creating = true; say({ type: 'create', name: store.get('name'), start: true, opts: { card: chosenCard() } }); }); },
  host() { named(() => { V = null; creating = true; say({ type: 'create', name: store.get('name'), opts: { card: chosenCard() } }); }); },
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
  ask() { asked = true; render(); },
  sort() { setPref('sort', prefs.sort === 'suit' ? 'hand' : 'suit'); },
  pin(d) { pin = pin === +d.h ? null : +d.h; closeSheet(); render(); },
  goals() { sheet(`<h2>Choose a hand</h2>${LEGEND.replace(' The tiles show one example.', ' Faded tiles are the ones you still need.')}<div class="side in-sheet">${goals(coach())}</div>`, { wide: true }); },
  fullcard() {
    const g = V.game, c = g && coach(), by = new Map(c?.top.map(m => [m.v.hand, m]));
    sheet(`<h2>${esc(card.name || 'Practice card')}</h2>${LEGEND}${photosHtml(cards?.find(x => x.id === V.cardDef?.id), true)}<div class="cards">${cardList(card, h => { const m = by.get(h.id); return `<div class="hand${pin === h.id ? ' on' : ''}${m ? '' : ' out'}"><div class="hh"><b>${esc(h.name)}</b><span class="val">${h.concealed ? 'C ' : ''}${h.value}</span></div>${pattern(h)}<p class="rule">${rule(h)}</p>${prefs.guide === 'off' ? example(h) : m ? `<p class="have">You have ${14 - m.missing} of 14</p>${slots(layout(card, m, g.hand, g.exposures[V.you]))}<button class="btn small" data-act="pin" data-h="${h.id}">${pin === h.id ? 'Stop aiming for this' : 'Aim for this hand'}</button>` : '<p class="have">Out of reach now</p>'}</div>`; })}</div>`, { wide: true });
  },
  next() { const L = LESSONS[lesson.i]; if (lesson.s < L.steps.length - 1) { lesson = { i: lesson.i, s: lesson.s + 1, pick: [], done: null }; finishIfEnd(); render(); scrollTo(0, 0); } else { markLesson(lesson.i); go('learn/' + (lesson.i + 1)); } },
  back() { if (lesson.s > 0) { lesson = { i: lesson.i, s: lesson.s - 1, pick: [], done: null }; render(); } else go('learn/' + (lesson.i - 1)); },
  quiz(d) {
    const q = LESSONS[lesson.i].steps[lesson.s].quiz, n = +d.n, want = q.n || 1; if (lesson.done === true) return;
    if (lesson.done === false) { lesson.done = null; if (want === 1) lesson.pick = []; }
    lesson.pick = lesson.pick.includes(n) ? lesson.pick.filter(x => x !== n) : [...lesson.pick, n].slice(-want);
    if (lesson.pick.length === want) lesson.done = lesson.pick.every(x => q.ok.includes(x));
    click(lesson.done ? 'mine' : 'tile'); render();
  },
  resettips() { store.set('tips', []); toast('The tips will show again in your next game.'); },
noteoff() { store.set('noteOff', season()); render(); },
  playcard(d) { store.set('card', d.c); A.solo(); },
  newcard() { go('edit/c' + Date.now().toString(36)); },
  delcard() {
    const c = editing();
    sheet(`<h2>Remove ${esc(c.name)}?</h2><p>This deletes its ${c.hands.length} hands and ${c.photos.length} photos from the server. You can't undo it.</p><div class="btns"><button class="btn danger" data-act="delcardyes">Remove it</button><button class="btn" data-act="close" autofocus>Keep it</button></div>`);
  },
  async delcardyes() { const c = editing(); closeSheet(); if (await api(c.id, { method: 'DELETE' }, 'Card removed.')) { textDraft = null; go('card/practice'); } },
  async delphoto(d) { if (await api(`${editing().id}/photos/${d.n}`, { method: 'DELETE' }, 'Photo removed.')) render(); },
  allcalls(d) { act({ type: 'allCalls', on: d.v === 'true' }); },
};
const markLesson = i => store.set('lessons', [...new Set([...store.get('lessons', []), i])]);
const finishIfEnd = () => { if (LESSONS[lesson.i].steps[lesson.s].end) markLesson(lesson.i); };
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b || !b.dataset.act) return;
  const a = b.dataset.act;
  if (a.startsWith('p-')) { const v = b.dataset.v; setPref(a.slice(2), v === 'true' ? true : v === 'false' ? false : v); return refreshSheet(); }
  if (a.startsWith('o-')) { const v = b.dataset.v; return act({ type: 'opts', opts: { [a.slice(2)]: v === 'true' ? true : v === 'false' ? false : v } }); }
  A[a]?.(b.dataset);
});
document.addEventListener('dblclick', e => { const b = e.target.closest('[data-act="tile"]'); if (b && V?.game?.phase === 'turn' && V.game.turn === V.you) { sel = [+b.dataset.id]; A.discard(); } });
document.addEventListener('input', e => {
  if (e.target.matches('[data-name]')) store.set('name', e.target.value.trim());
  if (e.target.matches('[data-form="cardtext"] textarea')) { textDraft.text = e.target.value; $('#textnote').innerHTML = textNote(parseCardText(textDraft.text)); return; }
  const f = e.target.closest('[data-form="hand"]');
  if (f) { draft = { pattern: f.pattern.value, name: f.elements.name.value, section: f.section.value, value: +f.value.value || 25, shift: f.shift.checked, concealed: f.concealed.checked }; $('#preview').innerHTML = preview(); }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.photo) { const files = [...el.files]; if (files.length) { toast('Adding your photos.'); addPhotos(el.dataset.photo, files); } }
  if (el.dataset.card) { store.set('card', el.value); if (el.dataset.card === 'table') { if (V.game) toast('The next hand will use that card.'); act({ type: 'opts', opts: { card: el.value } }); } else render(); }
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, k = f.dataset.form;
  if (k === 'name') { const n = f.elements.name.value.trim(); if (!n) return; store.set('name', n); const then = $('#sheet').then; closeSheet(); then?.(); }
  if (k === 'join') { const c = f.code.value.trim().toUpperCase(); if (c) go('t/' + c); }
  if (k === 'hand') {
    const c = editing(); try { compileCard({ hands: [{ ...draft }] }); } catch (x) { return toast(x.message); }
    if (await saveCard(c, [...c.hands, draft], 'Hand added.')) { draft = { ...draft, pattern: '', name: '' }; render(); document.querySelector('[name=pattern]')?.focus(); }
  }
  if (k === 'cardtext') {
    const t = parseCardText(textDraft.text); if (t.errors.length) return toast(`Fix ${t.errors[0].split(':')[0].toLowerCase()} first.`);
    const c = editing(); const keep = textDraft; if (await saveCard(c, t.hands, 'Card saved.')) go('card/' + c.id); else textDraft = keep;
  }
  if (k === 'rename') { const c = editing(); if (await saveCard(c, c.hands, 'Card renamed.', f.elements.name.value)) render(); }
  if (k === 'login') {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: f.password.value }) }).catch(() => null);
    if (r?.ok) return boot(); toast((await r?.json().catch(() => null))?.error || "Couldn't reach the server. Try again.");
  }
});

async function boot() {
  const s = await fetch('/api/session').then(r => r.json()).catch(() => ({ ok: true }));
  if (!s.ok) { app.innerHTML = '<div class="page login"><h1>Two Bam</h1><form data-form="login"><label>Password<input type="password" name="password" autocomplete="current-password" required autofocus></label><button class="btn main">Come in</button></form></div>'; return; }
  await loadCards(); render(); connect();
  if (tableRoute() && !store.get('name')) openTable(tableRoute());
}
installSprite($('#sprite')); applyPrefs(); boot();
