// Terrain grid: one byte per cell, painted with a brush. The coastline, the
// terrain tint and the terrain glyphs are all derived from the grid, so the
// saved data is exactly what was painted.

export const TYPES = [
  { ch: '.', id: 'water',     label: 'Water',     swatch: '#a9c1c2', tint: null },
  { ch: 'p', id: 'plains',    label: 'Plains',    swatch: '#efe5c9', tint: null },
  { ch: 'f', id: 'forest',    label: 'Forest',    swatch: '#9db07a', tint: [157, 176, 122] },
  { ch: 'h', id: 'hills',     label: 'Hills',     swatch: '#d9c595', tint: [217, 197, 149] },
  { ch: 'm', id: 'mountains', label: 'Mountains', swatch: '#bdb1a0', tint: [189, 177, 160] },
  { ch: 's', id: 'marsh',     label: 'Marsh',     swatch: '#a7b896', tint: [167, 184, 150] },
  { ch: 'd', id: 'desert',    label: 'Desert',    swatch: '#e9d193', tint: [233, 209, 147] },
];
const TYPE_BY_CH = Object.fromEntries(TYPES.map((t, i) => [t.ch, i]));
const T = Object.fromEntries(TYPES.map((t, i) => [t.id, i]));

// Deterministic per-cell randomness, so glyphs don't jump around between redraws.
export function hash(x, y, k = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(k | 0, 1013904223)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function vnoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, seed), b = hash(xi + 1, yi, seed);
  const c = hash(xi, yi + 1, seed), d = hash(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x, y, seed) {
  return 0.6 * vnoise(x, y, seed) + 0.4 * vnoise(x * 2.3 + 17.1, y * 2.3 - 9.4, seed + 7);
}

export class Terrain {
  constructor(w, h, cells) {
    this.w = w;
    this.h = h;
    this.cells = cells || new Uint8Array(w * h);
  }

  typeAt(wx, wy) {
    const x = Math.floor(wx), y = Math.floor(wy);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return -1;
    return this.cells[y * this.w + x];
  }

  // Paint a disc of radius r (in cells). `ragged` roughens the brush edge with
  // noise fixed in world space, so strokes get natural-looking coastlines.
  stamp(cx, cy, r, type, ragged = 0, landOnly = false) {
    const reach = r * (1 + ragged * 0.6) + 1;
    const x0 = Math.max(0, Math.floor(cx - reach)), x1 = Math.min(this.w - 1, Math.ceil(cx + reach));
    const y0 = Math.max(0, Math.floor(cy - reach)), y1 = Math.min(this.h - 1, Math.ceil(cy + reach));
    const f = 1 / Math.max(1.5, r * 0.6);
    let changed = false;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        const d = Math.sqrt(dx * dx + dy * dy);
        let lim = r;
        if (ragged > 0 && r >= 1.5) lim = r * (1 + ragged * 1.2 * (fbm(x * f, y * f, 11) - 0.5));
        if (d > lim) continue;
        const i = y * this.w + x;
        if (landOnly && type !== 0 && this.cells[i] === 0) continue;
        if (this.cells[i] !== type) {
          this.cells[i] = type;
          changed = true;
        }
      }
    }
    return changed;
  }

  // One string per row, one character per cell: diffs line by line in git and
  // reads as ASCII art.
  encode() {
    const rows = [];
    for (let y = 0; y < this.h; y++) {
      let s = '';
      for (let x = 0; x < this.w; x++) s += TYPES[this.cells[y * this.w + x]].ch;
      rows.push(s);
    }
    return rows;
  }

  static decode(w, h, rows) {
    const t = new Terrain(w, h);
    for (let y = 0; y < h; y++) {
      const row = rows[y] || '';
      for (let x = 0; x < w; x++) t.cells[y * w + x] = TYPE_BY_CH[row[x]] ?? 0;
    }
    return t;
  }
}

