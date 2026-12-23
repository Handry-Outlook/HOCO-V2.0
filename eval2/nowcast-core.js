// HOCO Nowcast engine. Runs entirely in the browser.
// Hourcast says where storms are plausible; live strikes and radar say what is happening. Everything is a chance
// of lightning within 10 km in one 15-minute slot, on square ~5 km cells.
export const REGIONS = {
  England: { W: -10.234, E: 5.471, S: 48.788, N: 56.578 },
  Scotland: { W: -9.4482, E: 0, S: 55.9161, N: 60 },
};
// Previous tighter England box used by legacy clutter.json and demo .bin archive grids (remapped by lat/lon).
export const LEGACY_ENGLAND = { W: -6.6, E: 2.3, S: 49.7, N: 56.1 };
// All HOCO region boxes match index.html so contours never cut off inside the dotted region boundary.
// Ireland is kept for backwards compatibility with nowcast-lab.html (England now covers Ireland natively).
Object.assign(REGIONS, {
  Ireland: { ...REGIONS.England, W: -11.1, E: -5.2, S: 51.1, N: 55.6, src: 'England' },
  France: { W: -7.0322, E: 13.0095, S: 39.9218, N: 52.0203 },
  Germany: { W: 0.9558, E: 16.9409, S: 46.9809, N: 55.8567 },
  Poland: { W: 11.7142, E: 27.1252, S: 47.9787, N: 55.4243 },
  Baltics: { W: 11.6949, E: 36.4801, S: 52.7695, N: 63.4481 },
});
const O = () => globalThis.OPT || {};
export const LEADS = [15, 30, 45, 60, 90, 120, 150, 180];
export const NF = 17;   // inputs: strikes upstream -> [1, live, Hourcast, core, growth, trend, rate, past, top, hold, born]; none -> [1, Hourcast, core, wet, growth, far, past, core x Hourcast, top, hold, born]; then both: satellite flashes, how many, cloud top cooling, cloud top cold, flashes over a strong core, fast cooling over a strong core
export const R2D = 180 / Math.PI; const BASE = 0.075, RAD = 10;
const my = (lat) => Math.log(Math.tan(Math.PI / 4 + lat / R2D / 2)), latOf = (y) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * R2D;
const clip = (x, a, b) => x < a ? a : x > b ? b : x, pad = (n) => String(n).padStart(2, '0');
export const lgt = (p) => { p = clip(p, 0.0009, 0.9933); return Math.log(p / (1 - p)); }, sg = (x) => 1 / (1 + Math.exp(-x));

export function makeGrid(region, fine = 1, rad = RAD) {   // fine: 1 = ~5 km cells, 2 = ~2.5 km
  const DLON = BASE / fine, STEP = DLON / R2D;
  const R = typeof region === 'string' ? REGIONS[region] : region, { W, E, S, N } = R, yN = my(N), NC = fine * Math.ceil((E - W) / BASE), NR = fine * Math.ceil((yN - my(S)) / (BASE / R2D)), n = NC * NR;
  const mid = (S + N) / 2, KM = DLON * 111.32 * Math.cos(mid / R2D), DISK = [], q = Math.ceil(rad / KM);
  for (let i = -q; i <= q; i++) for (let j = -q; j <= q; j++) if (Math.hypot(i, j) * KM <= rad + 0.01) DISK.push([i, j]);
  const G = { region, R, W, yN, DLON, STEP, fine, NC, NR, n, KM, north: latOf(yN), south: latOf(yN - NR * STEP), east: W + NC * DLON };
  G.cell = (lat, lon) => { const c = Math.floor((lon - W) / DLON), r = Math.floor((yN - my(lat)) / STEP); return c < 0 || c >= NC || r < 0 || r >= NR ? -1 : r * NC + c; };
  G.row = (la) => (yN - my(la)) / STEP; G.lat = (r) => latOf(yN - (r + 0.5) * STEP); G.lon = (c) => W + (c + 0.5) * DLON;
  G.dilate = (src) => { const o = new Float32Array(n);
    for (let k = 0; k < n; k++) { const v = src[k]; if (!v) continue; const r = (k / NC) | 0, c = k % NC; for (const [i, j] of DISK) { const y = r + i, x = c + j; if (y >= 0 && y < NR && x >= 0 && x < NC) { const m = y * NC + x; if (o[m] < v) o[m] = v; } } } return o; };
  const box = (src, r) => { if (r < 1) return Float32Array.from(src); const t = new Float32Array(n), o = new Float32Array(n), w = 2 * r + 1;
    for (let y = 0; y < NR; y++) { let s = 0; const b = y * NC; for (let x = -r; x <= r; x++) s += src[b + clip(x, 0, NC - 1)]; for (let x = 0; x < NC; x++) { t[b + x] = s / w; s += src[b + Math.min(NC - 1, x + r + 1)] - src[b + Math.max(0, x - r)]; } }
    for (let x = 0; x < NC; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[clip(y, 0, NR - 1) * NC + x]; for (let y = 0; y < NR; y++) { o[y * NC + x] = s / w; s += t[Math.min(NR - 1, y + r + 1) * NC + x] - t[Math.max(0, y - r) * NC + x]; } } return o; };
  G.rad = (km) => { const s = km / KM; return Math.max(0, Math.round(Math.sqrt(4 * s * s + 1) / 2 - 0.5)); };
  G.blur = (src, km) => { const r = G.rad(km); if (!src.some(v => v)) return src; let a = src; for (let i = 0; i < 3; i++) a = box(a, r); return a; };
  return G;
}

// ---- strikes in 5-minute bins
export function binStrikes(G, points, t0, NB) { const bins = Array.from({ length: NB }, () => []); let n = 0;
  for (const p of points) { const b = Math.floor((p.t - t0) / 300); if (b < 0 || b >= NB) continue; const k = G.cell(p.lat, p.lon); if (k >= 0) { bins[b].push(k); n++; } } return { bins, n }; }
export const counts = (G, bins, a, b) => { const o = new Float32Array(G.n); for (let i = Math.max(0, a); i < b; i++) for (const k of bins[i] || []) o[k]++; return o; };
export const footprint = (G, bins, a, b) => { const o = new Float32Array(G.n); for (let i = Math.max(0, a); i < b; i++) for (const k of bins[i] || []) o[k] = 1; return G.dilate(o); };

// ---- radar: strongest echo per cell in dBZ, from the map's own composite tiles
// dBZ to mm/h (usual summer storm relation), capped so hail does not count as rain
export const MMH = Float32Array.from({ length: 100 }, (_, z) => z < 18 ? 0 : (10 ** (Math.min(z, 53) / 10) / 300) ** (1 / 1.4));
export async function radarFrame(G, ms, live = false, Z = 6) { const T2 = 2 ** Z;
  const d = new Date(ms), tx = (lo) => Math.floor((lo + 180) / 360 * T2), ty = (la) => Math.floor((1 - my(la) / Math.PI) / 2 * T2), out = new Uint8Array(G.n), rs = new Float32Array(G.n), rn = new Uint16Array(G.n); let got = 0; const jobs = [];
  for (let x = tx(G.W); x <= tx(G.east); x++) for (let y = ty(G.north); y <= ty(G.south); y++) jobs.push((async () => {
    const u = `https://rdr.windy.com/radar2/${live ? '' : 'archive/'}composite/${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}/${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}/${Z}/${x}/${y}/reflectivity.webp?multichannel=true`;
    let b; try { const r = await fetch(u); if (!r.ok) return; b = await createImageBitmap(await r.blob()); } catch (e) { return; }
    const N = b.width, cv = new OffscreenCanvas(N, N), g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); b.close?.(); const p = g.getImageData(0, 0, N, N).data; got++;
    for (let j = 0; j < N; j++) { const r = Math.floor((G.yN - Math.PI * (1 - 2 * (y + (j + 0.5) / N) / T2)) / G.STEP); if (r < 0 || r >= G.NR) continue;
      for (let i = 0; i < N; i++) { const q = (j * N + i) * 4, c0 = Math.floor(((x + (i + 0.5) / N) / T2 * 360 - 180 - G.W) / G.DLON); if (c0 >= 0 && c0 < G.NC) rn[r * G.NC + c0]++; if (p[q + 3] < 2 || (p[q + 2] > 200 && p[q] < 8 && p[q + 1] < 8)) continue; const z = (p[q] + p[q + 1]) / 2 * 56 / 94; if (z < 12) continue;
        const c = c0; if (c < 0 || c >= G.NC) continue; const k = r * G.NC + c; rs[k] += MMH[Math.min(99, Math.round(z))]; if (out[k] < z) out[k] = Math.round(z); } } })());
  await Promise.all(jobs); if (!got) return null; for (let k = 0; k < G.n; k++) if (rn[k]) rs[k] /= rn[k]; out.rain = rs; return out;   // out: strongest echo in each cell; rain: its average rate
}

