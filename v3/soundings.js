// Soundings layer for the full map: a grid of small temperature / dew point profiles (skew-T style)
// drawn over the map, an hour stepper, and a full sounding with indices for any tile you click.
// Data: Open-Meteo pressure-level forecasts (their automatic model choice), fetched in the browser.
// Kept deliberately free of model names.

import { analyseSounding, liftParcel, windUV } from './sounding-analysis.js?v=3';

const LEVELS = [1000, 925, 850, 700, 500, 300];
const TD_LEVELS = [1000, 925, 850, 700, 500];   // moisture above 500 hPa barely matters
const WIND_LEVELS = [925, 850, 500];
const FULL_LEVELS = [1000, 975, 950, 925, 900, 850, 800, 750, 700, 650, 600, 550, 500, 450, 400, 350, 300, 250, 200];
const P_TOP = 300, P_TOP_FULL = 200;
const SPACINGS = [2, 1.5, 1, 0.75, 0.5, 0.35, 0.25, 0.15];   // degrees latitude; finer as you zoom in
const TILE_PX = 84;              // aim for tiles at least this wide
const MAX_POINTS = 64;          // per view
const CAPE_KEY = [[100, '#eab308'], [500, '#f97316'], [1000, '#dc2626'], [2000, '#a21caf']];

let X = null, map = null, on = false, canvas = null, ctx2 = null, card = null, panel = null;
let run = null, hours = [], hourIdx = 0, err = '', pending = 0;
let selected = null, raf = 0, followObs = false, spacing = 1.5, drawnSpacing = null;
let store = new Map(), storeKey = '';   // "spacing|lat|lon" -> point data for the current hour range
const inflight = new Set(), flagMemo = new Map();

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isoHour = (ms) => new Date(ms).toISOString().slice(0, 13) + ':00';
const fmtTime = (ms) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const dark = () => !!X?.mapIsDark?.();
const capeColor = (c) => { let col = null; for (const [v, k] of CAPE_KEY) if (c >= v) col = k; return col; };
const parcelPath = (p, t, td, top) => liftParcel(p, t, td, top);

// ------------------------------------------------------------------ data
function regionBox() {
  const id = (run || X?.S?.custom || X?.S?.current)?.region || X?.S?.region || 'England';
  return (X?.REGIONS || []).find((r) => r.id === id && Number.isFinite(r.west)) || { id: 'England', west: -10.234, south: 48.788, east: 5.471, north: 56.578 };
}
// a fixed lattice per spacing, so panning reuses points already loaded
function lattice(sp) {
  const r = regionBox(), refLat = (r.south + r.north) / 2;
  return { sp, lonSp: sp / Math.cos((refLat * Math.PI) / 180), r };
}
function chooseSpacing() {
  const c = map.getCenter(), a = map.project([c.lng, c.lat]), b = map.project([c.lng, c.lat + 1]);
  const ppd = Math.abs(a.y - b.y) || 1;
  let sp = SPACINGS[0];
  for (const s of SPACINGS) if (s * ppd >= TILE_PX) sp = s;
  return sp;
}
function viewPoints(sp) {
  const L = lattice(sp), bb = map.getBounds(), r = L.r;
  const pad = sp * 0.5;
  const w = Math.max(bb.getWest() - pad, r.west), e = Math.min(bb.getEast() + pad, r.east);
  const s = Math.max(bb.getSouth() - pad, r.south), n = Math.min(bb.getNorth() + pad, r.north);
  const pts = [];
  if (w >= e || s >= n) return { pts, L };
  for (let j = Math.floor(s / sp); (j + 0.5) * sp <= n; j++) {
    const lat = +((j + 0.5) * sp).toFixed(3); if (lat < s) continue;
    for (let i = Math.floor(w / L.lonSp); (i + 0.5) * L.lonSp <= e; i++) {
      const lon = +((i + 0.5) * L.lonSp).toFixed(3); if (lon < w) continue;
      pts.push({ lat, lon, key: `${sp}|${lat}|${lon}` });
    }
  }
  return { pts, L };
}
function hoursFor(r) {
  r = r || X?.S?.custom || X?.S?.current || null;
  let s = r && X?.startOf ? X.startOf(r)?.getTime?.() : null, e = r && X?.endOf ? X.endOf(r)?.getTime?.() : null;
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) { s = Math.floor(Date.now() / 3600e3) * 3600e3; e = s + 24 * 3600e3; }
  s = Math.ceil(s / 3600e3) * 3600e3;
  const out = []; for (let t = s; t <= e && out.length < 72; t += 3600e3) out.push(t);
  return out;
}
const apiBase = (ms) => (Date.now() - ms > 80 * 86400e3 ? 'https://historical-forecast-api.open-meteo.com/v1/forecast' : 'https://api.open-meteo.com/v1/forecast');
const GRID_VARS = [...LEVELS.map((p) => `temperature_${p}hPa`), ...TD_LEVELS.map((p) => `dew_point_${p}hPa`), ...WIND_LEVELS.flatMap((p) => [`wind_speed_${p}hPa`, `wind_direction_${p}hPa`]),
  'wind_speed_10m', 'wind_direction_10m', 'cape', 'temperature_2m', 'dew_point_2m', 'surface_pressure'];

