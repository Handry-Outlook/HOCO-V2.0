// HOCO v3 extras: radar + lightning strikes with an "observed" time slider, PNG export,
// place search, change since the previous run, cookie consent, offline notice, shortcuts.
import { initExport } from './export.js?v=55';
import { initSat, satSync, satRow, wireSat } from './sat-layer.js?v=3';
import { mesh, sprout, meld, wane, tune, MIX, MELT, strikesAt, LAST as FC_LAST } from './radar-nowcast.js?v=32';
import * as R2 from './nowcast-radar2.js?v=7';
import { joiner } from './nowcast-join.js?v=2';
import { createEnsemble } from './nowcast-ensemble.js?v=48';
import { createSplit } from './nowcast-split.js?v=28';
import { createBar } from './nowcast-bar.js?v=21';
import { watch as watchRadar } from './radar-health.js?v=1';
let Bar = null, radarHealth = null;
import { RADAR_PALETTES, DEFAULT_RADAR_PALETTE } from './radar-palettes.js?v=1';

let X, Exp = null, Split = null, Ens = null;
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const O = { radar: false, strikes: false, forecast: true, t: null, t0: null, t1: null, playing: false, run: null, frameKey: '', strikeData: null, strikeKey: '', loadingStrikes: false };

// ------------------------------------------------------------------ radar (composite tiles, RadarLoop method)
// Tiles are data: (R+G)/2 encodes reflectivity, pure blue is "no data". Recoloured here through the Operational scale.
const MMH_INTERVALS = [0, 0.046, 0.071, 0.109, 0.168, 0.259, 0.399, 0.615, 0.947, 1.459, 2.246, 3.459, 5.327, 8.203, 12.632, 19.453, 29.956, 46.129, 71.036, 109.39, 168.453];
const OPERATIONAL = [[200, 232, 180, 90], [176, 222, 152, 130], [150, 212, 128, 170], [122, 200, 100, 205], [92, 190, 74, 235], [54, 176, 56, 255], [30, 156, 44, 255], [13, 136, 36, 255],
  [0, 116, 28, 255], [232, 232, 0, 255], [255, 208, 0, 255], [255, 168, 0, 255], [255, 124, 0, 255], [255, 77, 0, 255], [239, 28, 0, 255], [204, 0, 0, 255], [163, 0, 20, 255],
  [180, 0, 120, 255], [150, 0, 200, 255], [106, 0, 184, 255]];
const mmhOf = (enc) => (10 ** (Math.max(0, enc * 56 / 94) / 10) * 0.005) ** 0.625 * 0.3;
// LUT indexed by R+G (0..510)
const LUT = new Uint8ClampedArray(511 * 4);
function fillLut() {
  LUT.fill(0);
  for (let s = 0; s <= 510; s++) { const mmh = mmhOf(s / 2); if (s / 2 <= 0.5 || mmh < 0.03) continue;
    let c = null; for (let i = 1; i < MMH_INTERVALS.length; i++) { if (mmh >= MMH_INTERVALS[i - 1]) c = OPERATIONAL[Math.min(i - 1, OPERATIONAL.length - 1)]; else break; }
    if (c) LUT.set(c, s * 4); }
}
// Colour scheme (RadarLoop's set). OPERATIONAL and LUT are changed in place, so every map, export and
// legend that holds them follows the choice. Remembered on this device.
let radarPalette = DEFAULT_RADAR_PALETTE, paletteRev = 0;
try { const saved = localStorage.getItem('hocoRadarPalette'); if (RADAR_PALETTES[saved]) radarPalette = saved; } catch (e) { }
function applyRadarPalette() {
  const ramp = RADAR_PALETTES[radarPalette]?.ramp || RADAR_PALETTES[DEFAULT_RADAR_PALETTE].ramp;
  OPERATIONAL.splice(0, OPERATIONAL.length, ...ramp.map(c => c.slice()));
  fillLut(); paletteRev++;
  const stops = ramp.filter((_, i) => i % 2 === 0 || i === ramp.length - 1).map(c => `rgb(${c[0]},${c[1]},${c[2]})`);
  document.documentElement.style.setProperty('--rain-grad', `linear-gradient(90deg,${stops.join(',')})`);
}
applyRadarPalette();
export function getRadarPalette() { return radarPalette; }
export function setRadarPalette(id) {
  if (!RADAR_PALETTES[id]) return;
  radarPalette = id; try { localStorage.setItem('hocoRadarPalette', id); } catch (e) { }
  applyRadarPalette();
  if (MAIN_RADAR) MAIN_RADAR.key = '';
  dispatchEvent(new CustomEvent('hoco-radar-palette', { detail: id }));
  if (typeof drawRadar === 'function' && O.radar) drawRadar();
}
export { RADAR_PALETTES };
const RADAR_STEP = 5 * 60000;
const frameOf = (ms) => Math.floor(ms / RADAR_STEP) * RADAR_STEP;
function tileUrl(frameMs, z, x, y, archive) {
  const d = new Date(frameMs), p = `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}/${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`;
  if (archive) return `https://rdr.windy.com/radar2/archive/composite/${p}/${z}/${x}/${y}/reflectivity.webp?multichannel=true`;
  const m = new Date(frameMs + (4 * 60 + 51) * 1000);
  const maxt = `${m.getUTCFullYear()}${pad(m.getUTCMonth() + 1)}${pad(m.getUTCDate())}${pad(m.getUTCHours())}${pad(m.getUTCMinutes())}${pad(m.getUTCSeconds())}`;
  return `https://rdr.windy.com/radar2/composite/${p}/${z}/${x}/${y}/reflectivity.webp?multichannel=true&maxt=${maxt}`;
}
// Each tile is kept as raw data: (R+G) per pixel, 0 for no data. Colour is applied after interpolation,
// so the picture is smoothed in reflectivity, not stretched as a finished image (RadarLoop's method).
const tileCache = new Map();   // key -> Promise<Uint16Array|null>
async function loadTile(frameMs, z, x, y) {
  const archiveFirst = Date.now() - frameMs > 2 * 3600000 - 10 * 60000;
  const urls = archiveFirst ? [tileUrl(frameMs, z, x, y, true)] : [tileUrl(frameMs, z, x, y, false), tileUrl(frameMs, z, x, y, true)];
  const key = urls[0];
  if (tileCache.has(key)) return tileCache.get(key);
  const p = (async () => {
    for (const u of urls) {
      try { const r = await fetch(u, { mode: 'cors' }); if (!r.ok) continue;
        const bmp = await createImageBitmap(await r.blob()); const c = new OffscreenCanvas(256, 256), g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(bmp, 0, 0, 256, 256); bmp.close?.(); const d = g.getImageData(0, 0, 256, 256).data, out = new Uint16Array(65536);
        for (let i = 0, k = 0; k < 65536; i += 4, k++) { if (d[i + 3] < 2 || (d[i + 2] > 200 && d[i] < 8 && d[i + 1] < 8)) continue; out[k] = d[i] + d[i + 1]; }
        return out;
      } catch (e) { /* try the next endpoint */ }
    }
    return null;
  })();
  tileCache.set(key, p);
  if (tileCache.size > 1500) tileCache.delete(tileCache.keys().next().value);
  return p;
}
const lon2x = (lon, z) => (lon + 180) / 360 * 2 ** z;
const lat2y = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
// ---- Radar Nowcast: with the switch on, the radar bar covers the newest radar picture and the hour after it
const mainFlow = () => X.S.nowcast && O.radar && O.fc ? X.nowcast?.flow?.() || null : null, flowNow = () => { const f = mainFlow(); return f && Ens?.any() ? Ens.pick(f) : f; };   // the version picked in the ensemble view, else the main one
const RADAR_LATE = 400000;   // a radar picture is only complete 6.5 minutes after its time; before that the server gives a copy of the one before
const PAST = 180 * 60000;   // the slider of the Nowcast starts this long before the start of the forecast, with the radar and the lightning that were really seen
const past = (t) => t <= Date.now() - 4 * 60000;   // O.real: show what really happened in place of the forecast, where that is known
function forecastAt(t) { const flow = flowNow(); if (!flow || (O.real && past(t))) return null; const base = flow.t * 1000, lead = Math.round((t - base) / 60000); return lead > 0 && lead <= FC_LAST ? { flow, base, lead } : null; }
const radarCanvas = document.createElement('canvas');
const MAIN_RADAR = { canvas: radarCanvas, key: '', tok: 0, id: 'radar' };
let radarBusy = false, radarAgain = false, radarFast = false, radarWaiters = [];
function drawRadar(fast = false) {
  if (!O.radar || O.t == null) return Promise.resolve();
  radarFast = radarFast || !!fast;
  return new Promise((resolve) => {
    radarWaiters.push(resolve);
    if (radarBusy) { radarAgain = true; return; }
    radarBusy = true;
    (async () => {
      try {
        do {
          radarAgain = false;
          const useFast = radarFast;
          radarFast = false;
          await paintRadar(X.map, MAIN_RADAR, O.t, O.playing || useFast, setObsInfo);
        } while (radarAgain && O.radar && O.t != null);
      } finally {
        radarBusy = false;
        const done = radarWaiters;
        radarWaiters = [];
        done.forEach(fn => fn());
      }
    })();
  });
}
async function drawRadarFrame() {
  await paintRadar(X.map, MAIN_RADAR, O.t, O.playing, setObsInfo);
}
function radarTileWindow(nw, se, targetZoom, far = 1) {   // far: how many pieces beyond the edges (the Radar Nowcast looks back up to 3 hours)
  let z = Math.max(3, Math.min(7, Math.round(targetZoom)));
  for (;;) {
    const gx0 = lon2x(nw.lng, z) * 256, gx1 = lon2x(se.lng, z) * 256;
    const gy0 = lat2y(Math.min(85, nw.lat), z) * 256, gy1 = lat2y(Math.max(-85, se.lat), z) * 256;
    const tx0 = Math.floor(gx0 / 256) - far, tx1 = Math.floor(gx1 / 256) + far;
    const ty0 = Math.max(0, Math.floor(gy0 / 256) - far), ty1 = Math.min(2 ** z - 1, Math.floor(gy1 / 256) + far);
    if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) <= (far > 1 ? 150 : 110) || z <= 3) return { z, gx0, gx1, gy0, gy1, tx0, tx1, ty0, ty1 };
    z--;
  }
}
// The radar picture as numbers (the tiles' own units) for a block of pixels at zoom z, for the rain totals of the ensemble
async function rawTiles(t, z, x0, y0, w, h) { const o = new Uint16Array(w * h), n = 2 ** z, jobs = []; for (let ty = y0 >> 8; ty <= (y0 + h - 1) >> 8; ty++) for (let tx = x0 >> 8; tx <= (x0 + w - 1) >> 8; tx++) jobs.push(loadTile(frameOf(t), z, ((tx % n) + n) % n, ty).then(d => { if (!d) return; for (let y = Math.max(y0, ty * 256); y < Math.min(y0 + h, ty * 256 + 256); y++) for (let x = Math.max(x0, tx * 256); x < Math.min(x0 + w, tx * 256 + 256); x++) o[(y - y0) * w + x - x0] = d[((y & 255) << 8) | (x & 255)]; })); await Promise.all(jobs); return o; }
const RING = [6, 2, 3, -7, -6, -4, -4, 7, 13, -8, -10, -12, -13, 9, 9, 13, 1, 16, 17, 3], WIDE = [14, 5, 6, -17, -15, -9, -10, 16, 24, -14, -19, 23, -25, -20, 20, 25, 1, 33, -34, 3];   // ten points 4 to 12 km away, and ten 11 to 25 km away, in radar pixels at the sharpest zoom
// every pixel of one picture of the Radar Nowcast (a function of its own: browsers make it faster)
function look({ m, sx, sy, X1, Y1, Z1, B1, Q1, NEW, JOIN, SEC, T, TW, maxX, maxY, z, Wd, Hd, I }) {
  const e = 2 ** (z - 7), ring = Int32Array.from(RING, v => Math.round(v * e)), broad = Int32Array.from(WIDE, v => Math.round(v * e)), val = (x, y) => x < 0 || y < 0 || x > maxX || y > maxY ? 0 : T[(y + 1) * TW + x + 1];
  for (let j = 0; j < Hd; j++) { m.x(j, X1); m.y(j, Y1); m.z(j, Z1); m.b(j, B1); m.q?.(j, Q1); const row = j * Wd, y1 = sy[j];
    for (let i = 0; i < Wd; i++) { const fx = sx[i] - X1[i], fy = y1 - Y1[i], x0 = Math.floor(fx), y0 = Math.floor(fy), nw = NEW ? NEW[row + i] : 0; let a = 0, b = 0, c = 0, d = 0; if (x0 >= -1 && y0 >= -1 && x0 <= maxX && y0 <= maxY) { const k = (y0 + 1) * TW + x0 + 1; a = T[k]; b = T[k + 1]; c = T[k + TW]; d = T[k + TW + 1]; }
      if (!SEC && !JOIN && !(a | b | c | d || nw > 0 || B1[i] > .1)) continue; let v = 0;
      if (a | b | c | d || nw > 0 || B1[i] > .01) { const wx = fx - x0, wy = fy - y0; v = (a * (1 - wx) + b * wx) * (1 - wy) + (c * (1 - wx) + d * wx) * wy;
      if (B1[i] > .01) { let s = 0; for (let q = 0; q < 20; q += 2) s += val(x0 + ring[q], y0 + ring[q + 1]); const f = Math.min(.75, B1[i] * MIX); v = v * (1 - f) + s / 10 * f; if (B1[i] * MELT > .05) { s = 0; for (let q = 0; q < 20; q += 2) s += val(x0 + broad[q], y0 + broad[q + 1]); s = 125 * (1 - Math.exp(-s / 500)) * Math.min(1, B1[i] * 3.5 * MELT); if (s > v) v = s; } }   // big systems: the cores melt into the rain around them
      v = meld(tune(wane(v + Z1[i] * Math.min(1, v / 40), B1[i]), Q1[i]), nw); }
      if (JOIN) v = JOIN(i, j, v); if (SEC) v = SEC(i, j, v); if (v >= .5) I[row + i] = Math.min(510, Math.round(v)); } }
}
// Pictures of the Radar Nowcast that were drawn once stay ready while nothing they depend on changes, so playing them again or going back costs nothing. Kept as numbers (2 bytes a pixel), the colours come last.
// For the last three views (playing and standing still have their own sharpness), 96 MB at most: when that is full the oldest view goes, and the rest of the present one is drawn each time.
const DRAWN = [], ROOM = 96e6; let flat = null;
const viewOf = (on) => { let v = DRAWN.find(d => d.on.length === on.length && d.on.every((x, i) => x === on[i])); if (v) DRAWN.splice(DRAWN.indexOf(v), 1); else v = { on, p: new Map(), size: 0 }; DRAWN.unshift(v); DRAWN.length = Math.min(3, DRAWN.length); return v; };
const keepIt = (v, lead, a) => { while (DRAWN.reduce((n, d) => n + d.size, a.byteLength) > ROOM && DRAWN.length > 1 && DRAWN[DRAWN.length - 1] !== v) DRAWN.pop(); if (DRAWN.includes(v) && DRAWN.reduce((n, d) => n + d.size, a.byteLength) <= ROOM) { v.p.set(lead, a); v.size += a.byteLength; } };
export async function renderRadarCanvas(canvas, nw, se, Wd, Hd, t, targetZoom, guard, win, fc = null) {
  const { z, gx0, gx1, gy0, gy1, tx0, tx1, ty0, ty1 } = win || radarTileWindow(nw, se, targetZoom, fc ? 2 : 1);
  const frame = fc ? fc.base : frameOf(t), n = 2 ** z, jobs = [];
  for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) { const wx = ((x % n) + n) % n; jobs.push(loadTile(frame, z, wx, y).then(d => [x, y, d])); }
  const nr = fc ? X.nowcast?.state?.r : null, more = nr ? R2.load(nr.T, X.S.region) : null, tiles = await Promise.all(jobs), second = await more; if (guard && !guard()) return null;
  const cols = tx1 - tx0 + 1, grid = new Array(cols * (ty1 - ty0 + 1)).fill(null); let got = 0;
  tiles.forEach(([x, y, d]) => { if (d) { got++; grid[(y - ty0) * cols + (x - tx0)] = d; } });
  const sx = new Float64Array(Wd), sy = new Float64Array(Hd);
  for (let i = 0; i < Wd; i++) sx[i] = gx0 + (i + 0.5) / Wd * (gx1 - gx0) - 0.5 - tx0 * 256;
  for (let j = 0; j < Hd; j++) sy[j] = gy0 + (j + 0.5) / Hd * (gy1 - gy0) - 0.5 - ty0 * 256;
  const rowsT = ty1 - ty0 + 1, maxX = cols * 256 - 1, maxY = rowsT * 256 - 1;
  const val = (X_, Y_) => { if (X_ < 0 || Y_ < 0 || X_ > maxX || Y_ > maxY) return 0; const tile = grid[(Y_ >> 8) * cols + (X_ >> 8)]; return tile ? tile[((Y_ & 255) << 8) | (X_ & 255)] : 0; };
  canvas.width = Wd; canvas.height = Hd;
  const g = canvas.getContext('2d'), img = g.createImageData(Wd, Hd), out = img.data, L = LUT;
  if (fc) {   // the Radar Nowcast: every pixel is looked up once in the newest picture, back along the storm track
    const L32 = new Uint32Array(LUT.slice().buffer), o32 = new Uint32Array(out.buffer), paint = (I) => { for (let k = 0; k < I.length; k++) if (I[k]) o32[k] = L32[I[k]]; g.putImageData(img, 0, 0); return got; };
    const view = win && !fc.flow.mem ? viewOf([fc.flow, fc.flow.id, fc.flow.rain, nr, nr?.hourly, second, frame, z, gx0, gx1, gy0, gy1, Wd, Hd, got]) : null, was = view?.p.get(fc.lead); if (was) return paint(was);
    // the pieces of the newest picture as one, with an empty edge: the same for every step ahead
    const TW = cols * 256 + 2, TH = rowsT * 256 + 2; if (!flat || flat.w !== TW || flat.g.length !== grid.length || grid.some((d, i) => d !== flat.g[i])) { const d = new Uint16Array(TW * TH); grid.forEach((t, i) => { if (!t) return; const x = (i % cols) * 256 + 1, y = Math.floor(i / cols) * 256 + 1; for (let r = 0; r < 256; r++) d.set(t.subarray(r * 256, r * 256 + 256), (y + r) * TW + x); }); flat = { w: TW, g: grid, d }; }
    const T = flat.d, I = new Uint16Array(Wd * Hd), val = (x, y) => x < 0 || y < 0 || x > maxX || y > maxY ? 0 : T[(y + 1) * TW + x + 1];
    const m = mesh(fc.flow, fc.lead, { z, gx0, gx1, gy0, gy1 }, Wd, Hd), X1 = new Float32Array(Wd), Y1 = new Float32Array(Wd), Z1 = new Float32Array(Wd), B1 = new Float32Array(Wd), Q1 = new Float32Array(Wd), NEW = sprout(Wd, Hd, { z, gx0, gx1, gy0, gy1 }, fc.flow.rain, fc.lead), PIC = (x, y) => val(Math.floor(x) - tx0 * 256, Math.floor(y) - ty0 * 256), JOIN = fc.flow.mem ? null : joiner(fc.flow, fc.lead, { z, gx0, gx1, gy0, gy1 }, Wd, Hd, PIC), SEC = R2.mixer(second, fc.flow, fc.lead, { z, gx0, gx1, gy0, gy1 }, Wd, Hd, PIC, nr?.hourly?.every(Boolean) && nr.dim ? { maps: nr.hourly, dim: nr.dim, full: 250 } : null);
    look({ m, sx, sy, X1, Y1, Z1, B1, Q1, NEW, JOIN, SEC, T, TW, maxX, maxY, z, Wd, Hd, I });
    if (view) keepIt(view, fc.lead, I); return paint(I);
  }
  for (let j = 0; j < Hd; j++) {
    const fy = sy[j], y0 = Math.floor(fy), wy = fy - y0, row = j * Wd * 4;
    for (let i = 0; i < Wd; i++) {
      const fx = sx[i], x0 = Math.floor(fx), wx = fx - x0;
      const a = val(x0, y0), b = val(x0 + 1, y0), c = val(x0, y0 + 1), d = val(x0 + 1, y0 + 1);
      if (!(a | b | c | d)) continue;
      const v = (a * (1 - wx) + b * wx) * (1 - wy) + (c * (1 - wx) + d * wx) * wy;
      const k = Math.min(510, Math.round(v)) * 4, o = row + i * 4;
      out[o] = L[k]; out[o + 1] = L[k + 1]; out[o + 2] = L[k + 2]; out[o + 3] = L[k + 3];
    }
  }
  g.putImageData(img, 0, 0);
  return got;
}
// The corners of what is on screen. On the 3D globe the edges are curved, so there it is the box around everything in view.
function corners(map, W, H) {
  // Tilted, it would reach the horizon: then no further than 1.6 times what the flat map would show, so the picture stays sharp.
  if (map.getProjection?.()?.name === 'globe') { const b = map.getBounds(), c = map.getCenter(), k = map.getPitch() > 1 ? 1.6 : 1.15, dx = W / (512 * 2 ** map.getZoom()) * 360 / 2 * k, dy = dx * H / W * Math.cos(c.lat * Math.PI / 180), turn = Math.abs(Math.sin(map.getBearing() * Math.PI / 180)) * (H > W ? H / W : W / H), ex = dx * (1 + turn), ey = dy * (1 + turn); return [{ lng: Math.max(b.getWest(), c.lng - ex), lat: Math.min(80, b.getNorth(), c.lat + ey) }, { lng: Math.min(b.getEast(), c.lng + ex), lat: Math.max(-80, b.getSouth(), c.lat - ey) }]; }
  return [map.unproject([0, 0]), map.unproject([W, H])];
}
// Draw one radar frame for any map (the main map, or a compare map). st keeps that map's canvas and state.
export async function paintRadar(map, st, t, playing, info) {
  const cv = map.getCanvas(), W = cv.clientWidth, H = cv.clientHeight; if (!W || !H || t == null) return;
  // backing resolution: screen pixels x device ratio (rounded up like RadarLoop), lighter while playing
  let dpr = playing ? 1 : Math.max(1, Math.min(2, Math.ceil((devicePixelRatio || 1) - 1e-3)));
  while ((W * dpr > 4096 || H * dpr > 4096 || W * H * dpr * dpr > 5e6) && dpr > 1) dpr -= 0.5;
  const Wd = Math.round(W * dpr), Hd = Math.round(H * dpr);
  const [nw, se] = corners(map, W, H);
  // native data zoom: one level sharper than the screen needs, capped at the provider's z7
  const fc = st === MAIN_RADAR || st.fc ? forecastAt(t) : null, win = radarTileWindow(nw, se, map.getZoom() + Math.log2(dpr) + 0.5, fc ? 2 : 1), frame = frameOf(t), key = `${fc ? 'fc' + fc.flow.t + '#' + (fc.flow.id || 0) + '|' : ''}${paletteRev}|${frame}|${win.z}|${Wd}x${Hd}|${nw.lng.toFixed(4)},${nw.lat.toFixed(4)},${se.lng.toFixed(4)},${se.lat.toFixed(4)}`;
  if (key === st.key) return;
  const tok = ++st.tok; info?.('Loading radar…');
  const got = await renderRadarCanvas(st.canvas, nw, se, Wd, Hd, t, win.z, () => tok === st.tok, win, fc);
  if (got == null) return;
  st.key = key;
  const coords = [[nw.lng, nw.lat], [se.lng, nw.lat], [se.lng, se.lat], [nw.lng, se.lat]];
  const src = map.getSource(st.id || 'radar');
  if (!src) (st.add || addRadarLayer)(coords, map, st); else { src.setCoordinates(coords); src.play(); map.triggerRepaint(); requestAnimationFrame(() => requestAnimationFrame(() => map.getSource(st.id || 'radar')?.pause())); }
  info?.(got ? '' : 'No radar for this time');
  return got;
}
export function prefetchRadar(msList) {
  if (!O.radar || !X?.map || !Array.isArray(msList) || !msList.length) return;
  const cv = X.map.getCanvas(), W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  const nw = X.map.unproject([0, 0]), se = X.map.unproject([W, H]);
  const win = radarTileWindow(nw, se, X.map.getZoom() + 0.5);
  const n = 2 ** win.z;
  const frames = [...new Set(msList.filter(Number.isFinite).map(frameOf))].slice(0, 4);
  for (const frame of frames) {
    for (let x = win.tx0; x <= win.tx1; x++) {
      const wx = ((x % n) + n) % n;
      for (let y = win.ty0; y <= win.ty1; y++) {
        loadTile(frame, win.z, wx, y).catch(() => {});
      }
    }
  }
}
export const newRadarState = (id = 'radar') => ({ canvas: document.createElement('canvas'), key: '', tok: 0, id });
export function addCanvasRadar(coords, map, st, before, opacity = 0.85) {
  if (map.getSource(st.id)) return;
  map.addSource(st.id, { type: 'canvas', canvas: st.canvas, coordinates: coords, animate: false });
  map.addLayer({ id: st.id, type: 'raster', source: st.id, paint: { 'raster-opacity': opacity, 'raster-fade-duration': 0, 'raster-resampling': 'nearest' } }, before);
}
function labelLayer() { return X.map.getStyle().layers.find(l => l.type === 'symbol' && l.layout && l.layout['text-field'])?.id; }
export function riskOutlineLayer(map) {
  return ['hoco-line', 'hoco-hindcast-contours'].find(id => map.getLayer(id));
}
function addRadarLayer(coords) {
  const map = X.map; if (map.getSource('radar') || !coords) return;
  map.addSource('radar', { type: 'canvas', canvas: radarCanvas, coordinates: coords, animate: false });
  const before = map.getLayer('strikes') ? 'strikes' : riskOutlineLayer(map) || labelLayer();
  map.addLayer({ id: 'radar', type: 'raster', source: 'radar', paint: { 'raster-opacity': X.radarOpacity ? X.radarOpacity() : 0.85, 'raster-fade-duration': 0, 'raster-resampling': 'nearest' } }, before);
}
function removeRadar() { const map = X.map; if (map.getLayer('radar')) map.removeLayer('radar'); if (map.getSource('radar')) map.removeSource('radar'); MAIN_RADAR.key = ''; O.frameKey = ''; }

