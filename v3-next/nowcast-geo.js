// HOCO Nowcast: turns the chance grids into the same colour bands and points as an Hourcast map, off the page's main
// thread. Every step is prepared ahead of time, so moving through the hours and playing them stay smooth.
import { contours } from './vendor-d3-contour.js';
const my = (l) => Math.log(Math.tan(Math.PI / 4 + l * Math.PI / 360)), latOf = (y) => Math.atan(Math.exp(y)) * 360 / Math.PI - 90;

// ---- one map from one or two grids (England and Ireland are worked out separately and joined over the Irish Sea)
function joined(A, B) {
  const [nc, nr] = A.dim, [W, N, E, S] = A.box, dx = (E - W) / nc, y0 = my(N), dy = (y0 - my(S)) / nr, g = { nc, nr, W, y0, dx, dy };
  if (!B) return { ...g, take: (a) => a };
  const [bc, br] = B.dim, bW = B.box[0], by0 = my(B.box[1]), add = Math.round((W - bW) / dx), M = nc + add, over = bc - add, off = (y0 - by0) / dy;
  return { nc: M, nr, W: bW, y0, dx, dy, take: (a, b) => { const o = new Float32Array(M * nr); for (let r = 0; r < nr; r++) { const q = r + off, r0 = Math.floor(q), f = q - r0, ok = b && r0 >= 0 && r0 < br - 1; for (let c = 0; c < M; c++) { const x = c - add, v = x >= 0 ? a[r * nc + x] : 0, u = ok && c < bc ? b[r0 * bc + c] * (1 - f) + b[(r0 + 1) * bc + c] * f : -1, w = x < 0 ? 0 : u < 0 ? 1 : Math.min(1, x / over); o[r * M + c] = u < 0 ? v * Math.min(1, (x + 1) / 10) : v * w + u * (1 - w); } } return o; } };
}
const inside = ([px, py], ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) c = !c; } return c; };
const area = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return Math.abs(a / 2); };
// the ground between two levels, as polygons with holes: rings nested an even number deep are outsides, the others holes
function between(lo, hi) {
  const R = [...lo.coordinates, ...(hi?.coordinates || [])].flat().map(r => ({ r, a: area(r), out: null })).filter(x => x.a > 0.4).sort((p, q) => q.a - p.a), out = [];
  for (let i = 0; i < R.length; i++) { const x = R[i]; let d = 0, up = null; for (let j = 0; j < i; j++) if (inside(x.r[0], R[j].r)) { d++; up = R[j]; } if (d % 2 && up?.poly) up.poly.push(x.r); else if (d % 2 === 0) { x.poly = [x.r]; out.push(x.poly); } }
  return out;
}
// chances ease off over the outer 15 km of the area (sea or next-door countries), with rounded corners (round: cells)
function toGeo(v, g, bands, round = 8) {
  const { nc, nr } = g, w = nc + 2, h = nr + 2, p = new Float64Array(w * h), F = []; let top = 0, at = 0; const edge = (c, r) => { const x = Math.min(c, nc - 1 - c) + 1, y = Math.min(r, nr - 1 - r) + 1; return x < round && y < round ? Math.max(0, round - Math.hypot(round - x, round - y)) : Math.min(x, y); };   // an empty border closes every shape
  for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) { const x = v[r * nc + c] / 2.5 * Math.min(1, edge(c, r) / 6); p[(r + 1) * w + c + 1] = x; if (x > top) { top = x; at = r * nc + c; } }
  const use = bands.filter(b => b.min <= top), C = use.length ? contours().size([w, h]).thresholds(use.map(b => b.min))(p) : [], ll = ([x, y]) => [+(g.W + (x - 1) * g.dx).toFixed(4), +latOf(g.y0 - (y - 1) * g.dy).toFixed(4)];
  use.forEach((b, i) => { const P = between(C[i], C[i + 1]); if (P.length) F.push({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: P.map(q => q.map(r => r.map(ll))) }, properties: { feature_type: 'polygon', layout: 'band', risk: b.min, band_min: b.min, band_max: b.max, band_label: b.label, fill: b.fill, ...(b.low ? { low_band: true, m_color: b.fill } : b.paint ? { m_color: b.fill } : {}) } }); });
  const put = (r, c) => F.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [+(g.W + (c + 0.5) * g.dx).toFixed(3), +latOf(g.y0 - (r + 0.5) * g.dy).toFixed(3)] }, properties: { feature_type: 'point', risk: +(v[r * nc + c] / 2.5).toFixed(1) } });
  if (top >= 0.5) { put((at / nc) | 0, at % nc); for (let r = 1; r < nr; r += 4) for (let c = 1; c < nc; c += 4) if (v[r * nc + c] >= 2) put(r, c); }
  return { type: 'FeatureCollection', properties: { hoco_layout: 'bands_v2' }, features: F };
}

let gen = 0; const rest = () => new Promise(r => setTimeout(r));
onmessage = async ({ data: q }) => {
  gen = q.gen; const g = joined(q.a, q.b);
  const srcOf = (r) => r?.grids || r?.hourly || [];
  const at = (r, step) => { const arr = srcOf(r); if (!arr.length) return null; const i = Math.floor(step / 3), f = (step % 3) / 3, a = arr[Math.min(i, arr.length - 1)], b = f && arr[i + 1]; if (!a || !b) return a || null; const o = new Float32Array(a.length); for (let k = 0; k < o.length; k++) o[k] = a[k] * (1 - f) + b[k] * f; return o; };
  for (const step of q.steps) { const a = at(q.a, step), v = a && g.take(a, q.b && at(q.b, step)); postMessage({ gen: q.gen, step, dur: q.dur || 60, geo: v ? toGeo(v, g, q.bands, q.round) : { type: 'FeatureCollection', properties: { hoco_layout: 'bands_v2' }, features: [] } }); await rest(); if (gen !== q.gen) return; }
};
