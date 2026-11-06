import { TYPES, Terrain, buildCoast, buildGlyphs, buildTint } from './terrain.js';
import {
  C, drawMap, setWorld, curvePath, sampleCurve, centroid, regionLabelSize, labelStyle,
  settlementSize, SETTLEMENT_KINDS, LABEL_STYLES, REGION_COLORS,
} from './render.js';
import { checkName } from './names.js';

const DEFAULT_W = 320, DEFAULT_H = 240;
const DRAFT_KEY = 'kelisor-map-draft';
const $ = (s) => document.querySelector(s);

const TOOLS = {
  select:     { key: 'v', label: 'Select', hint: 'Click to select · drag to move · drag empty space to pan · double-click a line to add a point · Alt-click a point to remove it' },
  hand:       { key: 'h', label: 'Pan', hint: 'Drag to pan. Space+drag pans with any tool.' },
  paint:      { key: 'b', label: 'Terrain brush', hint: 'Drag to paint · [ and ] change size · 1–7 pick terrain · paint Water to erase land' },
  river:      { key: 'r', label: 'River', hint: 'Click or drag from source to mouth · double-click or Enter to finish · Backspace removes a point · Esc cancels' },
  road:       { key: 'o', label: 'Road', hint: 'Click or drag to add points · double-click or Enter to finish · Esc cancels' },
  region:     { key: 'g', label: 'Region', hint: 'Outline a region (realm, territory, tribal land) · at least 3 points · double-click or Enter to close' },
  settlement: { key: 'c', label: 'Settlement', hint: 'Click to place a settlement, then name it in the panel' },
  label:      { key: 't', label: 'Label', hint: 'Click to place a label for a sea, range, forest or land' },
  measure:    { key: 'm', label: 'Measure', hint: 'Drag to measure a distance' },
};

const TYPE_LABEL = { river: 'River', road: 'Road', region: 'Region', settlement: 'Settlement', label: 'Label' };

const S = {
  map: null,
  terrain: null,
  coast: null,
  glyphs: [],
  tint: null,
  terrainDirty: true,
  view: { scale: 3, ox: 0, oy: 0, dpr: 1, cw: 0, ch: 0 },
  tool: 'select',
  brush: { type: 1, size: 6, ragged: 0.5, landOnly: false },
  settlementKind: 'town',
  labelStyle: 'land',
  selected: null,
  draft: null,
  hover: null,
  measure: null,
  spaceHeld: false,
  eraFilter: 'all',
  layers: { terrain: true, regions: true, rivers: true, roads: true, settlements: true, labels: true },
  grid: false,
  dimTentative: false,
  ref: { img: null, opacity: 0.5 },
  unsaved: false,
  undo: [],
  redo: [],
  lexicon: new Map(),
  server: true,
};

const canvas = $('#map');
const ctx = canvas.getContext('2d');

// ---------- helpers ----------

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') value = v;
    else if (k === 'checked' || k === 'selected' || k === 'disabled') el[k] = !!v;
    else if (v != null && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
  if (value !== undefined) el.value = value;
  return el;
}

const round = (p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const uid = () => 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function polyDist(p, pts) {
  let d = Infinity;
  for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, segDist(p, pts[i], pts[i + 1]));
  return d;
}

const toWorld = (sx, sy) => [(sx - S.view.ox) / S.view.scale, (sy - S.view.oy) / S.view.scale];
const tol = () => 8 / S.view.scale;

function findFeature(id) {
  return S.map.features.find((f) => f.id === id) || null;
}

const selectedFeature = () => (S.selected ? findFeature(S.selected) : null);

function eraVisible(f) {
  return S.eraFilter === 'all' || !f.eras || f.eras.length === 0 || f.eras.includes(S.eraFilter);
}

// ---------- model ----------

function blankMap() {
  return { title: 'Kelisor', kmPerCell: null, eras: [], features: [] };
}

function serialize() {
  const rp = (f) => {
    const g = { ...f };
    if (g.at) g.at = round(g.at);
    if (g.points) g.points = g.points.map(round);
    return g;
  };
  return {
    format: 'kelisor-map',
    version: 1,
    title: S.map.title,
    width: S.terrain.w,
    height: S.terrain.h,
    kmPerCell: S.map.kmPerCell,
    terrainKey: Object.fromEntries(TYPES.map((t) => [t.ch, t.id])),
    terrain: S.terrain.encode(),
    eras: S.map.eras,
    features: S.map.features.map(rp),
  };
}

function applyData(d) {
  S.map = {
    title: d?.title ?? 'Kelisor',
    kmPerCell: d?.kmPerCell ?? null,
    eras: d?.eras ?? [],
    features: d?.features ?? [],
  };
  const w = d?.width || DEFAULT_W, hgt = d?.height || DEFAULT_H;
  S.terrain = d?.terrain ? Terrain.decode(w, hgt, d.terrain) : new Terrain(w, hgt);
  S.terrainDirty = true;
  S.selected = null;
  S.draft = null;
  S.undo.length = 0;
  S.redo.length = 0;
}

// ---------- undo ----------

function snapshot() {
  return { cells: S.terrain.cells.slice(), map: structuredClone(S.map) };
}