// ---- motion: where the pattern (radar and strikes together) was 30 minutes earlier. Cells per 15 minutes, smooth over the map.
const TILE = 16, MAXS = 11; export const MOT = { pen: 0.001, sub: true, old: 0.5, turn: 10, fast: 1, cc: 40, lo: 4, half: 10 };
export function motion(G, pairs, last, foc) {   // pairs of [now, 30 minutes before]; a second, older pair steadies it
  const { NC, NR, n } = G, tr = Math.ceil(NR / TILE), tc = Math.ceil(NC / TILE), S = 2 * MAXS + 1, sc = Array.from({ length: tr * tc }, () => new Float64Array(S * S)), w = new Float64Array(tr * tc);
  // Only what stands out from its surroundings is followed (storm cores, not wide steady rain, which matches itself anywhere).
  if (MOT.cc) for (const [A0, B0, pw] of pairs) { const hp = (F) => { const m = G.blur(F, MOT.cc), o = new Float32Array(n); for (let k = 0; k < n; k++) o[k] = F[k] - m[k]; return o; }, A = hp(A0), B = hp(B0); for (let k = 0; k < n; k++) { const v = A[k]; if (Math.abs(v) < 0.06) continue; const r = (k / NC) | 0, c = k % NC, t = ((r / TILE) | 0) * tc + ((c / TILE) | 0), s = sc[t], vp = v * pw; w[t] += v * vp;
    for (let dy = -MAXS; dy <= MAXS; dy++) { const y = r - dy; if (y < 0 || y >= NR) continue; const q = y * NC + c, h = (dy + MAXS) * S + MAXS; for (let dx = Math.max(-MAXS, c - NC + 1), e = Math.min(MAXS, c); dx <= e; dx++) s[h + dx] += vp * B[q - dx]; } } }
  else for (const [A, B, pw] of pairs) for (let k = 0; k < n; k++) { const v = A[k] * pw, v0 = A[k]; if (v0 < 0.05) continue; const r = (k / NC) | 0, c = k % NC, t = ((r / TILE) | 0) * tc + ((c / TILE) | 0), s = sc[t]; w[t] += v;
    for (let dy = -MAXS; dy <= MAXS; dy++) { const y = r - dy; if (y < 0 || y >= NR) continue; for (let dx = -MAXS; dx <= MAXS; dx++) { const x = c - dx; if (x >= 0 && x < NC) { const d = v0 - B[y * NC + x]; s[(dy + MAXS) * S + dx + MAXS] += v * (1 - Math.min(1, Math.abs(d) * 1.2)); } } } }
  // best match, then its true peak between cells: whole cells alone only allow speeds in steps of 10 km/h
  const pen = MOT.pen, best = (s, tot) => { let m = -1, q = 0; const f = (i) => { const dy = ((i / S) | 0) - MAXS, dx = i % S - MAXS; return s[i] / (1 + pen * (dx * dx + dy * dy)); }; for (let i = 0; i < S * S; i++) { const v = f(i); if (v > m) { m = v; q = i; } } if (!(m > (MOT.cc ? 0.2 : 0.15) * tot)) return null; let x = q % S, y = (q / S) | 0;
    const pk = (a, b, c) => { const d = a - 2 * b + c; return d < 0 ? clip((a - c) / 2 / d, -0.5, 0.5) : 0; }; if (MOT.sub && x > 0 && x < S - 1 && y > 0 && y < S - 1) { const dx = pk(f(q - 1), m, f(q + 1)), dy = pk(f(q - S), m, f(q + S)); x += dx; y += dy; } return [(x - MAXS) / 2, (y - MAXS) / 2]; };
  const add = (L) => { const o = new Float64Array(S * S); for (const t of L) for (let i = 0; i < S * S; i++) o[i] += sc[t][i]; return o; }, ids = [...w.keys()], hot = new Set(); if (foc) for (let k = 0; k < n; k++) if (foc[k]) { const R = ((k / NC) | 0) / TILE | 0, C = (k % NC) / TILE | 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (R + i >= 0 && R + i < tr && C + j >= 0 && C + j < tc) hot.add((R + i) * tc + C + j); }
  // the overall movement comes from where lightning is, if anywhere
  const sum = (L) => L.reduce((a, i) => a + w[i], 0), all = sum([...hot]) > 5 ? [...hot] : ids, W0 = sum(all);
  const g = (W0 > 5 && best(add(all), W0)) || last?.raw || last?.g || [0, 0], U = new Float64Array(tr * tc), V = new Float64Array(tr * tc);
  for (let r = 0; r < tr; r++) for (let c = 0; c < tc; c++) { const L = []; let wt = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (r + i >= 0 && r + i < tr && c + j >= 0 && c + j < tc) { L.push((r + i) * tc + c + j); wt += w[L.at(-1)]; }
    const m = wt > (MOT.cc ? MOT.lo : 12) ? best(add(L), wt) : null, a = m ? wt / (wt + (MOT.cc ? MOT.half : 25)) : 0; U[r * tc + c] = (m ? m[0] : 0) * a + g[0] * (1 - a); V[r * tc + c] = (m ? m[1] : 0) * a + g[1] * (1 - a); }
  const u = new Float32Array(n), v = new Float32Array(n);
  for (let k = 0; k < n; k++) { const y = clip((((k / NC) | 0) + 0.5) / TILE - 0.5, 0, tr - 1), x = clip((k % NC + 0.5) / TILE - 0.5, 0, tc - 1), r = Math.min(tr - 2, y | 0), c = Math.min(tc - 2, x | 0), a = y - r, b = x - c, f = (Q) => (Q[r * tc + c] * (1 - b) + Q[r * tc + c + 1] * b) * (1 - a) + (Q[(r + 1) * tc + c] * (1 - b) + Q[(r + 1) * tc + c + 1] * b) * a; u[k] = f(U); v[k] = f(V); }
  // organised storms tend to track to the right of, and a little faster than, the echoes themselves
  const a = MOT.turn / R2D, C = Math.cos(a) * MOT.fast, Z = Math.sin(a) * MOT.fast; if (a || MOT.fast !== 1) { for (let k = 0; k < n; k++) { const p = u[k], q = v[k]; u[k] = p * C - q * Z; v[k] = p * Z + q * C; } return { g: [g[0] * C - g[1] * Z, g[0] * Z + g[1] * C], u, v, raw: g }; }
  return { g, u, v, raw: g };
}
export function carry(G, F, mot, min) { const { NC, NR, n } = G, o = new Float32Array(n), s = min / 15; if (!F.some(v => v)) return o;   // value now upstream of each place
  for (let k = 0; k < n; k++) { const y = ((k / NC) | 0) - mot.v[k] * s, x = k % NC - mot.u[k] * s, r = Math.floor(y), c = Math.floor(x); if (r < 0 || c < 0 || r >= NR - 1 || c >= NC - 1) continue; const a = y - r, b = x - c, q = r * NC + c;
    o[k] = (F[q] * (1 - b) + F[q + 1] * b) * (1 - a) + (F[q + NC] * (1 - b) + F[q + NC + 1] * b) * a; } return o; }

// ---- Hourcast on this grid. 20 km hourly chance -> 10 km, 15-minute chance (same archive ratio as before)
export const HC_K = 4.4 / 2.1 / 4;
export function hourGrid(G, pts) {   // pts: [lon, lat, risk %]
  const o = new Float32Array(G.n); if (pts.length < 3) return o; let { x0, y0, dx, dy, nx, ny } = G.R;
  if (!dx) { const gap = (i) => { const v = [...new Set(pts.map(p => +p[i].toFixed(3)))].sort((a, b) => a - b), d = v.slice(1).map((x, j) => x - v[j]).filter(x => x > 0.02).sort((a, b) => a - b); return d[d.length >> 1] || 0.15; }; dx = gap(0); dy = gap(1); x0 = Math.min(...pts.map(p => p[0])) - 2 * dx; y0 = Math.max(...pts.map(p => p[1])) + 2 * dy; nx = Math.round((Math.max(...pts.map(p => p[0])) - x0) / dx) + 4; ny = Math.round((y0 - Math.min(...pts.map(p => p[1]))) / dy) + 4; } const L = new Float32Array(nx * ny);
  const ph = (v) => { let a = 0, b = 0; for (const q of v) { a += Math.cos(2 * Math.PI * q); b += Math.sin(2 * Math.PI * q); } return Math.atan2(b, a) / 2 / Math.PI; }, ox = ph(pts.map(p => (p[0] - x0) / dx)), oy = ph(pts.map(p => (y0 - p[1]) / dy));
  for (const p of pts) { const i = Math.round((p[0] - x0) / dx - ox), j = Math.round((y0 - p[1]) / dy - oy); if (i >= 0 && j >= 0 && i < nx && j < ny) L[j * nx + i] = Math.min(1, p[2] / 100); }
  for (let k = 0; k < G.n; k++) { const u = (G.lon(k % G.NC) - x0) / dx - ox, v = (y0 - G.lat((k / G.NC) | 0)) / dy - oy, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j; if (i < 0 || j < 0 || i >= nx - 1 || j >= ny - 1) continue; const q = j * nx + i;
    o[k] = (L[q] * (1 - a) + L[q + 1] * a) * (1 - b) + (L[q + nx] * (1 - a) + L[q + nx + 1] * a) * b; } return o; }
