// Forecast Desk: draw, update and publish Manual HOCO outlooks (Great Britain).
// Saves to the genweather project's forecasts_v2 collection in the same format as the old Thunderstorms
// admin tool, so the old tool, the old site and the new Manual view all keep working with every outlook.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore, collection, query, where, orderBy, limit, onSnapshot, addDoc, updateDoc, deleteDoc, doc, getDocs } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { getStorage, ref, uploadString, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-storage.js";
import { GENWEATHER_CONFIG, MANUAL_CATS } from "./manual-outlook.js?v=5";
import { recent, join } from "./nowcast-strikes.js?v=1";
import { parseKmlFile } from "./forecaster-kml.js?v=1";
import { renderPoster } from "./forecaster-poster.js?v=13";
import { fetchSeverityGeo, formatHazards, runHazards, runMaxSeverity, setSeverityUrlResolver, SEVERITY_LEVELS, SEVERITY_LAYER_IDS, syncSeverityLayers } from "./severity.js?v=9";

const $ = (id) => document.getElementById(id);
// Default app name: shares the sign-in with the old outlook tool on this site, so you stay signed in.
const app = initializeApp(GENWEATHER_CONFIG);
const auth = getAuth(app), db = getFirestore(app), storage = getStorage(app);
mapboxgl.accessToken = 'pk.eyJ1IjoiaGFuZHJ5MjAxOTEwMjYiLCJhIjoiY21jYWg2eG1lMDNkYTJxczVyOWM5bW9mciJ9.bA-qxiByTB_RseY1fgU4rg';
try { const t = localStorage.getItem('hocoTheme'); const dark = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches); document.documentElement.dataset.theme = dark ? 'dark' : 'light'; } catch (e) { /* default light */ }

// ---------------------------------------------------------------- constants and small helpers
const SEVERE_COLOR = '#111111';
const CAT_LABEL = { 0: 'SEVERE', 1: '1 Low', 2: '2 Slight', 3: '3 Enhanced', 4: '4 Moderate', 5: '5 High' };
const colorOf = (rank) => rank ? MANUAL_CATS[rank].color : SEVERE_COLOR;
const HOCO_THRESHOLDS = [[1, 5], [2, 15], [3, 30], [4, 45], [5, 60]];
const SECTIONS = ['Synopsis', 'Setup', 'Environment', 'Timing', 'Hazards', 'Impacts', 'Confidence', 'Key messages'];
const GB_BOX = [-14, 47.5, 6, 62.5];   // GB with the seas and the HOCO England/Scotland boxes
const AUTOSAVE = 'hocoDeskAutosave';
const pad = (n) => String(n).padStart(2, '0');
const ukFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const ukParts = (d) => Object.fromEntries(ukFmt.formatToParts(d).map(x => [x.type, x.value]));
const ukDayKey = (d) => { const p = ukParts(d); return `${p.year}-${p.month}-${p.day}`; };
const ukZone = (d) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', timeZoneName: 'short' }).formatToParts(d).find(x => x.type === 'timeZoneName')?.value || 'UK';
// "YYYY-MM-DDTHH:MM" on the UK clock ↔ Date
function ukTime(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(s || ''); if (!m) return null;
  const guess = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]), p = ukParts(new Date(guess));
  return new Date(guess - (Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - guess));
}
const ukString = (d) => { const p = ukParts(d); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
const addDaysKey = (key, n) => { const d = new Date(key + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nice = (d, o = {}) => d ? d.toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', ...o }) : '–';
const hhmm = (d) => d ? d.toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' }) : '–';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// The UK day an outlook is for: the day its window mostly covers (as in the Manual view).
function outlookDay(data) {
  const a = ukTime(data.validFrom), b = ukTime(data.validTo) || (a && new Date(a.getTime() + 864e5 - 6e4));
  return a ? ukDayKey(new Date((a.getTime() + b.getTime()) / 2)) : null;
}
function rankOfProps(p = {}) {
  if (p.isSevere || p.severe || p.user_severe || /SEVERE/i.test(p.risk || '') || /SEVERE/i.test(p.user_risk || '') || +p.rank === 6) return 0;
  const v = p.rank ?? p.user_rank ?? p.risk ?? p.user_risk;
  if (typeof v === 'number') return Math.max(0, Math.min(5, v));
  const u = String(v || '').toUpperCase();
  if (u.includes('HIGH')) return 5; if (u.includes('MODERATE')) return 4; if (u.includes('ENHANCED')) return 3; if (u.includes('SLIGHT')) return 2; if (u.includes('LOW')) return 1;
  const n = /\d+/.exec(u); return n ? Math.max(0, Math.min(5, +n[0])) : 1;
}
let toastTimer;
function toast(msg, ms = 3500) { const t = $('fdToast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), ms); }
function status(msg, kind = '') { const s = $('fdStatus'); s.textContent = msg || ''; s.className = 'fd-status ' + kind; }

// ---------------------------------------------------------------- state
const S = {
  user: null, docs: new Map(), filter: 'all',
  cur: null,          // { id, data } of the outlook being edited; null for a new one
  rank: 2, tool: 'polygon', win: '06', guide: 'off', hocoProduct: 'automated',
  dirty: false, history: [], future: [], busy: false
};

// ---------------------------------------------------------------- map and drawing
const map = new mapboxgl.Map({ container: 'fdMap', style: document.documentElement.dataset.theme === 'dark' ? 'mapbox://styles/mapbox/dark-v11' : 'mapbox://styles/mapbox/light-v11',
  center: [-3, 54.3], zoom: 4.9, attributionControl: true, preserveDrawingBuffer: true, projection: 'mercator', dragRotate: false, pitchWithRotate: false, touchPitch: false });   // flat, like the full map
map.touchZoomRotate.disableRotation();
map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'bottom-right');
const colour = ['coalesce', ['get', 'user_color'], '#94a3b8'];
const isSev = ['==', ['get', 'user_rank'], 0];
const DRAW_STYLES = [
  { id: 'fd-fill', type: 'fill', filter: ['all', ['==', '$type', 'Polygon']], paint: { 'fill-color': colour, 'fill-opacity': ['case', isSev, 0, ['==', ['get', 'active'], 'true'], 0.6, 0.45] } },
  { id: 'fd-line', type: 'line', filter: ['all', ['==', '$type', 'Polygon']], layout: { 'line-join': 'round' },
    paint: { 'line-color': ['case', isSev, '#111111', colour], 'line-width': ['case', ['==', ['get', 'active'], 'true'], 3.5, isSev, 3, 2] } },
  { id: 'fd-drawing-line', type: 'line', filter: ['all', ['==', '$type', 'LineString']], paint: { 'line-color': '#2f5fe0', 'line-width': 2, 'line-dasharray': [2, 1.5] } },
  { id: 'fd-vertex-halo', type: 'circle', filter: ['all', ['==', 'meta', 'vertex'], ['==', '$type', 'Point']], paint: { 'circle-radius': 6, 'circle-color': '#ffffff' } },
  { id: 'fd-vertex', type: 'circle', filter: ['all', ['==', 'meta', 'vertex'], ['==', '$type', 'Point']], paint: { 'circle-radius': 4, 'circle-color': '#2f5fe0' } },
  { id: 'fd-midpoint', type: 'circle', filter: ['all', ['==', 'meta', 'midpoint'], ['==', '$type', 'Point']], paint: { 'circle-radius': 3, 'circle-color': '#2f5fe0', 'circle-opacity': 0.7 } }
];
// "static": shapes are shown but cannot be clicked or dragged (used while drawing freehand, so a drag that
// starts on an existing shape draws instead of moving it)
const StaticMode = { onSetup() { this.setActionableState(); return {}; }, toDisplayFeatures(state, geojson, display) { display(geojson); } };
const draw = new MapboxDraw({ displayControlsDefault: false, userProperties: true, styles: DRAW_STYLES, modes: { ...MapboxDraw.modes, static: StaticMode } });
map.addControl(draw);
const EMPTY = { type: 'FeatureCollection', features: [] };

map.on('load', () => {
  const below = 'fd-fill.cold';   // HOCO guidance goes under the drawing
  map.addSource('guide', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'guide-fill', type: 'fill', source: 'guide', paint: { 'fill-color': ['coalesce', ['get', 'fill'], '#94a3b8'], 'fill-opacity': 0.5 } }, map.getLayer(below) ? below : undefined);
  // HOCO as category lines (default): drawn above your shapes so they stay readable, with a dark edge and a label
  map.addSource('guide-cat', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'guide-cat-edge', type: 'line', source: 'guide-cat', layout: { 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 4.2, 'line-opacity': 0.85 } });
  map.addLayer({ id: 'guide-cat-line', type: 'line', source: 'guide-cat', layout: { 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 2.2, 'line-dasharray': [2.6, 1.3] } });
  map.addLayer({ id: 'guide-cat-label', type: 'symbol', source: 'guide-cat', layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['get', 'label'], 'text-size': 11.5, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'], 'text-keep-upright': true, 'text-max-angle': 35 },
    paint: { 'text-color': '#0b1220', 'text-halo-color': '#ffffff', 'text-halo-width': 2 } });
  map.addSource('prev', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'prev-line', type: 'line', source: 'prev', paint: { 'line-color': ['get', 'c'], 'line-width': 2, 'line-dasharray': [1.5, 1.5], 'line-opacity': 0.9 } });
  map.addSource('strikes', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'strikes', type: 'circle', source: 'strikes', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 1.4, 8, 3], 'circle-color': '#ffd400', 'circle-stroke-color': '#3d2c00', 'circle-stroke-width': 0.4 } });
  // coasts and borders over everything coloured, so the land is always clear while drawing
  const dark = document.documentElement.dataset.theme === 'dark', edge = dark ? 'rgba(236,241,248,0.8)' : 'rgba(10,14,22,0.92)';
  map.addSource('fd-ref', { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' });
  const sym = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
  map.addLayer({ id: 'fd-coast', type: 'line', source: 'fd-ref', 'source-layer': 'water', layout: { 'line-join': 'round' },
    paint: { 'line-color': edge, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.8, 6, 1.2, 9, 1.7] } }, sym);
  map.addLayer({ id: 'fd-borders', type: 'line', source: 'fd-ref', 'source-layer': 'admin', filter: ['all', ['<=', ['get', 'admin_level'], 1], ['!=', ['get', 'maritime'], true], ['!=', ['get', 'maritime'], 'true']],
    layout: { 'line-join': 'round' }, paint: { 'line-color': edge, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.6, 8, 1.3] } }, sym);
  map.addSource('freehand', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'freehand', type: 'line', source: 'freehand', paint: { 'line-color': '#2f5fe0', 'line-width': 2.5 } });
  setTool(S.tool);
});

