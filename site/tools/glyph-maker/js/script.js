// Naedori script model: the Kashovinu grid, how glyphs compose, how typed keys
// shape into abugida clusters, and stroke geometry. The glyph maker uses it now;
// the wiki can import it later to render lexicon forms in the native script.
//
// Coordinates are editor units, y down. The glyph frame is 120 × 160; the body
// of a letter sits between y=40 and the baseline at y=120. 1 unit = 6.25 font
// units (UPM 1000), so the frame is exactly one em tall.

export const FRAME = { w: 120, h: 160, top: 40, base: 120 };
export const METRICS = { unit: 6.25, base: 120, sb: 6, emptyAdv: 40, spaceAdv: 40 };
const HAIR = 0.14;   // broad-nib hairline, as a fraction of nib width
export const PER = 24; // samples per curve segment

// ---------------------------------------------------------------- the grid

export const COLS = [
  { id: 'akare', god: 'Akare', place: 'back of the mouth' },
  { id: 'osole', god: 'Osole', place: 'sibilant' },
  { id: 'ipime', god: 'Ipime', place: 'lips' },
  { id: 'utune', god: 'Utune', place: 'teeth' },
];
export const ROWS = [
  { id: 'strong',  name: 'Strong',  god: 'Akare', manner: 'voiceless stops' },
  { id: 'strange', name: 'Strange', god: 'Osole', manner: 'voiceless fricatives' },
  { id: 'sweet',   name: 'Sweet',   god: 'Ipime', manner: 'voiced fricatives' },
  { id: 'silent',  name: 'Silent',  god: 'Utune', manner: 'sonorants' },
];
export const GRID = [
  ['k', 's', 'p', 't'],
  ['kh', 'sh', 'ph', 'th'],
  ['g', 'z', 'v', 'dh'],
  ['r', 'l', 'm', 'n'],
];
export const GOD_VOWELS = ['a', 'o', 'i', 'u'];
export const VOWEL_GOD = { a: 'Akare', o: 'Osole', i: 'Ipime', u: 'Utune' };
export const VOWELS = [...GOD_VOWELS, 'e'];
export const CONSONANTS = GRID.flat();
export const LETTERS = [...VOWELS, ...CONSONANTS];

export const isVowel = (l) => VOWELS.includes(l);
export const cap = (l) => l[0].toUpperCase() + l.slice(1);

export function gridPos(letter) {
  for (let r = 0; r < 4; r++) {
    const c = GRID[r].indexOf(letter);
    if (c >= 0) return { r, c };
  }
  return null;
}

// ---------------------------------------------------------------- document

export function emptyDoc() {
  return {
    format: 'kelisor-glyphs',
    version: 1,
    family: 'Naedori',
    pen: { style: 'mono', width: 7, angle: 30 },
    standalone: 'carrier',
    slots: {},
    overrides: {},
    keymap: defaultKeymap(),
  };
}

export function defaultKeymap() {
  const m = {};
  for (const l of LETTERS) m[l] = [l];
  m.dh = ['dh', 'd'];   // "Naedori" is the conventional spelling of Naedhori
  return m;
}

export function normalizeDoc(d) {
  const doc = { ...emptyDoc(), ...d };
  doc.pen = { ...emptyDoc().pen, ...d.pen };
  doc.keymap = { ...defaultKeymap(), ...d.keymap };
  doc.slots ||= {};
  doc.overrides ||= {};
  return doc;
}