const riskVal = (p) => { const v = parseFloat(p?.risk ?? p?.risk_pct ?? p?.prob ?? p?.probability ?? p?.percent ?? p?.percentage); return Number.isFinite(v) ? clip(v, 0, 100) : 0; };
export const pointsOf = (g) => (g?.features || []).filter(f => f.geometry?.type === 'Point' && riskVal(f.properties) > 0).map(f => [...f.geometry.coordinates.slice(0, 2), riskVal(f.properties)]);
// Generalized GeoJSON -> Float32Array grid converter: handles both Point grids and Polygon/MultiPolygon contours (with holes).
export function geoToGrid(G, g) {
  const pts = pointsOf(g);
  if (pts.length >= 3) return hourGrid(G, pts);
  const out = new Float32Array(G.n), feats = g?.features || [];
  const inRing = (ring, x, y) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  let any = false;
  for (const f of feats) {
    const rv = riskVal(f.properties);
    if (rv <= 0 || !f.geometry) continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : null;
    if (!polys) continue;
    const pVal = rv / 100;
    for (const poly of polys) {
      const outer = poly[0];
      if (!outer || outer.length < 3) continue;
      let minLo = Infinity, maxLo = -Infinity, minLa = Infinity, maxLa = -Infinity;
      for (const pt of outer) {
        if (pt[0] < minLo) minLo = pt[0]; if (pt[0] > maxLo) maxLo = pt[0];
        if (pt[1] < minLa) minLa = pt[1]; if (pt[1] > maxLa) maxLa = pt[1];
      }
      const c0 = Math.max(0, Math.floor((minLo - G.W) / G.DLON)), c1 = Math.min(G.NC - 1, Math.ceil((maxLo - G.W) / G.DLON));
      const r0 = Math.max(0, Math.floor((G.yN - my(Math.min(85, maxLa))) / G.STEP)), r1 = Math.min(G.NR - 1, Math.ceil((G.yN - my(Math.max(-85, minLa))) / G.STEP));
      const holes = poly.slice(1);
      for (let r = r0; r <= r1; r++) {
        const la = G.lat(r), rowOff = r * G.NC;
        for (let c = c0; c <= c1; c++) {
          if (out[rowOff + c] >= pVal) continue;
          const lo = G.lon(c);
          if (inRing(outer, lo, la) && !holes.some(h => inRing(h, lo, la))) { out[rowOff + c] = pVal; any = true; }
        }
      }
    }
  }
  return any ? G.blur(out, G.KM) : out;
}

// ---- one day (or the live feed): D = { G, t0, bins, radar: Map(ms -> frame), hc: [{a, b, g}] }
// Fixed false echoes (offshore wind farms and the like) read as extreme storms day after day. G.clutter marks those 5 km cells; they are blanked before use.
const tidy = new WeakMap(); export function echo(D, ms) { const { G } = D, z = D.radar.get(ms); if (!z || !G.clutter) return z || null; let o = tidy.get(z); if (!o) { o = z.slice(); if (z.rain) o.rain = z.rain.slice(); const f = G.fine, nc = G.NC / f; for (let k = 0; k < G.n; k++) if (o[k] && G.clutter[(((k / G.NC) | 0) / f | 0) * nc + ((k % G.NC) / f | 0)]) { o[k] = 0; if (o.rain) o.rain[k] = 0; } tidy.set(z, o); } return o; }
// ---- satellite (D.li, D.ir: Map(ms -> image on the 5 km grid)). The view from over the equator puts a 9.5 km tall cloud too far north; moved back here.
export const LLAG = 15, ILAG = 30, bt = (v) => 32 - 112 * v / 255;   // minutes behind: flashes, cloud tops. bt: brightness to °C
const seen = new WeakMap(); export function sky(D, kind, ms) { const { G } = D, z = D[kind]?.get(ms); if (!z) return null; let o = seen.get(z); if (o) return o; o = new Uint8Array(G.n); const { NC, NR } = G;
  if (!G.par) { G.par = []; for (let r = 0; r < NR; r++) { const la = G.lat(r) / R2D, H = 42164 / 6371, km = (lo) => { const g = Math.acos(Math.cos(la) * Math.cos(lo)), v = Math.atan2(Math.sin(g), Math.cos(g) - 1 / H), d = 9.5 * Math.tan(Math.min(v, 1.35)), az = Math.atan2(Math.sin(lo), Math.sin(la) * Math.cos(lo)); return [d * Math.cos(az), d * Math.sin(az)]; }, m = km(G.lon(NC / 2) / R2D), w = 111.32 * Math.cos(la) * G.DLON; G.par.push([Math.round(m[0] / w), Math.round(m[1] / w)]); } }
  for (let r = 0; r < NR; r++) { const [n, e] = G.par[r], y = r - n; if (y < 0) continue; for (let c = Math.max(0, -e); c < Math.min(NC, NC - e); c++) o[r * NC + c] = z[y * NC + c + e]; } seen.set(z, o); return o; }
export const satTimes = (T) => ({ li: [0, 5, 10].map(m => (Math.floor((T / 60 - LLAG) / 5) * 5 - m) * 60000), ir: [0, 20].map(m => (Math.floor((T / 60 - ILAG) / 10) * 10 - m) * 60000) });
export const RLAG = 10;   // the newest radar frame used is 10 minutes old
// the hour's map from the newest Hourcast already issued at time T
export const hcStep = (D, t, T) => { let m = null; for (const w of D.hc) if (t >= w.a && t < w.b && (w.i || 0) <= T && (!m || (w.i || 0) > (m.i || 0))) m = w; return m; };
// Each hourly map comes from the weather at the START of its hour, so between two hours both are used: 14:45 is a quarter of the 14:00 map and three quarters of the 15:00 one.
export const BLEND = { mode: 1 };   // 1: maps sit at the start of the hour, 0.5: in the middle, 0: no blending
export function hcAt(D, t, T) { const m = hcStep(D, t, T); if (!m || !BLEND.mode) return m?.g; const s = m.b - m.a, f = (t - m.a) / s - (BLEND.mode === 1 ? 0 : 0.5), o = hcStep(D, f >= 0 ? m.b + 1 : m.a - 1, T); if (!o || !f) return m.g; const w = Math.abs(f), key = m.a + '|' + o.a + '|' + (m.i || 0) + '|' + (o.i || 0) + '|' + w.toFixed(3), c = (D.hcm ??= new Map()); let g = c.get(key);
  if (!g) { g = new Float32Array(D.G.n); for (let k = 0; k < g.length; k++) g[k] = (1 - w) * m.g[k] + w * o.g[k]; c.set(key, g); if (c.size > 60) c.delete(c.keys().next().value); } return g; }
function trust(D, b0) {   // lightning seen in the last 2 hours against what Hourcast expected
  const { G } = D; D.slot ??= new Map(); let so = 0, se = 0, m = 0;
  for (let b = b0 - 21; b <= b0; b += 3) { if (b < 3) continue; if (!D.slot.has(b)) { const h = hcAt(D, D.t0 + b * 300 - 450, D.t0 + b * 300 - 900); let v = null; if (h) { const o = footprint(G, D.bins, b - 3, b); v = [0, 0]; for (let k = 0; k < G.n; k++) { v[0] += o[k]; v[1] += h[k] * HC_K; } } D.slot.set(b, v); } const v = D.slot.get(b); if (v) { so += v[0]; se += v[1]; m++; } }
  return m ? clip((so / m / G.n + 0.02) / (se / m / G.n + 0.02), O().trustMin ?? 0.5, 2) : 1; }