function pushUndo() {
  S.undo.push(snapshot());
  if (S.undo.length > 200) S.undo.shift();
  S.redo.length = 0;
  markUnsaved();
}

function restore(s) {
  S.terrain.cells.set(s.cells);
  S.map = s.map;
  S.terrainDirty = true;
  if (S.selected && !findFeature(S.selected)) S.selected = null;
  markUnsaved();
  refreshAll();
}

function undo() {
  if (!S.undo.length) return;
  S.redo.push(snapshot());
  restore(S.undo.pop());
}

function redo() {
  if (!S.redo.length) return;
  S.undo.push(snapshot());
  restore(S.redo.pop());
}

// ---------- persistence ----------

let draftTimer = 0;
function markUnsaved() {
  S.unsaved = true;
  updateSaveState();
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ at: Date.now(), data: serialize() })); } catch {}
  }, 1500);
}

function clearDraft() {
  clearTimeout(draftTimer);
  try { localStorage.removeItem(DRAFT_KEY); } catch {}
}

function readDraft() {
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch { return null; }
}

async function load() {
  let data = null;
  try {
    const r = await fetch('/api/map');
    if (r.ok) data = await r.json();
    else if (r.status !== 404) throw new Error(r.statusText);
  } catch {
    S.server = false;
  }
  const draft = readDraft();
  if (draft?.data) {
    const when = new Date(draft.at).toLocaleString();
    if (confirm(`There are unsaved map changes from ${when}. Restore them?`)) {
      applyData(draft.data);
      S.unsaved = true;
    } else {
      clearDraft();
      applyData(data);
    }
  } else applyData(data);

  if (S.server) {
    try {
      const r = await fetch('/api/lexicon');
      for (const e of await r.json()) S.lexicon.set(e.form.toLowerCase(), e);
    } catch {}
  }
  fitView();
  refreshAll();
  updateSaveState();
}

async function save() {
  const data = serialize();
  if (!S.server) {
    download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), 'map.json');
    flash('No server: downloaded map.json. Put it in world/geography/.');
    return;
  }
  try {
    const r = await fetch('/api/map', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!r.ok) throw new Error(await r.text());
    S.unsaved = false;
    clearDraft();
    updateSaveState();
    flash('Saved to world/geography/map.json');
  } catch (e) {
    flash('Save failed: ' + e.message, true);
  }
}

function download(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function exportPNG() {
  const k = 6;
  const c = document.createElement('canvas');
  c.width = S.terrain.w * k;
  c.height = S.terrain.h * k;
  ensureDerived();
  drawMap(c.getContext('2d'), model(), { scale: k, ox: 0, oy: 0, dpr: 1, cw: c.width, ch: c.height }, { ...drawOpts(), ref: null });
  c.toBlob((b) => download(b, 'kelisor-map.png'));
}

// ---------- view ----------

function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  const v = S.view;
  const cx = v.cw ? (v.cw / 2 - v.ox) / v.scale : null, cy = v.ch ? (v.ch / 2 - v.oy) / v.scale : null;
  v.dpr = window.devicePixelRatio || 1;
  v.cw = r.width;
  v.ch = r.height;
  canvas.width = Math.round(r.width * v.dpr);
  canvas.height = Math.round(r.height * v.dpr);
  if (cx != null) {
    v.ox = v.cw / 2 - cx * v.scale;
    v.oy = v.ch / 2 - cy * v.scale;
  }
  render();
}

function fitView() {
  const v = S.view;
  if (!S.terrain || !v.cw) return;
  v.scale = Math.min((v.cw - 48) / S.terrain.w, (v.ch - 48) / S.terrain.h);
  v.ox = (v.cw - S.terrain.w * v.scale) / 2;
  v.oy = (v.ch - S.terrain.h * v.scale) / 2;
  render();
}

function zoomAt(sx, sy, factor) {
  const v = S.view;
  const ns = Math.max(0.5, Math.min(80, v.scale * factor));
  const [wx, wy] = toWorld(sx, sy);
  v.scale = ns;
  v.ox = sx - wx * ns;
  v.oy = sy - wy * ns;
  render();
  updateStatus();
}

function centerOn(p) {
  const v = S.view;
  v.ox = v.cw / 2 - p[0] * v.scale;
  v.oy = v.ch / 2 - p[1] * v.scale;
  render();
}

// ---------- drawing ----------

function ensureDerived() {
  if (!S.terrainDirty) return;
  S.coast = buildCoast(S.terrain);
  S.glyphs = buildGlyphs(S.terrain);
  S.tint = buildTint(S.terrain, S.tint);
  S.terrainDirty = false;
}

function model() {
  return {
    w: S.terrain.w,
    h: S.terrain.h,
    coast: S.coast,
    glyphs: S.glyphs,
    tint: S.tint,
    features: S.map.features.filter(eraVisible),
    kmPerCell: S.map.kmPerCell,
  };
}

function drawOpts() {
  return { layers: S.layers, grid: S.grid, dimTentative: S.dimTentative, ref: S.ref };
}

let raf = 0;
function render() {
  if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); });
}

function draw() {
  if (!S.terrain) return;
  ensureDerived();
  drawMap(ctx, model(), S.view, drawOpts());
  drawOverlay();
}