// Finished, valid shapes only. While drawing, gl-draw also lists the shape in progress (sometimes with no
// points yet); checks, undo history and autosave must never see it.
const goodRing = (r) => Array.isArray(r) && r.length >= 4 && r.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
const goodGeom = (g) => g?.type === 'Polygon' ? g.coordinates?.length > 0 && g.coordinates.every(goodRing)
  : g?.type === 'MultiPolygon' ? g.coordinates?.length > 0 && g.coordinates.every(poly => poly?.length > 0 && poly.every(goodRing)) : false;
// gl-draw does not say which shape is in progress: it is the one it adds on entering draw_polygon
function startPolygon() { draw.changeMode('draw_polygon'); S.drawingId = draw.getAll().features.at(-1)?.id ?? null; }
const drawingId = () => draw.getMode() === 'draw_polygon' ? S.drawingId : null;
const features = () => { const skip = drawingId(); return draw.getAll().features.filter(f => f.id !== skip && goodGeom(f.geometry)); };
const decorate = (f, rank) => ({ ...f, properties: { ...f.properties, rank, color: colorOf(rank) } });
// Lower categories underneath, severe outlines on top (gl-draw draws in feature order).
const sortStack = (list) => list.slice().sort((a, b) => (a.properties.rank || 9) - (b.properties.rank || 9));
// Replace every shape. gl-draw must not be holding a shape when its list is swapped (a half-drawn polygon or
// a selection pointing at a removed shape broke its rendering), so drop those first.
function setFeatures(list, { record = true } = {}) {
  const mode = draw.getMode();
  if (mode === 'draw_polygon') { S.cancelling = true; try { draw.trash(); } finally { S.cancelling = false; } }   // abandon the half-drawn shape
  if (draw.getMode() !== 'static' && (draw.getMode() !== 'simple_select' || draw.getSelectedIds().length)) draw.changeMode('simple_select', { featureIds: [] });
  draw.set({ type: 'FeatureCollection', features: sortStack(list.filter(f => goodGeom(f.geometry)).map(f => decorate({ type: 'Feature', id: f.id, geometry: f.geometry, properties: {} }, f.properties.rank))) });
  if (mode === 'draw_polygon' || (S.tool === 'polygon' && mode !== 'static')) setTimeout(() => { if (S.tool === 'polygon' && draw.getMode() !== 'draw_polygon') startPolygon(); }, 0);
  if (record) commit();
}
// Undo/redo: snapshots of every shape after each change.
const snapshot = () => JSON.stringify(features().map(f => ({ geometry: f.geometry, properties: { rank: f.properties.rank } })));
function commit() {
  const s = snapshot(); if (S.history.at(-1) === s) return;
  S.history.push(s); if (S.history.length > 120) S.history.shift(); S.future = [];
  changed();
}
function restore(s) { setFeatures(JSON.parse(s).map(f => ({ type: 'Feature', ...f })), { record: false }); changed(); }
function undo() { if (S.history.length < 2) return; S.future.push(S.history.pop()); restore(S.history.at(-1)); }
function redo() { if (!S.future.length) return; const s = S.future.pop(); S.history.push(s); restore(s); }
map.on('draw.create', (e) => {
  if (S.cancelling) return;
  for (const f of e.features) { draw.setFeatureProperty(f.id, 'rank', S.rank); draw.setFeatureProperty(f.id, 'color', colorOf(S.rank)); }
  // gl-draw is still finishing the shape here: re-stack once it has settled
  setTimeout(() => setFeatures(features()), 0);
});
map.on('draw.update', commit);
map.on('draw.delete', commit);
map.on('draw.selectionchange', (e) => {
  // Picking a category while shapes are selected changes their category; show the selected one's category.
  const sel = e.features.filter(f => /Polygon/.test(f.geometry.type));
  if (sel.length === 1) markRank(sel[0].properties.rank ?? S.rank);
});

// ---------------------------------------------------------------- tools
function markRank(r) { document.querySelectorAll('.fd-cat').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.rank === r))); }
function setRank(r) {
  S.rank = r; markRank(r);
  const sel = draw.getSelected().features.filter(f => /Polygon/.test(f.geometry.type));
  if (sel.length) { sel.forEach(f => { draw.setFeatureProperty(f.id, 'rank', r); draw.setFeatureProperty(f.id, 'color', colorOf(r)); }); setFeatures(features()); toast(`Changed to ${r ? MANUAL_CATS[r].title : 'severe outline'}`); }
}
$('fdCats').innerHTML = [1, 2, 3, 4, 5].map(r => `<button class="fd-cat" data-rank="${r}" style="--c:${MANUAL_CATS[r].color}" aria-pressed="false" title="${MANUAL_CATS[r].title} (key ${r})">${MANUAL_CATS[r].short}</button>`).join('') +
  `<button class="fd-cat" data-rank="0" aria-pressed="false" title="Severe outline (key S): severe weather possible">SEVERE</button>`;
$('fdCats').onclick = (e) => { const b = e.target.closest('[data-rank]'); if (b) setRank(+b.dataset.rank); };
markRank(S.rank);
$('fdKey').innerHTML = [1, 2, 3, 4, 5].map(r => `<span><i style="background:${MANUAL_CATS[r].color}"></i>${MANUAL_CATS[r].title}</span>`).join('') + `<span><i style="border:2.5px solid currentColor"></i>Severe</span><span><i style="border:2px dashed currentColor"></i>Previous version</span>`;

function hint(msg) { const h = $('fdHint'); h.textContent = msg || ''; h.classList.toggle('hidden', !msg); }
function setTool(t) {
  S.tool = t;
  document.querySelectorAll('.fd-tool[data-tool]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
  if (!map.loaded() && !map.isStyleLoaded()) return;
  map.dragPan[t === 'freehand' ? 'disable' : 'enable']();
  map.getCanvas().style.cursor = t === 'freehand' ? 'crosshair' : '';
  if (t === 'polygon') { if (draw.getMode() !== 'draw_polygon') startPolygon(); hint('Click to add points, double-click (or click the first point) to finish.'); }
  else if (t === 'freehand') { if (draw.getMode() === 'draw_polygon') draw.trash(); draw.changeMode('static'); hint('Hold and drag to draw a shape. Release to finish.'); }
  else { if (draw.getMode() === 'draw_polygon') draw.trash(); draw.changeMode('simple_select'); hint('Click a shape to select it; double-click to move its points. Pick a category to recolour the selection.'); }
}
document.querySelectorAll('.fd-tool[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
$('fdDelete').onclick = () => { const ids = draw.getSelectedIds(); if (!ids.length) return toast('Select a shape first (Edit tool).'); draw.delete(ids); commit(); };
$('fdUndo').onclick = undo; $('fdRedo').onclick = redo;

// Freehand drawing: drag on the map, simplified to ~1 km on release.
let fh = null;
function fhStart(e) {
  if (S.tool !== 'freehand' || (e.originalEvent?.button ?? 0) !== 0) return;
  e.preventDefault(); fh = [[e.lngLat.lng, e.lngLat.lat]];
}
function fhMove(e) { if (!fh) return; fh.push([e.lngLat.lng, e.lngLat.lat]); map.getSource('freehand')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: fh } }); }
function fhEnd() {
  if (!fh) return; const pts = fh; fh = null; map.getSource('freehand')?.setData(EMPTY);
  if (pts.length < 6) return;
  let poly = turf.polygon([[...pts, pts[0]]]);
  poly = turf.simplify(poly, { tolerance: 0.008, highQuality: true });
  // take out hand jitter straight away (gentler than Tidy: wobbles under ~10 km)
  try { poly = turf.simplify(turf.polygon([smoothRing(poly.geometry.coordinates[0], { min: 4, max: 12, frac: 90 })]), { tolerance: 0.004, highQuality: true }); } catch (e) { /* keep unsmoothed */ }
  const parts = turf.kinks(poly).features.length ? turf.unkinkPolygon(poly).features : [poly];
  const add = parts.filter(p => turf.area(p) > 5e6).map(p => ({ type: 'Feature', geometry: p.geometry, properties: { rank: S.rank } }));
  if (!add.length) return;
  setFeatures([...features(), ...add]);
}
map.on('mousedown', fhStart); map.on('mousemove', fhMove); map.on('mouseup', fhEnd);
map.on('touchstart', fhStart); map.on('touchmove', fhMove); map.on('touchend', fhEnd);