export function state(D, b0, given, tr) {   // given: motion worked out on the 5 km grid   // everything known at issue time
  const { G } = D, n = G.n, T = D.t0 + b0 * 300, lag = D.lag ?? RLAG, fr = (m) => echo(D, (T - (lag + m) * 60) * 1000), z0 = fr(0), z1 = fr(15), z2 = fr(30), z3 = fr(45);
  const still = new Uint8Array(n), zs = [z0, z1, z2, z3].filter(Boolean); if (zs.length > 2) for (let k = 0; k < n; k++) { if (z0[k] < 18) continue; let a = 99, b = 0; for (const z of zs) { if (z[k] < a) a = z[k]; if (z[k] > b) b = z[k]; } if (b - a <= 3) still[k] = 1; }   // echoes that never change are not weather
  const pat = (z, a) => { const o = new Float32Array(n); if (z) for (let k = 0; k < n; k++) o[k] = still[k] ? 0 : clip((z[k] - 18) / 30, 0, 1); const s = G.blur(counts(G, D.bins, a - 3, a), 4); for (let k = 0; k < n; k++) if (s[k]) o[k] = Math.min(1.5, o[k] + 0.4 * Math.log1p(4 * s[k])); return G.blur(o, 3); };
  const back = Math.round(lag / 5), pairs = given ? null : [[pat(z0, b0 - back), pat(z0 ? z2 : null, b0 - 6 - back), 1]]; if (pairs && z1 && z3 && MOT.old) pairs.push([pat(z1, b0 - 3 - back), pat(z3, b0 - 9 - back), MOT.old]);
  const lastOk = D.mot && Math.abs(D.motB - b0) <= 12 ? D.mot : null, mot = given || motion(G, pairs, lastOk, footprint(G, D.bins, b0 - 6, b0)); D.mot = mot; D.motB = b0;
  const live = footprint(G, D.bins, b0 - 3, b0), c0 = G.blur(counts(G, D.bins, b0 - 3, b0), 8), c1 = carry(G, G.blur(counts(G, D.bins, b0 - 6, b0 - 3), 8), mot, 15), core = new Float32Array(n), wet = new Float32Array(n), grow = new Float32Array(n), top = new Float32Array(n), hold = new Float32Array(n), born = new Float32Array(n), trend = new Float32Array(n), rate = new Float32Array(n);
  if (z0) { const q = z1 && carry(G, G.dilate(z1), mot, 15), q2 = z2 && carry(G, G.dilate(z2), mot, 30);
    for (let k = 0; k < n; k++) { const z = z0[k]; if (z >= 40) core[k] = clip((z - 40) / 10, 0, 1); if (z > 50) top[k] = clip((z - 50) / 12, 0, 1);
      if (z >= 45 && q) hold[k] = clip((Math.min(z, q[k]) - 43) / 12, 0, 1);
      if (z >= 48 && q2) born[k] = clip((z - 45) / 10, 0, 1) * clip((40 - q2[k]) / 15, 0, 1); if (z >= 20) wet[k] = clip((z - 20) / 12, 0, 1); if (z >= 30 && (q || q2)) { const p = Math.max(q ? q[k] : 0, q2 ? q2[k] : 0); grow[k] = clip((z - Math.max(p, 15)) / 12, 0, 1); } } }
  for (let k = 0; k < n; k++) { const s2 = G.fine * G.fine; rate[k] = Math.log1p(8 * c0[k] * s2); trend[k] = (c0[k] + c1[k]) * s2 > 0.004 ? clip(Math.log((c0[k] * s2 + 0.03) / (c1[k] * s2 + 0.03)), -2, 2) : 0; }
  // satellite: flashes in the clouds, and tops that are cold or cooling fast. Each has its own age and is moved on to now by that much.
  const flash = new Float32Array(n), many = new Float32Array(n), cool = new Float32Array(n), cold = new Float32Array(n), st = satTimes(T), sL = st.li.map(m => sky(D, 'li', m)), [c0i, c1i] = st.ir.map(m => sky(D, 'ir', m)), liAge = T / 60 - st.li[1] / 60000 - 2.5, irAge = T / 60 - st.ir[0] / 60000 - 7;
  for (const z of sL) if (z) for (let k = 0; k < n; k++) if (z[k]) { flash[k] = 1; many[k] += z[k]; } for (let k = 0; k < n; k++) if (many[k]) many[k] = Math.log1p(many[k]) / 3;
  if (c0i) { const q = c1i && carry(G, G.dilate(c1i), mot, 20); for (let k = 0; k < n; k++) { const b = bt(c0i[k]); if (b < -15) cold[k] = clip((-15 - b) / 45, 0, 1); if (q && b < -10) cool[k] = clip((bt(q[k]) - b - 3) / 25, 0, 1); } }
  const past = new Float32Array(n); for (const [a, b, w] of [[6, 3, 1], [9, 6, 0.7], [12, 9, 0.45]]) { const f = carry(G, footprint(G, D.bins, b0 - a, b0 - b), mot, a * 5 - 7.5 - 7.5); for (let k = 0; k < n; k++) past[k] = Math.max(past[k], w * f[k]); }
  return { T, b0, lag, mot, z0, still, past, live, liAge, irAge, sat: !!(sL[0] || sL[1] || sL[2]), flash: G.dilate(flash), many: G.dilate(many), cool: G.dilate(cool), cold: G.dilate(cold), core: G.dilate(core), wet: G.dilate(wet), grow: G.dilate(grow), top: G.dilate(top), hold: G.dilate(hold), born: G.dilate(born), trend, rate, far: G.blur(live, 35), trust: tr ?? trust(D, b0), speed: Math.hypot(...mot.g) * G.KM / 15 };
}
// ---- spatial phase alignment: shift Hourcast smoothly onto live storms when an active day is displaced (e.g. further south)
export function shiftGrid(G, src, dx, dy) {
  if (!src || Math.hypot(dx, dy) < 0.2) return src;
  const { NC, NR, n } = G, out = new Float32Array(n);
  for (let r = 0; r < NR; r++) {
    const sy = clip(r - dy, 0, NR - 1.001), y0 = Math.floor(sy), fy = sy - y0;
    for (let c = 0; c < NC; c++) {
      const sx = clip(c - dx, 0, NC - 1.001), x0 = Math.floor(sx), fx = sx - x0, q = y0 * NC + x0;
      out[r * NC + c] = (src[q] * (1 - fx) + src[q + 1] * fx) * (1 - fy) + (src[q + NC] * (1 - fx) + src[q + NC + 1] * fx) * fy;
    }
  }
  return out;
}
const DIRS_8 = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export function alignHourcast(D, S) {
  const { G } = D, n = G.n, zero = { dx: 0, dy: 0, conf: 0, km: 0, dir: '', cos0: 0, cosBest: 0 };
  if (O().noAlign) return zero;
  const hc0 = hcAt(D, S.T - 900, S.T) || hcAt(D, S.T + 1800, S.T);
  if (!hc0) return zero;
  const live60 = footprint(G, D.bins, S.b0 - 12, S.b0);
  const rawObs = new Float32Array(n);
  for (let k = 0; k < n; k++) rawObs[k] = Math.min(1, live60[k] + 0.5 * (S.core?.[k] || 0));
  const obs = G.blur(rawObs, 15);
  let obsMass = 0, hcMass = 0;
  for (let k = 0; k < n; k++) { obsMass += obs[k]; hcMass += hc0[k]; }
  if (obsMass < 4 || hcMass < 4) return zero;
  const hcb = G.blur(hc0, 15);
  const diagKm = Math.hypot(G.NC * G.KM, G.NR * G.KM);
  const maxKm = Math.min(150, 0.25 * diagKm);
  const maxR = Math.max(2, Math.round(maxKm / G.KM));
  const inv2s2 = 1 / (2 * (0.6 * maxKm) ** 2);

  // Downsample by 2 for fast normalized cross-correlation
  const sr = Math.ceil(G.NR / 2), sc = Math.ceil(G.NC / 2), sn = sr * sc;
  const o2 = new Float32Array(sn), h2 = new Float32Array(sn);
  let oNorm = 0;
  for (let r = 0; r < sr; r++) for (let c = 0; c < sc; c++) {
    const q = Math.min(G.NR - 1, r * 2) * G.NC + Math.min(G.NC - 1, c * 2);
    const v = obs[q];
    o2[r * sc + c] = v;
    oNorm += v * v;
    h2[r * sc + c] = hcb[q];
  }
  if (oNorm <= 1e-6) return zero;
  const evalShift = (dx, dy) => {
    const dKm = Math.hypot(dx, dy) * G.KM;
    if (dKm > maxKm) return { cos: -1, score: -1 };
    const sx = dx / 2, sy = dy / 2;
    let dot = 0, hNorm = 0;
    for (let r = 0; r < sr; r++) {
      const yr = Math.round(r - sy);
      if (yr < 0 || yr >= sr) continue;
      for (let c = 0; c < sc; c++) {
        const xc = Math.round(c - sx);
        if (xc < 0 || xc >= sc) continue;
        const hv = h2[yr * sc + xc];
        dot += o2[r * sc + c] * hv;
        hNorm += hv * hv;
      }
    }
    if (hNorm <= 1e-6) return { cos: -1, score: -1 };
    const cos = dot / Math.sqrt(oNorm * hNorm);
    const score = cos * Math.exp(-dKm * dKm * inv2s2);
    return { cos, score };
  };
  const r0 = evalShift(0, 0);
  const cos0 = Math.max(0, r0.cos);
  let bestDx = 0, bestDy = 0, bestScore = r0.score, cosBest = r0.cos;
  for (let dy = -maxR; dy <= maxR; dy += 2) {
    for (let dx = -maxR; dx <= maxR; dx += 2) {
      const res = evalShift(dx, dy);
      if (res.score > bestScore) { bestScore = res.score; cosBest = res.cos; bestDx = dx; bestDy = dy; }
    }
  }
  const cdx = bestDx, cdy = bestDy;
  for (let dy = cdy - 2; dy <= cdy + 2; dy++) {
    for (let dx = cdx - 2; dx <= cdx + 2; dx++) {
      const res = evalShift(dx, dy);
      if (res.score > bestScore) { bestScore = res.score; cosBest = res.cos; bestDx = dx; bestDy = dy; }
    }
  }
  if (!(cosBest > cos0 + 0.05 && cosBest >= 0.25)) return { ...zero, cos0, cosBest };
  const improv = clip((cosBest - cos0) / Math.max(0.15, 1 - cos0), 0, 1);
  const massConf = obsMass / (obsMass + 15);
  const conf = clip(Math.sqrt(improv * cosBest) * massConf, 0, 0.90);
  const effDx = bestDx * conf, effDy = bestDy * conf;
  const km = Math.hypot(effDx, effDy) * G.KM;
  const deg = (Math.atan2(effDx, -effDy) * 180 / Math.PI + 360) % 360;
  const dir = DIRS_8[Math.round(deg / 45) % 8];
  const rawEnv = G.blur(obs, 100);
  let maxEnv = 0;
  for (let k = 0; k < n; k++) if (rawEnv[k] > maxEnv) maxEnv = rawEnv[k];
  const envScale = Math.max(0.05, maxEnv * 0.35);
  const envMask = Float32Array.from(rawEnv, v => clip(v / envScale, 0, 1));
  return { dx: bestDx, dy: bestDy, conf, km, dir, cos0, cosBest, envMask };
}
export function hcAligned(D, t, T) {
  const g = hcAt(D, t, T);
  if (!g || !D.align || D.align.conf <= 0 || t < T) return g;
  const w = clip(D.align.conf / 0.65, 0, 1) * Math.exp(-Math.max(0, (t - T) / 60) / 600);
  const dx = D.align.dx * w, dy = D.align.dy * w;
  if (Math.hypot(dx, dy) < 0.2) return g;
  const key = `${Math.round(t / 300)}|${dx.toFixed(2)}|${dy.toFixed(2)}`;
  const c = (D.hca ??= new Map());
  let out = c.get(key);
  if (!out) {
    const shifted = shiftGrid(D.G, g, dx, dy);
    const mask = D.align.envMask;
    if (mask) {
      out = new Float32Array(g.length);
      for (let k = 0; k < g.length; k++) {
        const aW = mask[k];
        out[k] = aW * shifted[k] + (1 - aW) * g[k];
      }
    } else {
      out = shifted;
    }
    c.set(key, out);
    if (c.size > 60) c.delete(c.keys().next().value);
  }
  return out;
}
export function fields(D, S, L) {   // inputs for one lead time, moved to where they will be
  const { G } = D, h = hcAligned(D, S.T + L * 60 - 450, S.T); if (!h) return null; const sig = 4 + 0.35 * S.speed * L + 0.04 * L, R = G.rad(sig), mv = (F, m) => { const c = (S.memo ??= new Map()), k = F; let q = c.get(k); if (!q || q[0] !== R) { q = [R, G.blur(F, sig)]; c.set(k, q); } return carry(G, q[1], S.mot, m); };
  return { h, live: mv(S.live, L), core: mv(S.core, L + S.lag - 7.5), wet: mv(S.wet, L + S.lag - 7.5), grow: mv(S.grow, L + S.lag - 7.5), top: mv(S.top, L + S.lag - 7.5), hold: mv(S.hold, L + S.lag - 7.5), born: mv(S.born, L + S.lag - 7.5), past: mv(S.past, L), flash: mv(S.flash, L + S.liAge - 7.5), many: mv(S.many, L + S.liAge - 7.5), cool: mv(S.cool, L + S.irAge - 7.5), cold: mv(S.cold, L + S.irAge - 7.5), trend: mv(S.trend, L), rate: mv(S.rate, L), far: carry(G, S.far, S.mot, L) }; }
