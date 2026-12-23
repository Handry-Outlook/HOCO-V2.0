// Hourcast hour windows, read the way the full map reads them (storm-timing.js): from the public run manifest
// system_stats/storm_timing_run_<run id>. Used by the Archive / Forecasts day page and its Export.
const FS = 'https://firestore.googleapis.com/v1/projects/hoco-3b23e/databases/(default)/documents';
const ts = (iso) => { const d = new Date(iso); return { toMillis: () => d.getTime(), toDate: () => new Date(d.getTime()) }; };
const fsVal = (v) => v == null ? null : v.timestampValue ? ts(v.timestampValue) : v.stringValue ?? v.booleanValue ?? (v.integerValue != null ? +v.integerValue
  : v.doubleValue ?? (v.mapValue ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fsVal(x)])) : v.arrayValue ? (v.arrayValue.values || []).map(fsVal) : null));
const tfmt = (o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...o });
const clock = tfmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), zonedClock = tfmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' });
const stamp = tfmt({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' });
function windowHours(start, end) {
  const zone = (v) => zonedClock.formatToParts(v).find(p => p.type === 'timeZoneName')?.value;
  return (zone(start) === zone(end) ? clock.format(start) : zonedClock.format(start)) + '–' + zonedClock.format(end);
}
function windowRun(rec, item) {
  const start = item.validFrom.toDate(), end = ['storm-hour-v2', 'storm-hour-traditional-v1', 'storm-hour-traditional-v2'].includes(rec.timingVersion) ? new Date(item.validTo.toMillis() - 1) : item.validTo.toDate();
  return { id: rec.sourceRunId + '/' + start.toISOString(), type: 'timing', sourceRunId: rec.sourceRunId, region: rec.region, geojsonUrl: item.geojsonUrl, basis: rec.basis,
    ...(item.severity ? { severity: item.severity } : {}), createdAt: rec.issuedAt, validFrom: item.validFrom, validTo: item.validTo,
    windowLabel: windowHours(start, end), windowValidity: stamp.format(start) + ' – ' + stamp.format(end) };
}
const manifests = new Map();
export async function hourcastWindows(source) {
  const id = source?.sourceRunId || source?.id; if (!id) return [];
  if (!manifests.has(id)) manifests.set(id, fetch(`${FS}/system_stats/storm_timing_run_${encodeURIComponent(id)}`).then(r => r.ok ? r.json() : null)
    .then(d => d?.fields ? fsVal({ mapValue: { fields: d.fields } }) : null).catch(() => { manifests.delete(id); return null; }));
  const rec = await manifests.get(id);
  if (!rec || rec.schema !== 1 || !Array.isArray(rec.windows)) return [];
  return rec.windows.filter(w => w?.validFrom?.toMillis?.() < w?.validTo?.toMillis?.()).sort((a, b) => a.validFrom.toMillis() - b.validFrom.toMillis()).map(w => windowRun(rec, w));
}
const jsons = new Map();
export const fetchJson = (url) => { if (!jsons.has(url)) jsons.set(url, fetch(url).then(r => { if (!r.ok) throw Error('Map unavailable'); return r.json(); }).catch(e => { jsons.delete(url); throw e; })); return jsons.get(url); };


// Hourly chances are naturally small (a 30% day is mostly 1-4% an hour) and the band scale starts at 5%, so
// quieter hours looked empty. This adds a light 1-5% band, contoured from the window's own grid points like the
// other bands: the grid is read back from the points, refined 4x by bilinear interpolation and lightly smoothed,
// then contoured at 1% and 5% (one smooth shape, with holes where the 5%+ bands already are).
import { contours } from './vendor-d3-contour.js';
export const LOW_BAND = { min: 1, max: 5, fill: '#cdeee1', label: '1-5%' };
export function withLowBand(geo) {
  if (!geo?.features?.length || geo.features.some(f => f.properties?.low_band)) return geo;
  const pts = geo.features.filter(f => f.geometry?.type === 'Point' && Number.isFinite(+f.properties?.risk));
  if (pts.length < 3) return geo;
  const step = (vals) => {
    const u = [...new Set(vals.map(v => +v.toFixed(4)))].sort((a, b) => a - b), d = new Map();
    for (let i = 1; i < u.length; i++) { const k = +(u[i] - u[i - 1]).toFixed(3); if (k > 0) d.set(k, (d.get(k) || 0) + 1); }
    return [...d.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
  };
  const lons = pts.map(f => f.geometry.coordinates[0]), lats = pts.map(f => f.geometry.coordinates[1]);
  const dx = step(lons), dy = step(lats);
  if (!dx || !dy) return geo;
  const PAD = 2, x0 = Math.min(...lons) - PAD * dx, y0 = Math.min(...lats) - PAD * dy;
  const nx = Math.round((Math.max(...lons) - x0) / dx) + 1 + PAD, ny = Math.round((Math.max(...lats) - y0) / dy) + 1 + PAD;
  const F = 4, W = (nx - 1) * F + 1, H = (ny - 1) * F + 1;
  if (W * H > 1500000) return geo;
  const grid = new Float32Array(nx * ny);
  for (const f of pts) { const i = Math.round((f.geometry.coordinates[0] - x0) / dx), j = Math.round((f.geometry.coordinates[1] - y0) / dy); if (i >= 0 && j >= 0 && i < nx && j < ny) grid[j * nx + i] = +f.properties.risk; }
  const at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny) ? 0 : grid[j * nx + i];
  let fine = new Float32Array(W * H);
  for (let fj = 0; fj < H; fj++) { const gy = fj / F, j0 = Math.floor(gy), ty = gy - j0;
    for (let fi = 0; fi < W; fi++) { const gx = fi / F, i0 = Math.floor(gx), tx = gx - i0;
      fine[fj * W + fi] = (at(i0, j0) * (1 - tx) + at(i0 + 1, j0) * tx) * (1 - ty) + (at(i0, j0 + 1) * (1 - tx) + at(i0 + 1, j0 + 1) * tx) * ty; } }
  // light smoothing (3x3 box, twice) so edges are rounded rather than following the grid
  for (let pass = 0; pass < 2; pass++) { const o = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let t = 0, n = 0;
      for (let k = -1; k <= 1; k++) for (let l = -1; l <= 1; l++) { const xx = x + l, yy = y + k; if (xx >= 0 && yy >= 0 && xx < W && yy < H) { t += fine[yy * W + xx]; n++; } }
      o[y * W + x] = t / n; }
    fine = o; }
  const [c1, c5] = contours().size([W, H]).thresholds([LOW_BAND.min, LOW_BAND.max])(fine);
  const toLL = (ring) => ring.map(([x, y]) => [+(x0 + ((x - 0.5) / F) * dx).toFixed(4), +(y0 + ((y - 0.5) / F) * dy).toFixed(4)]);
  const inside = ([px, py], ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const polys = (c1?.coordinates || []).map(p => p.map(r => r.slice()));
  for (const p5 of (c5?.coordinates || [])) {                  // 5%+ areas become holes in the 1-5% band
    const outer = p5[0], host = polys.find(p => inside(outer[0], p[0]) && !p.slice(1).some(h => inside(outer[0], h)));
    if (host) host.push(outer.slice().reverse());
  }
  if (!polys.length) return geo;
  const feature = { type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: polys.map(p => p.map(toLL)) },
    properties: { feature_type: 'polygon', layout: 'band', low_band: true, risk: LOW_BAND.min, band_min: LOW_BAND.min, band_max: LOW_BAND.max, band_label: LOW_BAND.label, m_color: LOW_BAND.fill, fill: LOW_BAND.fill } };
  return { ...geo, features: [feature, ...geo.features] };
}
