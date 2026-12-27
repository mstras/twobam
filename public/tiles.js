import { GLYPHS } from '/glyphs.js';
import { kindName, FLOWER, JOKER } from '/shared/engine.js';
const INK = '#20304F', RED = '#C4302B', GREEN = '#1B7747', BLUE = '#1D5CA6', GOLD = '#D98A1E';
const glyph = (ch, x, y, size, fill) => `<path fill="${fill}" transform="translate(${x} ${y}) scale(${size / 100})" d="${GLYPHS[ch]}"/>`;
const text = (s, x, y, size, fill, anchor = 'middle', fam = "'Hanken Grotesk',sans-serif", w = 800) => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" font-family="${fam}" font-weight="${w}">${s}</text>`;

const L = 17, C = 30, R = 43;
const DOTS = [
  [[30, 40, 15]],
  [[30, 28, 8.5], [30, 52, 8.5]],
  [[17, 27, 7.5], [30, 40, 7.5], [43, 53, 7.5]],
  [[19, 29, 8], [41, 29, 8], [19, 51, 8], [41, 51, 8]],
  [[18, 28, 7], [42, 28, 7], [30, 40, 7], [18, 52, 7], [42, 52, 7]],
  [[21, 26, 6.6], [39, 26, 6.6], [21, 40.5, 6.6], [39, 40.5, 6.6], [21, 55, 6.6], [39, 55, 6.6]],
  [[17, 23, 5], [29, 28, 5], [41, 33, 5], [21, 44, 5.4], [39, 44, 5.4], [21, 56, 5.4], [39, 56, 5.4]],
  [[22, 23, 5], [38, 23, 5], [22, 34.4, 5], [38, 34.4, 5], [22, 45.8, 5], [38, 45.8, 5], [22, 57.2, 5], [38, 57.2, 5]],
  [L, C, R].flatMap(x => [26, 40, 54].map(y => [x, y, 5.6])),
];
const dot = ([x, y, r], c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/><circle cx="${x}" cy="${y}" r="${r * .66}" fill="none" stroke="#FFFDF5" stroke-width="${Math.max(1, r * .16)}"/><circle cx="${x}" cy="${y}" r="${r * .26}" fill="#FFFDF5"/>`;
const stick = (x, y, h, c, rot = 0) => `<g transform="rotate(${rot} ${x} ${y})"><rect x="${x - 2.9}" y="${y - h / 2}" width="5.8" height="${h}" rx="2.6" fill="${c}"/><path d="M${x - 3.9} ${y}h7.8" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/><path d="M${x} ${y - h / 2 + 3}v${h / 2 - 6}M${x} ${y + 3}v${h / 2 - 6}" stroke="#FFFDF5" stroke-width="1.1" stroke-linecap="round" opacity=".8"/></g>`;
const row = (xs, y, h, cs) => xs.map((x, i) => stick(x, y, h, Array.isArray(cs) ? cs[i] : cs)).join('');
const BAMS = [
  // the 1 Bam is a bird
  `<g stroke-linecap="round" fill="none"><path d="M27 47c-9 1-15 7-17 15M28 49c-6 3-9 8-9 14M30 50c-2 4-3 8-1 13" stroke="${BLUE}" stroke-width="3.4"/></g><path d="M44 22c-7-3-13 1-13 8 0 5-9 7-9 15 0 5 5 8 11 7 9-1 13-8 12-16-.4-4 1.5-6 1.5-9z" fill="${GREEN}"/><path d="M45 23l8 3.5-8 2.5z" fill="${GOLD}"/><circle cx="40.5" cy="26" r="1.9" fill="#fff"/><path d="M27 41c5-1 10-4 12-9 2 8-3 15-11 15z" fill="${RED}"/><path d="M38 21c-1-4 1-6 3-7M41 21c1-3 3-4 5-4" stroke="${RED}" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M34 52v9M39 50v11" stroke="${GOLD}" stroke-width="2" stroke-linecap="round"/>`,
  row([30], 28, 20, GREEN) + row([30], 52, 20, BLUE),
  row([30], 28, 20, BLUE) + row([20, 40], 52, 20, GREEN),
  row([20, 40], 28, 20, [BLUE, GREEN]) + row([20, 40], 52, 20, [GREEN, BLUE]),
  row([18, 42], 28, 19, [GREEN, BLUE]) + row([30], 40, 19, RED) + row([18, 42], 52, 19, [BLUE, GREEN]),
  row([18, 30, 42], 28, 20, GREEN) + row([18, 30, 42], 52, 20, BLUE),
  row([36], 23, 13, RED) + row([18, 30, 42], 39, 14, [GREEN, BLUE, GREEN]) + row([18, 30, 42], 55, 14, [GREEN, BLUE, GREEN]),
  row([18, 30, 42], 24, 13, GREEN) + row([24, 36], 39.5, 13, BLUE) + row([18, 30, 42], 55, 13, GREEN),
  [24, 39.5, 55].map(y => row([18, 30, 42], y, 13, [RED, BLUE, GREEN])).join(''),
];
const NUM = '一二三四五六七八九';
const petals = (cx, cy, n, r, len, c) => Array.from({ length: n }, (_, i) => `<ellipse cx="${cx}" cy="${cy - len}" rx="${r}" ry="${r * 1.3}" fill="${c}" transform="rotate(${i * 360 / n} ${cx} ${cy})"/>`).join('');

