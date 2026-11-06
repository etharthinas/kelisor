import {
  FRAME, PER, COLS, ROWS, GRID, VOWELS, GOD_VOWELS, VOWEL_GOD, CONSONANTS, cap, gridPos,
  emptyDoc, normalizeDoc, defaultKeymap, slotGroups, slotTitle, consBase, glyphStrokes, glyphLabel,
  inkSVG, samples, glyphMetrics, compileKeymap, shape, fontSpec, fontFileName,
} from './script.js';

const DRAFT_KEY = 'kelisor-glyphs-draft';
const VIEW = { x: -12, y: -8, w: 144, h: 176 };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clone = (x) => JSON.parse(JSON.stringify(x));

const S = {
  doc: emptyDoc(),
  slot: 'col.akare',
  tool: 'draw',
  sel: null,          // { s: stroke index, p: point index | null }
  drawing: null,      // index of the stroke being drawn
  hover: null,
  drag: null,
  ghost: { row: 'strong', col: 'akare', cons: 'k', mark: 'a' },
  snap: true,
  step: 5,
  undo: [],
  redo: [],
  server: false,
  saveTimer: null,
  font: null,         // { family, file } once a TTF is loaded
  outMode: 'live',
  outSize: 56,
};

// ---------------------------------------------------------------- slot access

const consLetter = () => (S.slot.startsWith('cons.') ? S.slot.slice(5) : null);
const editable = () => { const c = consLetter(); return !c || !!S.doc.overrides[c]; };
function strokes(create = false) {
  const s = S.doc.slots[S.slot];
  if (s) return s.strokes;
  if (!create) return [];
  return (S.doc.slots[S.slot] = { strokes: [] }).strokes;
}
const slotIds = () => slotGroups(S.doc).flatMap((g) => g.items.map((i) => i.id));

function selectSlot(id) {
  finishDrawing();
  S.slot = id;
  S.sel = null;
  const c = id.startsWith('cons.') && id.slice(5);
  if (c) { const p = gridPos(c); S.ghost.row = ROWS[p.r].id; S.ghost.col = COLS[p.c].id; }
  refresh(true);
}

// ---------------------------------------------------------------- history & saving

function checkpoint() {
  S.undo.push(JSON.stringify(S.doc));
  if (S.undo.length > 300) S.undo.shift();
  S.redo = [];
}
function restore(from, to) {
  if (!from.length) return;
  to.push(JSON.stringify(S.doc));
  S.doc = JSON.parse(from.pop());
  S.drawing = null;
  S.sel = null;
  if (!slotIds().includes(S.slot)) S.slot = 'col.akare';
  renderAll();
  scheduleSave();
}

function changed() {
  refresh();
  scheduleSave();
}

function setSaveState(text, warn = false) {
  const el = $('#save-state');
  el.textContent = text;
  el.classList.toggle('warn', warn);
}

function scheduleSave() {
  setSaveState('Unsaved…');
  clearTimeout(S.saveTimer);
  S.saveTimer = setTimeout(save, 700);
}

async function save() {
  clearTimeout(S.saveTimer);
  const body = JSON.stringify(S.doc);
  try { localStorage.setItem(DRAFT_KEY, body); } catch {}
  if (!S.server) return setSaveState('Saved in browser only', true);
  try {
    const r = await fetch('/api/glyphs', { method: 'PUT', body });
    if (!r.ok) throw new Error(await r.text());
    setSaveState('Saved');
  } catch (e) {
    setSaveState('Save failed: kept in browser', true);
    console.error(e);
  }
}

