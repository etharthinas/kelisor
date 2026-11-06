// Draws the map. World units are grid cells; the view maps them to CSS pixels
// (screen = world * scale + offset). Text is drawn in screen space so it stays
// crisp at every zoom.

export const C = {
  ink: '#3b3126',
  land: '#efe5c9',
  sea: '#a9c1c2',
  seaLine: 'rgba(46, 70, 74, 0.32)',
  mtn: '#e6dabd',
  hill: '#eadfbf',
  tree: '#8da26a',
  river: '#4d7a85',
  road: '#7a5634',
  water: '#2f5a64',
  outside: '#151412',
};

export const SERIF = '"IM Fell English", "Iowan Old Style", "Palatino Linotype", Georgia, serif';
export const SERIF_SC = '"IM Fell English SC", "Iowan Old Style", "Palatino Linotype", Georgia, serif';

export const SETTLEMENT_KINDS = {
  capital:  { label: 'Capital',  size: 1.25, font: 3.0, sc: true },
  city:     { label: 'City',     size: 1.0,  font: 2.5, sc: true },
  town:     { label: 'Town',     size: 0.7,  font: 2.1 },
  village:  { label: 'Village',  size: 0.5,  font: 1.7 },
  fort:     { label: 'Fort',     size: 0.8,  font: 2.0 },
  ruin:     { label: 'Ruin',     size: 0.75, font: 1.8, italic: true },
  landmark: { label: 'Landmark', size: 0.85, font: 1.8, italic: true },
};

export const LABEL_STYLES = {
  land:  { label: 'Land',  sc: true, spacing: 0.35, color: C.ink },
  water: { label: 'Water', italic: true, spacing: 0.16, color: C.water },
  range: { label: 'Range', italic: true, spacing: 0.08, color: C.ink },
};

export const REGION_COLORS = ['#a0442c', '#2f5e8a', '#5f7a1f', '#7c4b8a', '#b07a1e', '#2c7a6e', '#5a5048'];

export function setWorld(ctx, v) {
  ctx.setTransform(v.dpr * v.scale, 0, 0, v.dpr * v.scale, v.dpr * v.ox, v.dpr * v.oy);
}

// Catmull-Rom spline through the points, as cubic Béziers.
export function curvePath(pts, closed, path = new Path2D()) {
  const n = pts.length;
  if (n < 2) return path;
  const P = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  path.moveTo(pts[0][0], pts[0][1]);
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    path.bezierCurveTo(
      p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6,
      p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6,
      p2[0], p2[1],
    );
  }
  if (closed) path.closePath();
  return path;
}

export function sampleCurve(pts, closed = false, per = 8) {
  const n = pts.length;
  if (n < 2) return pts.slice();
  const P = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const out = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    for (let s = 0; s < per; s++) {
      const t = s / per, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(closed ? pts[0] : pts[n - 1]);
  return out;
}

export function polygonArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

export function centroid(pts) {
  const a = polygonArea(pts);
  if (Math.abs(a) < 1e-6) {
    const s = pts.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1]], [0, 0]);
    return [s[0] / pts.length, s[1] / pts.length];
  }
  let cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const k = p[0] * q[1] - q[0] * p[1];
    cx += (p[0] + q[0]) * k;
    cy += (p[1] + q[1]) * k;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

export function regionLabelSize(f) {
  return f.size || Math.max(2.5, Math.min(9, Math.sqrt(Math.abs(polygonArea(f.points))) * 0.12));
}

export function labelStyle(f) {
  return LABEL_STYLES[f.style] || LABEL_STYLES.land;
}

// Text in screen space, with optional letter spacing, rotation and a halo.
export function textAt(ctx, v, wx, wy, str, size, st = {}) {
  if (!str) return;
  const fpx = size * v.scale;
  if (fpx < 5) return;
  ctx.save();
  ctx.setTransform(v.dpr, 0, 0, v.dpr, (wx * v.scale + v.ox) * v.dpr, (wy * v.scale + v.oy) * v.dpr);
  if (st.rotate) ctx.rotate(st.rotate);
  ctx.font = `${st.italic ? 'italic ' : ''}${fpx.toFixed(1)}px ${st.sc ? SERIF_SC : SERIF}`;
  ctx.textBaseline = st.baseline || 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  const gap = (st.spacing || 0) * fpx;
  const chars = [...str];
  const widths = gap ? chars.map((c) => ctx.measureText(c).width) : null;
  const total = gap ? widths.reduce((a, b) => a + b, 0) + gap * (chars.length - 1) : ctx.measureText(str).width;
  const x0 = st.align === 'left' ? 0 : st.align === 'right' ? -total : -total / 2;
  const alpha = st.alpha ?? 1;
  for (const pass of st.halo === false ? ['fill'] : ['halo', 'fill']) {
    if (pass === 'halo') {
      ctx.strokeStyle = st.halo || C.land;
      ctx.lineWidth = Math.max(2, fpx * 0.24);
      ctx.globalAlpha = alpha * 0.8;
    } else {
      ctx.fillStyle = st.color || C.ink;
      ctx.globalAlpha = alpha;
    }
    const draw = (s, x) => (pass === 'halo' ? ctx.strokeText(s, x, 0) : ctx.fillText(s, x, 0));
    if (!gap) draw(str, x0);
    else {
      let x = x0;
      chars.forEach((c, i) => { draw(c, x); x += widths[i] + gap; });
    }
  }
  ctx.restore();
}