// Every drawable slot. Consonant slots are composed from column + row unless
// overridden with a custom drawing.
export function slotGroups(doc) {
  const g = [
    { title: 'Column signs', note: 'place · god of the column', items: COLS.map((c) => ({ id: `col.${c.id}`, label: c.god, sub: c.place })) },
    { title: 'Row marks', note: 'manner · god of the row', items: ROWS.map((r) => ({ id: `row.${r.id}`, label: r.name, sub: r.manner })) },
    { title: 'Vowel marks', note: 'added to a consonant; E is unmarked', items: [
      ...GOD_VOWELS.map((v) => ({ id: `mark.${v}`, label: v.toUpperCase(), sub: VOWEL_GOD[v] })),
      { id: 'mark.none', label: 'No vowel', sub: 'kills the inherent E' },
    ] },
    doc.standalone === 'carrier'
      ? { title: 'Standalone vowels', note: 'carrier + vowel mark; E is the bare carrier', items: [{ id: 'carrier', label: 'Carrier', sub: 'holds a vowel with no consonant' }] }
      : { title: 'Standalone vowels', note: 'used where no consonant precedes', items: VOWELS.map((v) => ({ id: `vowel.${v}`, label: v.toUpperCase(), sub: VOWEL_GOD[v] || 'neutral' })) },
    { title: 'Consonants', note: 'composed: column sign + row mark', items: CONSONANTS.map((c) => ({ id: `cons.${c}`, label: cap(c), sub: doc.overrides[c] ? 'custom form' : 'composed' })) },
  ];
  return g;
}

export function slotTitle(id) {
  const [kind, key] = id.split('.');
  if (kind === 'col') { const c = COLS.find((x) => x.id === key); return [`${c.god} column sign`, `${c.place} · ${GRID.map((r) => cap(r[COLS.indexOf(c)])).join(' ')}`]; }
  if (kind === 'row') { const r = ROWS.find((x) => x.id === key); return [`${r.name} row mark`, `${r.manner}, ${r.god} · ${GRID[ROWS.indexOf(r)].map(cap).join(' ')}`]; }
  if (kind === 'mark') return key === 'none' ? ['No-vowel mark', 'a consonant with no vowel after it, as the r of Aegir'] : [`Vowel mark ${key.toUpperCase()}`, `${VOWEL_GOD[key]} · added to a consonant`];
  if (kind === 'carrier') return ['Vowel carrier', 'bears a vowel mark where no consonant precedes; alone it reads E'];
  if (kind === 'vowel') return [`Standalone ${key.toUpperCase()}`, VOWEL_GOD[key] || 'the neutral vowel'];
  if (kind === 'cons') { const p = gridPos(key); return [`Consonant ${cap(key)}`, `${COLS[p.c].god} column × ${ROWS[p.r].name} row`]; }
  return [id, ''];
}

// ---------------------------------------------------------------- composition

const slot = (doc, id) => doc.slots[id]?.strokes || [];

export function consBase(doc, letter) {
  if (doc.overrides[letter]) return slot(doc, `cons.${letter}`);
  const { r, c } = gridPos(letter);
  return [...slot(doc, `col.${COLS[c].id}`), ...slot(doc, `row.${ROWS[r].id}`)];
}

// g: { type: 'cons', letter, vowel: a|o|i|u|e|none } | { type: 'vowel', letter } | { type: 'slot', id }
export function glyphStrokes(doc, g) {
  if (g.type === 'cons') {
    const base = consBase(doc, g.letter);
    if (!g.vowel || g.vowel === 'e') return base;
    return [...base, ...slot(doc, `mark.${g.vowel}`)];
  }
  if (g.type === 'vowel') {
    if (doc.standalone === 'carrier') return [...slot(doc, 'carrier'), ...(g.letter === 'e' ? [] : slot(doc, `mark.${g.letter}`))];
    return slot(doc, `vowel.${g.letter}`);
  }
  if (g.id.startsWith('cons.')) return consBase(doc, g.id.slice(5));
  return slot(doc, g.id);
}

export function glyphLabel(g) {
  if (g.type === 'vowel') return g.letter.toUpperCase();
  if (g.type === 'cons') return cap(g.letter) + (g.vowel === 'none' ? '·' : g.vowel || 'e');
  return g.id;
}

// ---------------------------------------------------------------- geometry

