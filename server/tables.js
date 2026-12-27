// Tables: seats, timing, computer players and what each person is allowed to see.
import { randomInt } from 'node:crypto';
import { readFile, writeFile, rename, mkdir, unlink } from 'node:fs/promises';
import { writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { compileCard, DEFAULT_CARD } from '../public/shared/engine.js';
import * as G from './game.js';

const { RuleError } = G;
const BOTS = ['Mabel', 'Winnie', 'Hazel', 'Opal', 'Dot', 'Pearl', 'Ruthie', 'Goldie', 'Trudy'];
const PACE = { relaxed: 2600, normal: 1500, quick: 650 };
const AWAY_MS = 45_000, KEEP_MS = 30 * 86400_000, MAX_TABLES = 300;
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const clean = (s, max = 18) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);

export class Tables {
  constructor(dir) { this.dir = dir; this.map = new Map(); this.timers = new Map(); this.dirty = false; this.cards = new Map(); }
  get file() { return join(this.dir, 'tables.json'); }
  get cardsFile() { return join(this.dir, 'cards.json'); }

  async load() {
    await mkdir(this.dir, { recursive: true });
    this.practice = compileCard(DEFAULT_CARD);
    await this.loadCards();
    try {
      for (const t of JSON.parse(await readFile(this.file, 'utf8'))) {
        if (Date.now() - t.touched > KEEP_MS) continue;
        t.seats.forEach(s => { s.socks = new Set(); s.awaySince = Date.now(); });
        this.map.set(t.code, t);
      }
    } catch (e) { if (e.code !== 'ENOENT') console.error('Could not read tables.json:', e.message); }
    setInterval(() => this.save().catch(e => console.error('Save failed:', e.message)), 3000).unref();
    setInterval(() => this.sweep(), 3600_000).unref();
  }
  serialise() { return JSON.stringify([...this.map.values()], (k, v) => (k === 'socks' || k === 'awaySince' ? undefined : v)); }
  async save() {
    if (!this.dirty || this.saving) return;
    this.dirty = false; this.saving = true;
    try { await writeFile(this.file + '.tmp', this.serialise()); await rename(this.file + '.tmp', this.file); }
    catch (e) { this.dirty = true; throw e; }
    finally { this.saving = false; }
  }
  flush() { writeFileSync(this.file + '.end', this.serialise()); renameSync(this.file + '.end', this.file); }
  sweep() { for (const [c, t] of this.map) if (Date.now() - t.touched > KEEP_MS) { this.map.delete(c); this.dirty = true; } }