// fetch the points in view that are not loaded yet (batched, debounced by the caller)
async function fetchMissing() {
  if (!on || !hours.length) return;
  const key = `${regionBox().id}|${hours[0]}|${hours.at(-1)}`;
  if (key !== storeKey) { store = new Map(); flagMemo.clear(); storeKey = key; }
  spacing = chooseSpacing();
  let { pts } = viewPoints(spacing);
  while (pts.length > MAX_POINTS && spacing < SPACINGS[0]) { spacing = SPACINGS[SPACINGS.indexOf(spacing) - 1]; ({ pts } = viewPoints(spacing)); }
  const need = pts.filter((p) => !store.has(p.key) && !inflight.has(p.key));
  schedule();
  if (!need.length) return;
  for (let i = 0; i < need.length; i += 70) {
    const batch = need.slice(i, i + 70);
    batch.forEach((p) => inflight.add(p.key));
    pending++; renderCard();
    const q = new URLSearchParams({
      latitude: batch.map((p) => p.lat).join(','), longitude: batch.map((p) => p.lon).join(','),
      hourly: GRID_VARS.join(','), timezone: 'GMT', timeformat: 'unixtime', wind_speed_unit: 'kn', start_hour: isoHour(hours[0]), end_hour: isoHour(hours.at(-1)),
    });
    const myKey = storeKey;
    fetch(`${apiBase(hours[0])}?${q}`).then(async (res) => {
      if (res.status === 429) { clearTimeout(retryTimer); retryTimer = setTimeout(() => { err = ''; renderCard(); queueFetch(); }, 65000); throw new Error('Data source busy, retrying in a minute'); }
      if (!res.ok) throw new Error('Not available for this period');
      const j = await res.json(), list = Array.isArray(j) ? j : [j];
      if (myKey !== storeKey) return;
      list.forEach((d, k) => store.set(batch[k].key, { ...batch[k], elev: d.elevation, t: (d.hourly?.time || []).map((x) => x * 1000), h: d.hourly || {} }));
      err = '';
    }).catch((e) => { err = e.message || 'Soundings could not load'; })
      .finally(() => { batch.forEach((p) => inflight.delete(p.key)); pending--; if (on) { renderCard(); schedule(); } });
  }
}
let fetchTimer = 0, retryTimer = 0;
// throttled, not reset by every event (the map gets frequent resize events while the page settles)
const queueFetch = () => { if (fetchTimer) return; fetchTimer = setTimeout(() => { fetchTimer = 0; if (map.isMoving() || map.isZooming()) queueFetch(); else fetchMissing(); }, 500); };

async function fetchPoint(pt, ms) {
  const vars = [...FULL_LEVELS.flatMap((p) => [`temperature_${p}hPa`, `dew_point_${p}hPa`, `wind_speed_${p}hPa`, `wind_direction_${p}hPa`, `geopotential_height_${p}hPa`]),
    'cape', 'convective_inhibition', 'lifted_index', 'freezing_level_height', 'temperature_2m', 'dew_point_2m', 'surface_pressure', 'wind_speed_10m', 'wind_direction_10m'];
  const q = new URLSearchParams({ latitude: pt.lat, longitude: pt.lon, hourly: vars.join(','), timezone: 'GMT', timeformat: 'unixtime', wind_speed_unit: 'kn', start_hour: isoHour(ms), end_hour: isoHour(ms) });
  const res = await fetch(`${apiBase(ms)}?${q}`);
  if (!res.ok) throw new Error(res.status === 429 ? 'Too many requests just now' : 'Not available');
  const j = await res.json(), h = j.hourly || {}, v = (k) => h[k]?.[0];
  return { v, elev: j.elevation, levels: FULL_LEVELS.map((p) => ({ p, t: v(`temperature_${p}hPa`), td: v(`dew_point_${p}hPa`), ws: v(`wind_speed_${p}hPa`), wd: v(`wind_direction_${p}hPa`), z: v(`geopotential_height_${p}hPa`) })) };
}
// the profile of one grid point at the chosen hour, with its lightning and hazard flags
function profileAt(d, ms) {
  const k = d.t.indexOf(ms); if (k < 0) return null;
  const g = (n) => d.h[n]?.[k];
  const psfc = g('surface_pressure');
  const lv = LEVELS.filter((p) => !psfc || p <= psfc + 5)
    .map((p) => ({ p, t: g(`temperature_${p}hPa`), td: g(`dew_point_${p}hPa`), ws: g(`wind_speed_${p}hPa`), wd: g(`wind_direction_${p}hPa`) })).filter((l) => l.t != null);
  const mk = `${d.key}|${ms}`;
  let info = flagMemo.get(mk);
  if (info === undefined) {
    try {
      const a = analyseSounding({ psfc, t2: g('temperature_2m'), td2: g('dew_point_2m'), elev: d.elev, ws10: g('wind_speed_10m'), wd10: g('wind_direction_10m'), levels: lv });
      info = a ? { lv: a.text.lightningLevel, sev: Object.fromEntries(a.text.severe.map((h) => [h.key, h.level])) } : null;
    } catch (e) { info = null; }
    flagMemo.set(mk, info);
  }
  return { lv, cape: g('cape') ?? 0, info };
}