// Tidy: merge overlapping shapes of one category, smooth the outlines, make each category contain the
// higher ones with a margin, fill small holes and drop slivers under 30 km².
function unionAll(list) {
  let acc = null;
  for (const f of list) { try { acc = acc ? turf.union(acc, f) : turf.feature(f.geometry); } catch (e) { /* skip broken shape */ } }
  return acc;
}
const pieces = (f) => !f ? [] : f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
// Smooth a ring the way a forecaster would redraw it: walk the outline in ~3 km steps and average each point
// with its neighbours (Gaussian, ~1/40 of the outline, 8–30 km). Wobbles shorter than that disappear; the
// overall shape stays.
function smoothRing(ring, { min = 8, max = 30, frac = 40 } = {}) {
  const lat0 = ring.reduce((a, p) => a + p[1], 0) / ring.length, kx = 111.32 * Math.cos(lat0 * Math.PI / 180), ky = 110.57;
  const xy = ring.map(([x, y]) => [x * kx, y * ky]);
  let per = 0; for (let i = 1; i < xy.length; i++) per += Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]);
  if (per < 30) return ring;
  const step = Math.max(1.5, per / 1500), pts = [];
  for (let i = 1, carry = 0; i < xy.length; i++) {                     // resample at an even step
    const [ax, ay] = xy[i - 1], [bx, by] = xy[i], len = Math.hypot(bx - ax, by - ay);
    let t = carry; while (t < len) { pts.push([ax + (bx - ax) * t / len, ay + (by - ay) * t / len]); t += step; } carry = t - len;
  }
  const n = pts.length; if (n < 8) return ring;
  const sigma = Math.min(max, Math.max(min, per / frac)) / step, half = Math.min(Math.floor(n / 2) - 1, Math.ceil(sigma * 2.5));
  const w = []; for (let k = -half; k <= half; k++) w.push(Math.exp(-(k * k) / (2 * sigma * sigma)));
  const wsum = w.reduce((a, b) => a + b, 0), out = [];
  for (let i = 0; i < n; i++) {
    let sx = 0, sy = 0;
    for (let k = -half; k <= half; k++) { const p = pts[(i + k + n) % n], wk = w[k + half]; sx += p[0] * wk; sy += p[1] * wk; }
    out.push([sx / wsum / kx, sy / wsum / ky]);
  }
  return [...out, out[0]];
}
const smoothPolys = (f, holeKm2) => {
  const out = [];
  for (const poly of pieces(f)) {
    const rings = [poly[0], ...poly.slice(1).filter(h => turf.area(turf.polygon([h])) > holeKm2 * 1e6)];   // fill small holes
    try {
      let p = turf.polygon(rings.map(smoothRing));
      if (turf.kinks(p).features.length) p = unionAll(turf.unkinkPolygon(p).features) || p;
      out.push(p);
    } catch (e) { out.push(turf.polygon(poly)); }
  }
  return out;
};
const buf = (f, km) => { try { return f && turf.buffer(f, km, { units: 'kilometers', steps: 12 }) || null; } catch (e) { return null; } };
// One category: close notches narrower than ~30 km, then smooth the outline.
function cleanShape(f) {
  if (!f) return null;
  const g = buf(buf(f, 15), -15) || f;
  const parts = smoothPolys(g, 1500);
  return parts.length ? unionAll(parts) : null;
}
function tidyFeatures(list) {
  const by = {}; for (const f of list) (by[f.properties.rank] ||= []).push(f);
  // From High down: smooth each drawn category, then make it hold the higher ones with a ~10 km margin, so
  // lower outlines run around the higher ones instead of along them. Categories you haven't drawn are not invented.
  const out = []; let carry = null;
  const keep = (f, rank) => { for (const c of pieces(f)) { try { const p = turf.simplify(turf.polygon(c), { tolerance: 0.006, highQuality: true }); if (turf.area(p) > 3e7) out.push({ type: 'Feature', geometry: p.geometry, properties: { rank } }); } catch (e) { /* skip */ } } };
  for (let r = 5; r >= 1; r--) {
    if (!by[r]?.length) continue;
    let m = cleanShape(unionAll(by[r]));
    if (carry) m = unionAll([m, buf(carry, 10) || carry].filter(Boolean));
    if (!m) continue;
    carry = m; keep(m, r);
  }
  keep(cleanShape(unionAll(by[0] || [])), 0);   // severe outline: smoothed, not nested
  return out;
}
$('fdTidy').onclick = () => { const before = features().length; setFeatures(tidyFeatures(features())); toast(`Tidied: ${before} → ${features().length} shapes. Undo if you prefer the old ones.`); };

// ---------------------------------------------------------------- validity
function today() { return ukDayKey(new Date()); }
function applyWindow() {
  const day = $('fdDay').value; if (!day || S.win === 'custom') return;
  const h = S.win === '12' ? '12:00' : '06:00', e = S.win === '12' ? '11:59' : '05:59';
  $('fdFrom').value = `${day}T${h}`; $('fdTo').value = `${addDaysKey(day, 1)}T${e}`;
}
function markWin(w) { S.win = w; document.querySelectorAll('[data-win]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.win === w))); }
document.querySelectorAll('[data-win]').forEach(b => b.onclick = () => { markWin(b.dataset.win); applyWindow(); changed(); });
$('fdDay').onchange = () => { if (S.win === 'custom') markWin('06'); applyWindow(); changed(); loadGuide(); };
for (const id of ['fdFrom', 'fdTo']) $(id).onchange = () => { markWin('custom'); const d = outlookDay({ validFrom: $('fdFrom').value, validTo: $('fdTo').value }); if (d) $('fdDay').value = d; changed(); loadGuide(); };
function setValidity(from, to) {
  $('fdFrom').value = from || ''; $('fdTo').value = to || '';
  const d = outlookDay({ validFrom: from, validTo: to }); $('fdDay').value = d || '';
  markWin(/T06:00$/.test(from || '') && /T05:59$/.test(to || '') ? '06' : /T12:00$/.test(from || '') && /T11:59$/.test(to || '') ? '12' : 'custom');
}

// ---------------------------------------------------------------- discussion
$('fdSections').innerHTML = SECTIONS.map(s => `<button data-sec="${s}">${s}</button>`).join('') + '<button data-sec="__stamp">Time stamp</button>';
$('fdSections').onclick = (e) => {
  const b = e.target.closest('[data-sec]'); if (!b) return;
  const t = $('fdText'), now = new Date();
  const ins = b.dataset.sec === '__stamp' ? `${pad(+ukParts(now).day)}/${ukParts(now).month}/${ukParts(now).year} ${hhmm(now)} ${ukZone(now)}` : `${t.value && !t.value.endsWith('\n\n') ? (t.value.endsWith('\n') ? '\n' : '\n\n') : ''}${b.dataset.sec.toUpperCase()}: `;
  const a = t.selectionStart ?? t.value.length; t.value = t.value.slice(0, a) + ins + t.value.slice(t.selectionEnd ?? a); t.focus(); t.selectionStart = t.selectionEnd = a + ins.length; changed();
};
$('fdText').oninput = changed; $('fdChange').oninput = changed;

// ---------------------------------------------------------------- outlook list
function docTime(d) { return new Date(d.issuedAt || d.updatedAt || d.createdAt || 0); }
const isDraft = (d) => !!d.isDraft;
function renderList() {
  const rows = [...S.docs.entries()].map(([id, d]) => ({ id, d, day: outlookDay(d) || '0000-00-00' }))
    .filter(({ d }) => S.filter === 'all' || (S.filter === 'draft' ? isDraft(d) : !isDraft(d)))
    .sort((a, b) => b.day.localeCompare(a.day) || (Number(b.d.issueVersion) || 0) - (Number(a.d.issueVersion) || 0) || docTime(b.d) - docTime(a.d));
  let html = '', last = '';
  for (const { id, d, day } of rows.slice(0, 160)) {
    if (day !== last) { last = day; html += `<div class="fd-day">${day === '0000-00-00' ? 'No validity' : nice(new Date(day + 'T12:00:00Z'), { year: 'numeric' })}</div>`; }
    const r = Number(d.maxRiskRank) || 0, c = MANUAL_CATS[r];
    const tag = isDraft(d) ? '<span class="fd-tag draft">DRAFT</span>' : d.isActive === false ? '<span class="fd-tag old">HIDDEN</span>' : '<span class="fd-tag live">LIVE</span>';
    html += `<button class="fd-item" data-id="${id}" aria-current="${S.cur?.id === id}"><i style="background:${c ? c.color : '#e5e7eb'}">${c ? c.short : '–'}</i><span><b>v${Number(d.issueVersion) || 1} · ${hhmm(docTime(d))}</b><small>${esc(d.forecaster || '')}${d.changeNote ? ' · ' + esc(d.changeNote) : ''}</small></span>${tag}</button>`;
  }
  $('fdItems').innerHTML = html || '<p class="muted" style="padding:10px">No outlooks yet.</p>';
}
$('fdItems').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b && confirmDiscard()) open(b.dataset.id); };
document.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { S.filter = b.dataset.filter; document.querySelectorAll('[data-filter]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); renderList(); });
function confirmDiscard() { return !S.dirty || confirm('You have unsaved changes. Discard them?'); }

// ---------------------------------------------------------------- open / new
function geoFromDoc(d) {
  let g = d.geoJSON; try { g = typeof g === 'string' ? JSON.parse(g || '{}') : g || {}; } catch (e) { g = {}; }
  return (g.features || []).filter(f => f?.geometry && /Polygon/.test(f.geometry.type)).map(f => ({ type: 'Feature', geometry: f.geometry, properties: { rank: rankOfProps(f.properties) } }));
}
function load({ feats = [], from = '', to = '', text = '', change = '' }) {
  setFeatures(feats, { record: false }); S.history = [snapshot()]; S.future = [];
  setValidity(from, to); $('fdText').value = text; $('fdChange').value = change;
}
function startNew() {
  S.cur = null;
  const now = new Date(), day = +ukParts(now).hour >= 12 ? addDaysKey(today(), 1) : today();
  load({ from: `${day}T06:00`, to: `${addDaysKey(day, 1)}T05:59` });
  S.dirty = false; renderAll(); loadGuide(); setTool('polygon');
}
function open(id) {
  const d = S.docs.get(id); if (!d) return;
  S.cur = { id, data: d };
  load({ feats: geoFromDoc(d), from: d.validFrom, to: d.validTo, text: d.description || '', change: '' });
  S.dirty = false; renderAll(); loadGuide(); setTool('edit');
  const all = features(); if (all.length) { const b = turf.bbox({ type: 'FeatureCollection', features: all }); map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 80, maxZoom: 7, duration: 600 }); }
}
$('fdNew').onclick = () => { if (confirmDiscard()) startNew(); };