// A stroke is { pts: [[x, y, corner?], ...], closed?: bool }. Smooth points
// get Catmull-Rom tangents; corner points break the curve.
export function cubics(st) {
  const P = st.pts, n = P.length;
  if (!n) return [];
  if (n === 1) { const [x, y] = P[0]; return [[x, y, x, y, x, y, x, y]]; }
  const closed = st.closed && n > 2;
  const at = (i) => (closed ? P[(i + n) % n] : P[Math.max(0, Math.min(n - 1, i))]);
  const out = [];
  for (let i = 0, segs = closed ? n : n - 1; i < segs; i++) {
    const p0 = at(i), p3 = at(i + 1), pm = at(i - 1), pn = at(i + 2);
    const c1 = p0[2] ? [p0[0] + (p3[0] - p0[0]) / 3, p0[1] + (p3[1] - p0[1]) / 3]
                     : [p0[0] + (p3[0] - pm[0]) / 6, p0[1] + (p3[1] - pm[1]) / 6];
    const c2 = p3[2] ? [p3[0] - (p3[0] - p0[0]) / 3, p3[1] - (p3[1] - p0[1]) / 3]
                     : [p3[0] - (pn[0] - p0[0]) / 6, p3[1] - (pn[1] - p0[1]) / 6];
    out.push([p0[0], p0[1], c1[0], c1[1], c2[0], c2[1], p3[0], p3[1]]);
  }
  return out;
}

export function bezierAt(c, t) {
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, d = 3 * u * t * t, e = t * t * t;
  return [a * c[0] + b * c[2] + d * c[4] + e * c[6], a * c[1] + b * c[3] + d * c[5] + e * c[7]];
}

export function samples(st, per = PER) {
  const cs = cubics(st);
  if (!cs.length) return [];
  if (st.pts.length === 1) return [st.pts[0].slice(0, 2)];
  const out = [cs[0].slice(0, 2)];
  for (const c of cs) for (let k = 1; k <= per; k++) out.push(bezierAt(c, k / per));
  return out;
}

const nibVec = (pen) => {
  const a = (pen.angle * Math.PI) / 180;
  return [(Math.cos(a) * pen.width) / 2, (-Math.sin(a) * pen.width) / 2];
};

// Broad nib: the nib edge swept along the path, as consistently wound quads.
// (build_font.py does the same sweep, so preview and font match.)
export function nibQuads(st, pen) {
  const pts = samples(st);
  const [hx, hy] = nibVec(pen);
  const quads = [];
  if (pts.length === 1) {
    const [x, y] = pts[0], len = Math.hypot(hx, hy) || 1, k = (pen.width * 0.3) / len;
    const px = -hy * k / 2, py = hx * k / 2;
    quads.push([[x - hx - px, y - hy - py], [x + hx - px, y + hy - py], [x + hx + px, y + hy + py], [x - hx + px, y - hy + py]]);
  }
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const q = [[ax - hx, ay - hy], [ax + hx, ay + hy], [bx + hx, by + hy], [bx - hx, by - hy]];
    const area = q.reduce((s, p, j) => { const n = q[(j + 1) % 4]; return s + p[0] * n[1] - n[0] * p[1]; }, 0);
    if (Math.abs(area) < 1e-6) continue;
    quads.push(area < 0 ? q.reverse() : q);
  }
  return quads;
}

const f = (n) => +n.toFixed(2);

export function pathD(st) {
  const cs = cubics(st);
  if (!cs.length) return '';
  if (st.pts.length === 1) { const [x, y] = st.pts[0]; return `M${f(x)} ${f(y)}L${f(x)} ${f(y)}`; }
  let d = `M${f(cs[0][0])} ${f(cs[0][1])}`;
  for (const c of cs) d += `C${f(c[2])} ${f(c[3])} ${f(c[4])} ${f(c[5])} ${f(c[6])} ${f(c[7])}`;
  return st.closed && st.pts.length > 2 ? d + 'Z' : d;
}