// ------------------------------------------------------------------ lightning strikes (same feeds as the classic site)
// Lightning archive: small files per month; index.json says which dates each one holds, so only the file with the right day is loaded.
// The old big files are only used when that list cannot be read.
const LA = 'https://raw.githubusercontent.com/Handry-Outlook/lightning_data/main/strikes/', GH = 'https://raw.githubusercontent.com/HandryOutlook/';
const OLD_FEEDS = [['2025-03-01', '2025-10-18', 'lightning_data_new/main/lightning_data.json'], ['2025-10-01', '2026-06-26', 'lightning_data_new/main/lightning_data_2025_autumn.json'],
  ['2026-06-26', '2026-06-27', 'lightning_data_new_2026/main/lightning_data_2026_summer_part1.json'], ['2026-06-25', '2100-01-01', 'lightning_data_new_2026/main/lightning_data_2026_summer.json']];
async function archiveFiles(startMs, endMs) {
  const files = (await getJson(LA + 'index.json'))?.files, during = (a, b) => Date.parse(a) < endMs && Date.parse(b) >= startMs;
  return files ? files.filter(f => during(f.from, f.to)).map(f => LA + f.file) : OLD_FEEDS.filter(f => during(f[0], f[1])).map(f => GH + f[2]);
}
const METOFFICE = 'https://data.consumer-digital.api.metoffice.gov.uk/v1/lightning';
const UKWX = 'https://ukwx.duckdns.org/lightning';
const jsonCache = new Map();
async function getJson(url, fresh) {
  const c = jsonCache.get(url); if (!fresh && c && Date.now() - c.t < 600000) return c.d;
  try { const r = await fetch(url, { cache: 'no-cache', headers: { Accept: 'application/json' } }); if (!r.ok) return null; const d = await r.json(); jsonCache.set(url, { t: Date.now(), d }); return d; } catch (e) { return null; }
}
const strikesOf = (raw) => Array.isArray(raw) ? raw : (raw?.lightning_strikes || raw?.strikes || []);
const ukwxOf = (raw) => (raw?.points || []).map(p => ({ t: p.t * 1000, lon: p.lon, lat: p.lat }));
let strikeFeed;
async function loadStrikes(startMs, endMs) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return [];
  const key = `${startMs}|${endMs}`;
  const fresh = Date.now() - endMs < 15 * 60000;
  if (strikeFeed?.key === key && (!fresh || Date.now() - strikeFeed.at < 120000)) return strikeFeed.data;
  const data = collectStrikes(startMs, endMs);
  strikeFeed = { key, at: Date.now(), data };
  return data;
}
async function collectStrikes(startMs, endMs) {
  const strikes = new Map();
  function add(t, lon, lat) {
    if (!(t >= startMs && t < endMs && Number.isFinite(lon) && Number.isFinite(lat))) return;
    const key = `${Math.round(t / 1000)}|${lon.toFixed(3)}|${lat.toFixed(3)}`;
    if (!strikes.has(key)) strikes.set(key, { t, lon, lat });
  }
  const fromMet = raw => strikesOf(raw).forEach(s => {
    if (s?.coordinates) add(Date.parse(s.strike_time), Number(s.coordinates[0]), Number(s.coordinates[1]));
  });
  const second = [], fromUKWX = raw => second.push(ukwxOf(raw));
  const jobs = [archiveFiles(startMs, endMs).then(urls => Promise.all(urls.map(u => getJson(u).then(fromMet))))];
  if (Date.now() - endMs < 36 * 3600000) jobs.push(getJson(METOFFICE, true).then(async raw => {
    fromMet(raw);
    const chunks = (raw?.chunks || []).filter(item => /^\d+$/.test(String(item.chunk)));
    const rows = await Promise.all(chunks.map(c => getJson(`${METOFFICE}?last-minutes=1&chunk=${c.chunk}`, true)));
    rows.forEach(fromMet);
  }));
  const weatherDay = ms => Math.floor((ms - 6 * 3600000) / 864e5) * 864e5 + 6 * 3600000;
  const today = weatherDay(Date.now());
  for (let day = weatherDay(startMs); day < endMs && day <= today; day += 864e5) {
    const name = new Date(day).toISOString().slice(0, 10);
    const live = day === today;
    const url = live ? `${UKWX}/europe` : `${UKWX}/archive/europe/${name}.json`;
    jobs.push(getJson(url, live).then(fromUKWX));
  }
  await Promise.all(jobs);
  // The second network sees many of the same strikes, in whole seconds and a few km off: those are not counted twice
  const seen = new Map(), cell = (sec, x, y) => `${sec}|${x}|${y}`;
  for (const p of strikes.values()) { const k = cell(Math.floor(p.t / 1000), Math.floor(p.lon * 14), Math.floor(p.lat * 25)); if (seen.has(k)) seen.get(k).push(p); else seen.set(k, [p]); }
  const twice = p => { const sec = Math.floor(p.t / 1000), x = Math.floor(p.lon * 14), y = Math.floor(p.lat * 25), w = 111 * Math.cos(p.lat * Math.PI / 180);
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const q of seen.get(cell(sec, x + i, y + j)) || []) if (Math.hypot((q.lon - p.lon) * w, (q.lat - p.lat) * 111) < 4) return true;
    return false; };
  for (const list of second) for (const p of list) if (p.t >= startMs && p.t < endMs && !twice(p)) add(p.t, p.lon, p.lat);
  return [...strikes.values()].sort((a, b) => a.t - b.t);
}
// newest strikes are gold, fading through orange and red to dark plum
// strike colour = how far through the observed part of the forecast period it happened (newest in gold)
const STRIKE_CLASSES = [['#ffd21f', 'Newest'], ['#ff9a1f', 'Recent'], ['#f0442a', 'Mid'], ['#b3173d', 'Older'], ['#5c1a4f', 'Oldest']];
function strikeGeo() { return strikeFeatures(O.strikeData || [], O.t === O.tNow ? O.strikeEnd ?? O.t : O.t, O.t0); }
export function strikeFeatures(list, t, s) {
  const span = Math.max(1, t - s);
  const feats = []; for (const p of list) { if (p.t > t) break; const f = (p.t - s) / span, c = Math.min(4, Math.max(0, 4 - Math.floor(f * 5)));
    feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { c, t: p.t } }); }
  return { type: 'FeatureCollection', features: feats };
}
let realKey = null, realPool = [], strikePool = null;
// the real strikes from 3 hours before a Nowcast start to 3 hours after it (or now), loaded once per start
function realOf(flow) { const a = flow.t * 1000 - PAST - 9e5, b = Math.min(flow.t * 1000 + 117e5, Math.floor(Date.now() / 3e5) * 3e5), k = a + '|' + b; if (strikePool?.k !== k) { strikePool = { k, p: loadStrikes(a, b) }; strikePool.p.catch(() => { strikePool = null; }); } return strikePool.p; }
function drawStrikes() {
  const map = X.map; if (!O.strikes || O.t == null || (!O.strikeData && !O.fcBase)) return;
  if (O.fcBase && O.real && past(O.t) && realKey !== O.fcBase) { const f = flowNow(); if (f) realOf(f).then(L => { realPool = L; realKey = f.t * 1000; if (O.real) drawStrikes(); }).catch(() => {}); }
  if (O.past && realKey !== O.fcBase) { const f = flowNow(); if (f) realOf(f).then(L => { realPool = L; realKey = f.t * 1000; if (O.past) drawStrikes(); }).catch(() => {}); }
  const g = O.past && realKey === O.fcBase ? strikeFeatures(realPool.filter(p => p.t >= O.t - 15 * 60000 && p.t < O.t), O.t, O.t - 15 * 60000) : O.fcBase ? O.real && past(O.t) && realKey === O.fcBase ? strikeFeatures(realPool.filter(p => p.t >= O.t - 6e5 && p.t < O.t), O.t, O.t - 6e5) : { type: 'FeatureCollection', features: [] } : strikeGeo(); drawSim();   // real strikes never sit on a forecast picture
  if (map.getSource('strikes')) map.getSource('strikes').setData(g);
  else {
    map.addSource('strikes', { type: 'geojson', data: g });
    map.addLayer(strikeLayer('strikes'), riskOutlineLayer(map) || labelLayer());
  }
  O.strikeCount = g.features.length; renderObsHead();
}
// Simulated lightning on the Radar Nowcast: hollow violet rings, so nobody takes them for real strikes
function drawSim() { const map = X.map, fc = O.strikes && O.t != null ? forecastAt(O.t) : null, d = fc ? strikesAt(fc.flow.sim, fc.lead) : { type: 'FeatureCollection', features: [] }; O.simCount = d.features.length;
  if (map.getSource('sim-strikes')) return map.getSource('sim-strikes').setData(d); if (!d.features.length) return;
  map.addSource('sim-strikes', { type: 'geojson', data: d }); map.addLayer({ id: 'sim-strikes', type: 'circle', source: 'sim-strikes', paint: { 'circle-color': '#ffffff', 'circle-opacity': ['-', 0.75, ['*', 0.6, ['get', 'a']]], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 2.2, 9, 5], 'circle-stroke-color': '#7a1fe0', 'circle-stroke-width': 1.6, 'circle-stroke-opacity': ['-', 1, ['*', 0.7, ['get', 'a']]] } }, labelLayer()); }