export function row(F, S, k, x, trustEff = S.trust, hOverride = null) {   // fills x, returns which rule applies: true when strikes are upstream
  const hVal = hOverride != null ? hOverride : F.h[k];
  const h = lgt(hVal * HC_K * trustEff), sup = clip((h + 6) / 4, 0, 1); x[0] = 1;   // sup: how far Hourcast supports storms here
  if (F.live[k] > 0.0009) { x[1] = lgt(F.live[k]); x[2] = h; x[3] = F.core[k]; x[4] = F.grow[k]; x[5] = F.trend[k]; x[6] = F.rate[k]; x[7] = F.past[k]; x[8] = F.top[k]; x[9] = F.hold[k]; x[10] = F.born[k]; x[11] = F.flash[k]; x[12] = F.many[k]; x[13] = F.cool[k]; x[14] = F.cold[k]; x[15] = Math.sqrt(F.flash[k] * F.core[k]); x[16] = Math.sqrt(F.cool[k] * F.core[k]); return true; }
  x[1] = h; x[2] = F.core[k]; x[3] = F.wet[k]; x[4] = F.grow[k] * sup; x[5] = Math.log1p(20 * F.far[k]); x[6] = F.past[k]; x[7] = F.core[k] * sup; x[8] = F.top[k]; x[9] = F.hold[k]; x[10] = F.born[k]; x[11] = F.flash[k]; x[12] = F.many[k]; x[13] = F.cool[k]; x[14] = F.cold[k]; x[15] = Math.sqrt(F.flash[k] * F.core[k]); x[16] = Math.sqrt(F.cool[k] * F.core[k]); return false; }