const ACCENT = '#e0a43a';

function handle(p) {
  const s = 4 / S.view.scale;
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 1.5 / S.view.scale;
  ctx.fillRect(p[0] - s, p[1] - s, 2 * s, 2 * s);
  ctx.strokeRect(p[0] - s, p[1] - s, 2 * s, 2 * s);
}

function labelBox(f) {
  const st = labelStyle(f);
  const size = f.size || 4;
  const hw = Math.max(1, (f.name || '').length) * size * 0.3 * (1 + (st.spacing || 0) * 1.6);
  return { hw, hh: size * 0.6, rot: ((f.rotation || 0) * Math.PI) / 180 };
}

function drawOverlay() {
  const v = S.view;
  setWorld(ctx, v);
  const px = (n) => n / v.scale;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const f = selectedFeature();
  if (f && eraVisible(f)) {
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = px(2);
    ctx.setLineDash([px(5), px(4)]);
    if (f.points) {
      ctx.stroke(curvePath(f.points, f.type === 'region'));
      ctx.setLineDash([]);
      f.points.forEach(handle);
    } else if (f.type === 'settlement') {
      ctx.beginPath();
      ctx.arc(f.at[0], f.at[1], settlementSize(f, v) + px(5), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (f.type === 'label') {
      const b = labelBox(f);
      ctx.save();
      ctx.translate(f.at[0], f.at[1]);
      ctx.rotate(b.rot);
      ctx.strokeRect(-b.hw, -b.hh, 2 * b.hw, 2 * b.hh);
      ctx.restore();
      ctx.setLineDash([]);
      handle(f.at);
    }
  }

  if (S.draft) {
    const pts = S.draft.points.slice();
    if (S.hover && !drag) pts.push(S.hover);
    ctx.strokeStyle = S.draft.type === 'river' ? C.river : S.draft.type === 'road' ? C.road : ACCENT;
    ctx.lineWidth = px(2);
    if (pts.length > 1) ctx.stroke(curvePath(pts, S.draft.type === 'region' && pts.length > 2));
    S.draft.points.forEach(handle);
  }

  if (S.measure) {
    const { a, b } = S.measure;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = px(3);
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.stroke();
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = px(1.5);
    ctx.setLineDash([px(6), px(4)]);
    ctx.stroke();
    ctx.setLineDash([]);
    const d = dist(a, b);
    const text = S.map.kmPerCell ? `${Math.round(d * S.map.kmPerCell).toLocaleString()} km` : `${d.toFixed(1)} cells`;
    ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    const sx = b[0] * v.scale + v.ox + 12, sy = b[1] * v.scale + v.oy - 12;
    ctx.font = '600 12px system-ui, sans-serif';
    const w = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(20, 18, 16, 0.85)';
    ctx.fillRect(sx - 6, sy - 14, w + 12, 22);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(text, sx, sy - 3);
    setWorld(ctx, v);
  }

  if (S.tool === 'paint' && S.hover && !S.spaceHeld) {
    ctx.beginPath();
    ctx.arc(S.hover[0], S.hover[1], S.brush.size, 0, Math.PI * 2);
    ctx.lineWidth = px(3);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.stroke();
    ctx.lineWidth = px(1.5);
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  }
}

// ---------- hit testing ----------

function featureAt(p) {
  const t = tol();
  const vis = S.map.features.filter(eraVisible);
  const order = ['label', 'settlement', 'road', 'river', 'region'];
  const layerOf = { label: 'labels', settlement: 'settlements', road: 'roads', river: 'rivers', region: 'regions' };
  for (const type of order) {
    if (!S.layers[layerOf[type]]) continue;
    for (const f of vis.filter((x) => x.type === type).reverse()) {
      if (type === 'label') {
        const b = labelBox(f);
        const dx = p[0] - f.at[0], dy = p[1] - f.at[1];
        const lx = dx * Math.cos(-b.rot) - dy * Math.sin(-b.rot), ly = dx * Math.sin(-b.rot) + dy * Math.cos(-b.rot);
        if (Math.abs(lx) <= b.hw + t / 2 && Math.abs(ly) <= b.hh + t / 2) return f;
      } else if (type === 'settlement') {
        if (dist(p, f.at) <= Math.max(t, settlementSize(f, S.view) + t / 2)) return f;
      } else if (type === 'region') {
        if (f.points.length < 3) continue;
        if (polyDist(p, sampleCurve(f.points, true)) <= t) return f;
        if (f.name) {
          const c = centroid(f.points), s = regionLabelSize(f);
          if (Math.abs(p[0] - c[0]) <= f.name.length * s * 0.45 && Math.abs(p[1] - c[1]) <= s * 0.6) return f;
        }
      } else if (polyDist(p, sampleCurve(f.points)) <= t + (f.width || 0) / 2) return f;
    }
  }
  return null;
}

function handleAt(f, p) {
  if (!f.points) return null;
  const t = tol();
  for (let i = f.points.length - 1; i >= 0; i--) if (dist(p, f.points[i]) <= t) return i;
  return null;
}

// ---------- editing ----------

function addFeature(props) {
  pushUndo();
  const f = {
    id: uid(),
    type: props.type,
    ...(props.kind ? { kind: props.kind } : {}),
    name: '',
    status: 'tentative',
    eras: S.eraFilter === 'all' ? [] : [S.eraFilter],
    ...props,
    link: '',
    notes: '',
  };
  S.map.features.push(f);
  S.selected = f.id;
  refreshInspector();
  refreshList();
  render();
  return f;
}

function deleteSelected() {
  const f = selectedFeature();
  if (!f) return;
  pushUndo();
  S.map.features = S.map.features.filter((x) => x !== f);
  S.selected = null;
  refreshInspector();
  refreshList();
  render();
}

function select(id) {
  if (S.selected === id) return;
  S.selected = id;
  refreshInspector();
  refreshList();
  render();
}

function finishDraft() {
  const d = S.draft;
  if (!d) return;
  const pts = [];
  for (const p of d.points) if (!pts.length || dist(p, pts[pts.length - 1]) > 0.4) pts.push(p);
  S.draft = null;
  if (pts.length < (d.type === 'region' ? 3 : 2)) {
    flash(d.type === 'region' ? 'A region needs at least 3 points.' : 'A line needs at least 2 points.', true);
    render();
    return;
  }
  const extra = d.type === 'river' ? { width: 0.7 }
    : d.type === 'region' ? { color: REGION_COLORS[S.map.features.filter((f) => f.type === 'region').length % REGION_COLORS.length] }
    : {};
  addFeature({ type: d.type, points: pts, ...extra });
  focusName();
}

function paintLine(a, b) {
  const r = S.brush.size;
  const step = Math.max(0.5, r * 0.3);
  const n = Math.max(1, Math.ceil(dist(a, b) / step));
  let changed = false;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (S.terrain.stamp(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, r, S.brush.type, S.brush.ragged, S.brush.landOnly)) changed = true;
  }
  if (changed) S.terrainDirty = true;
}

function setTool(t) {
  if (!TOOLS[t]) return;
  if (S.draft && S.draft.type !== t) S.draft = null;
  if (t !== 'measure') S.measure = null;
  S.tool = t;
  for (const b of document.querySelectorAll('#tools button')) b.classList.toggle('active', b.dataset.tool === t);
  refreshOptions();
  updateCursor();
  updateStatus();
  render();
}

function updateCursor() {
  canvas.style.cursor = S.spaceHeld || S.tool === 'hand' ? (drag?.mode === 'pan' ? 'grabbing' : 'grab')
    : S.tool === 'select' ? 'default'
    : S.tool === 'paint' ? 'none'
    : 'crosshair';
}

function focusName() {
  $('#inspector [data-name]')?.focus();
}

// ---------- pointer ----------

let drag = null;

function screenPt(e) {
  const r = canvas.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  // Manage focus ourselves: blur any field being edited, and stop the browser
  // from stealing focus back from a name field we focus below.
  e.preventDefault();
  document.activeElement?.blur?.();
  canvas.setPointerCapture(e.pointerId);
  const sp = screenPt(e);
  const wp = toWorld(...sp);
  const startPan = () => { drag = { mode: 'pan', sx: sp[0], sy: sp[1], ox: S.view.ox, oy: S.view.oy }; updateCursor(); };
  if (e.button === 1 || e.button === 2 || S.spaceHeld || S.tool === 'hand') return startPan();
  if (e.button !== 0) return;

  switch (S.tool) {
    case 'paint':
      pushUndo();
      drag = { mode: 'paint', last: wp };
      paintLine(wp, wp);
      break;
    case 'river':
    case 'road':
    case 'region':
      if (!S.draft || S.draft.type !== S.tool) S.draft = { type: S.tool, points: [] };
      S.draft.points.push(round(wp));
      drag = { mode: 'draw', last: wp };
      break;
    case 'settlement':
      addFeature({ type: 'settlement', kind: S.settlementKind, at: round(wp), labelPos: 'right' });
      focusName();
      break;
    case 'label':
      addFeature({ type: 'label', style: S.labelStyle, size: 4, rotation: 0, at: round(wp) });
      focusName();
      break;
    case 'measure':
      S.measure = { a: wp, b: wp };
      drag = { mode: 'measure' };
      break;
    case 'select': {
      const sel = selectedFeature();
      const hi = sel && eraVisible(sel) ? handleAt(sel, wp) : null;
      if (hi != null) {
        if (e.altKey) {
          if (sel.points.length > (sel.type === 'region' ? 3 : 2)) {
            pushUndo();
            sel.points.splice(hi, 1);
          }
        } else drag = { mode: 'vertex', f: sel, idx: hi, pushed: false };
        break;
      }
      const f = featureAt(wp);
      if (f) {
        select(f.id);
        drag = { mode: 'move', f, start: wp, orig: structuredClone(f.points || f.at), pushed: false };
      } else {
        select(null);
        startPan();
      }
    }
  }
  render();
});

