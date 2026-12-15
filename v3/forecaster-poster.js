// Poster for a manual outlook: the old Forecast Desk's category template with the map and times.
// Improvement over the old tool: the map is drawn by a hidden Mapbox map at full poster resolution
// (no Static API, so no URL-length limit and no simplified shapes).
import { layerOutlook } from './outlook-geom.js?v=2';
const GB = [[-8.6, 49.7], [2.1, 59.2]];
// The category templates, kept here at half their original 7122 × 5020 size: the original took ~140 MB of memory
// to decode, which (with the map) crashed phones. Half size is all a 0.5-scale poster uses anyway.
const TEMPLATE = (rank) => new URL(`./assets/poster/${['low', 'low', 'slight', 'enhanced', 'moderate', 'high'][rank] || 'low'}_risk.png`, import.meta.url).href;
const TPL = { w: 7122, h: 5020 };   // template coordinates below are in the original's pixels
// Posters made for viewing and sharing on a phone or tablet are drawn smaller (2,490 px wide instead of 3,560)
export const POSTER_SCALE = (() => { try { return matchMedia('(pointer: coarse)').matches ? 0.35 : 0.5; } catch { return 0.5; } })();
const MAP_FRAME = { x: 3245, y: 2, width: 3876, height: 5016, radius: 42 };
const TEXT = { valid: { x: 520, y: 414, maxWidth: 2400, size: 100 }, issued: { x: 680, y: 584, maxWidth: 2440, size: 100 } };
const STYLE = 'mapbox://styles/handry20191026/cmd7aol1800u401s9g60ibz29';
// The poster style switches on 3D terrain, fog, a hillshade tileset and two old outlook layers, which made
// the map take ~17 s to load (posters were captured half-drawn). Keep only the flat streets layers it shows.
const KEEP = new Set(['landuse_overlay', 'landuse', 'waterway', 'water', 'structure', 'aeroway', 'road', 'admin', 'natural_label', 'place_label']);
async function posterStyle(mapboxgl) {
  try {
    const s = await fetch(`https://api.mapbox.com/styles/v1/handry20191026/cmd7aol1800u401s9g60ibz29?access_token=${mapboxgl.accessToken}`).then(r => { if (!r.ok) throw Error(r.status); return r.json(); });
    // "imports" pulls in Mapbox Standard, which needs Mapbox GL 3.30+: on the main site's 3.2 the map never
    // finished loading (and it is a heavy download the poster does not use anyway)
    delete s.terrain; delete s.fog; delete s.imports; delete s.lights; delete s.sources['mapbox-dem'];
    s.sources.composite = { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' };
    s.layers = s.layers.filter(l => l.type === 'background' || (l.source === 'composite' && KEEP.has(l['source-layer']) && !['fill-extrusion', 'heatmap'].includes(l.type)));
    return s;
  } catch { return STYLE; }
}
// Resolve only once every tile is in and drawn; never hand back a half-loaded map.
async function settled(map, ms = 45000) {
  const end = Date.now() + ms;
  map.triggerRepaint();
  for (;;) {
    await new Promise(ok => { map.once('idle', ok); setTimeout(ok, 1500); });
    if (map.loaded() && map.areTilesLoaded() && (!map.getSource('o') || map.isSourceLoaded('o'))) return;
    if (Date.now() > end) throw Error('the map took too long to load');
    map.triggerRepaint();
  }
}

const images = new Map();
const loadImage = (src) => { if (!images.has(src)) images.set(src, new Promise((ok, fail) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => { images.delete(src); fail(Error('Could not load ' + src)); }; i.src = src; })); return images.get(src); };
const stamp = (v) => { const d = v instanceof Date ? v : new Date(v); return isNaN(d) ? '--' : `${d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })}`; };

function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function fitText(ctx, text, x, y, maxWidth) {
  let t = text; while (t.length > 3 && ctx.measureText(t).width > maxWidth) t = t.slice(0, -2);
  ctx.fillText(t === text ? t : t + '…', x, y);
}