function drawGlyphs(ctx, glyphs, v, px) {
  if (v.scale < 1) return;
  const x0 = -v.ox / v.scale - 3, y0 = -v.oy / v.scale - 3;
  const x1 = (v.cw - v.ox) / v.scale + 3, y1 = (v.ch - v.oy) / v.scale + 4;
  ctx.lineWidth = Math.max(px(0.9), 0.08);
  ctx.strokeStyle = C.ink;
  for (const g of glyphs) {
    if (g.x < x0 || g.x > x1 || g.y < y0 || g.y > y1) continue;
    const { x, y, s } = g;
    switch (g.k) {
      case 'mtn': {
        const w = 1.7 * s, h = 2.1 * s, peak = x + (g.j - 0.5) * 0.6 * s;
        ctx.beginPath();
        ctx.moveTo(x - w, y);
        ctx.lineTo(peak, y - h);
        ctx.lineTo(x + w, y);
        ctx.closePath();
        ctx.fillStyle = C.mtn;
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(peak, y - h);
        ctx.lineTo(x + w, y);
        ctx.lineTo(peak + 0.3 * w, y);
        ctx.closePath();
        ctx.fillStyle = 'rgba(59, 49, 38, 0.22)';
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x - w, y);
        ctx.lineTo(peak, y - h);
        ctx.lineTo(x + w, y);
        ctx.stroke();
        break;
      }
      case 'hill': {
        const w = 1.15 * s;
        ctx.beginPath();
        ctx.moveTo(x - w, y);
        ctx.quadraticCurveTo(x, y - 1.4 * s, x + w, y);
        ctx.fillStyle = C.hill;
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x + 0.15 * w, y - 0.55 * s);
        ctx.quadraticCurveTo(x + 0.55 * w, y - 0.45 * s, x + 0.7 * w, y - 0.1 * s);
        ctx.stroke();
        break;
      }
      case 'tree': {
        const r = 0.5 * s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y - r);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y - r * 1.6, r, 0, Math.PI * 2);
        ctx.fillStyle = C.tree;
        ctx.fill();
        ctx.stroke();
        break;
      }
      case 'marsh': {
        ctx.beginPath();
        ctx.moveTo(x - 0.8 * s, y);
        ctx.lineTo(x + 0.8 * s, y);
        for (const k of [-1, 0, 1]) {
          ctx.moveTo(x + k * 0.35 * s, y);
          ctx.lineTo(x + k * 0.5 * s, y - (k ? 0.5 : 0.75) * s);
        }
        ctx.stroke();
        break;
      }
      case 'dune': {
        ctx.beginPath();
        ctx.moveTo(x - 0.7 * s, y);
        ctx.quadraticCurveTo(x - 0.1 * s, y - 0.5 * s, x + 0.7 * s, y);
        ctx.stroke();
        break;
      }
    }
  }
}

function settlementSymbol(ctx, f, s, px) {
  const [x, y] = f.at;
  ctx.lineWidth = Math.max(px(1.2), 0.12);
  ctx.strokeStyle = C.ink;
  ctx.fillStyle = C.ink;
  const circle = (r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); };
  switch (f.kind) {
    case 'capital': {
      circle(s);
      ctx.fillStyle = C.land;
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? s * 0.32 : s * 0.8;
        ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fillStyle = C.ink;
      ctx.fill();
      break;
    }
    case 'city':
      circle(s);
      ctx.fillStyle = C.land;
      ctx.fill();
      ctx.stroke();
      circle(s * 0.45);
      ctx.fillStyle = C.ink;
      ctx.fill();
      break;
    case 'village':
      circle(s);
      ctx.fillStyle = C.land;
      ctx.fill();
      ctx.stroke();
      break;
    case 'fort':
      ctx.beginPath();
      ctx.rect(x - s, y - s, 2 * s, 2 * s);
      ctx.fill();
      ctx.strokeStyle = C.land;
      ctx.lineWidth = Math.max(px(0.8), 0.08);
      ctx.strokeRect(x - s * 0.55, y - s * 0.55, s * 1.1, s * 1.1);
      break;
    case 'ruin':
      circle(s);
      ctx.fillStyle = C.land;
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - s * 0.7, y + s * 0.7);
      ctx.lineTo(x + s * 0.7, y - s * 0.7);
      ctx.stroke();
      break;
    case 'landmark':
      ctx.beginPath();
      ctx.moveTo(x, y - s * 1.1);
      ctx.lineTo(x + s, y + s * 0.7);
      ctx.lineTo(x - s, y + s * 0.7);
      ctx.closePath();
      ctx.fill();
      break;
    default:
      circle(s);
      ctx.fill();
  }
}