canvas.addEventListener('pointermove', (e) => {
  const sp = screenPt(e);
  const wp = toWorld(...sp);
  S.hover = wp;
  updateStatus();
  if (drag) {
    switch (drag.mode) {
      case 'pan':
        S.view.ox = drag.ox + sp[0] - drag.sx;
        S.view.oy = drag.oy + sp[1] - drag.sy;
        break;
      case 'paint':
        paintLine(drag.last, wp);
        drag.last = wp;
        break;
      case 'draw':
        if (dist(wp, drag.last) > Math.max(1.2, 12 / S.view.scale)) {
          S.draft.points.push(round(wp));
          drag.last = wp;
        }
        break;
      case 'measure':
        S.measure.b = wp;
        break;
      case 'move': {
        if (!drag.pushed) {
          if (dist(wp, drag.start) * S.view.scale < 3) break;
          pushUndo();
          drag.pushed = true;
          drag.f = findFeature(drag.f.id);
        }
        const dx = wp[0] - drag.start[0], dy = wp[1] - drag.start[1];
        if (drag.f.points) drag.f.points = drag.orig.map((p) => round([p[0] + dx, p[1] + dy]));
        else drag.f.at = round([drag.orig[0] + dx, drag.orig[1] + dy]);
        break;
      }
      case 'vertex':
        if (!drag.pushed) {
          pushUndo();
          drag.pushed = true;
          drag.f = findFeature(drag.f.id);
        }
        drag.f.points[drag.idx] = round(wp);
        break;
    }
  }
  render();
});

