// A card as plain text: "# Section" lines, then one hand per line.
//   FF 2222a 4444b 6666c | 25
//   111a 222a 3333a 4444a / 111a 222a 3333b 4444b | 25 | run | "One or two suits"
import { compileCard } from './engine.js';

export function parseCardText(text) {
  const hands = [], errors = [];
  let section = 'Hands', line = 0;
  String(text).replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, i) => {
    const s = raw.trim();
    if (!s) return;
    if (s[0] === '#') { section = s.slice(1).trim().slice(0, 40) || 'Hands'; line = 0; return; }
    line++;
    const [pattern, ...rest] = s.split('|').map(x => x.trim());
    const h = { section, name: `${section}, line ${line}`, pattern: pattern.replace(/\s+/g, ' '), value: 25, shift: false, concealed: false, note: '' };
    for (const r of rest) {
      if (!r || /^(x|exposed)$/i.test(r)) continue;
      if (/^\d+$/.test(r)) h.value = Math.min(500, Math.max(1, +r));
      else if (/^run$/i.test(r)) h.shift = true;
      else if (/^(c|concealed)$/i.test(r)) h.concealed = true;
      else if (/^".*"$/.test(r)) h.note = r.slice(1, -1).slice(0, 140);
      else h.name = r.slice(0, 40);
    }
    try { compileCard({ hands: [h] }); hands.push(h); }
    catch (e) { errors.push(`line ${i + 1}: ${e.message}`); }
  });
  return { hands, errors };
}

// The League's card year runs from April to March.
export const seasonOf = (d = new Date()) => d.getFullYear() - (d.getMonth() < 3 ? 1 : 0);
