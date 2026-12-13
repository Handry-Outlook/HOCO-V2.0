// Poster for a manual outlook: the old Forecast Desk's category template with the map and times.
// Improvement over the old tool: the map is drawn by a hidden Mapbox map at full poster resolution
// (no Static API, so no URL-length limit and no simplified shapes).
const TEMPLATE = (rank) => `https://raw.githubusercontent.com/Handry-Outlook/Thunderstorms/main/assets/${['low', 'low', 'slight', 'enhanced', 'moderate', 'high'][rank] || 'low'}_risk.png`;
const SCALE = 0.5;                                             // template pixels → poster pixels
const MAP_FRAME = { x: 3245, y: 2, width: 3876, height: 5016, radius: 42 };
const TEXT = { valid: { x: 520, y: 414, maxWidth: 2400, size: 100 }, issued: { x: 680, y: 584, maxWidth: 2440, size: 100 } };
const STYLE = 'mapbox://styles/handry20191026/cmd7aol1800u401s9g60ibz29';

const loadImage = (src) => new Promise((ok, fail) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => fail(Error('Could not load ' + src)); i.src = src; });
const stamp = (v) => { const d = v instanceof Date ? v : new Date(v); return isNaN(d) ? '--' : `${d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })}`; };

function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function fitText(ctx, text, x, y, maxWidth) {
  let t = text; while (t.length > 3 && ctx.measureText(t).width > maxWidth) t = t.slice(0, -2);
  ctx.fillText(t === text ? t : t + '…', x, y);
}

// Draw the outlook on a hidden map the size of the poster's map panel and return its canvas.
async function mapImage(mapboxgl, geo, cats, width, height) {
  const box = document.createElement('div');
  const ratio = 2, cssW = Math.round(width / ratio), cssH = Math.round(height / ratio);
  Object.assign(box.style, { position: 'fixed', left: '-10000px', top: '0', width: cssW + 'px', height: cssH + 'px' });
  document.body.append(box);
  const map = new mapboxgl.Map({ container: box, style: STYLE, interactive: false, attributionControl: false, preserveDrawingBuffer: true, pixelRatio: ratio, fadeDuration: 0 });
  try {
    // the poster style has a layer the map warns about; only a missing load is a real failure
    map.on('error', (e) => console.warn('Poster map:', e.error?.message || e));
    await new Promise((ok, fail) => { map.once('load', ok); setTimeout(() => fail(Error('Poster map timed out')), 25000); });
    const fc = { type: 'FeatureCollection', features: geo.features.map(f => ({ ...f, properties: { ...f.properties, c: f.properties.rank ? cats[f.properties.rank].color : '#111111' } })) };
    map.addSource('o', { type: 'geojson', data: fc });
    const label = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
    map.addLayer({ id: 'of', type: 'fill', source: 'o', filter: ['>', ['get', 'rank'], 0], paint: { 'fill-color': ['get', 'c'], 'fill-opacity': 0.42 } }, label);
    map.addLayer({ id: 'ol', type: 'line', source: 'o', filter: ['>', ['get', 'rank'], 0], paint: { 'line-color': ['get', 'c'], 'line-width': 2.2 } }, label);
    map.addLayer({ id: 'os', type: 'line', source: 'o', filter: ['==', ['get', 'rank'], 0], paint: { 'line-color': '#111111', 'line-width': 3 } }, label);
    // GB framing, widened to whatever the outlook covers
    let b = [[-8.6, 49.7], [2.1, 59.2]];
    for (const f of geo.features) for (const ring of (f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map(p => p[0])))
      for (const [x, y] of ring) b = [[Math.min(b[0][0], x), Math.min(b[0][1], y)], [Math.max(b[1][0], x), Math.max(b[1][1], y)]];
    map.fitBounds(b, { padding: 30, animate: false });
    await new Promise(ok => { map.once('idle', ok); setTimeout(ok, 15000); });
    const out = document.createElement('canvas'); out.width = width; out.height = height;
    out.getContext('2d').drawImage(map.getCanvas(), 0, 0, width, height);
    return out;
  } finally { map.remove(); box.remove(); }
}

// geo: { features: [{ geometry, properties: { rank } }] } (rank 0 = severe outline)
export async function renderPoster({ mapboxgl, geo, cats, validFrom, validTo, issuedAt, version }) {
  const top = Math.max(1, ...geo.features.map(f => f.properties.rank || 0));
  const [template] = await Promise.all([loadImage(TEMPLATE(top)), document.fonts?.ready]);
  const c = document.createElement('canvas'); c.width = Math.round(template.width * SCALE); c.height = Math.round(template.height * SCALE);
  const ctx = c.getContext('2d'); ctx.drawImage(template, 0, 0, c.width, c.height);
  const f = Object.fromEntries(Object.entries(MAP_FRAME).map(([k, v]) => [k, v * SCALE]));
  const img = await mapImage(mapboxgl, geo, cats, Math.round(f.width), Math.round(f.height));
  ctx.save(); ctx.shadowColor = 'rgba(15,23,42,.38)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8; roundRect(ctx, f.x, f.y, f.width, f.height, f.radius); ctx.fillStyle = '#050505'; ctx.fill(); ctx.restore();
  ctx.save(); roundRect(ctx, f.x, f.y, f.width, f.height, f.radius); ctx.clip(); ctx.drawImage(img, f.x, f.y, f.width, f.height); ctx.restore();
  ctx.save(); roundRect(ctx, f.x, f.y, f.width, f.height, f.radius); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,.26)'; ctx.stroke(); ctx.restore();
  ctx.fillStyle = '#111111';
  for (const [k, text] of [['valid', `${stamp(validFrom)} - ${stamp(validTo)}`], ['issued', `${stamp(issuedAt)} Version ${version}`]]) {
    const t = TEXT[k]; ctx.font = `500 ${t.size * SCALE}px Inter, system-ui, sans-serif`; fitText(ctx, text, t.x * SCALE, t.y * SCALE, t.maxWidth * SCALE);
  }
  return c;
}