canvas.addEventListener('pointerup', () => {
  drag = null;
  updateCursor();
  render();
});

canvas.addEventListener('pointerleave', () => {
  S.hover = null;
  render();
});

canvas.addEventListener('dblclick', (e) => {
  if (S.draft) return finishDraft();
  if (S.tool !== 'select') return;
  const f = selectedFeature();
  if (!f?.points) return;
  const wp = toWorld(...screenPt(e));
  const pts = f.type === 'region' ? [...f.points, f.points[0]] : f.points;
  let best = -1, bd = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = segDist(wp, pts[i], pts[i + 1]);
    if (d < bd) { bd = d; best = i; }
  }
  if (best >= 0 && bd <= tol() * 2) {
    pushUndo();
    f.points.splice(best + 1, 0, round(wp));
    render();
  }
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const sp = screenPt(e);
  const k = e.deltaMode === 1 ? 16 : 1;
  if (e.ctrlKey || e.metaKey) zoomAt(sp[0], sp[1], Math.exp(-e.deltaY * k * 0.01));
  else {
    S.view.ox -= e.deltaX * k;
    S.view.oy -= e.deltaY * k;
    render();
  }
}, { passive: false });

// ---------- keyboard ----------

window.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  const tg = e.target;
  const typing = tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT' ||
    (tg.tagName === 'INPUT' && !['checkbox', 'range', 'button', 'file', 'radio'].includes(tg.type));
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
  if (typing) {
    if (e.key === 'Escape') e.target.blur();
    return;
  }
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (mod) return;

  if (e.key === ' ') {
    e.preventDefault();
    if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
    if (!S.spaceHeld) { S.spaceHeld = true; updateCursor(); render(); }
    return;
  }
  if (e.key === 'Escape') {
    if (S.draft) S.draft = null;
    else if (S.measure) S.measure = null;
    else select(null);
    render();
    return;
  }
  if (e.key === 'Enter') { finishDraft(); return; }
  if (e.key === 'Backspace' || e.key === 'Delete') {
    e.preventDefault();
    if (S.draft) { S.draft.points.pop(); if (!S.draft.points.length) S.draft = null; render(); }
    else deleteSelected();
    return;
  }
  if (e.key === '[' || e.key === ']') {
    S.brush.size = Math.max(0.5, Math.min(40, S.brush.size + (e.key === ']' ? 1 : -1) * (S.brush.size >= 6 ? 2 : 0.5)));
    refreshOptions();
    render();
    return;
  }
  if (S.tool === 'paint' && /^[1-7]$/.test(e.key)) {
    S.brush.type = Number(e.key) - 1;
    refreshOptions();
    return;
  }
  if (e.key === '0') return fitView();
  if (e.key === '=' || e.key === '+') return zoomAt(S.view.cw / 2, S.view.ch / 2, 1.25);
  if (e.key === '-') return zoomAt(S.view.cw / 2, S.view.ch / 2, 0.8);
  if (e.key === '?') return toggleHelp();
  const tool = Object.entries(TOOLS).find(([, t]) => t.key === e.key.toLowerCase());
  if (tool) setTool(tool[0]);
});

window.addEventListener('keyup', (e) => {
  if (e.key === ' ') { S.spaceHeld = false; updateCursor(); render(); }
});

window.addEventListener('beforeunload', (e) => {
  if (S.unsaved) e.preventDefault();
});

// ---------- panels ----------

// Text/number/range input bound to obj[key]. Snapshots for undo on the first
// edit after focus, so one burst of typing is one undo step.
function bound(obj, key, opts = {}) {
  const { type = 'text', parse, after, ...attrs } = opts;
  const tag = type === 'textarea' ? 'textarea' : 'input';
  const el = h(tag, { ...(tag === 'input' ? { type } : {}), ...attrs, value: obj[key] ?? '' });
  let armed = true;
  const arm = () => { armed = true; };
  el.addEventListener('focus', arm);
  el.addEventListener('pointerdown', arm);
  el.addEventListener('input', () => {
    if (armed) { pushUndo(); armed = false; }
    obj[key] = parse ? parse(el.value) : el.value;
    after?.(el);
    render();
  });
  return el;
}