// ---------------------------------------------------------------- previous version and versions
function publishedFor(day, exceptId) {
  return [...S.docs.entries()].filter(([id, d]) => id !== exceptId && !isDraft(d) && d.isActive !== false && outlookDay(d) === day)
    .sort((a, b) => (Number(a[1].issueVersion) || 0) - (Number(b[1].issueVersion) || 0) || docTime(a[1]) - docTime(b[1]));
}
// The version this work replaces: the outlook being updated, or the latest published one for the day.
function previousVersion() {
  const day = $('fdDay').value; if (!day) return null;
  if (S.cur && !isDraft(S.cur.data)) return S.cur;
  const list = publishedFor(day, S.cur?.id); const last = list.at(-1);
  return last ? { id: last[0], data: last[1] } : null;
}
async function nextVersion(from, to, exceptId) {
  const snap = await getDocs(query(collection(db, 'forecasts_v2'), where('validFrom', '==', from)));
  let max = 0; snap.forEach(s => { const d = s.data(); if (s.id !== exceptId && !d.isDraft && String(d.validTo) === String(to)) max = Math.max(max, Number(d.issueVersion) || 1); });
  return max + 1;
}
function renderPrev() {
  const src = map.getSource('prev'); if (!src) return;
  const p = $('fdPrevOn').checked ? previousVersion() : null;
  const show = p && !(S.cur && p.id === S.cur.id && !S.dirty);
  src.setData(show ? { type: 'FeatureCollection', features: geoFromDoc(p.data).map(f => ({ ...f, properties: { c: f.properties.rank ? MANUAL_CATS[f.properties.rank].color : '#111111' } })) } : EMPTY);
}
$('fdPrevOn').onchange = renderPrev;

// ---------------------------------------------------------------- checks
function checks() {
  const out = [], add = (kind, text) => out.push({ kind, text });
  const from = ukTime($('fdFrom').value), to = ukTime($('fdTo').value), feats = features();
  if (!from || !to) add('bad', 'Set when the outlook is valid from and to.');
  else if (to <= from) add('bad', 'The end of the validity is before the start.');
  else {
    const h = (to - from) / 36e5;
    add(h >= 6 && h <= 36 ? 'ok' : 'warn', `Valid ${nice(from, { hour: '2-digit', minute: '2-digit' })} → ${nice(to, { hour: '2-digit', minute: '2-digit' })} (${Math.round(h)} h)${h < 6 || h > 36 ? ' — unusual length' : ''}`);
    if (to < new Date()) add('warn', 'This window has already ended.');
  }
  const cats = feats.filter(f => f.properties.rank > 0);
  if (!cats.length) add('bad', 'Draw at least one category area.');
  else {
    const top = Math.max(...cats.map(f => f.properties.rank));
    add('ok', `${cats.length} area${cats.length > 1 ? 's' : ''}, highest ${MANUAL_CATS[top].title}${feats.some(f => f.properties.rank === 0) ? ' + severe outline' : ''}`);
  }
  if (feats.some(f => { try { return turf.kinks(f).features.length > 0; } catch (e) { return true; } })) add('bad', 'A shape crosses over itself. Redraw it, or use Edit to move its points.');
  // nesting: each category should sit inside the one below it
  for (let r = 2; r <= 5; r++) {
    const inner = cats.filter(f => f.properties.rank === r); if (!inner.length) continue;
    const outer = unionAll(cats.filter(f => f.properties.rank === r - 1 || f.properties.rank > r - 1 && f.properties.rank < r));
    let outside = 0, total = 0;
    for (const f of inner) { let a = 0; try { a = turf.area(f); } catch (e) { continue; } total += a; try { const d = outer ? turf.difference(f, outer) : f; outside += d ? turf.area(d) : 0; } catch (e) { /* ignore */ } }
    if (!outer) add('warn', `There is ${MANUAL_CATS[r].title} but no ${MANUAL_CATS[r - 1].title} around it.`);
    else if (outside > total * 0.03) add('warn', `${MANUAL_CATS[r].title} sticks out of ${MANUAL_CATS[r - 1].title}. Tidy fixes this.`);
  }
  if (feats.length) { const b = (() => { try { return turf.bbox({ type: 'FeatureCollection', features: feats }); } catch (e) { return [0, 50, 0, 55]; } })(); if (b[0] < GB_BOX[0] || b[2] > GB_BOX[2] || b[1] < GB_BOX[1] || b[3] > GB_BOX[3]) add('warn', 'Some shapes reach well beyond Great Britain.'); }
  const words = ($('fdText').value.match(/\S+/g) || []).length;
  add(words >= 30 ? 'ok' : 'warn', words ? `${words} words of discussion${words < 30 ? ' — a little short' : ''}` : 'No written discussion yet.');
  if (isUpdate() && !$('fdChange').value.trim()) add('warn', 'Say what changed in this update.');
  return out;
}
function isUpdate() { return !!previousVersion(); }