async function load() {
  let data = null;
  try {
    const r = await fetch('/api/glyphs');
    S.server = r.ok || r.status === 404;
    if (r.ok) data = await r.json();
  } catch { S.server = false; }
  if (!data) { try { data = JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch {} }
  S.doc = normalizeDoc(data || emptyDoc());
  setSaveState(S.server ? (data ? 'Saved' : 'New glyph set') : 'No server: saving in browser', !S.server);
  if (S.server) loadFont(true);
}

// ---------------------------------------------------------------- geometry helpers

function toSvg(e) {
  const svg = $('#canvas');
  const pt = svg.createSVGPoint();
  pt.x = e.clientX; pt.y = e.clientY;
  const p = pt.matrixTransform(svg.getScreenCTM().inverse());
  return [p.x, p.y];
}
const pxPerUnit = () => $('#canvas').getBoundingClientRect().width / VIEW.w;
const tol = () => 7 / pxPerUnit();
const round = (v, s) => Math.round(v / s) * s;
const snap = ([x, y]) => (S.snap ? [round(x, S.step), round(y, S.step)] : [round(x, 0.5), round(y, 0.5)]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function hitPoint(p) {
  const st = strokes(), t = tol();
  for (let s = st.length - 1; s >= 0; s--)
    for (let i = 0; i < st[s].pts.length; i++) if (dist(p, st[s].pts[i]) < t) return { s, p: i };
  return null;
}
function hitStroke(p) {
  const st = strokes(), t = tol() + S.doc.pen.width / 2;
  let best = null;
  st.forEach((stroke, s) => samples(stroke).forEach((q, i) => {
    const d = dist(p, q);
    if (d < t && (!best || d < best.d)) best = { s, i, d };
  }));
  return best;
}

// ---------------------------------------------------------------- drawing

function finishDrawing() {
  if (S.drawing == null) return;
  const st = strokes();
  if (st[S.drawing] && !st[S.drawing].pts.length) st.splice(S.drawing, 1);
  S.drawing = null;
}

function onDown(e) {
  if (e.button !== 0) return;
  const svg = $('#canvas');
  const p = toSvg(e);
  if (!editable()) return hint('This consonant is composed from its column sign and row mark. Edit those parts, or make a custom form.');
  if (S.tool === 'draw') {
    const sp = snap(p);
    const pt = e.shiftKey ? [...sp, 1] : sp;
    const st = strokes(true);
    if (S.drawing != null) {
      const cur = st[S.drawing];
      if (cur.pts.length >= 3 && dist(sp, cur.pts[0]) < tol()) {
        checkpoint(); cur.closed = true; finishDrawing(); return changed();
      }
      if (dist(sp, cur.pts.at(-1)) < 0.01) { finishDrawing(); return changed(); }
      checkpoint();
      cur.pts.push(pt);
    } else {
      checkpoint();
      st.push({ pts: [pt] });
      S.drawing = st.length - 1;
    }
    S.sel = { s: S.drawing, p: null };
    return changed();
  }
  // edit
  const hp = hitPoint(p);
  if (hp) {
    if (e.altKey) {
      checkpoint();
      const q = strokes()[hp.s].pts[hp.p];
      if (q[2]) q.length = 2; else q[2] = 1;
      S.sel = hp;
      return changed();
    }
    S.sel = hp;
    S.drag = { kind: 'pt', start: snap(p), moved: false };
  } else {
    const hs = hitStroke(p);
    if (hs) {
      S.sel = { s: hs.s, p: null };
      S.drag = { kind: 'stroke', start: snap(p), orig: clone(strokes()[hs.s].pts), moved: false };
    } else S.sel = null;
  }
  svg.setPointerCapture(e.pointerId);
  refreshEditor();
}

function onMove(e) {
  const p = toSvg(e);
  S.hover = snap(p);
  const d = S.drag;
  if (d) {
    const sp = snap(p);
    if (!d.moved && dist(sp, d.start) < 0.01) return;
    if (!d.moved) { checkpoint(); d.moved = true; }
    const st = strokes()[S.sel.s];
    if (d.kind === 'pt') {
      const q = st.pts[S.sel.p];
      q[0] = sp[0]; q[1] = sp[1];
    } else {
      const dx = sp[0] - d.start[0], dy = sp[1] - d.start[1];
      st.pts = d.orig.map((q) => [q[0] + dx, q[1] + dy, ...q.slice(2)]);
    }
    return refresh();
  }
  refreshEditor();
}

function onUp() {
  if (S.drag?.moved) scheduleSave();
  S.drag = null;
}

function onDblClick(e) {
  if (S.tool !== 'edit' || !editable()) return;
  const p = toSvg(e);
  if (hitPoint(p)) return;
  const hs = hitStroke(p);
  if (!hs) return;
  const st = strokes()[hs.s];
  const segs = st.closed && st.pts.length > 2 ? st.pts.length : st.pts.length - 1;
  const seg = Math.min(Math.max(0, Math.floor((hs.i - 1) / PER)), segs - 1);
  checkpoint();
  st.pts.splice(seg + 1, 0, snap(p));
  S.sel = { s: hs.s, p: seg + 1 };
  changed();
}

function deleteSelection() {
  const st = strokes();
  if (S.drawing != null) {
    checkpoint();
    st[S.drawing].pts.pop();
    if (!st[S.drawing].pts.length) { st.splice(S.drawing, 1); S.drawing = null; S.sel = null; }
    return changed();
  }
  if (!S.sel) return;
  checkpoint();
  if (S.sel.p != null) {
    const s = st[S.sel.s];
    s.pts.splice(S.sel.p, 1);
    if (s.pts.length < 3) delete s.closed;
    if (!s.pts.length) st.splice(S.sel.s, 1);
  } else st.splice(S.sel.s, 1);
  S.sel = null;
  changed();
}

function nudge(dx, dy) {
  if (!S.sel || !editable()) return;
  const s = strokes()[S.sel.s];
  if (!s) return;
  checkpoint();
  const move = (q) => { q[0] += dx; q[1] += dy; };
  if (S.sel.p != null) move(s.pts[S.sel.p]); else s.pts.forEach(move);
  changed();
}

// ---------------------------------------------------------------- rendering

const thumb = (strs, cls = 'thumb') => `<svg class="${cls}" viewBox="0 0 ${FRAME.w} ${FRAME.h}">${inkSVG(strs, S.doc.pen)}</svg>`;
let hintText = '';
function hint(t) { hintText = t; $('#hint').textContent = t; }

function ghostStrokes() {
  const [kind, key] = S.slot.split('.');
  const d = S.doc;
  if (kind === 'col') return d.slots[`row.${S.ghost.row}`]?.strokes || [];
  if (kind === 'row') return d.slots[`col.${S.ghost.col}`]?.strokes || [];
  if (kind === 'mark') return consBase(d, S.ghost.cons);
  if (kind === 'carrier') return d.slots[`mark.${S.ghost.mark}`]?.strokes || [];
  if (kind === 'cons' && d.overrides[key]) {
    const p = gridPos(key);
    return [...(d.slots[`col.${COLS[p.c].id}`]?.strokes || []), ...(d.slots[`row.${ROWS[p.r].id}`]?.strokes || [])];
  }
  return [];
}

function renderEditor() {
  const svg = $('#canvas');
  svg.classList.toggle('draw', S.tool === 'draw' && editable());
  const r = 1.2 * Math.max(1, 3.2 / pxPerUnit());
  let h = `<defs><pattern id="grid" width="${S.step}" height="${S.step}" patternUnits="userSpaceOnUse">` +
    `<circle cx="0" cy="0" r="0.35" fill="#3a3632"/></pattern></defs>`;
  if (S.snap) h += `<rect x="${VIEW.x}" y="${VIEW.y}" width="${VIEW.w}" height="${VIEW.h}" fill="url(#grid)"/>`;
  h += `<rect class="frame" x="0" y="0" width="${FRAME.w}" height="${FRAME.h}"/>`;
  h += `<line class="center-line" x1="${FRAME.w / 2}" y1="0" x2="${FRAME.w / 2}" y2="${FRAME.h}"/>`;
  h += `<line class="guide" x1="${VIEW.x}" y1="${FRAME.top}" x2="${VIEW.x + VIEW.w}" y2="${FRAME.top}"/>`;
  h += `<line class="guide base" x1="${VIEW.x}" y1="${FRAME.base}" x2="${VIEW.x + VIEW.w}" y2="${FRAME.base}"/>`;
  h += `<text class="guide-label" x="${FRAME.w + 1}" y="${FRAME.top - 1}">top</text>`;
  h += `<text class="guide-label" x="${FRAME.w + 1}" y="${FRAME.base - 1}">base</text>`;
  h += `<g class="ghost">${inkSVG(ghostStrokes(), S.doc.pen)}</g>`;

  if (!editable()) {
    h += `<g class="composed">${inkSVG(consBase(S.doc, consLetter()), S.doc.pen)}</g>`;
  } else {
    const st = strokes();
    h += `<g>${inkSVG(st, S.doc.pen)}</g>`;
    st.forEach((s, i) => {
      const sel = S.sel?.s === i || S.drawing === i;
      const d = samples(s).map((q, j) => `${j ? 'L' : 'M'}${q[0].toFixed(2)} ${q[1].toFixed(2)}`).join('');
      h += `<path class="skel${sel ? ' sel' : ''}" d="${d}${s.closed && s.pts.length > 2 ? 'Z' : ''}"/>`;
    });
    st.forEach((s, i) => s.pts.forEach((q, j) => {
      const cls = ['pt'];
      if (q[2]) cls.push('corner');
      if (S.sel?.s === i && S.sel.p === j) cls.push('sel');
      if (S.drawing === i && j === 0 && s.pts.length >= 3) cls.push('first');
      h += q[2]
        ? `<rect class="${cls.join(' ')}" x="${q[0] - r}" y="${q[1] - r}" width="${2 * r}" height="${2 * r}"/>`
        : `<circle class="${cls.join(' ')}" cx="${q[0]}" cy="${q[1]}" r="${r}"/>`;
    }));
    if (S.tool === 'draw' && S.hover) {
      if (S.drawing != null) {
        const last = st[S.drawing].pts.at(-1);
        h += `<line class="rubber" x1="${last[0]}" y1="${last[1]}" x2="${S.hover[0]}" y2="${S.hover[1]}"/>`;
      }
      h += `<circle class="cursor" cx="${S.hover[0]}" cy="${S.hover[1]}" r="${r * 0.6}"/>`;
    }
  }
  svg.innerHTML = h;

  if (!editable()) hint('Composed from its column sign and row mark (blue: none). Edit those parts, or make a custom form to break the pattern.');
  else if (S.tool === 'draw') hint(S.drawing != null
    ? 'Click to add points · Shift-click for a corner · click the green point to close · click the last point again or Enter to finish'
    : 'Click to start a stroke · Shift-click for a corner point · one click + Enter makes a dot');
  else hint('Drag points or strokes · Alt-click a point: corner/smooth · double-click a stroke to insert a point · ⌫ deletes · C opens/closes');
}

function renderSlots() {
  let h = '';
  for (const g of slotGroups(S.doc)) {
    h += `<div class="group"><h3>${g.title}</h3><div class="note">${g.note}</div>`;
    for (const it of g.items) {
      const strs = glyphStrokes(S.doc, { type: 'slot', id: it.id });
      const custom = it.id.startsWith('cons.') && S.doc.overrides[it.id.slice(5)];
      h += `<button class="slot${it.id === S.slot ? ' on' : ''}" data-slot="${it.id}">${thumb(strs)}` +
        `<span><b>${esc(it.label)}</b><small>${esc(it.sub)}</small></span>${custom ? '<span class="badge">custom</span>' : ''}</button>`;
    }
    h += '</div>';
  }
  $('#slots').innerHTML = h;
  $('#slots .slot.on')?.scrollIntoView({ block: 'nearest' });
}

function renderHead() {
  const [title, sub] = slotTitle(S.slot);
  $('#slot-title').textContent = title;
  $('#slot-sub').textContent = sub;
  const [kind, key] = S.slot.split('.');
  const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
  let g = '';
  if (kind === 'col') g = `Shown with <select data-ghost="row">${opt(ROWS.map((r) => [r.id, `${r.name} row mark`]), S.ghost.row)}</select>`;
  if (kind === 'row') g = `Shown with <select data-ghost="col">${opt(COLS.map((c) => [c.id, `${c.god} column sign`]), S.ghost.col)}</select>`;
  if (kind === 'mark') g = `Shown on <select data-ghost="cons">${opt(CONSONANTS.map((c) => [c, cap(c)]), S.ghost.cons)}</select>`;
  if (kind === 'carrier') g = `Shown with <select data-ghost="mark">${opt(GOD_VOWELS.map((v) => [v, `${v.toUpperCase()} mark`]), S.ghost.mark)}</select>`;
  if (kind === 'cons' && S.doc.overrides[key]) g = '<span class="muted small">Blue: the composed form</span>';
  $('#ghost-pick').innerHTML = g;
  let a = '';
  if (kind === 'cons') a = S.doc.overrides[key]
    ? '<button data-act="revert">Return to composed</button>'
    : '<button data-act="custom">Make a custom form</button>';
  $('#slot-actions').innerHTML = a;
}

function usesFor(id) {
  const [kind, key] = id.split('.');
  const C = (letter, vowel) => ({ g: { type: 'cons', letter, vowel }, slot: `cons.${letter}` });
  if (kind === 'col') { const c = COLS.findIndex((x) => x.id === key); return GRID.map((row) => C(row[c], 'e')); }
  if (kind === 'row') { const r = ROWS.findIndex((x) => x.id === key); return GRID[r].map((l) => C(l, 'e')); }
  if (kind === 'mark') {
    const u = CONSONANTS.map((l) => C(l, key));
    if (key !== 'none' && S.doc.standalone === 'carrier') u.unshift({ g: { type: 'vowel', letter: key }, slot: 'carrier' });
    return u;
  }
  if (kind === 'carrier') return VOWELS.map((v) => ({ g: { type: 'vowel', letter: v }, slot: v === 'e' ? 'carrier' : `mark.${v}` }));
  if (kind === 'vowel') return [{ g: { type: 'vowel', letter: key }, slot: id }];
  if (kind === 'cons') return [...VOWELS, 'none'].map((v) => C(key, v));
  return [];
}

function renderUses() {
  $('#uses').innerHTML = usesFor(S.slot).map((u) =>
    `<button class="use" data-slot="${u.slot}" title="${esc(glyphLabel(u.g))}">${thumb(glyphStrokes(S.doc, u.g))}<span>${esc(glyphLabel(u.g))}</span></button>`).join('');
}

function renderTable() {
  let h = '<table><tr><th></th>' + COLS.map((c) => `<th title="${c.place}">${c.god}</th>`).join('') + '</tr>';
  ROWS.forEach((r, ri) => {
    h += `<tr><th class="row" title="${r.manner}">${r.name}</th>`;
    GRID[ri].forEach((l) => {
      const id = `cons.${l}`;
      h += `<td><button data-slot="${id}" class="${S.slot === id ? 'on' : ''}">${thumb(consBase(S.doc, l))}<span class="lbl">${cap(l)}</span></button></td>`;
    });
    h += '</tr>';
  });
  h += '<tr><th class="row">Vowels</th><td colspan="4"><div style="display:grid;grid-template-columns:repeat(5,1fr);gap:2px">';
  for (const v of VOWELS) {
    const id = S.doc.standalone === 'carrier' ? (v === 'e' ? 'carrier' : `mark.${v}`) : `vowel.${v}`;
    h += `<button data-slot="${id}" title="${VOWEL_GOD[v] || 'neutral'}">${thumb(glyphStrokes(S.doc, { type: 'vowel', letter: v }))}<span class="lbl">${v.toUpperCase()}</span></button>`;
  }
  $('#table').innerHTML = h + '</div></td></tr></table>';
}

function renderPen() {
  const p = S.doc.pen;
  $('#pen').innerHTML = `
    <label class="field"><span>Pen</span><select id="pen-style">
      <option value="mono"${p.style === 'mono' ? ' selected' : ''}>Monoline (even width)</option>
      <option value="nib"${p.style === 'nib' ? ' selected' : ''}>Broad nib (thick/thin)</option></select></label>
    <label class="field"><span>Width</span><input id="pen-width" type="range" min="1" max="24" step="0.5" value="${p.width}"><output>${p.width}</output></label>
    <label class="field"${p.style === 'nib' ? '' : ' hidden'}><span>Nib angle</span><input id="pen-angle" type="range" min="-90" max="90" step="1" value="${p.angle}"><output>${p.angle}°</output></label>
    <label class="field"><span>Grid</span><input id="snap" type="checkbox"${S.snap ? ' checked' : ''}> snap
      <select id="step" style="width:auto">${[2.5, 5, 10].map((s) => `<option${s === S.step ? ' selected' : ''}>${s}</option>`).join('')}</select></label>
    <p class="muted small">The pen applies to every glyph, so the whole script shares one hand.</p>`;
  let armed = false;
  const live = (sel, apply) => {
    const el = $(sel);
    el.addEventListener('input', () => { if (!armed) { checkpoint(); armed = true; } apply(el); el.nextElementSibling && (el.nextElementSibling.textContent = el.value + (sel === '#pen-angle' ? '°' : '')); changed(); });
    el.addEventListener('change', () => { armed = false; });
  };
  live('#pen-width', (el) => (S.doc.pen.width = +el.value));
  live('#pen-angle', (el) => (S.doc.pen.angle = +el.value));
  $('#pen-style').onchange = (e) => { checkpoint(); S.doc.pen.style = e.target.value; renderPen(); changed(); };
  $('#snap').onchange = (e) => { S.snap = e.target.checked; refreshEditor(); };
  $('#step').onchange = (e) => { S.step = +e.target.value; refreshEditor(); };
}

function renderKeymap() {
  const K = compileKeymap(S.doc.keymap);
  const order = [...VOWELS, ...CONSONANTS];
  $('#keymap').innerHTML = order.map((l) => `<label class="key"><span class="kt" data-letter="${l}"></span><b>${cap(l)}</b>` +
    `<input data-letter="${l}" value="${esc((S.doc.keymap[l] || []).join(' '))}" spellcheck="false" autocomplete="off"></label>`).join('');
  $('#key-conflicts').innerHTML = K.conflicts.map(esc).join('<br>');
  refreshKeyThumbs();
}

function refreshKeyThumbs() {
  document.querySelectorAll('#keymap .kt').forEach((el) => {
    const l = el.dataset.letter;
    el.innerHTML = thumb(glyphStrokes(S.doc, VOWELS.includes(l) ? { type: 'vowel', letter: l } : { type: 'cons', letter: l, vowel: 'e' }));
  });
}

function renderFont() {
  const d = S.doc;
  const file = fontFileName(d.family);
  $('#font').innerHTML = `
    <label class="field"><span>Family</span><input id="family" value="${esc(d.family)}" spellcheck="false"></label>
    <label class="field"><span>Standalone vowels</span><select id="standalone">
      <option value="carrier"${d.standalone === 'carrier' ? ' selected' : ''}>Carrier + vowel mark</option>
      <option value="drawn"${d.standalone === 'drawn' ? ' selected' : ''}>Five separate letters</option></select></label>
    <button id="btn-font-2" class="primary" style="width:100%">Build ${esc(file)}</button>
    <div id="font-status" class="status muted">${S.server ? `Writes <code>world/language/script/${esc(file)}</code>` : 'Start the glyph server to build fonts: <code>npm run glyphs</code> in <code>site/</code>.'}</div>
    <p class="muted small" style="margin-top:8px">Install the TTF (double-click it on a Mac), pick the font in any app, and type with the keymap above. The font joins vowels onto consonants, leaves a consonant bare before <code>e</code>, and adds the no-vowel mark when no vowel follows.</p>`;
  $('#family').onchange = (e) => { checkpoint(); d.family = e.target.value.trim() || 'Naedori'; renderFont(); scheduleSave(); };
  $('#standalone').onchange = (e) => {
    checkpoint();
    d.standalone = e.target.value;
    if (S.slot === 'carrier' || S.slot.startsWith('vowel.')) S.slot = d.standalone === 'carrier' ? 'carrier' : 'vowel.a';
    renderAll();
    scheduleSave();
  };
  $('#btn-font-2').onclick = buildFont;
}

function fontStatus(text, cls = 'muted') {
  const el = $('#font-status');
  if (el) { el.className = `status ${cls}`; el.textContent = text; }
}

// The typing pad: romanized keys in, Naedori out.
function renderOut() {
  const out = $('#out');
  document.querySelectorAll('#out-mode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === S.outMode));
  const text = $('#typed').value;
  if (S.outMode === 'font') {
    if (!S.font) { out.innerHTML = '<p class="muted">No font built yet. Press <b>Build TTF</b>.</p>'; return; }
    out.innerHTML = `<div class="font-out" style="font-family:'${S.font.family}';font-size:${S.outSize}px">${esc(text)}</div>`;
    return;
  }
  const K = compileKeymap(S.doc.keymap);
  const items = shape(text, K);
  const scale = S.outSize / FRAME.h;
  const avail = Math.max(200, (out.clientWidth - 28) / scale);
  const LH = FRAME.h * 0.95;
  const SPACE = 40;
  // measure clusters
  const boxes = items.map((it) => {
    if (it.nl) return { nl: true };
    if (it.sp) return { sp: true, adv: SPACE };
    if (it.unknown) return { unknown: it.unknown, adv: 50 };
    const strs = glyphStrokes(S.doc, it.g);
    const m = glyphMetrics(strs, S.doc.pen);
    return { strs, ...m, label: glyphLabel(it.g) };
  });
  // greedy word wrap
  let x = 0, y = 0, maxX = 0, h = '';
  const words = [];
  let cur = [];
  for (const b of boxes) {
    if (b.nl || b.sp) { if (cur.length) words.push(cur); cur = []; words.push([b]); } else cur.push(b);
  }
  if (cur.length) words.push(cur);
  for (const w of words) {
    if (w[0].nl) { x = 0; y += LH; continue; }
    const width = w.reduce((s, b) => s + b.adv, 0);
    if (!w[0].sp && x > 0 && x + width > avail) { x = 0; y += LH; }
    if (w[0].sp && x === 0) continue;
    for (const b of w) {
      if (b.unknown) {
        h += `<rect class="unknown" x="${x + 5}" y="${y + FRAME.top}" width="${b.adv - 10}" height="${FRAME.base - FRAME.top}" rx="4"/>` +
          `<text class="unknown-t" x="${x + b.adv / 2}" y="${y + FRAME.base - 26}" text-anchor="middle">${esc(b.unknown)}</text>`;
      } else if (b.empty) {
        h += `<rect class="missing" x="${x + 4}" y="${y + FRAME.top}" width="${b.adv - 8}" height="${FRAME.base - FRAME.top}" rx="3"/>` +
          `<text class="missing-t" x="${x + b.adv / 2}" y="${y + FRAME.base - 30}" text-anchor="middle">${esc(b.label)}</text>`;
      } else if (b.strs) {
        h += `<g transform="translate(${(x + b.dx).toFixed(2)} ${y})">${inkSVG(b.strs, S.doc.pen)}</g>`;
      }
      x += b.adv;
      maxX = Math.max(maxX, x);
    }
  }
  const W = Math.max(maxX, 1), H = y + FRAME.h;
  out.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W * scale}" height="${H * scale}">${h}</svg>`;
}

// ---------------------------------------------------------------- refresh plumbing

let raf = 0, rafHead = false;
function refresh(head = false) {
  rafHead ||= head;
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    if (rafHead) renderHead();
    rafHead = false;
    renderEditor();
    renderSlots();
    renderUses();
    renderTable();
    refreshKeyThumbs();
    renderOut();
  });
}
function refreshEditor() { requestAnimationFrame(renderEditor); }

