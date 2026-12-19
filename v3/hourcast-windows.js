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
// quieter hours looked empty. This adds a light 1-5% area, built from the window's grid points: the grid is
// read back from the points, refined 3x by bilinear interpolation, and drawn as merged horizontal strips
// where 1% <= chance < 5% (5%+ is already covered by the band polygons).
export const LOW_BAND = { min: 1, max: 5, fill: '#cdeee1', label: '1-5%' };
export function withLowBand(geo) {
  if (!geo?.features?.length || geo.features.some(f => f.properties?.low_band)) return geo;
  const pts = geo.features.filter(f => f.geometry?.type === 'Point' && Number.isFinite(+f.properties?.risk));
  if (pts.length < 2) return geo;
  const step = (vals) => {
    const u = [...new Set(vals.map(v => +v.toFixed(4)))].sort((a, b) => a - b), d = new Map();
    for (let i = 1; i < u.length; i++) { const k = +(u[i] - u[i - 1]).toFixed(3); if (k > 0) d.set(k, (d.get(k) || 0) + 1); }
    return [...d.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
  };
  const lons = pts.map(f => f.geometry.coordinates[0]), lats = pts.map(f => f.geometry.coordinates[1]);
  const dx = step(lons), dy = step(lats);
  if (!dx || !dy) return geo;
  const x0 = Math.min(...lons), y0 = Math.min(...lats);
  const nx = Math.round((Math.max(...lons) - x0) / dx) + 1, ny = Math.round((Math.max(...lats) - y0) / dy) + 1;
  if (nx * ny > 400000) return geo;
  const grid = new Float32Array(nx * ny);
  for (const f of pts) { const i = Math.round((f.geometry.coordinates[0] - x0) / dx), j = Math.round((f.geometry.coordinates[1] - y0) / dy); grid[j * nx + i] = +f.properties.risk; }
  const at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny) ? 0 : grid[j * nx + i];
  const F = 3, out = [];
  for (let fj = -1; fj < ny * F + 1; fj++) {
    const gy = (fj + 0.5) / F - 0.5, j0 = Math.floor(gy), ty = gy - j0;
    const lat0 = y0 + (gy - 0.5 / F) * dy, lat1 = lat0 + dy / F;
    let run = -1;
    for (let fi = -1; fi <= nx * F + 1; fi++) {
      let on = false;
      if (fi <= nx * F) {
        const gx = (fi + 0.5) / F - 0.5, i0 = Math.floor(gx), tx = gx - i0;
        const v = (at(i0, j0) * (1 - tx) + at(i0 + 1, j0) * tx) * (1 - ty) + (at(i0, j0 + 1) * (1 - tx) + at(i0 + 1, j0 + 1) * tx) * ty;
        on = v >= LOW_BAND.min && v < LOW_BAND.max;
      }
      if (on && run < 0) run = fi;
      if (!on && run >= 0) {
        const a = x0 + ((run + 0.5) / F - 0.5 - 0.5 / F) * dx, b = x0 + ((fi + 0.5) / F - 0.5 - 0.5 / F) * dx;
        out.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[a, lat0], [b, lat0], [b, lat1], [a, lat1], [a, lat0]]] },
          properties: { feature_type: 'polygon', layout: 'band', low_band: true, risk: LOW_BAND.min, band_min: LOW_BAND.min, band_max: LOW_BAND.max, band_label: LOW_BAND.label, m_color: LOW_BAND.fill, fill: LOW_BAND.fill } });
        run = -1;
      }
    }
  }
  return out.length ? { ...geo, features: [...out, ...geo.features] } : geo;
}