function boundSelect(obj, key, options, after) {
  return h('select', {
    value: obj[key],
    onchange: (e) => { pushUndo(); obj[key] = e.target.value; after?.(); render(); },
  }, options.map(([v, l]) => h('option', { value: v }, l)));
}

function segmented(options, current, onPick) {
  return h('div', { class: 'seg' }, options.map(([v, l]) =>
    h('button', { class: v === current ? 'active' : '', onclick: () => onPick(v) }, l)));
}

const field = (label, ...control) => h('label', { class: 'field' }, h('span', {}, label), ...control);

function nameCheckView(name) {
  const box = h('div', { class: 'namecheck' });
  const update = (n) => {
    box.replaceChildren();
    if (!n.trim()) return;
    const r = checkName(n, S.lexicon);
    if (r.outside.length) box.append(h('div', { class: 'warn' }, `Not in the Kashovinu: ${r.outside.join(', ')}. Fine if the name isn't Naedori.`));
    if (r.known.length) box.append(h('div', { class: 'ok' }, `In lexicon: ${r.known.join(', ')}`));
    if (r.unknown.length) box.append(h('div', { class: 'info' }, `Not in lexicon yet: ${r.unknown.join(', ')}`));
  };
  update(name || '');
  return { box, update };
}

function refreshInspector() {
  const box = $('#inspector');
  box.replaceChildren();
  const f = selectedFeature();
  $('#inspector-title').textContent = f ? TYPE_LABEL[f.type] : 'Map';
  if (!f) return mapSettings(box);

  const nc = nameCheckView(f.name);
  let listTimer = 0;
  const name = bound(f, 'name', {
    placeholder: f.type === 'label' ? 'Label text' : 'Name',
    'data-name': '',
    after: (el) => { nc.update(el.value); clearTimeout(listTimer); listTimer = setTimeout(refreshList, 300); },
  });
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  box.append(field(f.type === 'label' ? 'Text' : 'Name', name), nc.box);

  if (f.type === 'settlement') {
    box.append(field('Kind', boundSelect(f, 'kind', Object.entries(SETTLEMENT_KINDS).map(([k, v]) => [k, v.label]))));
    box.append(field('Name position', boundSelect(f, 'labelPos', [['right', 'Right'], ['left', 'Left'], ['above', 'Above'], ['below', 'Below']])));
  }
  if (f.type === 'label') {
    box.append(field('Style', boundSelect(f, 'style', Object.entries(LABEL_STYLES).map(([k, v]) => [k, v.label]))));
    const sizeOut = h('output', {}, f.size);
    box.append(field('Size', h('div', { class: 'row' },
      bound(f, 'size', { type: 'range', min: 1, max: 16, step: 0.5, parse: Number, after: (el) => { sizeOut.value = el.value; } }), sizeOut)));
    const rotOut = h('output', {}, `${f.rotation || 0}°`);
    box.append(field('Rotation', h('div', { class: 'row' },
      bound(f, 'rotation', { type: 'range', min: -90, max: 90, step: 1, parse: Number, after: (el) => { rotOut.value = `${el.value}°`; } }), rotOut)));
  }
  if (f.type === 'river') {
    const wOut = h('output', {}, f.width);
    box.append(field('Width at mouth', h('div', { class: 'row' },
      bound(f, 'width', { type: 'range', min: 0.2, max: 2.5, step: 0.05, parse: Number, after: (el) => { wOut.value = el.value; } }), wOut)));
    box.append(h('button', { class: 'ghost', onclick: () => { pushUndo(); f.points.reverse(); render(); } }, 'Reverse flow direction'));
  }
  if (f.type === 'region') {
    box.append(field('Colour', h('div', { class: 'swatches' }, REGION_COLORS.map((c) =>
      h('button', {
        class: 'swatch' + (f.color === c ? ' active' : ''), style: `background:${c}`, title: c,
        onclick: () => { pushUndo(); f.color = c; refreshInspector(); render(); },
      })))));
  }

  box.append(field('Status', segmented([['canon', 'Canon'], ['tentative', 'Tentative']], f.status, (v) => {
    pushUndo(); f.status = v; refreshInspector(); refreshList(); render();
  })));

  if (S.map.eras.length) {
    box.append(field('Eras', h('div', { class: 'checks' },
      h('div', { class: 'hint' }, 'None checked: shown in every era.'),
      S.map.eras.map((era) => h('label', { class: 'check' },
        h('input', {
          type: 'checkbox', checked: f.eras?.includes(era.id),
          onchange: (e) => {
            pushUndo();
            f.eras = (f.eras || []).filter((x) => x !== era.id);
            if (e.target.checked) f.eras.push(era.id);
            render();
            refreshList();
          },
        }), era.name || 'Untitled era')))));
  }

  box.append(field('Wiki page', bound(f, 'link', { placeholder: 'e.g. history/conquest-of-kelisor' })));
  box.append(field('Notes', bound(f, 'notes', { type: 'textarea', rows: 4 })));
  box.append(h('button', { class: 'danger', onclick: deleteSelected }, `Delete ${TYPE_LABEL[f.type].toLowerCase()}`));
}