// SVG markup for strokes drawn with the pen, in currentColor.
export function inkSVG(strokes, pen) {
  strokes = strokes.filter((s) => s.pts.length);
  if (!strokes.length) return '';
  const d = strokes.map(pathD).join('');
  if (pen.style !== 'nib') {
    return `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${pen.width}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  const q = strokes.flatMap((s) => nibQuads(s, pen)).map((q) => 'M' + q.map((p) => `${f(p[0])} ${f(p[1])}`).join('L') + 'Z').join('');
  return `<path d="${q}" fill="currentColor"/>` +
    `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${f(pen.width * HAIR)}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

export function inkBounds(strokes, pen) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const [x, y] of samples(s)) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  if (x0 === Infinity) return null;
  let ix, iy;
  if (pen.style === 'nib') { const [hx, hy] = nibVec(pen); ix = Math.abs(hx); iy = Math.abs(hy); }
  else ix = iy = pen.width / 2;
  return { x0: x0 - ix, y0: y0 - iy, x1: x1 + ix, y1: y1 + iy };
}

// Horizontal placement of a glyph: shift so ink starts one side-bearing in.
export function glyphMetrics(strokes, pen) {
  const b = inkBounds(strokes, pen);
  if (!b) return { empty: true, adv: METRICS.emptyAdv, dx: 0 };
  return { empty: false, adv: b.x1 - b.x0 + 2 * METRICS.sb, dx: METRICS.sb - b.x0 };
}

// ---------------------------------------------------------------- keymap

// The keymap maps each letter to one or more key sequences. Single keys
// become the font's character map; longer sequences (kh, sh, ...) become
// ligatures. Unmapped case variants fall back to the mapped case.
const swapCase = (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase());
const hex = (c) => c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');

export const letterGlyphName = (l) => (isVowel(l) ? `V_${l}` : `C_${l}`);

export function compileKeymap(km) {
  const single = new Map();
  const conflicts = [];
  for (const l of LETTERS) for (const s of km[l] || []) {
    if ([...s].length !== 1) continue;
    if (single.has(s) && single.get(s) !== l) conflicts.push(`“${s}” is mapped to both ${cap(single.get(s))} and ${cap(l)}`);
    else single.set(s, l);
  }
  const letterTok = (c) => {
    if (single.has(c)) return 'L:' + single.get(c);
    const o = swapCase(c);
    return o !== c && single.has(o) ? 'L:' + single.get(o) : null;
  };
  const parts = new Set();
  for (const l of LETTERS) for (const s of km[l] || []) {
    if ([...s].length < 2) continue;
    for (const c of s) if (!letterTok(c) && !parts.has(swapCase(c))) parts.add(c);
  }
  const tok = (c) => letterTok(c) || (parts.has(c) ? 'P:' + c : parts.has(swapCase(c)) ? 'P:' + swapCase(c) : null);

  const seen = new Map();
  const seqs = [];
  for (const l of LETTERS) for (const s of km[l] || []) {
    if ([...s].length < 2) continue;
    const pat = [...s].map(tok);
    const key = pat.join('|');
    if (seen.has(key)) {
      if (seen.get(key) !== l) conflicts.push(`“${s}” types both ${cap(seen.get(key))} and ${cap(l)}`);
      continue;
    }
    seen.set(key, l);
    seqs.push({ seq: s, pat, letter: l });
  }
  seqs.sort((a, b) => b.pat.length - a.pat.length);

  const glyphOf = (t) => (t[0] === 'L' ? letterGlyphName(t.slice(2)) : `P_${hex(t.slice(2))}`);
  const cmap = {};
  const put = (c, name) => { const cp = c.codePointAt(0); if (!(cp in cmap)) cmap[cp] = name; };
  for (const [c, l] of single) put(c, letterGlyphName(l));
  for (const c of parts) put(c, glyphOf('P:' + c));
  for (const [c, l] of single) put(swapCase(c), letterGlyphName(l));
  for (const c of parts) put(swapCase(c), glyphOf('P:' + c));

  return { tok, seqs, parts: [...parts], conflicts, cmap, glyphOf };
}

