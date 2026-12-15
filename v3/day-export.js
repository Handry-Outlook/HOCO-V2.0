// The full map's Export window, run straight on the Archive / Forecasts day page: same dialog, same charts,
// posters, GIFs, videos and KML (export.js), but fed from the day page's own data instead of loading the whole
// HOCO map in the background (which was slow, heavy on phones, and could pick up the latest forecast instead).
import { initExport } from './export.js?v=24';
import { paintRadar, newRadarState, renderRadarCanvas, frameOf, RADAR_STEP, OPERATIONAL, loadStrikes, strikeFeatures, strikeLayer,
  STRIKE_CLASSES, riskOutlineLayer } from './extras.js?v=57';
import { fetchSeverityGeo, runMaxSeverity } from './severity.js?v=4';

// ---- the full map's helpers, as it defines them (index.html), so the output looks exactly the same
const BANDS = [{ min: 5, fill: '#9fd8c4' }, { min: 10, fill: '#66c2a4' }, { min: 15, fill: '#b3e05a' }, { min: 20, fill: '#fff200' }, { min: 30, fill: '#ffb327' },
  { min: 40, fill: '#ff7f27' }, { min: 50, fill: '#ff4127' }, { min: 60, fill: '#e0182d' }, { min: 70, fill: '#b0186b' }, { min: 80, fill: '#8a2bbd' }, { min: 90, fill: '#4b1fd1' }];
const REGIONS = [
  { id: 'England', name: 'England', west: -10.234, south: 48.788, east: 5.471, north: 56.578 },
  { id: 'Scotland', name: 'Scotland', west: -9.4482, south: 55.9161, east: 0, north: 60 },
  { id: 'Germany', name: 'Germany', west: 0.9558, south: 46.9809, east: 16.9409, north: 55.8567 },
  { id: 'Poland', name: 'Poland', west: 11.7142, south: 47.9787, east: 27.1252, north: 55.4243 },
  { id: 'Baltics', name: 'Baltics', west: 11.6949, south: 52.7695, east: 36.4801, north: 63.4481 },
  { id: 'France', name: 'France', west: -7.0322, south: 39.9218, east: 13.0095, north: 52.0203 }];
const LABELS = { timing: 'Hourcast', ai: 'AI HOCO', automated: 'TRADITIONAL HOCO', 'human-mimic': 'HOCO ENSEMBLE', manual: 'MANUAL TRAD HOCO' };
const pad = (n) => String(n).padStart(2, '0');
const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (d) => d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '–';
const dayName = (d) => d.toLocaleDateString('en-GB', { weekday: 'short' });
const dayDate = (d) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
function parseHocoTime(t) { if (!t) return null; const [dp, tp] = String(t).split(' '); if (!dp || !tp) return null;
  const [dd, mm, yy] = dp.split('/'); const [h, m] = tp.split(':'); const d = new Date(Date.UTC(+yy, +mm - 1, +dd, +h, +m)); return isNaN(d) ? null : d; }
const asDate = (v) => { if (!v) return null; const d = v.toDate ? v.toDate() : v instanceof Date ? v : new Date(v); return isNaN(d) ? null : d; };
const created = (r) => asDate(r?.createdAt);
const startOf = (r) => asDate(r?.validFrom) || parseHocoTime(r?.startTime) || created(r);
const endOf = (r) => asDate(r?.validTo) || parseHocoTime(r?.endTime) || startOf(r);
function regionMatches(regionId, run) { const rr = String(run?.region || 'UK').trim(); if (rr === regionId) return true;
  if (rr === 'GB') return regionId === 'England' || regionId === 'Scotland';
  if (regionId === 'England' && (rr === 'UK' || rr.startsWith('England'))) return true; if (regionId === 'Scotland' && rr.startsWith('Scotland')) return true; return false; }