// ------------------------------------------------------------------ hazard icons (24 × 24 paths, used on the map and in the panel)
export const HZ = {
  lightning: { label: 'Lightning', col: '#d97706', fill: true, d: 'M13.5 2 5 13.2h5.6L9.4 22 18 10.6h-5.7z' },
  hail: { label: 'Hail', col: '#0d9488', fill: true, d: 'M8 5.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm8.5 1a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm5.5 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm-9 3a3 3 0 1 1-6 0 3 3 0 0 1 6 0z' },
  wind: { label: 'Gusts', col: '#ea580c', fill: false, d: 'M3 8h10.5a2.5 2.5 0 1 0-2.5-2.5M3 12.5h15.5a2.5 2.5 0 1 1-2.5 2.5M3 17h7' },
  tornado: { label: 'Tornado', col: '#7c3aed', fill: false, d: 'M3 4h18M5 8h14M7.5 12h9M10 16h5.5M12 20h2' },
  rain: { label: 'Flooding', col: '#2563eb', fill: false, d: 'M12 3s-4.5 5-4.5 8a4.5 4.5 0 0 0 9 0c0-3-4.5-8-4.5-8zM2 20c2.5 0 2.5-1.6 5-1.6s2.5 1.6 5 1.6 2.5-1.6 5-1.6 2.5 1.6 5 1.6' },
};
const HZ_ORDER = ['lightning', 'hail', 'wind', 'tornado', 'rain'];
const pathCache = {};
const hzPath = (k) => pathCache[k] || (pathCache[k] = new Path2D(HZ[k].d));
export const hzSvg = (k, size = 16, color) => { const h = HZ[k]; return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" style="flex:none"><path d="${h.d}" ${h.fill ? `fill="${color || h.col}"` : `fill="none" stroke="${color || h.col}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"`}/></svg>`; };
// a round badge: filled for "likely", outlined for "possible"
function drawBadge(g, k, cx, cy, r, level) {
  const h = HZ[k], strong = level >= 2;
  g.save();
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = strong ? h.col : '#ffffff'; g.fill();
  g.lineWidth = Math.max(1, r * 0.16); g.strokeStyle = strong ? 'rgba(255,255,255,0.9)' : h.col; g.stroke();
  const sc = (r * 1.25) / 24; g.translate(cx - 12 * sc, cy - 12 * sc); g.scale(sc, sc);
  if (h.fill) { g.fillStyle = strong ? '#ffffff' : h.col; g.fill(hzPath(k)); }
  else { g.strokeStyle = strong ? '#ffffff' : h.col; g.lineWidth = 2.6; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(hzPath(k)); }
  g.restore();
}

// ------------------------------------------------------------------ drawing
// skew-T coordinates inside a box: y = log pressure, x = temperature leaning right with height
function skew(pBot, pTop, tMin, tSpan, lean) {
  const l0 = Math.log(pBot), l1 = Math.log(pTop);
  return (t, p) => { const y = (l0 - Math.log(p)) / (l0 - l1); return [(t - tMin) / tSpan + lean * y, y]; };
}
function drawTile(g, x, y, s, pr, sel) {
  const dk = dark(), info = pr.info || {}, active = (info.lv || 0) >= 1 || pr.cape >= 100;
  const r = Math.max(4, s * 0.1);
  g.save();
  g.beginPath(); g.roundRect(x, y, s, s, r);
  g.fillStyle = dk ? (active ? 'rgba(15,23,42,0.72)' : 'rgba(15,23,42,0.32)') : (active ? 'rgba(255,255,255,0.84)' : 'rgba(255,255,255,0.36)');
  g.fill();
  g.lineWidth = sel ? 2.2 : 1;
  g.strokeStyle = sel ? (dk ? '#6f9cff' : '#2f5fe0') : (dk ? 'rgba(255,255,255,0.12)' : 'rgba(15,27,45,0.12)');
  g.stroke();
  g.clip();
  const pad = s * 0.12, w = s - pad * 2, h = s - pad * 2, f = skew(1000, P_TOP, -50, 80, 0.55);
  const P = (t, p) => { const [u, v] = f(t, p); return [x + pad + u * w, y + s - pad * 0.7 - v * (h + pad * 0.3)]; };
  // 0 °C, very faint
  g.lineWidth = 1; g.strokeStyle = dk ? 'rgba(148,163,184,0.25)' : 'rgba(100,116,139,0.22)';
  g.beginPath(); g.moveTo(...P(0, 1000)); g.lineTo(...P(0, P_TOP)); g.stroke();
  const alpha = active ? 1 : 0.42;
  const line = (key, col) => {
    g.beginPath(); let st = false;
    for (const l of pr.lv) { if (l[key] == null) continue; const q = P(l[key], l.p); st ? g.lineTo(...q) : g.moveTo(...q); st = true; }
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.globalAlpha = alpha; g.strokeStyle = col; g.lineWidth = Math.max(1.3, s / 52); g.stroke(); g.globalAlpha = 1;
  };
  line('td', dk ? '#60a5fa' : '#2563eb');
  line('t', dk ? '#f87171' : '#dc2626');
  g.restore();
  // hazard badges along the top-left corner
  const flags = HZ_ORDER.map((k) => [k, k === 'lightning' ? info.lv || 0 : info.sev?.[k] || 0]).filter(([, l]) => l >= 1);
  if (flags.length && s >= 34) {
    const br = Math.max(6, Math.min(11, s * 0.1)), room = Math.floor((s - 6) / (br * 2 + 3));
    flags.slice(0, room).forEach(([k, l], i) => drawBadge(g, k, x + 4 + br + i * (br * 2 + 3), y + 4 + br, br, l));
  }
  // CAPE, small and quiet, bottom-right
  if (pr.cape >= 50 && s >= 46) {
    const cc = capeColor(pr.cape) || (dk ? '#94a3b8' : '#64748b');
    const fs = Math.max(9, Math.min(12, s * 0.12)), txt = String(Math.round(pr.cape));
    g.font = `600 ${fs}px Inter,system-ui,sans-serif`;
    const tw = g.measureText(txt).width, bx = x + s - tw - fs * 0.9 - 6, by = y + s - fs - 6;
    g.beginPath(); g.roundRect(bx - 4, by - 2, tw + fs * 0.9 + 8, fs + 5, (fs + 5) / 2);
    g.fillStyle = dk ? 'rgba(2,6,23,0.7)' : 'rgba(255,255,255,0.92)'; g.fill();
    g.beginPath(); g.arc(bx + fs * 0.3, by + fs * 0.5 + 0.5, fs * 0.28, 0, Math.PI * 2); g.fillStyle = cc; g.fill();
    g.fillStyle = dk ? '#e2e8f0' : '#334155'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(txt, bx + fs * 0.75, by + fs * 0.5 + 1);
  }
}
function redraw() {
  raf = 0;
  if (!canvas || !on) return;
  const box = map.getContainer(), W = box.clientWidth, H = box.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; }
  const g = ctx2; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  tiles = [];
  if (!hours.length) return;
  const ms = hours[hourIdx];
  // draw the current spacing once most of it has loaded, otherwise keep showing the previous one
  const pick = (sp) => { const { pts } = viewPoints(sp); const have = pts.filter((p) => store.has(p.key)); return { sp, pts, have }; };
  let use = pick(spacing);
  if (drawnSpacing != null && drawnSpacing !== spacing && use.have.length < use.pts.length * 0.6) { const old = pick(drawnSpacing); if (old.have.length) use = old; }
  if (use.have.length >= use.pts.length * 0.6) drawnSpacing = use.sp;
  const L = lattice(use.sp), c = map.getCenter(), a = map.project([c.lng, c.lat]), b = map.project([c.lng + L.lonSp, c.lat]);
  const s = Math.max(28, Math.min(150, Math.abs(b.x - a.x) * 0.94));   // tiles nearly touch
  for (const p of use.have) {
    const d = store.get(p.key), q = map.project([d.lon, d.lat]);
    if (q.x < -s || q.y < -s || q.x > W + s || q.y > H + s) continue;
    const pr = profileAt(d, ms); if (!pr || pr.lv.length < 3) continue;
    const x = q.x - s / 2, y = q.y - s / 2;
    drawTile(g, x, y, s, pr, selected && selected.lat === d.lat && selected.lon === d.lon);
    tiles.push({ d, x, y, s });
  }
}
let tiles = [];
const schedule = () => { if (!raf) raf = requestAnimationFrame(redraw); };