const dot = (w, x) => { let s = 0; for (let i = 0; i < w.length; i++) s += w[i] * x[i]; return s; };
// ---- sounding-gated initiation: geometry-derived hotspot sampling, Gaussian sounding field, and physical relaxation / Bayesian retention
export const TAU_CONV = 25;   // characteristic cumulus-to-electrification timescale (minutes)
const P_CONTOUR_MIN = 0.05;   // lowest plotted HOCO probability contour
const MAX_API_BATCH = 8;      // hard single-request ceiling for Open-Meteo rate hygiene
const haversineKm = (la1, lo1, la2, lo2) => { const r = Math.PI / 180, dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r, a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(a))); };
export function initiationHotspots(D, S) {
  const { G } = D, n = G.n, hcPeak = new Float32Array(n);
  let hcMax = 0;
  for (const s of [0, 60, 120]) {
    const h = hcAligned(D, S.T + s * 60 + 1800, S.T);
    if (!h) continue;
    for (let k = 0; k < n; k++) {
      if (h[k] > hcPeak[k]) hcPeak[k] = h[k];
      if (hcPeak[k] > hcMax) hcMax = hcPeak[k];
    }
  }
  const midLat = 0.5 * (G.R.S + G.R.N);
  const dOmKm = 0.5 * 111.32 * Math.max(0.2, Math.cos(midLat / R2D));   // Open-Meteo 0.5° sample spacing
  const diagKm = Math.hypot(G.NC * G.KM, G.NR * G.KM);
  const pThresh = hcMax >= P_CONTOUR_MIN ? Math.max(0.08, Math.min(0.20, hcMax / Math.E)) : Infinity;

  const activeLive = G.dilate(G.dilate(S.live));
  const coreField = S.core || (S.z0 ? Float32Array.from(S.z0, z => (z >= 40 ? clip((z - 40) / 10, 0, 1) : 0)) : null);
  const activeRadar = coreField ? Uint8Array.from(coreField, v => v > 0 ? 1 : 0) : null;

  const quietCand = [], coreCand = [], stormCand = [];
  for (let k = 0; k < n; k++) {
    if (S.live?.[k] > 0 || (coreField && coreField[k] >= 0.5 && !S.still?.[k])) stormCand.push(k);
    if (activeLive[k]) continue;
    if (hcPeak[k] >= pThresh && !(activeRadar && activeRadar[k])) quietCand.push(k);
    else if (coreField && coreField[k] > 0 && !S.still?.[k]) coreCand.push(k);
  }
  quietCand.sort((a, b) => hcPeak[b] - hcPeak[a]);
  coreCand.sort((a, b) => (S.z0 ? S.z0[b] - S.z0[a] : coreField[b] - coreField[a]));
  const stormScore = (k) => (S.live?.[k] || 0) + 0.5 * (coreField?.[k] || 0) + 0.2 * (S.rate?.[k] || 0);
  stormCand.sort((a, b) => stormScore(b) - stormScore(a));

  // Derive mesoscale decorrelation radius σ and Nyquist spacing from the quiet risk area itself
  const areaQuiet = quietCand.length * G.KM * G.KM;
  const rEq = Math.sqrt(areaQuiet / Math.PI);
  const areaRatio = areaQuiet / Math.max(1, Math.PI * dOmKm * dOmKm);
  const sigmaKm = areaQuiet > 0
    ? clip(rEq / Math.sqrt(Math.max(1, Math.log(1 + areaRatio))), 2 * dOmKm, 0.35 * diagKm)
    : 2.5 * dOmKm;
  const minSepKm = Math.SQRT2 * sigmaKm;   // adjacent Gaussian kernels overlap at e^-1
  const stormSepKm = Math.max(45, 0.75 * minSepKm);

  const points = [], farEnough = (la, lo, sep = minSepKm) => points.every(p => haversineKm(la, lo, p.lat, p.lon) >= sep);
  const stormDownstream = (k) => {
    const r0 = (k / G.NC) | 0, c0 = k % G.NC;
    const u = S.mot?.u?.[k] || 0, v = S.mot?.v?.[k] || 0;
    const rd = clip(Math.round(r0 + 4 * v), 0, G.NR - 1), cd = clip(Math.round(c0 + 4 * u), 0, G.NC - 1);
    return [G.lat(rd), G.lon(cd)];
  };
  const resStorm = stormCand.length ? Math.min(2, stormCand.length) : 0;
  const resCore = coreCand.length ? Math.min(2, coreCand.length) : 0;
  const maxQuiet = Math.max(2, MAX_API_BATCH - resStorm - resCore);
  let quietCount = 0, coreCount = 0, stormCount = 0;
  for (const k of quietCand) {
    if (points.length >= maxQuiet) break;
    const lat = G.lat((k / G.NC) | 0), lon = G.lon(k % G.NC);
    if (!farEnough(lat, lon)) continue;
    points.push({ lat, lon, kind: 'quiet', hcPeak: hcPeak[k] });
    quietCount++;
  }
  const stormCap = Math.min(MAX_API_BATCH, points.length + resStorm);
  for (const k of stormCand) {
    if (points.length >= stormCap) break;
    const [lat, lon] = stormDownstream(k);
    if (!farEnough(lat, lon, stormSepKm)) continue;
    points.push({ lat, lon, kind: 'storm', hcPeak: hcPeak[k], dbz: S.z0?.[k] ?? 0 });
    stormCount++;
  }
  for (const k of coreCand) {
    if (points.length >= MAX_API_BATCH) break;
    const lat = G.lat((k / G.NC) | 0), lon = G.lon(k % G.NC);
    if (!farEnough(lat, lon)) continue;
    points.push({ lat, lon, kind: 'core', hcPeak: hcPeak[k], dbz: S.z0?.[k] ?? 0 });
    coreCount++;
  }
  if (points.length < MAX_API_BATCH) {
    for (const k of quietCand) {
      if (points.length >= MAX_API_BATCH) break;
      const lat = G.lat((k / G.NC) | 0), lon = G.lon(k % G.NC);
      if (!farEnough(lat, lon)) continue;
      points.push({ lat, lon, kind: 'quiet', hcPeak: hcPeak[k] });
      quietCount++;
    }
  }
  if (points.length < MAX_API_BATCH) {
    for (const k of stormCand) {
      if (points.length >= MAX_API_BATCH) break;
      const [lat, lon] = stormDownstream(k);
      if (!farEnough(lat, lon, stormSepKm)) continue;
      points.push({ lat, lon, kind: 'storm', hcPeak: hcPeak[k], dbz: S.z0?.[k] ?? 0 });
      stormCount++;
    }
  }
  return { points, quietCount, coreCount, stormCount, sigmaKm, minSepKm, pThresh: Number.isFinite(pThresh) ? pThresh : 0 };
}
export function soundingField(G, samples, sigmaKm) {
  const n = G.n, w = new Float32Array(n), buoy = new Float32Array(n), shear = new Float32Array(n);
  const curve = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const maint = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  if (!samples?.length) return null;
  const valid = samples.filter(s => s?.air);
  if (!valid.length) return null;
  const midLat = 0.5 * (G.R.S + G.R.N);
  const sig = Math.max(25, Number.isFinite(sigmaKm) ? sigmaKm : 2.5 * 0.5 * 111.32 * Math.max(0.2, Math.cos(midLat / R2D)));
  const inv2s2 = 1 / (2 * sig * sig), maxKm = 2.5 * sig, maxKm2 = maxKm * maxKm;
  const kmPerLon = 111.32 * Math.cos(midLat / R2D), kmPerLat = 111.32;
  for (let k = 0; k < n; k++) {
    const la = G.lat((k / G.NC) | 0), lo = G.lon(k % G.NC);
    let sw = 0, mx = 0, aB = 0, aSh = 0, c0 = 0, c1 = 0, c2 = 0, c3 = 0, m0 = 0, m1 = 0, m2 = 0, m3 = 0;
    for (const s of valid) {
      const dx = (lo - s.lon) * kmPerLon, dy = (la - s.lat) * kmPerLat;
      const d2 = dx * dx + dy * dy;
      if (d2 > maxKm2) continue;
      const wk = Math.exp(-d2 * inv2s2);
      if (wk > mx) mx = wk;
      sw += wk;
      const sc = s.air.initCurve || [s.air.initScore ?? 0.5, s.air.initScore ?? 0.5, s.air.initScore ?? 0.5, s.air.initScore ?? 0.5];
      c0 += wk * sc[0]; c1 += wk * sc[1]; c2 += wk * sc[2]; c3 += wk * sc[3];
      const mf = s.air.maintPeak ?? s.air.initScore ?? 0.45;
      const mc = s.air.maintCurve || [mf, mf, mf, mf];
      m0 += wk * mc[0]; m1 += wk * mc[1]; m2 += wk * mc[2]; m3 += wk * mc[3];
      aB += wk * (s.air.buoyCurve?.[0] ?? s.air.initNow ?? s.air.initScore ?? 0.5);
      aSh += wk * (s.air.shearMax3h ?? s.air.shear ?? 10);
    }
    if (sw > 0) {
      w[k] = mx;
      buoy[k] = aB / sw;
      shear[k] = aSh / sw;
      curve[0][k] = c0 / sw;
      curve[1][k] = c1 / sw;
      curve[2][k] = c2 / sw;
      curve[3][k] = c3 / sw;
      maint[0][k] = m0 / sw;
      maint[1][k] = m1 / sw;
      maint[2][k] = m2 / sw;
      maint[3][k] = m3 / sw;
    }
  }
  return { w, buoy, curve, maint, shear, sigmaKm: sig };
}
// Two-stage convective initiation latency (cumulus growth -> electrification), gated by observed convective readiness.
export const initLatency = (tMin, tau = TAU_CONV) => { const u = Math.max(0, tMin) / Math.max(10, tau); return 1 - (1 + u) * Math.exp(-u); };
const tauInit = (init0 = 0.5) => TAU_CONV * (1.8 - 0.8 * clip(init0, 0, 1));
const obsReadiness = (f, k) => clip(Math.max(f.live?.[k] || 0, 0.85 * (f.flash?.[k] || 0), 0.70 * (f.past?.[k] || 0), 0.75 * (f.core?.[k] || 0) + 0.25 * (f.grow?.[k] || 0) + 0.25 * (f.born?.[k] || 0), 0.25 * (f.wet?.[k] || 0)), 0, 1);
export function initRefine(p, L, hcVal, initL, init0) {
  const base = clip(p, 0, 1);
  if (base <= 0) return 0;
  const pH = clip(hcVal, 0, 1);
  const deficit = Math.min(0, 2 * clip(initL, 0, 1) - 1);   // 0 when supportive (I >= 0.5), down to -1 when hostile (I = 0)
  const dLogit = 0.65 * deficit * (1 - pH) * Math.exp(-Math.max(0, L) / 35);
  void init0;
  return clip(sg(lgt(base) + dLogit), 0, 1);
}
export function initMultiplier(L, hcVal, initL, init0) {
  return hcVal > 1e-6 ? initRefine(hcVal, L, hcVal, initL, init0) / hcVal : 1;
}
export function refineHourMap(G, pNow, hc, Fslice, s, env, S = null, check = 0) {
  if (!pNow || !hc || O().noRefine) return pNow;
  const n = G.n, Lm = s + 30;
  const hr = clip(Lm / 60, 0, 3), h0 = Math.floor(hr), h1 = Math.min(3, h0 + 1), hf = hr - h0;
  const overperf = Math.max(1, Number.isFinite(S?.trust) ? S.trust : 1);
  const holdMult = Math.exp(clip(Number.isFinite(check) ? check : 0, -0.35, 1) * 0.6);
  const dampDecay = Math.exp(-Math.max(0, s) / 15);
  const liveSig = new Float32Array(n), coreSig = new Float32Array(n), obsSig = new Float32Array(n), readySig = new Float32Array(n), vigor = new Float32Array(n), trendMax = new Float32Array(n).fill(-2);
  if (Array.isArray(Fslice)) {
    for (const f of Fslice) {
      if (!f) continue;
      for (let k = 0; k < n; k++) {
        const lv = f.live?.[k] || 0, cr = f.core?.[k] || 0, gr = f.grow?.[k] || 0, bn = f.born?.[k] || 0, hd = f.hold?.[k] || 0, rt = f.rate?.[k] || 0;
        const lvV = Math.min(1, 1.3 * lv * overperf);
        if (lvV > liveSig[k]) liveSig[k] = lvV;
        const cV = Math.min(1, Math.max(cr, 0.7 * gr, 0.8 * bn));
        if (cV > coreSig[k]) coreSig[k] = cV;
        const rd = obsReadiness(f, k);
        if (rd > readySig[k]) readySig[k] = rd;
        const v = Math.min(1, Math.max(lvV, 0.8 * cr * overperf));
        if (v > obsSig[k]) obsSig[k] = v;
        const vg = 0.45 * lv + 0.25 * cr + 0.20 * hd + 0.10 * clip(rt / 3, 0, 1);
        if (vg > vigor[k]) vigor[k] = vg > 1 ? 1 : vg;
        const tr = Number.isFinite(f.trend?.[k]) ? f.trend[k] : 0;
        if (tr > trendMax[k]) trendMax[k] = tr;
      }
    }
  }
  const liveSmooth = G.blur(liveSig, 6), obsSmooth = G.blur(obsSig, 6), readySmooth = G.blur(readySig, 6);
  const speedKmMin = Number.isFinite(S?.speed) ? S.speed : 0.5;
  const sigAdv = 4 + 0.35 * speedKmMin * Lm + 0.04 * Lm;
  const blurGain = 1 + (sigAdv / 12) ** 2;   // analytic inverse 2D Gaussian dilution along the advected track
  const hasRadar = !(S && S.z0 === null);
  const out = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const trackStrength = clip(Math.max(obsSig[k], obsSmooth[k]) * blurGain, 0, 1);
    const liveStrength = clip(Math.max(liveSig[k], liveSmooth[k]), 0, 1);
    const hcK = hc[k];
    const hasEnv = !!(env && env.w[k] > 0);
    const initL = hasEnv ? env.curve[h0][k] * (1 - hf) + env.curve[h1][k] * hf : 0.5;
    const init0 = hasEnv ? env.curve[0][k] : 0.5;
    const maintL = hasEnv && env.maint ? env.maint[h0][k] * (1 - hf) + env.maint[h1][k] * hf : 0.45;
    const supEnv = hasEnv ? env.w[k] * clip(2 * initL - 1, 0, 1) : 0;
    let pRef;
    if (hcK <= 0) {
      pRef = 0;
    } else if (hasEnv) {
      const pSnd = initRefine(hcK, Lm, hcK, initL, init0);
      pRef = hcK + env.w[k] * (pSnd - hcK);
    } else {
      pRef = hcK;
    }
    if (overperf > 1 && pRef > 0) {
      pRef = sg(lgt(pRef) + 0.35 * Math.log(overperf));
    }
    if (hasRadar && pRef > 0) {
      const tau = tauInit(init0);
      const gInitH = 0.25 * (initLatency(s + 7.5, tau) + initLatency(s + 22.5, tau) + initLatency(s + 37.5, tau) + initLatency(s + 52.5, tau));
      const readiness = clip(Math.max(readySig[k], readySmooth[k]), 0, 1);
      const gEff = readiness + (1 - readiness) * gInitH;
      pRef = 1 - (1 - clip(pRef, 0, 0.999)) ** gEff;
    }
    let obsW, val;
    if (pNow[k] >= pRef) {
      const trendV = trendMax[k] > -2 ? trendMax[k] : 0;
      const trendMult = Math.exp(clip(trendV, -1, 1) * 0.25);
      const envStretch = hasEnv ? 0.30 + 2.10 * (clip(maintL, 0, 1) ** 1.2) : 1.0;
      const tauStorm = 120 * overperf * holdMult * trendMult * (0.65 + 0.85 * vigor[k]) * envStretch;
      const boostDecay = Math.exp(-Math.max(0, s) / Math.max(35, tauStorm));
      obsW = clip(trackStrength * boostDecay, 0, 1);
      let pStorm = pNow[k];
      if (hasEnv && maintL > 0.45 && trackStrength > 0.20) {
        const weakHcGap = 1 - clip(hcK / Math.max(0.20, maintL), 0, 1);
        const maintBoost = env.w[k] * trackStrength * clip((maintL - 0.45) / 0.45, 0, 1) * weakHcGap * 0.95 * boostDecay;
        pStorm = sg(lgt(pStorm) + maintBoost);
      } else if (hasEnv && maintL < 0.25 && s >= 15) {
        const deadDamp = 1.1 * env.w[k] * clip((0.25 - maintL) / 0.25, 0, 1) * (1 - Math.exp(-s / 45));
        pStorm = sg(lgt(pStorm) - deadDamp);
      }
      val = obsW * pStorm + (1 - obsW) * pRef;
    } else if (s >= 30) {
      obsW = O().noFloor ? Math.exp(-s / 90) : 0; val = obsW * pNow[k] + (1 - obsW) * pRef;
    } else {
      const hcProt = (1 - clip(hcK, 0, 1)) ** 2;
      const sndProt = 1 - supEnv;
      obsW = clip(liveStrength * hcProt * dampDecay * sndProt, 0, 1);
      val = obsW * pNow[k] + (1 - obsW) * pRef;
    }
    if (hcK >= 0.05 && coreSig[k] > 0 && supEnv > 0) {
      const initBoost = coreSig[k] * supEnv * Math.exp(-Math.max(0, s) / 90) * (0.35 + 0.65 * clip(hcK / 0.4, 0, 1));
      val = Math.min(0.92, val + (0.85 - val) * clip(initBoost * 0.45, 0, 0.45));
    }
    out[k] = val;
  }
  return out;
}
export function coreInitDamp(L, coreVal, pBuoy) {
  const b = pBuoy == null ? 0.5 : clip(pBuoy, 0, 1);
  return clip(1 - clip(coreVal, 0, 1) * (1 - b) * Math.exp(-Math.max(0, L) / TAU_CONV), 0, 1);
}
export function predict(D, S, L, W, F = fields(D, S, L), env = null) {
  if (!F) return null;
  if (O().oldPredict) { const { G } = D, P = new Float32Array(G.n), x = new Float64Array(NF), w = W[L]; for (let k = 0; k < G.n; k++) P[k] = row(F, S, k, x) ? sg(dot(w.near, x)) : sg(damp(dot(w.none, x))); return P; }
  const { G } = D, P = new Float32Array(G.n), x = new Float64Array(NF), w = W[L];
  const hr = clip(L / 60, 0, 3), h0 = Math.floor(hr), h1 = Math.min(3, h0 + 1), hf = hr - h0;
  const hasRadar = !(S && S.z0 === null), tMid = Math.max(0, L - 7.5);
  for (let k = 0; k < G.n; k++) {
    const hasEnv = !!(env && env.w[k] > 0);
    const initL = hasEnv ? env.curve[h0][k] * (1 - hf) + env.curve[h1][k] * hf : 0.5;
    const init0 = hasEnv ? env.curve[0][k] : 0.5;
    const maintL = hasEnv && env.maint ? env.maint[h0][k] * (1 - hf) + env.maint[h1][k] * hf : 0.45;
    const supK = hasEnv ? env.w[k] * clip(2 * initL - 1, 0, 1) : 0;
    const trustEff = S.tf ? S.tf[k] : S.trust < 1 ? 1 + (S.trust - 1) * Math.exp(-Math.max(0, L) / 60) * (1 - supK) : S.trust;
    let hOverride = null;
    if (F.live[k] > 0.0009 && hasEnv && maintL > 0.45 && F.h[k] < maintL) {
      const brokenCapLift = env.w[k] * clip((maintL - 0.45) / 0.45, 0, 1) * (maintL - F.h[k]) * 0.75;
      hOverride = clip(F.h[k] + brokenCapLift, 0, 0.95);
    }
    if (row(F, S, k, x, trustEff, hOverride)) {
      let z = dot(w.near, x) + (S.adj ? S.adj(k, L) : 0);
      if (hasEnv && maintL < 0.25 && L >= 30) {
        z -= 1.2 * env.w[k] * clip((0.25 - maintL) / 0.25, 0, 1) * (1 - Math.exp(-Math.max(0, L - 15) / 45));
      }
      P[k] = sg(z);
      continue;
    }
    const supSlope = 0.5 + 0.4 * supK;
    const zRaw = dot(w.none, x);
    let p = sg((S.adj ? S.adj(k, L) : 0) + (zRaw < -2.94 ? zRaw : -2.94 + supSlope * (zRaw + 2.94)));
    if (F.core[k] > 0) {
      const pBuoyK = hasEnv ? 0.5 + env.w[k] * (env.buoy[k] - 0.5) : 0.5;
      p *= coreInitDamp(L, F.core[k], pBuoyK);
    }
    if (hasEnv) {
      const quietW = env.w[k] * (1 - clip(F.core[k], 0, 1));
      if (quietW > 0) {
        const pRef = initRefine(p, L, F.h[k], initL, init0);
        p = p + quietW * (pRef - p);
      }
    }
    if (hasRadar && p > 0) {
      const rObs = obsReadiness(F, k);
      const gSlot = rObs + (1 - rObs) * initLatency(tMid, tauInit(init0));
      p = 1 - (1 - clip(p, 0, 0.999)) ** gSlot;
    }
    P[k] = p;
  }
  return P;
}
// where nothing has struck yet, chances above 5% are held back a little: in tests they were too high
export const damp = (z) => z < -2.94 ? z : -2.94 + 0.5 * (z + 2.94);