const riskOf = (p = {}) => { const v = parseFloat(p.risk ?? p.risk_pct ?? p.prob ?? p.probability ?? p.percent ?? p.percentage); return isFinite(v) ? Math.max(0, Math.min(100, v)) : 0; };
const bandFor = (risk) => { let b = null; for (const x of BANDS) if (risk >= x.min) b = x; return b; };
const bandLabel = (b) => { if (!b) return 'Below 5%'; const i = BANDS.indexOf(b), n = BANDS[i + 1]; return n ? `${b.min}–${n.min}%` : `${b.min}%+`; };
const colorExpr = () => { const e = ['step', ['coalesce', ['get', 'risk'], 0], 'rgba(0,0,0,0)']; BANDS.forEach(b => e.push(b.min - 0.001, b.fill)); return ['case', ['has', 'm_color'], ['get', 'm_color'], e]; };
const fillColor = () => ['coalesce', ['get', 'fill'], colorExpr()];
const fillOp = (g) => Math.min(1, g?.properties?.manual_outlook ? 0.5 : g?.properties?.hoco_layout === 'bands_v2' ? 0.7 : 0.32);
const centroid = (ring) => { let x = 0, y = 0; ring.forEach(p => { x += p[0]; y += p[1]; }); return [x / ring.length, y / ring.length]; };
function peakOf(g) {
  let best = { risk: 0, lon: null, lat: null };
  for (const f of g?.features || []) { const r = riskOf(f.properties); if (r <= best.risk) continue;
    let c = null; const gm = f.geometry; if (!gm) continue;
    if (gm.type === 'Point') c = gm.coordinates; else if (gm.type === 'Polygon') c = centroid(gm.coordinates[0]); else if (gm.type === 'MultiPolygon') c = centroid(gm.coordinates[0][0]);
    if (c) best = { risk: r, lon: c[0], lat: c[1] }; }
  return best;
}
// ---- Hourcast windows, read the way the full map reads them (storm-timing.js), from the public run manifest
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
  const start = item.validFrom.toDate(), end = ['storm-hour-v2', 'storm-hour-traditional-v1'].includes(rec.timingVersion) ? new Date(item.validTo.toMillis() - 1) : item.validTo.toDate();
  return { id: rec.sourceRunId + '/' + start.toISOString(), type: 'timing', sourceRunId: rec.sourceRunId, region: rec.region, geojsonUrl: item.geojsonUrl, basis: rec.basis,
    ...(item.severity ? { severity: item.severity } : {}), createdAt: rec.issuedAt, validFrom: item.validFrom, validTo: item.validTo,
    windowLabel: windowHours(start, end), windowValidity: stamp.format(start) + ' – ' + stamp.format(end) };
}
const manifests = new Map();
async function hourcastWindows(source) {
  const id = source?.sourceRunId || source?.id; if (!id) return [];
  if (!manifests.has(id)) manifests.set(id, fetch(`${FS}/system_stats/storm_timing_run_${encodeURIComponent(id)}`).then(r => r.ok ? r.json() : null)
    .then(d => d?.fields ? fsVal({ mapValue: { fields: d.fields } }) : null).catch(() => { manifests.delete(id); return null; }));
  const rec = await manifests.get(id);
  if (!rec || rec.schema !== 1 || !Array.isArray(rec.windows)) return [];
  return rec.windows.filter(w => w?.validFrom?.toMillis?.() < w?.validTo?.toMillis?.()).sort((a, b) => a.validFrom.toMillis() - b.validFrom.toMillis()).map(w => windowRun(rec, w));
}
const jsons = new Map();
const fetchJson = (url) => { if (!jsons.has(url)) jsons.set(url, fetch(url).then(r => { if (!r.ok) throw Error('Map unavailable'); return r.json(); }).catch(e => { jsons.delete(url); throw e; })); return jsons.get(url); };

function runLabel(run) {
  if (!run) return 'HOCO';
  return LABELS[run.type] || 'HOCO';
}

// ctx (from the day page): map() its Mapbox map or null, geo(run) the run's full GeoJSON, pool(run) the runs
// made around it (for "All regions"), sevGeo() its severity areas, MANUAL_CATS, toast(msg)
export function createDayExport(ctx) {
  const S = { region: 'England', current: null, geo: null, day: 0, archive: true, custom: null, obsGeo: null };
  const O = { run: null, t: null, t0: null, tNow: null, strikeEnd: null, strikeData: null, strikes: false, radar: false, forecast: true, outlines: false };   // outlines: the 'forecast as outlines only' option, off
  const X = {
    get map() { return ctx.map(); }, S, REGIONS, BANDS, MANUAL_CATS: ctx.MANUAL_CATS, TYPE_LABEL: LABELS, runLabel, toast: ctx.toast,
    fetchGeo: (run) => run?.type === 'timing' ? fetchJson(run.geojsonUrl) : ctx.geo(run), peakOf, riskOf, bandFor, bandLabel, created, startOf, endOf, hhmm, dayName, dayDate,
    srcRuns: () => ctx.pool(S.current) || [], regionMatches, hidden: () => false, dateKey,
    styleUrl: () => 'mapbox://styles/mapbox/light-v11', fillColor, fillOp, outlineColor: () => 'rgba(18,28,44,0.8)', mapIsDark: () => false,
    SPREAD_BANDS: [], decodeSpread: () => null, spreadMap: null, spreadGrid: () => null, spreadActive: () => false,
    hourcastWindows, radarOpacity: () => 0.85, colorExpr, openEmbed: null, outlines: () => true,
  };
  const Exp = initExport({
    X, O, setLayer: (k, on) => { O[k] = on; if (k === 'strikes' && on) O.strikeData = null; },
    paintRadar, newRadarState, renderRadarCanvas, frameOf, RADAR_STEP, OPERATIONAL,
    loadStrikes, strikeFeatures, strikeLayer, STRIKE_CLASSES, riskOutlineLayer,
    getDiffState: () => ({ diffOn: false, lastDiff: null }),
    getSeverityGeo: () => ctx.sevGeo?.() || null, severityOn: () => true, fetchSeverityGeo, runMaxSeverity,
  });
  return {
    // Hourcast: run is the automatic run behind it, window the start (ISO) of the hour to export
    async open(run, { day = 0, window = null, hourcast = false } = {}) {
      if (hourcast) {
        const wins = await hourcastWindows(run); if (!wins.length) throw Error('No Hourcast windows for this run');
        run = wins.find(w => w.validFrom.toDate().toISOString() === window) || wins[0];
      }
      const g = await X.fetchGeo(run);
      const st = startOf(run)?.getTime(), en = endOf(run)?.getTime();
      Object.assign(S, { region: run.region === 'GB' ? 'England' : run.region, current: run, geo: g, day });
      // lightning and radar for this run's own period (up to now), not the live timeline
      const now = Math.floor(Date.now() / 60000) * 60000;
      Object.assign(O, { run, t0: st ?? null, t: Number.isFinite(en) ? Math.min(en, now) : null, tNow: null, strikeEnd: null, strikeData: null });
      if (!(O.t > O.t0)) O.t = O.t0 = null;   // not started yet: nothing observed
      return Exp.openExport({ run });
    },
  };
}