// ------------------------------------------------------------------ UI: card (hour + key) and the full sounding panel
function injectCss() {
  if ($('sndCss')) return;
  const st = document.createElement('style'); st.id = 'sndCss';
  st.textContent = `
  .snd-card{position:fixed;z-index:11;left:50%;transform:translateX(-50%);bottom:calc(var(--dockh,90px) + var(--obsh,0px) + 2 * var(--gap) + 8px + var(--adb,0px));display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:14px;background:var(--surface);border:1px solid var(--border);box-shadow:var(--shadow);font-size:13px;max-width:calc(100vw - 2 * var(--gap));backdrop-filter:blur(10px)}
  .snd-card b{font-weight:800;white-space:nowrap}.snd-card .t{min-width:118px;text-align:center;font-weight:700}
  .snd-card .btn.icon{width:30px;height:30px;min-width:30px;padding:0}
  .snd-card .key{display:flex;white-space:nowrap;gap:4px;align-items:center;color:var(--muted);font-size:11px}
  .snd-card .key i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-left:6px}.snd-card .key .ln{display:inline-block;width:14px;height:2.5px;border-radius:2px;background:var(--c);margin-left:2px}.snd-card .key .sep{width:1px;height:14px;background:var(--border);margin:0 4px}.snd-card .key .hz{display:inline-flex}.snd-card .key .muted2{color:var(--muted);margin-left:2px}
  .snd-card .msg{color:var(--muted);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px}.snd-card .key .k-cape{display:inline-flex;align-items:center}
  @media (max-width:1180px){.snd-card .key .k-cape{display:none}}@media (max-width:900px){.snd-card .key .k-note{display:none}}
  .snd-panel{position:fixed;z-index:13;top:var(--topy);right:calc(var(--gap) + 56px);width:400px;max-height:calc(100dvh - var(--topy) - var(--dockh,90px) - var(--obsh,0px) - 4 * var(--gap) - 52px);overflow:auto;padding:12px;border-radius:16px;background:var(--solid);border:1px solid var(--border);box-shadow:var(--shadow)}
  .snd-panel h3{margin:0;font-size:15px}.snd-panel .sub{color:var(--muted);font-size:12px;margin:2px 0 8px}
  .snd-panel canvas{width:100%;display:block;border-radius:10px}
  .snd-panel .idx{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:8px}
  .snd-panel .idx div{background:var(--chip);border-radius:10px;padding:6px 8px}.snd-panel .idx small{display:block;color:var(--muted);font-size:11px}.snd-panel .idx b{font-size:15px}
  .snd-panel .verdict{display:flex;gap:10px;align-items:flex-start;margin:10px 0 6px;padding:10px;border-radius:12px;background:var(--chip)}
  .snd-panel .verdict .chip{flex:none;display:inline-flex;align-items:center;gap:4px;font-weight:700;font-size:12px;padding:4px 9px 4px 7px;border-radius:999px;color:#fff;white-space:nowrap}
  .snd-panel .skw{position:relative}.snd-panel .skw canvas{cursor:crosshair;touch-action:none}.snd-panel .skw .hint{position:absolute;right:8px;bottom:6px;font-size:10.5px;color:var(--muted);pointer-events:none;opacity:.8}
  .snd-panel .verdict b{display:block;font-size:14px;font-weight:700}.snd-panel .verdict p{margin:3px 0 0;font-size:12.5px;line-height:1.45;color:var(--muted)}
  .snd-panel h4{margin:12px 0 6px;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}
  .snd-panel ul.pts{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:7px}
  .snd-panel ul.pts li{display:grid;grid-template-columns:18px 1fr;gap:6px;font-size:12.5px;line-height:1.45}
  .snd-panel ul.pts li i{font-style:normal;font-weight:900;text-align:center}
  .snd-panel ul.pts li .up{color:#dc2626}.snd-panel ul.pts li .down{color:#16a34a}.snd-panel ul.pts li .note{color:var(--muted)}
  .snd-panel ul.pts li small{display:block;color:var(--muted);font-size:11.5px}
  .snd-panel .sev{display:grid;grid-template-columns:1fr 1fr;gap:6px}
  .snd-panel .sev div{border-radius:10px;padding:7px 8px;background:var(--chip);font-size:12px;line-height:1.4}
  .snd-panel .sev b{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700}.snd-panel .sev b .nm{flex:1}.snd-panel .sev div.l0{opacity:.72}.snd-panel .sev div.l2{box-shadow:inset 0 0 0 1.5px rgba(220,38,38,.35)}
  .snd-panel .sev em{font-style:normal;font-size:11px;font-weight:700;padding:1px 7px;border-radius:999px}
  .snd-panel .sev span{color:var(--muted);font-size:11.5px}
  .snd-panel .foot{color:var(--muted);font-size:11px;margin-top:8px;line-height:1.4}
  @media (max-width:640px){.snd-card .key{display:none}.snd-panel{left:var(--gap);right:var(--gap);width:auto}}`;
  document.head.appendChild(st);
}
function renderCard() {
  if (!card) { card = document.createElement('div'); card.className = 'snd-card'; card.setAttribute('role', 'group'); card.setAttribute('aria-label', 'Soundings'); document.body.appendChild(card); }
  const ms = hours[hourIdx];
  card.innerHTML = `<b>Soundings</b>
    <button class="btn icon sm" data-d="-1" aria-label="Previous hour" ${hourIdx <= 0 ? 'disabled' : ''}>‹</button>
    <span class="t">${ms ? esc(fmtTime(ms)) : '–'}</span>
    <button class="btn icon sm" data-d="1" aria-label="Next hour" ${hourIdx >= hours.length - 1 ? 'disabled' : ''}>›</button>
    ${err ? `<span class="msg">${esc(err)}</span>` : pending && !tiles.length ? '<span class="msg">Loading…</span>'
      : `<span class="key"><span class="ln" style="--c:#dc2626"></span>Temp <span class="ln" style="--c:#2563eb"></span>Dew point <span class="sep"></span>${HZ_ORDER.map((k) => `<span class="hz" title="${HZ[k].label}">${hzSvg(k, 14)}</span>`).join('')}<span class="muted2 k-note">filled = likely</span><span class="k-cape"><span class="sep"></span><span class="muted2">CAPE</span>${CAPE_KEY.map(([v, c]) => `<i style="background:${c}"></i>${v}`).join('')}</span></span>`}
    <button class="btn icon sm" data-x aria-label="Turn soundings off">×</button>`;
  card.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => { followObs = false; setHour(hourIdx + +b.dataset.d); }));
  card.querySelector('[data-x]').onclick = () => setOn(false);
}
function setHour(i) {
  hourIdx = Math.max(0, Math.min(hours.length - 1, i));
  renderCard(); schedule();
  if (selected) openPanel(selected);
}