function renderAll() {
  renderHead();
  renderPen();
  renderKeymap();
  renderFont();
  document.querySelectorAll('#tools button').forEach((b) => b.classList.toggle('on', b.dataset.tool === S.tool));
  refresh(true);
}

function setTool(t) {
  finishDrawing();
  S.tool = t;
  document.querySelectorAll('#tools button').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
  refresh();
}

// ---------------------------------------------------------------- font

async function buildFont() {
  if (!S.server) return fontStatus('No server. Run npm run glyphs in site/ and open the page it prints.', 'err');
  await save();
  const file = fontFileName(S.doc.family);
  const K = compileKeymap(S.doc.keymap);
  if (K.conflicts.length) return fontStatus('Fix the keymap conflicts first.', 'err');
  fontStatus('Building…');
  try {
    const r = await fetch('/api/font', { method: 'POST', body: JSON.stringify({ file, spec: fontSpec(S.doc) }) });
    if (!r.ok) throw new Error(await r.text());
    const info = await r.json();
    await loadFont();
    const empty = slotIds().filter((id) => !id.startsWith('cons.') && !glyphStrokes(S.doc, { type: 'slot', id }).length).length;
    fontStatus(`Built ${info.file}: ${info.glyphs} glyphs.${empty ? ` ${empty} part${empty > 1 ? 's are' : ' is'} still empty.` : ''}`, 'ok');
    const st = $('#font-status');
    st.insertAdjacentHTML('beforeend', ` <a href="/api/font?file=${encodeURIComponent(file)}" download="${esc(file)}" style="color:var(--accent)">Download</a>`);
    S.outMode = 'font';
    renderOut();
  } catch (e) {
    fontStatus(String(e.message || e), 'err');
  }
}