// Turn typed text into clusters, exactly as the font's GSUB does:
// 1. sequences → letters (longest first), 2. consonant + vowel → one cluster
// (E leaves the consonant bare), 3. a consonant with no vowel takes the
// no-vowel mark, 4. any other vowel stands alone.
export function shape(text, K) {
  const toks = [...text].map((ch) => (ch === '\n' ? { nl: true } : /\s/.test(ch) ? { sp: true } : { t: K.tok(ch), ch }));
  const items = [];
  for (let i = 0; i < toks.length;) {
    const tk = toks[i];
    if (tk.nl || tk.sp) { items.push(tk); i++; continue; }
    const m = K.seqs.find((s) => s.pat.every((p, j) => toks[i + j]?.t === p));
    if (m) { items.push({ letter: m.letter, src: toks.slice(i, i + m.pat.length).map((x) => x.ch).join('') }); i += m.pat.length; continue; }
    if (tk.t?.[0] === 'L') items.push({ letter: tk.t.slice(2), src: tk.ch });
    else items.push({ unknown: tk.ch });
    i++;
  }
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it.letter) { out.push(it); continue; }
    if (isVowel(it.letter)) { out.push({ g: { type: 'vowel', letter: it.letter }, src: it.src }); continue; }
    const next = items[i + 1];
    if (next?.letter && isVowel(next.letter)) {
      out.push({ g: { type: 'cons', letter: it.letter, vowel: next.letter }, src: it.src + next.src });
      i++;
    } else out.push({ g: { type: 'cons', letter: it.letter, vowel: 'none' }, src: it.src });
  }
  return out;
}

// ---------------------------------------------------------------- font spec

const PART_MARK = [{ pts: [[12, 100, 1], [20, 92, 1], [28, 100, 1], [20, 108, 1]], closed: true }];

function featureFile(K) {
  const L = ['languagesystem DFLT dflt;', 'languagesystem latn dflt;', ''];
  const lookups = [];
  if (K.seqs.length) {
    L.push('lookup SEQ {');
    for (const s of K.seqs) L.push(`  sub ${s.pat.map(K.glyphOf).join(' ')} by ${letterGlyphName(s.letter)};`);
    L.push('} SEQ;', '');
    lookups.push('SEQ');
  }
  L.push('lookup CV {');
  for (const c of CONSONANTS) for (const v of VOWELS) L.push(`  sub C_${c} V_${v} by C_${c}.${v};`);
  L.push('} CV;', '');
  L.push('lookup KILL {', `  sub [${CONSONANTS.map((c) => `C_${c}`).join(' ')}] by [${CONSONANTS.map((c) => `C_${c}.none`).join(' ')}];`, '} KILL;', '');
  lookups.push('CV', 'KILL');
  // Several always-on features, so every major shaper (CoreText, HarfBuzz,
  // DirectWrite) applies the rules even with optional ligatures off.
  for (const ft of ['ccmp', 'rlig', 'liga', 'calt']) L.push(`feature ${ft} {`, ...lookups.map((l) => `  lookup ${l};`), `} ${ft};`);
  return L.join('\n') + '\n';
}

export function fontSpec(doc) {
  const K = compileKeymap(doc.keymap);
  const glyphs = [];
  const add = (name, strokes) => glyphs.push({
    name,
    strokes: strokes.filter((s) => s.pts.length).map((s) => ({ closed: !!s.closed && s.pts.length > 2, dot: s.pts.length === 1, cubics: cubics(s) })),
  });
  for (const v of VOWELS) add(`V_${v}`, glyphStrokes(doc, { type: 'vowel', letter: v }));
  for (const c of CONSONANTS) {
    add(`C_${c}`, glyphStrokes(doc, { type: 'cons', letter: c, vowel: 'e' }));
    for (const v of [...VOWELS, 'none']) add(`C_${c}.${v}`, glyphStrokes(doc, { type: 'cons', letter: c, vowel: v }));
  }
  for (const p of K.parts) add(K.glyphOf('P:' + p), PART_MARK);
  return { family: doc.family || 'Naedori', pen: doc.pen, metrics: METRICS, glyphs, cmap: K.cmap, fea: featureFile(K) };
}

export const fontFileName = (family) => (family || 'Naedori').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.ttf';