let panelTok = 0;
async function openPanel(pt) {
  selected = pt; schedule();
  const ms = hours[hourIdx], tok = ++panelTok;
  if (!panel) { panel = document.createElement('section'); panel.className = 'snd-panel'; panel.setAttribute('aria-label', 'Sounding'); document.body.appendChild(panel); }
  const place = X?.nearestPlace?.(pt.lat, pt.lon);
  const head = `<div style="display:flex;justify-content:space-between;align-items:start;gap:8px"><div><h3>Sounding${place ? ` near ${esc(typeof place === 'string' ? place : place.name || '')}` : ''}</h3><div class="sub">${esc(fmtTime(ms))} · ${pt.lat.toFixed(2)}°N ${Math.abs(pt.lon).toFixed(2)}°${pt.lon < 0 ? 'W' : 'E'}</div></div><button class="btn icon sm" data-x aria-label="Close sounding">×</button></div>`;
  panel.innerHTML = head + '<div class="sub">Loading the full profile…</div>';
  panel.classList.remove('hidden');
  panel.querySelector('[data-x]').onclick = closePanel;
  let full;
  try { full = await fetchPoint(pt, ms); } catch (e) { if (tok === panelTok) panel.innerHTML = head + `<div class="sub">${esc(e.message)}</div>`, panel.querySelector('[data-x]').onclick = closePanel; return; }
  if (tok !== panelTok) return;
  const v = full.v, lv = full.levels.filter((l) => l.t != null && (!v('surface_pressure') || l.p <= v('surface_pressure') + 5));
  let an = null;
  try {
    an = analyseSounding({ psfc: v('surface_pressure'), t2: v('temperature_2m'), td2: v('dew_point_2m'), elev: full.elev, ws10: v('wind_speed_10m'), wd10: v('wind_direction_10m'),
      levels: full.levels, modelCape: v('cape'), freezing: v('freezing_level_height') != null ? v('freezing_level_height') + (full.elev || 0) : null });
  } catch (e) { an = null; }
  const ix = an?.ix || {}, tx = an?.text;
  const LCOL = ['#64748b', '#d97706', '#dc2626'], SEVC = [['Low', '#64748b'], ['Possible', '#d97706'], ['Likely', '#dc2626']];
  const fmt = (x, d = 0) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
  const icon = { up: '▲', down: '▼', note: '•' };
  panel.innerHTML = head + (tx ? `<div class="verdict"><span class="chip" style="background:${LCOL[tx.lightningLevel]}">${hzSvg('lightning', 13, '#fff')}${esc(tx.lightning)}</span><div><b>${esc(tx.headline)}</b><p>${esc(tx.why)}</p></div></div>` : '') +
    `<div class="skw"><canvas width="720" height="540" aria-label="Skew-T sounding: temperature red, dew point blue, rising air parcel dashed. Hover for values."></canvas><span class="hint">Hover for values</span></div>
    <div class="idx">
      <div><small>CAPE</small><b style="color:${capeColor(ix.cape || 0) || 'inherit'}">${fmt(ix.cape)}</b> <small style="display:inline">J/kg</small></div>
      <div><small>CIN</small><b>${fmt(ix.cin)}</b> <small style="display:inline">J/kg</small></div>
      <div><small>Cloud top</small><b>${fmt(ix.elT)}°</b> <small style="display:inline">${ix.elZ != null ? fmt(ix.elZ / 1000, 1) + ' km' : ''}</small></div>
      <div><small>Shear 0–6 km</small><b>${fmt(ix.s06)}</b> <small style="display:inline">kt</small></div>
      <div><small>Cloud base</small><b>${ix.lclZ != null ? fmt(ix.lclZ / 1000, 1) : '–'}</b> <small style="display:inline">km</small></div>
      <div><small>Freezing level</small><b>${ix.frz != null ? fmt(ix.frz / 1000, 1) : '–'}</b> <small style="display:inline">km</small></div>
    </div>
    ${tx ? `<h4>Severe hazards from this profile</h4><div class="sev">${tx.severe.map((h) => `<div class="l${h.level}"><b>${hzSvg(h.key, 16, h.level ? HZ[h.key].col : '#94a3b8')}<span class="nm">${esc(h.label)}</span><em style="background:${SEVC[h.level][1]}1f;color:${SEVC[h.level][1]}">${SEVC[h.level][0]}</em></b><span>${esc(h.why)}</span></div>`).join('')}</div>
    <h4>What stands out</h4><ul class="pts">${tx.points.map((p) => `<li><i class="${p.kind}">${icon[p.kind]}</i><span><b>${esc(p.title)}</b>. ${esc(p.body)}<small>Look at: ${esc(p.look)}</small></span></li>`).join('')}</ul>` : ''}
    <div class="foot">▲ raises the storm risk · ▼ holds it back. Red: temperature · blue: dew point · dashed: the most unstable air parcel lifted up, red shading where it is warmer than the air around it (that area is the CAPE). The purple band is the −10 to −30 °C layer where lightning charge builds. Indices are worked out from the profile; model CAPE here is ${fmt(v('cape'))} J/kg. This reads one model profile at one hour, so use it alongside the HOCO forecast. Data: Open-Meteo.</div>`;
  panel.querySelector('[data-x]').onclick = closePanel;
  const cv = panel.querySelector('canvas');
  const geo = drawFull(cv, lv, v, full.levels, an);
  attachHover(cv, geo, an, full.levels, v);
}
function closePanel() { panelTok++; selected = null; panel?.classList.add('hidden'); schedule(); }