let fontSeq = 0;
async function loadFont(quiet = false) {
  const file = fontFileName(S.doc.family);
  const family = `NaedoriBuilt${++fontSeq}`;
  try {
    const face = new FontFace(family, `url(/api/font?file=${encodeURIComponent(file)}&t=${Date.now()})`);
    await face.load();
    document.fonts.add(face);
    S.font = { family, file };
  } catch (e) {
    if (!quiet) throw e;
  }
}

// ---------------------------------------------------------------- events

function bind() {
  const svg = $('#canvas');
  svg.addEventListener('pointerdown', onDown);
  svg.addEventListener('pointermove', onMove);
  svg.addEventListener('pointerup', onUp);
  svg.addEventListener('pointercancel', onUp);
  svg.addEventListener('pointerleave', () => { if (!S.drag) { S.hover = null; refreshEditor(); } });
  svg.addEventListener('dblclick', onDblClick);

  document.addEventListener('click', (e) => {
    const s = e.target.closest('[data-slot]');
    if (s) return selectSlot(s.dataset.slot);
    const t = e.target.closest('[data-tool]');
    if (t) return setTool(t.dataset.tool);
    const m = e.target.closest('[data-mode]');
    if (m) { S.outMode = m.dataset.mode; return renderOut(); }
    const a = e.target.closest('[data-act]');
    if (a) {
      const l = consLetter();
      if (a.dataset.act === 'custom') {
        checkpoint();
        S.doc.slots[S.slot] = { strokes: clone(consBase(S.doc, l)) };
        S.doc.overrides[l] = true;
      } else {
        if (!confirm(`Discard the custom form of ${cap(l)} and use the composed one?`)) return;
        checkpoint();
        delete S.doc.overrides[l];
        delete S.doc.slots[S.slot];
      }
      S.sel = null;
      refresh(true);
      scheduleSave();
    }
  });
  document.addEventListener('change', (e) => {
    const g = e.target.dataset?.ghost;
    if (g) { S.ghost[g] = e.target.value; refreshEditor(); }
    const l = e.target.closest?.('#keymap input')?.dataset.letter;
    if (l) {
      checkpoint();
      S.doc.keymap[l] = e.target.value.split(/[\s,]+/).filter(Boolean);
      const K = compileKeymap(S.doc.keymap);
      $('#key-conflicts').innerHTML = K.conflicts.map(esc).join('<br>');
      renderOut();
      scheduleSave();
    }
  });

  $('#btn-undo').onclick = () => restore(S.undo, S.redo);
  $('#btn-redo').onclick = () => restore(S.redo, S.undo);
  $('#btn-clear').onclick = () => {
    if (!editable() || !strokes().length) return;
    checkpoint();
    finishDrawing();
    S.doc.slots[S.slot] = { strokes: [] };
    S.sel = null;
    changed();
  };
  $('#btn-font').onclick = buildFont;
  $('#btn-keys-reset').onclick = () => {
    if (!confirm('Reset every key to its romanized letter?')) return;
    checkpoint();
    S.doc.keymap = defaultKeymap();
    renderKeymap();
    renderOut();
    scheduleSave();
  };
  $('#btn-help').onclick = () => ($('#help').hidden = false);
  $('#btn-help-close').onclick = () => ($('#help').hidden = true);
  $('#help').onclick = (e) => { if (e.target.id === 'help') $('#help').hidden = true; };

  const typed = $('#typed');
  let typedSave;
  try { typed.value = localStorage.getItem('kelisor-glyphs-typed') ?? 'Kashovinu\nAkare Osole Ipime Utune\nAegi Aegir Naedori'; } catch { typed.value = 'Kashovinu'; }
  typed.addEventListener('input', () => {
    renderOut();
    clearTimeout(typedSave);
    typedSave = setTimeout(() => { try { localStorage.setItem('kelisor-glyphs-typed', typed.value); } catch {} }, 400);
  });
  $('#out-size').addEventListener('input', (e) => { S.outSize = +e.target.value; renderOut(); });
  new ResizeObserver(() => { renderOut(); refreshEditor(); }).observe($('#out'));

  document.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); return save(); }
    if (e.target.closest('input, textarea, select')) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); return e.shiftKey ? restore(S.redo, S.undo) : restore(S.undo, S.redo); }
    if (mod) return;
    const k = e.key;
    if (k === '?') { $('#help').hidden = !$('#help').hidden; return; }
    if (!$('#help').hidden && k === 'Escape') { $('#help').hidden = true; return; }
    if (k === 'd' || k === 'D') return setTool('draw');
    if (k === 'v' || k === 'V') return setTool('edit');
    if (k === 'g' || k === 'G') { S.snap = !S.snap; renderPen(); return refreshEditor(); }
    if (k === 'j' || k === 'k') {
      const ids = slotIds(), i = ids.indexOf(S.slot);
      return selectSlot(ids[(i + (k === 'j' ? 1 : -1) + ids.length) % ids.length]);
    }
    if (k === 'Enter' || k === 'Escape') {
      if (S.drawing != null) { finishDrawing(); return changed(); }
      if (k === 'Escape') { S.sel = null; return refreshEditor(); }
      return;
    }
    if (k === 'Backspace' || k === 'Delete') { e.preventDefault(); return deleteSelection(); }
    if ((k === 'c' || k === 'C') && editable()) {
      const i = S.drawing ?? S.sel?.s;
      const st = strokes()[i];
      if (!st || st.pts.length < 3) return;
      checkpoint();
      st.closed = !st.closed;
      if (S.drawing != null) finishDrawing();
      return changed();
    }
    if ((k === 'x' || k === 'X') && S.sel?.p != null && editable()) {
      checkpoint();
      const q = strokes()[S.sel.s].pts[S.sel.p];
      if (q[2]) q.length = 2; else q[2] = 1;
      return changed();
    }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[k] && S.sel) {
      e.preventDefault();
      const st = S.snap ? S.step : 0.5;
      return nudge(arrows[k][0] * st, arrows[k][1] * st);
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if ($('#save-state').textContent.startsWith('Unsaved')) { save(); e.preventDefault(); }
  });
}

await load();
bind();
renderAll();