export function settlementSize(f, v) {
  const K = SETTLEMENT_KINDS[f.kind] || SETTLEMENT_KINDS.town;
  return Math.max(K.size, 3.5 / v.scale);
}

function settlementLabel(ctx, v, f, s, alpha) {
  const K = SETTLEMENT_KINDS[f.kind] || SETTLEMENT_KINDS.town;
  const [x, y] = f.at;
  const st = { sc: K.sc, italic: K.italic, alpha };
  const gap = s + 0.5;
  switch (f.labelPos) {
    case 'left': return textAt(ctx, v, x - gap, y, f.name, K.font, { ...st, align: 'right' });
    case 'above': return textAt(ctx, v, x, y - gap - K.font * 0.45, f.name, K.font, st);
    case 'below': return textAt(ctx, v, x, y + gap + K.font * 0.5, f.name, K.font, st);
    default: return textAt(ctx, v, x + gap, y, f.name, K.font, { ...st, align: 'left' });
  }
}

function riverLabel(ctx, v, f, pts, alpha) {
  if (!f.name || pts.length < 2) return;
  const mid = Math.floor(pts.length / 2);
  const a = pts[Math.max(0, mid - 1)], b = pts[Math.min(pts.length - 1, mid + 1)];
  let ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  if (ang > Math.PI / 2) ang -= Math.PI;
  if (ang < -Math.PI / 2) ang += Math.PI;
  const off = 1.4;
  const p = pts[mid];
  textAt(ctx, v, p[0] + Math.sin(ang) * off, p[1] - Math.cos(ang) * off, f.name, 1.7, {
    italic: true, color: C.water, rotate: ang, spacing: 0.1, alpha,
  });
}