function drawFull(cv, lv, v, all, an) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, dk = dark();
  const L = 52, R = 14, T = 12, B = 34, w = W - L - R, h = H - T - B;
  const PB = 1050, PT = P_TOP_FULL;
  g.fillStyle = dk ? '#0b1220' : '#f8fafc'; g.fillRect(0, 0, W, H);
  const f = skew(1050, P_TOP_FULL, -40, 75, 0.6);
  const P = (t, p) => { const [u, y] = f(t, p); return [L + u * w, T + h - y * h]; };
  g.save(); g.beginPath(); g.rect(L, T, w, h); g.clip();
  // isobars
  g.lineWidth = 1; g.strokeStyle = dk ? 'rgba(255,255,255,0.08)' : 'rgba(15,27,45,0.08)';
  for (const p of [1000, 850, 700, 500, 400, 300, 250, 200]) { const [, y] = P(0, p); g.beginPath(); g.moveTo(L, y); g.lineTo(L + w, y); g.stroke(); }
  // isotherms every 10 °C (0 °C stronger)
  for (let t = -100; t <= 50; t += 10) { g.strokeStyle = t === 0 ? (dk ? 'rgba(125,211,252,0.5)' : 'rgba(37,99,235,0.35)') : (dk ? 'rgba(255,255,255,0.07)' : 'rgba(15,27,45,0.07)'); g.beginPath(); g.moveTo(...P(t, 1050)); g.lineTo(...P(t, P_TOP_FULL)); g.stroke(); }
  // dry adiabats (faint)
  g.strokeStyle = dk ? 'rgba(251,191,36,0.10)' : 'rgba(180,83,9,0.10)';
  for (let th = -30; th <= 120; th += 10) { g.beginPath(); for (let p = 1050; p >= P_TOP_FULL; p -= 25) { const t = (th + 273.15) * Math.pow(p / 1000, 0.2857) - 273.15; p === 1050 ? g.moveTo(...P(t, p)) : g.lineTo(...P(t, p)); } g.stroke(); }
  // charge layer: where the environment is between -10 and -30 °C
  const envT = (p) => { for (let i = 0; i < lv.length - 1; i++) { const a = lv[i], b = lv[i + 1]; if (p <= a.p && p >= b.p) { const k = Math.log(a.p / p) / Math.log(a.p / b.p); return a.t + (b.t - a.t) * k; } } return null; };
  const pAtT = (tt) => { for (let p = 1050; p >= P_TOP_FULL; p -= 5) { const e = envT(p); if (e != null && e <= tt) return p; } return null; };
  const p10 = pAtT(-10), p30 = pAtT(-30);
  if (p10 && p30) { const y1 = P(0, p10)[1], y2 = P(0, p30)[1]; g.fillStyle = dk ? 'rgba(167,139,250,0.10)' : 'rgba(124,58,237,0.07)'; g.fillRect(L, y2, w, y1 - y2); }
  // parcel and its CAPE shading
  const ps = v('surface_pressure'), t2 = v('temperature_2m'), td2 = v('dew_point_2m');
  const parcel = an?.parcel || (ps && t2 != null && td2 != null ? parcelPath(ps, t2, Math.min(td2, t2), P_TOP_FULL) : null);
  if (parcel) {
    g.fillStyle = 'rgba(220,38,38,0.16)';
    for (let i = 0; i < parcel.path.length - 1; i++) {
      const [p1, tp1] = parcel.path[i], [p2, tp2] = parcel.path[i + 1], e1 = envT(p1), e2 = envT(p2);
      if (e1 == null || e2 == null || tp1 <= e1 || tp2 <= e2) continue;
      g.beginPath(); g.moveTo(...P(e1, p1)); g.lineTo(...P(tp1, p1)); g.lineTo(...P(tp2, p2)); g.lineTo(...P(e2, p2)); g.closePath(); g.fill();
    }
    g.setLineDash([5, 4]); g.lineWidth = 1.6; g.strokeStyle = dk ? '#e2e8f0' : '#334155';
    g.beginPath(); parcel.path.forEach(([p, t], i) => (i ? g.lineTo(...P(t, p)) : g.moveTo(...P(t, p)))); g.stroke(); g.setLineDash([]);
  }
  const prof = (key, sfcVal, col) => { g.beginPath(); let st = false; if (ps && sfcVal != null) { g.moveTo(...P(sfcVal, ps)); st = true; } for (const l of lv) { if (l[key] == null) continue; st ? g.lineTo(...P(l[key], l.p)) : g.moveTo(...P(l[key], l.p)); st = true; } g.strokeStyle = col; g.lineWidth = 3; g.lineJoin = 'round'; g.stroke(); };
  prof('td', td2, dk ? '#60a5fa' : '#2563eb');
  prof('t', t2, dk ? '#f87171' : '#dc2626');
  g.restore();
  // wind barbs on the right edge
  let lastY = Infinity;
  for (const l of all) { if (l.ws == null || l.p < P_TOP_FULL || (ps && l.p > ps)) continue; const y = P(0, l.p)[1]; if (lastY - y < 20) continue; lastY = y; barb(g, L + w - 16, y, l.ws, l.wd, dk); }
  // axes labels
  g.fillStyle = dk ? '#9aabc0' : '#55657a'; g.font = '600 18px Inter,system-ui,sans-serif'; g.textAlign = 'right'; g.textBaseline = 'middle';
  for (const p of [1000, 850, 700, 500, 300, 200]) g.fillText(p, L - 6, P(0, p)[1]);
  g.textAlign = 'center'; g.textBaseline = 'top';
  for (let t = -30; t <= 30; t += 10) { const [x] = P(t, 1050); if (x > L && x < L + w) g.fillText(t + '°', x, T + h + 6); }
  g.save(); g.translate(14, T + h / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText('hPa', 0, 0); g.restore();
  // hodograph inset (top-left)
  const hs = 150, hx = L + 10, hy = T + 10, cxh = hx + hs / 2, cyh = hy + hs / 2;
  g.fillStyle = dk ? 'rgba(15,24,38,0.9)' : 'rgba(255,255,255,0.92)'; g.strokeStyle = dk ? 'rgba(255,255,255,0.15)' : 'rgba(15,27,45,0.15)';
  g.beginPath(); g.roundRect(hx, hy, hs, hs, 10); g.fill(); g.stroke();
  const pts = all.filter((l) => l.ws != null && l.p >= 250 && (!ps || l.p <= ps)).map((l) => windUV(l.ws, l.wd));
  const maxS = Math.max(20, ...pts.map(([u, vv]) => Math.hypot(u, vv))), k = (hs / 2 - 12) / maxS;
  g.strokeStyle = dk ? 'rgba(255,255,255,0.12)' : 'rgba(15,27,45,0.12)'; g.lineWidth = 1;
  for (let r = 20; r <= maxS; r += 20) { g.beginPath(); g.arc(cxh, cyh, r * k, 0, Math.PI * 2); g.stroke(); }
  g.beginPath(); g.moveTo(hx + 6, cyh); g.lineTo(hx + hs - 6, cyh); g.moveTo(cxh, hy + 6); g.lineTo(cxh, hy + hs - 6); g.stroke();
  g.lineWidth = 3; for (let i = 0; i < pts.length - 1; i++) { g.strokeStyle = `hsl(${200 - (i / Math.max(1, pts.length - 2)) * 200},80%,${dk ? 62 : 45}%)`; g.beginPath(); g.moveTo(cxh + pts[i][0] * k, cyh - pts[i][1] * k); g.lineTo(cxh + pts[i + 1][0] * k, cyh - pts[i + 1][1] * k); g.stroke(); }
  g.fillStyle = dk ? '#9aabc0' : '#55657a'; g.font = '600 14px Inter,system-ui,sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText('Wind (kt)', hx + 8, hy + 6);
  // markers: cloud base (LCL), cloud top (EL), charge layer
  const mark = (p, txt, col) => { if (!p) return; const y = P(0, p)[1]; if (y < T || y > T + h) return; const inHodo = y > hy - 8 && y < hy + hs + 8, x0 = inHodo ? hx + hs + 8 : L; g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + 16, y); g.stroke(); g.font = '600 15px Inter,system-ui,sans-serif'; const tw = g.measureText(txt).width; g.fillStyle = dk ? 'rgba(11,18,32,0.85)' : 'rgba(248,250,252,0.9)'; g.beginPath(); g.roundRect(x0 + 19, y - 10, tw + 8, 20, 6); g.fill(); g.fillStyle = col; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(txt, x0 + 23, y + 1); };
  if (an) { mark(an.sbParcel?.lcl, 'Cloud base', dk ? '#94a3b8' : '#475569'); if (an.ix.cape >= 25) mark(an.ix.elP, 'Cloud top', dk ? '#fca5a5' : '#b91c1c'); }
  if (p10 && p30) { g.fillStyle = dk ? '#c4b5fd' : '#7c3aed'; g.font = '700 14px Inter,system-ui,sans-serif'; g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillText('−10 to −30 °C: charge layer', L + w - 60, (P(0, p10)[1] + P(0, p30)[1]) / 2); }
  return { L, T, w, h, P, PB, PT, envT, base: g.getImageData(0, 0, W, H) };
}
// hover / touch readout on the full sounding: values at the pressure under the pointer
function attachHover(cv, geo, an, all, v) {
  if (!geo) return;
  const g = cv.getContext('2d'), dk = dark(), env = an?.env;
  const lerpLevels = (p, key) => {
    const rows = all.filter((l) => l[key] != null);
    for (let i = 0; i < rows.length - 1; i++) { const a = rows[i], b = rows[i + 1]; if (p <= a.p && p >= b.p) { const k = Math.log(a.p / p) / Math.log(a.p / b.p); return a[key] + (b[key] - a[key]) * k; } }
    return null;
  };
  const parcelT = (p) => { const path = an?.parcel?.path; if (!path) return null; for (let i = 0; i < path.length - 1; i++) if (p <= path[i][0] && p >= path[i + 1][0]) { const k = (path[i][0] - p) / (path[i][0] - path[i + 1][0]); return path[i][1] + (path[i + 1][1] - path[i][1]) * k; } return null; };
  const show = (e) => {
    const r = cv.getBoundingClientRect(), px = ((e.clientX - r.left) * cv.width) / r.width, py = ((e.clientY - r.top) * cv.height) / r.height;
    g.putImageData(geo.base, 0, 0);
    if (py < geo.T || py > geo.T + geo.h || px < geo.L || px > geo.L + geo.w) return;
    const l0 = Math.log(geo.PB), l1 = Math.log(geo.PT), yf = (geo.T + geo.h - py) / geo.h, p = Math.exp(l0 - yf * (l0 - l1));
    const ps = v('surface_pressure'); if (ps && p > ps) return;
    const t = env ? env.at(p, 't') : geo.envT(p), td = env ? env.at(p, 'td') : lerpLevels(p, 'td');
    const z = env ? env.at(p, 'z') : lerpLevels(p, 'z'), zAgl = z != null && env ? z - env.sfcZ : null;
    const ws = lerpLevels(p, 'ws'), wd = (() => { const u = env?.at(p, 'u'), vv = env?.at(p, 'v'); return u != null && vv != null ? (Math.atan2(-u, -vv) * 180 / Math.PI + 360) % 360 : lerpLevels(p, 'wd'); })();
    const tp = parcelT(p), rh = t != null && td != null ? Math.round(100 * Math.exp((17.67 * td) / (td + 243.5) - (17.67 * t) / (t + 243.5))) : null;
    // crosshair and dots
    g.save();
    g.strokeStyle = dk ? 'rgba(226,232,240,0.55)' : 'rgba(15,23,42,0.45)'; g.lineWidth = 1; g.setLineDash([4, 4]);
    g.beginPath(); g.moveTo(geo.L, py); g.lineTo(geo.L + geo.w, py); g.stroke(); g.setLineDash([]);
    const dot = (tt, col) => { if (tt == null) return; const [x, y] = geo.P(tt, p); g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fillStyle = col; g.fill(); g.lineWidth = 2; g.strokeStyle = dk ? '#0b1220' : '#fff'; g.stroke(); };
    dot(td, dk ? '#60a5fa' : '#2563eb'); dot(t, dk ? '#f87171' : '#dc2626'); dot(tp, dk ? '#e2e8f0' : '#334155');
    // label box
    const f1 = (x, d = 0) => (x == null || !Number.isFinite(x) ? '–' : x.toFixed(d));
    const rows = [
      [`${Math.round(p)} hPa`, zAgl != null ? `${f1(zAgl / 1000, 1)} km up` : ''],
      ['Temperature', `${f1(t, 1)} °C`], ['Dew point', `${f1(td, 1)} °C`], ['Humidity', rh != null ? `${rh}%` : '–'],
      ['Rising air', tp != null ? `${f1(tp, 1)} °C${t != null ? ` (${tp - t >= 0 ? '+' : ''}${f1(tp - t, 1)})` : ''}` : '–'],
      ['Wind', ws != null ? `${f1(ws)} kt from ${f1(wd)}°` : '–'],
    ];
    g.font = '600 15px Inter,system-ui,sans-serif';
    const bw = 230, lh = 21, bh = rows.length * lh + 14;
    let bx = px + 16, by = py - bh / 2;
    if (bx + bw > geo.L + geo.w) bx = px - bw - 16;
    by = Math.max(geo.T + 2, Math.min(geo.T + geo.h - bh - 2, by));
    g.beginPath(); g.roundRect(bx, by, bw, bh, 10);
    g.fillStyle = dk ? 'rgba(15,23,42,0.95)' : 'rgba(255,255,255,0.97)'; g.fill();
    g.strokeStyle = dk ? 'rgba(255,255,255,0.15)' : 'rgba(15,27,45,0.15)'; g.lineWidth = 1; g.stroke();
    rows.forEach(([k, val], i) => {
      const yy = by + 7 + i * lh + lh / 2;
      g.textBaseline = 'middle';
      g.textAlign = 'left'; g.fillStyle = i === 0 ? (dk ? '#f8fafc' : '#0f172a') : (dk ? '#94a3b8' : '#64748b'); g.font = `${i === 0 ? 700 : 500} 15px Inter,system-ui,sans-serif`; g.fillText(k, bx + 10, yy);
      g.textAlign = 'right'; g.fillStyle = i === 1 ? (dk ? '#fca5a5' : '#b91c1c') : i === 2 ? (dk ? '#93c5fd' : '#1d4ed8') : (dk ? '#e2e8f0' : '#0f172a'); g.font = `${i === 0 ? 500 : 700} 15px Inter,system-ui,sans-serif`; g.fillText(val, bx + bw - 10, yy);
    });
    g.restore();
  };
  cv.onpointermove = show; cv.onpointerdown = show;
  cv.onpointerleave = () => g.putImageData(geo.base, 0, 0);
}
function barb(g, x, y, kt, dir, dk) {
  const a = ((dir || 0) * Math.PI) / 180, len = 26, ux = Math.sin(a), uy = -Math.cos(a);
  g.save(); g.strokeStyle = dk ? '#cbd5e1' : '#334155'; g.fillStyle = g.strokeStyle; g.lineWidth = 1.6;
  g.beginPath(); g.moveTo(x, y); g.lineTo(x + ux * len, y + uy * len); g.stroke();
  let rem = Math.round(kt / 5) * 5, pos = len; const px = -uy, py = ux;   // feathers on one side
  if (rem < 5) { g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.stroke(); g.restore(); return; }
  while (rem >= 50) { const bx = x + ux * pos, by = y + uy * pos; g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + px * 10 - ux * 4, by + py * 10 - uy * 4); g.lineTo(bx - ux * 8, by - uy * 8); g.fill(); pos -= 10; rem -= 50; }
  while (rem >= 10) { const bx = x + ux * pos, by = y + uy * pos; g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + px * 10 + ux * 3, by + py * 10 + uy * 3); g.stroke(); pos -= 5; rem -= 10; }
  if (rem >= 5) { const bx = x + ux * pos, by = y + uy * pos; g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + px * 5 + ux * 1.5, by + py * 5 + uy * 1.5); g.stroke(); }
  g.restore();
}