// ---------------------------------------------------------------- render
let changeTimer;
function changed() {
  if (S.history.length) S.dirty = true;
  clearTimeout(changeTimer); changeTimer = setTimeout(() => { renderAll(); autosave(); }, 150);
}
async function renderAll() {
  const d = S.cur?.data, prev = previousVersion(), day = $('fdDay').value;
  const dayTxt = day ? nice(new Date(day + 'T12:00:00Z')) : 'no day set';
  $('fdMode').innerHTML = !S.cur ? `<b>New outlook</b> for ${dayTxt}${S.dirty ? ' · not saved yet' : ''}${prev ? `<br><span class="muted">v${prev.data.issueVersion || 1} is already published for this day, so this will be an update.</span>` : ''}`
    : isDraft(d) ? `<b>Draft v${d.issueVersion || 1}</b> for ${dayTxt} · saved ${hhmm(new Date(d.updatedAt || d.createdAt))}${S.dirty ? ' · unsaved changes' : ''}`
    : `<b>Published v${d.issueVersion || 1}</b> for ${dayTxt} · issued ${hhmm(docTime(d))}${S.dirty ? ' · edited' : ''}<br><span class="muted">Change the map or text, then publish an update, or correct this version in place.</span>`;
  $('fdUpdateSec').classList.toggle('hidden', !isUpdate());
  const words = ($('fdText').value.match(/\S+/g) || []).length; $('fdWords').textContent = `${words} word${words === 1 ? '' : 's'}`;
  let list; try { list = checks(); } catch (e) { console.warn('Forecast Desk checks:', e); list = [{ kind: 'warn', text: 'Could not check the shapes; try Tidy.' }]; }
  $('fdChecks').innerHTML = list.map(c => `<li class="${c.kind}">${esc(c.text)}</li>`).join('');
  const blocked = list.some(c => c.kind === 'bad') || S.busy;
  $('fdPublish').disabled = blocked;
  $('fdPublish').textContent = isUpdate() ? `Publish update (v${(Number(prev?.data.issueVersion) || 1) + 1})` : 'Publish v1';
  $('fdCorrect').classList.toggle('hidden', !(S.cur && !isDraft(d)));
  $('fdCorrect').disabled = S.busy || !S.dirty;
  $('fdDeleteDraft').classList.toggle('hidden', !(S.cur && isDraft(d)));
  $('fdSaveDraft').disabled = S.busy;
  $('fdPreview').disabled = !S.cur;
  $('fdPreview').title = S.cur ? 'Open this outlook in HOCO exactly as readers will see it (with radar and strikes)' : 'Save a draft first';
  $('fdUndo').disabled = S.history.length < 2; $('fdRedo').disabled = !S.future.length;
  renderList(); renderPrev();
}

// ---------------------------------------------------------------- autosave (this browser only)
function autosave() {
  try { if (!S.dirty) return localStorage.removeItem(AUTOSAVE);
    localStorage.setItem(AUTOSAVE, JSON.stringify({ at: Date.now(), cur: S.cur?.id || null, feats: features().map(f => ({ type: 'Feature', geometry: f.geometry, properties: { rank: f.properties.rank } })), from: $('fdFrom').value, to: $('fdTo').value, text: $('fdText').value, change: $('fdChange').value })); } catch (e) { /* storage full */ }
}
function restoreAutosave() {
  try {
    const a = JSON.parse(localStorage.getItem(AUTOSAVE) || 'null'); if (!a || Date.now() - a.at > 3 * 864e5) return false;
    if (a.cur && S.docs.has(a.cur)) S.cur = { id: a.cur, data: S.docs.get(a.cur) }; else S.cur = null;
    load(a); S.dirty = true; renderAll(); loadGuide();
    toast(`Restored your unsaved work from ${hhmm(new Date(a.at))}.`, 5000); return true;
  } catch (e) { return false; }
}

// ---------------------------------------------------------------- saving
function outlookGeo() {
  return { type: 'FeatureCollection', features: sortStack(features()).map(f => { const r = f.properties.rank; return { type: 'Feature', geometry: f.geometry, properties: { risk: CAT_LABEL[r], color: colorOf(r), rank: r, severe: r === 0, isSevere: r === 0 } }; }) };
}
const forecasterName = () => (S.user?.email || 'Forecast Desk').split('@')[0].replace(/[._-]+/g, ' ');
function baseFields() {
  const g = outlookGeo();
  return { geoJSON: JSON.stringify(g), validFrom: $('fdFrom').value, validTo: $('fdTo').value, description: $('fdText').value,
    authorEmail: S.user.email, authorUid: S.user.uid, forecaster: forecasterName(), maxRiskRank: Math.max(0, ...g.features.map(f => f.properties.rank)) };
}
async function run(label, fn) {
  if (S.busy) return; S.busy = true; status(label + '…'); renderAll();
  try { await fn(); } catch (e) { console.error(e); status(e.message || 'Something went wrong', 'bad'); toast(e.message || 'Something went wrong', 6000); }
  finally { S.busy = false; renderAll(); }
}
function select(id, data) { S.docs.set(id, data); S.cur = { id, data }; S.dirty = false; S.history = [snapshot()]; S.future = []; autosave(); }

$('fdSaveDraft').onclick = () => run('Saving draft', async () => {
  const now = new Date().toISOString(), f = baseFields();
  if (S.cur && isDraft(S.cur.data)) {
    const upd = { ...f, updatedAt: now, changeNote: $('fdChange').value.trim() };
    await updateDoc(doc(db, 'forecasts_v2', S.cur.id), upd); select(S.cur.id, { ...S.cur.data, ...upd });
  } else {
    const v = await nextVersion(f.validFrom, f.validTo);
    const data = { ...f, isActive: false, isDraft: true, importedByKml: false, issuedAt: now, issueVersion: v, updatedAt: now, createdAt: now,
      changeNote: $('fdChange').value.trim(), basedOn: S.cur && !isDraft(S.cur.data) ? S.cur.id : null };
    const r = await addDoc(collection(db, 'forecasts_v2'), data); select(r.id, data);
  }
  status(`Draft saved at ${hhmm(new Date())}`, 'ok'); toast('Draft saved. Readers can’t see drafts.');
});

function withUpdateNote(text, note, at) {
  if (!note) return text;
  const p = ukParts(at), head = `UPDATE: ${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute} ${ukZone(at)}\n${note}`;
  return text.startsWith(head) ? text : `${head}\n\n${text}`;
}
$('fdPublish').onclick = () => {
  const list = checks(), warns = list.filter(c => c.kind === 'warn');
  if (list.some(c => c.kind === 'bad')) return toast('Fix the red items first.');
  if (warns.length && !confirm(`Publish anyway?\n\n${warns.map(w => '• ' + w.text).join('\n')}`)) return;
  run('Publishing', async () => {
    const now = new Date(), iso = now.toISOString(), f = baseFields(), note = $('fdChange').value.trim();
    const v = await nextVersion(f.validFrom, f.validTo, S.cur && isDraft(S.cur.data) ? S.cur.id : null);
    const data = { ...f, description: withUpdateNote(f.description, isUpdate() ? note : '', now), isActive: true, isDraft: false,
      issuedAt: iso, issueVersion: v, updatedAt: iso, createdAt: iso, changeNote: isUpdate() ? note : '',
      basedOn: S.cur && !isDraft(S.cur.data) ? S.cur.id : (S.cur?.data.basedOn || previousVersion()?.id || null) };
    let id;
    if (S.cur && isDraft(S.cur.data)) { id = S.cur.id; await updateDoc(doc(db, 'forecasts_v2', id), data); }
    else id = (await addDoc(collection(db, 'forecasts_v2'), data)).id;
    select(id, { ...(S.cur?.data || {}), ...data }); $('fdText').value = data.description; $('fdChange').value = '';
    status(`Published v${v} at ${hhmm(now)}`, 'ok'); toast(`Published v${v}. It is live on HOCO now.`, 5000);
    if ($('fdPosterOnPublish').checked) savePoster(id, data).catch(e => { console.warn(e); toast('Published, but the poster could not be saved: ' + e.message, 6000); });
  });
};
$('fdCorrect').onclick = () => {
  if (!S.cur || isDraft(S.cur.data)) return;
  if (!confirm(`Correct v${S.cur.data.issueVersion || 1} in place? Readers see the change straight away, without a new version.`)) return;
  run('Saving correction', async () => {
    const now = new Date().toISOString(), upd = { ...baseFields(), updatedAt: now };
    await updateDoc(doc(db, 'forecasts_v2', S.cur.id), upd); select(S.cur.id, { ...S.cur.data, ...upd });
    status(`v${S.cur.data.issueVersion || 1} corrected at ${hhmm(new Date())}`, 'ok'); toast('Correction saved.');
  });
};
$('fdDeleteDraft').onclick = () => {
  if (!S.cur || !isDraft(S.cur.data) || !confirm('Delete this draft? This cannot be undone.')) return;
  run('Deleting draft', async () => { await deleteDoc(doc(db, 'forecasts_v2', S.cur.id)); S.docs.delete(S.cur.id); S.dirty = false; startNew(); toast('Draft deleted.'); });
};
$('fdPreview').onclick = () => {
  if (!S.cur) return;
  if (S.dirty) toast('Preview shows the last saved version. Save first to include your latest changes.', 5000);
  window.open(`./?region=England&view=manual&previewOutlook=${encodeURIComponent(S.cur.id)}`, '_blank', 'noopener');
};

// ---------------------------------------------------------------- poster
async function posterCanvas(data) {
  const g = outlookGeo(); if (!g.features.length) throw Error('Draw the outlook first.');
  return renderPoster({ mapboxgl, geo: g, cats: MANUAL_CATS, validFrom: ukTime(data.validFrom), validTo: ukTime(data.validTo), issuedAt: new Date(data.issuedAt || Date.now()), version: data.issueVersion || 1 });
}
const posterName = (data) => `handry-outlook-${outlookDay(data) || 'outlook'}-v${data.issueVersion || 1}.png`;
async function savePoster(id, data) {
  status('Saving poster…'); const c = await posterCanvas(data), r = ref(storage, `forecast-posters/${id}/${posterName(data)}`);
  await uploadString(r, c.toDataURL('image/png'), 'data_url'); const url = await getDownloadURL(r);
  await updateDoc(doc(db, 'forecasts_v2', id), { posterUrl: url, posterFileName: posterName(data), posterUpdatedAt: new Date().toISOString() });
  status('Poster saved', 'ok');
}
$('fdPoster').onclick = () => run('Drawing poster', async () => {
  const data = { validFrom: $('fdFrom').value, validTo: $('fdTo').value, issuedAt: S.cur?.data.issuedAt || new Date().toISOString(), issueVersion: S.cur?.data.issueVersion || (Number(previousVersion()?.data.issueVersion) || 0) + 1 };
  const c = await posterCanvas(data), a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = posterName(data); a.click();
  status('Poster downloaded', 'ok');
});