  /* ---- the card library: one card per year, plus any others ---- */
  async loadCards() {
    let list = null;
    try { list = JSON.parse(await readFile(this.cardsFile, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') { console.error('Could not read cards.json:', e.message); await rename(this.cardsFile, this.cardsFile + '.bad').catch(() => {}); } }
    if (!list) { // 0.1.0 kept a single card in card.json
      try { const old = JSON.parse(await readFile(join(this.dir, 'card.json'), 'utf8')); if (old.hands?.length) list = [{ ...old, id: 'own', year: null, photos: [] }]; }
      catch (e) { if (e.code !== 'ENOENT') console.error('Could not read card.json:', e.message); }
    }
    for (const c of list || []) try { this.cards.set(c.id, { ...this.cleanCard(c.id, c), photos: c.photos || [] }); } catch (e) { console.error(`Skipping card ${c.name}:`, e.message); }
  }
  cleanCard(id, raw) {
    if (!/^[a-z0-9]{1,20}$/.test(id) || id === 'practice') throw new RuleError("That card can't be saved.");
    if (!raw || !Array.isArray(raw.hands) || raw.hands.length > 200) throw new RuleError('A card can have up to 200 hands.');
    const year = Number.isInteger(raw.year) && raw.year > 1936 && raw.year < 2200 ? raw.year : null;
    const card = {
      id, year, name: clean(raw.name, 40) || (year ? `${year} card` : 'My card'),
      hands: raw.hands.map((h, i) => ({
        section: clean(h.section, 40) || 'Hands', name: clean(h.name, 40) || `Hand ${i + 1}`,
        pattern: clean(h.pattern, 60), shift: !!h.shift, concealed: !!h.concealed, value: Math.min(500, Math.max(1, Math.round(+h.value) || 25)),
      })),
    };
    if (card.hands.length) try { compileCard(card); } catch (e) { throw new RuleError(e.message); }
    return card;
  }
  async writeCards() {
    // One write at a time, so two people saving at once can't mix files.
    this.cardWrite = (this.cardWrite || Promise.resolve()).catch(() => {}).then(async () => {
      await writeFile(this.cardsFile + '.tmp', JSON.stringify([...this.cards.values()], null, 2)); await rename(this.cardsFile + '.tmp', this.cardsFile);
    });
    await this.cardWrite;
  }
  async saveCard(id, raw) {
    const card = this.cleanCard(id, raw), old = this.cards.get(id);
    if (!old && this.cards.size >= 40) throw new RuleError('There are already 40 cards. Remove one first.');
    this.cards.set(id, { ...card, photos: old?.photos || [] });
    await this.writeCards(); this.refreshCards(); return this.cards.get(id);
  }
  photoFile(id, n) { return join(this.dir, `card-${id}-${n}.jpg`); }
  async addPhoto(id, year, bytes) {
    if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) throw new RuleError("That photo couldn't be read.");
    const c = this.cards.get(id) || { ...this.cleanCard(id, { year, hands: [] }), photos: [] };
    if (c.photos.length >= 6) throw new RuleError('A card can have six photos. Remove one first.');
    const n = Date.now();
    await writeFile(this.photoFile(id, n), bytes);
    c.photos.push(n); this.cards.set(id, c); await this.writeCards(); return c;
  }
  async removePhoto(id, n) {
    const c = this.cards.get(id); if (!c?.photos.includes(n)) return c;
    c.photos = c.photos.filter(x => x !== n); await unlink(this.photoFile(id, n)).catch(() => {}); await this.writeCards(); return c;
  }
  async removeCard(id) {
    const c = this.cards.get(id); if (!c) return;
    for (const n of c.photos) await unlink(this.photoFile(id, n)).catch(() => {});
    this.cards.delete(id); await this.writeCards(); this.refreshCards();
  }
  playable() { return [...this.cards.values()].filter(c => c.hands.length).sort((a, b) => (b.year || 0) - (a.year || 0)).map(c => ({ id: c.id, name: c.name })); }
  refreshCards() { for (const t of this.map.values()) { if (t.opts.card !== 'practice' && !this.cards.get(t.opts.card)?.hands.length) t.opts.card = 'practice'; this.broadcast(t); } }
  cardFor(t) { return t.cardDef ? (t.cardDef === this.lastDef ? this.lastCompiled : (this.lastDef = t.cardDef, this.lastCompiled = compileCard(t.cardDef))) : this.practice; }

  /* ---- seating ---- */
  create(token, name, opts = {}, solo = false) {
    if (this.map.size >= MAX_TABLES) { const old = [...this.map.values()].filter(t => !this.live(t)).sort((a, b) => a.touched - b.touched)[0]; if (!old) throw new RuleError('Every table is in use. Try again later.'); this.map.delete(old.code); }
    let code; do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (this.map.has(code));
    const names = BOTS.slice().sort(() => Math.random() - 0.5);
    const t = {
      code, touched: Date.now(), game: null, hand: 0, cardDef: null, solo,
      opts: { pace: 'relaxed', level: 'gentle', charleston: true, card: 'practice' },
      seats: names.slice(0, 4).map(n => ({ name: n, bot: true, token: null, score: 0, socks: new Set(), all: false, awaySince: 0 })),
    };
    this.map.set(code, t);
    this.setOpts(t, opts);
    this.sit(t, 0, token, name);
    return t;
  }
  sit(t, i, token, name) {
    const s = t.seats[i];
    Object.assign(s, { bot: false, token, name: clean(name) || 'Player', awaySince: Date.now() });
    if (!t.host || !t.seats.some(x => x.token === t.host)) t.host = token;
    this.touch(t);
  }
  join(code, token, name) {
    const t = this.map.get(String(code || '').toUpperCase());
    if (!t) throw new RuleError("There's no table with that code. Check it and try again.");
    let i = t.seats.findIndex(s => s.token === token);
    if (i < 0) {
      i = [2, 1, 3, 0].find(x => t.seats[x].bot) ?? -1;
      if (i < 0) throw new RuleError('That table already has four people.');
      this.sit(t, i, token, name);
    } else if (clean(name)) t.seats[i].name = clean(name);
    return t;
  }
  leave(t, token) {
    const s = t.seats.find(x => x.token === token);
    if (!s) return;
    Object.assign(s, { bot: true, token: null, name: BOTS.find(b => !t.seats.some(x => x.name === b)) });
    s.socks.clear();
    if (t.host === token) t.host = t.seats.find(x => x.token)?.token || null;
    if (!t.host) { this.map.delete(t.code); clearTimeout(this.timers.get(t.code)); this.timers.delete(t.code); this.dirty = true; return; }
    this.touch(t); this.broadcast(t); this.tick(t);
  }
  setOpts(t, o = {}) {
    if (PACE[o.pace]) t.opts.pace = o.pace;
    if (['gentle', 'steady'].includes(o.level)) t.opts.level = o.level;
    if (typeof o.charleston === 'boolean') t.opts.charleston = o.charleston;
    if (o.card === 'practice' || this.cards.get(o.card)?.hands.length) t.opts.card = o.card;
  }
  live(t) { return t.seats.some(s => s.socks.size); }
  touch(t) { t.touched = Date.now(); this.dirty = true; }

  start(t) {
    if (t.game && t.game.phase !== 'over') throw new RuleError('A hand is already being played.');
    // The card is fixed for the length of a hand, so editing it can't break a game in progress.
    const own = this.cards.get(t.opts.card);
    t.cardDef = own?.hands.length ? { id: own.id, name: own.name, hands: own.hands } : null;
    t.game = G.newGame({ east: t.hand % 4, charleston: t.opts.charleston });
    t.hand++; t.paid = false;
    this.after(t);
  }

  act(t, token, m) {
    const i = t.seats.findIndex(s => s.token === token), g = t.game;
    if (i < 0) throw new RuleError("You aren't sitting at this table.");
    if (m.type === 'start') return this.start(t);
    if (m.type === 'opts') { if (t.host !== token) throw new RuleError('Only the host can change the table.'); this.setOpts(t, m.opts); return this.after(t); }
    if (m.type === 'allCalls') { t.seats[i].all = !!m.on; return this.after(t); }
    if (!g) throw new RuleError("The hand hasn't started yet.");
    const card = this.cardFor(t);
    if (m.type === 'pass') G.pass(g, i, Array.isArray(m.ids) ? m.ids.slice(0, 5) : []);
    else if (m.type === 'vote') G.vote(g, i, m.yes);
    else if (m.type === 'discard') G.discard(g, i, m.id, card);
    else if (m.type === 'answer') G.answer(g, i, { type: String(m.call), n: m.n });
    else if (m.type === 'swap') G.swap(g, i, m.seat | 0, m.index | 0);
    else if (m.type === 'mahjong') G.declare(g, i, card);
    else throw new RuleError('Unknown move.');
    this.after(t);
  }
  after(t) {
    const g = t.game;
    if (g?.phase === 'over' && !t.paid) { t.paid = true; g.result.delta?.forEach((d, i) => { t.seats[i].score += d; }); }
    if (g?.phase === 'call' && g.call.at == null) {
      g.call.at = Date.now();
      // Skip prompts that couldn't help, unless the player asked to see every call.
      t.seats.forEach((s, i) => { if (!g.call.answers[i] && !s.bot && !s.all && !G.usefulCall(g, i, this.cardFor(t))) G.answer(g, i, { type: 'pass' }); });
    }
    this.touch(t); this.broadcast(t); this.tick(t);
  }

  /* ---- timing: computer players and moving the hand along ---- */
  auto(t, i) { const s = t.seats[i]; return s.bot || (!s.socks.size && Date.now() - s.awaySince > AWAY_MS); }
  tick(t) {
    clearTimeout(this.timers.get(t.code)); this.timers.delete(t.code);
    const g = t.game;
    if (!g || g.phase === 'over' || !this.live(t)) return; // nobody is watching: the hand waits
    const pace = PACE[t.opts.pace], level = t.opts.level, card = this.cardFor(t);
    const later = (ms, fn) => this.timers.set(t.code, setTimeout(() => {
      try { fn?.(); } catch (e) { console.error(`Table ${t.code}:`, e); return; }
      fn ? this.after(t) : this.tick(t);
    }, ms));
    const waiting = i => !this.auto(t, i);
    const s4 = [0, 1, 2, 3];
    if (g.phase === 'charleston' || g.phase === 'courtesy') {
      const todo = s4.filter(i => !g.passes[i] && this.auto(t, i));
      if (todo.length) return later(350, () => todo.forEach(i => G.bot.pass(g, i, card, level)));
    } else if (g.phase === 'vote') {
      const people = s4.filter(i => g.votes[i] == null && waiting(i));
      if (!people.length) return later(300, () => { for (const i of s4) if (g.phase === 'vote' && g.votes[i] == null) G.vote(g, i, true); });
    } else if (g.phase === 'turn') {
      if (!waiting(g.turn)) return later(pace, () => G.bot.turn(g, g.turn, card, level));
    } else if (g.phase === 'call') {
      const todo = s4.filter(i => !g.call.answers[i] && this.auto(t, i));
      if (todo.length) return later(10, () => todo.forEach(i => G.bot.answer(g, i, card, level)));
      if (G.callReady(g)) return later(Math.max(0, g.call.at + pace * 0.75 - Date.now()), () => G.resolveCall(g, card));
    }
    if (t.seats.some(s => !s.bot && !s.socks.size)) later(5000); // check again for someone who has wandered off
  }

  /* ---- connections ---- */
  attach(t, token, sock) {
    const s = t.seats.find(x => x.token === token);
    s.socks.add(sock); this.broadcast(t); this.tick(t);
  }
  detach(t, token, sock) {
    const s = t.seats.find(x => x.token === token);
    if (!s || !s.socks.delete(sock)) return;
    if (!s.socks.size) s.awaySince = Date.now();
    this.broadcast(t); this.tick(t);
  }
  broadcast(t) { t.seats.forEach((s, i) => { if (!s.socks.size) return; const msg = JSON.stringify(this.view(t, i)); s.socks.forEach(k => k.send(msg)); }); }
  view(t, me) {
    const g = t.game, over = g?.phase === 'over';
    return {
      type: 'state', code: t.code, you: me, host: t.seats[me].token === t.host, solo: t.solo, opts: t.opts, hand: t.hand, cards: this.playable(),
      cardDef: t.cardDef, allCalls: t.seats[me].all,
      seats: t.seats.map(s => ({ name: s.name, bot: s.bot, here: s.bot || s.socks.size > 0, score: s.score })),
      game: g && {
        phase: g.phase, east: g.east, turn: g.turn, step: g.step, wall: g.wall.length, drew: g.drew,
        hand: g.hands[me], counts: g.hands.map(h => h.length), exposures: g.exposures, discards: g.discards,
        lastDrawn: g.turn === me ? g.lastDrawn : null, received: g.received[me],
        passed: g.passes.map(Boolean), votes: g.votes.map(v => v !== null), stoppedBy: g.stoppedBy ?? null,
        swaps: G.swapsFor(g, me),
        call: g.call && { id: g.call.id, by: g.call.by, options: g.call.answers[me] ? [] : g.call.options[me], waiting: g.call.answers.map(a => !a) },
        result: g.result, log: g.log.slice(-12),
        reveal: over ? g.hands : null,
      },
    };
  }
}