export function strikeLayer(id) {
  return { id, type: 'circle', source: id, layout: { 'circle-sort-key': ['-', 4, ['get', 'c']] }, paint: {
    'circle-color': ['match', ['get', 'c'], 0, STRIKE_CLASSES[0][0], 1, STRIKE_CLASSES[1][0], 2, STRIKE_CLASSES[2][0], 3, STRIKE_CLASSES[3][0], STRIKE_CLASSES[4][0]],
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, ['match', ['get', 'c'], 0, 3.6, 2.4], 9, ['match', ['get', 'c'], 0, 6.5, 4.5]],
    'circle-stroke-color': '#1a1205', 'circle-stroke-width': ['match', ['get', 'c'], 0, 0.9, 0.4], 'circle-opacity': ['match', ['get', 'c'], 4, 0.75, 0.95] } };
}
export { loadStrikes, frameOf, STRIKE_CLASSES, RADAR_STEP, OPERATIONAL };
function removeStrikes() { const map = X.map; strikePopup?.remove(); if (map.getLayer('strikes')) map.removeLayer('strikes'); if (map.getSource('strikes')) map.removeSource('strikes'); if (map.getLayer('sim-strikes')) map.removeLayer('sim-strikes'); if (map.getSource('sim-strikes')) map.removeSource('sim-strikes'); }
let strikePopup = null;
function strikeClick(e) {
  if (e.originalEvent?.target?.closest?.('.nc-sv, .mapboxgl-marker')) return;
  const f = e.features?.[0]; if (!f || !O.run) return;
  const t = +f.properties.t, st = X.startOf(O.run).getTime(), en = X.endOf(O.run).getTime(), [lon, lat] = f.geometry.coordinates;
  const isArch = Date.now() - en > 20 * 60000;
  const refMs = isArch ? Math.max(t, O.t ?? en) : Date.now();
  const mins = Math.max(0, Math.round((refMs - t) / 60000));
  const ago = isArch ? (mins < 60 ? `${mins} min earlier` : `${Math.round(mins / 60)} h earlier`) : (mins < 60 ? `${mins} min ago` : mins < 1440 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} days ago`);
  const pct = Math.round((t - st) / Math.max(1, en - st) * 100), here = X.riskAtGeo(X.S.geo, lon, lat), cls = STRIKE_CLASSES[+f.properties.c];
  document.querySelectorAll('.mapboxgl-popup').forEach(el => { const b = el.querySelector('.mapboxgl-popup-close-button'); if (b) b.click(); else el.remove(); });
  strikePopup?.remove();
  strikePopup = new mapboxgl.Popup({ closeButton: true, maxWidth: '260px', className: 'strikepop' }).setLngLat([lon, lat]).setHTML(
    `<div class="sp-head"><i style="background:${cls[0]}"></i><b>Lightning strike</b></div>
     <div class="sp-row"><span>Time</span><b>${pad(new Date(t).getHours())}:${pad(new Date(t).getMinutes())}${isArch && mins === 0 ? '' : ` · ${ago}`}</b></div>
     <div class="sp-row"><span>Age</span><b>${cls[1]} · ${pct}% through period</b></div>
     <div class="sp-row"><span>Where</span><b>${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? 'E' : 'W'}</b></div>
     <div class="sp-row"><span>Forecast</span><b>${here >= 5 ? Math.round(here) + '% here' : 'under 5% here'}</b></div>`).addTo(X.map);
  setTimeout(() => $('probe')?.classList.add('hidden'), 0);
}

// ------------------------------------------------------------------ observed time bar: whole forecast period, future part greyed
// 'last24': the slider always covers the past 24 hours and the forecast underneath follows the time.
// 'run': only the chosen forecast's own period, with that forecast fixed underneath.
const loadMode = () => { try { return localStorage.getItem('hocoObsMode') === 'last24' ? 'last24' : 'run'; } catch (e) { return 'run'; } };
O.mode = loadMode(); O.tempRun = false;
const isOutlook = () => O.run?.type === 'outlook';   // Manual HOCO: always the outlook's own period
const effMode = () => (O.mode === 'run' || O.tempRun || X.S.custom || X.S.timing || X.S.nowcast || isOutlook()) ? 'run' : 'last24';
function obsRange(run) {
  if (effMode() === 'last24') {
    // archive day: that day's outlook, 06:00 to 06:00 the next morning; live: the past 24 hours
    if (X.S.archive) { const s = new Date(X.S.archive.date + 'T06:00:00').getTime(), e = frameOf(Math.min(s + 24 * 3600000 - 5 * 60000, Date.now() - 5 * 60000)); return s > Date.now() ? { future: true, s, e: s } : { s, e, now: e }; }
    const now = frameOf(Date.now() - RADAR_LATE); return { s: now - 24 * 3600000, e: now, now }; }
  const s = X.startOf(run), e = X.endOf(run); if (!s || !e) return null;
  const now = Date.now(); if (s.getTime() > now) return { future: true, s: s.getTime(), e: e.getTime() };
  return { s: frameOf(s.getTime()), e: frameOf(e.getTime()), now: frameOf(Math.min(e.getTime(), now - RADAR_LATE)) };
}
const fmtObs = (ms) => { const d = new Date(ms); return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const hm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function buildObsBar() {
  $('obsBar').innerHTML = `
    <div class="obs-row">
      <button class="btn icon" id="obsPlay" aria-label="Play">${PLAY}</button>
      <div class="obs-mid">
        <div class="obs-head"><b id="obsTitle">–</b><span class="tag live hidden" id="obsLive">Live</span><small id="obsHoco"></small><small id="obsInfo"></small></div>
        <label class="sr" for="obsSlider">Observed time</label>
        <div class="obs-track"><input type="range" id="obsSlider" min="0" max="0" value="0" step="1"><span class="obs-future" id="obsFuture"><em>not happened yet</em></span></div>
        <div class="obs-ticks" id="obsTicks"></div>
      </div>
      <div class="obs-btns"><button class="btn sm hidden" id="obsFc" aria-pressed="false" title="Radar Nowcast: move the newest radar picture along the storm tracks for the next 3 hours">Next 3 hours</button><button class="btn sm hidden" id="obsSplit" aria-pressed="false" title="Split view: what really happened next to what the Radar Nowcast expected, at the same time">Split view</button><select id="splitMode" class="now-dur split-mode hidden" aria-label="What the split view compares"><option value="real">Forecast and observed</option><option value="both">Chance and density</option><option value="quad">All four maps</option></select><button class="btn sm hidden" id="obsEns" aria-pressed="false" title="HOCO Nowcast Ensemble: 20 members side by side">Ensemble</button><button class="btn sm" id="obsMode" aria-pressed="false" title="Only this forecast's period, with this forecast shown underneath">This run</button><button class="btn sm" id="obsNow">Now</button><button class="btn sm" id="obsKeyBtn" aria-expanded="false">Key</button><button class="btn icon sm" id="obsClose" aria-label="Turn off radar and strikes">✕</button></div>
    </div>
    <div class="obs-keys hidden" id="obsKeys"></div>`;
  $('obsKeyBtn').onclick = () => { O.keyOpen = !O.keyOpen; $('obsKeys').classList.toggle('hidden', !O.keyOpen); $('obsKeyBtn').setAttribute('aria-expanded', O.keyOpen); X.measureDock(); };
}
function renderObsHead() {
  const t = $('obsTitle'); if (!t || O.t == null) return;
  const name = O.radar ? 'Rain radar' : 'Lightning strikes';
  const shortName = O.radar ? 'Radar' : 'Strikes', real = O.real && O.radar && flowNow() && past(O.t);
  const fc = O.radar ? forecastAt(O.t) : null, back = O.fcBase ? Math.round((O.fcBase - O.t) / 60000) : 0; $('obsBar').classList.toggle('fc', !!fc); if (real) t.innerHTML = `Observed · ${hm(O.t)}`; else if (O.radar && flowNow()) t.innerHTML = fc ? `<span class="o-lg">Radar Nowcast · </span><span class="o-sh">Forecast · </span>${hm(O.t)} <span class="fc-tag">+${fc.lead < 60 ? fc.lead + ' min' : Math.floor(fc.lead / 60) + 'h' + (fc.lead % 60 ? ' ' + fc.lead % 60 : '')}</span>` : back > 0 ? `<span class="o-lg">Observed radar · </span><span class="o-sh">Radar · </span>${hm(O.t)}` : `<span class="o-lg">Newest radar · </span><span class="o-sh">Radar · </span>${hm(O.t)}`;
  else t.innerHTML = `<span class="o-lg">${name} · </span><span class="o-sh">${shortName} · </span>${hm(O.t)}`;
  const isLiveRun = O.tNow != null && !O.fcBase && Date.now() - O.tNow < 20 * 60000;
  const atNow = isLiveRun && O.t >= O.tNow;
  $('obsLive').classList.toggle('hidden', !atNow);
  const msg = $('obsInfo').dataset.msg;
  $('obsInfo').textContent = msg || (real ? `What really happened${O.strikes ? ` · ${O.strikeCount ?? 0} strikes in 10 min` : ''}` : fc ? `${fc.lead <= 20 ? 'Forecast, not observed' : fc.lead <= 40 ? 'Forecast: may be 10 km out' : fc.lead <= 60 ? 'Forecast: may be 20 km out' : fc.lead <= 120 ? 'Rough guide: may be 30 km out' : 'Rough guide: may be 40 km out'}${O.strikes && O.simCount ? ' · lightning simulated' : ''}` : O.strikes ? `${O.strikeCount ?? 0} strike${O.strikeCount === 1 ? '' : 's'} so far${isLiveRun && O.strikeAt ? ` · updated ${hm(O.strikeAt)}` : ''}` : '');
}
function setObsInfo(m) { const el = $('obsInfo'); if (el) { el.dataset.msg = m || ''; renderObsHead(); } }
function renderObsKeys() {
  const k = $('obsKeys'); if (!k) return;
  const satOn = !!(X.S.nowcast && X.nowcast?.get?.('flash'));
  const fcOn = !!flowNow() && !O.real; k.innerHTML = (fcOn ? `<div class="okey"><b>Radar Nowcast</b>${O.strikes ? '<span><i class="fc-ring"></i>Simulated lightning, not real strikes</span>' : ''}<small>The radar picture moved along the storm tracks, with likely new showers from satellite grown in (about 3 in 10 form). A guess, not an observation</small></div>` : '') + (O.strikes && !fcOn ? `<div class="okey"><b>Strikes</b>${STRIKE_CLASSES.map(c => `<span><i style="background:${c[0]}"></i>${c[1]}</span>`).join('')}<small>Met Office and UKWX · colour shows time within the selected period</small></div>` : '')
    + (satOn ? `<div class="okey"><b>Satellite</b><span><i style="background:#c04df0"></i>Cloud flashes (last 15 min, © EUMETSAT)</span></div>` : '')
    + (O.radar ? `<div class="okey rain"><b>Rain rate</b><span class="rainwrap"><span class="rainbar"></span><span class="rticks"><span>0.1</span><span>1</span><span>5</span><span>20</span><span>100 mm/h</span></span></span>
      <label class="okey-pal"><span>Colours</span><select id="radarPalette" aria-label="Radar colour scheme">${Object.entries(RADAR_PALETTES).map(([id, p]) => `<option value="${id}"${id === radarPalette ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label></div>` : '');
  const sel = $('radarPalette'); if (sel) sel.onchange = (e) => setRadarPalette(e.target.value);
}
function syncObs(opts = {}) {
  const on = O.radar || O.strikes, bar = $('obsBar'); if (O.past && !flowNow()) { O.past = false; document.body.classList.remove('nc-past'); syncForecastLayers(); }
  document.body.classList.toggle('obs-on', on); radarHealth?.();
  if (Split?.active() && !flowNow() && !(X.S.nowcast && O.radar && O.fc)) Split.exit();
  if (Ens?.active() && !(X.S.nowcast && O.radar && O.fc)) Ens.exit(); if (Ens?.lite() && !X.S.nowcast) Ens.exit(); if (!(X.S.nowcast && O.radar && O.fc) && !Ens?.lite()) { O.real = false; Ens?.bar(); }
  if (!on || !O.run) { bar.classList.add('hidden'); stop(); if (!O.run) removeStrikes(); followHoco(); satSync(); X.measureDock(); return Promise.resolve(); }
  bar.classList.remove('hidden'); renderObsKeys();
  const flow = flowNow(), r = flow ? { s: flow.t * 1000 - PAST, e: (flow.t + FC_LAST * 60) * 1000, now: (flow.t + FC_LAST * 60) * 1000 } : obsRange(O.run), at0 = flow && X.startOf(O.run)?.getTime();
  if (!r || r.future) { $('obsSlider').disabled = true; $('obsPlay').disabled = true; $('obsNow').disabled = true;
    $('obsTitle').textContent = 'Not started yet'; $('obsLive').classList.add('hidden'); $('obsTicks').innerHTML = ''; $('obsFuture').style.width = '100%';
    setObsInfo(`Radar and strikes appear once this forecast starts (${r ? fmtObs(r.s) : '–'})`); removeRadar(); removeStrikes(); X.measureDock(); return Promise.resolve(); }
  [$('obsSlider'), $('obsPlay'), $('obsNow')].forEach(e => e.disabled = false);
  const mode = effMode(), mk = mode + '|' + (mode === 'run' ? O.run.id : (X.S.archive?.date || 'live')), fresh = O.runId !== mk, atEnd = O.t == null || O.t >= O.tNow;
  O.runId = mk;
  const mb = $('obsMode'); if (mb) { mb.setAttribute('aria-pressed', mode === 'run'); mb.disabled = !!X.S.custom || X.S.timing || !!X.S.nowcast || isOutlook(); } O.t0 = r.s; O.t1 = Math.max(r.e, r.s); O.tNow = Math.max(r.s, r.now);
  const fb = $('obsFc'), hadFc = O.fcBase; if (fb) { fb.classList.toggle('hidden', !(X.S.nowcast && O.radar)); for (const i of ['obsSplit', 'obsEns']) $(i).classList.toggle('hidden', !(X.S.nowcast && O.radar)); fb.setAttribute('aria-pressed', !!O.fc); $('obsMode').classList.toggle('hidden', !!X.S.nowcast); }
  O.fcBase = flow ? flow.t * 1000 : null; if (hadFc !== O.fcBase) renderObsKeys();
  const obsNowBtn = $('obsNow');
  if (obsNowBtn) {
    const isArch = !flow && Date.now() - O.tNow > 20 * 60000;
    obsNowBtn.classList.toggle('hidden', !!flow); obsNowBtn.textContent = isArch ? 'End' : 'Now';
    obsNowBtn.title = isArch ? 'Jump to end of this period' : 'Jump to latest frame';
  }
  if (flow) { if (hadFc !== O.fcBase || !(O.t >= O.t0 && O.t <= O.tNow)) O.t = O.fcBase + (flow.late || 0) * 60000; else if (at0 !== O.fcRun && O.t >= O.fcBase) O.t = Math.max(O.fcBase, Math.min(O.tNow, at0)); O.fcRun = at0; } else if (fresh || atEnd || hadFc || O.t < O.t0 || O.t > O.tNow) O.t = O.tNow;
  const sl = $('obsSlider'); sl.min = 0; sl.max = Math.max(1, Math.round((O.t1 - O.t0) / RADAR_STEP));
  const nowPct = Math.min(100, (O.tNow - O.t0) / Math.max(1, O.t1 - O.t0) * 100);
  $('obsFuture').style.width = (100 - nowPct) + '%'; $('obsFuture').classList.toggle('hidden', nowPct >= 99.5);
  const ticks = [0, 1 / 3, 2 / 3, 1].map(f => O.t0 + f * (O.t1 - O.t0));
  $('obsTicks').innerHTML = ticks.map((t, i) => `<span>${i === 0 || i === 3 ? fmtObs(t) : hm(t)}</span>`).join('');
  const p = setTime(O.t, !opts.keepStrikes, opts);
  X.measureDock();
  return p;
}
let nowcastPool = null;
async function setTime(ms, force, opts = {}) {
  O.t = Math.max(O.t0, Math.min(O.tNow ?? O.t1, ms));
  { const was = O.past; O.past = !!(O.fcBase && O.t < O.fcBase); if (!!was !== O.past) { document.body.classList.toggle('nc-past', O.past); syncForecastLayers(); Ens?.geo(); } }   // before the start: only what was seen, without the risk areas
  Snd?.setTime(O.t);
  const sl = $('obsSlider'); sl.value = Math.round((O.t - O.t0) / RADAR_STEP); sl.style.setProperty('--pct', sl.max > 0 ? sl.value / sl.max * 100 + '%' : '100%');
  renderObsHead();
  if (O.strikes && O.fcBase) { O.strikeKey = ''; drawStrikes(); }   // a forecast picture has no strikes to wait for
  else if (O.strikes) {
    const run = O.run;
    const period = obsRange(run);
    const ownPeriod = effMode() === 'run';
    const start = ownPeriod ? X.startOf(run).getTime() : period.s;
    let end = ownPeriod ? X.endOf(run).getTime() : period.e + RADAR_STEP;
    if (ownPeriod && ['ai', 'automated'].includes(run.type) && new Date(end).getUTCMinutes() === 59) end += 60000;
    end = Math.min(end, Math.floor(Date.now() / 60000) * 60000);
    const key = `${start}|${end}`;
    if (force || O.strikeKey !== key || !O.strikeData) {
      O.strikeKey = key;
      const usePool = run.type === 'nowcast' && Number.isFinite(run.poolFrom) && Number.isFinite(run.poolTo) && start >= run.poolFrom && end <= run.poolTo;
      if (usePool) {
        const poolKey = `${run.poolFrom}|${run.poolTo}`;
        if (!nowcastPool || nowcastPool.key !== poolKey) {
          setObsInfo('Loading strikes…');
          nowcastPool = { key: poolKey, promise: loadStrikes(run.poolFrom, run.poolTo) };
        }
        try {
          const allHits = await nowcastPool.promise;
          if (O.run !== run || !O.strikes || O.strikeKey !== key) return;
          O.strikeData = allHits.filter(p => p.t >= start && p.t < end);
          O.strikeEnd = end;
          O.strikeAt = Date.now();
        } catch (error) {
          if (O.run !== run || O.strikeKey !== key) return;
          O.strikeData = [];
        }
        setObsInfo('');
      } else {
        setObsInfo('Loading strikes…');
        try {
          const hits = await loadStrikes(start, end);
          if (O.run !== run || !O.strikes || O.strikeKey !== key) return;
          O.strikeData = hits;
          O.strikeEnd = end;
          O.strikeAt = Date.now();
        } catch (error) {
          if (O.run !== run || O.strikeKey !== key) return;
          O.strikeData = [];
        }
        setObsInfo('');
      }
    }
    drawStrikes();
  }
  followHoco(); if (!opts.playing && !O.playing) satSync();
  if (O.radar) await Promise.all([drawRadar(!!opts.playing), Split?.sync(!!opts.playing || O.playing), Ens?.sync(!!opts.playing || O.playing)]);
}
// In 'last24' the map shows the newest forecast that had been issued by the time on the slider.
let hocoTok = 0;
async function followHoco() {
  const lbl = $('obsHoco');
  if (!O.run || effMode() !== 'last24' || !(O.radar || O.strikes) || O.t == null) { if (O.hocoId !== undefined) { O.hocoId = undefined; X.showObsGeo(null); } if (lbl) lbl.textContent = ''; return; }
  const run = X.runAt(O.t), id = run ? run.id : null;
  if (lbl) lbl.innerHTML = run ? `<span class="o-lg">Forecast issued </span><span class="o-sh">HOCO </span><span class="o-lg">${new Date(X.created(run)).toLocaleDateString('en-GB', { weekday: 'short' })} </span>${hm(X.created(run).getTime())}` : 'No forecast for this time';
  if (id === O.hocoId) return; O.hocoId = id; const tok = ++hocoTok;
  if (!run) { X.showObsGeo({ type: 'FeatureCollection', features: [] }); return; }
  try { const g = await X.fetchGeo(run); if (tok === hocoTok) X.showObsGeo(g, run); } catch (e) { /* keep what is shown */ }
}
let playTimer = null; const loopFrom = () => O.fcBase ? Math.max(O.t0, O.fcBase - 60 * 60000) : O.t0;   // the Nowcast plays from an hour before its start: what was seen, then what is expected
function stop() { if (O.playing) { O.playing = false; satSync(); } clearTimeout(playTimer); const b = $('obsPlay'); if (b) { b.innerHTML = PLAY; b.setAttribute('aria-label', 'Play'); } }
async function step() {
  if (!O.playing) return;
  let next = O.t + RADAR_STEP * (O.fcBase ? 1 : (O.tNow - O.t0) > 12 * 3600000 ? 3 : 2); if (next > O.tNow) next = loopFrom();
  await setTime(next);
  playTimer = setTimeout(step, O.t >= O.tNow ? 1200 : 350 / (O.fcBase && X.nowcast?.state?.speed || 1));
}
const PLAY = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>';
const PAUSE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
let lineSaved = null;
// ---- soundings layer (soundings.js, loaded only when switched on)
let Snd = null, sndLoading = null;
function soundings() {
  if (Snd) return Promise.resolve(Snd);
  return sndLoading || (sndLoading = import('./soundings.js?v=19').then((m) => { m.initSoundings({ ...X, obsTime: () => (O.radar || O.strikes) && Number.isFinite(O.t) ? O.t : null }); Snd = m; m.setRun(O.run); return m; }));
}
export function syncForecastLayers() {
  const map = X.map, spread = X.spreadActive();
  const visible = O.forecast && !spread && !Ens?.covers() && !(O.past && X.S.nowcast);   // never under the lightning density or another field of the 20 versions
  for (const i of ['nc-trk-case', 'nc-trk']) if (map.getLayer(i)) map.setLayoutProperty(i, 'visibility', O.past ? 'none' : 'visible');
  if (map.getLayer('hoco-line')) map.setLayoutProperty('hoco-line', 'visibility', visible ? 'visible' : 'none');
  if (map.getLayer('hoco-fill')) map.setLayoutProperty('hoco-fill', 'visibility', visible && !O.outlines && !diffOn ? 'visible' : 'none');
  if (map.getLayer('hoco-diff')) map.setLayoutProperty('hoco-diff', 'visibility', spread ? 'none' : 'visible');
  const toggle = $('lySpread'), forecast = document.querySelector('#layersPop [data-layer="forecast"]');
  if (toggle) {
    toggle.checked = spread;
    toggle.disabled = !X.spreadAvailable();
    $('lySpreadNote').textContent = X.spreadAvailable() ? 'Standard deviation across contributing fields' : 'Unavailable for this forecast';
  }
  const sevToggle = $('lySeverity');
  if (sevToggle) {
    const hasSev = (X.runMaxSeverity?.(O.run) || 0) >= 1 || !!(X.getSeverityGeo?.()?.features?.length);
    sevToggle.checked = X.severityOn ? X.severityOn() !== false : true;
    sevToggle.disabled = !hasSev || spread;
    $('lySevNote').textContent = hasSev
      ? `ESTOFEX Level ${X.runMaxSeverity?.(O.run) || 1} hatched contours`
      : 'No severe threat forecast';
  }
  if (forecast) forecast.disabled = spread;
}
function setOutlines(on) {
  const map = X.map; O.outlines = on;
  if (!map.getLayer('hoco-line')) return;
  if (on) { if (!lineSaved) lineSaved = { c: map.getPaintProperty('hoco-line', 'line-color'), w: map.getPaintProperty('hoco-line', 'line-width') };
    map.setLayoutProperty('hoco-fill', 'visibility', 'none'); map.setPaintProperty('hoco-line', 'line-color', ['coalesce', ['get', 'fill'], X.colorExpr()]); map.setPaintProperty('hoco-line', 'line-width', 2.2); }
  else { if (O.forecast) map.setLayoutProperty('hoco-fill', 'visibility', 'visible'); if (lineSaved) { map.setPaintProperty('hoco-line', 'line-color', lineSaved.c); map.setPaintProperty('hoco-line', 'line-width', lineSaved.w); } lineSaved = null; }
  syncForecastLayers();
}

// ------------------------------------------------------------------ layers + map style popover
const STYLES = [['default', 'Default', 'Light or dark, follows the theme'], ['classic', 'Classic HOCO', 'The style from the classic site'], ['standard', 'Standard', 'Mapbox Standard, with 3D buildings'],
  ['light', 'Light', 'Always light'], ['dark', 'Dark', 'Always dark'], ['outdoors', 'Outdoors', 'Hills, paths and terrain'],
  ['satellite', 'Satellite', 'Imagery only'], ['satellite-streets', 'Satellite + streets', 'Imagery with roads and names']];
// small drawn previews of each style (same coastline, the style's own colours)
const GB = 'M54 4l7 2-1 6 5 3-2 6 6 4 1 7 7 5-1 6 6 4-4 5-9 1-6 3-9-1-7 2-3-4 5-4-4-3 5-4-6-3 3-5-4-4 4-6-3-5 4-4-2-6z';
const IE = 'M30 24l7-2 5 3-1 6 2 5-4 5-8 2-6-3 1-6-3-4z';
const FR = 'M86 56l8-4 12 1 14 3v4H82z';
const TH = {
  light: { sea: '#cfd8de', land: '#f7f7f4', line: '#d9d9d4', label: '#9aa4ad' },
  dark: { sea: '#17191c', land: '#33363a', line: '#4a4e54', label: '#7d848c' },
  classic: { sea: '#a9c3d9', land: '#eef0ec', line: '#c8ccc6', label: '#7d8b99', coast: '#55687a' },
  standard: { sea: '#9fcdea', land: '#f2eee4', line: '#ffffff', road: '#f6cf62', park: '#cfe5bf', label: '#6b7a86' },
  outdoors: { sea: '#a7d2e6', land: '#eef0d8', line: '#e2d9c0', park: '#bcd9a0', contour: '#d4c9a6', label: '#6c7a5f' },
  satellite: { sea: '#14283c', land: '#3f5a2e', land2: '#6b6a3c', sat: true },
  'satellite-streets': { sea: '#14283c', land: '#3f5a2e', land2: '#6b6a3c', sat: true, road: '#f2c94c', label: '#ffffff' }
};
function styleThumb(k) {
  const one = (t, id) => {
    const fill = t.sat ? `url(#g${id})` : t.land;
    return `${t.sat ? `<defs><linearGradient id="g${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.land}"/><stop offset=".55" stop-color="${t.land2}"/><stop offset="1" stop-color="${t.land}"/></linearGradient></defs>` : ''}
      <rect width="120" height="60" fill="${t.sea}"/><path d="${GB}" fill="${fill}" ${t.coast ? `stroke="${t.coast}" stroke-width=".8"` : ''}/><path d="${IE}" fill="${fill}"/><path d="${FR}" fill="${fill}"/>
      ${t.park ? `<path d="M58 24c3-2 6 0 5 3s-6 2-5-3zM66 40c3-1 5 1 4 3s-5 1-4-3z" fill="${t.park}"/>` : ''}
      ${t.contour ? `<path d="M50 14c4 2 6 6 5 10M57 12c3 3 4 7 3 10" fill="none" stroke="${t.contour}" stroke-width=".7"/>` : ''}
      ${t.line ? `<path d="M56 46l9-8 4-10M65 38l8 4" fill="none" stroke="${t.line}" stroke-width="1"/>` : ''}
      ${t.road ? `<path d="M55 47l10-9 5-12M66 38l9 5M60 20l6 6" fill="none" stroke="${t.road}" stroke-width="1.3" stroke-linecap="round"/>` : ''}
      ${t.label ? `<rect x="62" y="44" width="12" height="2" rx="1" fill="${t.label}"/><rect x="58" y="22" width="9" height="2" rx="1" fill="${t.label}"/>` : ''}`;
  };
  if (k === 'default') return `<svg viewBox="0 0 120 60" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><clipPath id="cpd"><path d="M120 0v60H40z"/></clipPath></defs>${one(TH.light, 'l')}<g clip-path="url(#cpd)">${one(TH.dark, 'd')}</g><path d="M120 0 40 60" stroke="rgba(255,255,255,.7)" stroke-width="1"/></svg>`;
  return `<svg viewBox="0 0 120 60" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${one(TH[k], k)}</svg>`;
}
function renderLayersPop() {
  const pop = $('layersPop'), cur = X.mapStyle();
  const op = X.setting?.('opacity') ?? 1, rop = X.radarOpacity();
  pop.innerHTML = `<div class="pop-head"><span class="kicker">Map layers</span><button class="btn icon sm" data-close aria-label="Close map layers">×</button></div>
    ${[['forecast', 'Forecast areas', 'HOCO thunderstorm risk'], ['radar', 'Rain radar', 'Observed rain through the period'], ['strikes', 'Lightning strikes', 'Newest in gold']].map(([k, l, d]) =>
      `<label class="item layer"><span><b>${l}</b><small>${d}</small></span><input type="checkbox" class="switch" data-layer="${k}" ${O[k] ? 'checked' : ''}></label>`).join('')}
    ${satRow()}
    <div class="ly-sliders">
      <label><span>Forecast opacity</span><input type="range" id="lyOp" aria-label="Forecast opacity" min="0.4" max="1.4" step="0.05" value="${op}" style="--pct:${(op - 0.4) * 100}%"><output id="lyOpOut">${Math.round(op * 70)}%</output></label>
      <label><span>Radar strength</span><input type="range" id="lyROp" aria-label="Radar strength" min="0.3" max="1" step="0.05" value="${rop}" style="--pct:${(rop - 0.3) / 0.7 * 100}%"><output id="lyROut">${Math.round(rop * 100)}%</output></label>
    </div>
    ${X.S.nowcast ? `<label class="item layer"><span><b>Severe flags</b><small>Storms that may bring hail, flooding or gusts</small></span><input type="checkbox" class="switch" id="lyNowSev" ${X.nowcast.get('severe') ? 'checked' : ''}></label>
    <label class="item layer"><span><b>Satellite flashes</b><small>Lightning seen from space, last 15 minutes. © EUMETSAT</small></span><input type="checkbox" class="switch" id="lyNowFlash" ${X.nowcast.get('flash') ? 'checked' : ''}></label>` : `<label class="item layer"><span><b>Model spread</b><small id="lySpreadNote"></small></span><input type="checkbox" class="switch" id="lySpread" aria-describedby="lySpreadNote"></label>
    <label class="item layer"><span><b>Severe threat (ESTOFEX)</b><small id="lySevNote"></small></span><input type="checkbox" class="switch" id="lySeverity" aria-describedby="lySevNote"></label>`}
    <div class="item layer" style="cursor:default"><span><b>Soundings</b><small>Right-click anywhere on the map (long-press on a phone) for the sounding at that spot</small></span></div>
    <label class="item layer"><span><b>Map outlines</b><small>Coasts and borders on top of the colours</small></span><input type="checkbox" class="switch" id="lyOutlines" ${X.outlines() ? 'checked' : ''}></label>
    <label class="item layer"><span><b>Forecast as outlines only</b><small>Handy with radar on</small></span><input type="checkbox" class="switch" id="lyHocoLines" ${O.outlines ? 'checked' : ''}></label>
    <label class="item layer"><span><b>3D globe</b><small>The map curves like the Earth. Tilt and turn it with a right-click drag, or two fingers on a phone</small></span><input type="checkbox" class="switch" id="lyGlobe" ${X.setting?.('globe') ? 'checked' : ''}></label>
    <div class="ly-sliders" id="lyTiltRow" ${X.setting?.('globe') ? '' : 'hidden'}><label><span>Tilt</span><input type="range" id="lyTilt" aria-label="Map tilt" min="0" max="65" step="1" value="${Math.round(X.map.getPitch())}" style="--pct:${X.map.getPitch() / 65 * 100}%"><output id="lyTiltOut">${Math.round(X.map.getPitch())}°</output></label></div>
    <span class="kicker" style="padding:10px 6px 6px;display:block">Map style</span>
    <div class="stylegrid">${STYLES.map(([k, l, d]) => `<button class="stylebtn" data-style="${k}" aria-pressed="${cur === k}" title="${d}"><i>${styleThumb(k)}</i><span>${l}</span></button>`).join('')}</div>`;
  pop.querySelectorAll('[data-layer]').forEach(i => i.onchange = () => setLayer(i.dataset.layer, i.checked));
  for (const [id, k] of [['lyNowSev', 'severe'], ['lyNowFlash', 'flash']]) if ($(id)) $(id).onchange = (e) => { X.nowcast.set(k, e.target.checked); if (k === 'flash') renderObsKeys(); };
  wireSat();
  if ($('lySpread')) $('lySpread').onchange = (e) => X.setSpread(e.target.checked);
  if ($('lySeverity')) $('lySeverity').onchange = (e) => X.setSeverity?.(e.target.checked);
  syncForecastLayers();
  $('lyOutlines').onchange = (e) => X.setOutlines(e.target.checked);
  $('lyGlobe').onchange = (e) => { X.setSetting?.('globe', e.target.checked); $('lyTiltRow').hidden = !e.target.checked; tiltOut(); };
  const tiltOut = () => { const e = $('lyTilt'), v = Math.round(X.map.getPitch()); if (!e) return; e.value = v; e.style.setProperty('--pct', v / 65 * 100 + '%'); $('lyTiltOut').textContent = v + '°'; };
  $('lyTilt').oninput = (e) => { const v = +e.target.value; X.map.jumpTo({ pitch: v }); e.target.style.setProperty('--pct', v / 65 * 100 + '%'); $('lyTiltOut').textContent = v + '°'; };
  $('lyHocoLines').onchange = (e) => setOutlines(e.target.checked);
  pop.querySelectorAll('[data-style]').forEach(b => b.onclick = () => { X.setMapStyle(b.dataset.style); pop.querySelectorAll('[data-style]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  pop.querySelector('[data-close]').onclick = () => { pop.classList.add('hidden'); $('layersBtn').setAttribute('aria-expanded', 'false'); $('layersBtn').focus(); };
  $('lyOp').oninput = (e) => { const v = +e.target.value; e.target.style.setProperty('--pct', (v - 0.4) * 100 + '%'); $('lyOpOut').textContent = Math.round(v * 70) + '%'; X.setSetting?.('opacity', v); };
  $('lyROp').oninput = (e) => { const v = +e.target.value; e.target.style.setProperty('--pct', (v - 0.3) / 0.7 * 100 + '%'); $('lyROut').textContent = Math.round(v * 100) + '%'; X.setSetting?.('radarOpacity', v); };
}
export function setLayer(k, on, opts = {}) {
  O[k] = on;
  const map = X.map;
  if (k === 'forecast') { syncForecastLayers(); return; }
  if (k === 'radar' && !on) removeRadar();
  if (k === 'strikes' && !on) removeStrikes();
  if (k === 'strikes' && on) O.strikeData = null;
  if (!opts.temp && !O.archive) { try { localStorage.setItem('hocoLayers', JSON.stringify({ radar: O.radar, strikes: O.strikes })); } catch (e) { } }
  syncObs();
}
export function archiveMode(on) {
  O.archive = on;
  if (on) { O.before = { strikes: O.strikes }; if (!O.strikes) setLayer('strikes', true, { temp: true }); }
  else if (O.before) { if (!O.before.strikes && O.strikes) setLayer('strikes', false, { temp: true }); O.before = null; }
}

// ------------------------------------------------------------------ export: Pivotal-style chart or KML (export.js)
export function openExport(opts) {
  if (!opts?.run && X.S.nowcast && X.nowcast?.exportRun) {
    const ncRun = X.nowcast.exportRun();
    if (ncRun) return Exp?.openExport({ ...opts, run: ncRun });
  }
  return Exp?.openExport(opts);
}

// ------------------------------------------------------------------ places: search, saved places, place card, alerts
let placeMarker = null, place = null;
const loadPlaces = () => { try { return JSON.parse(localStorage.getItem('hocoPlaces') || 'null') || []; } catch (e) { return []; } };
const savePlaces = (list) => { try { localStorage.setItem('hocoPlaces', JSON.stringify(list)); } catch (e) { } syncPush(); };
// ---- push alerts: phone/browser notifications even when HOCO is closed (Firebase Cloud Messaging) ----
// Web Push certificate (public key) from Firebase console > Project settings > Cloud Messaging.
const PUSH_VAPID_KEY = 'BFQ_VEdknYKsVfmxd_eFvka9BLgWDAP1n8irnPPzjDH5k4m8-Vew1_fcaZD8lRYAcHANTttAZ4iHltPeJacarp0';
const pushOn = () => { try { return !!localStorage.getItem('hocoPushToken'); } catch (e) { return false; } };
const pushSupported = () => !!PUSH_VAPID_KEY && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !!window.__hocoApp;
async function pushCall(data) {
  const f = await import('https://www.gstatic.com/firebasejs/10.8.0/firebase-functions.js');
  return f.httpsCallable(f.getFunctions(window.__hocoApp, 'us-central1'), 'registerPush')(data);
}
async function pushToken() {
  const m = await import('https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging.js');
  if (!(await m.isSupported())) throw Error('unsupported');
  const reg = await navigator.serviceWorker.register('sw.js');
  return m.getToken(m.getMessaging(window.__hocoApp), { vapidKey: PUSH_VAPID_KEY, serviceWorkerRegistration: reg });
}
let pushTimer = null;
function syncPush() {
  if (!pushOn() || !pushSupported()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    try {
      const token = localStorage.getItem('hocoPushToken');
      const places = loadPlaces().filter(p => p.alertAt).map(({ name, lon, lat, alertAt }) => ({ name, lon, lat, alertAt }));
      await pushCall({ token, places, product: X.S.product === 'ai' ? 'ai' : 'automated' });
    } catch (e) { /* try again next change */ }
  }, 600);
}
async function setPush(on) {
  if (!on) {
    const token = (() => { try { return localStorage.getItem('hocoPushToken'); } catch (e) { return null; } })();
    try { localStorage.removeItem('hocoPushToken'); } catch (e) { }
    if (token) { try { await pushCall({ token, remove: true }); } catch (e) { } }
    return true;
  }
  if (await Notification.requestPermission() !== 'granted') { X.toast('Notifications are blocked for this site in your browser settings'); return false; }
  try {
    const token = await pushToken();
    if (!token) throw Error('no token');
    localStorage.setItem('hocoPushToken', token);
    syncPush();
    return true;
  } catch (e) { X.toast(isIos() ? 'On iPhone, add HOCO to your home screen first, then turn this on there' : 'Push alerts are not available in this browser'); return false; }
}
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const samePlace = (a, b) => a && b && Math.abs(a.lon - b.lon) < 0.01 && Math.abs(a.lat - b.lat) < 0.01;
async function dayRisk(p) {   // chance at a place for Day 0, 1, 2 (latest run of each)
  const type = X.S.product === 'ai' ? 'ai' : 'automated';
  return Promise.all([0, 1, 2].map(async d => { const r = X.runsFor(d, type).at(-1); if (!r) return null; try { return X.riskAtGeo(await X.fetchGeo(r), p.lon, p.lat); } catch (e) { return null; } }));
}
const pctTxt = (r) => r == null ? '–' : r < 5 ? '<5%' : Math.round(r) + '%';
// When in the day: the chance at a place for each Hourcast window of the latest run (today, else tomorrow)
async function placeTiming(p) {
  if (!X.hourcastWindows) return null;
  for (const d of [0, 1]) {
    const run = X.runsFor(d, 'automated').at(-1);
    if (!run?.stormHour) continue;
    let wins; try { wins = await X.hourcastWindows(run); } catch (e) { continue; }
    const now = Date.now();
    wins = (wins || []).filter(w => w.validTo?.toMillis?.() > now);
    if (!wins.length) continue;
    const rows = await Promise.all(wins.slice(0, 24).map(async w => {
      try { return { w, r: X.riskAtGeo(await X.fetchGeo(w), p.lon, p.lat) }; } catch (e) { return { w, r: null }; }
    }));
    return { day: d, rows };
  }
  return null;
}
function timingHtml(tm) {
  if (!tm) return '';
  const known = tm.rows.filter(x => x.r != null);
  if (!known.length) return '';
  const peak = known.reduce((a, b) => (b.r > a.r ? b : a));
  const max = Math.max(10, peak.r);
  const when = tm.day === 0 ? 'Today' : 'Tomorrow';
  const head = peak.r < 5 ? `${when}: no storm window stands out` : `${when}: most likely <b>${esc(peak.w.windowLabel)}</b> (${pctTxt(peak.r)})`;
  return `<div class="pl-time" role="img" aria-label="${esc(head.replace(/<[^>]+>/g, ''))}"><small>${head}</small>
    <div class="pl-bars">${tm.rows.map(x => { const bb = x.r != null ? X.bandFor(x.r) : null;
      return `<i title="${esc(x.w.windowLabel)}: ${pctTxt(x.r)}" style="height:${x.r == null ? 4 : Math.max(4, x.r / max * 100)}%;background:${bb ? bb.fill : 'var(--track)'}"></i>`; }).join('')}</div>
    <div class="pl-axis"><span>${esc(tm.rows[0].w.windowLabel.split(/[–-]/)[0].trim())}</span><span>${esc(tm.rows.at(-1).w.windowLabel.split(/[–-]/).pop().trim())}</span></div></div>`;
}
async function search(q) {
  const list = $('searchList');
  const locRow = `<button class="item" id="useLoc"><span class="locico">◎</span><span><b>Use my location</b></span></button>`;
  if (!q.trim()) { list.innerHTML = locRow + savedRows(); wireSearch([]); return; }
  try {
    const r = await fetch(`https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json?access_token=${mapboxgl.accessToken}&country=gb,ie,fr,be,nl,de,pl,lt,lv,ee&types=place,locality,postcode,district,region,neighborhood&limit=6&language=en`);
    const d = await r.json(), feats = d.features || [];
    list.innerHTML = locRow + (feats.map((f, i) => `<button class="item" data-i="${i}"><span><b>${esc(f.text)}</b><small class="muted" style="display:block;font-weight:500">${esc(f.place_name.replace(f.text + ', ', ''))}</small></span><em class="srisk" data-sr="${i}"></em></button>`).join('') || '<div class="muted" style="padding:10px">No places found</div>');
    wireSearch(feats);
    if (X.S.nowcast && X.S.geo) {
      feats.forEach((f, i) => { const el = list.querySelector(`[data-sr="${i}"]`); if (el) { const rr = X.riskAtGeo(X.S.geo, f.center[0], f.center[1]); el.textContent = `${pctTxt(rr)} nowcast`; } });
    } else {
      const day0 = X.S.timing ? O.run : X.S.byDay[0].at(-1);
      if (day0) { const g = await X.fetchGeo(day0); feats.forEach((f, i) => { const el = list.querySelector(`[data-sr="${i}"]`); if (el) { const rr = X.riskAtGeo(g, f.center[0], f.center[1]); el.textContent = `${pctTxt(rr)} ${X.S.timing ? 'this window' : X.S.archive ? '' : 'today'}`; } }); }
    }
  } catch (e) { list.innerHTML = locRow + '<div class="muted" style="padding:10px">Search is unavailable right now</div>'; wireSearch([]); }
}
function savedRows() { const s = loadPlaces(); return s.length ? `<span class="kicker" style="padding:8px 12px 4px;display:block">Saved places</span>` + s.map((p, i) => `<button class="item" data-saved="${i}"><span><b>${esc(p.name)}</b>${p.alertAt ? `<small class="muted" style="display:block;font-weight:500">Alert at ${p.alertAt}%+</small>` : ''}</span></button>`).join('') : ''; }
function wireSearch(feats) {
  const list = $('searchList');
  list.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { const f = feats[+b.dataset.i]; pickPlace({ name: f.text, lon: f.center[0], lat: f.center[1] }); });
  list.querySelectorAll('[data-saved]').forEach(b => b.onclick = () => pickPlace(loadPlaces()[+b.dataset.saved]));
  $('useLoc') && ($('useLoc').onclick = () => { if (!navigator.geolocation) return X.toast('Location is not available on this device');
    $('useLoc').querySelector('b').textContent = 'Finding you…';
    navigator.geolocation.getCurrentPosition(async (pos) => { const lon = pos.coords.longitude, lat = pos.coords.latitude; let name = 'My location';
      try { const r = await fetch(`https://api.mapbox.com/geocoding/v5/mapbox.places/${lon},${lat}.json?access_token=${mapboxgl.accessToken}&types=place,locality,neighborhood&limit=1`); const d = await r.json(); if (d.features?.[0]) name = d.features[0].text; } catch (e) { }
      pickPlace({ name, lon, lat }); }, () => { X.toast('Could not find your location'); $('useLoc').querySelector('b').textContent = 'Use my location'; }); });
}
function setPlace(p, fly = true) {
  place = p;
  if (!p) { placeMarker?.remove(); placeMarker = null; renderPlace(); try { localStorage.removeItem('hocoPlace'); } catch (e) { } return; }
  try { localStorage.setItem('hocoPlace', JSON.stringify(p)); } catch (e) { }
  if (!placeMarker) { const el = document.createElement('div'); el.className = 'pin'; placeMarker = new mapboxgl.Marker({ element: el, anchor: 'bottom' }); }
  placeMarker.setLngLat([p.lon, p.lat]).addTo(X.map);
  if (fly) X.map.flyTo({ center: [p.lon, p.lat], zoom: Math.max(X.map.getZoom(), 7), padding: innerWidth <= 640 ? { bottom: 130, top: 110 } : { bottom: 100 } });
  renderPlace();
}
let placeTok = 0;
async function renderPlace() {
  const els = document.querySelectorAll('[data-place]'), tok = ++placeTok;
  if (!place) { els.forEach(el => el.classList.add('hidden')); X.measureDock(); return; }
  const saved = loadPlaces().find(x => samePlace(x, place));
  const html = (days, tm = null) => `<div class="pl-top"><span class="pin-s" aria-hidden="true"></span><b class="pl-name">${esc(place.name)}</b>
      <button class="btn icon sm" data-pl-save aria-label="${saved ? 'Remove from saved places' : 'Save place'}" title="${saved ? 'Saved' : 'Save place'}">${saved ? '★' : '☆'}</button>
      <button class="btn icon sm${saved?.alertAt ? ' on' : ''}" data-pl-alert aria-label="Storm alert" title="${saved?.alertAt ? `Alert at ${saved.alertAt}%+` : 'Set an alert'}">🔔</button>
      <button class="btn icon sm" data-pl-x aria-label="Close place">✕</button></div>
    <div class="pl-days">${X.S.nowcast ? `<div><small>${esc(X.nowcast?.durPhrase?.() || 'Nowcast')}</small><b>${pctTxt(X.S.geo ? X.riskAtGeo(X.S.geo, place.lon, place.lat) : null)}</b></div>` : X.S.timing ? `<div><small>${esc(O.run?.windowLabel || 'Selected window')}</small><b>${pctTxt(O.run ? X.riskAtGeo(X.S.geo, place.lon, place.lat) : null)}</b></div>` : [0, 1, 2].map(d => { const dt = X.addDays(X.baseDay(), d), r = days?.[d], bb = r != null ? X.bandFor(r) : null;
      return `<div><small>${d === 0 ? 'Today' : X.dayName(dt)}</small><b><i style="background:${bb ? bb.fill : 'var(--track)'}"></i>${days ? pctTxt(r) : '…'}</b></div>`; }).join('')}</div>${timingHtml(tm)}`;
  const wire = () => els.forEach(el => { el.classList.remove('hidden');
    el.querySelector('[data-pl-x]').onclick = () => setPlace(null);
    el.querySelector('[data-pl-save]').onclick = () => { const s = loadPlaces(); const i = s.findIndex(x => samePlace(x, place)); if (i >= 0) s.splice(i, 1); else s.push({ ...place, alertAt: null }); savePlaces(s); renderPlace(); X.toast(i >= 0 ? 'Removed from saved places' : 'Place saved'); };
    el.querySelector('[data-pl-alert]').onclick = () => openAlerts(place); });
  els.forEach(el => el.innerHTML = html(null)); wire(); X.measureDock();
  if (X.S.timing || X.S.nowcast) return;
  const days = await dayRisk(place); if (tok !== placeTok) return;
  els.forEach(el => el.innerHTML = html(days)); wire(); X.measureDock();
  const tm = await placeTiming(place); if (tok !== placeTok || !tm) return;
  els.forEach(el => el.innerHTML = html(days, tm)); wire(); X.measureDock();
}
let addingAlert = false;
function pickPlace(p) { $('searchPop').classList.add('hidden'); setPlace(p); X.openSummary?.(); if (addingAlert) { addingAlert = false; openAlerts(p); } }
export function openAlerts(focus) {
  let list = loadPlaces();
  if (focus && !list.some(x => samePlace(x, focus))) { list.push({ ...focus, alertAt: 30 }); savePlaces(list); }
  let sel = focus ? list.findIndex(x => samePlace(x, focus)) : 0;
  const d = $('cookieDlg');
  const draw = () => {
    list = loadPlaces(); const cur = list[sel];
    d.innerHTML = `<section class="dialog" role="dialog" aria-modal="true" aria-label="Storm alerts"><div class="rowbetween"><h2>Storm alerts</h2><button class="btn icon" data-x aria-label="Close">✕</button></div>
      <p class="lead">Get a notification when the chance of lightning at a saved place goes above your level.</p>
      <div class="alist">${list.length ? list.map((p, i) => `<button class="arow" data-sel="${i}" aria-pressed="${i === sel}"><span><b>${esc(p.name)}</b><small>${p.alertAt ? `alert at ${p.alertAt}%+` : 'no alert'}</small></span><span class="btn icon sm" data-del="${i}" role="button" aria-label="Remove ${esc(p.name)}">✕</span></button>`).join('') : '<p class="muted">No saved places yet.</p>'}</div>
      ${cur ? `<div class="setgrp"><span class="kicker">Alert level for ${esc(cur.name)}</span><div class="chips">${[null, 20, 30, 50, 70].map(v => `<button class="chipbtn" data-lvl="${v}" aria-pressed="${cur.alertAt === v}">${v ? v + '%+' : 'Off'}</button>`).join('')}</div></div>` : ''}
      <div class="chips" style="justify-content:space-between"><button class="btn" id="alAdd">+ Add a place</button><button class="btn primary" id="alDone">Done</button></div>
      ${pushSupported() ? `<label class="setrow" style="display:flex;gap:10px;align-items:flex-start;cursor:pointer"><input type="checkbox" id="alPush" ${pushOn() ? 'checked' : ''} style="margin-top:3px">
        <span><b>Send alerts to this device even when HOCO is closed</b><small class="muted" style="display:block">Checked after every forecast run, at most one alert per place per day.${isIos() ? ' On iPhone, add HOCO to your home screen first.' : ''}</small></span></label>` : ''}
      <small class="muted">${pushOn() ? 'Push alerts are on for this device.' : 'Without push, alerts are checked whenever a new run arrives while HOCO is open.'}</small></section>`;
    d.classList.remove('hidden');
    d.querySelector('[data-x]').onclick = () => { d.classList.add('hidden'); renderPlace(); };
    d.querySelectorAll('[data-sel]').forEach(b => b.onclick = (e) => { if (e.target.closest('[data-del]')) return; sel = +b.dataset.sel; draw(); });
    d.querySelectorAll('[data-del]').forEach(b => b.onclick = (e) => { e.stopPropagation(); const s = loadPlaces(); s.splice(+b.dataset.del, 1); savePlaces(s); sel = 0; draw(); renderPlace(); });
    d.querySelectorAll('[data-lvl]').forEach(b => b.onclick = async () => { const s = loadPlaces(); s[sel].alertAt = b.dataset.lvl === 'null' ? null : +b.dataset.lvl; savePlaces(s);
      if (s[sel].alertAt && 'Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch (e) { } }
      draw(); renderPlace(); });
    $('alAdd').onclick = (e) => { e.stopPropagation(); d.classList.add('hidden'); $('searchBtn').click(); addingAlert = true; X.toast('Search for a town or postcode to add it'); };
    $('alDone').onclick = () => { d.classList.add('hidden'); renderPlace(); };
    if ($('alPush')) $('alPush').onchange = async (e) => {
      const want = e.target.checked; e.target.disabled = true;
      const ok = await setPush(want);
      if (!ok) e.target.checked = !want;
      else X.toast(want ? 'Push alerts on for this device' : 'Push alerts off');
      draw();
    };
  };
  draw();
}
export async function checkAlerts(latest) {
  const places = loadPlaces().filter(p => p.alertAt); if (!places.length) return;
  let done; try { done = JSON.parse(localStorage.getItem('hocoAlerted') || '[]'); } catch (e) { done = []; }
  for (const [day, run] of latest.entries()) {
    if (!run) continue;
    let g; try { g = await X.fetchGeo(run); } catch (e) { continue; }
    for (const p of places) {
      const key = `${run.id}|${p.lon.toFixed(2)},${p.lat.toFixed(2)}`; if (done.includes(key)) continue; done.push(key);
      const r = X.riskAtGeo(g, p.lon, p.lat); if (r < p.alertAt) continue;
      const when = day === 0 ? 'today' : day === 1 ? 'tomorrow' : X.dayName(X.startOf(run)), msg = `${Math.round(r)}% chance of lightning near ${p.name} ${when}`;
      X.toast(`⚡ ${msg}`);
      if ('Notification' in window && Notification.permission === 'granted') { try { const n = new Notification('HOCO storm alert', { body: msg, icon: 'icons/icon-192.png', tag: key }); n.onclick = () => { focus(); X.goDay(day); }; } catch (e) { } }
    }
  }
  try { localStorage.setItem('hocoAlerted', JSON.stringify(done.slice(-200))); } catch (e) { }
}

// ------------------------------------------------------------------ change since the previous run: line, plain-English summary, change map
const keyOf = (c) => `${(+c[0]).toFixed(3)},${(+c[1]).toFixed(3)}`;
function pointMap(g) { const m = new Map(); for (const f of g.features) if (f.geometry?.type === 'Point') m.set(keyOf(f.geometry.coordinates), [f.geometry.coordinates, X.riskOf(f.properties)]); return m; }
function diffOf(geo, pg, includeQuiet) {
  const a = pointMap(geo), b = pointMap(pg);
  if (includeQuiet) for (const [k, [c]] of b) { if (!a.has(k)) a.set(k, [c, 0]); }
  else if (!a.size || !b.size) return null;
  let up = null, down = null; const feats = [];
  for (const [k, [c, r]] of a) { const o = b.get(k); const d = r - (o ? o[1] : 0); if (Math.abs(d) >= 5) feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: { d } });
    if (!up || d > up.d) up = { d, c }; if (!down || d < down.d) down = { d, c }; }
  return { feats, up, down };
}
function likelihood(p) { return p >= 50 ? 'likely' : p >= 30 ? 'possible' : p >= 15 ? 'a few could form' : p >= 5 ? 'a small chance' : 'unlikely'; }
function plainText(geo, diff, prev, peakChange) {
  const pts = []; for (const f of geo.features) if (f.geometry?.type === 'Point') pts.push([f.geometry.coordinates, X.riskOf(f.properties)]);
  const pk = X.peakOf(geo), region = O.run?.region || X.S.region;
  if (pk.risk < 5) return `Thunderstorms are unlikely anywhere in ${region} during this ${O.run?.type === "timing" ? "window" : "forecast"}.`;
  const p1 = X.nearestPlace(pk.lat, pk.lon), dist = (c) => Math.hypot((c[0] - pk.lon) * Math.cos(pk.lat * Math.PI / 180), c[1] - pk.lat) * 111;
  let second = null; for (const [c, r] of pts) if (dist(c) > 160 && r >= Math.max(10, pk.risk * 0.35) && (!second || r > second[1])) second = [c, r];
  let s;
  if (pk.risk >= 50) s = `Thunderstorms are likely, most likely near ${p1}.`;
  else if (pk.risk >= 30) s = `Thunderstorms are possible, most likely near ${p1}.`;
  else if (pk.risk >= 15) s = `A few thunderstorms could form, most likely near ${p1}.`;
  else s = `There is only a small chance of a thunderstorm, highest near ${p1}.`;
  if (second) { const p2 = X.nearestPlace(second[0][1], second[0][0]); if (p2 !== p1) s += second[1] >= pk.risk - 8 ? ` ${p2} has a similar chance.` : ` ${p2} has a smaller chance.`; }
  if (prev && peakChange != null) {
    const t = X.hhmm(X.created(prev)), a = Math.abs(peakChange);
    const where = diff && (peakChange > 0 ? diff.up : diff.down) && Math.abs((peakChange > 0 ? diff.up : diff.down).d) >= 5 ? `, mostly near ${X.nearestPlace((peakChange > 0 ? diff.up : diff.down).c[1], (peakChange > 0 ? diff.up : diff.down).c[0])}` : '';
    const reference = prev.changeLabel ? `compared with ${prev.changeLabel}` : `since the ${t} run`;
    s += a < 3 ? ` The peak chance is similar ${reference}.` : ` The risk is ${peakChange > 0 ? 'up' : 'down'} ${a >= 10 ? 'sharply' : 'a little'} ${reference}${where}.`;
  }
  return s;
}
function stats(g) { let peak = 0, n20 = 0, any = false;
  for (const f of g.features) { if (f.geometry?.type !== 'Point') continue; any = true; const r = X.riskOf(f.properties); if (r > peak) peak = r; if (r >= 20) n20++; }
  if (!any) peak = X.peakOf(g).risk; return { peak, n20, any }; }
let changeTok = 0, lastDiff = null, diffOn = false;
function showDiff(on) {
  const map = X.map; diffOn = on && !!lastDiff;
  if (map.getLayer('hoco-diff')) map.removeLayer('hoco-diff'); if (map.getSource('hoco-diff')) map.removeSource('hoco-diff');
  if (diffOn) {
    map.addSource('hoco-diff', { type: 'geojson', data: { type: 'FeatureCollection', features: lastDiff.feats } });
    map.addLayer({ id: 'hoco-diff', type: 'circle', source: 'hoco-diff', paint: {
      'circle-color': ['interpolate', ['linear'], ['get', 'd'], -40, '#1d4ed8', -5, '#93c5fd', 5, '#fca5a5', 40, '#b91c1c'],
      'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 4, 3, 6, 9, 8, 30], 'circle-blur': 0.5, 'circle-opacity': 0.75 } }, labelLayer());
    ['hoco-fill'].forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', 'none'));
  }
  syncForecastLayers();
  renderChangeBox();
}
let changeState = null;
function renderChangeBox() {
  const els = document.querySelectorAll('[data-changed]'), c = changeState;
  if (!c) { els.forEach(e => { e.innerHTML = ''; e.classList.add('hidden'); }); return; }
  const relation = c.reference ? `vs ${esc(c.reference)}` : `since the ${c.t} run`;
  const d = lastDiff, nm = (x) => X.nearestPlace(x.c[1], x.c[0]);
  els.forEach(e => { e.classList.remove('hidden');
    e.innerHTML = `<div class="ch-line"><span class="ch-main"><span class="arr ${c.dp > 0 ? 'up' : c.dp < 0 ? 'down' : ''}">${c.dp > 0 ? '▲' : c.dp < 0 ? '▼' : '•'}</span><span>${c.dp === 0 ? 'Peak unchanged' : `Peak ${c.dp > 0 ? '+' : '−'}${Math.abs(c.dp)}`} ${relation}</span></span>
      ${d ? `<button class="linkbtn" data-diff>${diffOn ? 'Hide map' : 'Show on map'}</button>` : ''}</div>
      ${diffOn && d ? `<div class="ch-map"><span class="kicker">Changes ${relation}</span><div class="ch-key"><span><i style="background:#c53030"></i>Risk up</span><span><i style="background:#2b59d9"></i>Risk down</span></div>
        ${!d.feats.length ? '<small>No changes of 5 percentage points or more.</small>' : ''}
        ${d.up && d.up.d >= 5 ? `<small>Biggest rise: ${nm(d.up)}, +${Math.round(d.up.d)} points</small>` : ''}${d.down && d.down.d <= -5 ? `<small>Biggest drop: ${nm(d.down)}, −${Math.round(-d.down.d)} points</small>` : ''}</div>` : ''}`;
    const b = e.querySelector('[data-diff]'); if (b) b.onclick = () => showDiff(!diffOn); });
  X.measureDock();
}
async function renderChange(run, geo, prev) {
  const tok = ++changeTok, plains = document.querySelectorAll('[data-plain]');
  const setPlain = (t) => plains.forEach(e => { e.textContent = t; e.classList.toggle('hidden', !t); });
  lastDiff = null; changeState = null; if (diffOn) showDiff(false);
  renderChangeBox(); setPlain(plainText(geo, null, null, null));
  if (!prev || (X.showChanged && !X.showChanged())) return;
  try {
    prev = await prev; if (tok !== changeTok || !prev) return;
    const pg = await X.fetchGeo(prev); if (tok !== changeTok) return;
    const a = stats(geo), b = stats(pg), dp = Math.round(a.peak) - Math.round(b.peak);
    let area = '';
    if (a.any && b.any && (a.n20 || b.n20)) { const d = b.n20 ? Math.round((a.n20 - b.n20) / b.n20 * 100) : 100;
      area = Math.abs(d) < 5 ? 'the 20%+ area is about the same' : `the 20%+ area ${d > 0 ? 'grew' : 'shrank'} ${Math.min(Math.abs(d), 999)}%`; }
    lastDiff = diffOf(geo, pg, run.type === "timing");
    changeState = { dp, reference: prev.changeLabel, t: X.hhmm(X.created(prev)), peak: dp === 0 ? 'peak unchanged' : `peak ${dp > 0 ? 'up' : 'down'} ${Math.abs(dp)} point${Math.abs(dp) === 1 ? '' : 's'}`, area };
    renderChangeBox(); setPlain(plainText(geo, lastDiff, prev, dp));
  } catch (e) { if (tok === changeTok) renderChangeBox(); }
}

// ------------------------------------------------------------------ cookies, offline, shortcuts
function consent() { try { return JSON.parse(localStorage.getItem('hocoConsent') || 'null'); } catch (e) { return null; } }
export function syncCookieBar() {
  const bar = $('cookieBar'); if (!bar) return;
  const welcomeHidden = $('welcome')?.classList.contains('hidden') !== false;
  const coachHidden = $('coach')?.classList.contains('hidden') !== false;
  bar.classList.toggle('hidden', !(!consent() && !X?.embed && welcomeHidden && coachHidden));
}
function saveConsent(v) { try { localStorage.setItem('hocoConsent', JSON.stringify({ ...v, at: new Date().toISOString() })); } catch (e) { } $('cookieBar').classList.add('hidden'); $('cookieDlg').classList.add('hidden'); X.onConsent?.(); try { dispatchEvent(new Event('hoco-consent')); top !== window && top.dispatchEvent(new Event('hoco-consent')); } catch (e) { } }
export function openCookies() {
  const c = consent() || { stats: false, ads: false }, d = $('cookieDlg');
  d.innerHTML = `<section class="dialog" role="dialog" aria-modal="true" aria-label="Cookie choices"><div class="rowbetween"><h2>Cookie choices</h2><button class="btn icon" data-x aria-label="Close">✕</button></div>
    <label class="item layer"><span><b>Essential</b><small>Sign-in, your settings and saved places</small></span><span class="muted" style="font-size:13px;font-weight:600;white-space:nowrap">Always on</span></label>
    <label class="item layer"><span><b>Advertising</b><small>Personalised ads from Google AdSense. Off means you still see ads, just not personalised.</small></span><input type="checkbox" class="switch" id="ckAds" ${c.ads ? 'checked' : ''}></label>
    <label class="item layer"><span><b>Measurement</b><small>Google Analytics counts visits so we know what to improve</small></span><input type="checkbox" class="switch" id="ckStats" ${c.stats ? 'checked' : ''}></label>
    <div class="chips" style="justify-content:flex-end"><a class="btn" href="privacy.html#cookies">Cookie policy</a><button class="btn" id="ckSave">Save choices</button><button class="btn primary" id="ckAll2">Accept all</button></div></section>`;
  d.classList.remove('hidden');
  d.querySelector('[data-x]').onclick = () => d.classList.add('hidden');
  $('ckSave').onclick = () => saveConsent({ stats: $('ckStats').checked, ads: $('ckAds').checked });
  $('ckAll2').onclick = () => saveConsent({ stats: true, ads: true });
}
export function openShortcuts() {
  const d = $('cookieDlg');
  d.innerHTML = `<section class="dialog" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts"><div class="rowbetween"><h2>Keyboard shortcuts</h2><button class="btn icon" data-x aria-label="Close">✕</button></div>
    <div class="keys">${[['← →', 'Previous / next run or step'], ['1 2 3', 'Day 0, 1, 2'], ['T', 'Traditional or AI HOCO'], ['R', 'Radar on or off'], ['S', 'Strikes on or off'], ['Space', 'Play / pause radar or Nowcast'], ['/', 'Search for a place'], ['C', 'Compare maps'], ['H', '4-panel hazard breakdown'], ['E', 'Export'], ['?', 'Show this list'], ['Esc', 'Close panels & popups']]
      .map(([k, l]) => `<div><kbd>${k}</kbd><span>${l}</span></div>`).join('')}</div></section>`;
  d.classList.remove('hidden'); d.querySelector('[data-x]').onclick = () => d.classList.add('hidden');
}

// ------------------------------------------------------------------ init + hooks
// Keep the radar / strikes timeline live. While the newest frame is shown it follows new frames as they
// arrive (every 5 minutes) and reloads the strikes. After a long idle (tab in the background or untouched for
// 10+ minutes) it jumps back to the newest data on return. If someone has just dragged back to look at an
// earlier frame, they are left there and only the slider is extended.
const IDLE_MS = 10 * 60000;
let lastTouch = Date.now(), hiddenAt = null;
function catchUp(reason) {
  if (!(O.radar || O.strikes) || !O.run || O.playing || X.S.archive) return;
  const r = obsRange(O.run);
  if (!r || r.future || O.tNow == null) return;
  const following = O.t >= O.tNow, idle = reason === 'return' || Date.now() - lastTouch >= IDLE_MS;
  if (r.now <= O.tNow && !(idle && O.t < O.tNow)) return;     // nothing new, and nothing to catch up on
  if (following || idle) O.t = null;                            // syncObs puts us on the newest frame
  O.strikeData = null;
  syncObs();
}
function watchLive() {
  setInterval(() => { if (!document.hidden) catchUp('tick'); }, 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    const away = hiddenAt ? Date.now() - hiddenAt : 0; hiddenAt = null;
    catchUp(away >= IDLE_MS ? 'return' : 'tick');
  });
  addEventListener('pageshow', (e) => { if (e.persisted) catchUp('return'); });
  for (const ev of ['pointerdown', 'keydown', 'wheel']) addEventListener(ev, () => { lastTouch = Date.now(); }, { passive: true, capture: true });
}

export function initExtras(ctx) {
  X = ctx;
  // a notice when the radar provider is down, on live maps with radar (the home page has its own, next to its small map)
  if (!document.body.classList.contains('embed') && $('radarDown')) radarHealth = watchRadar($('radarDown'), { box: () => { const r = X.REGIONS?.find(q => q.id === X.S.region); return r && Number.isFinite(r.west) ? [r.west, r.south, r.east, r.north] : null; }, show: () => X.S.nowcast ? !!X.nowcast?.state?.live : O.radar && !X.S.archive });
  Exp = initExport({
    nc: { flow: () => X.nowcast?.flow?.() || null, last: FC_LAST, strikesAt, densities: (...a) => Ens.densities(...a), key: () => Ens.key, lite: () => !!Ens?.lite() },
    X, O, setLayer, paintRadar, newRadarState, renderRadarCanvas, frameOf, RADAR_STEP, OPERATIONAL,
    loadStrikes, strikeFeatures, strikeLayer, STRIKE_CLASSES, riskOutlineLayer,
    getDiffState: () => ({ diffOn, lastDiff }),
    getSeverityGeo: () => X.getSeverityGeo?.() || null,
    severityOn: () => (X.severityOn ? X.severityOn() !== false : true),
    fetchSeverityGeo: (run) => X.fetchSeverityGeo?.(run) || null,
    runMaxSeverity: (run) => X.runMaxSeverity?.(run) || 0,
  });
  window.__hocoRenderExport = (k, opts) => Exp.renderExport(k || 'landscape', opts).then(c => c.toDataURL('image/png'));   // for checking the layout
  window.__hocoExportApi = Exp;
  buildObsBar();
  // which moment the satellite picture shows: the radar slider when it is in use, else the start of the Nowcast, else now (or the end of a past period)
  initSat(X, () => { const now = Date.now(), r = O.run && obsRange(O.run); if ((O.radar || O.strikes) && O.t) return O.t; if (X.S.nowcast && O.run) return X.startOf(O.run)?.getTime() || now; return r && !r.future ? Math.min(now, r.now) : now; });
  try { O.fc = localStorage.getItem('hocoRadarNowcast') !== '0'; } catch (e) { /* private mode */ }
  if (X.embedLayers != null) { O.radar = X.embedLayers.includes('radar'); O.strikes = X.embedLayers.includes('strikes'); }
  else { try { const l = JSON.parse(localStorage.getItem('hocoLayers') || 'null'); if (l) { O.radar = !!l.radar; O.strikes = !!l.strikes; } else if (X.strikesDefault?.()) O.strikes = true; } catch (e) { } }
  $('layersBtn').onclick = (e) => {
    e.stopPropagation(); renderLayersPop(); X.openPop($('layersPop'), $('layersBtn'));
    const p = $('layersPop'), r = $('layersBtn').getBoundingClientRect();
    const topMin = $('ctrlsBox').getBoundingClientRect().top;
    let bottomLimit = innerHeight - 12;
    for (const id of ['dock', 'obsBar']) {
      const el = $(id);
      if (el && !el.classList.contains('hidden') && getComputedStyle(el).display !== 'none') {
        bottomLimit = Math.min(bottomLimit, el.getBoundingClientRect().top - 8);
      }
    }
    const maxH = Math.max(180, bottomLimit - topMin);
    p.style.left = '';
    p.style.bottom = '';
    p.style.maxHeight = maxH + 'px';
    if (innerWidth > 640) {
      p.style.right = (innerWidth - r.left + 8) + 'px';
      const popH = Math.min(p.scrollHeight, maxH);
      p.style.top = Math.max(topMin, Math.min(r.top, bottomLimit - popH)) + 'px';
    } else {
      p.style.right = '56px';
      p.style.top = topMin + 'px';
    }
  };
  document.querySelectorAll('[data-export]').forEach(b => b.onclick = (e) => { e.stopPropagation(); openExport(); });
  $('searchBtn').onclick = (e) => {
    e.stopPropagation(); addingAlert = false;
    document.querySelectorAll('.mapboxgl-popup').forEach(el => { const b = el.querySelector('.mapboxgl-popup-close-button'); if (b) b.click(); else el.remove(); });
    X.openPop($('searchPop'), $('searchBtn'));
    const p = $('searchPop'), r = $('searchBtn').getBoundingClientRect();
    p.style.left = ''; p.style.right = '';
    if (innerWidth <= 640) { p.style.left = '10px'; p.style.right = '10px'; p.style.top = ($('ctrlsBox').getBoundingClientRect().top) + 'px'; }
    else {
      p.style.top = (r.bottom + 8) + 'px';
      p.style.right = Math.max(10, innerWidth - r.right) + 'px';
    }
    $('searchIn').value = ''; search(''); setTimeout(() => $('searchIn').focus(), 30);
  };
  let st = null; $('searchIn').oninput = (e) => { clearTimeout(st); st = setTimeout(() => search(e.target.value), 250); };
  $('searchIn').onkeydown = (e) => { if (e.key === 'Enter') { const b = $('searchList').querySelector('[data-i]'); b && b.click(); } };
  $('obsSlider').oninput = (e) => { stop(); const t = O.t0 + +e.target.value * RADAR_STEP; Snd?.setTime(t, true); if (t > O.tNow) { e.target.value = Math.round((O.tNow - O.t0) / RADAR_STEP); } setTime(Math.min(t, O.tNow)); };
  $('obsPlay').onclick = () => { if (O.playing) return stop(); O.playing = true; Snd?.follow(); $('obsPlay').innerHTML = PAUSE; $('obsPlay').setAttribute('aria-label', 'Pause'); if (O.t >= O.tNow) O.t = loopFrom() - RADAR_STEP; step(); };
  $('obsNow').onclick = () => { stop(); if (O.tNow != null) setTime(O.tNow, true); else { O.strikeData = null; syncObs(); } };
  $('obsMode').onclick = () => { stop(); const toRun = effMode() !== 'run'; O.mode = toRun ? 'run' : 'last24'; O.tempRun = false; try { localStorage.setItem('hocoObsMode', O.mode); } catch (e) {} O.strikeData = null; O.t = null; syncObs(); };
  Split = createSplit({ X, O, pane: (...a) => Ens?.pane(...a), facts: () => Ens?.facts() || null, lite: () => !!Ens?.lite(), kind: (k) => { if (Ens && (k === 'amount') !== Ens.lite()) { if (k === 'amount') Ens.light(); else Ens.exit(); } }, paintRadar, newRadarState, addCanvasRadar, loadStrikes, strikeFeatures, strikeLayer, flowNow, hm, onExit: () => { MAIN_RADAR.key = ''; O.strikeData = null; if (!O.fc) O.t = null; syncObs(); } });
  X.syncForecast = syncForecastLayers; Ens = createEnsemble({ X, O, renderRadarCanvas, rawTiles, strikesOf: realOf, seek: (ms) => { stop(); setTime(ms); }, changed: () => { Bar?.sync(); return Split?.amount(); }, mainFlow, hm, redraw: () => { MAIN_RADAR.key = ''; drawStrikes(); drawSim(); renderObsKeys(); drawRadar(); renderObsHead(); }, onExit: () => { MAIN_RADAR.key = ''; O.strikeData = null; if (!O.fc) O.t = null; syncObs(); } });
  $('obsEns').onclick = () => { const was = O.t; stop(); if (Ens.active()) return Ens.exit(); if (!X.nowcast?.flow?.()) return X.toast?.('The ensemble opens once the Nowcast has loaded.'); if (Split.active()) Split.exit(); Ens.enter(); O.strikes = true; O.strikeData = null; MAIN_RADAR.key = ''; syncObs(); setTime(O.fcBase && was - O.fcBase >= 5 * 60000 && was <= O.t1 ? was : O.fcBase + 60 * 60000); };   // an hour ahead: at the start all versions are the same
  $('obsSplit').onclick = () => { stop(); if (Ens.active()) Ens.exit(); if (Split.active()) return Split.exit(); O.real = false; if (!X.nowcast?.flow?.()) return X.toast?.('Split view appears once the Nowcast has loaded.'); Split.enter(); O.strikes = true; O.strikeData = null; MAIN_RADAR.key = ''; syncObs(); };
  $('splitMode').onchange = (e) => Split.set(e.target.value);
  Bar = createBar({ X: Object.assign(X, { setLayer }), O, ens: () => Ens, split: () => Split, stop });
  $('obsFc').onclick = () => { if (Ens.active()) return Ens.exit(); if (Split.active()) return Split.exit(); stop(); O.fc = !O.fc; try { localStorage.setItem('hocoRadarNowcast', O.fc ? '1' : '0'); } catch (e) {} O.strikeData = null; if (!O.fc) O.t = null; MAIN_RADAR.key = ''; if (O.fc && !X.nowcast?.flow?.()) X.toast?.('The Radar Nowcast appears once the Nowcast has loaded.'); syncObs(); };
  $('obsClose').onclick = () => { setLayer('radar', false); setLayer('strikes', false); };
  watchLive();
  X.map.on('moveend', () => { if (O.radar) drawRadar(); });
  X.map.on('click', 'strikes', strikeClick);
  X.map.on('mouseenter', 'strikes', () => { X.map.getCanvas().style.cursor = 'pointer'; });
  X.map.on('mouseleave', 'strikes', () => { X.map.getCanvas().style.cursor = ''; });
  // cookie banner on first visit (wait until welcome / tutorial overlays are dismissed)
  syncCookieBar();
  $('ckAll').onclick = () => saveConsent({ stats: true, ads: true });
  $('ckReject').onclick = () => saveConsent({ stats: false, ads: false });
  $('ckManage').onclick = openCookies;
  $('cookieDlg').onclick = (e) => { if (e.target.id === 'cookieDlg') $('cookieDlg').classList.add('hidden'); };
  // offline
  const net = () => { const off = !navigator.onLine; $('offline').classList.toggle('hidden', !off);
    if (off) { const r = X.S.current; $('offlineText').textContent = `You're offline · showing the last run${r && X.created(r) ? ` from ${X.hhmm(X.created(r))}` : ''}`; } };
  addEventListener('online', () => { net(); X.toast('Back online'); }); addEventListener('offline', net); net();
  $('offlineRetry').onclick = () => { if (navigator.onLine) location.reload(); else X.toast('Still offline. Check your connection.'); };
  addEventListener('keydown', (e) => {
    if (e.target.closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'r') setLayer('radar', !O.radar); else if (k === 's' || k === 'l') setLayer('strikes', !O.strikes);
    else if (e.key === ' ' && (O.radar || O.strikes)) { e.preventDefault(); $('obsPlay').click(); }
    else if (e.key === ' ' && X.S.nowcast) { e.preventDefault(); X.nowcast?.play?.(); }
    else if (e.key === '/') { e.preventDefault(); $('searchBtn').click(); } else if (k === 'e') openExport();
    else if (e.key === '?') openShortcuts(); else if (e.key === 'Escape') { $('cookieDlg').classList.add('hidden'); document.querySelectorAll('.mapboxgl-popup').forEach(el => { const b = el.querySelector('.mapboxgl-popup-close-button'); if (b) b.click(); else el.remove(); }); stop(); }
  });
  try { const p = JSON.parse(localStorage.getItem('hocoPlace') || 'null'); if (p) place = p; } catch (e) { }
  if (!X.embed) soundings().catch(() => {});   // right-click / long-press soundings
  try { localStorage.removeItem('hocoSoundings'); } catch (e) { }
}
// a run is on the map (live view or a chosen run)
export function onShown(run, geo, prev) {
  // picking another day or an older run shows that run's own period until you go back to the latest Day 0
  O.tempRun = !!run && X.S.day !== 0 || (X.S.byDay?.[0]?.length && run && X.S.byDay[0].at(-1)?.id !== run.id && X.S.day === 0);
  if (O.hocoId !== undefined) O.hocoId = null;
  ++hocoTok;
  O.run = run; Snd?.setRun(run);
  if (place && !placeMarker) setPlace(place, false); else renderPlace();
  renderChange(run, geo, prev);
  O.strikeData = null; syncObs();
}
// Manual HOCO outlook on the map: radar and strikes for its period, without the place / change texts
// (those are written for modelled percentages).
export function obsActive() { return !!(O.radar || O.strikes); }
export function obsRadarOn() { return !!O.radar; }
export function syncNowcastObs(run, opts = {}) {
  O.tempRun = true; if (O.hocoId !== undefined) O.hocoId = null; ++hocoTok; changeTok++;
  if (lastDiff || changeState || diffOn) {
    lastDiff = null; changeState = null; if (diffOn) showDiff(false); renderChangeBox();
    document.querySelectorAll('[data-plain]').forEach(e => e.classList.add('hidden'));
  }
  O.run = run; Snd?.setRun(run);
  if (!opts.playing) O.strikeData = null;
  return syncObs({ playing: !!opts.playing, keepStrikes: !!opts.playing });
}
export function onShownOutlook(run) {
  O.tempRun = true; if (O.hocoId !== undefined) O.hocoId = null; ++hocoTok; changeTok++;
  lastDiff = null; changeState = null; if (diffOn) showDiff(false); renderChangeBox();
  document.querySelectorAll('[data-plain]').forEach(e => e.classList.add('hidden'));
  O.run = run; Snd?.setRun(run); O.strikeData = null; return syncObs();
}
export function onEmpty() { O.run = null; ++hocoTok; changeTok++; lastDiff = null; changeState = null; if (diffOn) showDiff(false); renderChangeBox(); document.querySelectorAll('[data-plain]').forEach(e => e.classList.add('hidden')); syncObs(); }
// the basemap style was swapped: our layers must be added again
export const onEns = (e) => Ens?.got(e);
export const onProjection = () => { MAIN_RADAR.key = ''; Split?.projection(); if (O.radar) drawRadar(); }, onGeo = () => { Split?.geo(); Ens?.geo(); }, amountAt = (la, lo) => Ens?.amountAt(la, lo) || null,
  onBar = () => Bar?.sync(), onKind = (k) => { if (!Ens || (k === 'amount') === Ens.lite()) return; stop(); if (Ens.active()) Ens.exit(); O.real = false; if (Split?.active() && Split.mode() !== 'real') Split.set('real'); if ((k === 'amount') !== Ens.lite()) { if (k === 'amount') Ens.light(); else Ens.exit(); } if (Split?.active()) Split.sync(); }, onMarks = () => Split?.labels(), onProbe = (...a) => Split?.twin(...a);
export function onStyle() {
  Split?.restyle(); Ens?.style();
  O.frameKey = ''; MAIN_RADAR.key = ''; lineSaved = null;
  if (!O.forecast) setLayer('forecast', false);
  if (O.strikes && (O.strikeData || O.fcBase)) drawStrikes();
  if (O.radar) drawRadar();
  if (O.outlines) setOutlines(true);
  if (diffOn) showDiff(true);
  satSync();
}