export function refine(m, G, G2) {   // the 5 km motion on the finer grid
  const f = G2.fine, u = new Float32Array(G2.n), v = new Float32Array(G2.n); for (let k = 0; k < G2.n; k++) { const q = (((k / G2.NC) | 0) / f | 0) * G.NC + ((k % G2.NC) / f | 0); u[k] = m.u[q] * f; v[k] = m.v[q] * f; } return { g: m.g.map(x => x * f), u, v }; }
export function upsample(P, G, G2) { const f = G2.fine, o = new Float32Array(G2.n), { NC, NR } = G; for (let k = 0; k < G2.n; k++) { const y = clip((((k / G2.NC) | 0) + 0.5) / f - 0.5, 0, NR - 1), x = clip((k % G2.NC + 0.5) / f - 0.5, 0, NC - 1), r = Math.min(NR - 2, y | 0), c = Math.min(NC - 2, x | 0), a = y - r, b = x - c, q = r * NC + c; o[k] = (P[q] * (1 - b) + P[q + 1] * b) * (1 - a) + (P[q + NC] * (1 - b) + P[q + NC + 1] * b) * a; } return o; }

// How sure we are of the detail, 0 to 1: high beside live storms in the first hour, low far ahead or where nothing is happening
export function certainty(F, G, L) { const o = new Float32Array(G.n), t = Math.exp(-(L - 15) / 50); for (let k = 0; k < G.n; k++) o[k] = t * clip(1.3 * F.live[k] + 0.8 * F.core[k] + 0.5 * F.past[k], 0, 1); return G.blur(o, 8); }