function art(k) {
  if (k < 9) return BAMS[k];
  if (k < 18) return glyph(NUM[k - 9], 18, 12, 25, INK) + glyph('萬', 16, 35, 28, RED);
  if (k < 27) { const n = k - 17; return DOTS[n - 1].map((d, i) => dot(d, n === 1 ? BLUE : n === 7 ? (i < 3 ? GREEN : RED) : [BLUE, RED, GREEN, BLUE, RED][n > 5 ? (i > (n === 6 ? 1 : 3) ? 1 : 0) : i % 3])).join(''); }
  if (k < 31) return text('NEWS'[k - 27], 30, 47, 42, INK, 'middle', "Caprasimo,serif", 400);
  if (k === 31) return glyph('中', 8, 14, 44, RED);
  if (k === 32) return glyph('發', 8, 14, 44, GREEN);
  if (k === 33) return `<rect x="13" y="14" width="34" height="46" rx="3" fill="none" stroke="${BLUE}" stroke-width="4"/><rect x="19.5" y="20.5" width="21" height="33" rx="1.5" fill="none" stroke="${BLUE}" stroke-width="1.6"/>`;
  if (k === FLOWER) return `<path d="M30 40c1 9 0 15-3 21M29 54c5-6 10-6 13-5-2 5-7 7-13 5z" stroke="${GREEN}" stroke-width="2.6" fill="${GREEN}" stroke-linecap="round"/><path d="M30 40c1 9 0 15-3 21" stroke="${GREEN}" stroke-width="2.6" fill="none"/>${petals(30, 32, 6, 6.5, 10, '#D8456B')}<circle cx="30" cy="32" r="6" fill="${GOLD}"/>`;
  return `<path d="M13 52C9 40 9 30 15 22c4 5 7 9 9 15 0-10 2-18 6-24 4 6 6 14 6 24 2-6 5-10 9-15 6 8 6 18 2 30z" fill="${RED}"/><path d="M30 13c4 6 6 14 6 24 2-6 5-10 9-15 6 8 6 18 2 30H30z" fill="${BLUE}"/><rect x="12" y="50" width="36" height="8" rx="4" fill="${GOLD}"/><g fill="${GOLD}"><circle cx="15" cy="21" r="4"/><circle cx="30" cy="12" r="4"/><circle cx="45" cy="21" r="4"/></g>`;
}
const LABELS = ['North', 'East', 'West', 'South', 'Red', 'Green', 'White', 'Flower', 'Joker'];
const label = k => (k < 27 ? `${k % 9 + 1} ${['Bam', 'Crak', 'Dot'][Math.floor(k / 9)]}` : LABELS[k - 27]);
const color = k => (k < 27 ? [GREEN, RED, BLUE][Math.floor(k / 9)] : k === 31 ? RED : k === 32 ? GREEN : k === 33 ? BLUE : INK);

export function installSprite(el) {
  let s = '<svg width="0" height="0">';
  for (let k = 0; k < 36; k++) s += `<symbol id="k${k}" viewBox="0 0 60 80"><g style="transform:var(--art,none);transform-origin:30px 40px">${art(k)}${k < 27 ? text(k % 9 + 1, 4.5, 16, 16, color(k), 'start') : ''}</g><g style="opacity:var(--lab,1)">${text(label(k), 30, 75.5, 12.5, color(k), 'middle', "'Hanken Grotesk',sans-serif", 750)}</g></symbol>`;
  el.innerHTML = s + '</svg>';
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// opts: cls, act (makes it a button), data, label, pressed, disabled, style
export function tile(k, o = {}) {
  const name = esc(o.label || kindName(k)), data = Object.entries(o.data || {}).map(([a, b]) => ` data-${a}="${b}"`).join('');
  const inner = `<svg viewBox="0 0 60 80" aria-hidden="true"><use href="#k${k}"/></svg>`;
  return o.act
    ? `<button type="button" class="t ${o.cls || ''}" data-act="${o.act}"${data} aria-label="${name}"${o.pressed != null ? ` aria-pressed="${o.pressed}"` : ''}${o.disabled ? ' disabled' : ''}>${inner}</button>`
    : `<span class="t ${o.cls || ''}"${data} role="img" aria-label="${name}" title="${name}">${inner}</span>`;
}
export const back = (cls = '') => `<span class="t back ${cls}" aria-hidden="true"></span>`;