function mapSettings(box) {
  const m = S.map;
  const t = S.terrain;
  box.append(field('Title', bound(m, 'title')));
  const km = bound(m, 'kmPerCell', {
    type: 'number', min: 0, step: 'any', placeholder: 'not set',
    parse: (v) => (v === '' || !(Number(v) > 0) ? null : Number(v)),
    after: () => sizeInfo.replaceWith(sizeInfo = sizeLine()),
  });
  const sizeLine = () => h('div', { class: 'hint' }, `${t.w} × ${t.h} cells` +
    (m.kmPerCell ? ` ≈ ${Math.round(t.w * m.kmPerCell).toLocaleString()} × ${Math.round(t.h * m.kmPerCell).toLocaleString()} km` : '. Set km per cell to get distances and a scale bar.'));
  let sizeInfo = sizeLine();
  box.append(field('Kilometres per cell', km), sizeInfo);

  box.append(h('h3', {}, 'Eras'));
  box.append(h('div', { class: 'hint' }, 'Tag features with eras, then pick an era at the top to see the map as it stood then.'));
  m.eras.forEach((era, i) => {
    box.append(h('div', { class: 'era-row' },
      bound(era, 'name', { placeholder: 'Era name', after: () => { refreshEraSelect(); } }),
      h('button', {
        class: 'icon', title: 'Move up', disabled: i === 0,
        onclick: () => { pushUndo(); m.eras.splice(i - 1, 0, m.eras.splice(i, 1)[0]); refreshAll(); },
      }, '↑'),
      h('button', {
        class: 'icon', title: 'Delete era',
        onclick: () => {
          if (!confirm(`Delete the era "${era.name || 'Untitled era'}"? Features tagged only with it will show in every era.`)) return;
          pushUndo();
          m.eras.splice(i, 1);
          for (const f of m.features) if (f.eras) f.eras = f.eras.filter((x) => x !== era.id);
          if (S.eraFilter === era.id) S.eraFilter = 'all';
          refreshAll();
        },
      }, '×')));
  });
  box.append(h('button', {
    class: 'ghost',
    onclick: () => {
      pushUndo();
      m.eras.push({ id: 'e' + Date.now().toString(36), name: '' });
      refreshAll();
      requestAnimationFrame(() => { const rows = box.querySelectorAll('.era-row input'); rows[rows.length - 1]?.focus(); });
    },
  }, '+ Add era'));

  box.append(h('h3', {}, 'Reference image'));
  box.append(h('div', { class: 'hint' }, 'Trace over a sketch or scan. Not saved with the map.'));
  const file = h('input', {
    type: 'file', accept: 'image/*',
    onchange: (e) => {
      const fl = e.target.files[0];
      if (!fl) return;
      const img = new Image();
      img.onload = () => { S.ref.img = img; render(); refreshInspector(); };
      img.src = URL.createObjectURL(fl);
    },
  });
  box.append(file);
  if (S.ref.img) {
    box.append(field('Opacity', h('input', {
      type: 'range', min: 0, max: 1, step: 0.05, value: S.ref.opacity,
      oninput: (e) => { S.ref.opacity = Number(e.target.value); render(); },
    })));
    box.append(h('button', { class: 'ghost', onclick: () => { S.ref.img = null; refreshInspector(); render(); } }, 'Remove image'));
  }
}

function refreshList() {
  const list = $('#feature-list');
  const q = $('#feature-filter').value.trim().toLowerCase();
  const icons = { settlement: '●', river: '∿', road: '┄', region: '⬠', label: 'T' };
  const feats = S.map.features
    .filter((f) => !q || (f.name || '').toLowerCase().includes(q) || f.type.includes(q))
    .sort((a, b) => (a.type + (a.name || '~')).localeCompare(b.type + (b.name || '~')));
  $('#feature-count').textContent = S.map.features.length;
  list.replaceChildren(...feats.map((f) => h('li', {
    class: (f.id === S.selected ? 'active ' : '') + (eraVisible(f) ? '' : 'hidden-era'),
    onclick: () => {
      if (!eraVisible(f)) { S.eraFilter = 'all'; refreshEraSelect(); }
      select(f.id);
      const p = f.at || centroid(f.points);
      const sx = p[0] * S.view.scale + S.view.ox, sy = p[1] * S.view.scale + S.view.oy;
      if (sx < 40 || sy < 40 || sx > S.view.cw - 40 || sy > S.view.ch - 40) centerOn(p);
    },
  },
  h('span', { class: 'ficon' }, icons[f.type]),
  h('span', { class: 'fname' + (f.name ? '' : ' unnamed') }, f.name || `Unnamed ${f.type}`),
  h('span', { class: 'status ' + f.status, title: f.status }))));
  if (!feats.length) list.append(h('li', { class: 'empty' }, q ? 'No matches.' : 'Nothing yet. Use the tools on the left.'));
}

function refreshEraSelect() {
  const sel = $('#era');
  sel.replaceChildren(h('option', { value: 'all' }, 'All eras'),
    ...S.map.eras.map((e) => h('option', { value: e.id }, e.name || 'Untitled era')));
  sel.value = S.eraFilter;
  sel.disabled = !S.map.eras.length;
}