// ---------------------------------------------------------------- HOCO guidance and "start from HOCO"
const HOCO = 'https://firestore.googleapis.com/v1/projects/hoco-3b23e/databases/(default)/documents';
const hocoVal = f => f == null ? null : f.stringValue ?? f.booleanValue ?? f.timestampValue ?? (f.integerValue != null ? +f.integerValue : f.doubleValue ?? (f.mapValue ? Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, v]) => [k, hocoVal(v)])) : f.arrayValue ? (f.arrayValue.values || []).map(hocoVal) : null));
const hocoRuns = new Map(), hocoGeos = new Map();
const HOCO_BANDS = [[5, '#9fd8c4'], [10, '#66c2a4'], [15, '#b3e05a'], [20, '#fff200'], [30, '#ffb327'], [40, '#ff7f27'], [50, '#ff4127'], [60, '#e0182d'], [70, '#b0186b'], [80, '#8a2bbd'], [90, '#4b1fd1']];
const bandFill = (v) => { let c = null; for (const [m, f] of HOCO_BANDS) if (v >= m) c = f; return c; };
const issued = (r) => new Date(+String(r.id).replace(/^(AI-)?AUTO-/, '').split('-')[0]);
const regionOf = (r) => String(r.region || r.id).includes('Scotland') ? 'Scotland' : 'England';
// Every completed run of a product whose window starts on this UK day (Day 0 runs from that day, Day 1 and
// Day 2 runs from the days before), grouped by issue time so England and Scotland of one run go together.
async function hocoGroups(day, product) {
  const key = day + '|' + product; if (hocoRuns.has(key)) return hocoRuns.get(key);
  const prefix = product === 'ai' ? 'AI-AUTO-' : 'AUTO-', start = Date.parse(day + 'T00:00:00Z') - 3 * 864e5, end = Math.min(Date.now(), Date.parse(day + 'T00:00:00Z') + 1.5 * 864e5);
  const refv = s => ({ referenceValue: `projects/hoco-3b23e/databases/(default)/documents/hoco_requests/${s}` });
  const body = { structuredQuery: { from: [{ collectionId: 'hoco_requests' }], select: { fields: ['region', 'type', 'status', 'geojsonPath', 'geojsonUrl', 'validFrom', 'validTo', 'startTime', 'severity'].map(fieldPath => ({ fieldPath })) },
    where: { compositeFilter: { op: 'AND', filters: [{ fieldFilter: { field: { fieldPath: 'public' }, op: 'EQUAL', value: { booleanValue: true } } },
      { fieldFilter: { field: { fieldPath: '__name__' }, op: 'GREATER_THAN', value: refv(prefix + start) } }, { fieldFilter: { field: { fieldPath: '__name__' }, op: 'LESS_THAN', value: refv(prefix + end) } }] } },
    orderBy: [{ field: { fieldPath: '__name__' } }], limit: 1000 } };
  const res = await fetch(HOCO + ':runQuery', { method: 'POST', body: JSON.stringify(body) }); if (!res.ok) throw Error('HOCO runs unavailable (' + res.status + ')');
  const rows = (await res.json()).filter(x => x.document).map(x => ({ id: x.document.name.split('/').pop(), ...Object.fromEntries(Object.entries(x.document.fields || {}).map(([k, v]) => [k, hocoVal(v)])) }));
  const groups = new Map();
  for (const r of rows) {
    // older runs have no validFrom field, only startTime "DD/MM/YYYY HH:MM" (UTC)
    const m = /^(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d)/.exec(r.startTime || '');
    const start = r.validFrom ? new Date(r.validFrom) : m ? new Date(Date.UTC(+m[3], m[2] - 1, +m[1], +m[4], +m[5])) : null;
    if (r.status !== 'completed' || !(r.geojsonPath || r.geojsonUrl) || !start || ukDayKey(start) !== day) continue;
    if (!/^(England|Scotland|UK)/.test(r.region || 'UK')) continue;
    const t = issued(r), lead = +(/Day(\d)/.exec(r.id)?.[1] ?? 0), k = Math.round(t / 6e5) + '|' + lead;   // runs within 10 min = one issue
    if (!groups.has(k)) groups.set(k, { key: k, issued: t, lead, runs: [] });
    const g = groups.get(k), reg = regionOf(r), same = g.runs.findIndex(x => regionOf(x) === reg);
    if (same < 0) g.runs.push(r); else if (r.id > g.runs[same].id) g.runs[same] = r;   // a re-run replaces its region
  }
  const out = [...groups.values()].sort((a, b) => b.issued - a.issued || a.lead - b.lead);
  hocoRuns.set(key, out); return out;
}
async function hocoGeo(r) {
  if (hocoGeos.has(r.id)) return hocoGeos.get(r.id);
  // Signed geojsonUrl links expire after 7 days, so read by Storage path (taken from the old link if needed).
  let path = r.geojsonPath;
  if (!path && r.geojsonUrl) { try { const u = new URL(r.geojsonUrl); path = decodeURIComponent(u.hostname === 'firebasestorage.googleapis.com' ? u.pathname.split('/o/')[1] || '' : u.pathname.split('/').slice(2).join('/')); } catch (e) { /* keep url */ } }
  const res = await fetch(path ? `https://firebasestorage.googleapis.com/v0/b/hoco-3b23e.firebasestorage.app/o/${encodeURIComponent(path)}?alt=media` : r.geojsonUrl);
  if (!res.ok) throw Error('HOCO map unavailable (' + res.status + ')');
  const g = await res.json(); hocoGeos.set(r.id, g); return g;
}
const groupPolys = async (g) => (await Promise.all(g.runs.map(hocoGeo))).flatMap(x => x.features.filter(f => /Polygon/.test(f.geometry?.type)));
const peakOf = (polys) => polys.reduce((m, f) => Math.max(m, +f.properties?.risk || 0), 0);

// Ensemble: each run is put on a ~7 km grid over Great Britain (chance at each point = the highest band
// covering it), the ticked runs are averaged (or the highest taken), and the result is contoured back
// into HOCO bands.
const GRID = { west: -10.4, east: 5.6, south: 48.6, north: 60.4, dx: 0.11, dy: 0.065 };
GRID.nx = Math.round((GRID.east - GRID.west) / GRID.dx) + 1; GRID.ny = Math.round((GRID.north - GRID.south) / GRID.dy) + 1;
function rasterise(polys) {
  const { nx, ny } = GRID, out = new Float32Array(nx * ny);
  const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(nx, ny) : Object.assign(document.createElement('canvas'), { width: nx, height: ny });
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const levels = [...new Set(polys.map(f => +f.properties?.risk || 0))].filter(v => v > 0).sort((a, b) => a - b);
  for (const lv of levels) {
    ctx.clearRect(0, 0, nx, ny); ctx.fillStyle = '#000';
    for (const f of polys) {
      if ((+f.properties?.risk || 0) < lv) continue;
      for (const poly of (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)) {
        ctx.beginPath();
        for (const ring of poly) ring.forEach(([x, y], i) => { const px = (x - GRID.west) / GRID.dx + 0.5, py = (GRID.north - y) / GRID.dy + 0.5; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
        ctx.fill('evenodd');
      }
    }
    const a = ctx.getImageData(0, 0, nx, ny).data;
    for (let i = 0; i < out.length; i++) if (a[i * 4 + 3] >= 128) out[i] = lv;
  }
  return out;
}
function fieldPoints(field) {
  const feats = [];
  for (let j = 0; j < GRID.ny; j++) for (let i = 0; i < GRID.nx; i++) feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [GRID.west + i * GRID.dx, GRID.north - j * GRID.dy] }, properties: { v: field[j * GRID.nx + i] } });
  return { type: 'FeatureCollection', features: feats };
}
function contour(field, breaks) {
  try { return turf.isobands(fieldPoints(field), breaks, { zProperty: 'v' }).features.filter(f => f.geometry.coordinates.length); } catch (e) { console.warn('isobands', e); return []; }
}
const blendCache = new Map();
async function blendField(groups, how) {
  const key = groups.map(g => g.key).sort().join(',') + '|' + how; if (blendCache.has(key)) return blendCache.get(key);
  const fields = await Promise.all(groups.map(async g => rasterise(await groupPolys(g))));
  const out = new Float32Array(fields[0].length);
  for (let i = 0; i < out.length; i++) { let a = 0; for (const f of fields) a = how === 'max' ? Math.max(a, f[i]) : a + f[i]; out[i] = how === 'max' ? a : a / fields.length; }
  blendCache.set(key, out); if (blendCache.size > 12) blendCache.delete(blendCache.keys().next().value); return out;
}
function bandsFromField(field) {
  const breaks = [...HOCO_BANDS.map(b => b[0]), 1000];
  return contour(field, breaks).map(f => { const lo = +String(f.properties.v).split('-')[0]; return { type: 'Feature', geometry: f.geometry, properties: { risk: lo, fill: bandFill(lo) } }; }).filter(f => f.properties.fill);
}