// Marching squares over cell centres. Values are lightly blurred for smooth
// curves, then clamped to their side of 0.5 so every painted cell stays land
// and every water cell stays water.
export function buildCoast(t) {
  const W = t.w, H = t.h, SW = W + 2, SH = H + 2;
  const m = new Float32Array(SW * SH);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) if (t.cells[y * W + x]) m[(y + 1) * SW + x + 1] = 1;

  const tmp = new Float32Array(SW * SH), v = new Float32Array(SW * SH);
  for (let j = 0; j < SH; j++)
    for (let i = 0; i < SW; i++) {
      const k = j * SW + i;
      tmp[k] = ((i > 0 ? m[k - 1] : 0) + 2 * m[k] + (i < SW - 1 ? m[k + 1] : 0)) / 4;
    }
  for (let j = 0; j < SH; j++)
    for (let i = 0; i < SW; i++) {
      const k = j * SW + i;
      const b = ((j > 0 ? tmp[k - SW] : 0) + 2 * tmp[k] + (j < SH - 1 ? tmp[k + SW] : 0)) / 4;
      v[k] = m[k] ? Math.max(b, 0.56) : Math.min(b, 0.44);
    }

  // Edge keys: horizontal edge (i,j)-(i+1,j) is even, vertical (i,j)-(i,j+1) is odd.
  const N = SW * SH * 2;
  const nb = new Int32Array(N * 2).fill(-1);
  const px = new Float32Array(N), py = new Float32Array(N);
  const used = [];
  const point = (key) => {
    const e = key >> 1, i = e % SW, j = (e - i) / SW;
    const va = v[j * SW + i];
    if (key & 1) {
      const vb = v[(j + 1) * SW + i];
      px[key] = i - 0.5;
      py[key] = j - 0.5 + (0.5 - va) / (vb - va);
    } else {
      const vb = v[j * SW + i + 1];
      px[key] = i - 0.5 + (0.5 - va) / (vb - va);
      py[key] = j - 0.5;
    }
  };
  const link = (a, b) => {
    if (nb[a * 2] === -1) {
      point(a);
      used.push(a);
      nb[a * 2] = b;
    } else nb[a * 2 + 1] = b;
  };
  const seg = (a, b) => { link(a, b); link(b, a); };

  for (let j = 0; j < SH - 1; j++) {
    for (let i = 0; i < SW - 1; i++) {
      const k = j * SW + i;
      const tl = v[k] >= 0.5, tr = v[k + 1] >= 0.5, br = v[k + SW + 1] >= 0.5, bl = v[k + SW] >= 0.5;
      const c = (tl ? 8 : 0) | (tr ? 4 : 0) | (br ? 2 : 0) | (bl ? 1 : 0);
      if (c === 0 || c === 15) continue;
      const Te = k * 2, Be = (k + SW) * 2, Le = k * 2 + 1, Re = (k + 1) * 2 + 1;
      switch (c) {
        case 1: case 14: seg(Le, Be); break;
        case 2: case 13: seg(Be, Re); break;
        case 3: case 12: seg(Le, Re); break;
        case 4: case 11: seg(Te, Re); break;
        case 6: case 9: seg(Te, Be); break;
        case 7: case 8: seg(Le, Te); break;
        case 5: case 10: {
          const centre = (v[k] + v[k + 1] + v[k + SW] + v[k + SW + 1]) / 4 >= 0.5;
          if ((c === 5) === centre) { seg(Le, Te); seg(Be, Re); }
          else { seg(Le, Be); seg(Te, Re); }
          break;
        }
      }
    }
  }

  const visited = new Uint8Array(N);
  const loops = [];
  for (const s of used) {
    if (visited[s]) continue;
    const pts = [];
    let prev = -1, cur = s;
    for (;;) {
      visited[cur] = 1;
      pts.push(px[cur], py[cur]);
      const next = nb[cur * 2] === prev ? nb[cur * 2 + 1] : nb[cur * 2];
      if (next === -1 || next === s || visited[next]) break;
      prev = cur;
      cur = next;
    }
    if (pts.length >= 6) loops.push(pts);
  }

  const path = new Path2D();
  for (const a of loops) {
    const n = a.length / 2;
    path.moveTo((a[0] + a[2]) / 2, (a[1] + a[3]) / 2);
    for (let k = 1; k <= n; k++) {
      const p = k % n, q = (k + 1) % n;
      path.quadraticCurveTo(a[p * 2], a[p * 2 + 1], (a[p * 2] + a[q * 2]) / 2, (a[p * 2 + 1] + a[q * 2 + 1]) / 2);
    }
    path.closePath();
  }
  return { path, loops };
}