function refreshOptions() {
  const box = $('#options');
  box.replaceChildren();
  const tool = TOOLS[S.tool];
  box.append(h('span', { class: 'tool-name' }, tool.label));
  if (S.tool === 'paint') {
    const b = S.brush;
    box.append(h('div', { class: 'terrain-pick' }, TYPES.map((t, i) => h('button', {
      class: 'terrain' + (b.type === i ? ' active' : ''), title: `${t.label} (${i + 1})`,
      onclick: () => { b.type = i; refreshOptions(); },
    }, h('i', { style: `background:${t.swatch}` }), t.label, h('kbd', {}, i + 1)))));
    const sizeOut = h('output', {}, b.size);
    box.append(h('label', { class: 'opt' }, 'Size',
      h('input', { type: 'range', min: 0.5, max: 40, step: 0.5, value: b.size, oninput: (e) => { b.size = Number(e.target.value); sizeOut.value = b.size; render(); } }), sizeOut));
    box.append(h('label', { class: 'opt', title: 'Roughens the brush edge for natural coastlines' }, 'Ragged',
      h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: b.ragged, oninput: (e) => { b.ragged = Number(e.target.value); } })));
    box.append(h('label', { class: 'opt', title: 'Only repaint existing land; never extend the coast' },
      h('input', { type: 'checkbox', checked: b.landOnly, onchange: (e) => { b.landOnly = e.target.checked; } }), 'Land only'));
  } else if (S.tool === 'settlement') {
    box.append(segmented(Object.entries(SETTLEMENT_KINDS).map(([k, v]) => [k, v.label]), S.settlementKind, (v) => { S.settlementKind = v; refreshOptions(); }));
  } else if (S.tool === 'label') {
    box.append(segmented(Object.entries(LABEL_STYLES).map(([k, v]) => [k, v.label]), S.labelStyle, (v) => { S.labelStyle = v; refreshOptions(); }));
  }
  box.append(h('span', { class: 'tool-hint' }, tool.hint));
}

function refreshLayers() {
  const box = $('#layers');
  const names = { terrain: 'Terrain', regions: 'Regions', rivers: 'Rivers', roads: 'Roads', settlements: 'Settlements', labels: 'Labels' };
  box.replaceChildren(
    ...Object.entries(names).map(([k, l]) => h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: S.layers[k], onchange: (e) => { S.layers[k] = e.target.checked; render(); } }), l)),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: S.grid, onchange: (e) => { S.grid = e.target.checked; render(); } }), 'Grid (10 cells)'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: S.dimTentative, onchange: (e) => { S.dimTentative = e.target.checked; render(); } }), 'Fade tentative'),
  );
}

function refreshAll() {
  refreshInspector();
  refreshList();
  refreshEraSelect();
  refreshOptions();
  refreshLayers();
  render();
}

// ---------- status ----------

function updateStatus() {
  const p = S.hover;
  let pos = '';
  if (p && S.terrain) {
    const ty = S.terrain.typeAt(p[0], p[1]);
    pos = `x ${p[0].toFixed(1)}  y ${p[1].toFixed(1)}`;
    if (ty >= 0) pos += `  ·  ${TYPES[ty].label}`;
  }
  $('#pos').textContent = pos;
  $('#zoom').textContent = `${Math.round(S.view.scale * 100 / 3)}%`;
}

function updateSaveState() {
  const el = $('#save-state');
  el.textContent = !S.server ? 'Offline: Save downloads a file' : S.unsaved ? 'Unsaved changes' : 'Saved';
  el.className = S.unsaved ? 'unsaved' : '';
}

let flashTimer = 0;
function flash(msg, bad = false) {
  const el = $('#flash');
  el.textContent = msg;
  el.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { el.className = ''; }, 3200);
}

function toggleHelp(force) {
  const el = $('#help');
  el.hidden = force === undefined ? !el.hidden : !force;
}

// ---------- wiring ----------

for (const [id, t] of Object.entries(TOOLS)) {
  $('#tools').append(h('button', {
    'data-tool': id, title: `${t.label} (${t.key.toUpperCase()})`, onclick: () => setTool(id),
  }, h('span', { class: 'ico', 'data-ico': id }), h('kbd', {}, t.key.toUpperCase())));
}

$('#era').addEventListener('change', (e) => { S.eraFilter = e.target.value; refreshList(); render(); });
$('#feature-filter').addEventListener('input', refreshList);
$('#btn-save').addEventListener('click', save);
$('#btn-undo').addEventListener('click', undo);
$('#btn-redo').addEventListener('click', redo);
$('#btn-fit').addEventListener('click', fitView);
$('#btn-png').addEventListener('click', exportPNG);
$('#btn-help').addEventListener('click', () => toggleHelp());
$('#help').addEventListener('click', (e) => { if (e.target.id === 'help' || e.target.dataset.close != null) toggleHelp(false); });
$('#btn-deselect').addEventListener('click', () => select(null));

new ResizeObserver(resize).observe(canvas.parentElement);
document.fonts?.ready.then(render);

window.kelisorMap = S; // for debugging from the console

resize();
setTool('select');
load();
