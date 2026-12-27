// A card as plain text: "# Section" lines, then one hand per line.
//   FF 2222a 4444b 6666c | 25 | Even Bouquet
//   FF 1111a 2222b 3333c | 30 | run | concealed
import { compileCard } from './engine.js';

export function parseCardText(text) {
  const hands = [], errors = [];
  let section = 'Hands';
  String(text).split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    if (line[0] === '#') { section = line.slice(1).trim().slice(0, 40) || 'Hands'; return; }
    const [pattern, ...rest] = line.split('|').map(x => x.trim());
    const h = { section, name: '', pattern: pattern.replace(/\s+/g, ' '), value: 25, shift: false, concealed: false };
    for (const r of rest) {
      if (!r || /^(x|exposed)$/i.test(r)) continue;
      if (/^\d+$/.test(r)) h.value = +r;
      else if (/^(run|any run|any number|like|any)$/i.test(r)) h.shift = true;
      else if (/^(c|concealed)$/i.test(r)) h.concealed = true;
      else h.name = r.slice(0, 40);
    }
    try { compileCard({ hands: [h] }); hands.push(h); }
    catch (e) { errors.push(`Line ${i + 1}: ${e.message}`); }
  });
  return { hands, errors };
}

export function cardToText(hands) {
  let last = null;
  return hands.map(h => {
    const head = h.section !== last ? `${last === null ? '' : '\n'}# ${h.section}\n` : '';
    last = h.section;
    return head + [h.pattern, h.value, h.shift && 'run', h.concealed && 'concealed', h.name && !/^Hand \d+$/.test(h.name) && h.name].filter(Boolean).join(' | ');
  }).join('\n');
}

// The League's card year runs from April to March.
export const seasonOf = (d = new Date()) => d.getFullYear() - (d.getMonth() < 3 ? 1 : 0);