// The Low–High shapes HOCO gives for what is ticked: one run's own bands, or the ensemble contoured at
// 5 / 15 / 30 / 45 / 60%. Shown as lines under the drawing and used by "Use as draft".
const catCache = new Map();
async function guideCategories(sel) {
  const key = sel.map(g => g.key).sort().join(',') + '|' + (sel.length > 1 ? S.blend : '');
  if (catCache.has(key)) return catCache.get(key);
  const out = [];
  const keep = (geom, rank) => { for (const c of pieces({ geometry: geom })) { try { const p = turf.simplify(turf.polygon(c), { tolerance: 0.02, highQuality: true }); if (turf.area(p) > 3e8) out.push({ type: 'Feature', geometry: p.geometry, properties: { rank } }); } catch (e) { /* skip */ } } };
  if (sel.length === 1) {
    const polys = await groupPolys(sel[0]);
    for (const [rank, t] of HOCO_THRESHOLDS) { const u = unionAll(polys.filter(f => (+f.properties?.risk || 0) >= t)); if (u) keep(u.geometry, rank); }
  } else {
    const field = await blendField(sel, S.blend);
    for (const [rank, t] of HOCO_THRESHOLDS) for (const f of contour(field, [t, 1000])) keep(f.geometry, rank);
  }
  catCache.set(key, out); if (catCache.size > 12) catCache.delete(catCache.keys().next().value);
  return out;
}