// One hidden map per poster size, kept between posters: the style loads once, later posters only
// swap the shapes (much faster than a new map each time).
const hidden = new Map();   // "WxH" → Promise<map>
function hiddenMap(mapboxgl, width, height) {
  const key = `${width}x${height}`;
  if (!hidden.has(key)) hidden.set(key, (async () => {
    const box = document.createElement('div'), ratio = 2;
    Object.assign(box.style, { position: 'fixed', left: '-10000px', top: '0', width: Math.round(width / ratio) + 'px', height: Math.round(height / ratio) + 'px' });
    document.body.append(box);
    // start already framed on Great Britain: starting on the whole world made the first poster take ~20 s
    const map = new mapboxgl.Map({ container: box, style: await posterStyle(mapboxgl), bounds: GB, interactive: false, attributionControl: false, preserveDrawingBuffer: true, pixelRatio: ratio, fadeDuration: 0, projection: 'mercator' });
    map.on('error', (e) => console.warn('Poster map:', e.error?.message || e));   // the style has a layer it warns about
    await new Promise((ok, fail) => { if (map.isStyleLoaded()) ok(); else map.once('style.load', ok); setTimeout(() => fail(Error('the map style did not load — check the connection and try again')), 120000); });
    map.addSource('o', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const label = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
    map.addLayer({ id: 'of', type: 'fill', source: 'o', filter: ['>', ['get', 'rank'], 0], paint: { 'fill-color': ['get', 'c'], 'fill-opacity': 0.5, 'fill-antialias': true } }, label);
    map.addLayer({ id: 'ol', type: 'line', source: 'o', filter: ['>', ['get', 'rank'], 0], layout: { 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': 2.4 } }, label);
    map.addLayer({ id: 'os', type: 'line', source: 'o', filter: ['==', ['get', 'rank'], 0], layout: { 'line-join': 'round' }, paint: { 'line-color': '#111111', 'line-width': 3.4 } });   // severe above everything
    return map;
  })().catch((e) => { hidden.delete(key); throw e; }));
  return hidden.get(key);
}
let queue = Promise.resolve();   // posters share the hidden maps, so draw one at a time
async function mapImage(mapboxgl, geo, cats, width, height, lightning) {
  const job = queue.then(() => drawMap(mapboxgl, geo, cats, width, height, lightning));
  queue = job.catch(() => {});
  return job;
}
async function drawMap(mapboxgl, geo, cats, width, height, lightning) {
  const map = await hiddenMap(mapboxgl, width, height);
  {
    const layered = await layerOutlook(geo.features.map(f => ({ geometry: f.geometry, rank: f.properties.rank || 0 })));   // one colour per place, severe last
    const fc = { type: 'FeatureCollection', features: layered.map(f => ({ type: 'Feature', geometry: f.geometry, properties: { rank: f.rank, c: f.rank ? cats[f.rank].color : '#111111' } })) };
    map.getSource('o').setData(fc);
    // GB framing, widened to whatever the outlook covers
    let b = GB.map(p => p.slice());
    for (const f of geo.features) for (const ring of (f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map(p => p[0])))
      for (const [x, y] of ring) b = [[Math.min(b[0][0], x), Math.min(b[0][1], y)], [Math.max(b[1][0], x), Math.max(b[1][1], y)]];
    map.fitBounds(b, { padding: 30, animate: false });
    await settled(map);
    const out = document.createElement('canvas'); out.width = width; out.height = height;
    const octx = out.getContext('2d');
    octx.drawImage(map.getCanvas(), 0, 0, width, height);
    // Lightning is painted straight onto the image (tens of thousands of points would slow the map down a
    // lot), oldest first so the newest gold strikes sit on top; the severe outline is drawn again above them.
    if (lightning) {
      const k = width / map.getContainer().clientWidth;
      out.strikes = paintStrikes(octx, map, k, lightning, width, height);
      octx.save(); octx.strokeStyle = '#111111'; octx.lineWidth = 3.4 * k; octx.lineJoin = 'round';
      for (const f of fc.features) if (!f.properties.rank) for (const poly of (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)) {
        octx.beginPath();
        for (const ring of poly) ring.forEach(([x, y], i) => { const p = map.project([x, y]); i ? octx.lineTo(p.x * k, p.y * k) : octx.moveTo(p.x * k, p.y * k); });
        octx.stroke();
      }
      octx.restore();
    }
    return out;
  }
}

// geo: { features: [{ geometry, properties: { rank } }] } (rank 0 = severe outline)
// scale: template pixels → poster pixels (0.5 = 3561 px wide download; 0.25 = quick preview)
// lightning (optional): { geo: strike points with property c (0 newest … 4 oldest), layer: a Mapbox circle
// layer, classes: [[colour, name] × 5], from, to }
export async function renderPoster({ mapboxgl, geo, cats, validFrom, validTo, issuedAt, version, scale: SCALE = 0.5, lightning = null }) {
  const top = Math.max(1, ...geo.features.map(f => f.properties.rank || 0));
  const [template] = await Promise.all([loadImage(TEMPLATE(top)), document.fonts?.ready]);
  const c = document.createElement('canvas'); c.width = Math.round(TPL.w * SCALE); c.height = Math.round(TPL.h * SCALE);
  const ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(template, 0, 0, c.width, c.height);
  const f = Object.fromEntries(Object.entries(MAP_FRAME).map(([k, v]) => [k, v * SCALE]));
  const img = await mapImage(mapboxgl, geo, cats, Math.round(f.width), Math.round(f.height), lightning);
  ctx.save(); ctx.shadowColor = 'rgba(15,23,42,.38)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8; roundRect(ctx, f.x, f.y, f.width, f.height, f.radius); ctx.fillStyle = '#050505'; ctx.fill(); ctx.restore();
  ctx.save(); roundRect(ctx, f.x, f.y, f.width, f.height, f.radius); ctx.clip(); ctx.drawImage(img, f.x, f.y, f.width, f.height); ctx.restore();
  if (lightning) strikeKey(ctx, f, SCALE, img.strikes, lightning);
  ctx.save(); roundRect(ctx, f.x, f.y, f.width, f.height, f.radius); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,.26)'; ctx.stroke(); ctx.restore();
  ctx.fillStyle = '#111111';
  for (const [k, text] of [['valid', `${stamp(validFrom)} - ${stamp(validTo)}`], ['issued', `${stamp(issuedAt)} Version ${version}`]]) {
    const t = TEXT[k]; ctx.font = `500 ${t.size * SCALE}px Inter, system-ui, sans-serif`; fitText(ctx, text, t.x * SCALE, t.y * SCALE, t.maxWidth * SCALE);
  }
  return c;
}

// Strike dots as on the live map: newest gold and larger, older ones smaller and darker.
function paintStrikes(ctx, map, k, { geo, classes }, width, height) {
  const z = map.getZoom(), lerp = (a, b) => a + (b - a) * Math.min(1, Math.max(0, (z - 4) / 5));
  const radius = [lerp(3.6, 6.5), ...Array(4).fill(lerp(2.4, 4.5))].map(r => r * k);
  const alpha = [0.95, 0.95, 0.95, 0.95, 0.75];
  const groups = [[], [], [], [], []];
  let shown = 0;
  for (const f of geo.features) {
    const p = map.project(f.geometry.coordinates), x = p.x * k, y = p.y * k;
    if (x < -10 || y < -10 || x > width + 10 || y > height + 10) continue;
    shown++; groups[Math.min(4, Math.max(0, +f.properties.c || 0))].push(x, y);
  }
  ctx.save(); ctx.strokeStyle = '#1a1205';
  for (let c = 4; c >= 0; c--) {
    const g = groups[c]; if (!g.length) continue;
    ctx.fillStyle = classes[c][0]; ctx.globalAlpha = alpha[c]; ctx.lineWidth = (c ? 0.4 : 0.9) * k;
    for (let i = 0; i < g.length; i += 2) { ctx.beginPath(); ctx.arc(g[i], g[i + 1], radius[c], 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  }
  ctx.restore();
  return shown;
}

// Small key in the map's bottom-left corner: how many strikes and what the colours mean.
function strikeKey(ctx, f, S, count, { classes, from, to }) {
  const K = S * 1.3, pad = 46 * S, padIn = 40 * K;
  const hrs = to > from ? Math.round((to - from) / 3600000) : 0;
  const title = `Lightning · ${count.toLocaleString('en-GB')} strike${count === 1 ? '' : 's'}`;
  const note = Date.now() < to + 60000 && hrs < 24 ? `so far (first ${hrs} h)` : 'during the outlook';
  const big = `700 ${58 * K}px Inter, system-ui, sans-serif`, small = `500 ${40 * K}px Inter, system-ui, sans-serif`;
  ctx.save();
  ctx.font = big; const tw = ctx.measureText(title).width;
  ctx.font = small; const nw = ctx.measureText(note).width;
  const items = classes.map(([col, name]) => [col, name, ctx.measureText(name).width]);
  const rowW = items.reduce((a, [, , w]) => a + 42 * K + w + 40 * K, 0) - 40 * K;
  const w = Math.max(tw + 30 * K + nw, rowW) + 2 * padIn, h = 188 * K;
  const x = f.x + pad, y = f.y + f.height - pad - h;
  ctx.shadowColor = 'rgba(15,23,42,.35)'; ctx.shadowBlur = 18 * S; ctx.shadowOffsetY = 4 * S;
  roundRect(ctx, x, y, w, h, 26 * K); ctx.fillStyle = 'rgba(255,255,255,.93)'; ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.textBaseline = 'middle';
  ctx.font = big; ctx.fillStyle = '#0f172a'; ctx.fillText(title, x + padIn, y + 52 * K);
  ctx.font = small; ctx.fillStyle = '#475569'; ctx.fillText(note, x + padIn + tw + 30 * K, y + 55 * K);
  let cx = x + padIn; const cy = y + 134 * K;
  for (const [col, name, nwid] of items) {
    ctx.beginPath(); ctx.arc(cx + 16 * K, cy, 16 * K, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
    ctx.lineWidth = 2.5 * S; ctx.strokeStyle = '#1a1205'; ctx.stroke();
    ctx.fillStyle = '#334155'; ctx.fillText(name, cx + 42 * K, cy + 1);
    cx += 42 * K + nwid + 40 * K;
  }
  ctx.restore();
}