// ------------------------------------------------------------------ lifecycle
function pickDefaultHour() {
  // afternoon of the period (15:00 UTC) if it is in the window, otherwise its first hour
  const i = hours.findIndex((t) => new Date(t).getUTCHours() === 15);
  hourIdx = i >= 0 ? i : 0;
}
function onClick(e) {
  if (!on || !tiles.length) return;
  const { x, y } = e.point;
  const hit = tiles.find((t) => x >= t.x && x <= t.x + t.s && y >= t.y && y <= t.y + t.s);
  if (!hit) return;
  openPanel({ lat: hit.d.lat, lon: hit.d.lon });
  setTimeout(() => $('probe')?.classList.add('hidden'), 0);
}

export function initSoundings(ctx) {
  X = ctx; map = ctx.map;
  map.on('move', schedule); map.on('resize', () => { schedule(); queueFetch(); }); map.on('moveend', queueFetch); map.on('click', onClick);
}
export function isOn() { return on; }
export function setOn(v) {
  on = !!v;
  try { v ? localStorage.setItem('hocoSoundings', '1') : localStorage.removeItem('hocoSoundings'); } catch (e) { }
  const sw = $('lySound'); if (sw) sw.checked = on;
  if (!on) { canvas?.remove(); canvas = null; card?.remove(); card = null; closePanel(); return; }
  injectCss();
  if (!canvas) {
    canvas = document.createElement('canvas'); canvas.className = 'snd-canvas';
    Object.assign(canvas.style, { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: 2 });
    map.getContainer().appendChild(canvas); ctx2 = canvas.getContext('2d');
  }
  hours = hoursFor(run); pickDefaultHour(); followObs = false; err = '';
  renderCard();
  // a link that names a run: wait for that run to be shown rather than loading today's hours first
  const wantRun = new URLSearchParams(location.search).get('run');
  if (!run && wantRun && (X?.S?.custom || X?.S?.current)?.id !== wantRun) return;
  queueFetch();
}
export function setRun(r) {
  const oldRegion = regionBox().id;
  run = r || null;
  if (!on) return;
  const nh = hoursFor(run);
  if (nh[0] === hours[0] && nh.at(-1) === hours.at(-1) && regionBox().id === oldRegion) return;
  hours = nh; pickDefaultHour(); followObs = false; closePanel(); drawnSpacing = null; renderCard(); queueFetch();
}
// follow the radar / strikes timeline while it moves inside the period
export function setTime(ms, user) {
  if (user) followObs = true;
  if (!on || !followObs || !Number.isFinite(ms) || !hours.length) return;
  const h = Math.round(ms / 3600e3) * 3600e3, i = hours.indexOf(h);
  if (i >= 0 && i !== hourIdx) setHour(i);
}
export function follow() { followObs = true; }