// Glyph placement on jittered lattices, sorted top to bottom so nearer
// mountains overlap farther ones.
export function buildGlyphs(t) {
  const g = [];
  const W = t.w, H = t.h;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ty = t.cells[y * W + x];
      if (ty === T.forest) {
        if (hash(x, y, 1) < 0.55)
          g.push({ k: 'tree', x: x + hash(x, y, 2), y: y + 0.4 + hash(x, y, 3) * 0.8, s: 0.85 + 0.3 * hash(x, y, 4) });
      } else if (ty === T.mountains) {
        if (y % 2 === 0 && x % 2 === ((y >> 1) & 1))
          g.push({ k: 'mtn', x: x + 0.5 + (hash(x, y, 5) - 0.5) * 1.1, y: y + 1.2 + (hash(x, y, 6) - 0.5) * 0.8, s: 0.8 + 0.55 * hash(x, y, 7), j: hash(x, y, 8) });
      } else if (ty === T.hills) {
        if (y % 3 === 0 && x % 3 === ((y / 3) & 1) && hash(x, y, 9) < 0.9)
          g.push({ k: 'hill', x: x + 0.5 + (hash(x, y, 10) - 0.5) * 1.2, y: y + 1 + (hash(x, y, 11) - 0.5) * 0.8, s: 0.85 + 0.4 * hash(x, y, 12) });
      } else if (ty === T.marsh) {
        if (y % 3 === 1 && x % 3 === ((y / 3) & 1) && hash(x, y, 13) < 0.8)
          g.push({ k: 'marsh', x: x + 0.5 + (hash(x, y, 14) - 0.5), y: y + 0.6, s: 0.8 + 0.4 * hash(x, y, 15) });
      } else if (ty === T.desert) {
        if (y % 2 === 0 && x % 2 === 0 && hash(x, y, 16) < 0.6)
          g.push({ k: 'dune', x: x + 0.5 + (hash(x, y, 17) - 0.5), y: y + 0.5 + (hash(x, y, 18) - 0.5), s: 0.8 + 0.4 * hash(x, y, 19) });
      }
    }
  }
  g.sort((a, b) => a.y - b.y);
  return g;
}

// One pixel per cell; drawn scaled up with smoothing it becomes a soft wash.
export function buildTint(t, canvas) {
  const c = canvas || document.createElement('canvas');
  if (c.width !== t.w || c.height !== t.h) {
    c.width = t.w;
    c.height = t.h;
  }
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(t.w, t.h);
  for (let i = 0; i < t.cells.length; i++) {
    const tint = TYPES[t.cells[i]].tint;
    if (!tint) continue;
    img.data[i * 4] = tint[0];
    img.data[i * 4 + 1] = tint[1];
    img.data[i * 4 + 2] = tint[2];
    img.data[i * 4 + 3] = 255;
  }
  // Blur once so cell edges read as a soft wash rather than pixels.
  const raw = document.createElement('canvas');
  raw.width = t.w;
  raw.height = t.h;
  raw.getContext('2d').putImageData(img, 0, 0);
  ctx.clearRect(0, 0, t.w, t.h);
  ctx.filter = 'blur(0.8px)';
  ctx.drawImage(raw, 0, 0);
  ctx.filter = 'none';
  return c;
}