function drawFeatures(ctx, m, v, o, px) {
  const alphaOf = (f) => (o.dimTentative && f.status !== 'canon' ? 0.4 : 1);
  const by = (type) => m.features.filter((f) => f.type === type);
  const L = o.layers;

  if (L.regions) {
    for (const f of by('region')) {
      if (f.points.length < 3) continue;
      const path = curvePath(f.points, true);
      const a = alphaOf(f);
      ctx.globalAlpha = a * 0.15;
      ctx.fillStyle = f.color || REGION_COLORS[0];
      ctx.fill(path);
      ctx.globalAlpha = a * 0.85;
      ctx.strokeStyle = f.color || REGION_COLORS[0];
      ctx.lineWidth = Math.max(px(1.6), 0.16);
      ctx.setLineDash([Math.max(px(7), 0.7), Math.max(px(4), 0.4)]);
      ctx.stroke(path);
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  }

  const riverPts = new Map();
  if (L.rivers) {
    ctx.strokeStyle = C.river;
    ctx.lineCap = 'round';
    for (const f of by('river')) {
      const pts = sampleCurve(f.points);
      riverPts.set(f.id, pts);
      const w1 = f.width ?? 0.7, w0 = Math.min(0.15, w1);
      const lens = [0];
      for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const total = lens[lens.length - 1] || 1;
      ctx.globalAlpha = alphaOf(f);
      for (let i = 0; i < pts.length - 1; i++) {
        ctx.lineWidth = Math.max(px(1), w0 + (w1 - w0) * (lens[i] / total));
        ctx.beginPath();
        ctx.moveTo(pts[i][0], pts[i][1]);
        ctx.lineTo(pts[i + 1][0], pts[i + 1][1]);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }

  if (L.roads) {
    ctx.strokeStyle = C.road;
    ctx.lineCap = 'butt';
    for (const f of by('road')) {
      ctx.globalAlpha = alphaOf(f);
      ctx.lineWidth = Math.max(px(1.3), 0.2);
      ctx.setLineDash([Math.max(px(5), 0.8), Math.max(px(3.5), 0.55)]);
      ctx.stroke(curvePath(f.points, false));
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    ctx.lineCap = 'round';
  }

  if (L.settlements) {
    for (const f of by('settlement')) {
      ctx.globalAlpha = alphaOf(f);
      settlementSymbol(ctx, f, settlementSize(f, v), px);
      ctx.globalAlpha = 1;
    }
  }

  // Text last, so names sit above every symbol and line.
  if (L.regions) {
    for (const f of by('region')) {
      if (f.points.length < 3 || !f.name) continue;
      const c = centroid(f.points);
      textAt(ctx, v, c[0], c[1], f.name, regionLabelSize(f), {
        sc: true, spacing: 0.35, color: f.color || C.ink, halo: false, alpha: alphaOf(f) * 0.85,
      });
    }
  }
  if (L.rivers) for (const f of by('river')) riverLabel(ctx, v, f, riverPts.get(f.id), alphaOf(f));
  if (L.roads) {
    for (const f of by('road')) {
      if (!f.name) continue;
      const pts = sampleCurve(f.points);
      const p = pts[Math.floor(pts.length / 2)];
      textAt(ctx, v, p[0], p[1] - 1.3, f.name, 1.5, { italic: true, color: C.road, alpha: alphaOf(f) });
    }
  }
  if (L.settlements) for (const f of by('settlement')) settlementLabel(ctx, v, f, settlementSize(f, v), alphaOf(f));
  if (L.labels) {
    for (const f of by('label')) {
      const st = labelStyle(f);
      textAt(ctx, v, f.at[0], f.at[1], f.name || '', f.size || 4, {
        sc: st.sc, italic: st.italic, spacing: st.spacing, color: st.color,
        rotate: ((f.rotation || 0) * Math.PI) / 180, alpha: alphaOf(f), halo: f.style === 'water' ? false : undefined,
      });
    }
  }
}

function niceLength(maxKm) {
  const p = Math.pow(10, Math.floor(Math.log10(maxKm)));
  for (const k of [5, 2, 1]) if (k * p <= maxKm) return k * p;
  return p;
}

function drawScaleBar(ctx, v, kmPerCell) {
  const kmPerPx = kmPerCell / v.scale;
  const km = niceLength(160 * kmPerPx);
  const len = km / kmPerPx;
  const x = 20, y = v.ch - 28;
  ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
  ctx.fillStyle = 'rgba(239, 229, 201, 0.85)';
  ctx.fillRect(x - 8, y - 18, len + 16 + 40, 32);
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 ? C.land : C.ink;
    ctx.fillRect(x + (i * len) / 4, y, len / 4, 5);
  }
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, len, 5);
  ctx.fillStyle = C.ink;
  ctx.font = `12px ${SERIF}`;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';
  ctx.fillText('0', x - 3, y - 2);
  ctx.textAlign = 'center';
  ctx.fillText(`${km} km`, x + len, y - 2);
}

// m: { w, h, coast, glyphs, tint, features, kmPerCell }
// o: { layers, grid, dimTentative, ref, export }
export function drawMap(ctx, m, v, o) {
  const { w, h } = m;
  const px = (n) => n / v.scale;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = C.outside;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  setWorld(ctx, v);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  ctx.fillStyle = C.sea;
  ctx.fillRect(0, 0, w, h);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const coast = m.coast.path;
  for (const r of [3.4, 2.3, 1.2]) {
    ctx.lineWidth = 2 * r + px(1.1);
    ctx.strokeStyle = C.seaLine;
    ctx.stroke(coast);
    ctx.lineWidth = 2 * r - px(1.1);
    ctx.strokeStyle = C.sea;
    ctx.stroke(coast);
  }
  ctx.fillStyle = C.land;
  ctx.fill(coast, 'evenodd');

  if (o.layers.terrain && m.tint) {
    ctx.save();
    ctx.clip(coast, 'evenodd');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = 0.55;
    ctx.drawImage(m.tint, 0, 0, w, h);
    ctx.restore();
  }

  if (o.grid) {
    ctx.strokeStyle = 'rgba(59, 49, 38, 0.14)';
    ctx.lineWidth = px(1);
    ctx.beginPath();
    for (let x = 10; x < w; x += 10) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    for (let y = 10; y < h; y += 10) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
  }

  if (o.layers.terrain) drawGlyphs(ctx, m.glyphs, v, px);

  ctx.strokeStyle = C.ink;
  ctx.lineWidth = Math.max(px(1.3), 0.14);
  ctx.stroke(coast);

  drawFeatures(ctx, m, v, o, px);
  setWorld(ctx, v);

  if (o.ref && o.ref.img && o.ref.opacity > 0) {
    const img = o.ref.img;
    const k = Math.min(w / img.width, h / img.height);
    const iw = img.width * k, ih = img.height * k;
    ctx.globalAlpha = o.ref.opacity;
    ctx.drawImage(img, (w - iw) / 2, (h - ih) / 2, iw, ih);
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  setWorld(ctx, v);
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = px(2);
  ctx.strokeRect(0, 0, w, h);

  if (m.kmPerCell) drawScaleBar(ctx, v, m.kmPerCell);
}