// ---- the hour view: chance of lightning within 20 km in the hour from T+s, the same measure as Hourcast
export const SLOTS = Array.from({ length: 12 }, (_, i) => 15 * (i + 1)), STARTS = Array.from({ length: 9 }, (_, i) => 15 * i), lo4 = (p) => { p = clip(p, 1e-4, 0.995); return Math.log(p / (1 - p)); };
export function fillWeights(w) { if (!w.full) { for (const L of SLOTS) if (!w[L]) { const a = w[L - 15], b = w[L + 15], m = (x, y) => x.map((v, i) => (v + y[i]) / 2); w[L] = { near: m(a.near, b.near), none: m(a.none, b.none) }; } Object.defineProperty(w, 'full', { value: 1 }); } return w; }
export const unionOf = (G, P, i) => { const o = new Float32Array(G.n).fill(1); for (let j = i; j < i + 4; j++) { if (!P[j]) return null; for (let k = 0; k < G.n; k++) o[k] *= 1 - P[j][k]; } for (let k = 0; k < G.n; k++) o[k] = 1 - o[k]; return o; };
// how storms are doing against our own forecast of half an hour ago: above 0 they are lasting or growing more than expected, below 0 they are dying sooner
export function selfCheck(D, b0, W) { const { G } = D, b = b0 - 6, m = D.mot, mb = D.motB, S = state(D, b, m || undefined), P = [15, 30].map(L => predict(D, S, L, W));   // the movement is already known, which halves the work
  D.mot = m; D.motB = mb; if (!P[0] || !P[1]) return 0; let s = 60, o = 60; if (S.live.reduce((a, v) => a + (v > 0), 0) < 8) return 0;   // before the first storm, no lightning is not a sign of anything
  [0, 1].forEach(i => { const y = footprint(G, D.bins, b + 3 * i, b + 3 * i + 3); for (let k = 0; k < G.n; k++) { s += P[i][k]; o += y[k]; } }); return clip(Math.log(o / s), -0.35, 1); }   // one quiet spell may only turn it down a little
// Radar around each place for the hour view: strongest core, and whether the area of strong echo is growing.
export function hourRadar(D, S) { const { G } = D, n = G.n, fr = (m) => echo(D, (S.T - (S.lag + m) * 60) * 1000), z0 = S.z0, z1 = fr(30) || fr(15), top = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n), gr = new Float32Array(n); if (z0) { for (let k = 0; k < n; k++) { if (S.still?.[k]) continue; if (z0[k] > 45) top[k] = clip((z0[k] - 45) / 15, 0, 1); if (z0[k] >= 40) A[k] = 1; if (z1 && z1[k] >= 40) B[k] = 1; } }
  const a = G.blur(A, 12), b = z1 ? carry(G, G.blur(B, 12), S.mot, 30) : a; for (let k = 0; k < n; k++) { gr[k] = clip(Math.log((a[k] + 0.01) / (b[k] + 0.01)), -1.5, 1.5) * clip(Math.max(a[k], b[k]) * 20, 0, 1); } return { top: G.dilate(G.dilate(top)), grow: gr }; }
export function hourInputs(G, any, hc, R, S, s) { const near = G.blur(any, 8), wide = G.blur(any, 22), a = new Float32Array(G.n), b = new Float32Array(G.n), c = new Float32Array(G.n), lone = new Float32Array(G.n), sg = 5 + 0.12 * (s + 30), mv = (F) => carry(G, G.blur(F, sg), S.mot, s + 30 + S.lag - 7.5); const top = mv(R.top), loneScale = O().oldPredict ? 1 : 1 - 0.5 * Math.exp(-Math.max(0, s) / TAU_CONV); for (let k = 0; k < G.n; k++) { a[k] = lo4(near[k]); b[k] = lo4(wide[k]); c[k] = lo4(hc[k]); lone[k] = Math.sqrt(top[k]) * clip((-2 - a[k]) / 3, 0, 1) * loneScale; } const sv = (F, age) => carry(G, G.blur(G.dilate(F), sg), S.mot, s + 30 + age - 7.5); const fl = sv(S.flash, S.liAge), co = sv(S.cool, S.irAge), both = new Float32Array(G.n); for (let k = 0; k < G.n; k++) both[k] = Math.sqrt(top[k] * Math.max(fl[k], co[k])) * clip((-2 - a[k]) / 3, 0, 1); return [a, b, c, top, lone, mv(R.grow), fl, both]; }
// lone: a strong core with no lightning near it yet. h: [base, near, wide, Hourcast, top, lone, growth, satellite flashes, a lone core with flashes or fast cooling above it, self-check]
export function hourMap(G, X, r, h) { const o = new Float32Array(G.n), z0 = h[0] + h[9] * r; for (let k = 0; k < G.n; k++) { let z = z0; for (let j = 0; j < 8; j++) z += h[j + 1] * X[j][k]; o[k] = sg(z); } return o; }

// ---- calibrated 15-minute slots aligned to the hourly (20 km) maps, plus multi-duration frame builder (15/30/60/120/180 min)
// Each 15-min slot uses hazard λ = -ln(1 - p), scaled smoothly so every 4-slot sum reproduces the calibrated hourly map.
export const DURATIONS = [15, 30, 60, 120, 180];
const hazOf = (p) => -Math.log(Math.max(1e-6, 1 - clip(p, 0, 0.999)));
export function calibrateSlots15(G, raw15, hourly250) {
  const n = G.n, M = 12, raw = new Array(M);
  for (let i = 0; i < M; i++) {
    const src = raw15[i];
    if (!src) return null;
    raw[i] = Float32Array.from(src, hazOf);
  }
  // Upsample/resample if hourly250 is on a finer grid (G2 = 2x).
  const isFiner = hourly250[0] && hourly250[0].length === n * 4;
  const hAt = (hi, k) => {
    const arr = hourly250[hi];
    if (!arr) return 0;
    if (!isFiner) return arr[k] / 250;
    const NC = G.NC, r = (k / NC) | 0, c = k % NC, nc2 = NC * 2, q = r * 2 * nc2 + c * 2;
    return (arr[q] + arr[q + 1] + arr[q + nc2] + arr[q + nc2 + 1]) / (4 * 250);
  };
  // Compute scale factor at each hourly anchor (starts 0..8 -> slot i..i+3), then average across covering anchors per slot.
  const acc = new Float32Array(M * n), cnt = new Uint8Array(M);
  const slotHaz = Array.from({ length: M }, () => new Float32Array(n));
  const slotCnt = new Uint8Array(M);
  for (let hi = 0; hi < 9; hi++) {
    if (!hourly250[hi]) continue;
    for (let k = 0; k < n; k++) {
      let sum = 0;
      for (let j = 0; j < 4; j++) sum += raw[hi + j][k];
      const target = hazOf(hAt(hi, k));
      for (let j = 0; j < 4; j++) {
        const s = hi + j;
        const share = sum > 1e-6 ? raw[s][k] / sum : 0.25;
        slotHaz[s][k] += target * share;
      }
    }
    for (let j = 0; j < 4; j++) slotCnt[hi + j]++;
  }
  for (let s = 0; s < M; s++) {
    const c = slotCnt[s] || 1, out = slotHaz[s];
    for (let k = 0; k < n; k++) out[k] /= c;
  }
  // Return Uint8Array (0..250) probabilities for each 15-min slot on grid G.
  void acc; void cnt;
  return slotHaz.map(h => {
    const o = new Uint8Array(n);
    for (let k = 0; k < n; k++) o[k] = Math.round(250 * clip(1 - Math.exp(-h[k]), 0, 1));
    return o;
  });
}

// Build duration-specific probability grids (0..250) from hourly (for 60 min) or slots15 (for 15/30/120/180 min).
export function durationGrids(hourly, slots15, durMin = 60) {
  const dur = DURATIONS.includes(durMin) ? durMin : 60;
  if (dur === 60 || !slots15?.length) {
    const frames = hourly || [];
    return { dur: 60, starts: frames.map((_, i) => i * 15), grids: frames };
  }
  const k = dur / 15, n = slots15[0].length, count = Math.max(1, slots15.length - k + 1);
  // Damp hazard accumulation slightly for longer multi-hour windows so persistence doesn't over-saturate.
  const dampExp = k > 4 ? (k / 4) ** -0.18 : 1;
  const starts = [], grids = [];
  for (let i = 0; i < count; i++) {
    // For 120m use 30-min stride if matching slots exist, else 15-min stride keeps slider smooth (180m has 1 frame).
    starts.push(i * 15);
    const o = new Uint8Array(n);
    if (k === 1) {
      o.set(slots15[i]);
    } else {
      for (let idx = 0; idx < n; idx++) {
        let sumH = 0;
        for (let j = 0; j < k; j++) sumH += hazOf(slots15[i + j][idx] / 250);
        const effH = k > 4 ? sumH * dampExp : sumH;
        o[idx] = Math.round(250 * clip(1 - Math.exp(-effH), 0, 1));
      }
    }
    grids.push(o);
  }
  return { dur, starts, grids };
}