// ---- the HOCO guidance panel
S.guide = 'off'; S.sel = new Set(); S.blend = 'mean'; S.groups = []; S.guideStyle = 'lines';
const runLabel = (g) => `${nice(g.issued)} ${hhmm(g.issued)}`;
const leadLabel = (g) => g.lead ? `Day ${g.lead} run` : 'Same-day run';
function selectedGroups() { return S.groups.filter(g => S.sel.has(g.key)); }
function renderRuns() {
  const day = $('fdDay').value;
  $('fdRunsTitle').textContent = S.groups.length ? `${S.groups.length} run${S.groups.length === 1 ? '' : 's'} for ${day ? nice(new Date(day + 'T12:00:00Z')) : 'this day'}` : '';
  $('fdRuns').innerHTML = S.groups.length ? S.groups.map(g => {
    const regs = g.runs.map(regionOf).sort().join(' + ');
    return `<label class="fd-run"><input type="checkbox" data-run="${g.key}" ${S.sel.has(g.key) ? 'checked' : ''}><span><b>${runLabel(g)}</b><small>${leadLabel(g)} · ${regs}</small></span><span class="pk" data-peak="${g.key}">${g.peak == null ? '…' : g.peak ? g.peak + '%' : '–'}</span></label>`;
  }).join('') : `<p class="muted" style="margin:8px">No ${S.guide === 'ai' ? 'AI' : 'Traditional'} HOCO runs for this day.</p>`;
  for (const g of S.groups) paintPeak(g);
  $('fdBlendRow').classList.toggle('hidden', selectedGroups().length < 2);
  for (const el of [document.querySelector('.fd-picks'), $('fdFromHoco'), document.querySelector('#fdHocoBody .fd-note')]) el?.classList.toggle('hidden', !S.groups.length);
}
function paintPeak(g) {
  const el = $('fdRuns').querySelector(`[data-peak="${CSS.escape(g.key)}"]`); if (!el || g.peak == null) return;
  const c = g.peak ? bandFill(g.peak) : null; el.textContent = g.peak ? g.peak + '%' : '–'; el.style.background = c || ''; el.classList.toggle('dark', g.peak >= 60);
}
async function loadPeaks(groups) {   // fill in each run's peak, four at a time
  const todo = groups.filter(g => g.peak == null);
  await Promise.all(Array.from({ length: 4 }, async () => { for (let g; (g = todo.shift());) { try { g.peak = peakOf(await groupPolys(g)); } catch (e) { g.peak = 0; } paintPeak(g); } }));
}
async function loadGuide() {
  const day = $('fdDay').value, on = S.guide !== 'off';
  $('fdHocoBody').classList.toggle('hidden', !on);
  if (!on || !day) { S.groups = []; S.sel.clear(); return refreshGuide(); }
  $('fdRunsTitle').textContent = 'Loading HOCO runs…'; $('fdRuns').innerHTML = '';
  try {
    const want = S.guide + '|' + day;
    S.groups = await hocoGroups(day, S.guide);
    if (S.guideFor !== want) { S.sel = new Set(S.groups.slice(0, 1).map(g => g.key)); S.guideFor = want; }   // newest run first time
    renderRuns(); refreshGuide(); loadPeaks(S.groups);
  } catch (e) { $('fdRunsTitle').textContent = e.message; }
}
// HOCO's Level 1–3 severe areas of the runs shown, drawn over everything (as on the full map)
setSeverityUrlResolver(async (url) => {
  try { const u = new URL(url); if (u.hostname === 'firebasestorage.googleapis.com' && u.searchParams.has('token')) return url;
    const path = u.hostname === 'firebasestorage.googleapis.com' ? decodeURIComponent(u.pathname.split('/o/')[1] || '') : decodeURIComponent(u.pathname.split('/').slice(2).join('/'));
    if (path) return `https://firebasestorage.googleapis.com/v0/b/hoco-3b23e.firebasestorage.app/o/${encodeURIComponent(path)}?alt=media`; } catch (e) { /* keep */ }
  return url;
});
const SEV_IDS = SEVERITY_LAYER_IDS;
function drawSevere(fc) {
  const go = () => { syncSeverityLayers(map, fc, !!fc?.features?.length); for (const id of SEV_IDS) if (map.getLayer(id)) map.moveLayer(id); };
  if (map.getSource('hoco-sev') || map.isStyleLoaded()) go(); else map.once('idle', go);
}
async function severeOf(sel) {
  const runs = sel.flatMap(g => g.runs).filter(r => runMaxSeverity(r) >= 1);
  const geos = await Promise.all(runs.map(r => fetchSeverityGeo(r).catch(() => null)));
  const top = runs.reduce((a, r) => runMaxSeverity(r) > runMaxSeverity(a || {}) ? r : a, null);
  return { fc: { type: 'FeatureCollection', features: geos.flatMap(g => g?.features || []) }, top };
}
let guideSeq = 0;
async function refreshGuide() {
  const src = map.getSource('guide'), lines = map.getSource('guide-cat'); if (!src) return;
  const sel = selectedGroups(), seq = ++guideSeq;
  if (S.guide === 'off' || !sel.length) { src.setData(EMPTY); lines?.setData(EMPTY); drawSevere(null); $('fdGuideInfo').textContent = S.guide === 'off' || !S.groups.length ? '' : 'Tick a run to show it on the map.'; return; }
  $('fdGuideInfo').textContent = sel.length > 1 ? `Building the ensemble of ${sel.length} runs…` : 'Loading…';
  try {
    let feats;
    if (sel.length === 1) feats = await groupPolys(sel[0]);
    else feats = bandsFromField(await blendField(sel, S.blend));
    const cats = S.guideStyle === 'lines' ? await guideCategories(sel) : [];
    const sev = await severeOf(sel);
    if (seq !== guideSeq) return;
    drawSevere(sev.fc);
    src.setData(S.guideStyle === 'fill' ? { type: 'FeatureCollection', features: feats } : EMPTY);
    for (const id of ['guide-cat-edge', 'guide-cat-line', 'guide-cat-label']) if (map.getLayer(id)) map.moveLayer(id);   // above your shapes
    applyGuideOpacity();
    lines?.setData({ type: 'FeatureCollection', features: cats.map(f => ({ ...f, properties: { ...f.properties, color: MANUAL_CATS[f.properties.rank].color, label: `${MANUAL_CATS[f.properties.rank].short} ${HOCO_THRESHOLDS.find(x => x[0] === f.properties.rank)[1]}%` } })) });
    const peak = peakOf(feats);
    $('fdGuideInfo').textContent = sel.length === 1
      ? `Showing ${runLabel(sel[0])} (${leadLabel(sel[0]).toLowerCase()}), peak ${peak}%.`
      : `Showing the ${S.blend === 'max' ? 'highest chance in' : 'average of'} ${sel.length} runs (${runLabel(sel.at(-1))} to ${runLabel(sel[0])}), peak ${Math.round(peak)}%+.`;
    if (sev.top) { const l = runMaxSeverity(sev.top), hz = formatHazards(runHazards(sev.top), l).join(', ');
      $('fdGuideInfo').textContent += ` Severe: ${SEVERITY_LEVELS[l].title}${hz ? ` (${hz})` : ''}${sel.length > 1 ? ' in at least one run' : ''}, hatched on the map.`; }
  } catch (e) { if (seq === guideSeq) $('fdGuideInfo').textContent = e.message; }
}
document.querySelectorAll('[data-guide]').forEach(b => b.onclick = () => { S.guide = b.dataset.guide; document.querySelectorAll('[data-guide]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); loadGuide(); });
$('fdRuns').onchange = (e) => { const k = e.target.dataset?.run; if (!k) return; e.target.checked ? S.sel.add(k) : S.sel.delete(k); $('fdBlendRow').classList.toggle('hidden', selectedGroups().length < 2); refreshGuide(); };
document.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
  const p = b.dataset.pick; S.sel = new Set(p === 'all' ? S.groups.map(g => g.key) : p === 'latest' ? S.groups.slice(0, 1).map(g => g.key) : []);
  renderRuns(); refreshGuide();
});
document.querySelectorAll('[data-blend]').forEach(b => b.onclick = () => { S.blend = b.dataset.blend; document.querySelectorAll('[data-blend]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); refreshGuide(); });
function applyGuideOpacity() {
  const v = +$('fdGuideOp').value;
  if (map.getLayer('guide-fill')) map.setPaintProperty('guide-fill', 'fill-opacity', v);
  if (map.getLayer('guide-cat-line')) { map.setPaintProperty('guide-cat-line', 'line-opacity', Math.min(1, v + 0.3)); map.setPaintProperty('guide-cat-edge', 'line-opacity', Math.min(0.9, v + 0.25)); map.setPaintProperty('guide-cat-label', 'text-opacity', Math.min(1, v + 0.3)); }
}
$('fdGuideOp').oninput = applyGuideOpacity;
document.querySelectorAll('[data-gstyle]').forEach(b => b.onclick = () => { S.guideStyle = b.dataset.gstyle; document.querySelectorAll('[data-gstyle]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); refreshGuide(); });
// Draft from what is shown: one run's own bands, or the ensemble's contours.
$('fdFromHoco').onclick = () => run('Building from HOCO', async () => {
  const sel = selectedGroups(); if (!sel.length) throw Error('Tick at least one HOCO run first.');
  const out = (await guideCategories(sel)).map(f => ({ type: 'Feature', geometry: f.geometry, properties: { rank: f.properties.rank } }));
  if (!out.length) throw Error('What is shown has no area at 5% or more.');
  if (features().length && !confirm('Replace the shapes you have drawn with the HOCO-based draft?')) return;
  setFeatures(out);
  const top = Math.max(...out.map(f => f.properties.rank)), what = sel.length === 1 ? `${S.guide === 'ai' ? 'AI' : 'Traditional'} HOCO ${runLabel(sel[0])}` : `an ensemble of ${sel.length} ${S.guide === 'ai' ? 'AI' : 'Traditional'} runs`;
  status(`Draft from ${what}: ${out.length} areas, up to ${MANUAL_CATS[top].title}`, 'ok');
});

// ---------------------------------------------------------------- lightning in the valid period (UKWX Europe, and the Met Office for the last two days)
async function refreshStrikes() {
  const src = map.getSource('strikes'); if (!src) return;
  const from = ukTime($('fdFrom').value), to = ukTime($('fdTo').value);
  if (!$('fdStrikesOn').checked || !from || !to) { src.setData(EMPTY); $('fdStrikesInfo').textContent = ''; return; }
  const end = Math.min(to.getTime(), Date.now()); if (end <= from.getTime()) { src.setData(EMPTY); $('fdStrikesInfo').textContent = 'The window has not started yet.'; return; }
  $('fdStrikesInfo').textContent = 'Loading strikes…';
  const DAY = 864e5, SIX = DAY / 4, dayStart = ms => Math.floor((ms - SIX) / DAY) * DAY + SIX, pts = [], inside = p => p.lon > -14 && p.lon < 6 && p.lat > 47 && p.lat < 63;
  try {
    const second = recent(from.getTime() / 1000, end / 1000);
    for (let d = dayStart(from.getTime()); d < end; d += DAY) {
      const live = d === dayStart(Date.now());
      const r = await fetch(live ? 'https://ukwx.duckdns.org/lightning/europe' : `https://ukwx.duckdns.org/lightning/archive/europe/${new Date(d).toISOString().slice(0, 10)}.json`, { cache: live ? 'no-cache' : 'default' });
      if (!r.ok) continue;
      for (const p of (await r.json()).points || []) { const t = p.t * 1000; if (t >= from.getTime() && t < end && inside(p)) pts.push(p); }
    }
    const all = join(pts, (await second)?.filter(inside));
    src.setData({ type: 'FeatureCollection', features: all.map(p => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: {} })) });
    $('fdStrikesInfo').textContent = `${all.length.toLocaleString()} strikes so far in this window`;
  } catch (e) { $('fdStrikesInfo').textContent = 'Lightning data unavailable.'; }
}
$('fdStrikesOn').onchange = refreshStrikes;
for (const id of ['fdFrom', 'fdTo', 'fdDay']) $(id).addEventListener('change', () => $('fdStrikesOn').checked && refreshStrikes());

// ---------------------------------------------------------------- KML import
$('fdKml').onchange = (e) => run('Importing KML', async () => {
  const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
  if (!confirmDiscard()) return;
  const parsed = (await Promise.all(files.map(parseKmlFile))).filter(p => p.features.length).sort((a, b) => (a.issued || 0) - (b.issued || 0));
  if (!parsed.length) throw Error('No shapes found in the KML.');
  const last = parsed.at(-1);   // several files = several versions; open the newest, as a new draft
  S.cur = null; load({ feats: last.features, from: last.validFrom || $('fdFrom').value, to: last.validTo || $('fdTo').value });
  S.dirty = true; renderAll(); loadGuide();
  toast(`Imported ${last.features.length} shapes from ${last.fileName}${parsed.length > 1 ? ` (newest of ${parsed.length} files)` : ''}. Check it, then save or publish.`, 6000);
});

// ---------------------------------------------------------------- keyboard
document.addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea, select') || $('fdMain').classList.contains('hidden')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (k >= '1' && k <= '5') setRank(+k); else if (k === 's') setRank(0);
  else if (k === 'p') setTool('polygon'); else if (k === 'f') setTool('freehand'); else if (k === 'e') setTool('edit');
  else if (k === 't') $('fdTidy').click();
  else if ((k === 'delete' || k === 'backspace') && draw.getSelectedIds().length) { e.preventDefault(); $('fdDelete').click(); }
});
window.addEventListener('beforeunload', (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });
// Safety net: if gl-draw ever loses track of a shape (its render then fails on every mouse move), put the
// drawing back to the last recorded change instead of leaving the map broken.
window.addEventListener('error', (e) => {
  if (S.healing || !/toGeoJSON|reading 'type'|reading '0'/.test(e.message || '')) return;
  S.healing = true;
  setTimeout(() => {
    try { draw.changeMode('simple_select', { featureIds: [] }); } catch (err) { /* ignore */ }
    try { draw.deleteAll(); restore(S.history.at(-1) || '[]'); } catch (err) { console.warn('Forecast Desk reset:', err); }
    toast('The drawing tool hit a glitch, so the map was reset to your last change.', 5000);
    setTimeout(() => { S.healing = false; }, 2000);
  }, 60);
});

// ---------------------------------------------------------------- sign-in and live list
let unsub = null, first = true;
onAuthStateChanged(auth, (user) => {
  S.user = user;
  $('fdLogin').classList.toggle('hidden', !!user); $('fdMain').classList.toggle('hidden', !user); $('fdUser').classList.toggle('hidden', !user);
  if (!user) { unsub?.(); unsub = null; status(''); return; }
  $('fdEmail').textContent = user.email; map.resize();
  unsub = onSnapshot(query(collection(db, 'forecasts_v2'), orderBy('createdAt', 'desc'), limit(200)), (snap) => {
    snap.docChanges().forEach(ch => { if (ch.type === 'removed') S.docs.delete(ch.doc.id); else S.docs.set(ch.doc.id, ch.doc.data()); });
    if (S.cur && S.docs.has(S.cur.id)) S.cur.data = S.docs.get(S.cur.id);
    if (first) { first = false; if (!restoreAutosave()) startNew(); }
    renderList(); renderAll();
  }, (e) => status('Could not load outlooks: ' + e.message, 'bad'));
});
$('fdLoginForm').onsubmit = async (e) => {
  e.preventDefault(); $('fdLoginErr').textContent = '';
  try { await signInWithEmailAndPassword(auth, $('fdLoginEmail').value.trim(), $('fdLoginPass').value); }
  catch (err) { $('fdLoginErr').textContent = /invalid|wrong|user-not-found/i.test(err.code || '') ? 'Email or password is not right.' : err.message; }
};
$('fdSignOut').onclick = () => { if (confirmDiscard()) signOut(auth); };
