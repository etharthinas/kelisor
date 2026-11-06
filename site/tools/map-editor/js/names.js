// Checks a name against the Kashovinu (world/language/kashovinu.md) and the
// lexicon. Advisory only: English words and Akeni names may legitimately fail.

const LETTERS = new Set('aeiouksptgzvdrlmnh');
const BEFORE_H = 'kspdt'; // Kh, Sh, Ph, Th, Dh

export function checkName(name, lexicon) {
  const result = { outside: [], known: [], unknown: [] };
  const lower = name.toLowerCase();
  const outside = new Set();
  for (let i = 0; i < lower.length; i++) {
    const c = lower[i];
    if (!/\p{L}/u.test(c)) continue;
    if (!LETTERS.has(c)) outside.add(c);
    else if (c === 'h' && !BEFORE_H.includes(lower[i - 1] || '')) outside.add('h outside Kh/Sh/Ph/Th/Dh');
  }
  result.outside = [...outside];
  for (const word of name.split(/[^\p{L}]+/u).filter(Boolean)) {
    const entry = lexicon.get(word.toLowerCase());
    if (entry) result.known.push(entry.form);
    else result.unknown.push(word);
  }
  return result;
}
